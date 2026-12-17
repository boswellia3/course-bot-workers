// Unified past-exam list page for one course (across parallel sections): /bot/c/papers/<course id>.
// Aggregates archive entries, provided folders, and instructor links alongside any available AI solutions.
import {assetUrl} from '../../shared/paths.mjs';
import {openUrl} from './hosted.mjs';
import {solutionFor,sourceIdOf} from './exampage.mjs';
import {provenance} from '../courses/provenance.mjs';
import {dedupeExactSources} from './exact-duplicates.mjs';
import {examCollection} from './exam-collection.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const decodeSafe=s=>{try{return decodeURI(s)}catch{return s}};
const safeHref=u=>{const s=String(u||'');return /^https?:\/\//i.test(s)?encodeURI(decodeSafe(s)):'#'};
const ASSETS='/bot/assets/';
const VER=(()=>{try{return createHash('sha1').update(readFileSync(assetUrl('exam.css'))).digest('hex').slice(0,10)}catch{return '0'}})();
// Annotate when a folder name mentions a different term than the course's current term.
export const termNote=(e,c)=>{const t=(String(e.folder||'').match(/前期|後期/)||[])[0];return t&&c?.term&&!String(c.term).includes(t)?`${t}の資料（この講義は今年度${c.term}開講）`:''};
export function allPapers(store,c){
  const collection=examCollection(store,c,{includeSources:false}),g={title:c.base||c.name,key:collection.key,courses:collection.courses};
  return {g,papers:collection.items};
}
export function renderPapersPage(store,courseId){
  const c=store.byId.get(courseId)||store.courses.find(x=>x.lectureNo===courseId);if(!c)return null;
  const {g,papers}=allPapers(store,c);
  const publicCount=papers.filter(e=>!e.restricted).length;
  const solved=papers.filter(e=>e.relationship!=='provided_note'&&!e.restricted&&solutionFor(sourceIdOf(e))).length;
  const rows=papers.map(e=>{
    const provided=e.relationship==='provided_note',restricted=provided&&e.restricted;
    const sol=provided||restricted?null:solutionFor(sourceIdOf(e));const note=restricted?String(e.copyrightNotice||''): [provenance(e),termNote(e,c)].filter(Boolean).join(' ');
    const title=provided?(e.recordKind==='exam_scope_note'?'出題範囲メモ':'提供された出題情報'):e.kind==='answer'?'解答':'';
    const anchor=provided?` id="provided-${esc(sourceIdOf(e))}"`:'';
    const link=restricted?'':`<a href="${esc(safeHref(openUrl(e)))}" rel="noopener" target="_blank">${provided?'提供メモを開く':'原本を開く'}</a>${sol?`<a class="p-sol" href="/bot/exam/${encodeURIComponent(sol.sourceId)}">AI解答と解説</a>`:''}`;
    return `<li class="paper"${anchor}><div class="p-main"><span class="p-y">${esc(e.year||'年度不明')}</span><span class="p-t">${esc(e.teacher||'')}</span>${title?`<span class="p-k">${esc(title)}</span>`:''}</div>
<div class="p-label">${esc(e.label||'')}</div>
${link?`<div class="p-links">${link}</div>`:''}
${note?`<div class="p-note">${esc(note)}</div>`:''}</li>`}).join('');
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${esc(g.title)} 過去問 全${publicCount}件</title><link rel="stylesheet" href="${ASSETS}exam.css?v=${VER}"></head><body><main>
<header class="hero"><div class="crumbs">${esc(c.department||'')}${c.department?' · ':''}過去問</div><h1>${esc(g.title)}</h1>
<div class="chips"><span class="chip">公開資料 全${publicCount}件</span>${papers.length>publicCount?`<span class="chip">非公開案内 ${papers.length-publicCount}件</span>`:''}${solved?`<span class="chip engine primary">AI解答 ${solved}件</span>`:''}${g.courses.length>1?`<span class="chip">${g.courses.length}クラス共通</span>`:''}</div>
<p class="note">過去問アーカイブ・提供された過去問フォルダ・先生の公開ページ・ユーザー提供の出題情報。選択した担当の資料を優先し、その中で新しい年度から。</p></header>
<section class="card"><ul class="papers">${rows||'<li class="muted">収録なし</li>'}</ul></section>
<footer class="foot-nav"><a href="/bot/c/${encodeURIComponent(c.lectureNo||c.id)}">講義の詳細</a><span class="muted">LINEで「${esc(c.lectureNo||g.title)}」と送ると続きから聞けます。</span></footer>
</main></body></html>`;
}
