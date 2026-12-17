// Parses short user self-introductions (faculty, year, class code, graduate/exchange/transfer status)
// so profile messages are recorded cleanly instead of triggering accidental course title searches.
import {surname as surname0} from '../courses/teacher-name.mjs';
const surname=t=>surname0(String(t||'').normalize('NFKC').replace(/[,，]/g,' '));

export const COHORT_DEPT={T:'工学部',S:'理学部',E:'経済学部',L:'法学部',M:'医学部',P:'薬学部',A:'農学部',H:'教養学部',B:'文学部',K:'教育学部'};
export const DEPT_CODE=Object.fromEntries(Object.entries(COHORT_DEPT).map(([k,v])=>[v,k]));
// Faculties whose students have no class code in the syllabus.
export const NO_CLASS_DEPTS=new Set(['文学部','教育学部']);

// Words that name a faculty when a person says it about themselves. Short ones (経済・農・教育) only count in a self-claim shape.
const DEPT_WORDS=[
  ['教養学部',/教養学部|教養/],
  ['工学部',/工学部/],
  ['理学部',/理学部/],
  ['法学部',/法学部/],
  ['経済学部',/経済学部|経済/],
  ['文学部',/文学部/],
  ['教育学部',/教育学部|教育/],
  ['農学部',/農学部/],
  ['医学部',/医学部|医学科/],
  ['薬学部',/薬学部|薬学科|薬科学科/],
];
// Sample departments: [name, faculty, pattern]. Customize to match your university catalog.
const SUB_WORDS=[
  ['電気系','工学部',/電気系|電気工学科/],
  ['情報系','工学部',/情報系|情報学科/],
  ['機械系','工学部',/機械系|機械工学科/],
  ['建築系','工学部',/建築系|建築学科/],
  ['土木系','工学部',/土木系|土木工学科/],
  ['化学系','工学部',/化学系|応用化学科/],
  ['医学科','医学部',/医学科/],
  ['薬学科','薬学部',/薬学科/],
];
export const OTHER_PERSON=/(?:友達|友だち|ともだち|友人|弟|妹|兄|姉|先輩|後輩|彼氏|彼女|息子|娘|子ども|子供|親|母|父|知り合い|同級生|ルームメイト)(?:が|は|の|も)/;
const QUESTION=/[?？]|落とした|おとした|再履|単位未修得|教えて|必修|ある[かの]?$|あります|どう|なに|何|いつ|どこ|どれ|探して|知りたい|見せて|ちょうだい|ください|ほしい|欲しい|過去問|評判|修得率|単位|シラバス|授業|講義|課題|レポート|テスト|試験|楽単|おすすめ/;
const CORRECTION=/^(?:やっぱ(?:り)?|いや|ちがう|違う|違った|間違え(?:た)?|訂正)[、,\s]*|(?:じゃなくて|ではなくて|ではなく)/;
const KANJI_NUM={一:1,二:2,三:3,四:4,五:5,六:6,'１':1,'２':2,'３':3,'４':4,'５':5,'６':6};
const yearOf=s=>{const m=s.match(/([1-6一二三四五六])\s*(?:回生|年生|回目?(?!目)|年(?:目|次)?)(?!\d)/);return m?(KANJI_NUM[m[1]]||Number(m[1])):null};
// 1A01・1a01・1A-01・1 A 01 (NFKC also turns １Ａ０１ into this).
export const COHORT_ANY=/(?<![A-Za-z0-9])([1-4])\s*[-ー－]?\s*([TSELMPAHBK])\s*[-ー－]?\s*(\d{1,2})(?![0-9A-Za-z])/i;

