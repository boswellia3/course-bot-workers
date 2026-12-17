// The same reply the LINE user gets, as text: every tappable thing becomes a link. A tap that sends a message becomes
// a link to /ai/ask with that message (and the conversation's id), so an AI that can only follow links can keep going.
const clean=s=>String(s??'').replace(/[\u0000-\u0008\u000b-\u001f]/g,'').trim();
const md=s=>clean(s).replace(/([\[\]])/g,'\\$1');

// LIFF links open only inside LINE: they are given as the ordinary pages with the same content.
export const liffToWeb=(uri,origin)=>{
  const m=String(uri).match(/^https:\/\/liff\.line\.me\/[\w-]+(?:\/(.*))?$/);if(!m)return uri;
  const p=m[1]||'';const ex=p.match(/^exams\/([^?#]+)/),one=p.match(/^exam\/([^?#]+)/);
  return ex?`${origin}/bot/c/papers/${ex[1]}`:one?`${origin}/bot/exam/${one[1]}`:`${origin}/bot/c/search${p?'/'+p:''}`;
};

// open(url,label): the address an AI is given for a page or file (worker/ai.mjs wraps it so each open is recorded).
export function messagesToMarkdown(messages,{ask,origin='https://bot.example.com',open=u=>u}){
  const link=(label,action)=>{
    if(action?.type==='uri')action={...action,uri:liffToWeb(action.uri,origin)};
    const l=md(label||action?.label||'').replace(/\s*\n\s*/g,' ');
    if(!action)return l;
    if(action.type==='message'&&action.text)return `[${l||md(action.text)}](${ask(action.text)})`;
    // The dots page (点で絞り込む) is drawn by JavaScript and has no text for an AI: the same narrowing by message instead.
    if(action.type==='uri'&&/\/bot\/c\/search\/?$/.test(action.uri))return `[条件で検索](${ask('条件で検索')})`;
    if(action.type==='uri'&&action.uri&&/^https?:/.test(action.uri))return `[${l||'リンク'}](${open(action.uri,l)})`;
    if(action.type==='postback'){
      const q=String(action.data||'').startsWith('q:')?action.data.slice(2):action.displayText;
      if(q)return `[${l||md(action.displayText||q)}](${ask(q)})`;
    }
    return l;
  };
  const node=n=>{
    if(!n||typeof n!=='object')return '';
    switch(n.type){
      case 'text':{const t=n.contents?.length?n.contents.map(s=>clean(s.text)).join(''):clean(n.text);return n.action?link(t,n.action):t}
      case 'button':return link(n.action?.label,n.action);
      case 'image':return n.action?link('画像',n.action):n.url?`[画像](${open(n.url,'画像')})`:'';
      case 'video':return n.url?`[動画](${open(n.url,'動画')})`:'';
      case 'box':{
        const parts=(n.contents||[]).map(node).filter(Boolean);
        if(n.action){const label=parts.join(' ').replace(/\[([^\]]*)\]\([^)]*\)/g,'$1');return link(label,n.action)}
        return parts.join(n.layout==='horizontal'||n.layout==='baseline'?'　':'\n');
      }
      case 'bubble':return ['header','hero','body','footer'].map(k=>node(n[k])).filter(Boolean).join('\n');
      case 'carousel':return (n.contents||[]).map(node).filter(Boolean).join('\n\n---\n\n');
      default:return '';
    }
  };
  const out=[];
  for(const m of messages||[]){
    let t='';
    if(m.type==='text')t=clean(m.text);
    else if(m.type==='flex')t=node(m.contents)||clean(m.altText);
    else if(m.type==='image')t=`[画像](${open(m.originalContentUrl,'画像')})`;
    else if(m.type==='audio')t=`[音声](${open(m.originalContentUrl,'音声')})`;
    else if(m.type==='video')t=`[動画](${open(m.originalContentUrl,'動画')})`;
    // Repeated identical lines (a list's header on every bubble) are said once.
    const lines=[];for(const l of t.split('\n'))if(!(l&&lines.length&&lines[lines.length-1]===l))lines.push(l);
    if(lines.join('').trim())out.push(lines.join('\n').trim());
    const q=m.quickReply?.items?.map(i=>link(i.action?.label,i.action)).filter(Boolean);
    if(q?.length)out.push('続けて聞けること：'+q.join('　'));
  }
  return out.join('\n\n---\n\n');
}
