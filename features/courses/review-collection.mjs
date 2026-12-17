import {displayStudentReviewSummary,isVerifiedStudentReviewSummary} from '../requests/review-flow.mjs';

const officialRecord=r=>/^official(?:_|$)/i.test(String(r?.kind||''))||/^official(?:_|$)/i.test(String(r?.sourceType||''))||/^official_/i.test(String(r?.relationship||''))||/(?:^|\.)university\.example\.edu$/i.test((()=>{try{return new URL(r?.url||'').hostname}catch{return ''}})());
export const isStudentReviewRecord=r=>Boolean(r&&!officialRecord(r));
// Link-only student sources deliberately have no AI-written review body.
export const hasReviewText=r=>Boolean(r?.fullText||r?.sourceExcerpt||r?.excerpt||r?.summary||(r?.cardSummary&&r?.url));
export const externalReviewRecords=courses=>[...new Map((courses||[]).flatMap(c=>c?.externalReviews||[]).filter(x=>x.url).map(x=>[x.url,{kindLabel:'外部レビュー',sourceTitle:x.name||'外部レビュー',title:x.name||'外部レビュー',sourceCourseName:x.name||null,year:null,teacher:x.teacher||null,url:x.url,campus:true,titleMatchVerified:Boolean(x.titleMatchVerified),relationship:x.titleMatchVerified?'historical_student_record':'teacher_only_course_unverified'}])).values()];
const externalReviewRecord=r=>Boolean(r?.campus);
const reviewOriginal=r=>r?.fullText||r?.sourceExcerpt||r?.sourceExcerptText||(r?.sourceExcerptVerified?r?.excerpt:'');

/** Normalize and deduplicate exactly the public records rendered by reviewsCard. */
export const reviewRows=rows=>{
  const normalized=(rows||[]).filter(isStudentReviewRecord).map(r=>{
    if(isVerifiedStudentReviewSummary(r))return displayStudentReviewSummary(r);
    return {...r,...(externalReviewRecord(r)?{campus:true,summary:'',excerpt:r.sourceExcerptVerified?r.excerpt:'',sourceExcerpt:r.sourceExcerptVerified?r.sourceExcerpt:''}:{})};
  }).filter(Boolean);
  const byUrl=new Map();for(const r of normalized){const k=r.url||`no-url:${r.id||r.sourceTitle||r.title||''}`;if(!byUrl.has(k))byUrl.set(k,[]);byUrl.get(k).push(r)}
  const out=[];for(const group of byUrl.values()){
    const hasOriginal=group.some(reviewOriginal);
    const verifiedSummaries=group.filter(isVerifiedStudentReviewSummary);
    const selected=verifiedSummaries.length?verifiedSummaries:hasOriginal?group.filter(reviewOriginal):[group.find(r=>r.campus)||group[0]];
    const seen=new Set();for(const r of selected){const key=`${r.year||''}|${r.teacher||''}|${r.sourceTitle||r.fullHeading||r.title||''}|${reviewOriginal(r)||''}`;if(!seen.has(key)){seen.add(key);out.push(r)}}
  }
  return out;
};

/** Records eligible for a course-level public review list before source normalization. */
export const groupReports=g=>[...new Map((g?.courses||[]).flatMap(c=>c.reports||[]).filter(r=>r.scope!=='teacher'&&hasReviewText(r)&&isStudentReviewRecord(r)).map(r=>[r.url+'|'+r.year+'|'+r.teacher,r])).values()];
