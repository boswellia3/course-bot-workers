// Per-user private memos (links, notes, forms) stored in user_memory and retrieved via /memo.
// Never shared with other users.

export const MEMO_MAX=30;
export const MEMO_OFFER='LMSにリンクが分散している場合は、URLをここに送ってくれればメモしておくよ。/memo でいつでも取り出せる。';

const LIST=/^(?:\/\s*(?:memo|めも|メモ)|メモ(?:一覧|見せて|を見る|みせて)?|memo)$/i;
const ADD=/^(?:\/\s*(?:memo|めも|メモ)|メモ(?:して|しといて|しておいて)?\s*[:：])\s*([\s\S]{2,500})$/i;
const DEL=/^\/\s*(?:memo|めも|メモ)\s*(?:消す|けす|削除|delete|del)\s*(\d{1,2})$/i;
const URL_ONLY=/^(?:\S{0,40}\s)?https?:\/\/\S+$/;
const OUR_HOST=/(?:example\.com|example\.workers\.dev)/;
export const LINK_ASK=/^(?:りんく|リンク|link|url)(?:\s*(?:ちょうだい|頂戴|ください|下さい|plz|please|ほしい|欲しい|教えて|おしえて|は[?？]?))?[!！?？。]*$/i;

// What a message asks of the memo: {op:'list'} | {op:'add',text} | {op:'del',n} | null.
export function memoOp(q){
  const s=String(q||'').normalize('NFKC').trim();
  if(LIST.test(s))return {op:'list'};
  const d=s.match(DEL);if(d)return {op:'del',n:Number(d[1])};
  const a=s.match(ADD);if(a&&!/^(?:消す|けす|削除)/.test(a[1]))return {op:'add',text:a[1].trim()};
  if(URL_ONLY.test(s)&&!OUR_HOST.test(s))return {op:'add',text:s,fromUrl:true};
  return null;
}

const day=ts=>{const d=new Date(Number(ts)+9*3600e3);return `${d.getUTCMonth()+1}/${d.getUTCDate()}`};
export function memoList(mem){
  const list=Array.isArray(mem?.memos)?mem.memos:[];
  if(!list.length)return `メモはまだない。「/memo 講義のフォーム https://…」のように送るか、リンクだけ送ってくれたら残しておく。`;
  return `君のメモ（君にしか見えない）：\n${list.map((m,i)=>`${i+1}. ${m.text}（${day(m.at)}）`).join('\n')}\n\n消すときは「/memo 消す 番号」。`;
}

// Applied to the memory after the reply (memory.mjs observeMemory).
export function applyMemo(m,op,now=Date.now()){
  if(!op)return;
  if(!Array.isArray(m.memos))m.memos=[];
  if(op.op==='add'){m.memos=m.memos.filter(x=>x.text!==op.text);m.memos.push({text:op.text,at:now});if(m.memos.length>MEMO_MAX)m.memos=m.memos.slice(-MEMO_MAX)}
  else if(op.op==='del'&&op.n>=1&&op.n<=m.memos.length)m.memos.splice(op.n-1,1);
}
