// Interactive dot-filter course search page at /bot/c/search, opened from LINE or LIFF.
// Shares filter definitions with features/courses/conditions.mjs so the web UI and LINE bot stay consistent.
// Rendering and filtering run client-side (assets/search.js, assets/search.css).
import {assetUrl} from '../../shared/paths.mjs';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {CONDITIONS,registerStore} from './conditions.mjs';
import {LIFF_ID} from '../exams/liff.mjs';
// The LIFF SDK, kept here (the host allows only same-origin scripts): https://static.line-scdn.net/liff/edge/versions/2.31.2/sdk.js
const LIFF_SDK='liff-sdk-2.31.2.js';
const ASSETS='/bot/assets/';
// The bot's LINE ID, for 「LINEで聞く」 (opens the chat with the title typed in).
const BOT_ID=process.env.LINE_BOT_BASIC_ID||'@YOUR_BOT_ID';
const GRAD=/研究科|大学院/;
// Colour groups: 0 全学共通, 1 理系の学部, 2 文系の学部, 3 ほか.
const KINDS=['全学共通','理系の学部','文系の学部','ほか'];
const kindOf=d=>/全学共通/.test(d)?0:/工学部|理学部|農学部|医学部|薬学部/.test(d)?1:/文学部|法学部|経済学部|教育学部|教養学部/.test(d)?2:3;
// The chips shown first; the rest open with 「条件をもっと」.
const COMMON=['前期だけ','後期だけ','出席が軽い','レポートだけ','単位取得率80%以上','単位取得率70%以上','過去問がある','全学共通だけ','1回生'];
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const VER=(()=>{try{const d=assetUrl('');return createHash('sha1').update(readFileSync(new URL('search.js',d))).update(readFileSync(new URL('search.css',d))).digest('hex').slice(0,10)}catch{return '0'}})();
let cache=null;
export function searchData(store){
  if(cache?.store===store)return cache.data;
  if(!store._condStore){registerStore(store);store._condStore=true}
  const conds=CONDITIONS.flatMap(g=>g.items.filter(x=>x.label!=='集中も含める').map(x=>({...x,group:g.group})));
  const groups=[...store.groups.values()].map(g=>({...g,courses:g.courses.filter(c=>!GRAD.test(c.department||''))})).filter(g=>g.courses.length);
  const rows=groups.map(g=>{const c=g.courses[0];return {g,kind:kindOf(c.department||''),title:g.title||c.base,lectureNo:c.lectureNo||c.id,classes:g.courses.length}})
    .sort((a,b)=>a.kind-b.kind||a.title.localeCompare(b.title,'ja'));
  // One bitset per condition (base64): bit i is set when course title i passes (any of its classes).
  const bits=conds.map(cond=>{const b=new Uint8Array(Math.ceil(rows.length/8));rows.forEach((r,i)=>{let ok=false;try{ok=r.g.courses.some(c=>cond.keep(c,r.g))}catch{}if(ok)b[i>>3]|=1<<(i&7)});return Buffer.from(b).toString('base64')});
  const data={kinds:KINDS,common:COMMON,bot:BOT_ID,liff:LIFF_ID,conds:conds.map(c=>({label:c.label,group:c.group})),bits,
    items:rows.map(r=>[r.title,r.kind,String(r.lectureNo||''),r.classes])};
  cache={store,data};return data;
}
export function renderSearchPage(store){
  const data=searchData(store);
  // </script> can't appear inside the JSON block.
  const json=JSON.stringify(data).replace(/</g,'\\u003c');
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><title>講義を探す | CourseBot</title><link rel="stylesheet" href="${ASSETS}search.css?v=${VER}"></head><body>
<header class="top"><div class="lbl">講義を探す</div><div class="count"><span>残り</span><b id="n">${data.items.length.toLocaleString()}</b><span>講義</span></div>
<input id="q" type="search" placeholder="講義名で絞る（例：微分積分）" autocomplete="off" enterkeyhint="search"></header>
<main><canvas id="field" aria-label="講義の点の集まり"></canvas><div class="legend" id="legend"></div>
<section class="chips" id="chips"></section>
<div class="row"><button type="button" id="more" class="pill">条件をもっと</button><button type="button" id="clear" class="pill">条件をすべて外す</button></div>
<section class="more" id="moreBox" hidden></section>
<section id="list" class="list"></section>
<p class="note">条件の判定はLINEのbotと同じ（シラバスの評価方法・公式統計・収録データから）。大学院の講義は含まない。シラバスに評価方法がない講義は、「避けたい」「評価」の条件では残らない。</p></main>
<script type="application/json" id="data">${json}</script>${LIFF_ID?`<script src="${ASSETS}${LIFF_SDK}" defer></script>`:''}<script src="${ASSETS}search.js?v=${VER}" defer></script></body></html>`;
}
export const SEARCH_PATH='search';
