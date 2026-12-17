// Formats concise course evaluation traits parsed by features/courses/assessment.mjs.
// Emits nothing when syllabus grading text is absent.
const ATT={none:'出席は評価に入らない',light:'出席は軽め',some:'出席も評価に入る',heavy:'出席重視'};

/** e.g. 「期末試験あり・レポートあり・出席は軽め」, or '' when the course has no grading text. */
export function traitLine(c){
  if(!c?.assessment||!c.assessmentInfo)return '';
  const a=c.assessmentInfo,f=String(c.flags||''),out=[];
  if(a.exam===false)out.push('試験なし');
  else{if(f.includes('F'))out.push('期末試験あり');if(f.includes('M'))out.push('中間試験あり');if(!f.includes('F')&&!f.includes('M')&&a.exam)out.push('試験あり')}
  if(a.quiz)out.push('小テストあり');
  if(a.report)out.push('レポートあり');
  if(f.includes('W'))out.push('毎週の課題あり');
  if(a.presentation)out.push('発表あり');
  if(a.bringIn===true)out.push('持ち込み可');
  if(ATT[a.attendance])out.push(ATT[a.attendance]);
  return out.join('・');
}
/** For a group of classes: the traits every class with grading text shares; '' if none or they disagree on everything. */
export function groupTraitLine(courses){
  const lines=(courses||[]).map(traitLine).filter(Boolean);
  if(!lines.length)return '';
  const sets=lines.map(l=>new Set(l.split('・')));
  const common=[...sets[0]].filter(t=>sets.every(s=>s.has(t)));
  return common.join('・');
}
