// Rules only: the subject and what is wanted are read from a small word list and turned into the Japanese question the
// router already answers. The reply keeps the Japanese data and adds one English line on top.

const SUBJECTS=[
  ['quantum mechanics','量子力学'],['linear algebra','線形代数学'],['differential equations','微分方程式'],
  ['electromagnetism','電磁気学'],['thermodynamics','熱力学'],['organic chemistry','有機化学'],['physical chemistry','物理化学'],
  ['chemistry lab','基礎化学実験'],['chemistry experiment','基礎化学実験'],
  ['english reading','英語リーディング'],['english writing','英語ライティング'],['computer science','情報'],['japanese constitution','日本国憲法'],
  ['calculus','微分積分学'],['mechanics','力学'],['physics','物理学'],['chemistry','化学'],['biology','生物学'],['statistics','統計学'],
  ['probability','確率論'],['programming','プログラミング'],['chinese','中国語'],['german','ドイツ語'],['french','フランス語'],
  ['spanish','スペイン語'],['korean','朝鮮語'],['russian','ロシア語'],['italian','イタリア語'],['english','英語'],['economics','経済学'],
  ['law','法学'],['constitution','日本国憲法'],['psychology','心理学'],['philosophy','哲学'],['ethics','倫理学'],['history','歴史学'],
  ['sociology','社会学'],['geography','地理学'],['literature','文学'],['mathematics','数学'],['math','数学'],['sports','スポーツ実習'],
];
const INTENTS=[
  [/\b(?:past|old|previous|former)\s+(?:exam|exams|test|tests|paper|papers)\b|\bexam\s+papers?\b|\bpast\s+questions?\b/,'の過去問'],
  [/\bpass(?:ing)?\s+rates?\b|\bcredit\s+rates?\b|\bfail(?:ure)?\s+rates?\b|\bhow\s+many\s+(?:people\s+)?(?:pass|fail)/,'の単位修得率'],
  [/\bgrad(?:ed|ing)\b|\bevaluat(?:ed|ion)\b|\bassessment\b|\bhow\s+(?:is|are)\s+.+\s+scored\b/,'の評価方法'],
  [/\breviews?\b|\breputation\b|\bopinions?\b|\bis\s+it\s+(?:easy|hard|difficult)\b|\b(?:easy|hard|difficult)\b/,'の評判'],
  [/\bsyllabus\b/,'のシラバス'],
  [/\b(?:teacher|teachers|professor|professors|lecturer|instructor)\b|\bwho\s+teaches\b/,'の担当は？'],
];
// Conditions on any course (no subject): 「Which classes have no attendance?」.
const CONDS=[
  [/\bno\s+attendance\b|\battendance\s+(?:is\s+)?not\s+(?:required|taken|checked)\b|\bwithout\s+attendance\b/,'出席なし'],
  [/\b(?:light|little|easy)\s+attendance\b/,'出席が軽い'],
  [/\b(?:report|reports|essay|essays)\s+only\b|\bonly\s+(?:a\s+)?(?:report|reports|essay|essays)\b/,'レポートだけ'],
  [/\bno\s+(?:final\s+)?exams?\b|\bwithout\s+(?:an?\s+)?exams?\b/,'試験なし'],
  [/\beasy\s+(?:credit|credits|a|to\s+pass)\b|\bhigh\s+pass(?:ing)?\s+rate\b/,'単位が取りやすい'],
  [/\b(?:with|have|has|having)\s+past\s+(?:exams?|papers?)\b/,'過去問がある'],
];
const COND_EN={'出席なし':'no attendance','出席が軽い':'light attendance','レポートだけ':'report only','試験なし':'no exam','単位が取りやすい':'easy to pass','過去問がある':'has past exams'};
const DAYS={monday:'月',tuesday:'火',wednesday:'水',thursday:'木',friday:'金',saturday:'土'};
const STOP=new Set('is are am was were be do does did there a an the any some for of in on at to about with and or what which who how when where why can could would will i you me my your it its this that these those please tell show give find get have has want need course courses class classes lecture lectures subject subjects university hi hello'.split(' '));
const GREETING=/^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening)|thanks?|thank\s+you|what\s+can\s+you\s+do\??|who\s+are\s+you\??|help)[!.?\s]*$/i;

