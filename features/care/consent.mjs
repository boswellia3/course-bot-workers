// Terms of service consent gate: users must agree before the bot responds to queries.
// Before agreement, any message gets NOT_AGREED with buttons to read the terms and agree.
// Agreement is recorded by hashed user ID and version; bumping TERMS_VERSION re-prompts.
// Stored as an append-only JSONL log (LINE_CONSENT_LOG): {at, user, version, action}.
import {readFileSync,existsSync,appendFileSync} from 'node:fs';
import {hash16} from '../../shared/hash.mjs';
export const TERMS_VERSION=1;
export const TERMS_DATE='2026-01-01';
export const AGREE_TEXT='利用規約に同意する';
export const REVOKE_TEXT='利用規約への同意を取り消す';
export const NOT_AGREED='先に利用規約への同意をお願い。';
export const FIRST_HELLO='大学の講義の過去問・評判・資料を、講義名を送るだけで探せるbotだよ。\n使う前に利用規約を読んで、よければ「同意する」を押してね。';
export const TERMS_URL=(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/')+'terms';
export const hashUser=hash16;
// Sample terms text (replace with your own terms of service).
export const TERMS=[
  ['',['本サービスは非公式のサンプルボットです。']],
  ['',['掲載内容の削除申請がある場合は、窓口からご連絡ください。']],
  ['',['本サービスの回答・情報は参考情報であり、公式情報を必ずご確認ください。']],
];
export const termsText=()=>`CourseBot 利用規約（第${TERMS_VERSION}版）\n\n`+TERMS.map(([h,ls])=>`${h?`■${h}\n`:''}${ls.join('\n')}`).join('\n\n');

// --- the record ---------------------------------------------------------------------------------------------------------
let state=null;   // {path, users: Map<hash, version>}
function load(path){
  if(state?.path===path)return state.users;
  const users=new Map();
  if(path&&existsSync(path))for(const line of readFileSync(path,'utf8').split('\n')){
    if(!line.trim())continue;
    try{const x=JSON.parse(line);if(x.action==='agree')users.set(x.user,x.version);else if(x.action==='revoke')users.delete(x.user)}catch{}
  }
  state={path,users};return users;
}
export const hasConsent=(userId,path)=>load(path).get(hashUser(userId))===TERMS_VERSION;
export function recordConsent(userId,action,path,at=new Date().toISOString()){
  const users=load(path),user=hashUser(userId);
  if(action==='agree')users.set(user,TERMS_VERSION);else users.delete(user);
  if(path)try{appendFileSync(path,JSON.stringify({at,user,version:TERMS_VERSION,action})+'\n')}catch{console.error('line_consent_log_unavailable')}
}
// What an unagreed person gets, whatever they sent: the one line and the two buttons.
export const consentMessage=(said='')=>({type:'text',text:String(said||'').trim()?NOT_AGREED:FIRST_HELLO,quickReply:{items:[
  {type:'action',action:{type:'uri',label:'利用規約を読む',uri:TERMS_URL}},
  {type:'action',action:{type:'message',label:'同意する',text:AGREE_TEXT}},
]}});
// The page at /bot/c/terms.
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export function renderTermsPage(){
  const body=TERMS.map(([h,ls])=>`<section>${h?`<h2>${esc(h)}</h2>`:''}${ls.map(l=>`<p>${esc(l)}</p>`).join('')}</section>`).join('');
  const footer=`<footer class="site-footer"><span>本サービスは大学の公式サービスではありません。— CourseBot</span><span><a href="/bot/wiki/add-request">資料追加申請</a> ・ <a href="/bot/wiki/removal">削除申請</a></span></footer>`;
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>利用規約 | CourseBot</title><link rel="stylesheet" href="/bot/wiki/wiki.css?v=1"></head><body><main><section><h1>利用規約</h1><p class="muted small">第${TERMS_VERSION}版・${esc(TERMS_DATE)} ／ CourseBot</p><p>LINEで「${esc(AGREE_TEXT)}」と送る（または「同意する」を押す）と、この規約に同意したことになる。同意するまで、ボットは何にも答えない。</p></section>${body}${footer}</main></body></html>`;
}