export function parseCohort(text,mem=null){
  const s=String(text||'').normalize('NFKC');
  const m=s.match(COHORT_ANY);
  if(m){const code=`${m[1]}${m[2].toUpperCase()}${Number(m[3])}`;return {cohort:code,year:Number(m[1]),dept:COHORT_DEPT[m[2].toUpperCase()],classNo:Number(m[3])}}
  // 「T13」「t13」: the year from memory, else 1.
  const t=s.match(/(?<![A-Za-z0-9])([TSELMPAHBK])\s*[-ー－]?\s*(\d{1,2})(?![0-9A-Za-z])/i);
  if(t&&/^(?:クラス(?:は|が)?\s*)?[A-Za-z]\s*[-ー－]?\s*\d{1,2}\s*(?:です|だよ|だ|組|クラス)?[!！。]*$/i.test(s.trim())){
    const y=Number(mem?.year)>=1&&Number(mem?.year)<=2?Number(mem.year):1;
    return {cohort:`${y}${t[1].toUpperCase()}${Number(t[2])}`,year:y,dept:COHORT_DEPT[t[1].toUpperCase()],classNo:Number(t[2])};
  }
  // 「13組」「クラスは13」「工学部13組」: the faculty from the same line or from memory.
  const n=s.match(/(?:クラス(?:は|が)?\s*(\d{1,2})(?!\d)|(\d{1,2})\s*組)/);
  if(n){
    const dept=DEPT_WORDS.find(([,re])=>re.test(s))?.[0]||mem?.dept||null;
    const letter=dept?DEPT_CODE[dept]:null;
    if(letter&&!NO_CLASS_DEPTS.has(dept)){const y=yearOf(s)||(Number(mem?.year)>=1&&Number(mem?.year)<=2?Number(mem.year):1);const no=Number(n[1]||n[2]);return {cohort:`${y}${letter}${no}`,year:y,dept,classNo:no}}
    return {needDept:true,classNo:Number(n[1]||n[2])};
  }
  return null;
}

/**
 * The self-introduction in a line, or null. {dept, subDept, year, cohort, grad, prospective, transfer, exchange, other,
 * correction, pure (nothing else asked), rest (the question part, when the line also asks something)}.
 */
