// Stores incoming LINE messages and media files in D1 (inbox) and KV (INBOX).
import {hash16} from '../shared/hash.mjs';
const MAX=25*1024*1024;
const FILE_TYPES=new Set(['image','video','audio','file']);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

async function fetchContent(id,token,fetcher){
  for(let i=0;i<4;i++){
    const r=await fetcher(`https://api-data.line.me/v2/bot/message/${id}/content`,{headers:{authorization:`Bearer ${token}`}});
    if(r.status===202){await sleep(3000);continue}
    return r;
  }
  return null;
}

export async function saveIncoming(e,env,fetcher=fetch){
  if(e?.type!=='message'||!e.message?.id||!env.DB)return;
  const m=e.message,id=String(m.id),at=new Date(e.timestamp||Date.now()).toISOString();
  const user=e.source?.userId?hash16(e.source.userId):null,chat=e.source?.type||null;
  let text=null,file_name=null,size=null,mime=null,stored=0,note=null;
  if(m.type==='text')text=String(m.text||'');
  else if(!FILE_TYPES.has(m.type)){const {quoteToken,...rest}=m;text=JSON.stringify(rest)}
  if(FILE_TYPES.has(m.type)){
    file_name=m.fileName||null;size=m.fileSize??null;
    if(m.contentProvider&&m.contentProvider.type!=='line')note=`外部の内容：${m.contentProvider.originalContentUrl||''}`;
    else if(size!=null&&size>MAX)note='25MBを超えるため未保存';
    else if(!env.INBOX||!env.LINE_CHANNEL_ACCESS_TOKEN)note='保存先が未設定';
    else{
      const r=await fetchContent(id,env.LINE_CHANNEL_ACCESS_TOKEN,fetcher).catch(err=>({ok:false,status:0,err}));
      if(r?.ok){
        const buf=await r.arrayBuffer();size=buf.byteLength;mime=r.headers.get('content-type');
        if(buf.byteLength>MAX)note='25MBを超えるため未保存';
        else{await env.INBOX.put(`f:${id}`,buf,{metadata:{mime,file_name}});stored=1}
      }else note=`取得失敗（${r?.status??'?'}）`;
    }
  }
  await env.DB.prepare('INSERT OR IGNORE INTO inbox(id,at,user,chat,type,text,file_name,size,mime,stored,note) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id,at,user,chat,m.type,text,file_name,size,mime,stored,note).run();
}

const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
function constEq(a,b){
  const sa=String(a||''),sb=String(b||'');
  if(!sa||sa.length!==sb.length)return false;
  let d=0;for(let i=0;i<sa.length;i++)d|=sa.charCodeAt(i)^sb.charCodeAt(i);
  return d===0;
}
function authOk(request,env){
  if(!env.INBOX_KEY)return false;
  const auth=request.headers.get('authorization')||'';
  const m=auth.match(/^Bearer\s+(.+)$/i);
  return Boolean(m&&constEq(m[1].trim(),env.INBOX_KEY));
}
// Protected admin endpoint: requires `Authorization: Bearer <INBOX_KEY>`.
export async function inboxPage(request,env){
  if(!authOk(request,env))return new Response('not found',{status:404});
  const url=new URL(request.url);
  const f=url.pathname.match(/^\/bot\/inbox\/f\/(\d+)$/);
  if(f){
    const {value,metadata}=await env.INBOX.getWithMetadata(`f:${f[1]}`,{type:'arrayBuffer'});
    if(!value)return new Response('not found',{status:404});
    const name=metadata?.file_name||`${f[1]}`;
    return new Response(value,{headers:{
      'content-type':'application/octet-stream',
      'content-disposition':`attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      'content-security-policy':"default-src 'none'; sandbox",
      'cache-control':'no-store',
      'x-content-type-options':'nosniff',
    }});
  }
  const before=url.searchParams.get('before')||'9999';
  const {results}=await env.DB.prepare('SELECT * FROM inbox WHERE at<? ORDER BY at DESC LIMIT 100').bind(before).all();
  const rows=results.map(r=>`<tr><td>${esc(new Date(r.at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}))}</td><td>${esc(r.type)}</td><td>${esc(r.user||'')}</td><td>${r.stored?esc(r.file_name||r.id):esc(r.file_name||'')} ${r.size!=null?`<small>${Math.round(r.size/1024)}KB</small>`:''}</td><td>${esc(r.text||'')}${r.note?` <small>${esc(r.note)}</small>`:''}</td></tr>`).join('');
  const next=results.length===100?`<p><a href="?before=${encodeURIComponent(results[results.length-1].at)}">もっと前</a></p>`:'';
  return new Response(`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>受信ボックス</title><body><h1>受信一覧</h1><table><tr><th>日時</th><th>種別</th><th>送信者</th><th>ファイル</th><th>内容</th></tr>${rows}</table>${next}</body></html>`,
    {headers:{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'self'",'cache-control':'no-store','x-robots-tag':'noindex','x-content-type-options':'nosniff'}});
}
