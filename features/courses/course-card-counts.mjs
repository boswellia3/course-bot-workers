import {examCollection} from '../exams/exam-collection.mjs';
import {groupReports,hasReviewText,externalReviewRecords,reviewRows} from './review-collection.mjs';
import {languageNameFromText,languageReviewRecords} from '../requests/review-flow.mjs';

/** Counts the public, deduplicated records that the course's exam/review views can show. */
export function courseCardCounts(store,course,{now=Date.now(),group=null}={}){
  if(!course)return {exams:0,reviews:0};
  const exams=examCollection(store,course,{now,includeSources:false}).items.filter(item=>!item.restricted).length;
  const rows=group
    ?groupReports(group)
    :(course.reports||[]).filter(r=>r.scope!=='teacher'&&hasReviewText(r));
  rows.push(...externalReviewRecords(group?.courses||[course]));
  const language=languageNameFromText(group?.title||course.name);
  if(language)rows.push(...languageReviewRecords(store,language,{courseId:group?group.courses.map(c=>c.id):course.id}));
  return {exams,reviews:reviewRows(rows).length};
}
