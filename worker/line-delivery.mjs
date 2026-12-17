// Retry rejected message content as plain text, without retrying expired reply tokens or authentication errors.
export function plainReplyFallback(messages){
  const links=[];
  const walk=n=>{if(!n||typeof n!=='object')return;if(n.action?.type==='uri')links.push(n.action.uri);for(const v of Object.values(n))if(v&&typeof v==='object')Array.isArray(v)?v.forEach(walk):walk(v)};
  messages.forEach(walk);
  const list=[...new Set(links)].filter(u=>/\/c\/(?:papers|archive)\//.test(u));
  const text=messages.map(m=>m.text||m.altText||'').filter(Boolean).join('\n\n');
  return [{type:'text',text:[text.slice(0,3500),list.length?'資料の一覧：\n'+list.slice(0,4).join('\n'):''].filter(Boolean).join('\n\n').slice(0,4900)||'表示できませんでした。もう一度検索してください。'}];
}

export async function deliverReply({fetcher,token,replyToken,messages}){
  const post=messages=>fetcher('https://api.line.me/v2/bot/message/reply',{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({replyToken,messages})});
  let response=await post(messages);
  if(response.ok)return {ok:true,status:response.status,fallback:false};
  let error;try{error=await response.json()}catch{error={}};
  // Keep only LINE's schema diagnostics. Never include request headers, tokens, or message content.
  const failure={status:response.status,message:String(error.message||'').slice(0,200),details:(error.details||[]).slice(0,8).map(x=>({property:String(x.property||'').slice(0,120),message:String(x.message||'').slice(0,160)}))};
  if(response.status===400&&failure.details.some(x=>/^(?:messages(?:\[|\.)|\/(?:contents|text|altText|quickReply)(?:\/|$))/.test(x.property))){
    response=await post(plainReplyFallback(messages));
    return {ok:response.ok,status:response.status,fallback:true,failure};
  }
  return {ok:false,status:response.status,fallback:false,failure};
}
