// Resolves exam file links to Worker-hosted static assets when available.
// worker/build.mjs writes {map: {sourceId: path under /bot/}} into built/hosted-media.json;
// elsewhere the map is empty and original URLs pass through unchanged.
import {builtUrl} from '../../shared/paths.mjs';
import {readFileSync} from 'node:fs';
let map=null;
const hosted=()=>{if(!map){try{map=new Map(Object.entries(JSON.parse(readFileSync(builtUrl('hosted-media.json'),'utf8')).map||{}))}catch{map=new Map()}}return map};
const BASE=()=>(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/').replace(/c\/$/,'');
export function fileLandingUrl(value){
  const base=BASE();const url=String(value||'');
  const file=url.startsWith(base+'media/src/')?url.slice((base+'media/src/').length):'';
  return /^[\w-]+\.(?:zip|txt|docx?|rtf)$/i.test(file)?base+'c/files/'+file.replace(/\.(?:zip|txt|docx?|rtf)$/i,''):url;
}
export function renderFileLanding(file,paths=hosted()){
  if(!/^[\w-]+$/.test(String(file)))return null;
  const path=['zip','doc','docx','rtf'].map(ext=>'media/src/'+file+'.'+ext).find(p=>[...paths.values()].includes(p));
  if(!path)return null;
  const url=BASE()+path;
  const zip=path.endsWith('.zip');
  const rtf=path.endsWith('.rtf');
  const title=zip?'資料をダウンロード':rtf?'RTF文書をダウンロード':'Word文書をダウンロード';
  const description=zip?'複数の資料をまとめたZIPファイルです。ダウンロード後、展開して利用してください。':rtf?'リッチテキスト形式の原本です。RTF対応の文書アプリで開いてください。':'Word形式の資料です。ダウンロードして利用してください。';
  const action=zip?'ZIPファイルをダウンロードする':rtf?'RTFファイルをダウンロードする':'Word文書をダウンロードする';
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><link rel="stylesheet" href="/bot/assets/page.css?v=1"></head><body><main class="landing-main"><h1>${title}</h1><p>${description}</p><p><a href="${escapeHtml(url)}" download>${action}</a></p></main></body></html>`;
}
const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function renderTextFileLanding(file,assets,paths=hosted(),origin='https://assets.invalid'){
  if(!/^[\w-]+$/.test(String(file))||!assets?.fetch)return null;
  const path='media/src/'+file+'.txt';
  if(![...paths.values()].includes(path))return null;
  const url=BASE()+path;
  const response=await assets.fetch(new Request(origin.replace(/\/$/,'')+'/bot/'+path));
  if(!response.ok)return null;
  const length=Number(response.headers.get('content-length')||0);
  if(length>2*1024*1024)return null;
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.byteLength>2*1024*1024)return null;
  let encoding='utf-8',start=0;
  if(bytes[0]===0xff&&bytes[1]===0xfe){encoding='utf-16le';start=2}
  else if(bytes[0]===0xfe&&bytes[1]===0xff){encoding='utf-16be';start=2}
  else if(bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf)start=3;
  let text;
  try{text=new TextDecoder(encoding,{fatal:true}).decode(bytes.subarray(start))}catch{return null}
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>テキスト資料</title><link rel="stylesheet" href="/bot/assets/page.css?v=1"></head><body><main class="landing-wide"><h1>テキスト資料</h1><p><a href="${escapeHtml(url)}" download>元ファイルをダウンロード</a></p><pre class="pre-wrap">${escapeHtml(text)}</pre></main></body></html>`;
}
// Resolves the target URL for an exam entry: hosted static copy if present, otherwise the original URL.
// Keys checked: sourceId, extracted cloud file ID, and the raw URL.
export const openUrl=e=>{if(!e)return undefined;const m=hosted();const keys=[e.sourceId,String(e.url||'').match(/\/file\/d\/([\w-]+)/)?.[1],e.url].filter(Boolean).map(String);
  const p=keys.map(k=>m.get(k)).find(Boolean);return fileLandingUrl(p?BASE()+p:e.url)};