export function parseSelfIntro(text,mem=null){
  const s0=String(text||'').normalize('NFKC').trim();
  if(!s0||s0.length>80)return null;
  if(/^(?:hub\/|\/|coursemap:|exam)/.test(s0))return null;
  const out={};
  if(OTHER_PERSON.test(s0)){
    // 「友達が工学部なんだけど」: about someone else; never the person's own.
    if(/学部|学科|回生|年生|受ける|受験|大学生|研究科|院生/.test(s0))return {other:true,pure:!QUESTION.test(s0.replace(OTHER_PERSON,'')),rest:s0};
    return null;
  }
  // The part after じゃなくて is the right one (「工学部じゃなくて理学部」).
  let s=s0;const cut=s0.split(/じゃなくて|ではなくて|ではなく/);if(cut.length>1){s=cut[cut.length-1];out.correction=true}
  if(CORRECTION.test(s0))out.correction=true;
  const exchange=/留学生|exchange student|international student|I'?m an? (?:exchange|international)|study abroad student/i.test(s);
  const prospective=/受験生|受験(?:する|します|予定)|大学(?:を)?(?:受ける|受けます|受けよう|志望)|来年(?:から)?(?:大学)?(?:に)?(?:入る|入学|受ける|入ります)|入学予定|高校生|浪人/.test(s);
  const grad=/研究科|大学院|院生|修士|博士|(?<![A-Za-z])(?:M|D)\s*[1-3](?![0-9A-Za-z])|ドクター|マスター|ポスドク/i.test(s);
  const transfer=/編入/.test(s);
  if(exchange)out.exchange=true;
  if(prospective)out.prospective=true;
  if(grad){out.grad=true;const g=s.match(/([^\s、。]{1,10}研究科)/);if(g)out.gradSchool=g[1];const gy=s.match(/(?<![A-Za-z])([MD])\s*([1-3])(?![0-9])/i);if(gy)out.gradYear=`${gy[1].toUpperCase()}${gy[2]}`;else if(/修士\s*([12一二])/.test(s))out.gradYear=`M${KANJI_NUM[s.match(/修士\s*([12一二])/)[1]]||s.match(/修士\s*([12])/)?.[1]}`}
  if(transfer){out.transfer=true;const ty=s.match(/([2-4])\s*年次/);if(ty)out.year=Number(ty[1])}
  const sub=SUB_WORDS.find(([,,re])=>re.test(s));
  if(sub){out.subDept=sub[0];out.dept=sub[1]}
  const dw=DEPT_WORDS.find(([,re])=>re.test(s));
  if(dw&&!out.dept)out.dept=dw[0];
  if(!out.grad){const y=yearOf(s);if(y&&y<=6&&!out.year)out.year=y}
  const co=parseCohort(s,mem);
  if(co?.cohort){out.cohort=co.cohort;out.year=co.year;out.dept=out.dept&&out.dept!==co.dept?out.dept:co.dept;out.classNo=co.classNo}
  if(out.grad){delete out.year;if(!/学部(?:生)?(?:の|から)/.test(s)){delete out.dept;delete out.subDept}}
  const said=out.dept||out.subDept||out.year||out.cohort||out.grad||out.prospective||out.transfer||out.exchange;
  if(!said)return null;
  // Short words like 経済・教育・情報 only count as a self-claim: with 回生/学部/です…, or as the whole line.
  const claimShape=/(?:です|でした|だよ|だった|だ|でーす|っす|生|所属|在籍|に通って|に入った|になった|しました|した|なんだけど|だけど|ですが|なんですが|なので|だから|なんで)[!！。〜w]*$|^(?:俺|僕|私|自分|わい|うち)(?:は|も)?|回生|年生|学部|学科|研究科|組|クラス|受験|編入|留学生|^I\s*(?:'m|am)\b|^\S{1,14}$/i;
  if(!claimShape.test(s)&&!out.cohort)return null;
  const weakOnly=dw&&!sub&&!out.year&&!out.cohort&&!out.grad&&!out.prospective&&/^(?:経済|教育)$/.test(s.match(dw[1])?.[0]||'')&&!/学部|回生|年生|です|だよ|生$/.test(s);
  if(weakOnly)return null;
  // What is left after the introduction is the question (「文学部だけど微積の過去問ある？」→「微積の過去問ある？」).
  const rest=s0.replace(/^.*?(?:なんだけど|なんですが|だけど|ですが|なので|だから|なんで|です。|です、|だよ。|だよ、|。|、)\s*/,'');
  const restAsks=rest!==s0&&rest.length>=2&&QUESTION.test(rest);
  if(QUESTION.test(s0)&&!restAsks){
    // A question with a faculty word but no self-claim shape before it (「法学部の必修は？」) is not an introduction.
    if(!/(?:なんだけど|なんですが|だけど|ですが|なので|だから|なんで|です|だよ)/.test(s0))return null;
  }
  // Nothing else may be left in the introduction part (a course title is not a department).
  {const intro=restAsks?s0.slice(0,s0.length-rest.length):s;
   let left=intro;for(const re of [sub?.[2],dw?.[1],COHORT_ANY,/[1-6一二三四五六]\s*(?:回生|年生|回目?|年(?:目|次)?)/,/(?<![A-Za-z0-9])[TSELMPAHBK]\s*[-ー－]?\s*\d{1,2}/i,/\d{1,2}\s*組/])if(re)left=left.replace(new RegExp(re.source,'gi'),'');
   const FILLER=new RegExp("[^\\s、。]{1,10}研究科|(?<![A-Za-z])[MD]\\s*[1-3]|I\\s*(?:'m|am)\\s*(?:an?)?|international student|exchange student|上がりました|じゃなくて|ではなくて|なんだけど|なんですが|しました|やっぱり|間違えた|ではなく|上がれた|上がった|あがれた|大学院|受験生|留学生|受ける|します|でした|だった|でーす|クラス|やっぱ|ちがう|違った|だけど|ですが|なので|だから|なんで|院生|修士|博士|受験|編入|大学|来年|から|入る|入学|予定|した|です|だよ|っす|所属|在籍|学部|学科|自分|わい|うち|いや|違う|訂正|まま|今年|志望|高校|浪人|に|を|の|は|も|が|で|だ|生|俺|僕|私|新|[!！。、,.\\s〜w]",'gi');
   left=left.replace(FILLER,'');
   if(left.length>=2)return null}
  out.pure=!restAsks;
  if(restAsks)out.rest=rest;
  return out;
}

const termNow=now=>{const m=new Date(now+9*3600000).getUTCMonth()+1;return m>=4&&m<=9?'前期':'後期'};

/** The courses of a class this term (by the class code in the section), titles only, for the reply buttons. */
export function cohortCourses(store,code,now=Date.now()){
  const re=new RegExp(`(?<![A-Za-z0-9])${code}(?![0-9A-Za-z])`,'i');
  const term=termNow(now);const seen=new Map();
  for(const c of store.courses||[]){
    if(!re.test(`${c.section||''} ${c.name||''}`.normalize('NFKC')))continue;
    const t=String(c.term||'');if(t&&!t.includes(term)&&!t.includes('通年')&&!t.includes('集中'))continue;
    const base=c.base||c.name;if(!seen.has(base))seen.set(base,{base,schedule:String(c.schedule||'').normalize('NFKC').match(/[月火水木金土]\s*[1-6]/)?.[0]?.replace(/\s/g,'')||''});
  }
  const order='月火水木金土';
  return [...seen.values()].sort((a,b)=>(order.indexOf(a.schedule[0])-order.indexOf(b.schedule[0]))||(a.schedule.slice(1)-b.schedule.slice(1)));
}

// English classes with one class code each: the teacher (and term, day) names the class.
const READING=/^英語リーディング/;
const LISTENING=/^英語リスニング/;
const NOT_A_NAME=/^(?:合ってる|あってる|違う|ちがう|そう|うん|はい|いいえ|いや|わからん|わからない|分からない|知らない|しらない|前期|後期|[月火水木金]\s*曜?\s*[1-5]?\s*限?)$/;
export function guessClassFromTeacher(store,text,prevName=''){
  let s=String(text||'').normalize('NFKC');
  if(NOT_A_NAME.test(s.trim())&&!prevName)return {status:'no_name'};
  if(prevName&&/^(?:前期|後期|[月火水木金]\s*曜?\s*[1-5]\s*限?|[\s、,]|前期|後期)+$/.test(s.trim()))s=`${prevName} ${s}`;
  const name=s.replace(/前期|後期|[月火水木金]\s*曜?\s*[1-5]\s*限?|先生|の|です|だよ|クラス|英語リーディング|英語リスニング|英語[RL]|リーディング|リスニング|[、,。\s　]/gi,'');
  if(!name||name.length>12)return {status:'no_name'};
  const term=/前期/.test(s)?'前期':/後期/.test(s)?'後期':null;
  const slot=s.match(/([月火水木金])\s*曜?\s*([1-5])/);
  const collect=BASE=>{const hits=[];
  for(const c of store.courses||[]){
    if(!BASE.test(c.name||''))continue;
    const ts=(c.teachers||[]).map(t=>String(t).normalize('NFKC'));
    const nm=name.toLowerCase();
    if(!ts.some(t=>surname(t).toLowerCase()===nm||t.replace(/[\s　,，]/g,'').toLowerCase().includes(nm)))continue;
    if(term&&!String(c.term||'').includes(term))continue;
    if(slot&&!String(c.schedule||'').normalize('NFKC').replace(/\s/g,'').startsWith(`${slot[1]}${slot[2]}`))continue;
    const codes=[...new Set([...`${c.section||''}`.normalize('NFKC').matchAll(new RegExp(COHORT_ANY.source,'gi'))].map(m=>`${m[1]}${m[2].toUpperCase()}${Number(m[3])}`))];
    if(codes.length===1)hits.push({code:codes[0],course:c});
  }
  return hits};
  // English Reading first; fall back to listening classes when no Reading teacher matches.
  let hits=collect(READING);if(!hits.length)hits=collect(LISTENING);
  const codes=[...new Set(hits.map(h=>h.code))];
  if(!codes.length)return {status:'none',name};
  if(codes.length===1){const h=hits[0];return {status:'one',code:codes[0],teacher:surname(h.course.teachers?.[0]||name)||name,term:h.course.term,slot:String(h.course.schedule||'').normalize('NFKC').match(/[月火水木金]\s*[1-5]/)?.[0]?.replace(/\s/g,'')||'',base:h.course.base||h.course.name}}
  return {status:'many',name,codes,term,options:hits.map(h=>({code:h.code,term:h.course.term,slot:String(h.course.schedule||'').normalize('NFKC').match(/[月火水木金]\s*[1-5]/)?.[0]?.replace(/\s/g,'')||'',base:h.course.base}))};
}

export const CLASS_UNKNOWN=/(?:自分の|俺の|僕の|私の)?クラス(?:番号|記号|名)?(?:が|は|って)?(?:わから|分から|わかん|知らな|しらな|覚えてな|おぼえてな|どこで(?:見|わか|分か|調べ)|どうやって(?:調べ|見|わか|分か)|なに|何)|(?:自分の|俺の|僕の|私の)クラス(?:って|は)?(?:なに|何|どれ)|クラス(?:わからん|わかんない|不明|知らん)/;

export function classUnknownReply(mem){
  const dept=mem?.dept;
  if(dept&&NO_CLASS_DEPTS.has(dept))return {message:`${dept}には、シラバス上のクラス（1A01 のような記号）が無い。分からなくても、講義名を送ればそのまま使える。`,ask:false};
  return {message:'クラス（1A01 のような記号）は、英語リーディングの先生から当てられる。先生の苗字を送って（前期か後期かも分かれば一緒に。例：「山田 後期」）。分からなくても、講義名を送ればそのまま使える。',ask:true};
}

export function introReply(p,store,mem,now=Date.now()){
  if(p.other)return {message:'その人の話として聞いた（あなたの所属としては覚えない）。何を調べる？',chips:[]};
  if(p.exchange)return {message:'Welcome! This bot searches university courses: past exams, student reviews and pass rates. Send a course name (Japanese or English), e.g. "Linear Algebra past exams".',chips:[],english:true};
  if(p.prospective)return {message:'来年からよろしく。ここは在学生向けの講義データベース（過去問・評判・単位修得率）だけど、気になる授業名を送れば中身を見られる。',chips:['微分積分学','線形代数学','英語リーディング']};
  if(p.grad)return {message:`${p.gradSchool||'大学院'}${p.gradYear?`の${p.gradYear}`:''}だね。いまは学部の授業を中心に扱っていて、大学院の授業は詳しくない。講義名を送れば、データにある分（シラバス・過去問）は出す。`,chips:[]};
  const who=[p.subDept||p.dept,p.year?`${p.year}回生`:''].filter(Boolean).join('の');
  if(p.cohort){
    const list=cohortCourses(store,p.cohort,now);
    const head=`${p.cohort}（${COHORT_DEPT[p.cohort[1]]}${p.year}回生）として覚えた。`;
    if(!list.length)return {message:`${head}講義名を送れば、過去問・評判・修得率をすぐ出す。`,chips:[]};
    const shown=list.slice(0,8).map(x=>`${x.schedule?`${x.schedule} `:''}${x.base}`).join('、');
    return {message:`${head}${termNow(now)}にこのクラスに指定されている授業：${shown}${list.length>8?` ほか${list.length-8}`:''}。押せばその授業の過去問を出す。`,chips:list.slice(0,10).map(x=>x.base)};
  }
  const lead=p.transfer?`${p.year?`${p.year}年次`:''}編入の${p.subDept||p.dept||''}生として覚えた。`:p.correction?`${who||p.dept}に直した。`:`${who||p.dept}として覚えた。`;
  return {message:`${lead}講義名を送れば、過去問・評判・修得率をすぐ出す。`,chips:[]};
}

// Academic year rollover in April: 1->2 and 2->3 automatically; 3->4 prompts once to confirm graduation track.
export function academicYear(now=Date.now()){const d=new Date(now+9*3600000);const y=d.getUTCFullYear(),m=d.getUTCMonth()+1;return m>=4?y:y-1}
export function rollYear(m,now=Date.now()){
  const ay=academicYear(now);
  if(!m||!Number(m.year)||m.grad){if(m&&m.year&&!m.yearAY)m.yearAY=ay;return m}
  if(!m.yearAY){m.yearAY=ay;return m}
  while(m.yearAY<ay){
    m.yearAY++;
    const y=Number(m.year);
    if(y===1||y===2){
      m.year=y+1;
      if(m.cohort){const c=String(m.cohort);if(y===1&&/^1/.test(c))m.cohort=`2${c.slice(1)}`;else{delete m.cohort;delete m.classNo;delete m.autoSchedule;delete m.autoScheduleCohort;delete m.autoCourses}}
    }else if(y===3){m.askYearUp={at:now};break}
    else break;
  }
  m.yearAY=ay;
  return m;
}
export const YEAR_UP_ASK='新しい年度になったね。4回生に上がれた？（答えに合わせて、学年を直しておく）';
export const YEAR_UP_CHIPS=['4回生に上がれた','3回生のまま'];
