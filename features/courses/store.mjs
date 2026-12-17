import {REPO} from '../../shared/paths.mjs';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import './course-logic.js';
import {readAssessment} from './assessment.mjs';
import {existsSync} from 'node:fs';
import {examIdentityKey} from '../exams/exam-collection.mjs';
import {canonicalSourceId} from '../exams/exact-duplicates.mjs';
import {isVerifiedStudentReviewSummary} from '../requests/review-flow.mjs';
// Cached per string to avoid repeated Unicode normalization during store startup.
const normCache=new Map();
export const normalize=s=>{const k=String(s??'');let v=normCache.get(k);if(v===undefined){v=globalThis.CourseLogic.normalize(k).replace(/[\s・･ー‐–—()（）「」『』]/g,'');if(normCache.size>200000)normCache.clear();normCache.set(k,v)}return v};
// Class-section suffixes (e.g. "1A1", "2B3", "C101") mark parallel classes of one course.
const sectionSuffix=/(?:[\s,、]*(?:[1-4][A-Zφ]\d{1,2}|[A-Z]{2}\d{2}[a-z]?)|\s+[A-Z]\d{3,4})+\s*$/;
export const baseTitle=n=>String(n||'').replace(sectionSuffix,'').trim();
export const expandCampusReviewSummaries=(items,courses)=>{
  const withVerifiedSourceCourses=items.flatMap(x=>{
    if(x.scope==='teacher'&&x.relationship==='same_teacher_other_course'){
      const source=courses.get(x.sourceCourseId),teacherKey=normalize(x.teacher),sourceNameKey=normalize(baseTitle(source?.name));
      if(source&&teacherKey&&sourceNameKey&&sourceNameKey===normalize(baseTitle(x.sourceCourseName))&&
        (source.teachers||[]).some(name=>normalize(name)===teacherKey)){
        return [x,{...x,scope:'course',courseId:source.id,courseName:source.name,targetCourseId:source.id,targetCourseName:source.name,
          relationship:'historical_student_record',relationshipNote:null}];
      }
      return [x];
    }
    return [x];
  });
  return withVerifiedSourceCourses.flatMap(x=>{
    const source=courses.get(x.courseId);
    if(x.scope!=='course'||!source||!String(x.teacher||'').trim())return [x];
    const teacherKey=normalize(x.teacher),titleKey=normalize(baseTitle(source.name));
    if(!teacherKey||!titleKey||!(source.teachers||[]).some(name=>normalize(name)===teacherKey))return [x];
    return [x,...[...courses.values()].filter(target=>target.id!==x.courseId&&
      normalize(baseTitle(target.name))===titleKey&&
      (target.teachers||[]).some(name=>normalize(name)===teacherKey)
    ).map(target=>({...x,courseId:target.id,targetCourseId:target.id,targetCourseName:target.name}))];
  });
};
export const sectionCode=n=>{const m=String(n||'').match(sectionSuffix);return m?m[0].replace(/^[\s,、]+/,'').trim():''};
export const safeUrl=s=>{const u=globalThis.CourseLogic.safeUrl(s);return u.startsWith('https://')?u:'';};
const read=(root,file)=>JSON.parse(readFileSync(new URL(file,root),'utf8'));
// Hosts known to serve the same file over https when an archive lists it as http.
const HTTPS_OK=/^http:\/\/(archive\.example\.com)\//;
const httpsOf=u=>String(u||'').replace(HTTPS_OK,'https://$1/');
export function loadStore(root=REPO) {
  const opt=f=>existsSync(new URL(f,root))?read(root,f):null;
  const sampleFallback=()=>{
    const s=opt('data/courses/sample-course.json');
    if(!s)return {generatedAt:'sample',records:[]};
    return {generatedAt:'sample',records:[{id:s.id||'sample-001',n:s.name||'サンプル講義I',y:s.year||2026,t:s.term||'前期',s:s.schedule||'',d:s.department||'教養科目',i:s.teachers||[],u:s.officialUrl||'https://university.example.edu/syllabus?lectureNo=00001',a:s.assessment||'',c:s.credits??2,f:s.flags||'F',g:s.level||''}]};
  };
  const catalog=opt('data/courses/catalog-web-v2.json')||sampleFallback();
  const details=opt('data/courses/pilot-course-details.json')||{courses:[]};
  const enrichment=opt('data/courses/pilot-enrichment.json')||{courses:[]};
  const lifecycle=opt('data/courses/pilot-lifecycle.json')||{courses:[]};
  const search=opt('data/courses/pilot-search-results.json')||{results:[]};
  const extras=opt('data/courses/evidence-extension.json')||{numberings:{},records:[]};
  const examData=opt('data/exams/past-exams-web-v2.json')||{records:[]};
  const students=opt('data/reviews/student-sources-web-v2.json')||{courses:[]};
  const access=opt('data/exams/link-checks.json')||{};
  const reportTags=opt('data/reviews/report-tags.json')||{};
  // Official pass statistics, aggregated per (faculty, title).
  const unitStats=opt('data/courses/unit-rates-2024.json')||{rows:[],source:null,year:null};
  const facultyMap={};
  // Optional enrichment datasets: social posts, instructor summaries, exam analyses,
  // annual enrollment stats, target year metadata, and historical title relations.
  const xPosts=opt('data/reviews/x-posts-web-v1.json'),profiles=opt('data/courses/instructor-summaries-web-v1.json'),analysis=opt('data/exams/past-exam-analysis-web-v1.json'),stats2025=opt('data/courses/enrollment-stats-2025-web-v1.json'),eligibility=opt('data/courses/course-eligibility-web-v1.json'),relations=opt('data/courses/course-relations-web-v1.json');
  const xByCourse=new Map((xPosts?.courses||[]).map(c=>[c.courseId,c.items]));
  const analysisByCourse=new Map((analysis?.records||[]).filter(r=>r.status==='complete').map(r=>[r.courseId,r]));
  const stats2025ByCourse=new Map((stats2025?.records||[]).map(r=>[r.courseId,r]));
  const eligibilityByCourse=new Map((eligibility?.records||[]).map(r=>[r.courseId,r.targetYear]));
  const relationsByCourse=new Map((relations?.records||[]).map(r=>[r.courseId,r]));
  // External exam archive links (optional).
  const archiveLinks=opt('data/exams/archive-links-v1.json');
  const archiveCatalog=opt('data/exams/archive-catalog-v1.json');
  const archivePages=new Map((archiveLinks?.pages||[]).map(p=>[p.archiveCourseName,p]));
  const archiveByCourse=new Map();for(const l of archiveLinks?.links||[]){if(!archiveByCourse.has(l.courseId))archiveByCourse.set(l.courseId,[]);archiveByCourse.get(l.courseId).push(l)}
  // Secondary archive sources (data/exams/source-links-v1.json), skipping items flagged as duplicates.
  const sourceLinks=opt('data/exams/source-links-v1.json');
  const sourcePages=new Map((sourceLinks?.pages||[]).map(p=>[p.source+'|'+p.courseName,p]));
  const sourceByCourse=new Map();for(const l of sourceLinks?.links||[]){if(!sourceByCourse.has(l.courseId))sourceByCourse.set(l.courseId,[]);sourceByCourse.get(l.courseId).push(l)}
  // Unmatched archive pages (renamed, predecessor, or historical-only titles).
  const unmatchedPages=new Map();
  for(const u of sourceLinks?.unmatched||[]){if(!u.items)continue;const k=u.source+'|'+u.courseName;const prev=unmatchedPages.get(k);unmatchedPages.set(k,prev?{...prev,files:prev.files+u.files,lastYear:Math.max(prev.lastYear||0,u.lastYear||0)||null,items:[...prev.items,...u.items]}:u)}
  // Optional external review directory links (data/reviews/external-review-links-v1.json), matched by title and teacher.
  const ROMAN=['i','ii','iii','iv'];
  const extReviewKeys=name=>{const k=normalize(baseTitle(name)).replace(/(?<=\D)([1-4])(?=\D|$)/g,(_,d)=>ROMAN[d-1]);return k.includes('?')?ROMAN.map(r=>k.replace('?',r)):[k]};
  const extReviewsByTitle=new Map();for(const l of opt('data/reviews/external-review-links-v1.json')?.lessons||[])for(const k of extReviewKeys(l.name)){if(!k)continue;if(!extReviewsByTitle.has(k))extReviewsByTitle.set(k,[]);extReviewsByTitle.get(k).push(l)}
  // Instructor names may appear abbreviated (e.g. 「山田太郎」「佐藤」「鈴木他」); match on surname (>=2 chars).
  const surnames=ts=>ts.map(t=>String(t).trim().split(/[\s　]+/)[0]).map(normalize).filter(t=>t.length>=2);
  const manual=opt('data/exams/source-links-manual-v1.json');
  const sourceReasons={...(sourceLinks?.reasons||{}),...(manual?.reasons||{})};
  const oldTitles=new Map();
  // Names in archive collections that have not been tied to a current course. Keep this
  // catalog separate from course.exams so an unverified historical name never implies
  // that its files belong to a current offering.
  const archiveIndex=[];
  const archiveSearchKeys=new Set();
  const addArchiveSearch=(source,name,page)=>{
    const rawItems=page.items||page.resources||[];
    const items=rawItems.filter(e=>!e.duplicateOfPrimary&&safeUrl(httpsOf(e.url||'')));
    if(!items.length)return;
    const key=source+'|'+name;
    if(archiveSearchKeys.has(key))return;
    archiveSearchKeys.add(key);
    const id=createHash('sha256').update(key).digest('hex').slice(0,16);
    archiveIndex.push({id,source,sourceLabel:page.sourceLabel||page.source||source,name,page:page.page||page.archivePage||null,
      files:items.length,lastYear:page.lastYear||Math.max(0,...items.map(e=>Number(e.year||e.academicYear)||0))||null,
      items:items.map(e=>({sourceId:e.sourceId||null,label:e.label||'',year:e.year??e.academicYear??null,teacher:e.teacher||e.instructor||null,
        url:safeUrl(httpsOf(e.url)),formatHint:e.formatHint||(e.kind==='PDF'?'pdf':e.kind==='Image'?'image':null),restricted:Boolean(e.restricted)}))});
  };
  const manualBySourceName=new Map((manual?.entries||[]).map(e=>[e.source+'|'+e.archiveName,e]));
  const linkedArchiveNames=new Set((archiveLinks?.links||[]).map(x=>x.archiveCourseName));
  for(const p of archiveCatalog?.pages||[])if(!linkedArchiveNames.has(p.archiveCourseName))addArchiveSearch('archive',p.archiveCourseName,{...p,source:'archive',sourceLabel:'過去問アーカイブ'});
  for(const p of archiveCatalog?.unmatchedPages||[])addArchiveSearch('archive',p.archiveCourseName,{...p,source:'archive',sourceLabel:'過去問アーカイブ'});
  for(const u of sourceLinks?.unmatched||[]){
    const m=manualBySourceName.get(u.source+'|'+u.courseName);
    // Manual same/renamed/predecessor decisions already appear on current course results.
    // no_current and not-yet-reviewed names remain discoverable without asserting identity.
    if(m&&m.decision!=='no_current')continue;
    addArchiveSearch(u.source,u.courseName,u);
  }
  for(const e of manual?.entries||[]){
    const k=e.source+'|'+e.archiveName;const p=unmatchedPages.get(k);if(!p)continue;
    const key=normalize(e.archiveName.replace(/[(（][^)）]*[)）]/g,''));
    if(key&&key!=='others'){if(!oldTitles.has(key))oldTitles.set(key,{name:e.archiveName,pages:[],courseIds:[]});const o=oldTitles.get(key);o.pages.push(p);o.courseIds.push(...e.courseIds)}
    if(e.decision==='no_current')continue;
    if(!sourcePages.has(k))sourcePages.set(k,p);
    const relation=e.decision==='same'?'manual_same':e.decision==='renamed'&&e.confidence!=='low'?'manual_renamed':'manual_predecessor';
    for(const id of e.courseIds){if(!sourceByCourse.has(id))sourceByCourse.set(id,[]);sourceByCourse.get(id).push({source:e.source,courseId:id,sourceCourseName:e.archiveName,relation,confidence:e.confidence})}
  }
  // Files people handed over directly (data/exams/provided-exams-v1.json): served from the media volume, source unknown.
  const provided=opt('data/exams/provided-exams-v1.json');
  const providedNotes=opt('data/exams/user-provided-exam-notes-v1.json');
  const historicalNotes=new Map();
  for(const e of providedNotes?.items||[])if(e.historicalOnly&&!e.restricted&&!e.courseIds?.length&&e.sourceCourseName){
    if(!historicalNotes.has(e.sourceCourseName))historicalNotes.set(e.sourceCourseName,[]);
    historicalNotes.get(e.sourceCourseName).push({...e,formatHint:'pdf'});
  }
  for(const [name,items] of historicalNotes)addArchiveSearch('student-record-pdf',name,{sourceLabel:'受講記録から再構成した出題情報',items});
  const reportedAssignments=opt('data/exams/reported-assignments-v1.json');
  // Exams teachers publish on their own pages (data/exams/web-exams-v1.json), attached to this year's courses of the same title.
  const webExams=opt('data/exams/web-exams-v1.json');
  // Practice sets (演義の問題・宿題と解答例) teachers publish, attached by title (data/study/practice-v1.json).
  const practice=opt('data/study/practice-v1.json');
  const practiceByTitle=new Map();for(const x of practice?.sets||[]){const k=normalize(x.course);if(!practiceByTitle.has(k))practiceByTitle.set(k,[]);practiceByTitle.get(k).push(x)}
  const instructorProfiles=new Map((profiles?.profiles||[]).filter(p=>p.state==='complete').map(p=>[normalize(p.n),p]));
  // Every collected annual edition, including older years; adding a verified file needs no code-year allowlist.
  const coursesDir=new URL('data/courses/',root);
  const pastStats=existsSync(coursesDir)?readdirSync(coursesDir).filter(f=>/^unit-rates-\d{4}\.json$/.test(f)&&f!=='unit-rates-2024.json').sort().reverse().map(file=>{
    const stats=read(root,'data/courses/'+file);
    if(stats.year!==Number(file.match(/\d{4}/)[0])||!Array.isArray(stats.rows))throw Error('Invalid annual unit-rate dataset: '+file);
    return stats;
  }):[];
  const indexOf=stats=>{const m=new Map();for(const r of stats.rows){const k=(facultyMap[r.faculty]||r.faculty)+'|'+normalize(baseTitle(r.title));const prev=m.get(k);if(prev){prev.registered+=r.registered;prev.earned+=r.earned;prev.classes+=r.classes}else m.set(k,{registered:r.registered,earned:r.earned,classes:r.classes,page:r.page,title:r.title})}return m};
  const pastIndexes=pastStats.map(s=>({stats:s,index:indexOf(s)}));
  const unitIndex=new Map();
  for(const r of unitStats.rows){const k=(facultyMap[r.faculty]||r.faculty)+'|'+normalize(baseTitle(r.title));const prev=unitIndex.get(k);if(prev){prev.registered+=r.registered;prev.earned+=r.earned;prev.classes+=r.classes}else unitIndex.set(k,{registered:r.registered,earned:r.earned,classes:r.classes,page:r.page,title:r.title})}
  const map=new Map();
  for(const r of catalog.records) {
    let lectureNo=null;try{lectureNo=new URL(r.u).searchParams.get('lectureNo');}catch{}
    map.set(r.id,{id:r.id,name:r.n,year:r.y,term:r.t,schedule:r.s,department:r.d,teachers:r.i||[],officialUrl:safeUrl(r.u),lectureNo,facts:[],reports:[],exams:[],metadataSource:'catalog-web-v2.json',numbering:null,assessment:r.a||'',credits:r.c??null,flags:r.f||'',level:r.g||''});
  }
  for(const d of details.courses){
    const e=enrichment.courses.find(x=>x.courseId===d.courseId), l=lifecycle.courses.find(x=>x.courseId===d.courseId), m=e?.officialMetadata?.fields||{};
    const c=map.get(d.courseId)||{id:d.courseId,name:d.courseName,year:d.academicYear,term:d.term,teachers:[],reports:[],exams:[],facts:[],officialUrl:safeUrl(e?.officialUrl)};
    Object.assign(c,{name:d.courseName,year:d.academicYear,term:d.term,schedule:m.timeslot||c.schedule,teachers:m.instructors?.map(i=>i.name)||c.teachers,numbering:extras.numberings[d.courseId]?.value||null,lifecycle:l,legacySearch:search.results.filter(x=>x.courseId===d.courseId)});
    c.facts=Object.entries(d.attributes).map(([axis,f])=>({axis,state:f.state,excerpt:f.evidence,sourceHash:f.locator?.sourceHash,locator:f.locator,year:d.academicYear,term:d.term,teacher:null,kind:'official'}));
    for(const r of e?.studentVoices?.items||[]) c.reports.push({year:r.academicYear??null,teacher:r.teacher??null,sourceExcerpt:r.sourceExcerpt??null,excerpt:r.sourceExcerpt??null,summary:r.summary||r.japaneseSummary,sourceTitle:r.sourceTitle||r.title,url:safeUrl(r.url),publishedAt:r.date,relationship:r.relationship});
    c.exams.push(...(e?.pastExams?.items||[]));map.set(c.id,c);
  }
  for(const r of examData.records)map.get(r.courseId)?.exams.push(...r.items);
  const sections=opt('data/courses/student-sections-v1.json')?.sections||{};
  // Additional manually curated student records (data/reviews/student-sources-extra-v1.json).
  const extraStudents=opt('data/reviews/student-sources-extra-v1.json')?.courses||[];
  const campusReviewSummaryData=opt('data/reviews/campus-review-summaries-v1.json');
  const campusReviewSummaries=(campusReviewSummaryData?.items||[]).filter(x=>{
    if(x?.kind!=='student_review_summary'||x?.summaryBy!=='ai'||x?.summaryVerified!==true||!String(x?.summary||'').trim())return false;
    if(['fullText','sourceExcerpt','sourceExcerptText','excerpt','text'].some(k=>String(x?.[k]||'').trim()))return false;
    const c=map.get(x.courseId);if(!c||!['course','teacher'].includes(x.scope))return false;
    return Boolean(safeUrl(x.sourceURL||x.url));
  });
  const expandedCampusReviewSummaries=expandCampusReviewSummaries(campusReviewSummaries,map);
  const languageRecords=opt('data/reviews/language-records-v1.json')?.items||[];
  // Approved user reviews (data/reviews/user-reviews-v1.json).
  const userReviewData=opt('data/reviews/user-reviews-v1.json');
  const userReviews=(userReviewData?.reviews||[]).flatMap((u,i)=>{
    const courseIds=Array.isArray(u.courseIds)&&u.courseIds.length?u.courseIds:u.courseId?[u.courseId]:[];
    return courseIds.map(courseId=>({courseId,items:[{id:u.id||`line-review-${i}`,kind:u.kind||'LINEのユーザー評価',kindLabel:u.kindLabel||u.sourceLabel||'LINEのユーザー評価',url:u.sourceUrl?safeUrl(u.sourceUrl):u.sourceLabel==='出典不明'?null:`https://bot.example.com/bot/c/${courseId}#line-review-${i}`,title:u.title||u.sourceLabel||'LINEで投稿されたユーザー評価',reportedCourseName:u.courseName,sourceCourseName:u.sourceCourseName||u.courseName,academicYear:u.academicYear??(Number(String(u.at||'').slice(0,4))||null),teacher:u.teacher||null,sourceLabel:u.sourceLabel||null,summary:u.summary||u.text||'',summaryApproved:u.summaryApproved===true,fullText:u.summaryApproved===true?null:(u.fullText??u.text??null),relationship:u.relationship||'exact_offering'}]}));
  });
  for(const r of [...students.courses,...extraStudents,...userReviews])for(const s of r.items){
    map.get(r.courseId)?.reports.push({id:s.id||null,kind:s.kind||null,kindLabel:s.kindLabel||null,sourceLabel:s.sourceLabel||null,summaryApproved:s.summaryApproved===true,fullText:s.fullText||sections[s.id]?.text||null,cardSummary:Boolean(s.fullText||s.linkOnly),fullHeading:sections[s.id]?.heading||null,year:s.academicYear??null,sourceAcademicYear:s.academicYear??null,teacher:s.teacher??s.instructorName??null,sourceCourseName:s.sourceCourseName??null,sourceExcerpt:s.sourceExcerpt??null,excerpt:s.sourceExcerpt??null,summary:s.summary,sourceTitle:s.title,url:s.url?safeUrl(s.url):null,publishedAt:s.publishedAt??null,relationship:s.relationship});
  }
  for(const x of expandedCampusReviewSummaries){
    map.get(x.courseId)?.reports.push({id:x.id,kind:x.kind,kindLabel:'学生投稿の要約',summaryBy:x.summaryBy,summaryVerified:x.summaryVerified,
      summary:String(x.summary).trim(),sourceTitle:x.sourceTitle||x.title||'外部レビューサイト',title:x.title||x.sourceTitle||x.sourceCourseName||'外部レビューサイト',
      sourceCourseName:x.sourceCourseName||null,sourceType:x.sourceType||'外部レビューサイト',url:safeUrl(x.sourceURL||x.url),
      sourceAcademicYear:x.sourceAcademicYearVerified===true&&Number.isInteger(x.sourceAcademicYear)?x.sourceAcademicYear:null,sourceAcademicYearVerified:x.sourceAcademicYearVerified===true,sourceAcademicYearBasis:x.sourceAcademicYearBasis||null,postedYear:x.postedYear??null,publishedAt:x.postedDate||null,
      teacher:x.teacher||null,scope:x.scope,courseId:x.courseId,courseName:x.courseName||map.get(x.courseId)?.name||null,
      sourceCourseId:x.sourceCourseId||null,targetCourseId:x.targetCourseId||null,targetCourseName:x.targetCourseName||null,
      relationship:x.relationship||'historical_student_record',relationshipNote:x.relationshipNote||null,campus:true});
  }
  for(const r of extras.records){
    const c=map.get(r.courseId);if(!c)throw Error('Unknown extension course');
    if(r.kind==='student')c.reports.push(r);else c.facts.push(r);
  }
  for(const c of map.values()){
    c.exams=[...new Map(c.exams.filter(e=>safeUrl(e.url)).map(e=>[e.url,{...e,url:safeUrl(e.url),year:e.year??e.academicYear,teacher:e.teacher??e.instructor,access:access[e.url]}])).values()];
    c.reports=[...new Map(c.reports.filter(r=>r.url||r.summaryApproved===true&&r.sourceLabel==='出典不明').map(r=>[r.url?`${r.url}|${r.year}|${r.teacher}`:`no-source|${r.id}`,r])).values()];
    c.key=normalize(c.name);c.teacherKey=normalize(c.teachers.join(' '));c.departmentKey=normalize(c.department);
    if(!c.lectureNo){try{c.lectureNo=new URL(c.officialUrl).searchParams.get('lectureNo')||new URL(c.officialUrl).pathname.match(/syllabus-pdf\/(\d+)/)?.[1];}catch{}}
    c.idKey=normalize(c.id);c.lectureKey=normalize(c.lectureNo);c.numberingKey=normalize(c.numbering);
    c.base=baseTitle(c.name);c.baseKey=normalize(c.base);c.section=sectionCode(c.name);
    c.assessmentInfo=readAssessment(c.assessment,c.flags);
    const u=unitIndex.get(c.department+'|'+c.baseKey);
    c.unitRate=u&&u.registered>0?{year:unitStats.year,registered:u.registered,earned:u.earned,rate:u.earned/u.registered,classes:u.classes,page:u.page,statTitle:u.title,source:unitStats.source}:null;
    const s25=stats2025ByCourse.get(c.id);
    c.unitRate2025=s25&&s25.registeredTotal>0?{year:2025,registered:s25.registeredTotal,earned:s25.earnedTotal,rate:s25.earnedTotal/s25.registeredTotal,classes:s25.classes,source:{title:'大学公開 履修・単位修得統計（2025年度）',url:stats2025.sourceUrl}}:null;
    // Every year with official statistics, newest first (2025 per course, 2024 and earlier by faculty and title).
    const past=pastIndexes.map(({stats,index})=>{const p=index.get(c.department+'|'+c.baseKey);return p&&p.registered>0?{year:stats.year,registered:p.registered,earned:p.earned,rate:p.earned/p.registered,classes:p.classes,page:p.page,statTitle:p.title,source:stats.source}:null}).filter(Boolean);
    // 2025: the per-course match when there is one, else the same faculty-and-title match as the other years.
    if(!c.unitRate2025)c.unitRate2025=past.find(u=>u.year===2025)||null;
    c.unitRates=[c.unitRate2025,c.unitRate,...past.filter(u=>u.year!==2025)].filter(Boolean);
    c.targetYear=eligibilityByCourse.get(c.id)||null;
    c.examAnalysis=analysisByCourse.get(c.id)||null;
    c.xPosts=(xByCourse.get(c.id)||[]).filter(x=>/^https:\/\/(?:x|twitter)\.com\//.test(x.url||''));
    // X posts join the student records with their own caveat, so 評判 and 根拠 see them with the source type X.
    for(const x of c.xPosts)c.reports.push({year:x.createdAt?Number(String(x.createdAt).slice(0,4)):null,teacher:null,excerpt:null,summary:`${x.excerpt}${x.caveat?`（${x.caveat}）`:''}`,sourceTitle:`X @${x.author}${x.createdAt?' '+x.createdAt:''}`,url:x.url,publishedAt:x.createdAt||null,relationship:'historical_x_post'});
    const rel=relationsByCourse.get(c.id);
    if(rel)for(const e of rel.items||[])c.exams.push({...e,url:e.url,year:e.year??e.academicYear,teacher:e.teacher??e.instructor,relationship:'historical_title_variant',archivePage:rel.archivePage});
    for(const l of archiveByCourse.get(c.id)||[]){const p=archivePages.get(l.archiveCourseName);if(!p)continue;for(const e of p.items)c.exams.push({...e,relationship:'archive_'+l.relation,confidence:l.confidence,archiveCourseName:p.archiveCourseName,archivePage:p.archivePage,relationReason:archiveLinks.reasons?.[l.relation]||'',evidence:l.evidence||null})}
    for(const l of sourceByCourse.get(c.id)||[]){const p=sourcePages.get(l.source+'|'+l.sourceCourseName);if(!p)continue;for(const {kind,duplicateOfPrimary,...e} of p.items)if(!duplicateOfPrimary)c.exams.push({...e,url:httpsOf(e.url),formatHint:kind==='PDF'?'pdf':kind==='Image'?'image':null,relationship:'archive_'+l.relation,confidence:l.confidence,source:p.source,sourceLabel:p.sourceLabel,archiveCourseName:p.courseName,archivePage:p.page,relationReason:sourceReasons[l.relation]||''})}
    for(const e of provided?.items||[])if(e.courseIds?.includes(c.id))c.exams.push({...e,relationship:'provided',archivePage:null});
    for(const e of [...(providedNotes?.items||[]),...(reportedAssignments?.items||[])])if(e.courseIds?.includes(c.id))c.exams.push({...e,
      url:e.restricted?`https://bot.example.com/bot/c/papers/${encodeURIComponent(e.courseIds[0])}#provided-${e.sourceId}`:e.url,
      relationship:'provided_note',kind:'problem',formatHint:e.restricted?null:(e.file?.endsWith('.txt')?'text':'pdf'),archivePage:null});
    for(const e of webExams?.items||[])if(e.titles.some(t=>normalize(t)===c.baseKey))c.exams.push({...e,relationship:'web_teacher_page',archivePage:e.page});
    c.practice=practiceByTitle.get(normalize(baseTitle(c.name)))||[];
    {const ts=surnames(c.teachers);c.externalReviews=(extReviewsByTitle.get(c.baseKey)||[]).filter(l=>{const lt=normalize(l.teacher);return ts.some(t=>lt.includes(t))}).map(l=>({url:l.url,name:l.name,count:l.count,teacher:l.teacher,titleMatchVerified:!String(l.name||'').includes('?')&&extReviewKeys(l.name).includes(c.baseKey)}))}
    c.profiles=c.teachers.map(t=>instructorProfiles.get(normalize(t))).filter(Boolean);
    c.exams=[...new Map(c.exams.filter(e=>safeUrl(e.url)).map(e=>[e.url,{...e,url:safeUrl(e.url),access:e.access??access[e.url]}])).values()];
    c.reportTags=[...new Set(c.reports.flatMap(r=>{const text=r.excerpt||r.summary;return text?reportTags[createHash('sha256').update(String(text)).digest('hex').slice(0,16)]||[]:[]}))];
  }
  const courses=[...map.values()];
  const searchableCourses=courses.filter(c=>c.lectureNo||c.numbering);
  // Graduate courses are excluded from default undergraduate searches unless requested explicitly.
  const mainCourses=searchableCourses.filter(c=>c.level!=='graduate');
  // Class sections are listed in a stable order: by section code (natural), then schedule, then name.
  // Reuse one Intl.Collator instance across the sort for performance.
  const natural=new Intl.Collator('ja',{numeric:true}).compare;
  searchableCourses.sort((a,b)=>natural(a.baseKey,b.baseKey)||natural(a.section,b.section)||natural(String(a.schedule||''),String(b.schedule||''))||natural(a.name,b.name));
  const groups=new Map();for(const c of searchableCourses){if(!groups.has(c.baseKey))groups.set(c.baseKey,{title:c.base,key:c.baseKey,courses:[]});groups.get(c.baseKey).courses.push(c)}
  // Build once, before snapshotting. Public pages must not rescan the full
  // catalog for every professor and every exam collection on Workers' CPU budget.
  const examGroups=new Map(),pageIndex={byKey:new Map(),teachers:new Map(),reviewSummaries:new Map()};
  for(const c of searchableCourses){
    const examKey=examIdentityKey(c);if(!examGroups.has(examKey))examGroups.set(examKey,[]);examGroups.get(examKey).push(c);
    for(const key of [c.id,c.lectureNo,c.numbering])if(key&&!pageIndex.byKey.has(String(key)))pageIndex.byKey.set(String(key),c);
    for(const key of new Set(c.teachers.map(t=>t.replace(/[\s　]+/g,'')))){if(!pageIndex.teachers.has(key))pageIndex.teachers.set(key,[]);pageIndex.teachers.get(key).push(c)}
    for(const r of c.reports.filter(isVerifiedStudentReviewSummary)){
      const key=normalize(r.teacher||'');if(!pageIndex.reviewSummaries.has(key))pageIndex.reviewSummaries.set(key,new Map());
      const rows=pageIndex.reviewSummaries.get(key),previous=rows.get(r.url);
      if(!previous||r.scope==='teacher'&&previous.scope!=='teacher')rows.set(r.url,r);
    }
  }
  for(const [key,rows] of pageIndex.reviewSummaries)pageIndex.reviewSummaries.set(key,[...rows.values()]);
  const examBuckets=new Map(),examBucketTeacherNames=new Map();
  for(const [examKey,groupCourses] of examGroups){
    const rowCount=groupCourses.reduce((n,c)=>n+(c.exams||[]).length,0);if(rowCount<500)continue;
    const buckets=new Map(),teacherNamesPool=[],teacherNamesIndex=new Map();let ordinal=0;
    for(let courseIndex=0;courseIndex<groupCourses.length;courseIndex++)for(let examIndex=0;examIndex<(groupCourses[courseIndex].exams||[]).length;examIndex++){
      const c=groupCourses[courseIndex],entry=c.exams[examIndex];
      const rawId=entry?.sourceId??entry?.url??entry?.id,canonical=canonicalSourceId(rawId),bucketKey=String(canonical??entry?.url??'');
      if(!buckets.has(bucketKey))buckets.set(bucketKey,[]);
      const teacherNames=[entry.teacher,entry.instructor,...(entry.sources||[]).flatMap(source=>[source?.teacher,source?.instructor])].map(value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[\s　,、・･]/g,'')).filter(Boolean);
      const teacherNamesKey=JSON.stringify(teacherNames);let teacherNamesIndexValue=teacherNamesIndex.get(teacherNamesKey);
      if(teacherNamesIndexValue===undefined){teacherNamesIndexValue=teacherNamesPool.length;teacherNamesIndex.set(teacherNamesKey,teacherNamesIndexValue);teacherNamesPool.push(teacherNames)}
      buckets.get(bucketKey).push([courseIndex,examIndex,teacherNamesIndexValue,ordinal++]);
    }
    for(const variants of buckets.values())variants.sort((a,b)=>{
      const ae=groupCourses[a[0]].exams[a[1]],be=groupCourses[b[0]].exams[b[1]];
      return (Number(be.year)||0)-(Number(ae.year)||0)||String(ae.label||'').localeCompare(String(be.label||''),'ja')||a[3]-b[3];
    });
    examBuckets.set(examKey,buckets);examBucketTeacherNames.set(examKey,teacherNamesPool);
  }
  return {courses,searchableCourses,mainCourses,groups,examGroups,examBuckets,examBucketTeacherNames,pageIndex,byId:map,instructorProfiles,oldTitles,archiveIndex,languageRecords,version:createHash('sha256').update(JSON.stringify(['review-source-excerpt-v1-page-index-v1','campus-source-course-v2','exam-bucket-vfs-v1',unitStats,pastStats,stats2025,opt('data/exams/exact-duplicates-v1.json'),catalog.generatedAt,details,extras,students,sections,extraStudents,campusReviewSummaryData,languageRecords,access,archiveLinks,archiveCatalog,sourceLinks,manual,providedNotes,reportedAssignments,userReviewData,xPosts])).digest('hex').slice(0,16)};
}
export function factState(course,axis) {
  const f=course.facts.filter(f=>f.axis===axis && f.year===course.year && f.term===course.term && f.kind==='official' && f.sourceHash && f.locator && f.excerpt);
  const states=new Set(f.map(f=>f.state));
  if(states.has('conflict')||(states.has('explicit_presence')&&states.has('explicit_absence')))return 'conflict';
  if(states.has('explicit_presence'))return 'present';
  if(states.has('explicit_absence'))return 'absent';
  return 'unknown';
}
