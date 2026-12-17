// Study materials & quiz shelves, addressed by slash paths, e.g.
//   hub/資料/中国語/第1巻/9/宿題/1/答え
// Natural phrasing and short follow-ups on the active card resolve to the same nodes.
//   …/小テストや課題                   interactive study decks (language textbooks, listening, vocabulary)
//   …/補助教材/<科目>[/演習[/<講義名>]]  published practice sets
//   …/相談[/<分類>[/<題>]]              curated Q&A entries (features/chat/faq.mjs)
//   <any path>/説明                     source / task explanation for a card
// Tips: data/assistant/tips-v1.json; study decks: data/study/*.json.
import {dataUrl} from '../../shared/paths.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {soudanItems} from '../chat/faq.mjs';
import {openUrl} from '../exams/hosted.mjs';
import {assessmentMaterialsForCourse,isAssessmentMaterial} from './assessment-materials.mjs';
import {teacherLabel} from '../courses/teacher-name.mjs';
export const BOOKS={vol1:{label:'第1巻',year:2026,file:'lang-vol1.json'},vol2:{label:'第2巻',year:2025,file:'lang-vol2.json'}};
const DEFAULT_BOOK='vol1';
const cache={};
export function book(id){
  if(!BOOKS[id])return null;
  if(cache[id]!==undefined)return cache[id];
  const f=dataUrl(`study/${BOOKS[id].file}`);
  try{cache[id]=existsSync(f)?JSON.parse(readFileSync(f,'utf8')):null}catch{cache[id]=null}
  return cache[id];
}
let tipsCache;
export function tips(){
  if(tipsCache!==undefined)return tipsCache;
  const f=dataUrl('assistant/tips-v1.json');
  try{tipsCache=existsSync(f)?JSON.parse(readFileSync(f,'utf8')):null}catch{tipsCache=null}
  return tipsCache;
}
// --- subjects ----------------------------------------------------------------------------------------------------------
// Lists subjects that have interactive decks, published practice sets, or study tips.
// Tip course names are normalized to match catalog titles (e.g. full-width/variant characters and trailing metadata).
let STORE=null,subjectsCache=null;
export const useStore=s=>{if(s&&s!==STORE){STORE=s;subjectsCache=null}};
export const GENERAL='全般';
const FAMILIES=[[/中国語/,()=>'中国語'],[/教養ゼミ|基礎セミナー/,()=>'教養ゼミ'],[/^(?:英語|科学英語)/,()=>'英語'],[/^(スペイン|フランス|ドイツ|イタリア|朝鮮|ロシア)語/,m=>m[1]+'語']];
const cleanTitle=c=>String(c||'').normalize('NFKC').replace(/\s*\([^()]*\/[^()]*\)\s*$/,'').replace(/線型/g,'線形').replace(/講義[・･]演習|講義(?=\))/g,'講義・演義').replace(/\//g,'・').trim();
const titleKey=s=>cleanTitle(s).replace(/[\s()（）［］\[\]・･\-－―‐–—]/g,'').toLowerCase();
function subjectName(raw,titles){const c=cleanTitle(raw);for(const [re,f] of FAMILIES){const m=c.match(re);if(m)return f(m)}return titles.get(titleKey(c))||c}
function subjectsData(){
  if(subjectsCache)return subjectsCache;
  const titles=new Map();for(const g of STORE?.groups?.values()||[])titles.set(titleKey(g.title),g.title);
  const map=new Map();const add=name=>{const k=titleKey(name);if(!map.has(k))map.set(k,{name,key:k,tips:[],book:false,practice:[]});return map.get(k)};
  // Curated interactive shelves (own) and published practice sets.
  add(GENERAL);const cn=add('中国語');cn.book=true;cn.own=true;if(enData()||listenBooks().length)add(EN_NAME).own=true;
  for(const name of LANGS)if(languageRecordsFor(STORE,name).length){const e=add(name);e.own=true;e.lang=true}
  for(const g of STORE?.groups?.values()||[])if(g.courses.some(c=>c.practice?.some(isAnswerReadyMaterial)))add(subjectName(g.title,titles)).practice.push(g.title);
  for(const t of tips()?.tips||[])for(const n of t.courses.length?[...new Set(t.courses.map(c=>subjectName(c,titles)))]:[GENERAL])add(n).tips.push(t);
  // Group math subjects that carry published practice sets.
  for(const m of MATH){const courses=[...map.values()].filter(x=>m.re.test(x.name)&&x.practice.length).flatMap(x=>x.practice);if(courses.length){const e=add(m.name);e.own=true;e.math=[...new Set(courses)]}}
  for(const subject of map.values()){
    if(subject.name==='中国語'){
      subject.count=Object.keys(BOOKS).reduce((n,id)=>n+(book(id)?.lessons?.length||0),0);
      subject.countLabel=`${subject.count}課`;
    }else if(subject.name===EN_NAME){
      subject.count=(enData()?.sets?.length||0)+listenBooks().reduce((n,b)=>n+b.units.length,0);
      subject.countLabel=`${subject.count}単元`;
    }else if(subject.math){
      const files=new Set();
      for(const g of STORE?.groups?.values()||[])if(subject.math.includes(g.title))for(const c of g.courses)for(const set of (c.practice||[]).filter(isAnswerReadyMaterial))for(const f of set.files||[])if(f.url)files.add(f.url);
      subject.count=files.size;subject.countLabel=`${files.size}ファイル`;
    }
  }
  const rank=s=>s.name===GENERAL?0:s.own?1:s.practice.length?2:3;
  const at=s=>{const i=SHELF_ORDER.indexOf(s.name);return i<0?99:i};
  return subjectsCache={titles,list:[...map.values()].sort((a,b)=>rank(a)-rank(b)||at(a)-at(b)||b.tips.length-a.tips.length)};
}
export const subjects=()=>subjectsData().list;
export const subjectOf=name=>subjects().find(s=>s.key===titleKey(name))||null;
// Free words against the tips: the share of the words' two-character pieces found in a tip's text, topic or course names.
// The tips are not shown as pages any more; prepared answers (data/assistant/faq-v1.json) are written from them.
const pieces=s=>{const t=String(s||'').normalize('NFKC').replace(/[\s、。！？!?「」『』（）()・,.]/g,'');const out=new Set();for(let i=0;i<t.length-1;i++)out.add(t.slice(i,i+2));if(t.length===1)out.add(t);return out};
export function searchTips(q){
  const want=pieces(q);if(!want.size)return [];
  return (tips()?.tips||[]).map(t=>{const hay=[t.text,t.topic,...t.courses].join(' ').normalize('NFKC');let hit=0;for(const p of want)if(hay.includes(p))hit++;return {t,score:hit/want.size}})
    .filter(x=>x.score>=0.34).sort((a,b)=>b.score-a.score).slice(0,12).map(x=>x.t);
}
// ?v= changes when audio assets are regenerated so clients do not replay cached files.
const AUDIO_BASE=(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/').replace(/c\/$/,'assets/study/cn/');
export const audioUrl=rel=>AUDIO_BASE+String(rel).split('/').map(encodeURIComponent).join('/')+`?v=${book(DEFAULT_BOOK)?.audioVersion||1}`;
export const ROOT='hub/資料';
export const QUIZ='小テストや課題',AID='補助教材',SOUDAN='相談';
export const SOUDAN_CATS=['履修・時間割','楽単と興味','実験・演習','語学','教養・ゼミ','試験・過去問','成績・GPA・進路','入学直後・生活','生成AI'];
// Vocabulary and listening decks under data/study/en-*.json.
export const EN_NAME='英語';
export const PHYS_NAME='実験演習';
export const PHYS_PARTS=['実験演習 資料'];
export const COPYRIGHT_NOTICE='著作権の都合により非公開です。';
export const MATH=[{name:'線形代数',re:/^線形代数学/},{name:'微分積分',re:/^微分積分学/}];
export const MATH_PARTS=['公開問題','過去問'];
const LANGUAGE_CODES=new Map([['ドイツ語','German'],['フランス語','French'],['スペイン語','Spanish'],['中国語','Chinese'],['英語','English'],['朝鮮語','Korean'],['ロシア語','Russian'],['イタリア語','Italian'],['アラビア語','Arabic']]);
const courseLanguageLabel=course=>{
  const name=String(typeof course==='string'?course:course?.name||course?.base||'').normalize('NFKC');
  return [...LANGUAGE_CODES.keys()].find(label=>name.includes(label))||null;
};
const languageCode=label=>LANGUAGE_CODES.get(String(label||'').normalize('NFKC'))||(['German','French','Spanish','Chinese','English','Korean','Russian','Italian','Arabic'].includes(label)?label:null);
export function languageRecordsFor(store,japaneseLabel){
  const code=languageCode(japaneseLabel);if(!code)return [];
  return (store?.languageRecords||[]).filter(x=>x.language===code&&isAnswerReadyMaterial(x));
}
// A link is a material only when its matching answers are explicitly available.
// Public course pages, vocabulary lists, and exercise introductions alone do not qualify.
export function isAnswerReadyMaterial(row){
  if(!row||typeof row!=='object')return false;
  if(row.kind==='official_material'){
    const answerUrls=[row.answerUrl,row.solutionUrl,...(Array.isArray(row.answerUrls)?row.answerUrls:[])];
    return row.quizAnswersAvailable===true&&Boolean(String(row.scope||'').trim())&&answerUrls.some(u=>/^https:\/\//i.test(String(u||'')));
  }
  const files=Array.isArray(row.files)?row.files:[];
  const scoped=Boolean(String(row.course||'').trim())&&row.year!=null&&Number.isInteger(Number(row.year))&&Number(row.year)>=1900&&Boolean(String(row.session||'').trim())&&Boolean(String(row.teacher||row.classGroup||'').trim());
  const hasProblem=files.some(f=>f?.url&&['problem','homework'].includes(String(f.kind||'')));
  const hasAnswer=files.some(f=>f?.url&&['problem_solution','homework_solution','solution'].includes(String(f.kind||'')));
  return scoped&&hasProblem&&hasAnswer;
}
let collectedMaterials;
function collectedForCourse(store,course){
  if(!collectedMaterials){try{collectedMaterials=JSON.parse(readFileSync(dataUrl('study/course-materials-v1.json'),'utf8')).courses||{}}catch{collectedMaterials={}}}
  const related=store?.groups?.get(course.baseKey)?.courses||[];
  return [...new Map([course,...related].flatMap(c=>collectedMaterials[c.id]||[]).map(x=>[x.url,x])).values()];
}
export function materialDirectory(store=STORE){
  const own=subjects().filter(s=>s.own).map(s=>({name:s.name,count:s.count,countLabel:s.countLabel,command:`${ROOT}/${QUIZ}/${s.name}`}));
  const rows=[];
  for(const g of store?.groups?.values()||[]){
    const c=g.courses.find(c=>collectedForCourse(store,c).length||(c.practice||[]).some(isAnswerReadyMaterial)||(c.exams||[]).some(isAssessmentMaterial));
    if(!c)continue;
    const m=materialLinksForCourse(store,c);
    if(m.courseMaterials.length)rows.push({name:g.title,courseId:c.id,count:new Set([...m.courseMaterials.filter(x=>x.kind!=='assessment_shelf'),...m.assessments].map(x=>x.url||x.command)).size,command:`${ROOT}/講義/${c.id}`,url:`/bot/c/materials/${encodeURIComponent(c.id)}`});
  }
  return [...own,...rows.sort((a,b)=>a.name.localeCompare(b.name,'ja'))];
}
export function materialLinksForCourse(store,course){
  if(!course)return {hasMaterials:false,shelfPath:null,language:null,languageItems:[],courseMaterials:[],assessments:[]};
  const assessments=assessmentMaterialsForCourse(store,course);
  const label=courseLanguageLabel(course),languageItems=languageRecordsFor(store,label).map(x=>({
    ...x,command:`${ROOT}/${QUIZ}/${label}/項目/${encodeURIComponent(x.id)}`,
  }));
  const courseMaterials=(course.practice||[]).filter(isAnswerReadyMaterial).flatMap((set,si)=>(set.files||[]).filter(f=>f.url).map((f,fi)=>({
    ...f,id:String(f.sourceId||`${course.id||course.name}-practice-${si}-${fi}`),title:[set.year,teacherLabel(set.teacher),set.session,f.label||f.kind].filter(Boolean).join('　'),
    url:f.url,command:null,summary:f.summary||f.label||'教員公開の演習教材',kind:'course_practice',sourceKind:f.kind||null,year:set.year??null,teacher:set.teacher??null,sourceType:'teacher_published_practice',
  })));
  courseMaterials.push(...collectedForCourse(store,course).map(x=>({...x,url:openUrl({...x,sourceId:x.id})})));
  let shelfPath=languageItems.length?`${ROOT}/${QUIZ}/${label}`:null;
  const name=String(course.name||course.base||'').normalize('NFKC');
  if(!shelfPath&&/中国語|Chinese/i.test(name)&&(book('vol1')?.lessons?.length||book('vol2')?.lessons?.length)){
    shelfPath=`${ROOT}/${QUIZ}/中国語`;
    courseMaterials.push({id:'chinese-course-shelf',title:'中国語教材',url:null,command:shelfPath,summary:'公開中の中国語教材一覧',kind:'course_shelf'});
  }
  if(!shelfPath&&/^(?:英語|科学英語)/.test(name)&&((enData()?.sets?.length||0)+listenBooks().length>0)){
    shelfPath=EN_PATH;
    courseMaterials.push({id:'english-course-shelf',title:'英語教材',url:null,command:shelfPath,summary:'英単語・リスニング教材一覧',kind:'course_shelf'});
  }
  if(assessments.length){
    courseMaterials.unshift({id:'course-assessments',title:`小テスト・課題・例題（${assessments.length}件）`,command:`${ROOT}/講義/${course.id}/課題`,kind:'assessment_shelf'});
    shelfPath=`${ROOT}/講義/${course.id}`;
  }
  return {hasMaterials:Boolean(shelfPath||languageItems.length||courseMaterials.length),shelfPath,language:label,languageItems,courseMaterials,assessments};
}
const SHELF_ORDER=['スケジュール','中国語','英語','フランス語','ドイツ語','スペイン語','朝鮮語','ロシア語','イタリア語','アラビア語','線形代数','微分積分'];
export const LANGS=['フランス語','ドイツ語','スペイン語','朝鮮語','ロシア語','イタリア語','アラビア語'];
export const LANG_ASK='受講している方情報提供お願いします。';
// Academic calendar data (data/study/schedule.json): upcoming events and current term dates.
export const SCHED_NAME='スケジュール';
let schedCache;
export function schedData(){
  if(schedCache!==undefined)return schedCache;
  const f=dataUrl('study/schedule.json');
  try{schedCache=existsSync(f)?JSON.parse(readFileSync(f,'utf8')):null}catch{schedCache=null}
  return schedCache;
}
const jstDay=ms=>new Date(Number(ms)+9*3600e3).toISOString().slice(0,10);
const dayDiff=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/864e5);
export function schedNow(now=Date.now()){
  const S=schedData();if(!S)return null;const today=jstDay(now);
  const ev=S.events.map(e=>({...e,end:e.end||e.start}));
  const ongoing=ev.filter(e=>e.start<=today&&today<=e.end);
  const ahead=ev.filter(e=>e.start>today).sort((a,b)=>a.start.localeCompare(b.start)).map(e=>({...e,inDays:dayDiff(today,e.start)}));
  // Today's dated things first (a deadline today beats a term that simply goes on); then the nearest ahead.
  const todayItems=ongoing.filter(e=>!e.period).map(e=>({...e,lastDay:e.end===today&&e.start!==e.end,daysLeft:dayDiff(today,e.end)}));
  return {today,todayItems,terms:ongoing.filter(e=>e.period).map(e=>({...e,daysLeft:dayDiff(today,e.end)})),next:ahead.slice(0,3)};
}
export const EN_WORDS_NOTE=null;
export const EN_PATH=`${ROOT}/${QUIZ}/${EN_NAME}`;
export const EN_WORDS=`${EN_PATH}/単語`;
const EN=EN_WORDS;
let enCache;
export function enData(){
  if(enCache!==undefined)return enCache;
  const f=dataUrl('study/en-vocab.json');
  try{enCache=existsSync(f)?JSON.parse(readFileSync(f,'utf8')):null}catch{enCache=null}
  return enCache;
}

// Listening decks (data/study/en-listening.json & optional en-listening-more.json).
// Each question follows a progressive reveal: 問題 → ヒント → 答え.
let lsCache;
export function listenData(){
  if(lsCache!==undefined)return lsCache;
  const f=dataUrl('study/en-listening.json');
  try{lsCache=existsSync(f)?JSON.parse(readFileSync(f,'utf8')):null}catch{lsCache=null}
  return lsCache;
}
// A unit's questions in order, each with its section and number in that section.
export const LIST_BOOKS=new Set(['default']);
export const listenItems=u=>(u.sections||[]).flatMap(sec=>(sec.items||[]).map((it,j)=>({...it,section:sec.name,n:j+1,of:(sec.items||[]).length})));
// Optional additional listening decks (data/study/en-listening-more.json).
let lmCache;
function listenMore(){
  if(lmCache!==undefined)return lmCache;
  const f=dataUrl('study/en-listening-more.json');
  try{lmCache=existsSync(f)?JSON.parse(readFileSync(f,'utf8')):null}catch{lmCache=null}
  return lmCache;
}
export function listenBooks(){
  const L=listenData(),M=listenMore();
  const primary=L?[{id:L.id||'default',term:L.term||'後期',label:L.label||'リスニング教材',source:L.source||null,status:L.status||null,restricted:Boolean(L.restricted),note:L.note,units:(L.units||[]).map(u=>({...u,no:String(u.no),audio:u.audio||[]}))}]:[];
  return [...(M?.books||[]).map(b=>({...b,note:M.note})),...primary];
}
export const listenBook=id=>listenBooks().find(b=>b.id===id)||null;
const LP=`${EN_PATH}/リスニング`;
export const lbookPath=id=>id==='term1'?`${LP}/前期`:id==='default'?`${LP}/後期/教材`:`${LP}/後期/${encodeURIComponent(String(id))}`;
export const unitSeg=k=>k==='toefl'?'TOEFL':k==='extra'?'Extra':String(k);
export const unitName=(id,k)=>id==='default'?`Unit ${k}`:k==='toefl'?'TOEFL':k==='extra'?'Extra Practice':`第${k}回`;
export const lunitPath=(id,k)=>`${lbookPath(id)}/${unitSeg(k)}`;
const unitOf=seg=>{const v=String(seg||'');if(/toefl/i.test(v))return 'toefl';if(/extra/i.test(v))return 'extra';const m=v.match(/\d+/);return m?String(Number(m[0])):null};
function parseListening(s){
  if(!s.length)return {part:'en_lterms'};
  let lb='default';
  if(s[0]==='前期'){lb='term1';s=s.slice(1)}
  else if(s[0]==='後期'){
    s=s.slice(1);if(!s.length)return {part:'en_lterm',term:'後期'};
    const first=s[0].normalize('NFKC');
    if(first==='教材'||first==='default')s=s.slice(1);
    else if(listenBook(first)){lb=first;s=s.slice(1)}
  }
  const unit=unitOf(s[0]);if(!unit)return {part:'en_listen',lb};
  if(s[1]==='スクリプト')return {part:'en_lscript',lb,unit};
  if(s[1]==='音声')return {part:'en_laudio',lb,unit};
  const lv={問題:'problem',ヒント:'hint',答え:'answer'}[s[1]];if(lv)return {part:'en_lunit',lb,unit,view:lv};
  const i=Number(s[1]);if(!i)return {part:'en_lunit',lb,unit};
  return {part:'en_litem',lb,unit,i,view:s[2]==='答え'?'answer':s[2]==='ヒント'?'hint':'problem'};
}
const EN_MODES={日英:'je',英日:'ej',穴埋め:'cloze'};
export const EN_MODE_SEG={je:'日英',ej:'英日',cloze:'穴埋め'};
export const setKey=s=>`${s.from}-${s.to}`;
const findSet=seg=>{const m=String(seg||'').replace(/[〜~ー−–—]/g,'-').match(/^(\d+)-(\d+)$/);return m?enData()?.sets.find(s=>s.from===Number(m[1]))||null:null};
function parseEnglish(s){
  if(!s.length)return {part:'en_sets'};
  const set=findSet(s[0]);if(!set)return {part:'en_sets'};
  const key=setKey(set);
  if(!s[1])return {part:'en_set',set:key};
  if(s[1]==='一覧')return {part:'en_list',set:key};
  const mode=EN_MODES[s[1]];if(!mode)return {part:'en_set',set:key};
  return {part:s[3]==='答え'?'en_a':'en_q',set:key,mode,i:Math.max(1,Number(s[2])||1)};
}

export const MAT_NAME='小テスト・宿題・資料';
const CN=`${ROOT}/${QUIZ}/中国語`;
const bookPath=id=>`${CN}/${(BOOKS[id]||BOOKS[DEFAULT_BOOK]).label}`;
export const lessonPath=(id,n)=>`${bookPath(id)}/${n}`;
const bookOf=s=>/第?2巻|vol2/i.test(s)?'vol2':/第?1巻|vol1/i.test(s)?'vol1':null;
const KANJI={一:1,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
const num=s=>{s=String(s).replace(/^第|[課课回]$/g,'');if(/^\d+$/.test(s))return Number(s);const m=s.match(/^([一二三四五六七八九])?十([一二三四五六七八九])?$/);if(m)return (m[1]?KANJI[m[1]]:1)*10+(m[2]?KANJI[m[2]]:0);return KANJI[s]||null};
const CHINESE=/中国語|ちゅうごくご|中文|チャイニーズ/;
// Exercise view levels: 問題 = task/audio, ヒント = translation/hint, 答え = full answer/transcript.
const VIEWS=['problem','hint','answer'];
const VIEW_SEG={問題:'problem',ヒント:'hint',訳:'hint',答え:'answer',拼音:'answer',ピンイン:'answer',文字起こし:'answer'};
const asView=v=>({hanzi:'problem',ja:'hint',pinyin:'answer'})[v]||v;
export const AUDIO_PAGE=4; // a reply carries five messages: four item recordings and the card

// --- paths -------------------------------------------------------------------------------------------------------------
const segsOf=q=>String(q).normalize('NFKC').replace(/[／\\]/g,'/').split('/').map(s=>s.trim()).filter(Boolean);
export const isPath=q=>/^(?:hub|資料|教材・資料)(?:\/|$)/i.test(String(q).normalize('NFKC').replace(/[／]/g,'/').trim());
// A path → a node ({part, book, n, ex, view, k, from, topic, course, about}); null when it is not one of ours.
function parsePath(q){
  let s=segsOf(q);if(/^hub$/i.test(s[0]||''))s=s.slice(1);
  if(s[0]!=='資料'&&s[0]!=='教材・資料')return s.length?null:{part:'root'};
  s=s.slice(1);
  const about=s[s.length-1]==='説明';if(about)s=s.slice(0,-1);
  const node=parseUnder(s);
  return node&&about?{...node,about:true}:node;
}
function parseUnder(s){
  // The shelves; a path without one (hub/資料/中国語/…) still works, the names under them do not overlap.
  if(s[0]===MAT_NAME||s[0]===QUIZ){s=s.slice(1);if(!s.length)return {part:'quiz'}}
  else if(s[0]===AID){s=s.slice(1);if(!s.length)return {part:'aid'}}
  else if(s[0]===SOUDAN)return {part:'root'};
  if(!s.length)return {part:'root'};
  if(s[0]==='講義'&&s[1]){
    const courseId=/^\d+-\d+$/.test(s[1])?`course-${s[1]}`:s[1];
    return s[2]==='課題'?{part:'course_assessments',courseId}:{part:'course_materials',courseId,page:Math.max(1,Number(s[2])||1)};
  }
  if(s[0]==='一覧')return {part:'directory',page:Math.max(1,Number(s[1])||1)};
  if(s[0]==='分野'&&s[1])return {part:'category',cat:s[1],page:Math.max(1,Number(s[2])||1)};
  if(s[0]==='系統'&&s[1])return {part:'family',family:s.slice(1).join('/')};
  // チップス are kept as data only (prepared answers cite them); their older paths lead to the 資料.
  if(s[0]==='チップス'||s[0]===GENERAL||s[0]==='検索')return {part:'root'};
  if(s[0]==='演習')return s[1]?{part:'practice_course',course:s.slice(1).join('/')}:{part:'root'};
  if(s[0]===SCHED_NAME)return {part:s[1]==='一覧'?'sched_all':'sched'};
  if(LANGS.includes(s[0])){
    if(!languageRecordsFor(STORE,s[0]).length)return {part:'language_none',lang:s[0]};
    if(s[1]==='項目'&&s[2])return {part:'language_record',lang:s[0],id:s.slice(2).join('/')};
    const pageAt=s[1]==='ページ'?Math.max(1,Number(s[2])||1):1;
    return {part:'lang',lang:s[0],page:pageAt};
  }
  if(s[0]===PHYS_NAME)return {part:'phys',subject:PHYS_NAME};
  if(MATH.some(m=>m.name===s[0])){
    const sect=MATH_PARTS.includes(s[1])?s[1]:null;if(!sect)return {part:'math',subject:s[0]};
    const courses=subjectOf(s[0])?.math||[];const c=s[2]?s.slice(2).join('/'):courses.length===1?courses[0]:null;
    if(!c)return {part:'math_pick',subject:s[0],sect};
    return sect==='公開問題'?{part:'practice_course',course:c}:{part:'past_course',course:c};
  }
  if(s[0]===EN_NAME)return !s[1]?{part:'en_menu'}:s[1]==='単語'?parseEnglish(s.slice(2)):s[1]==='リスニング'?parseListening(s.slice(2)):parseEnglish(s.slice(1));
  if(s[0]!=='中国語'){
    const sub=subjectOf(s[0]);
    if(!sub?.practice.length)return s[1]==='チップス'?{part:'root'}:{part:'subject_none',subject:s[0]};
    if(s[1]==='演習'){const c=s[2]?s.slice(2).join('/'):sub.practice.length===1?sub.practice[0]:null;return c?{part:'practice_course',course:c}:{part:'subject',subject:sub.name}}
    return {part:'subject',subject:sub.name};
  }
  if(s[1]==='チップス')return {part:'books'};
  if(!s[1])return {part:'books'};
  const id=bookOf(s[1]);if(!id)return {part:'books'};
  if(!s[2])return {part:'lessons',book:id};
  const n=num(s[2]);if(!n)return {part:'lessons',book:id};
  const node={book:id,n};const [a,b,c,d]=s.slice(3);
  if(!a)return {...node,part:'lesson'};
  if(/^単語/.test(a))return {...node,part:'words'};
  if(/^本文/.test(a))return {...node,part:b==='動画'?'text_video':'text'};
  if(/^リスニング/.test(a)){const k=b?Number((b.match(/\d/)||[])[0])||null:null;return c==='答え'?{...node,part:'listen_answer',k}:{...node,part:'listen',k}}
  if(/^(?:宿題|練習問題)/.test(a)){
    if(b&&!/\d/.test(b)&&VIEW_SEG[b])return {...node,part:'homework_all',view:VIEW_SEG[b]};
    const ex=b?num(b.replace(/^練習問題/,'')):null;if(!ex)return {...node,part:'homework'};
    if(c==='音声')return {...node,part:'exercise_audio',ex,from:Math.max(1,Number(d)||1)};
    if(c==='動画')return {...node,part:'exercise_video',ex};
    return {...node,part:'exercise',ex,view:VIEW_SEG[c]||'problem'};
  }
  return {...node,part:'lesson'};
}
function parseSoudan(s){
  if(!s.length)return {part:'soudan'};
  const items=soudanItems(),at=t=>{const q=items.find(q=>q.title===t);return q?{part:'soudan_item',cat:q.category,title:q.title}:null};
  if(SOUDAN_CATS.includes(s[0]))return s[1]&&at(s.slice(1).join('/'))||{part:'soudan_cat',cat:s[0]};
  return at(s.join('/'))||{part:'soudan'};
}
// A node → its path (what the cards' chips send).
export function pathOf(x){
  switch(x.part){
    case 'root':return ROOT;
    case 'course_materials':return `${ROOT}/講義/${x.courseId}/${x.page||1}`;
    case 'course_assessments':return `${ROOT}/講義/${x.courseId}/課題`;
    case 'directory':return `${ROOT}/一覧/${x.page||1}`;
    case 'quiz':return `${ROOT}/${QUIZ}`;
    case 'aid':return `${ROOT}/${AID}`;
    case 'soudan':return `${ROOT}/${SOUDAN}`;
    case 'soudan_cat':return `${ROOT}/${SOUDAN}/${x.cat}`;
    case 'soudan_item':return `${ROOT}/${SOUDAN}/${x.cat}/${x.title}`;
    case 'en_menu':return EN_PATH;
    case 'en_lterms':return LP;
    case 'en_lterm':return `${LP}/${x.term}`;
    case 'en_listen':return lbookPath(x.lb||'default');
    case 'en_lunit':return `${lunitPath(x.lb||'default',x.unit)}${x.view==='hint'?'/ヒント':x.view==='answer'?'/答え':x.view==='problem'&&LIST_BOOKS.has(x.lb||'default')?'/問題':''}`;
    case 'en_lmenu':return lunitPath(x.lb||'default',x.unit);
    case 'en_lscript':return `${lunitPath(x.lb||'default',x.unit)}/スクリプト`;
    case 'en_laudio':return `${lunitPath(x.lb||'default',x.unit)}/音声`;
    case 'en_litem':return `${lunitPath(x.lb||'default',x.unit)}/${x.i}${x.view==='hint'?'/ヒント':x.view==='answer'?'/答え':''}`;
    case 'wip':case 'copyright_blocked':return `${ROOT}/${QUIZ}/${x.subject||'資料'}${x.item?'/'+x.item:''}`;
    case 'en_words_blocked':return EN;
    case 'phys':case 'math':return `${ROOT}/${QUIZ}/${x.subject}`;
    case 'sched':return `${ROOT}/${QUIZ}/${SCHED_NAME}`;
    case 'sched_all':return `${ROOT}/${QUIZ}/${SCHED_NAME}/一覧`;
    case 'lang':return `${ROOT}/${QUIZ}/${x.lang}`;
    case 'language_records':return `${ROOT}/${QUIZ}/${x.lang}${x.page>1?`/ページ/${x.page}`:''}`;
    case 'language_record':return `${ROOT}/${QUIZ}/${x.lang}/項目/${encodeURIComponent(x.id)}`;
    case 'language_none':return `${ROOT}/${QUIZ}/${x.lang}`;
    case 'math_pick':return `${ROOT}/${QUIZ}/${x.subject}/${x.sect}`;
    case 'en_sets':return EN;
    case 'en_set':return `${EN}/${x.set}`;
    case 'en_list':return `${EN}/${x.set}/一覧`;
    case 'en_q':case 'en_end':return `${EN}/${x.set}/${EN_MODE_SEG[x.mode]}/${x.i}`;
    case 'en_a':return `${EN}/${x.set}/${EN_MODE_SEG[x.mode]}/${x.i}/答え`;
    case 'books':return CN;
    case 'category':return `${ROOT}/分野/${x.cat}${x.page>1?'/'+x.page:''}`;
    case 'family':return `${ROOT}/系統/${x.family}`;
    case 'subject':case 'subject_none':return `${ROOT}/${AID}/${x.subject}`;
    case 'lessons':return bookPath(x.book);
    case 'none':return x.book?bookPath(x.book):ROOT;
  }
  const L=lessonPath(x.book,x.n);
  switch(x.part){
    case 'lesson':return L;
    case 'words':return `${L}/単語`;
    case 'text':return `${L}/本文`;
    case 'text_video':return `${L}/本文/動画`;
    case 'exercise_video':return `${L}/宿題/${x.ex}/動画`;
    case 'listen':return x.k?`${L}/リスニング/順番${x.k}`:`${L}/リスニング`;
    case 'listen_answer':return `${L}/リスニング/順番${x.k}/答え`;
    case 'homework':return `${L}/宿題`;
    case 'homework_all':return `${L}/宿題/${{problem:'問題',hint:'ヒント',answer:'答え'}[x.view]||'問題'}`;
    case 'exercise':return `${L}/宿題/${x.ex}${x.view&&x.view!=='problem'?'/'+{hint:'ヒント',answer:'答え'}[x.view]:''}`;
    case 'exercise_audio':return `${L}/宿題/${x.ex}/音声${x.from>1?'/'+x.from:''}`;
  }
  return ROOT;
}

// --- natural phrasing and follow-ups ----------------------------------------------------------------------------------
function partOf(s){
  if(/リスニング.*(?:答え|こたえ|正解)|(?:答え|正解).*リスニング|順番/.test(s))return {part:'listen_answer',k:Number((s.match(/(?:答え|正解|順番)\s*(\d)/)||[])[1])||null};
  if(/リスニング|ランダム|聞き取り|ききとり/.test(s))return {part:'listen'};
  // 「宿題2の答え」「宿題3」 are the exercises; 「宿題のヒント」「宿題の答え」 all of the lesson's homework at once.
  const hw=s.match(/宿題\s*(?:の)?\s*([1-3一二三])/);
  if(hw)return viewOf(s)==='audio'?{part:'exercise_audio',ex:num(hw[1])||1,from:1}:{part:'exercise',ex:num(hw[1])||1,view:asView(viewOf(s))};
  if(/宿題/.test(s)&&/ヒント|ひんと/.test(s))return {part:'homework_all',view:'hint'};
  if(/宿題/.test(s)&&/答え|こたえ|解答|正解/.test(s))return {part:'homework_all',view:'answer'};
  const ex=s.match(/練習問題\s*([1-3一二三])/);
  if(ex)return viewOf(s)==='audio'?{part:'exercise_audio',ex:num(ex[1])||1,from:1}:{part:'exercise',ex:num(ex[1])||1,view:asView(viewOf(s))};
  if(/宿題|課題|練習問題/.test(s))return {part:'homework'};
  if(/単語|たんご|^表$|の表|小テスト/.test(s))return {part:'words'};
  if(/本文|会話|課文/.test(s))return {part:'text'};
  const v=viewOf(s);if(v!=='hanzi')return {part:'view',view:v};
  return null;
}
function viewOf(s){return /音声|おんせい|読み上げ|聞く|きく/.test(s)?'audio':/ヒント|ひんと/.test(s)?'ja':/答え|こたえ|解答|正解|全部|ぜんぶ/.test(s)?'answer':/訳|意味|日本語/.test(s)?'ja':/拼音|ピンイン|pinyin/i.test(s)?'pinyin':'hanzi'}
function naturalNode(q,{last,inPractice}){
  if(/(?:19|20)\d{2}|[0-9]{2}\s*年度?/.test(q))return null;
  // A bare 「拼音」「訳」 on an exercise still opens its answer / hint view.
  if(!/^(?:拼音|ピンイン|pinyin|訳|やく|意味)$/i.test(q)&&/訳して|訳す|翻訳|ピンイン|拼音|pinyin|発音|読み方|どう読む|意味(?:は|を|教えて|って)/i.test(q))return null;
  if(/^(?:英語)\s*(?:の)?\s*(?:宿題|課題|今週|小テスト)/i.test(q))return {part:'en_listen',lb:'default'};
  if(/^前期\s*(?:の)?\s*(?:unit|ユニット|単元)\s*\d{1,2}/i.test(q))return {part:'en_lterm',term:'前期'};
  const bk=bookOf(q),lm=q.match(/第?\s*([0-9]{1,2}|[一二三四五六七八九十]{1,3})\s*[課课]/);
  const lang=LANGS.find(x=>q.normalize('NFKC').includes(x.normalize('NFKC')));
  if(lang&&(/教材|資料|練習問題|課題|小テスト|CALL/.test(q)||(inPractice&&q===lang)))return languageRecordsFor(STORE,lang).length?{part:'lang',lang,page:1}:{part:'language_none',lang};
  if(/^英語教材$/i.test(q))return {part:'en_menu'};
  // Short listening requests start at the semester selector; specific unit requests open directly.
  const listening=/^(?:(?:英語[の\s]*)?(?:リスニング|りすにんぐ)|listening)(?:\s*(?:の|を|は|が)?\s*(?:答え|こたえ|回答|解答|正解|ヒント|問題|answers?|hints?|questions?))?\s*(?:を)?(?:教えて|見せて|ください|ちょうだい|ある|ありますか)?[?？!！。]*$/i.test(q);
  if(listening&&(!last?.book||/^英語|^listening/i.test(q)))return {part:'en_lterms'};
  // Contextual follow-ups for listening units (script, audio, hint, answer, or switching units).
  const listenOn=/^en_l/.test(last?.part||'')||(last?.part==='copyright_blocked'&&/リスニング/.test(last?.subject||''));
  const bareUnit=!listenOn&&/^(?:unit|ユニット|ゆにっと)\s*\d{1,2}(?!\d)/i.test(q);
  if(listenOn||bareUnit){
    const lb=(listenOn&&last?.lb)||'default';
    const um=q.match(/^(?:unit|ユニット|ゆにっと|単元|レッスン|lesson|第)?\s*(\d{1,2})\s*(?:回|課)?(?:\s*(?:の|を)?\s*(問題|ヒント|答え|解答|スクリプト|音声))?\s*(?:見せて|みせて|ちょうだい|頂戴|ください|下さい|を?開いて|は)?[?？]?$/i);
    if(um){const unit=String(Number(um[1]));const w=um[2]||'';
      if(/スクリプト/.test(w))return {part:'en_lscript',lb,unit};
      if(/音声/.test(w))return {part:'en_laudio',lb,unit};
      const view=/答え|解答/.test(w)?'answer':/ヒント/.test(w)?'hint':/問題/.test(w)?'problem':undefined;
      return {part:'en_lunit',lb,unit,view}}
    if(listenOn&&last.unit&&q.length<=40){
      const at={lb,unit:last.unit};
      if(/スクリプト|全文|script|英文|本文/i.test(q))return {part:'en_lscript',...at};
      if(/^(?:音声|おんせい|audio|音源|聞きたい|聴きたい)/i.test(q)||/音声.*(?:ある|聞|聴|ない)/.test(q))return {part:'en_laudio',...at};
      if(LIST_BOOKS.has(lb)&&last.part!=='en_litem'){
        if(/答え|こたえ|解答|回答|正解|answer/i.test(q))return {part:'en_lunit',...at,view:'answer'};
        if(/ヒント|ひんと|hint/i.test(q))return {part:'en_lunit',...at,view:'hint'};
        if(/^(?:問題|もんだい)/.test(q))return {part:'en_lunit',...at,view:'problem'};
      }
    }
  }
  // When a textbook lesson is active, a bare lesson number jumps directly to that lesson.
  if(last?.book&&/^\d{1,2}$/.test(q)&&Number(q)>=1&&Number(q)<=30)return {book:last.book,n:Number(q),part:'lesson'};
  // Academic calendar queries.
  if(/^(?:スケジュール|学年暦|年間予定|行事予定|大学の予定|次の予定|今後の予定|近い予定|授業日程|授業日カレンダー|アカデミックカレンダー)[?？]?$/.test(q)||/^(?:後期|前期)?(?:の)?履修登録(?:は|って)?いつ(?:まで)?[?？]?$/.test(q))return {part:'sched'};
  if(/^(?:英単語|基本英単語)$/i.test(q))return {part:'en_sets'};
  const chinese=CHINESE.test(q),asked=partOf(lm?q.replace(lm[0],''):q);
  // A named course's past-paper / credit / syllabus question belongs to course search,
  // even when a study card is currently on screen.
  if(last?.book&&/(?:過去問|単位取得率|単位取得|シラバス|講義|授業|成績|GPA)/i.test(q))return null;
  // Short follow-ups on the card on screen.
  if(!bk&&!chinese&&!lm){
    if(last?.part==='en_lunit'&&last.unit&&LIST_BOOKS.has(last.lb||'default')&&q.length<=20){
      const at={part:'en_lunit',lb:last.lb||'default',unit:last.unit};
      if(/^(?:ヒント|ひんと|hint)$/i.test(q))return {...at,view:'hint'};
      if(/^(?:答え|こたえ|answer)$/i.test(q))return {...at,view:'answer'};
      if(/^(?:問題|もんだい)$/.test(q))return {...at,view:'problem'};
    }
    if(last?.part==='en_litem'&&last.unit&&q.length<=20){
      const at={part:'en_litem',lb:last.lb||'default',unit:last.unit,i:last.i||1};
      if(/^(?:ヒント|ひんと|hint)$/i.test(q))return {...at,view:'hint'};
      if(/^(?:答え|こたえ|answer)$/i.test(q))return {...at,view:'answer'};
      if(/^(?:次|つぎ|次へ|次の問題|next)$/i.test(q))return {...at,i:at.i+1,view:'problem'};
      if(/^(?:前|まえ|前へ)$/.test(q))return {...at,i:Math.max(1,at.i-1),view:'problem'};
    }
    if(String(last?.part||'').startsWith('en_')&&last.set&&q.length<=40){
      const at={set:last.set,mode:last.mode,i:last.i||1};
      if(/^(?:答え|こたえ|answer)$/i.test(q)&&last.mode)return {part:'en_a',...at};
      if(/^(?:次|つぎ|次へ|next)$/i.test(q)&&last.mode)return {part:'en_q',...at,i:at.i+1};
      if(/^(?:前|まえ|前へ)$/.test(q)&&last.mode)return {part:'en_q',...at,i:Math.max(1,at.i-1)};
      if(/^(?:もう一周|最初から解く)$/.test(q)&&last.mode)return {part:'en_q',...at,i:1};
      // A typed English word on a 日→英 or 穴埋め question is shown beside the answer (no marking).
      if(last.part==='en_q'&&last.mode!=='ej'&&/^[A-Za-z][A-Za-z '\-]{0,29}$/.test(q))return {part:'en_a',...at,attempt:q};
    }
    if(!last?.book||!last.n||q.length>24)return null;
    if(/^(?:続き|つづき|次の音声)$/.test(q)&&last.part==='exercise_audio')return {...last,from:(last.from||1)+AUDIO_PAGE};
    if(/^(?:動画|ビデオ|video)$/i.test(q))return last.ex?{book:last.book,n:last.n,part:'exercise_video',ex:last.ex}:{book:last.book,n:last.n,part:'text_video'};
    const nav=/^(?:次|つぎ|次の課)$/.test(q)?1:/^(?:前|まえ|前の課)$/.test(q)?-1:0;
    let p=nav?{part:'lesson'}:asked;if(!p)return null;
    if(p.part==='view'&&/^listen/.test(last.part||'')&&p.view==='answer')p={part:'listen_answer',k:last.k};
    else if(p.part==='view'&&!last.ex&&['lesson','homework','homework_all'].includes(last.part)&&(p.view==='answer'||p.view==='ja')&&/^(?:ヒント|ひんと|答え|こたえ|解答|正解)(?:は|を)?(?:見せて|みせて|見たい|ちょうだい)?[?？]*$/.test(q))p={part:'homework_all',view:p.view==='answer'?'answer':'hint'};
    else if(p.part==='view')p=last.ex?(p.view==='audio'?{part:'exercise_audio',ex:last.ex,from:1}:{part:'exercise',ex:last.ex,view:asView(p.view)}):{part:'homework'};
    return {book:last.book,n:last.n+nav,...p,nav};
  }
  // Textbook lesson lookup (explicit volume or language + lesson number).
  const bareChinese=/^(?:中国語|ちゅうごくご|中文|チャイニーズ)$/i.test(q);
  const bareLesson=lm&&/^第?\s*(?:[0-9]{1,2}|[一二三四五六七八九十]{1,3})\s*[課课]\s*(?:の\s*)?(?:単語|リスニング|宿題|本文|答え|ヒント|音声)?$/.test(q);
  if(!((bk&&(/巻/.test(q)||lm||chinese||asked))||(chinese&&(lm||asked||inPractice||bareChinese))||(lm&&(last||bareLesson))))return null;
  const id=bk||last?.book||(lm||asked?DEFAULT_BOOK:null);
  if(!id)return {part:'books'};
  const n=lm?num(lm[1]):null;
  if(!n)return {part:'lessons',book:id,asked:asked?.part||null};
  const p=asked?.part==='view'?(asked.view==='audio'?{part:'exercise_audio',ex:1,from:1}:{part:'exercise',ex:1,view:asView(asked.view)}):asked||{part:'lesson'};
  return {book:id,n,...p};
}

// Builds personalized root study shelves from user history, falling back to default shelves.
function dynamicRootSubjects({memory,usage,userId}={}){
  const dir=materialDirectory();
  const byName=new Map(dir.map(x=>[titleKey(x.name),x]));
  const byId=new Map(dir.filter(x=>x.courseId).map(x=>[x.courseId,x]));
  const picked=[],seen=new Set();
  const add=item=>{
    if(!item||seen.has(item.command))return;
    seen.add(item.command);
    picked.push({name:item.name,count:item.count,countLabel:item.countLabel||`${item.count}ファイル`,command:item.command});
  };
  const mem=memory&&userId?memory.get(userId):null;
  if(mem?.recentCourses?.length){
    for(const rc of mem.recentCourses){
      if(picked.length>=8)break;
      const direct=byId.get(rc.id)||byName.get(titleKey(rc.base));
      if(direct){add(direct);continue}
      const c=STORE?.byId?.get(rc.id);
      if(c){
        const m=materialLinksForCourse(STORE,c);
        if(m.hasMaterials){
          if(m.shelfPath&&m.shelfPath.includes('/中国語'))add(byName.get(titleKey('中国語')));
          else if(m.shelfPath&&m.shelfPath.includes(EN_NAME))add(byName.get(titleKey(EN_NAME)));
          else if(m.language)add(byName.get(titleKey(m.language)));
          else{
            const hit=dir.find(d=>d.courseId===c.id||titleKey(d.name)===titleKey(c.base));
            if(hit)add(hit);
          }
        }
      }
    }
  }
  if(usage&&userId&&picked.length<8){
    for(const u of usage.top(userId,10)){
      if(picked.length>=8)break;
      const t=String(u.text||'');
      if(t.includes('/中国語'))add(byName.get(titleKey('中国語')));
      else if(t.includes('/'+EN_NAME))add(byName.get(titleKey(EN_NAME)));
      else if(t.includes('/線形代数'))add(byName.get(titleKey('線形代数')));
      else if(t.includes('/微分積分'))add(byName.get(titleKey('微分積分')));
      else{
        const m=t.match(/\/講義\/([^/]+)/);
        if(m&&byId.has(m[1]))add(byId.get(m[1]));
      }
    }
  }
  for(const def of [EN_NAME,'中国語','線形代数','微分積分']){
    if(picked.length>=8)break;
    add(byName.get(titleKey(def)));
  }
  for(const s of subjects().filter(s=>s.own)){
    if(picked.length>=8)break;
    add(byName.get(titleKey(s.name)));
  }
  for(const d of dir){
    if(picked.length>=8)break;
    add(d);
  }
  return {subjects:picked.slice(0,8),directoryCount:dir.length,showFirstTimeNote:Boolean(memory&&userId&&!mem?.seen?.materialsNote)};
}

// --- resolving a node --------------------------------------------------------------------------------------------------
// Returns a result for the bot, or null when the message is not about these. inPractice: the person is in
// /授業内課題と小テスト, so 「中国語」 alone opens the books. onScreen: the last reply was one of these cards.
export function studyRoute(query,{ctx,remember,base,inPractice=false,onScreen=false,memory=null,usage=null,userId=null}){
  const q=String(query||'').normalize('NFKC').trim();
  const last=onScreen?ctx?.lastStudy||null:null;
  const node=isPath(q)?parsePath(q):naturalNode(q,{last,inPractice});
  if(!node)return null;
  return resolve(node,last,{remember,base,ctx,memory,usage,userId});
}
function resolve(x,last,{remember,base,ctx,memory=null,usage=null,userId=null}){
  const result=r=>{
    const path=pathOf(r);
    remember({lastStudy:{book:r.book||null,n:r.lesson?.n??r.n??null,part:r.part,ex:r.ex??null,k:r.k??null,from:r.from??null,set:r.set??null,mode:r.mode??null,i:r.i??null,unit:r.unit??null,lb:r.lb??null}});
    return {...base,kind:'study',courses:[],route:'study_'+(r.about?'about':r.part),...r,path};
  };
  // 過去問 of a course: the same reply as asking 「<講義>の過去問」 in chat.
  if(x.part==='past_course')return {...base,kind:'redirect',route:'study_past_course',courses:[],redirect:`${x.course}の過去問`};
  if(x.part==='practice_course')return {...base,kind:'redirect',route:'study_practice_course',courses:[],redirect:`${x.course}の演習問題`};
  if(x.part==='course_assessments'){
    const c=STORE?.byId.get(x.courseId);if(!c)return result({part:'root',...dynamicRootSubjects({memory,usage,userId})});
    const items=assessmentMaterialsForCourse(STORE,c);
    return result({...x,title:`${c.base||c.name}　小テスト・課題・例題`,total:items.length,items});
  }
  if(x.part==='course_materials'){const c=STORE?.byId.get(x.courseId);if(!c)return result({part:'root',...dynamicRootSubjects({memory,usage,userId})});const m=materialLinksForCourse(STORE,c),all=[...m.languageItems,...m.courseMaterials].filter(x=>x.url||x.command),pages=Math.max(1,Math.ceil(all.length/8)),page=Math.min(pages,x.page||1);return result({...x,page,pages,total:all.length,title:c.base||c.name,items:all})}
  if(x.part==='directory'){const all=materialDirectory(),pages=Math.max(1,Math.ceil(all.length/10)),page=Math.min(pages,x.page||1);return result({...x,page,pages,total:all.length,items:all})}
  if(x.part==='category'){
    const catOf=name=>{
      if(/微分積分|線形代数|数学|解析|代数|幾何|確率|統計|数理/.test(name))return '数学';
      if(/英語|中国語|ドイツ語|フランス語|スペイン語|朝鮮語|ロシア語|イタリア語|アラビア語|語学/.test(name))return '語学';
      if(/情報|アルゴリズム|OS|オペレーティング|ネットワーク|ソフト|グラフ|計算機|物理|化学|電気|電子|機械|工学|量子|熱力|電磁気|生物/.test(name))return '情報・理工';
      return '人社・他';
    };
    const all=materialDirectory().filter(it=>catOf(it.name)===x.cat);
    // Group parenthesized siblings (e.g. 統計学（基礎）/（応用）) into one family entry when >=2 exist.
    const byFam=new Map();
    for(const it of all){
      const fam=it.name.replace(/[（(〈《][^）)〉》]+[）)〉》]/g,'').trim()||it.name;
      if(!byFam.has(fam))byFam.set(fam,[]);
      byFam.get(fam).push(it);
    }
    const grouped=[];
    for(const [fam,list] of byFam){
      if(list.length===1)grouped.push(list[0]);
      else{
        const sum=list.reduce((n,i)=>n+(Number(i.count)||0),0);
        grouped.push({name:`${fam}（${list.length}系統）`,count:sum,countLabel:`${sum}ファイル`,command:`${ROOT}/系統/${fam}`});
      }
    }
    const pages=Math.max(1,Math.ceil(grouped.length/10)),page=Math.min(pages,x.page||1);
    return result({...x,title:`${x.cat}の資料`,page,pages,total:grouped.length,items:grouped});
  }
  if(x.part==='family'){
    const all=materialDirectory().filter(it=>(it.name.replace(/[（(〈《][^）)〉》]+[）)〉》]/g,'').trim()||it.name)===x.family);
    return result({...x,title:`${x.family}（所属別）`,page:1,pages:1,total:all.length,items:all});
  }
  if(x.part==='root')return result({...x,...dynamicRootSubjects({memory,usage,userId})});
  if(x.part==='quiz')return result({...x,subjects:subjects().filter(s=>s.own)});
  if(x.part==='aid')return result({part:'root',...dynamicRootSubjects({memory,usage,userId})});
  if(x.part==='soudan'){const items=soudanItems();return result({...x,cats:SOUDAN_CATS.map(name=>({name,n:items.filter(q=>q.category===name).length})).filter(c=>c.n)})}
  if(x.part==='soudan_cat')return result({...x,items:soudanItems().filter(q=>q.category===x.cat).map(q=>q.title)});
  if(x.part==='soudan_item')return result({...x,faq:soudanItems().find(q=>q.title===x.title)});
  if(x.part==='en_menu')return result(x);
  if(x.part==='wip')return result(x);
  if(x.part==='phys')return result({...x,parts:PHYS_PARTS});
  if(x.part==='sched'||x.part==='sched_all'){
    const S=schedData();if(!S)return result({part:'quiz',subjects:subjects().filter(s=>s.own)});
    const head={title:S.title,note:S.note,page:S.page,source:S.source,image:S.image,preview:S.preview,periods:S.periods};
    if(x.part==='sched_all')return result({...x,...head,events:S.events});
    return result({...x,...head,...schedNow(base?.now)});
  }
  if(x.part==='lang'){
    const all=languageRecordsFor(STORE,x.lang),size=8,total=all.length,maxPage=Math.max(1,Math.ceil(total/size));
    if(!total)return result({part:'language_none',lang:x.lang,message:`${x.lang}の公開教材はまだ収録されていません。`,chips:[{label:'資料',text:`${ROOT}/${QUIZ}`}]});
    const page=Math.min(maxPage,Math.max(1,x.page||1)),offset=(page-1)*size;
    return result({...x,page,total,offset,items:all.slice(offset,offset+size),prevText:page>1?`${ROOT}/${QUIZ}/${x.lang}/ページ/${page-1}`:null,nextText:page<maxPage?`${ROOT}/${QUIZ}/${x.lang}/ページ/${page+1}`:null});
  }
  if(x.part==='language_none')return result({...x,message:`${x.lang}の公開教材はまだ収録されていません。`,chips:[{label:'資料',text:`${ROOT}/${QUIZ}`}]});
  if(x.part==='language_record'){
    const item=languageRecordsFor(STORE,x.lang).find(v=>v.id===x.id);
    return item?result({...x,item}):result({part:'language_none',lang:x.lang,message:`${x.lang}の教材情報が見つかりません。`,chips:[{label:'資料',text:`${ROOT}/${QUIZ}`}]});
  }

  if(x.part==='math'||x.part==='math_pick')return result({...x,courses:subjectOf(x.subject)?.math||[]});
  if(x.part==='en_lterms'){const bs=listenBooks();if(!bs.length)return result({part:'en_menu'});
    return result({...x,terms:['前期','後期'].map(term=>({term,books:bs.filter(b=>b.term===term).map(b=>({id:b.id,label:b.label,source:b.source,count:b.units.length}))})).filter(t=>t.books.length)})}
  // Data-driven copyright restrictions on listening books and individual units.
  if(x.part==='en_lterm'){
    const books=listenBooks().filter(b=>b.term===x.term);
    if(books.length&&books.every(b=>b.restricted))return result({part:'copyright_blocked',subject:`${EN_NAME} リスニング（${x.term}）`,note:COPYRIGHT_NOTICE});
    return result({...x,books:books.map(b=>({id:b.id,label:b.label,source:b.source,status:b.status||null,count:b.units.length,restricted:Boolean(b.restricted)}))});
  }
  if(['en_listen','en_lunit','en_litem','en_lscript','en_laudio'].includes(x.part)){
    const B=listenBook(x.lb||'default');if(!B)return result({part:'en_menu'});
    if(B.restricted)return result({part:'copyright_blocked',subject:`${EN_NAME} リスニング`,item:`${B.term} ${B.label}`,note:COPYRIGHT_NOTICE});
    const isRestrictedUnit=u=>Boolean(u?.restricted);
    const units=B.units.map(u=>({no:u.no,name:unitName(B.id,u.no),title:u.title,count:listenItems(u).length,audio:(u.audio||[]).length,restricted:isRestrictedUnit(u)}));
    const head={lb:B.id,term:B.term,label:B.label,source:B.source,status:B.status||null,bookAbout:B.about||null};
    const patterns=[];
    if(x.part==='en_listen')return result({...x,...head,units,patterns});
    const u=B.units.find(v=>v.no===String(x.unit));if(!u)return result({...x,...head,part:'en_listen',units,patterns,missingUnit:x.unit});
    if(isRestrictedUnit(u))return result({part:'copyright_blocked',subject:`${EN_NAME} リスニング`,item:`${B.label} ${unitName(B.id,u.no)}`,note:COPYRIGHT_NOTICE});
    const uh={...head,unit:u.no,unitName:unitName(B.id,u.no),title:u.title,audio:u.audio||[],listenNote:u.answerNote||B.note};
    if(x.part==='en_lscript')return result({...x,...uh,script:u.script||[]});
    if(x.part==='en_laudio')return result({...x,...uh});
    const items=listenItems(u);
    if(x.part==='en_lunit'&&LIST_BOOKS.has(B.id)){
      if(!x.view)return result({...x,...uh,part:'en_lmenu',count:items.length,hasScript:Boolean(u.script?.length)});
      return result({...x,...uh,items,view:x.view,note:null,listMode:true});
    }
    if(x.part==='en_lunit')return result({...x,...uh,items});
    if(x.i>items.length)return result({...x,...uh,part:'en_lunit',items,done:true});
    const key=B.id==='default'?`enl|${u.no}|${x.i}`:`enl|${B.id}|${u.no}|${x.i}`,seen={...(ctx?.studySeen||{})};let view=x.view||'problem',note=null;
    if(view==='answer'&&!seen[key]){view='hint';note='答えはヒントのあとに開く。'}
    if(view==='hint'&&!seen[key]){seen[key]=1;remember({studySeen:seen})}
    return result({...x,...uh,view,note,item:items[x.i-1],total:items.length});
  }
  if(String(x.part).startsWith('en_')){
    const E=enData();
    if(!E||E.restricted)return result({part:'en_words_blocked',subject:`${EN_NAME} 単語`,note:COPYRIGHT_NOTICE});
    if(x.part==='en_sets')return result({...x,sets:E.sets||[]});
    const set=(E.sets||[]).find(s=>setKey(s)===x.set);if(!set)return result({part:'en_sets',sets:E.sets||[]});
    if(x.part==='en_set'||x.part==='en_list')return result({...x,wordSet:set});
    const idx=(x.i||1)-1;
    if(idx>=(set.words||[]).length)return result({...x,part:'en_end',wordSet:set});
    return result({...x,wordSet:set,word:set.words[idx],total:set.words.length});
  }
  if(x.part==='books'){
    const available=Object.entries(BOOKS).filter(([id])=>book(id)?.lessons?.length).map(([id,meta])=>({id,label:meta.label}));
    if(available.length===1){
      const only=available[0],B=book(only.id);
      const lastLessonN=ctx?.lastStudy?.book===only.id?ctx?.lastStudy?.n:null;
      return result({part:'lessons',book:only.id,bookLabel:only.label,books:available,lessons:B.lessons,lastLessonN});
    }
    return result({...x,books:available});
  }
  if(x.part==='subject')return result({...x,subjectInfo:subjectOf(x.subject)});
  if(x.part==='subject_none')return result({...x,message:`「${x.subject}」の資料はまだ無い。`,chips:[{label:'資料',text:ROOT}]});
  const B=book(x.book);
  if(!B||!Array.isArray(B.lessons)||!B.lessons.length)return result({...x,part:'none',message:`${(BOOKS[x.book]||BOOKS[DEFAULT_BOOK]).label}はまだ無い。`,chips:[{label:'資料',text:ROOT}]});
  if(x.part==='lessons')return result({...x,bookLabel:BOOKS[x.book].label,lessons:B.lessons,lastLessonN:ctx?.lastStudy?.book===x.book?ctx?.lastStudy?.n:null});
  const L=B.lessons.find(l=>l.n===x.n);
  const first=B.lessons[0].n,lastN=B.lessons[B.lessons.length-1].n;
  if(!L)return result({part:'none',book:x.book,message:x.nav?(x.nav>0?'これが最後の課。':'これが最初の課。'):`第${x.n}課はない（第${first}〜${lastN}課）。`,chips:[{label:'課の一覧',text:bookPath(x.book)}]});
  const head={...x,bookLabel:BOOKS[x.book].label,lesson:L,n:L.n,firstN:first,lastN};
  if(['lesson','words','text','homework'].includes(x.part))return result(head);
  if(x.part==='homework_all'){if(x.view!=='problem'){const seen={...(ctx?.studySeen||{})};for(const e of L.exercises)seen[`${x.book}|${L.n}|${e.no}`]=1;remember({studySeen:seen})}return result({...head,view:x.view||'problem'})}
  if(x.part==='text_video')return L.textVideo?result(head):result({...head,part:'text'});
  if(x.part==='listen'){
    // Three shuffled orders per lesson; without one named, a different one from the last.
    const named=x.k&&L.listen.find(l=>l.k===x.k);
    const pool=L.listen.filter(l=>l.k!==last?.k&&l.audio);const pick=named||(pool.length?pool:L.listen)[Math.floor(Math.random()*(pool.length||L.listen.length))];
    if(!pick?.audio)return result({...head,part:'none',message:'この課のリスニング音声はまだ無い。'});
    return result({...head,listen:pick,k:pick.k});
  }
  if(x.part==='listen_answer'){const pick=L.listen.find(l=>l.k===(x.k||last?.k))||L.listen[0];return result({...head,listen:pick,k:pick?.k})}
  const E=L.exercises.find(e=>e.no===x.ex);
  if(!E)return result({...head,part:'none',message:`第${L.n}課の練習問題は${L.exercises.map(e=>e.no).join('・')}。`,chips:L.exercises.map(e=>({label:`練習問題${e.no}`,text:`${lessonPath(x.book,L.n)}/宿題/${e.no}`}))});
  if(x.part==='exercise'||x.part==='exercise_video'){
    // The answer (and the video, which shows it) only after this person has opened the hint of this exercise.
    const key=`${x.book}|${L.n}|${E.no}`,seen={...(ctx?.studySeen||{})};
    let view=x.part==='exercise_video'?'answer':(x.view||'problem'),note=null;
    if(view==='answer'&&!seen[key]){view='hint';note=x.part==='exercise_video'?'動画は答えと一緒に開く。先にヒント（訳）から。':'答えはヒント（訳）のあとに開く。'}
    if(view==='hint'&&!seen[key]){seen[key]=1;const ks=Object.keys(seen);for(const k of ks.slice(0,Math.max(0,ks.length-300)))delete seen[k];remember({studySeen:seen})}
    if(x.part==='exercise_video'&&view==='answer'&&E.video)return result({...head,exercise:E,ex:E.no});
    return result({...head,part:'exercise',exercise:E,ex:E.no,view,note});
  }
  if(x.part==='exercise_audio'){
    const items=E.items.map((it,i)=>({...it,i:i+1})).filter(it=>it.audio);
    const from=Math.min(Math.max(1,x.from||1),Math.max(1,items.length));
    return result({...head,exercise:E,ex:E.no,from,items:items.filter(it=>it.i>=from).slice(0,AUDIO_PAGE),more:items.some(it=>it.i>=from+AUDIO_PAGE)});
  }
  return null;
}
export {VIEWS};
