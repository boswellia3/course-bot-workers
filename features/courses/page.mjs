// 超詳細: one server-rendered page per course with everything the store holds and where each piece came from.
import {openUrl} from '../exams/hosted.mjs';
import {languageNameFromText,languageReviewRecords,languageRecordKindLabel,isVerifiedStudentReviewSummary,isOperatorApprovedSourceUnknownSummary} from '../requests/review-flow.mjs';
import {flagText,meta,availableExams} from '../chat/formatter.mjs';
import {evidenceOf} from './assessment.mjs';
import {rateTableHtml} from './rate-table.mjs';
import {sourceType,groupExams,groupReports,trendText,dedupeExams,isStudentReviewRecord} from '../chat/router.mjs';
import {normalize} from './store.mjs';
import {materialLinksForCourse} from '../study/study.mjs';
import {examCollection} from '../exams/exam-collection.mjs';
import {teacherLabel} from './teacher-name.mjs';
import {hasReviewText} from './review-collection.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const link=(u,label)=>u?`<a href="${esc(u)}" rel="noopener noreferrer" target="_blank">${esc(label||u)}</a>`:'';
const surname=t=>String(t||'').split(/[\s　]+/)[0];
const pct=x=>`${Math.round(x*1000)/10}%`;
const ASSETS='/bot/assets/';
function ratesSection(c){
  const rows=c.unitRates||[c.unitRate2025,c.unitRate].filter(Boolean);
  return `<section><h2>単位修得率</h2>${rows.length?rateTableHtml(rows):'<p class="muted">公開統計に同名科目がありません。</p>'}<p class="small muted">修得率 = 単位修得者数 ÷ 履修登録者数</p></section>`;
}
function assessmentSection(c){
  const s=c.assessmentInfo||{};
  const kinds=[flagText(c.flags),s.attendance==='none'?'出席の配点なし':s.attendanceWeight!=null?`出席・平常点 ${s.attendanceWeight}%`:s.attendance==='heavy'?'出席重視':s.attendance==='light'?'出席は軽い':s.attendance==='some'?'出席・平常点あり':'',s.bringIn===true?'持ち込み可':s.bringIn===false?'持ち込み不可':''].filter(Boolean);
  const facts=c.facts.filter(f=>f.excerpt&&['explicit_presence','explicit_absence'].includes(f.state));
  return `<section><h2>評価方法（公式シラバス）</h2>${kinds.length?`<p>${kinds.map(k=>`<span class="tag">${esc(k)}</span>`).join('')}</p>`:''}${c.assessment?`<div class="quote">${esc(c.assessment)}</div>`:'<p class="muted">評価方法の本文は未収録です。</p>'}${facts.length?`<p class="small muted">明記事項: ${facts.map(f=>`${esc(f.axis)}=${f.state==='explicit_presence'?'あり':'なし'}「${esc(String(f.excerpt).slice(0,80))}」`).join(' / ')}</p>`:''}<p class="small">${link(c.officialUrl,'公式シラバスを開く')}</p></section>`;
}
function examsSection(store,c){
  const collection=examCollection(store,c,{includeSources:false}),g={title:c.base||c.name,courses:collection.courses};
  const exams=dedupeExams(collection.items,Date.now());const restricted=exams.filter(e=>e.restricted),publicExams=exams.filter(e=>!e.restricted),verified=new Set(availableExams(publicExams,Date.now()));
  const a=c.examAnalysis;
  const analysis=a?`<div class="note"><b>出題傾向の分析</b>（本文を確認できた${a.verifiedContentCount}件、${(a.verifiedYears||[]).join('・')}年、類似度 ${esc(a.similarity)}、確信度 ${esc(a.confidence)}）<p>${esc(a.summary)}</p>${(a.stablePatterns||[]).map(x=>`<div class="claim">${esc(x.claim)}</div>`).join('')}${(a.eras||[]).map(e=>`<p class="small"><b>${esc(e.period)}</b> ${esc(e.pattern)}</p>`).join('')}<p class="small">${esc(a.studyUsefulness||'')}</p><p class="small muted">${esc(a.caveat||'')}</p></div>`:`<p class="muted">${esc(trendText(c,g,{listed:publicExams,years:[...new Set(publicExams.map(e=>e.year).filter(Boolean))].sort(),teachersByYear:[]}).slice(0,200))}</p>`;
  const sorted=[...publicExams];
  const rows=sorted.map(e=>`<div class="row"><div>${esc(e.year??'年度不明')}${e.teacher?`　${esc(e.teacher)}`:''}${verified.has(e)?' <span class="accent">✓本文確認済み</span>':''}<div class="small muted">${esc(e.label||'')}${e.relationship==='historical_title_variant'?'（旧名称の資料）':''}</div></div><div class="small">${link(openUrl(e),'開く')}</div></div>`).join('');
  const archive=publicExams.find(e=>/^https:\/\//.test(e.archivePage||''))?.archivePage;
  const restrictedRows=restricted.map(e=>`<div class="row"><div><span class="tag">非公開</span><div class="small muted">${esc(e.label||e.copyrightNotice||'著作権の判断により非表示')}</div></div></div>`).join('');
  return `<section><h2>過去問 ${publicExams.length}件</h2>${restrictedRows}${publicExams.length?analysis+rows+(archive?`<p class="small">${link(archive,'アーカイブページ')}</p>`:''):'<p class="muted">アーカイブに同名の資料がありません。</p>'}</section>`;
}
function reportsSection(store,c){
  const g=store.groups.get(c.baseKey)||{title:c.base,courses:[c]};
  const xReports=g.courses.flatMap(x=>x.reports.filter(r=>/^https:\/\/(?:www\.)?(?:x|twitter)\.com\//i.test(r.url||'')&&isStudentReviewRecord(r)));
  const reports=[...new Map([...groupReports(g),...xReports].filter(hasReviewText).map(r=>[r.url+'|'+r.year+'|'+r.teacher,r])).values()];
  const lang=languageNameFromText(c.name),extReviewUrls=new Set((c.externalReviews||[]).map(x=>x.url).filter(Boolean));const materials=lang?languageReviewRecords(store,lang,{courseId:c.id}).filter(x=>!extReviewUrls.has(x.url)):[];
  const items=reports.filter(r=>r.scope!=='teacher').map(r=>{const summary=isVerifiedStudentReviewSummary(r)||isOperatorApprovedSourceUnknownSummary(r)?r.summary:'';const original=summary?'':(r.fullText||r.sourceExcerpt||r.sourceExcerptText||(r.sourceExcerptVerified?r.excerpt:''));const label=isVerifiedStudentReviewSummary(r)?'学生投稿の要約':r.kindLabel||r.sourceLabel||sourceType(r.url);return `<div class="row"><div><span class="tag">${esc(label)}</span><span class="small muted">${esc([r.postedYear&&`${r.postedYear}年投稿`,r.sourceAcademicYear&&`${r.sourceAcademicYear}年度`,r.year&&!r.sourceAcademicYear&&`${r.year}年度`,r.teacher&&`担当 ${r.teacher}`,r.relationship&&r.relationship!=='exact_offering'&&r.relationship!=='historical_student_record'&&'一致未確認'].filter(Boolean).join('　'))}</span><h3>${esc(r.sourceTitle||r.fullHeading||'学生の記録')}</h3>${summary?`<div class="quote">${esc(summary)}</div>`:original?`<div class="quote">${esc(original).replace(/\n/g,'<br>')}</div>`:''}<div class="small">${link(r.url,r.sourceTitle||r.url||'出典')}</div></div></div>`}).join('');
  const materialRows=materials.map(x=>{const label=languageRecordKindLabel(x),original=x.fullText||x.sourceExcerpt||(x.sourceExcerptVerified?x.excerpt:'')||(isOperatorApprovedSourceUnknownSummary(x)?String(x.summary).trim():'');return `<div class="row"><div><span class="tag">${esc(label)}</span><span class="small muted">${esc([x.year&&`${x.year}年度`,x.teacher&&`担当 ${x.teacher}`,x.campus&&'外部レビュー'].filter(Boolean).join('　'))}</span><h3>${esc(x.title||'学生の記録')}</h3>${original?`<div class="quote">${esc(original).replace(/\n/g,'<br>')}</div>`:''}<div class="small">${link(x.url,x.campus?'外部レビューを開く':x.sourceLabel||x.title||'出典を開く')}</div></div></div>`}).join('');
  const tags=[...new Set(g.courses.flatMap(x=>x.reportTags))];
  const summaryUrls=new Set(reports.filter(isVerifiedStudentReviewSummary).map(r=>r.url));
  const extLinks=(c.externalReviews||[]).filter(l=>!summaryUrls.has(l.url));
  const extHtml=extLinks.map(l=>`<div class="row"><div><span class="tag">外部レビュー</span><span class="small muted">${l.titleMatchVerified?'':'先生のみ一致・科目名未確認'}</span><h3>${esc(l.name||'外部レビュー')}</h3><div class="small">${link(l.url,'原典を開く')}</div></div></div>`).join('');
  return `<section><h2>学生の記録 ${reports.filter(r=>r.scope!=='teacher').length+materials.length+extLinks.length}件</h2>${tags.length?`<p>${tags.map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</p>`:''}${extHtml}${items||(extHtml?'':'<p class="muted">学生の記録は未収録です。</p>')}${materials.length?`<h2>${esc(lang)}の学生の記録 ${materials.length}件</h2><p class="small muted">全件一覧：${link(`/bot/c/records/${encodeURIComponent(lang)}`,'開く')}</p>${materialRows}`:''}</section>`;
}
function fallbackTeacherSummaries(store,teacher){
  const byUrl=new Map(),key=normalize(teacher);
  for(const course of store.searchableCourses)for(const report of course.reports){
    if(!isVerifiedStudentReviewSummary(report)||normalize(report.teacher||'')!==key)continue;
    const previous=byUrl.get(report.url);
    if(!previous||report.scope==='teacher'&&previous.scope!=='teacher')byUrl.set(report.url,report);
  }
  return [...byUrl.values()];
}
function teachersSection(store,c){
  const blocks=c.teachers.map(t=>{
    const others=(store.pageIndex?.teachers.get(t.replace(/[\s　]+/g,''))||store.searchableCourses.filter(x=>x.teachers.some(y=>y.replace(/[\s　]+/g,'')===t.replace(/[\s　]+/g,'')))).filter(x=>x.id!==c.id);
    const summaries=store.pageIndex?store.pageIndex.reviewSummaries.get(normalize(t))||[]:fallbackTeacherSummaries(store,t);
    const q=encodeURIComponent(`"${t}" 講義`);
    const summaryRows=summaries.map(r=>`<div class="row"><div><span class="tag">学生投稿の要約</span><span class="small muted">${esc([r.postedYear&&`${r.postedYear}年投稿`,r.sourceAcademicYear&&`${r.sourceAcademicYear}年度`,r.teacher&&`担当 ${r.teacher}`].filter(Boolean).join('　'))}</span><h3>${esc(r.sourceTitle||r.sourceCourseName||'外部レビュー')}</h3>${r.sourceCourseName?`<p class="small muted">出典科目：${esc(r.sourceCourseName)}</p>`:''}<p>${esc(r.summary)}</p>${r.relationship==='teacher_only_course_unverified'?'<p class="small muted">先生のみ一致・科目名未確認</p>':''}${r.relationshipNote?`<p class="small muted">${esc(r.relationshipNote)}</p>`:''}<div class="small">${link(r.url,'出典を開く')}</div></div></div>`).join('');
    return `<div class="row row-block"><div class="top"><b>${esc(t)}</b><span class="small">${link(`https://x.com/search?q=${q}&f=live`,'Xで検索')}　${link(`https://search.yahoo.co.jp/realtime/search?p=${q}`,'Yahooリアルタイム')}</span></div><h3>学生投稿の要約</h3>${summaryRows||'<p class="small muted">確認済みの学生投稿要約はまだありません。</p>'}<p class="small">担当講義 ${others.length+1}件</p>${others.slice(0,8).map(x=>`<div class="small">・${link(`./${encodeURIComponent(x.lectureNo||x.id)}`,x.name)} <span class="muted">${esc([x.term,x.schedule].filter(Boolean).join(' '))}</span></div>`).join('')}</div>`;
  }).join('');
  return `<section><h2>担当教員</h2>${blocks||'<p class="muted">担当教員は未収録です。</p>'}</section>`;
}
// 公開問題あり: the practice sets the teachers publish (not exams).
function practiceSection(c){
  const sets=[...(c.practice||[])].sort((a,b)=>(b.year||0)-(a.year||0));if(!sets.length)return '';
  const first=(s,kinds)=>s.files.find(f=>kinds.includes(f.kind));
  const rows=sets.map(s=>{const pr=first(s,['problem','homework']),so=first(s,['problem_solution','solution','homework_solution']);return `<p>${esc([s.year,teacherLabel(s.teacher),s.session,s.classGroup?`（${s.classGroup}）`:''].filter(Boolean).join('　'))}<br><span class="small">${[pr&&link(pr.url,'問題'),so&&link(so.url,'解答例')].filter(Boolean).join('　')}</span></p>`}).join('');
  return `<section><h2>公開問題あり（${sets.length}回分）</h2><p class="small muted">先生が公開している演義の問題・宿題と解答例。過去問ではなく練習用。${sets[0].page?`出典：${link(sets[0].page,sets[0].pageTitle||'先生の公開ページ')}`:''}</p>${rows}</section>`;
}
function sectionsSection(store,c){
  const g=store.groups.get(c.baseKey);if(!g||g.courses.length<2)return '';
  return `<section><h2>同じ講義の他クラス ${g.courses.length-1}</h2>${g.courses.filter(x=>x.id!==c.id).map(x=>`<div class="row"><div>${link(`./${encodeURIComponent(x.lectureNo||x.id)}`,x.section||x.teachers.map(surname).join('・')||x.name)} <span class="small muted">${esc(x.teachers.join(' / '))}</span></div><div class="small muted">${esc([x.term,x.schedule].filter(Boolean).join(' '))}</div></div>`).join('')}</section>`;
}
export function renderCoursePage(store,key){
  const n=String(key||'').trim();
  const c=store.pageIndex?store.pageIndex.byKey.get(n):store.searchableCourses.find(x=>x.lectureNo===n||x.id===n||x.numbering===n);
  if(!c)return null;
  const title=`${c.name} | 講義詳細`;
  const head=`<section><div class="top"><span class="muted small">${esc(c.department||'')}${c.targetYear?`・配当 ${esc(c.targetYear)}`:''}</span><span class="muted small">No. ${esc(c.lectureNo||c.id)}</span></div><h1>${esc(c.name)}</h1><p class="accent">${esc(c.teachers.join('　'))}</p><p class="muted">${esc(meta(c))}${c.numbering?`　${esc(c.numbering)}`:''}</p></section>`;
  const evidenceCourse={...c,reports:c.reports.filter(r=>r.scope!=='teacher')};
  const evidence=`<section><h2>この頁の根拠</h2>${evidenceOf(evidenceCourse).map(it=>`<p><b>${esc(it.head)}</b><br><span class="small">${it.lines.map(esc).join('<br>')}</span>${it.url?`<br><span class="small">${link(it.url,it.label||'出典')}</span>`:''}</p>`).join('')}<p class="small muted">公式資料（シラバス・公開統計）と、学生アーカイブ・ブログ・SNSの記録を分けて示しています。学生の記録は年度や担当が違う可能性があります。</p></section>`;
  const materialLinks=materialLinksForCourse(store,c);const materials=materialLinks.hasMaterials?`<section><h2>資料・教材</h2><p class="small muted">この講義に関連する公式教材・公開練習問題があります。</p><p class="small">${link(`/bot/c/materials/${encodeURIComponent(c.id)}`,'資料にアクセスする')}</p></section>`:'';
  const body=head+assessmentSection(c)+ratesSection(c)+examsSection(store,c)+practiceSection(c)+materials+reportsSection(store,c)+teachersSection(store,c)+sectionsSection(store,c)+evidence;
  const masthead=`<header class="site-head"><a class="brand" href="/bot/wiki/recent"><img class="brand-logo" src="/bot/wiki/logo.png" alt="W" width="38" height="38"><span class="brand-text"><strong>CourseWiki</strong><span class="brand-sub">誰でも編集できる講義データベース</span></span></a></header>`;
  const siteFooter=`<footer class="site-footer"><span>本サービスは大学の公式サービスではありません。— CourseBot</span><span><a href="/bot/wiki/add-request">資料追加申請</a> ・ <a href="/bot/wiki/removal">削除申請</a> ・ <a href="/bot/c/terms">利用規約</a></span></footer>`;
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} — CourseWiki</title><link rel="stylesheet" href="${ASSETS}page.css?v=1"></head><body><main>${masthead}${body}<p class="small muted">LINEに戻って「${esc(c.lectureNo||c.name)}」と送ると、このカードから続けられます。</p>${siteFooter}</main></body></html>`;
}
export function renderNotFound(){
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>見つかりません | 講義詳細</title><link rel="stylesheet" href="${ASSETS}page.css?v=1"></head><body><main><section><h1>講義が見つかりません</h1><p class="muted">科目番号または登録IDでアクセスしてください。</p></section></main></body></html>`;
}
