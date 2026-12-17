// Solved past-exam editions: loaded from data/exams/solutions (repo) and EXAM_SOLUTIONS_DIR (writable volume), rendered with KaTeX.
import {assetUrl,dataUrl} from '../../shared/paths.mjs';
import {readdirSync,readFileSync,statSync,existsSync} from 'node:fs';
import {readdir,readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {fixDeep} from './latexfix.mjs';
import {openUrl} from './hosted.mjs';
import {provenance} from '../courses/provenance.mjs';
import {teacherLabel} from '../courses/teacher-name.mjs';
import {examCollection} from './exam-collection.mjs';
import {problemLabel} from './problemref.mjs';
const dirs=[dataUrl('exams/solutions/').pathname.replace(/^\/([A-Za-z]:)/,'$1'),process.env.EXAM_SOLUTIONS_DIR].filter(Boolean);
export const engineOf=s=>s?.mode==='single-pass'?'single':s?.mode==='primary'?'primary':'alt';
export const engineName=s=>engineOf(s)==='single'?'AI（簡易）':engineOf(s)==='primary'?'AI':'AI（別版）';
export const engineLabel=s=>engineOf(s)==='single'?'AI解答（未査読）':engineOf(s)==='primary'?'AI解答':'AI解答（別版）';
// Hold editions explicitly marked as unverified extraction until reviewed.
export const holdUnverifiedExtraction=s=>Boolean(s?.holdUnverified);
const altDirs=dirs.slice(1).map(d=>join(d,'alt'));
let cache={at:0,items:new Map(),byFile:new Map()};
// loadSolutions() populates the cache on startup; subsequent calls return cached data and refresh asynchronously by mtime.
function entryOf(file,mtime,prev,text){
  if(prev&&prev.mtime===mtime)return prev.entry;
  try{const s=JSON.parse(text());return !holdUnverifiedExtraction(s)&&s.completedAt&&s.problems?.length?{...fixDeep(s),file,mtime}:{empty:true}}catch{return {empty:true}}
}
function finish(items,byFile){
  // An alternate edition is only offered alongside a primary edition.
  for(const [k,v] of [...items])if(k.endsWith('#alt')){const main=items.get(v.sourceId);if(!main)items.delete(k)}
  cache={at:Date.now(),items,byFile};return items;
}
const place=(items,entry,alt)=>{if(entry.empty)return;if(alt)items.set(entry.sourceId+'#alt',{...entry,variant:'alt'});else items.set(entry.sourceId,entry)};
function loadSync(){
  const items=new Map(),byFile=new Map();
  for(const d of [...dirs,...altDirs]){const alt=altDirs.includes(d);
    if(!existsSync(d))continue;
    for(const f of readdirSync(d)){
      if(!f.endsWith('.json')||f.startsWith('batch'))continue;
      const file=join(d,f);let mtime;try{mtime=statSync(file).mtimeMs}catch{continue}
      const entry=entryOf(file,mtime,cache.byFile.get(file),()=>readFileSync(file,'utf8'));
      byFile.set(file,{mtime,entry});place(items,entry,alt);
    }
  }
  return finish(items,byFile);
}
let refreshing=null;
async function refresh(){
  const items=new Map(),byFile=new Map();
  for(const d of [...dirs,...altDirs]){const alt=altDirs.includes(d);
    let names;try{names=await readdir(d)}catch{continue}
    for(const f of names){
      if(!f.endsWith('.json')||f.startsWith('batch'))continue;
      const file=join(d,f);let mtime;try{mtime=(await stat(file)).mtimeMs}catch{continue}
      const prev=cache.byFile.get(file);const text=prev&&prev.mtime===mtime?null:await readFile(file,'utf8').catch(()=>'');
      const entry=entryOf(file,mtime,prev,()=>text);
      byFile.set(file,{mtime,entry});place(items,entry,alt);
    }
  }
  finish(items,byFile);
}
// The Cloudflare Worker has no solution folder: it hands over its own Map (sourceId → edition, light entries whose full text
// comes from D1 when a reply needs it) and it is used as it is, never re-read. parseSolution turns one file's text into an entry.
export function useSolutions(items){cache={at:Number.MAX_SAFE_INTEGER,items,byFile:new Map()}}
export const parseSolution=text=>{const e=entryOf(null,0,null,()=>text);return e.empty?null:e};
export function loadSolutions(){
  if(!cache.at)return loadSync();
  if(Date.now()-cache.at>=60000&&!refreshing)refreshing=refresh().catch(e=>console.error('solutions_refresh_failed',e.message)).finally(()=>{refreshing=null});
  return cache.items;
}
export const solutionsFor=courseId=>[...loadSolutions().values()].filter(s=>s.courseId===courseId&&!s.variant).sort((a,b)=>(b.year||0)-(a.year||0));
// The archive file behind an exam entry: a Drive id, or the id of a provided file served from the media volume.
export const sourceIdOf=e=>e?.sourceId||(String(e?.url||'').match(/\/file\/d\/([\w-]+)/)||String(e?.url||'').match(/\/bot\/(?:file|img)\/(p_[\w-]+)/)||[])[1]||null;
// Solved editions are found through the files a course lists, so a paper linked to several courses is solved once.
export const solutionsForCourse=c=>[...new Map((c?.exams||[]).map(e=>solutionFor(sourceIdOf(e))).filter(Boolean).map(s=>[s.sourceId,s])).values()].sort((a,b)=>(b.year||0)-(a.year||0));
export const solutionFor=sourceId=>loadSolutions().get(sourceId)||null;
// The public exam page of one edition (alternate editions live under /alt), optionally anchored at one problem.
export const examPageOf=(sol,pid)=>(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/').replace(/c\/$/,'exam/')+encodeURIComponent(sol.sourceId)+(sol.variant==='alt'?'/alt':'')+(pid!=null?`#p${encodeURIComponent(pid)}`:'');
export const alternateFor=sourceId=>loadSolutions().get(String(sourceId).replace(/#alt$/,'')+'#alt')||null;
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const stars=n=>'★'.repeat(Math.max(1,Math.min(3,n||1)))+'☆'.repeat(3-Math.max(1,Math.min(3,n||1)));
const badge={'検算済み':'#1E7F5C','査読済み':'#2F6FED','査読で修正':'#2F6FED','一致（査読保留）':'#8A6D1E','要確認':'#A33A3A','未査読':'#5B6B85'};
// Minimal markdown: paragraphs, bullets, bold, headings; math is left for KaTeX auto-render.
function md(text){
  const lines=String(text).split('\n');const out=[];let inList=false,para=[];
  const flush=()=>{if(para.length){out.push(`<p>${para.join(' ')}</p>`);para=[]}};
  for(const raw of lines){
    const l=raw.replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
    if(/^\s*[-*]\s+/.test(l)){flush();if(!inList){out.push('<ul>');inList=true}out.push(`<li>${l.replace(/^\s*[-*]\s+/,'')}</li>`);continue}
    if(inList){out.push('</ul>');inList=false}
    if(/^#{1,4}\s/.test(l)){flush();out.push(`<h4>${l.replace(/^#+\s/,'')}</h4>`);continue}
    if(/^---+$/.test(l.trim())){flush();out.push('<hr>');continue}
    if(!l.trim()){flush();continue}
    para.push(l);
  }
  flush();if(inList)out.push('</ul>');
  return out.join('\n');
}
const ASSETS='/bot/assets/';
// Figures live beside exam solutions (EXAM_FIGURES_DIR, else <EXAM_SOLUTIONS_DIR>/../exam-figures):
// <sourceId>.json (index) and <sourceId>/<name>.svg, served via assets.mjs (fig/...).
export const figuresDir=()=>process.env.EXAM_FIGURES_DIR||(process.env.EXAM_SOLUTIONS_DIR?join(process.env.EXAM_SOLUTIONS_DIR,'..','exam-figures'):null);
const figCache=new Map();
export function figuresFor(sid){
  const d=figuresDir();if(!d||!/^[\w-]+$/.test(String(sid)))return null;const f=join(d,`${sid}.json`);
  try{const m=statSync(f).mtimeMs;const c=figCache.get(sid);if(c&&c.m===m)return c.v;const v=JSON.parse(readFileSync(f,'utf8'));figCache.set(sid,{m,v});return v}catch{return null}
}
const figHtml=(sid,x)=>x&&/^[\w-]+\.svg$/.test(x.file||'')?`<figure class="fig"><img src="${ASSETS}fig/${sid}/${x.file}" alt="${esc(x.caption||'図')}" loading="lazy" decoding="async">${x.caption?`<figcaption>${esc(x.caption)}</figcaption>`:''}</figure>`:'';
// The page's own script and stylesheet carry a content hash: Cloudflare and browsers keep /assets for a day, and a redesign
// must not be served with yesterday's files.
const ASSET_VER=(()=>{try{const d=assetUrl('');return createHash('sha1').update(readFileSync(new URL('exam.css',d))).update(readFileSync(new URL('exam-init.js',d))).digest('hex').slice(0,10)}catch{return '0'}})();
const katex=`<link rel="stylesheet" href="${ASSETS}katex/katex.min.css"><script defer src="${ASSETS}katex/katex.min.js"></script><script defer src="${ASSETS}katex/auto-render.min.js"></script><script defer src="${ASSETS}exam-init.js?v=${ASSET_VER}"></script>`;
const surnameOf=t=>String(t||'').split(/[\s　・,、]/)[0];
// 「微分積分学（演習付）Ａ」「微分積分学続論Ｉ」 → 「微分積分学」: titles that differ only by A/B, I/II, 続論 or a bracket are related.
export const titleStem=t=>String(t||'').normalize('NFKC').replace(/[(（][^)）]*[)）]/g,'').replace(/続論.*$/,'').replace(/[-－‐].*$/,'').replace(/[\sA-Za-z0-9ⅠⅡⅢⅣ]+$/,'').trim();
const groupOf=(store,c)=>store.groups.get(c?.baseKey)||{title:c?.base||'',key:c?.baseKey,courses:c?[c]:[]};
const examsOf=(store,c)=>examCollection(store,c).items;
// What sits next to one solved paper: the course's other years (solved, then not yet solved), the same teacher's other
// courses, and courses whose titles share a stem (微分積分学A ↔ B ↔ 続論). Used by the exam page and by LINE's 「関連する別の過去問を表示」.
export function relatedPapers(store,sol,{limit=8}={}){
  const c=store.byId.get(sol.courseId);const g=groupOf(store,c);
  const all=[...loadSolutions().values()].filter(x=>!x.variant&&x.sourceId!==sol.sourceId);
  const inGroup=new Set(g.courses.map(x=>x.id));
  const groupIds=new Set(examsOf(store,c).map(sourceIdOf).filter(Boolean));
  const sameCourse=all.filter(x=>groupIds.has(x.sourceId)||inGroup.has(x.courseId)).sort((a,b)=>(b.year||0)-(a.year||0));
  const solvedIds=new Set([sol.sourceId,...sameCourse.map(x=>x.sourceId)]);
  const unsolved=examsOf(store,c).filter(e=>!solvedIds.has(sourceIdOf(e))).sort((a,b)=>(b.year||0)-(a.year||0));
  const titleOf=x=>store.byId.get(x.courseId)?.base||x.exam?.title||'';
  const seen=new Set(sameCourse.map(x=>x.sourceId));
  const own=surnameOf(sol.teacher);
  const sameTeacher=own?all.filter(x=>!seen.has(x.sourceId)&&surnameOf(x.teacher)===own).sort((a,b)=>(b.year||0)-(a.year||0)):[];
  sameTeacher.forEach(x=>seen.add(x.sourceId));
  const stem=titleStem(g.title||c?.base);
  // One paper per related course is enough to show it exists: the newest.
  const byTitle=new Map();
  if(stem.length>=2)for(const x of all){if(seen.has(x.sourceId))continue;const t=titleOf(x);if(!t||t===g.title||titleStem(t)!==stem)continue;const prev=byTitle.get(t);if(!prev||(x.year||0)>(prev.year||0))byTitle.set(t,x)}
  const related=[...byTitle.values()];
  return {course:c,group:g,sameCourse:sameCourse.slice(0,limit),sameCourseTotal:sameCourse.length,unsolved:unsolved.slice(0,limit),unsolvedTotal:unsolved.length,teacher:own,sameTeacher:sameTeacher.slice(0,limit),related:related.slice(0,limit),titleOf};
}
// Part labels in solutions come as (1) / （１） / **(a)** / ### (a); answers are keyed '(1)' or 'a'.
const partKey=l=>String(l||'').normalize('NFKC').replace(/[\s()（）\[\]【】.．:：*#]/g,'').toLowerCase();
const reEsc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
// A part heading starts a line (「(a)」「### (a)」「**(a)**」「【(1)】」), or follows a sentence end when the solution runs
// on in one paragraph (「…答：発散。(2) 方針：…」); mid-sentence mentions such as 「式(2)より」 are not headings.
function labelRes(label){
  const k=String(label||'').normalize('NFKC').trim();if(!k)return null;
  // 「(1)」「(A)(1)」「1.」「1.1」「問2」: brackets and dots match their full-width forms; a bare label must not run into more digits.
  const pat=Array.from(k).map(ch=>ch==='('?'[(（]':ch===')'?'[)）]':ch==='.'?'[.．]':reEsc(ch)).join('')+(/[)）]$/.test(k)?'':'(?![0-9A-Za-z])');
  const head=`(?:#{1,4}[ \\t]*)?(?:\\*\\*)?【?${pat}】?(?:\\*\\*)?`;
  return [new RegExp(`(^|\\n)[ \\t]*${head}`),new RegExp(`([。．!?][ \\t]*)${head}(?=[ \\t]*(?:方針|計算|証明|考え方|解答|解|答|示す|$))`)];
}
// Splits a worked solution into one piece per part, in order; null when the labels cannot all be found.
export function splitSolution(solution,parts){
  const text=String(solution||'').normalize('NFKC');if(!parts?.length)return null;
  const at=[];let from=0;
  for(const p of parts){
    const res=labelRes(p.label);if(!res)return null;const rest=text.slice(from);
    const m=res.map(re=>re.exec(rest)).filter(Boolean).sort((a,b)=>a.index+a[1].length-(b.index+b[1].length))[0];if(!m)return null;
    const i=from+m.index+m[1].length;at.push({i,len:m[0].length-m[1].length});from=i+1;
  }
  const pre=text.slice(0,at[0].i).trim();
  return {pre:/^大問\s*\d*\s*の解答を以下に示す。?$/.test(pre)?'':pre,pieces:at.map((a,j)=>text.slice(a.i+a.len,j+1<at.length?at[j+1].i:text.length).replace(/\n-{3,}\s*$/,'').trim())};
}
// 「方針：… 計算：… 答：…」 become labelled steps; other text stays as paragraphs.
const STEP=/(^|\n|。)[ \t]*(?:[-*][ \t]+)?(?:\*\*)?(方針|計算|証明|考え方|解答|答|注意|補足|検算|確認)(?:\*\*)?[：:](?:\*\*)?[ \t]*/g;
function steps(src){
  // 「（答）」「- **(答)**:」 markers are normalized as the 答 step.
  const text=String(src||'').replace(/(?:[-*][ \t]+)?(?:\*\*)?[（(]答[)）](?:\*\*)?[：:]?/g,'\n答：');
  const marks=[];let m;STEP.lastIndex=0;
  while((m=STEP.exec(text)))marks.push({at:m.index+m[1].length,end:m.index+m[0].length,k:m[2]});
  if(!marks.length)return md(esc(text));
  const out=[];const head=text.slice(0,marks[0].at).trim();if(head)out.push(md(esc(head)));
  marks.forEach((x,j)=>{const body=text.slice(x.end,j+1<marks.length?marks[j+1].at:text.length).trim();if(!body)return;out.push(`<div class="step${x.k==='答'?' step-ans':''}"><span class="k">${esc(x.k)}</span><div class="v">${md(esc(body))}</div></div>`)});
  return out.join('');
}
// A final answer: TeX-looking values are wrapped for KaTeX; prose stays prose.
const texInline=v=>{const s=String(v??'').trim();return /\$/.test(s)?esc(s):/[\\^_{}]/.test(s)?`$${esc(s)}$`:esc(s)};
const statusClass=s=>/検算済み|査読済み|査読で修正/.test(s||'')?'ok':/要確認/.test(s||'')?'bad':/一致/.test(s||'')?'warn':'none';
const statusText=s=>s||'未査読';
// Only http(s) links go into href; anything else becomes '#'.
const decodeSafe=s=>{try{return decodeURI(s)}catch{return s}};
const safeHref=u=>{const s=String(u||'');return /^https?:\/\//i.test(s)?encodeURI(decodeSafe(s)):'#'};
const pageLink=x=>`/bot/exam/${encodeURIComponent(x.sourceId)}`;
// A problem's hint (the step before its answer, in LINE and on the page): the editorial's approach, else the 方針 lines
// of the worked solution.
export function hintOf(sol,p){
  const ed=(sol.editorial?.problems||[]).find(x=>String(x.id)===String(p.id))||{};
  if(ed.approach)return [ed.approach];
  return [...String(p.solution||'').matchAll(/(\([0-9a-z]+\)|（[0-9０-９]+）|\([ivx]+\))?\s*(?:\*\*)?方針(?:\*\*)?[：:]\s*([\s\S]+?)(?=\s*(?:\*\*)?(?:計算|証明|答|考え方|解答|注意|補足)(?:\*\*)?[：:]|$)/g)].map(m=>`${m[1]?m[1]+' ':''}${m[2].trim()}`).filter(Boolean).slice(0,8);
}
// The page for one solved paper. Layout follows study apps (flash-card reveal, hint → answer → explanation per question):
// sticky problem tabs, and under every part its own 「答え」「解説」 toggles, so the answer opens next to the question.
// No inline scripts or style attributes: the host CSP allows only same-origin files.
export function renderExamPage(store,sourceId){
  const variant=/\/alt$|#alt$/.test(sourceId)?'alt':null;const id=String(sourceId).replace(/\/alt$|#alt$/,'');
  const s=variant?alternateFor(id):solutionFor(id);if(!s)return null;
  const figs=variant?null:figuresFor(id);   // alternate editions do not carry separate figures
  const c=store.byId.get(s.courseId);const ed=s.editorial||{problems:[]};const g=groupOf(store,c);
  const courseTitle=g.title||c?.base||s.exam?.title||'過去問';const year=s.year||s.exam?.year||'';const teacher=s.teacher||s.exam?.teacher||'';
  const title=`${courseTitle} ${year} ${teacher}`.trim();
  const isPrimary=engineOf(s)==='primary';
  const checked=s.problems.filter(p=>statusClass(p.status)==='ok').length;
  const exam=examsOf(store,c).find(e=>sourceIdOf(e)===id)||null;
  const photo=exam&&/\.(jpe?g|png)$/i.test(exam.label||'');
  const alt=!variant&&isPrimary?alternateFor(id):null;
  const chips=[year&&`${year}年度`,teacher,`大問 ${s.problems.length}`,ed.minutes&&`目安 ${ed.minutes}分`].filter(Boolean).map(x=>`<span class="chip">${esc(x)}</span>`).join('');
  const how=engineOf(s)==='single'?`AIが原本をもとに1回の生成で作った未査読の解答。`:isPrimary?`AIが原本を読み取り、書き起こしから解答まで作成したもの。`:`別版のAI解答。`;
  const trust=checked===s.problems.length?'全問ダブルチェック済み。':checked?`${s.problems.length-checked}問はダブルチェック未了。`:'ダブルチェックはまだ。';
  const head=`<header class="hero">
<div class="crumbs">${esc(c?.department||'')}${c?.department?' · ':''}過去問</div>
<h1>${esc(courseTitle)}</h1>
<div class="chips">${chips}<span class="chip engine ${isPrimary?'primary':'alt'}">${esc(engineLabel(s))}</span></div>
${ed.headline?`<p class="headline">${esc(ed.headline)}</p>`:''}${ed.overall?`<p class="overall">${esc(ed.overall)}</p>`:''}
<p class="note"><b>参考程度。</b>${how}${trust}教員の模範解答ではない。誤りがあり得る前提で、筋道を確かめる用途に。</p>
${figs?'<p class="note">図はAIが生成した参考図です。向きや大小に誤りがあり得るため、式とあわせて確認してください。</p>':''}
<p class="note">各問に ヒント → 答え → 解説 を並べてある。どれからでも開ける。</p>
${alt?`<p class="small"><a href="/bot/exam/${encodeURIComponent(id)}/alt">別回答を見る</a></p>`:''}${variant?`<p class="small"><a href="/bot/exam/${encodeURIComponent(id)}">標準の解答に戻る</a></p>`:''}
</header>`;
  // The original sheet: a photograph inline; a PDF opens in a new tab.
  const origUrl=exam?.url||'#';
  const original=`<section class="card original" id="original"><div class="card-h"><h2>原本</h2>${origUrl!=='#'?`<a class="btn" href="${esc(safeHref(origUrl))}" rel="noopener" target="_blank">${photo?'写真を原寸で開く':'PDFを開く'}</a>`:''}</div>
${photo?`<a href="${esc(safeHref(origUrl))}" rel="noopener" target="_blank"><img class="photo" src="/bot/img/${esc(id)}" alt="問題用紙の写真"></a>`:''}
<p class="small muted">${esc([exam?.label,exam?provenance(exam):''].filter(Boolean).join('　'))}</p></section>`;
  const tabs=`<nav class="tabs" aria-label="問題へ移動"><div class="tabs-in">${s.problems.map(p=>`<a href="#p${esc(p.id)}" data-target="p${esc(p.id)}">${esc(problemLabel(p.id))}</a>`).join('')}<a href="#original" data-target="original">原本</a>${s.grading?'<a href="#grading" data-target="grading">照合</a>':''}<a href="#related" data-target="related">関連</a></div></nav>`;
  const toolbar=`<div class="toolbar" hidden><button type="button" data-act="hints">ヒントをすべて開く</button><button type="button" data-act="answers">答えをすべて開く</button><button type="button" data-act="close">すべて閉じる</button></div>`;
  // Three ways to work through a paper (exam-init.js switches them; without scripts the page is the plain list):
  // 1問ずつ = one problem per screen with a pager; 本番 = every problem, answers hidden until 「答え合わせ」, a clock against 目安;
  // 一覧 = everything on one page with the open-all toolbar.
  const modes=`<div class="modes" role="group" aria-label="解き方" hidden><button type="button" data-mode="one">1問ずつ</button><button type="button" data-mode="exam">本番</button><button type="button" data-mode="list">一覧</button></div>`;
  const exambar=`<div class="exambar" hidden><span class="eb-t">${ed.minutes?`目安 ${esc(ed.minutes)}分`:'時間を計る'}</span><span class="clock" aria-live="off">0:00</span><button type="button" data-act="timer">開始</button><button type="button" class="primary" data-act="check">答え合わせ</button></div>`;
  const checkall=`<div class="checkall" hidden><p class="muted small">全部解いたら押すと、答えをまとめて開く。</p><button type="button" class="primary" data-act="check">答え合わせをする</button></div>`;
  const pager=`<nav class="pager" aria-label="問題をめくる" hidden><button type="button" data-act="prev">← 前</button><span class="pos"></span><button type="button" data-act="next">次 →</button></nav>`;
  const noAnswer='<p class="muted small">記述・証明の問題。答えは解説の中に。</p>';
  const body=s.problems.map((p,pi)=>{
    const e=(ed.problems||[]).find(x=>String(x.id)===String(p.id))||{};
    const pf=figs?.problems?.[String(p.id)]||null,sid=figs?.sourceId;
    const ansFigs=Object.entries(pf?.answers||{});
    const figFor=label=>figHtml(sid,(ansFigs.find(([k])=>partKey(k)===partKey(label))||[])[1]);
    const finals=Object.entries(p.final||{}).filter(([,v])=>String(v??'').trim());
    const split=splitSolution(p.solution,p.parts);
    const answerFor=label=>finals.find(([k])=>partKey(k)===partKey(label));
    const ansBox=(list,{keys=true}={})=>list.length?`<div class="answers">${list.map(([k,v])=>`<div class="ans-row">${keys&&k?`<span class="ans-k">${esc(k)}</span>`:''}<span class="ans-v">${texInline(v)}</span></div>`).join('')}</div>`:noAnswer;
    const reveal=(ans,sol)=>`<div class="reveal"><details class="r-ans"><summary>答え</summary><div class="r-body">${ans}</div></details>${sol?`<details class="r-sol"><summary>解説</summary><div class="r-body">${sol}</div></details>`:''}</div>`;
    let inner;
    if(split){
      inner=(split.pre?`<div class="pre">${steps(split.pre)}</div>`:'')+p.parts.map((x,j)=>{const a=answerFor(x.label);return `<div class="part" id="p${esc(p.id)}-${j+1}"><div class="part-q"><span class="plabel">${esc(x.label)}</span><div class="ptext">${md(esc(x.statement))}</div></div>${reveal((a?ansBox([a],{keys:false}):noAnswer)+figFor(x.label),steps(split.pieces[j]))}</div>`}).join('');
    }else{
      inner=(p.parts||[]).map(x=>`<div class="part"><div class="part-q"><span class="plabel">${esc(x.label)}</span><div class="ptext">${md(esc(x.statement))}</div></div></div>`).join('')+reveal(ansBox(finals)+ansFigs.map(([,f])=>figHtml(sid,f)).join(''),steps(p.solution));
    }
    const st=statusText(p.status);
    const prev=s.problems[pi-1],next=s.problems[pi+1];
    return `<section class="card problem page" id="p${esc(p.id)}" data-label="${esc(problemLabel(p.id))}">
<div class="card-h"><h2>${esc(problemLabel(p.id))}</h2><div class="meta"><span class="stars" title="難しさ">${stars(e.stars)}</span>${e.minutes?`<span>${esc(e.minutes)}分</span>`:''}<span class="st st-${statusClass(st)}">${esc(st)}</span></div></div>
${e.comment?`<p class="comment">${esc(e.comment)}</p>`:''}
<div class="statement">${md(esc(p.statement))}${p.figure?`<p class="small muted">図: ${esc(p.figure)}</p>`:''}${figHtml(sid,pf?.question)}</div>
${(h=>`<details class="hint"><summary>ヒント</summary><div class="r-body">${h.length?h.map(x=>`<p>${md(esc(String(x).split(/(?<=。)/)[0]))}</p>`).join(''):'<p class="muted small">この問題には、ヒントとして出せる方針がない。</p>'}</div></details>${h.length?`<details class="plan"><summary>方針</summary><div class="r-body">${h.map(x=>`<p>${md(esc(x))}</p>`).join('')}</div></details>`:''}`)(hintOf(s,p))}
${inner}
${(p.review2||p.review)?.issues?.length?`<p class="small muted">査読メモ: ${esc((p.review2||p.review).issues.join(' / '))}</p>`:''}
${e.footnote?`<p class="foot">※ ${esc(e.footnote)}</p>`:''}
<div class="pnav">${prev?`<a href="#p${esc(prev.id)}">← ${esc(problemLabel(prev.id))}</a>`:'<span></span>'}${next?`<a href="#p${esc(next.id)}">${esc(problemLabel(next.id))} →</a>`:'<a href="#related">関連する過去問 →</a>'}</div>
</section>`;
  }).join('');
  const gr=s.grading;
  const grading=gr?`<section class="card page" id="grading" data-label="照合"><div class="card-h"><h2>解答PDFとの照合</h2></div><p class="muted small">${esc(gr.note||'')} 一致 ${gr.parts.filter(x=>x.verdict==='match').length}／部分一致 ${gr.parts.filter(x=>x.verdict==='partial').length}／不一致 ${gr.parts.filter(x=>x.verdict==='mismatch').length}／不明 ${gr.parts.filter(x=>x.verdict==='unclear').length}</p>${gr.parts.map(x=>`<p class="small"><b>${esc(x.label)}</b> ${esc({match:'一致',partial:'部分一致',mismatch:'不一致',unclear:'不明'}[x.verdict]||x.verdict)}　<span class="muted">${esc(x.note)}</span></p>`).join('')}</section>`:'';
  // Related papers as tiles: the same course first, then the same teacher, then courses with the same stem.
  const rel=relatedPapers(store,s,{limit:12});
  const kindOf=x=>(String(x.label||'').normalize('NFKC').match(/中間|期末|再試験?|追試験?|小テスト|演習/)||[])[0]||'';
  const tile=(x,sub)=>`<a class="tile" href="${pageLink(x)}"><span class="t-y">${esc(x.year||'年度不明')}${kindOf(x)?`<span class="t-k">${esc(kindOf(x))}</span>`:''}</span><span class="t-t">${esc(sub)}</span>${x.editorial?.headline?`<span class="t-h">${esc(x.editorial.headline)}</span>`:''}</a>`;
  const relHtml=[
    rel.sameCourse.length&&`<h3>同じ講義のほかの年度${rel.sameCourseTotal>rel.sameCourse.length?`（新しい順に${rel.sameCourse.length}件／全${rel.sameCourseTotal}件）`:''}</h3><div class="tiles">${rel.sameCourse.map(x=>tile(x,x.teacher||'')).join('')}</div>`,
    rel.unsolved.length&&`<h3>解答はまだ・原本のみ（${rel.unsolvedTotal}件）</h3><ul class="plain">${rel.unsolved.map(e=>`<li><a href="${esc(safeHref(openUrl(e)))}" rel="noopener" target="_blank">${esc([e.year,e.teacher,e.label].filter(Boolean).join('　'))}</a></li>`).join('')}</ul>`,
    rel.sameTeacher.length&&`<h3>${esc(teacherLabel(rel.teacher)||'この先生')}の別の講義</h3><div class="tiles">${rel.sameTeacher.map(x=>tile(x,rel.titleOf(x))).join('')}</div>`,
    rel.related.length&&`<h3>関連する講義</h3><div class="tiles">${rel.related.map(x=>tile(x,`${rel.titleOf(x)}　${x.teacher||''}`)).join('')}</div>`
  ].filter(Boolean).join('');
  const related=`<section class="card page" id="related" data-label="関連"><div class="card-h"><h2>関連する過去問</h2></div>${relHtml||'<p class="muted small">この紙のほかに解答のある過去問はまだない。</p>'}</section>`;
  const back=`<footer class="foot-nav">${c?`<a href="/bot/c/${encodeURIComponent(c.lectureNo||c.id)}">講義の詳細</a>`:''}<span class="muted">LINEで「${esc(c?.lectureNo||courseTitle)}」と送ると続きから聞けます。</span></footer>`;
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${esc(title)} | 過去問 AI解答</title>${katex}<link rel="stylesheet" href="${ASSETS}exam.css?v=${ASSET_VER}"></head><body><div class="top"><div class="top-in"><span class="top-t">${esc(courseTitle)}<span class="top-y">${esc([year,teacher].filter(Boolean).join(' · '))}</span></span>${modes}</div>${tabs}</div><main><div class="page" id="about" data-label="概要">${head}${original}</div>${toolbar}${exambar}${body}${checkall}${grading}${related}${back}</main>${pager}</body></html>`;
}
