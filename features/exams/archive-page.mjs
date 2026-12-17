import {assetUrl} from '../../shared/paths.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {openUrl} from './hosted.mjs';
import {dedupeExactSources} from './exact-duplicates.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const href=u=>{try{const x=new URL(u);return /^https?:$/.test(x.protocol)?encodeURI(decodeURI(x.href)):null}catch{return null}};
const version=(()=>{try{return createHash('sha1').update(readFileSync(assetUrl('exam.css'))).digest('hex').slice(0,10)}catch{return '0'}})();

// This page belongs to a source archive, not to an invented current-year course.
export function renderArchivePage(store,id){
  if(!/^[0-9a-f]{16}$/.test(String(id||'')))return null;
  const entry=(store.archiveIndex||[]).find(x=>x.id===id);if(!entry)return null;
  const items=dedupeExactSources(entry.items||[]).sort((a,b)=>(b.year||0)-(a.year||0)||String(a.label||'').localeCompare(String(b.label||''),'ja'));
  const source=href(entry.page);
  const rows=items.map(e=>{
    const url=e.restricted?null:href(openUrl(e));
    return `<li class="paper"><div class="p-main"><span class="p-y">${esc(e.year||'年度不明')}</span><span class="p-t">${esc(e.teacher||'')}</span></div><div class="p-label">${esc(e.label||'名称未収録')}</div>${e.restricted?`<p class="p-note">${esc(e.copyrightNotice||'非公開の資料です。')}</p>`:url?`<div class="p-links"><a href="${esc(url)}" target="_blank" rel="noopener">資料を開く</a></div>`:'<p class="p-note">利用できるリンクが未登録です。</p>'}</li>`;
  }).join('');
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(entry.name)} 保存資料</title><link rel="stylesheet" href="/bot/assets/exam.css?v=${version}"></head><body><main><header class="hero"><div class="crumbs">${esc(entry.sourceLabel||entry.source||'過去問の出所')}</div><h1>${esc(entry.name)}</h1><div class="chips"><span class="chip">全${items.length}件</span></div><p class="note">元の科目名と出所で保存されている資料の一覧です。年度・担当・資料名を確認して利用してください。</p>${source?`<p><a href="${esc(source)}" target="_blank" rel="noopener">元の掲載ページ</a></p>`:''}</header><section class="card"><ul class="papers">${rows||'<li class="muted">この記録には資料リンクがありません。</li>'}</ul></section><footer class="foot-nav"><span class="muted">LINEで「${esc(entry.name)}の過去問」と送ると、この出所の資料を検索できます。</span></footer></main></body></html>`;
}