export const isEnglishText=t=>{const s=String(t||'').normalize('NFKC').trim();if(/https?:\/\/|www\.|@/.test(s))return false;return /^[A-Za-z][A-Za-z0-9\s,.'’?!&()\-:/]*$/.test(s)&&/[A-Za-z]{2}/.test(s)};

// → null (not English) | {reply} (answer in English directly) | {ja, lead} (route the Japanese question, put lead on top)
export function englishQuery(text,isTitle=()=>false){
  const raw=String(text||'').normalize('NFKC').trim();
  if(!isEnglishText(raw))return null;
  if(GREETING.test(raw))return {reply:'Hi! I search the university course database (past exams, student reviews, pass rates). Send a course name — e.g. "Linear Algebra past exams" or 線形代数学 — and I will show what I have. The data itself is in Japanese.'};
  const q=' '+raw.toLowerCase().replace(/[?!.,]/g,' ').replace(/\s+/g,' ')+' ';
  const intent=INTENTS.find(([re])=>re.test(q))?.[1]||'';
  const conds=CONDS.filter(([re])=>re.test(q)).map(([,l])=>l);
  const day=Object.entries(DAYS).find(([k])=>q.includes(' '+k+' '))?.[1];
  const per=q.match(/\b([1-7])(?:st|nd|rd|th)\s+period\b|\bperiod\s+([1-7])\b/);
  const time=[day&&day+'曜',per&&(per[1]||per[2])+'限'].filter(Boolean).join(' ');
  const subj=SUBJECTS.find(([en])=>q.includes(' '+en+' '));
  if(conds.length&&!subj){const ja=`${time?time+'の':''}${conds.join('で')}の講義`;return {ja,lead:()=>`Searched classes with: ${conds.map(c=>COND_EN[c]).join(', ')}${time?` (${time})`:''}. The course data is in Japanese.`}}
  // What is left once question words and intent words go: an English course title such as 「Calculus with Exercises B」.
  const rest=raw.replace(/[?!.,]/g,' ').split(/\s+/).filter(w=>w&&!STOP.has(w.toLowerCase())&&!/^(?:past|old|previous|exam|exams|test|tests|paper|papers|pass|passing|rate|rates|credit|grading|graded|evaluation|reviews?|reputation|syllabus|teacher|professor|easy|hard|difficult|period|monday|tuesday|wednesday|thursday|friday|saturday|st|nd|rd|th)$/i.test(w)).join(' ');
  // An English course title (「Calculus with Exercises A」) wins over the subject word inside it.
  const words=raw.replace(/[?!.,]/g,' ').split(/\s+/).filter(Boolean);let span='';
  for(let i=0;i<words.length&&!span;i++)for(let j=words.length;j>i+0;j--){const t=words.slice(i,j).join(' ');if(Array.from(t).length>=6&&isTitle(t)){span=t;break}}
  const titled=Boolean(span);
  const name=titled?span:subj?subj[1]:(Array.from(rest).length>=3?rest:'');
  if(!name&&!time)return {reply:'I can only read short English questions right now. Send a course name and what you want — e.g. "Calculus past exams", "Physics pass rate", "German reviews" — or the Japanese course name (線形代数学, 微分積分学 …).'};
  const ja=`${time?time+' ':''}${name}${intent}`.trim();
  const shown=!titled&&subj;return {ja,lead:()=>`Here is what I found for "${shown?subj[0]:name}"${shown?` (${subj[1]})`:''}. The course data is in Japanese.`};
}
