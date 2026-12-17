const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const link=(url,label)=>url?`<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(label||url)}</a>`:'';
const LANGUAGE_NAMES=['ドイツ語','フランス語','スペイン語'];
const LANGUAGE_CODES={ドイツ語:'German',フランス語:'French',スペイン語:'Spanish'};
const isCampus=x=>Boolean(x?.campus);
const externalReviewUrl=value=>{try{const u=new URL(String(value||''));return /^https?:$/.test(u.protocol)?u.href:null}catch{return null}};
export const isVerifiedStudentReviewSummary=x=>{
  if(x?.kind!=='student_review_summary'||x?.summaryBy!=='ai'||x?.summaryVerified!==true||!String(x?.summary||'').trim())return false;
  if(['fullText','sourceExcerpt','sourceExcerptText','excerpt','text'].some(k=>String(x?.[k]||'').trim()))return false;
  return Boolean(externalReviewUrl(x.sourceURL||x.url));
};
export const isOperatorApprovedSourceUnknownSummary=x=>Boolean(x?.summaryApproved===true&&['出典不明','学生記事の要約'].includes(x?.sourceLabel)&&String(x?.summary||'').trim()&&['fullText','sourceExcerpt','sourceExcerptText','excerpt','text'].every(k=>!String(x?.[k]||'').trim()));
export function displayStudentReviewSummary(x){
  if(!isVerifiedStudentReviewSummary(x))return null;
  return {...x,url:externalReviewUrl(x.sourceURL||x.url),sourceTitle:x.sourceTitle||x.title||'外部レビュー',title:x.title||x.sourceTitle||'外部レビュー',kindLabel:'学生投稿の要約',campus:true,excerpt:'',sourceExcerpt:'',sourceExcerptText:'',fullText:'',text:undefined,summary:String(x.summary).trim()};
}
export const languageNameFromText=text=>LANGUAGE_NAMES.find(x=>String(text||'').includes(x))||null;
export const languageRecordsFor=(store,language,{lesson=null,courseId=null}={})=>{const code=LANGUAGE_CODES[language]||language,courseIds=new Set(Array.isArray(courseId)?courseId:courseId?[courseId]:[]);return Array.isArray(store.languageRecords)?store.languageRecords.filter(x=>x.language===code&&(lesson==null||Number(x.lesson)===Number(lesson))&&(!courseIds.size||!Array.isArray(x.courseIds)||x.courseIds.some(id=>courseIds.has(id)))):[]};
export const languageReviewRecords=(store,language,{lesson=null,courseId=null}={})=>languageRecordsFor(store,language,{lesson,courseId}).filter(x=>x.kind==='student_experience');
export const languageRecordKindLabel=x=>x?.sourceLabel||'学生の記録';
export function displayLanguageRecord(x){
  const kindLabel=languageRecordKindLabel(x);
  const campus=isCampus(x);
  return {...x,kindLabel,sourceTitle:x.title,excerpt:'',summary:isOperatorApprovedSourceUnknownSummary(x)?String(x.summary).trim():'',fullText:x.fullText||'',sourceExcerpt:x.sourceExcerpt||'',campus,relationship:x.relationship||'historical_language_experience'};
}
export function renderLanguageRecordsPage(store,language,{page=0,pageSize=20,lesson=null,courseId=null}={}){
  const all=languageReviewRecords(store,language,{lesson,courseId}),size=Math.max(1,Math.min(50,Number(pageSize)||20));
  const pages=Math.max(1,Math.ceil(all.length/size));const p=Math.max(0,Math.min(pages-1,Number(page)||0));
  const rows=all.slice(p*size,(p+1)*size).map(x=>{
    const kind=languageRecordKindLabel(x);
    const meta=[x.year&&`${x.year}年度`,x.teacher&&`担当 ${x.teacher}`].filter(Boolean).join('　');
    const original=x.fullText||x.sourceExcerpt||(x.sourceExcerptVerified?x.excerpt:'')||(isOperatorApprovedSourceUnknownSummary(x)?String(x.summary).trim():'');
    const safeHref=externalReviewUrl(x.url);
    return `<article class="row"><div><span class="tag">${esc(kind)}</span>${meta?`<span class="small muted"> ${esc(meta)}</span>`:''}<h3>${esc(x.title||'資料')}</h3>${original?`<div class="quote">${esc(original).replace(/\n/g,'<br>')}</div>`:''}${safeHref?`<p class="small">${link(safeHref,isCampus(x)?'外部レビューを開く':x.sourceLabel||x.title||'出典を開く')}</p>`:''}</div></article>`;
  }).join('');
  const suffix=lesson==null?'':`/lesson/${encodeURIComponent(lesson)}`;
  const nav=`<nav class="row">${p>0?link(`/bot/c/records/${encodeURIComponent(language)}${suffix}/${p-1}`,'前へ'):''}<span>${all.length?`${p*size+1}〜${Math.min((p+1)*size,all.length)}件 / `:''}${all.length}件</span>${p+1<pages?link(`/bot/c/records/${encodeURIComponent(language)}${suffix}/${p+1}`,'次へ'):''}</nav>`;
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(language)}の学生の記録 | 講義データベース</title><link rel="stylesheet" href="/bot/assets/page.css?v=1"></head><body><main><section><h1>${esc(language)}${lesson==null?'':` 第${esc(lesson)}課`}の学生の記録</h1>${nav}${rows||'<p class="muted">公開されている学生の記録はありません。</p>'}${nav}</section></main></body></html>`;
}
