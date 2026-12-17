import {examCollection} from '../exams/exam-collection.mjs';
import {openUrl} from '../exams/hosted.mjs';

const learningProblem=entry=>/例題|練習問題|演習問題|予想問題|模擬問題/.test(String(entry?.label||'').normalize('NFKC'))||entry?.evidenceType==='example_problem';
export function learningProblemKind(entry){
  const label=String(entry?.label||'').normalize('NFKC');
  if(/予想問題/.test(label))return '予想問題';
  if(/模擬問題/.test(label))return '模擬問題';
  if(/例題/.test(label)||entry?.evidenceType==='example_problem')return '例題';
  if(/練習問題/.test(label))return '練習問題';
  if(/演習問題/.test(label))return '演習問題';
  return null;
}

// Read the existing exam collection; the materials shelf never owns a second copy.
export function isAssessmentMaterial(entry){
  if(!entry||entry.restricted||!entry.url)return false;
  const kind=String(entry.recordKind||'');
  const label=String(entry.label||'').normalize('NFKC');
  if(/format|scope|restricted/.test(kind))return false;
  if(/提出済|提出レポート|レポート例|レポート見本|書き方|採点基準|体験談|授業評価/.test(label))return false;
  if(learningProblem(entry))return true;
  // Final reports belong here; midterm/final examination papers do not.
  if(/中間試験|期末試験|中間テスト|期末テスト|定期試験|本試験|追試験|(?:midterm|final)[ _-]?(?:exam|test)/i.test(label))return false;
  if(['assignment_prompt','report_prompt','assignment_prompt_note','reported_assignment','quiz'].includes(kind))return true;
  if(['exam_prompt','reported_exam_reconstruction'].includes(kind))return /小テスト|確認テスト|抜き打ち|課題|宿題|レポート/.test(label);
  return !kind&&/小テスト|確認テスト|抜き打ち|課題|宿題|レポート|(?:quiz|homework|assignment|report)(?:[\d_\-.]|$)/i.test(label);
}

const caches=new WeakMap();
export function assessmentMaterialsForCourse(store,course){
  if(!store||!course)return [];
  let cache=caches.get(store);if(!cache){cache=new Map();caches.set(store,cache)}
  const key=course.id||course;
  if(!cache.has(key))cache.set(key,examCollection(store,course,{includeSources:false}).items.filter(isAssessmentMaterial).map(e=>{
    const displayKind=learningProblemKind(e),notExam=displayKind&&['例題','予想問題','模擬問題'].includes(displayKind);
    return {
      id:e.sourceId||e.url,title:(displayKind?`【${displayKind}】`:'')+(e.label||'小テスト・課題'),url:openUrl(e),
      kind:'assessment_material',subtype:'assessment',year:e.year??null,teacher:e.teacher??null,displayKind,
      ...(notExam?{sourceLabel:`${displayKind}（実際の過去問ではありません）`,caveat:e.attributionNote||'実際の過去問ではありません。'}:{}),
    };
  }));
  return cache.get(key);
}
