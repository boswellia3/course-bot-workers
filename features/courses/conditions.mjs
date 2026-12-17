// Tap-only narrowing. Every list card ends with the whole set of conditions; a tap adds one (or removes it again), the
// list is recomputed from the search it came from, and the current conditions are shown as one line (rules, section 3).
// Everything here is a rule over catalog fields, so a tap costs nothing and never invents.
import {groupCourses} from '../chat/router.mjs';
import {unitRateText} from './assessment.mjs';
import {solutionsForCourse} from '../exams/exampage.mjs';

const info=c=>c.assessmentInfo||{};
const flags=c=>String(c.flags||'');
const sched=c=>String(c.schedule||'');
const hasExam=c=>/[FME]/.test(flags(c));
const GROUP_WORK=/グループ(?:ワーク|ディスカッション|討論|活動|学習|発表|作業|課題|での)|班(?:で|ごと|別|活動)|ディスカッション|討論|共同(?:作業|発表)|ペアワーク|group\s*(?:work|discussion|project|presentation)/i;
// The newest year of official pass statistics with at least 10 registered students.
const newestRate=c=>'newestAvailableUnitRate' in c?c.newestAvailableUnitRate:(c.unitRates||[c.unitRate2025,c.unitRate]).find(u=>u&&u.registered>=10);
const rateAtLeast=x=>c=>{const u=newestRate(c);return Boolean(u&&u.rate>=x)};
const FACULTY_LETTER={'工学部':'T','経済学部':'E','法学部':'L','理学部':'S','医学部':'M','薬学部':'P'};
const faculty=name=>c=>String(c.department||'').includes(name)||(FACULTY_LETTER[name]&&new RegExp('^[1-4]'+FACULTY_LETTER[name]).test(c.section||''));
const yearOf=c=>String(c.targetYear||'').replace(/[１２３４]/g,d=>'１２３４'.indexOf(d)+1);
const year=n=>c=>c.section?new RegExp('^'+n+'[A-Zφ]').test(c.section):(yearOf(c).includes(String(n))||(/以上|-|・|,|･/.test(yearOf(c))&&Number(yearOf(c)[0])<=n));
// {label, keep(course, group), needsText?}: needsText means courses without evaluation text cannot be judged and are counted, not kept.
// Teacher-level rules need every course a teacher gives; the index is built once from the store the router registers.
let TEACHERS=null;
export function registerStore(store){TEACHERS=new Map();for(const c of store.searchableCourses)for(const t of c.teachers){const k=String(t).replace(/[\s　]+/g,'');if(!TEACHERS.has(k))TEACHERS.set(k,[]);TEACHERS.get(k).push(c)}}
const teacherCourses=c=>c.teachers.flatMap(t=>TEACHERS?.get(String(t).replace(/[\s　]+/g,''))||[]);
// "never" across a teacher's courses that have evaluation text (at least two, so one syllabus is not a pattern)
const teacherNever=re=>c=>{const mine=teacherCourses(c).filter(x=>x.assessment);return mine.length>=2&&mine.every(x=>!re.test(flags(x)))};
const surname=t=>String(t||'').split(/[\s　]+/)[0];
const currentTeacherExam=(c,g)=>{const names=new Set(g.courses.flatMap(x=>x.teachers.map(surname)).filter(Boolean));return g.courses.some(x=>x.exams.some(e=>e.teacher&&names.has(surname(e.teacher))))};
const tagged=re=>(c,g)=>g.courses.some(x=>(x.reportTags||[]).some(t=>re.test(t)));
export const CONDITIONS=[
  {group:'時間',items:[
    {label:'1限以外',keep:c=>!/[月火水木金土]1(?![0-9])/.test(sched(c))},
    {label:'午前だけ',keep:c=>/[月火水木金土][12](?![0-9])/.test(sched(c))},
    {label:'午後だけ',keep:c=>/[月火水木金土][3-7]/.test(sched(c))&&!/[月火水木金土][12](?![0-9])/.test(sched(c))},
    {label:'前期だけ',keep:c=>/前期/.test(c.term||'')},
    {label:'後期だけ',keep:c=>/後期/.test(c.term||'')},
    {label:'集中も含める',keep:()=>true},
  ]},
  // 「避けたいもの」: the syllabus must not mention it. Courses without evaluation text cannot be judged and are counted.
  {group:'避けたい',items:[
    {label:'発表なし',keep:c=>!/P/.test(flags(c)),needsText:true},
    {label:'グループワークなし',keep:c=>!GROUP_WORK.test(String(c.assessment||'')),needsText:true},
    {label:'毎週課題なし',keep:c=>!/W/.test(flags(c)),needsText:true},
    {label:'レポートなし',keep:c=>!/R/.test(flags(c)),needsText:true},
    {label:'期末試験なし',keep:c=>!/F/.test(flags(c)),needsText:true},
    {label:'中間試験なし',keep:c=>!/M/.test(flags(c)),needsText:true},
    {label:'試験なし',keep:c=>!hasExam(c),needsText:true},
    {label:'小テストなし',keep:c=>!/Q/.test(flags(c)),needsText:true},
    {label:'出席なし',keep:c=>info(c).attendance==='none'||(!/A/.test(flags(c))&&!info(c).attendance),needsText:true},
  ]},
  {group:'評価',items:[
    {label:'出席が軽い',keep:c=>['none','light'].includes(info(c).attendance),needsText:true},
    {label:'試験一発',keep:c=>hasExam(c)&&!/[RW]/.test(flags(c)),needsText:true},
    {label:'レポートだけ',keep:c=>/R/.test(flags(c))&&!hasExam(c),needsText:true},
    {label:'レポートあり',keep:c=>/R/.test(flags(c)),needsText:true},
    {label:'グループワークあり',keep:c=>GROUP_WORK.test(String(c.assessment||'')),needsText:true},
    {label:'持ち込み可',keep:c=>info(c).bringIn===true,needsText:true},
    {label:'単位が取りやすい',keep:c=>c.unitRate&&c.unitRate.registered>=20&&c.unitRate.rate>=0.85},
    {label:'単位取得率90%以上',keep:rateAtLeast(0.9)},{label:'単位取得率80%以上',keep:rateAtLeast(0.8)},{label:'単位取得率70%以上',keep:rateAtLeast(0.7)},
  ]},
  {group:'先生',items:[
    {label:'発表を課さない先生',keep:teacherNever(/P/)},
    {label:'毎週課題を出さない先生',keep:teacherNever(/W/)},
    {label:'出席を取らない先生',keep:c=>{const mine=teacherCourses(c).filter(x=>x.assessment);return mine.length>=2&&mine.every(x=>['none','light'].includes(x.assessmentInfo?.attendance))}},
  ]},
  {group:'データ',items:[
    {label:'過去問がある',keep:(c,g)=>g.courses.some(x=>x.exams.length)},
    {label:'現担当の過去問がある',keep:currentTeacherExam},
    {label:'AI解答がある',keep:(c,g)=>g.courses.some(x=>solutionsForCourse(x).length)},
    {label:'傾向が変わらない',keep:(c,g)=>g.courses.some(x=>x.examAnalysis?.similarity==='high')},
    {label:'年度で変化が大きい',keep:(c,g)=>g.courses.some(x=>x.examAnalysis?.similarity==='low')},
    {label:'学生の記録がある',keep:(c,g)=>g.courses.some(x=>x.reports.length)},
    {label:'学生記事で楽単',keep:tagged(/楽単|評価が甘い|内容が易しい|先生が良い/)},
    {label:'X投稿がある',keep:(c,g)=>g.courses.some(x=>x.xPosts?.length)},
  ]},
  {group:'対象',items:[
    {label:'全学共通だけ',keep:c=>/全学共通/.test(c.department||'')},
    {label:'学部専門だけ',keep:c=>!/全学共通|研究科|大学院/.test(c.department||'')},
    {label:'1回生',keep:year(1)},{label:'2回生',keep:year(2)},{label:'3回生',keep:year(3)},{label:'4回生',keep:year(4)},
    ...['工学部','理学部','農学部','文学部','法学部','経済学部','教育学部','医学部','薬学部','教養学部'].map(n=>({label:n,keep:faculty(n)})),
  ]},
];
const ALL=new Map(CONDITIONS.flatMap(g=>g.items).map(x=>[x.label,x]));
export const conditionOf=label=>ALL.get(String(label||'').replace(/^[✓✔☑]\s*/,'').trim())||null;
export const isConditionTap=label=>Boolean(conditionOf(label));
// Apply a set of labels in order. A condition that would leave nothing is dropped and reported, not applied.
export function applyConditions(courses,labels){
  const applied=[],dropped=[];let unknown=0;let cur=courses;
  for(const label of labels){
    const cond=ALL.get(label);if(!cond)continue;
    const byKey=new Map(groupCourses(cur).map(g=>[g.key,g]));
    const known=cond.needsText?cur.filter(c=>c.assessment):cur;
    const kept=known.filter(c=>cond.keep(c,byKey.get(c.baseKey)));
    if(!kept.length){dropped.push(label);continue}
    unknown+=cur.length-known.length;cur=kept;applied.push(label);
  }
  return {courses:cur,applied,dropped,unknown};
}
export const conditionLine=applied=>applied.length?`条件：${applied.join(' ／ ')}`:null;
// What the card shows: every condition, the applied ones ticked so a second tap removes them.
export const conditionMenu=applied=>CONDITIONS.map(g=>({group:g.group,items:g.items.map(x=>applied.includes(x.label)?'✓'+x.label:x.label)}));
export const RECOMMEND=n=>`概ね${n}つに絞れた。これらを勧める。超詳細はそれぞれを押して確認してくれ。出席についてだけ知りたいならそう言って。それだけ渡す。`;

