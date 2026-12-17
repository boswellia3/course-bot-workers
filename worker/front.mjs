// Front webhook receiver Worker: responds 200 to LINE immediately (avoiding webhook timeouts on cold starts)
// and forwards the untouched request (body + x-line-signature) to the main bot Worker via service binding.
// Every other path is proxied straight through to the bot Worker.
// With LINE_CHANNEL_ACCESS_TOKEN set here too (optional), it starts LINE's typing animation at once for each 1:1 message,
// while the bot is still waking. The signature is checked here only for that; the bot checks it again before replying.
const enc=new TextEncoder();
async function signed(body,given,secret){
  if(!given||!secret)return false;
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const mac=new Uint8Array(await crypto.subtle.sign('HMAC',key,body));
  return btoa(String.fromCharCode(...mac))===given;
}
async function typing(body,signature,env){
  const token=env.LINE_CHANNEL_ACCESS_TOKEN;
  if(!token||!await signed(body,signature,env.LINE_CHANNEL_SECRET))return;
  let events=[];try{events=JSON.parse(new TextDecoder().decode(body)).events||[]}catch{return}
  const chats=[...new Set(events.filter(e=>(e.type==='message'||e.type==='postback')&&e.source?.type==='user').map(e=>e.source.userId))];
  await Promise.all(chats.map(chatId=>fetch('https://api.line.me/v2/bot/chat/loading/start',{method:'POST',
    headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({chatId,loadingSeconds:20})}).catch(()=>{})));
}
export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url);
    if(request.method==='POST'&&url.pathname==='/webhook/line'){
      const body=await request.arrayBuffer();
      if(body.byteLength>1048576)return new Response('{"error":"too_large"}',{status:413,headers:{'content-type':'application/json'}});
      const headers={'content-type':'application/json','x-line-signature':request.headers.get('x-line-signature')||''};
      ctx.waitUntil(typing(body,headers['x-line-signature'],env));
      ctx.waitUntil(env.BOT.fetch(new Request('https://bot.internal/webhook/line',{method:'POST',headers,body}))
        .then(r=>{if(!r.ok)console.error('bot_rejected',r.status)})
        .catch(e=>console.error('bot_unreachable',e?.message)));
      return new Response('{"ok":true}',{headers:{'content-type':'application/json','cache-control':'no-store'}});
    }
    return env.BOT.fetch(request);
  }
};
