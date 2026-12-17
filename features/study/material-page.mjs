import {materialLinksForCourse} from './study.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safe=u=>{try{const x=new URL(u);return /^https?:$/.test(x.protocol)?x.href:null}catch{return null}};
export function renderMaterialsPage(store,key,{page=0,lesson=null}={}){
 const course=store.byId?.get(key)||store.searchableCourses?.find(c=>c.lectureNo===key);
 const language=['中国語','英語','ドイツ語','フランス語','スペイン語'].find(x=>x===key);
 if(!course&&!language)return null;
 const material=materialLinksForCourse(store,course||{name:language,base:language,practice:[]});
 const all=[...new Map([...(material.languageItems||[]),...(material.courseMaterials||[]).filter(x=>x.kind!=='assessment_shelf'),...(material.assessments||[])].map(x=>[x.url||x.command||x.id,x])).values()].filter(x=>lesson==null||Number(x.lesson)===Number(lesson));
 if(!all.length)return null;
 const size=20,pages=Math.ceil(all.length/size),p=Math.max(0,Math.min(pages-1,Math.floor(Number(page)||0)));
 const base='/bot/c/materials/'+encodeURIComponent(key)+(lesson==null?'':`/lesson/${encodeURIComponent(lesson)}`);
 const nav=`<nav class="row">${p?`<a href="${base}/${p-1}">前へ</a>`:''}<span>${p*size+1}〜${Math.min((p+1)*size,all.length)} / ${all.length}件</span>${p+1<pages?`<a href="${base}/${p+1}">次へ</a>`:''}</nav>`;
 const rows=all.slice(p*size,(p+1)*size).map(x=>{const url=safe(x.url);return `<article class="row"><div><span class="tag">${esc(x.subtype==='assessment'?(x.displayKind||'小テスト・課題・期末レポート'):x.subtype==='reference'?'語彙・参考資料':x.subtype==='exercise'?'練習問題':'教材・資料')}</span><h3>${esc(x.title||x.label||'資料')}</h3>${x.scope?`<p class="small muted">${esc(x.scope)}</p>`:''}${x.summary?`<p>${esc(x.summary)}</p>`:''}${x.caveat?`<p class="small muted">${esc(x.caveat)}</p>`:''}${url?`<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">資料を開く ↗</a></p>`:''}${safe(x.sourceUrl)?`<p class="small muted">出典：<a href="${esc(safe(x.sourceUrl))}" target="_blank" rel="noopener noreferrer">${esc(x.sourceLabel||'掲載元')}</a></p>`:''}${!url&&x.command?`<p class="small">LINEで「${esc(x.command)}」と送ると開けます。</p>`:''}</div></article>`}).join('');
 return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(course?.base||language)}の資料</title><link rel="stylesheet" href="/bot/assets/page.css?v=rate-table-v1"></head><body><main><section><h1>${esc(course?.base||language)}の資料${lesson==null?'':` 第${esc(lesson)}課`}</h1><p class="muted">利用できる教材・練習・参考資料への入口です。授業の課題や試験範囲は担当教員の指示を確認してください。</p>${nav}${rows}${nav}</section></main></body></html>`;
}