// One line per title for a small list: what the person asked about, side by side.
const ATT={none:'出席の記載なし',light:'出席は軽い',some:'出席あり',heavy:'出席重視'};
export function compareLines(intent,groups){
  return groups.map(g=>{
    const rep=g.courses.find(c=>c.assessment)||g.courses[0];
    let line;
    if(intent==='assessment'){const a=info(rep).attendance;line=rep.assessment?`${a&&ATT[a]?ATT[a]+'。':''}${rep.assessment.slice(0,100)}${rep.assessment.length>100?'…':''}`:'評価方法の本文は未収録。'}
    else if(intent==='exams'){const ex=[...new Map(g.courses.flatMap(c=>c.exams).map(e=>[e.url,e])).values()];const years=[...new Set(ex.map(e=>e.year).filter(Boolean))].sort();line=ex.length?`過去問 ${ex.length}件（${years.slice(0,6).join('・')||'年度不明'}）`:'過去問は未収録。'}
    else if(intent==='rate'){const u=g.courses.map(c=>c.unitRate).find(u=>u&&u.registered>=5);line=u?unitRateText(u):'単位修得率の統計なし。'}
    else {const r=g.courses.flatMap(c=>c.reports).find(r=>r.excerpt||r.summary);const n=g.courses.reduce((s,c)=>s+c.reports.length,0);line=r?`学生の記録 ${n}件。「${String(r.excerpt||r.summary).slice(0,70)}…」`:'学生の記録は未収録。'}
    return {title:g.title,key:g.key,course:rep,line,classes:g.courses.length};
  });
}
