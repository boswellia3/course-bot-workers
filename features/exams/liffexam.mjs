// LIFF exam viewer routes:
//   /bot/c/search/exams/<course id>   the course's papers as year cards that fan out; a solved one opens below
//   /bot/c/search/exam/<source id>    one paper: each problem opens 問題 → ヒント → 答え in place
// LIFF URLs: https://liff.line.me/<LIFF_ID>/exams/<id> and …/exam/<id> (LIFF appends the path to the endpoint, …/c/search).
// The data is worked out here; the look and the motion are assets/liff-exam.css and assets/liff-exam.js.
import {assetUrl} from '../../shared/paths.mjs';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {solutionFor,sourceIdOf,hintOf,examPageOf} from './exampage.mjs';
import {examCollection} from './exam-collection.mjs';
import {problemLabel} from './problemref.mjs';
import {LIFF_ID} from './liff.mjs';
const ASSETS='/bot/assets/';
const LIFF_SDK='liff-sdk-2.31.2.js';
const VER=(()=>{try{const d=assetUrl('');return createHash('sha1').update(readFileSync(new URL('liff-exam.js',d))).update(readFileSync(new URL('liff-exam.css',d))).digest('hex').slice(0,10)}catch{return '0'}})();
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const liffUrl=path=>LIFF_ID?`https://liff.line.me/${LIFF_ID}/${path}`:(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/')+'search/'+path;
// A TeX-looking final answer is wrapped for KaTeX; prose stays prose.
const tex=v=>{const s=String(v??'').trim();return /\$/.test(s)?s:/[\\^_{}]/.test(s)?`$${s}$`:s};
function page(title,data){
  const json=JSON.stringify(data).replace(/</g,'\\u003c');
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><title>${esc(title)} | CourseBot</title>`
    +`<link rel="stylesheet" href="${ASSETS}katex/katex.min.css"><link rel="stylesheet" href="${ASSETS}liff-exam.css?v=${VER}"></head><body><main id="app"></main>`
    +`<script type="application/json" id="data">${json}</script>`
    +`<script src="${ASSETS}katex/katex.min.js" defer></script><script src="${ASSETS}katex/auto-render.min.js" defer></script>`
    +(LIFF_ID?`<script src="${ASSETS}${LIFF_SDK}" defer></script>`:'')+`<script src="${ASSETS}liff-exam.js?v=${VER}" defer></script></body></html>`;
}
// The course's papers, newest first; solved ones lead to the paper view.
function examsPage(store,courseId){
  const c=store.byId.get(courseId)||store.searchableCourses.find(x=>x.lectureNo===courseId);if(!c)return null;
  const collection=examCollection(store,c,{includeSources:false}),g={title:c.base||c.name,courses:collection.courses};
  const seen=new Set(),papers=[];
  for(const e of collection.items){
    const provided=e.relationship==='provided_note',sid=sourceIdOf(e),sol=provided?null:sid?solutionFor(sid):null;
    const k=provided?`provided_note|${sid}`:`${e.year}|${e.teacher}|${sid||e.url}`;if(seen.has(k))continue;seen.add(k);
    papers.push({year:e.year||null,teacher:String(e.teacher||'').split(/[\s　・,、]/)[0],label:e.label||'',solved:!provided&&Boolean(sol),href:!provided&&sol?`exam/${encodeURIComponent(sol.sourceId)}`:null,url:provided?(e.restricted?null:e.url):sol?null:e.url,
      providedNote:provided,recordKind:provided?e.recordKind||null:null,attributionNote:provided?e.attributionNote||'':'',restricted:provided&&Boolean(e.restricted),copyrightNotice:provided&&e.restricted?e.copyrightNotice||'':''});
  }
  return page(`${g.title} 過去問`,{view:'exams',liff:LIFF_ID,title:g.title||c.base,papers});
}
// One paper: what each problem needs for 問題 → ヒント → 答え.
function examPage(sourceId){
  const s=solutionFor(sourceId);if(!s)return null;
  const ed=s.editorial?.problems||[];
  const problems=s.problems.map(p=>{const e=ed.find(x=>String(x.id)===String(p.id))||{};return {
    id:String(p.id),label:problemLabel(p.id),statement:p.statement||'',parts:(p.parts||[]).map(x=>({label:x.label||'',statement:x.statement||''})),
    hint:hintOf(s,p),final:Object.entries(p.final||{}).filter(([,v])=>String(v??'').trim()).map(([k,v])=>[k,tex(v)]),stars:e.stars||null,minutes:e.minutes||null,
    full:examPageOf(s,p.id)}});
  return page(`${s.year||''} 過去問`,{view:'exam',liff:LIFF_ID,title:s.exam?.title||'',year:s.year||null,teacher:s.teacher||'',problems,
    note:'参考程度　AIが作った学習補助。誤りがあり得る。'});
}
// The first load through LIFF carries ?liff.state=… ; a light page lets the SDK move on to the real one.
export function liffShell(){
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CourseBot</title><link rel="stylesheet" href="${ASSETS}liff-exam.css?v=${VER}"></head><body><main id="app" class="shell"><div class="think"><i></i><i></i><i></i></div></main>`
    +`<script type="application/json" id="data">${JSON.stringify({view:'shell',liff:LIFF_ID})}</script>`+(LIFF_ID?`<script src="${ASSETS}${LIFF_SDK}" defer></script>`:'')+`<script src="${ASSETS}liff-exam.js?v=${VER}" defer></script></body></html>`;
}
// key: 'exams/<course id>' or 'exam/<source id>' (the part after /c/search/).
export function renderLiffExam(store,key){
  const m=String(key||'').match(/^(exams|exam)\/(.+)$/);if(!m)return null;
  return m[1]==='exams'?examsPage(store,decodeURIComponent(m[2])):examPage(decodeURIComponent(m[2]));
}
