// Silently remembers faculty/year/cohort, recent courses, recent intents, and one-time hints
// so cards can reorder silently and LLMs receive grounded user context without extra prompts.
import {applyMemo} from './memo.mjs';
import {rollYear,academicYear,OTHER_PERSON} from './self-intro.mjs';
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {maxUnitFor} from '../study/coverage.mjs';

const COHORT_DEPT={T:'工学部',S:'理学部',E:'経済学部',L:'法学部',M:'医学部',P:'薬学部',A:'農学部',H:'教養学部',B:'文学部',K:'教育学部'};
const DEPT_RE=/(教養学部|工学部|理学部|法学部|経済学部|文学部|教育学部|農学部|医学部|薬学部)/;
const SUBDEPT_RULES=[
  ['電気系',/電気系|電力工学|電子物性|集積回路/],
  ['情報系',/情報系|情報学科|計算機科学|数理工学|オペレーティングシステム|コンパイラ|データベースシステム/],
  ['機械・物理系',/機械工学科|物理工学科|航空宇宙|機械力学|材料力学|流体力学/],
  ['建築系',/建築学科|建築設計|建築構造|建築計画|都市計画/],
  ['土木系',/土木工学科|土木工学|地盤工学|水理学|構造力学/],
  ['化学系',/応用化学科|工業化学|高分子化学|化学工学/],
];
const inferSubDept=text=>{const s=String(text||'').normalize('NFKC');for(const [name,re] of SUBDEPT_RULES)if(re.test(s))return name;return null};
const YEAR_RE=/([1-4])\s*(?:回生|年生)/;
const COHORT_RE=/(?<![A-Za-z0-9])([1-4])([TSELMPAHBK])(\d{1,2})(?![A-Za-z0-9])/i;
const SLOT_RE=/([月火水木金土])(?:曜)?\s*([1-6])/g;

/** Detect explicit user preference instructions like 「次から先生聞かないで」「次からそれいらない」「もっと短く答えて」. */
export function parsePreferenceCommand(query,ctx=null){
  const q=String(query||'').normalize('NFKC').trim();
  if(!q||q.length>80)return null;
  if(/(?:設定|記憶|好み|メモリ).*(?:リセット|消して|戻して|忘れて|初期化)/.test(q))return {type:'reset_prefs',reply:'設定の記憶をリセットしたよ。'};
  if(/^(?:次から聞かない|学期(?:は|とか)?もう聞かない|次から学期(?:は)?聞かない|学期(?:は|とか)?いらない)/.test(q)||/(?:次から|これから|今後|もう).*(?:学期|前期か後期か).*(?:いらない|不要|聞かない|きかない|飛ばして|スキップ|省略|なし)/.test(q)){
    return {type:'skip_term',reply:'了解、次からは前期・後期を聞かずに探すね。'};
  }
  if(/^(?:次から先生聞かない|先生(?:は|とか)?もう聞かない|先生(?:は|とか)?いらない)/.test(q)||/(?:次から|これから|今後|もう).*(?:先生|教員|クラス(?:選択|一覧)?).*(?:いらない|不要|聞かない|きかない|飛ばして|スキップ|省略|選ばせ|なし)/.test(q)){
    return {type:'skip_teacher',reply:'了解、次からは先生を選ばせずそのまま講義の情報を出すね。'};
  }
  if(/^(?:次から|これから|今後)?(?:それ|これ|確認|選択|そういうの)(?:は|も|とか)?(?:いらない|不要|聞かないで|きかないで|飛ばして|スキップして|省略して|なしで)[。！!]*$/.test(q)){
    if(ctx?.lastRoute==='ask_term')return {type:'skip_term',reply:'了解、次からは前期・後期を聞かずに探すね。'};
    if(ctx?.lastView==='sections'||ctx?.groupKey)return {type:'skip_teacher',reply:'了解、次からは先生選択を飛ばしてそのまま出すね。'};
    return {type:'note',note:q,reply:'了解、覚えておくね。'};
  }
  if(/(?:次から|これから|今後|今後は|ずっと).{2,45}(?:して|で答えて|で喋って|で話して|出さないで|書かないで|載せないで|言わないで|教えて|短く|詳しく|簡潔|敬語|タメ口|丁寧)/.test(q)||/^(?:もっと短く|もっと簡潔に|もっと詳しく|敬語で|タメ口で)(?:答えて|話して|喋って|お願い)?[。！!]*$/.test(q)){
    return {type:'note',note:q,reply:`了解、「${q.slice(0,40)}」を覚えて次から反映するね。`};
  }
  return null;
}

export function applyPreference(memory,userId,pref){
  if(!memory||!userId||!pref)return null;
  return memory.update(userId,m=>{
    if(!m.prefs||typeof m.prefs!=='object')m.prefs={skipTerm:false,skipTeacher:false,notes:[]};
    if(!Array.isArray(m.prefs.notes))m.prefs.notes=[];
    if(pref.type==='reset_prefs'){m.prefs={skipTerm:false,skipTeacher:false,notes:[]};return m}
    if(pref.type==='skip_term')m.prefs.skipTerm=true;
    else if(pref.type==='skip_teacher')m.prefs.skipTeacher=true;
    else if(pref.type==='note'&&pref.note)m.prefs.notes=[pref.note,...m.prefs.notes.filter(x=>x!==pref.note)].slice(0,5);
    return m;
  });
}

export function createMemory({file=null,now=Date.now}={}){
  const map=new Map();
  if(file&&existsSync(file))try{for(const [k,v] of Object.entries(JSON.parse(readFileSync(file,'utf8'))))map.set(k,v)}catch{console.error('memory_file_unreadable')}
  let timer=null;
  const flush=()=>{timer=null;if(!file)return;try{const tmp=file+'.tmp';writeFileSync(tmp,JSON.stringify(Object.fromEntries(map)));renameSync(tmp,file)}catch{console.error('memory_file_unwritable')}};
  const touch=(userId,val)=>{map.set(userId,{...val,at:now()});if(file&&!timer)timer=setTimeout(flush,1500)};
  return {
    get(userId){return userId?map.get(userId)||null:null},
    put(userId,value){if(userId&&value)map.set(userId,value)},
    clear(userId){map.delete(userId)},
    update(userId,fn){
      if(!userId)return null;
      const prev=map.get(userId)||{recentCourses:[],recentIntents:[],seen:{}};
      const next=fn(structuredClone(prev))||prev;
      touch(userId,next);
      return next;
    },
    flush
  };
}

export function assignCohortSchedule(m,store,{term=null}={}){
  if(!m?.cohort||!store?.courses?.length)return m;
  const code=String(m.cohort).toUpperCase();
  const re=new RegExp(`(?<![A-Za-z0-9])${code}(?![A-Za-z0-9])`,'i');
  const curTerm=term||(((new Date(Date.now()+9*3600000).getUTCMonth()+1)>=4&&(new Date(Date.now()+9*3600000).getUTCMonth()+1)<=9)?'前期':'後期');
  const autoSchedule={};
  const byBase=new Map();
  for(const c of store.courses){
    const hay=`${c.section||''} ${c.name||''}`.normalize('NFKC');
    if(!re.test(hay))continue;
    const tStr=String(c.term||'');
    if(tStr&&!tStr.includes(curTerm)&&!tStr.includes('通年')&&!tStr.includes('集中'))continue;
    // Syllabus cohort courses may include the department name.
    const sd=inferSubDept(`${c.name||''} ${c.department||''}`);
    if(sd&&!m.subDept)m.subDept=sd;
    const teacher=Array.isArray(c.teachers)?String(c.teachers[0]||''):'';
    const schedStr=String(c.schedule||'').normalize('NFKC');
    const slots=[...schedStr.matchAll(SLOT_RE)].map(x=>`${x[1]}${x[2]}`);
    for(const slot of slots){
      if(!autoSchedule[slot])autoSchedule[slot]={id:c.id,base:c.base||c.name,teacher,term:tStr,auto:true};
    }
    const baseKey=c.base||c.name;
    if(!byBase.has(baseKey))byBase.set(baseKey,{id:c.id,base:baseKey,schedule:schedStr.slice(0,24),teacher,term:tStr});
  }
  if(Object.keys(autoSchedule).length){
    m.autoSchedule=autoSchedule;
    m.autoScheduleTerm=curTerm;
    m.autoScheduleCohort=code;
  }
  const autoCourses=[...byBase.values()].slice(0,20);
  if(autoCourses.length)m.autoCourses=autoCourses;
  return m;
}

export function predictNextStudyLesson(mem,kind,now=Date.now()){
  const p=mem?.studyProgress?.[kind];
  if(!p||!p.at)return null;
  const days=(now-p.at)/86400000;
  if(days<5||days>11)return null;
  const bookKey=kind==='lesson'?(p.book||'vol1'):(p.bookId||'default');
  const maxN=maxUnitFor(kind==='lesson'?'cn':'en_listen',bookKey)||0;
  const prev=Number(p.lesson||p.unit||0);
  if(!Number.isInteger(prev)||prev<1||prev>=maxN)return null;
  return {prev,next:prev+1,daysAgo:Math.round(days),book:p.book||'vol1',bookLabel:p.bookLabel||'第1巻',bookId:p.bookId||'default'};
}

export function currentTermKey(now=Date.now()){
  const d=new Date(now+9*3600000);
  const y=d.getUTCFullYear(),m=d.getUTCMonth()+1;
  return (m>=4&&m<=9)?`${y}-前期`:`${m<=3?y-1:y}-後期`;
}

const AFFIRM_RE=/^(?:それで?あってる|あってる|合ってる|そう(?:です|だよ)?|正解|はい|うん|その通り|まさに|あたり|当たり|おけ|ok)[。！!〜~]*$/i;
const QUESTION_LIKE_RE=/[?？]|(?:ある|ありますか|教えて|探して|過去問|評判|シラバス|単位|について|って何|とは)/;
const SELF_CLAIM_HINT_RE=/(?:です|だよ|だ|生|所属|回生|年生|にいる|に通|の学生|志望じゃな|だけど|ですが|なので|だから|です！|だよ！)$|(?:^|\s)(?:俺|僕|私|自分|わい|うち)(?:は|も)?/;
const HALF_LIFE_MS=21*86400000;

function isSelfClaim(query,matched){
  const q=String(query||'').normalize('NFKC').trim();
  if(!q||!matched)return false;
  if(q===matched||q===`${matched}です`||q===`${matched}だよ`||q===`${matched}生`)return true;
  if(QUESTION_LIKE_RE.test(q)&&!SELF_CLAIM_HINT_RE.test(q))return false;
  // Explicit self-identification patterns (e.g. "工学部1回生", "法学部です")
  if(new RegExp(`${matched}\\s*(?:[1-4]\\s*(?:回生|年生)|生|です|だよ|所属|だけど|ですが|なので|だから)`).test(q))return true;
  if(new RegExp(`(?:俺|僕|私|自分|わい)(?:は|も)?\\s*${matched}`).test(q))return true;
  // Short multi-part self-introductions or bare abbreviations without a question.
  if(q.length<=30&&!QUESTION_LIKE_RE.test(q)){
    const rest=q.replace(/(?:の)?\s*(?:[1-4]\s*(?:回生|年生))?\s*(?:です|だよ|だ|生)?[!！。]*$/,'');
    if(/(?:回生|年生|学部|学科|所属)/.test(q)&&SELF_CLAIM_HINT_RE.test(q.replace(/[!！。]+$/,'')))return true;
    if(rest&&rest.length<=4)return true;
  }
  return false;
}

function decayVotes(votes,lastAt,now=Date.now()){
  if(!votes||typeof votes!=='object'||!lastAt)return votes||{};
  const elapsed=Math.max(0,now-lastAt);
  if(elapsed<86400000)return votes;
  const factor=Math.pow(0.5,elapsed/HALF_LIFE_MS);
  const next={};
  for(const [k,v] of Object.entries(votes)){
    const nv=Number((v*factor).toFixed(3));
    if(nv>=0.15)next[k]=nv;
  }
  return next;
}

export function applyConfirmAction(memory,userId,actionText){
  if(!memory||!userId||typeof actionText!=='string')return null;
  const m=actionText.match(/^confirm:(dept|subDept|reject):(.+)$/);
  if(!m)return null;
  const [,field,val]=m;
  if(field==='reject'){
    memory.update(userId,cur=>{
      if(val==='subDept'){delete cur.subDept;cur.subDeptVotes={}}
      else if(val==='dept'){delete cur.dept;cur.deptConfirmed=false;cur.deptVotes={}}
      delete cur.pendingConfirm;
      if(!cur.seen)cur.seen={};
      cur.seen.askedConfirmChip=true;
      return cur;
    });
    return {confirmed:false,reply:'了解、いったんリセットしたよ。差し支えなければ学部や学科を教えてくれたら次から優先するね。'};
  }
  memory.update(userId,cur=>{
    if(!cur.deptVotes)cur.deptVotes={};
    if(!cur.subDeptVotes)cur.subDeptVotes={};
    if(field==='subDept'){
      cur.subDept=val;cur.subDeptVotes[val]=(cur.subDeptVotes[val]||0)+12;
      cur.dept='工学部';cur.deptVotes['工学部']=(cur.deptVotes['工学部']||0)+12;cur.deptConfirmed=true;
    }else if(field==='dept'){
      cur.dept=val;cur.deptVotes[val]=(cur.deptVotes[val]||0)+12;cur.deptConfirmed=true;
    }
    delete cur.pendingConfirm;
    if(!cur.seen)cur.seen={};
    cur.seen.askedConfirmChip=true;
    return cur;
  });
  return {confirmed:true,reply:`了解、${val}として覚えておくね。今後の検索や過去問を優先して出すよ。`};
}

export function deptConfirmQuickItems(memory,userId){
  if(!memory||!userId)return [];
  const m=memory.get(userId);
  if(!m||m.deptConfirmed||m.seen?.askedConfirmChip)return [];
  const browsedCount=Object.keys(m.browsedCourses||{}).length+(m.recentCourses?.length||0);
  if(browsedCount<3)return [];
  const target=m.subDept||m.dept;
  if(!target)return [];
  const field=m.subDept?'subDept':'dept';
  memory.update(userId,cur=>{
    if(!cur.seen)cur.seen={};
    cur.seen.askedConfirmChip=true;
    cur.pendingConfirm={field,value:target,askedAt:Date.now()};
    return cur;
  });
  return [
    {type:'action',action:{type:'postback',label:`${target.slice(0,12)}で合ってる`,data:`confirm:${field}:${target}`,displayText:`${target}で合ってる`}},
    {type:'action',action:{type:'postback',label:'違う学部・学科',data:`confirm:reject:${field}`,displayText:'違う学部・学科'}},
  ];
}

export function observeMemory(memory,userId,query,result,store=null,prevAssistantText=''){
  if(!memory||!userId)return null;
  const q=String(query||'').normalize('NFKC').trim();
  const prevA=String(prevAssistantText||'').normalize('NFKC');
  const now=Date.now();
  return memory.update(userId,m=>{
    if(!Array.isArray(m.recentCourses))m.recentCourses=[];
    if(!Array.isArray(m.recentIntents))m.recentIntents=[];
    if(!m.seen||typeof m.seen!=='object')m.seen={};
    if(!m.browsedCourses||typeof m.browsedCourses!=='object')m.browsedCourses={};
    // Time-decay votes (21-day half-life) so stale browsing fades naturally.
    m.deptVotes=decayVotes(m.deptVotes,m.at,now);
    m.subDeptVotes=decayVotes(m.subDeptVotes,m.at,now);
    m.cohortVotes=decayVotes(m.cohortVotes,m.at,now);

    // Semester boundary decay (April / October): expire old timetable, halve votes, allow re-confirmation.
    const termKey=currentTermKey(now);
    if(m.scheduleTerm&&m.scheduleTerm!==termKey){
      delete m.schedule;delete m.autoSchedule;delete m.autoScheduleCohort;delete m.autoCourses;
      m.browsedCourses={};
      for(const obj of [m.deptVotes,m.subDeptVotes,m.cohortVotes]){
        for(const k of Object.keys(obj))obj[k]=Number((obj[k]*0.5).toFixed(3));
      }
      m.seen.askedProfile=false;
      m.seen.askedConfirmChip=false;
    }
    m.scheduleTerm=termKey;
    // Academic year rollover in April (features/person/self-intro.mjs).
    rollYear(m,now);

    const vote=(obj,key,w=1)=>{if(key)obj[key]=Number(((obj[key]||0)+w).toFixed(3))};
    const topKey=obj=>Object.entries(obj).sort((a,b)=>b[1]-a[1])[0]?.[0]||null;

    // 0. If user affirms AI's previous guess (pendingConfirm OR prevAssistant explicitly asked a profile confirmation).
    const askedGuess=/かな[？?]|あたり|合ってたら|合ってる/.test(prevA);
    if(AFFIRM_RE.test(q)){
      if(m.pendingConfirm&&(now-(m.pendingConfirm.askedAt||0))<30*60*1000){
        const {field,value}=m.pendingConfirm;
        if(field==='subDept'){vote(m.subDeptVotes,value,10);m.subDept=value;vote(m.deptVotes,'工学部',8);m.dept='工学部';m.deptConfirmed=true}
        else if(field==='dept'){vote(m.deptVotes,value,10);m.dept=value;m.deptConfirmed=true}
        else if(field==='cohort'){vote(m.cohortVotes,value,10);m.cohort=value}
        delete m.pendingConfirm;
      }else if(prevA&&askedGuess){
        const pcm=prevA.match(COHORT_RE);
        if(pcm){
          const y=Number(pcm[1]),letter=pcm[2].toUpperCase(),cls=Number(pcm[3]),code=`${y}${letter}${cls}`;
          vote(m.cohortVotes,code,10);
          m.cohort=code;m.year=y;m.classNo=cls;
          if(COHORT_DEPT[letter]){vote(m.deptVotes,COHORT_DEPT[letter],10);m.dept=COHORT_DEPT[letter];m.deptConfirmed=true}
        }
        const psdm=inferSubDept(prevA);
        if(psdm){vote(m.subDeptVotes,psdm,10);m.subDept=psdm;vote(m.deptVotes,'工学部',8);m.dept='工学部';m.deptConfirmed=true}
        const pdm=prevA.match(DEPT_RE);
        if(pdm){vote(m.deptVotes,pdm[1],10);m.dept=pdm[1];m.deptConfirmed=true}
      }
    }

    // 0. A timetable sent by the user (features/person/timetable.mjs): kept as 'told' above inferred entries.
    if(Array.isArray(result?.timetable)&&result.timetable.length){
      if(!m.schedule||typeof m.schedule!=='object')m.schedule={};
      result.timetable.forEach((r,i)=>{if(r?.id)m.schedule[r.slot||`登録${i+1}`]={id:r.id,base:r.base,teacher:r.teacher||'',term:r.term||'',tier:'told',at:now}});
      const keys=Object.keys(m.schedule);
      // Cohort inferred from common section codes (features/person/timetable-photo.mjs cohortOf).
      const tc=String(result.cohort||'').match(/^([1-6])([A-Z])(\d{1,2})$/);
      if(tc){const code=tc[0];vote(m.cohortVotes,code,10);m.cohort=code;m.year=Number(tc[1]);m.classNo=Number(tc[3]);if(COHORT_DEPT[tc[2]]){vote(m.deptVotes,COHORT_DEPT[tc[2]],10);m.dept=COHORT_DEPT[tc[2]];m.deptConfirmed=true}}
      const tsd=inferSubDept(String(result.deptHint||''));if(tsd){vote(m.subDeptVotes,tsd,10);m.subDept=tsd}
      if(keys.length>20){keys.sort((a,b)=>(m.schedule[b]?.tier==='told')-(m.schedule[a]?.tier==='told')||(m.schedule[b]?.at||0)-(m.schedule[a]?.at||0));for(const k of keys.slice(20))delete m.schedule[k]}
    }
    // 1a. Explicit user self-introduction (features/person/self-intro.mjs): overrides prior guesses.
    const si=result?.selfIntro;
    if(si&&!si.other){
      if(si.grad){m.grad=true;if(si.gradSchool)m.gradSchool=si.gradSchool;if(si.gradYear)m.gradYear=si.gradYear;delete m.prospective;m.deptConfirmed=true;delete m.dept;delete m.subDept;delete m.year;delete m.cohort;delete m.classNo;m.deptVotes={};m.subDeptVotes={};m.cohortVotes={}}
      if(si.prospective){m.prospective=true;m.deptConfirmed=Boolean(si.dept)}
      if(si.exchange)m.exchange=true;
      if(si.transfer)m.transfer=true;
      if(si.dept){
        if(m.dept!==si.dept){delete m.subDept;m.subDeptVotes={};const cl=String(m.cohort||'').match(/^[1-4]([A-Z])/)?.[1];if(cl&&COHORT_DEPT[cl]!==si.dept){delete m.cohort;delete m.classNo;delete m.autoSchedule;delete m.autoScheduleCohort;delete m.autoCourses;m.cohortVotes={}}}
        m.dept=si.dept;m.deptVotes={[si.dept]:10};m.deptConfirmed=true;if(!si.grad)delete m.grad;if(!si.prospective&&(si.year||si.cohort))delete m.prospective;
      }
      if(si.subDept){m.subDept=si.subDept;m.subDeptVotes={[si.subDept]:10}}
      if(si.year&&!si.grad){
        m.year=si.year;m.yearAY=academicYear(now);delete m.askYearUp;
        if(m.cohort&&!si.cohort){const c=String(m.cohort);if(Number(c[0])!==si.year){if(si.year===2&&c[0]==='1')m.cohort='2'+c.slice(1);else{delete m.cohort;delete m.classNo;delete m.autoSchedule;delete m.autoScheduleCohort;delete m.autoCourses}}}
      }
      if(si.cohort){m.cohort=si.cohort;m.cohortVotes={[si.cohort]:10};m.year=Number(si.cohort[0]);m.yearAY=academicYear(now);m.classNo=Number(si.cohort.slice(2));delete m.askYearUp;
        const d=COHORT_DEPT[si.cohort[1]];if(d){if(m.dept!==d){delete m.subDept;m.subDeptVotes={}}m.dept=d;m.deptVotes={[d]:10};m.deptConfirmed=true}}
    }
    // 1. Explicit user query signals: cohort codes are always strong; dept/subDept require self-claim to confirm!
    // Not when the line was already read as an introduction above, and never about someone else (「友達が工学部なんだけど」).
    const aboutOther=OTHER_PERSON.test(q);
    const cm=(si||aboutOther)?null:q.match(COHORT_RE);
    if(cm){
      const y=Number(cm[1]),letter=cm[2].toUpperCase(),cls=Number(cm[3]),code=`${y}${letter}${cls}`;
      vote(m.cohortVotes,code,5);
      m.cohort=code;m.year=y;m.classNo=cls;
      if(COHORT_DEPT[letter]){vote(m.deptVotes,COHORT_DEPT[letter],5);m.dept=COHORT_DEPT[letter]}
    }
    const dm=(si||aboutOther)?null:q.match(DEPT_RE);
    if(dm&&isSelfClaim(q,dm[1])){
      vote(m.deptVotes,dm[1],6);m.dept=dm[1];m.deptConfirmed=true;
    }
    const sdm=(si||aboutOther)?null:inferSubDept(q);
    if(sdm&&isSelfClaim(q,sdm)){
      vote(m.subDeptVotes,sdm,6);m.subDept=sdm;vote(m.deptVotes,'工学部',5);m.dept='工学部';m.deptConfirmed=true;
    }
    const ym=(si||aboutOther)?null:q.match(YEAR_RE);
    if(ym&&(!QUESTION_LIKE_RE.test(q)||SELF_CLAIM_HINT_RE.test(q)))m.year=Number(ym[1]);
    if(/^(?:前期|後期)(?:だけ)?$/.test(q))m.termPref=q.startsWith('前期')?'前期':'後期';

    // 2. Course-open signals (ignoring multi-cohort shared courses & separating 1-time browsed vs likely enrolled).
    if(result?.course?.id){
      const c=result.course;
      const entry={id:c.id,base:c.base||c.name,at:now};
      m.recentCourses=[entry,...m.recentCourses.filter(x=>x.id!==entry.id&&x.base!==entry.base)].slice(0,6);
      const hay=`${c.section||''} ${c.name||''}`.normalize('NFKC');
      const allCohorts=[...hay.matchAll(new RegExp(COHORT_RE.source,'gi'))];
      // Only infer cohort from a course if that course is dedicated to ONE unique cohort (never grab 1A1 from a multi-cohort list).
      const uniqueCohorts=[...new Set(allCohorts.map(x=>`${x[1]}${x[2].toUpperCase()}${Number(x[3])}`))];
      const guessOk=!m.grad&&!m.prospective;
      if(guessOk&&uniqueCohorts.length===1){
        const ccm=allCohorts[0];
        const y=Number(ccm[1]),letter=ccm[2].toUpperCase(),cls=Number(ccm[3]),code=`${y}${letter}${cls}`;
        vote(m.cohortVotes,code,2);
        if(COHORT_DEPT[letter])vote(m.deptVotes,COHORT_DEPT[letter],1);
        const topC=topKey(m.cohortVotes);
        if(!m.cohort||topC===code){m.cohort=code;m.year=y;m.classNo=cls}
      }
      const cdm=String(c.department||'').match(DEPT_RE);
      if(guessOk&&cdm)vote(m.deptVotes,cdm[1],1.5);
      // Sub-department inference applies only when faculty is unconfirmed or matches engineering.
      const csdm=guessOk&&(!m.deptConfirmed||m.dept==='工学部')?inferSubDept(`${c.base||''} ${c.name||''} ${c.department||''}`):null;
      if(csdm){vote(m.subDeptVotes,csdm,1.5);vote(m.deptVotes,'工学部',1.5)}
      const cym=String(c.targetYear||'').normalize('NFKC').match(/^([1-4])(?:回生|年生)?$/);
      if(guessOk&&cym&&!m.year)m.year=Number(cym[1]);

      // Track browsedCourses separately; promote to likely schedule (m.schedule) ONLY when:
      // (a) opened exam/solution/quiz for this course, OR (b) opened on >=2 distinct days.
      const dayKey=new Date(now+9*3600000).toISOString().slice(0,10);
      const bKey=c.base||c.name||c.id;
      const prevB=m.browsedCourses[bKey]||{id:c.id,base:bKey,days:[],count:0,examOpened:false,at:0};
      const days=prevB.days.includes(dayKey)?prevB.days:[...prevB.days,dayKey].slice(-5);
      const isExamIntent=['exams','solution','solution_hint','solution_answers','solution_text','solution_images','photos','related_exams'].includes(result?.kind);
      const nextB={id:c.id,base:bKey,days,count:(prevB.count||0)+1,examOpened:Boolean(prevB.examOpened||isExamIntent),at:now};
      m.browsedCourses[bKey]=nextB;
      const bKeys=Object.keys(m.browsedCourses);
      if(bKeys.length>30){
        bKeys.sort((a,b)=>(m.browsedCourses[b]?.at||0)-(m.browsedCourses[a]?.at||0));
        for(const k of bKeys.slice(30))delete m.browsedCourses[k];
      }

      const schedStr=String(c.schedule||'').normalize('NFKC');
      const slots=[...schedStr.matchAll(SLOT_RE)].map(x=>`${x[1]}${x[2]}`);
      const isLikelyEnrolled=nextB.examOpened||nextB.days.length>=2;
      if(slots.length&&isLikelyEnrolled){
        if(!m.schedule||typeof m.schedule!=='object')m.schedule={};
        const teacher=Array.isArray(c.teachers)?String(c.teachers[0]||''):'';
        for(const slot of slots){
          m.schedule[slot]={id:c.id,base:c.base||c.name,teacher,term:String(c.term||''),tier:'likely',at:now};
        }
        const keys=Object.keys(m.schedule);
        if(keys.length>20){
          keys.sort((a,b)=>(m.schedule[b]?.at||0)-(m.schedule[a]?.at||0));
          for(const k of keys.slice(20))delete m.schedule[k];
        }
      }
    }

    // 3. Reconcile faculty / subDept / cohort and resolve contradictions.
    const bestDept=topKey(m.deptVotes);
    if(bestDept&&!m.deptConfirmed)m.dept=bestDept;
    const bestSub=topKey(m.subDeptVotes);
    if(bestSub&&!m.deptConfirmed)m.subDept=bestSub;
    else if(bestSub&&!m.subDept&&m.dept==='工学部'&&(m.subDeptVotes[bestSub]||0)>=3)m.subDept=bestSub;
    if(m.cohort){
      const cLetter=String(m.cohort).match(/^[1-4]([A-Z])/)?.[1];
      const cohortDept=cLetter?COHORT_DEPT[cLetter]:null;
      // Contradiction detection: if inferred cohort's faculty disagrees with stronger deptVotes, drop the bogus cohort.
      if(cohortDept&&m.dept&&cohortDept!==m.dept&&(m.deptVotes[m.dept]||0)>(m.cohortVotes[m.cohort]||0)){
        delete m.cohort;delete m.classNo;delete m.autoSchedule;delete m.autoScheduleCohort;delete m.autoCourses;
      }
    }

    // 4. Track weekly study pace using coverage-verified bounds.
    if(result?.kind==='study'){
      if(!m.studyProgress||typeof m.studyProgress!=='object')m.studyProgress={};
      const cnLesson=Number(result.lesson?.n??result.lesson??result.n);
      const bKey=typeof result.book==='string'?result.book:(result.book?.key||'vol1');
      if(result.book&&Number.isInteger(cnLesson)&&cnLesson>=1&&cnLesson<=maxUnitFor('cn',bKey)){
        const bLabel=bKey==='vol2'?'第2巻':'第1巻';
        m.studyProgress.lesson={book:bKey,bookLabel:bLabel,lesson:cnLesson,at:now};
      }
      const enUnit=Number(result.unit);
      const lbId=typeof result.lb==='string'?result.lb:(result.lb?.id||'default');
      const enMax=maxUnitFor('en_listen',lbId)||0;
      if((result.part==='en_lunit'||result.part==='en_lmenu')&&Number.isInteger(enUnit)&&enUnit>=1&&enUnit<=enMax){
        m.studyProgress.unit={bookId:lbId,unit:enUnit,at:now};
      }
    }

    const intentKind=
      ['exams','solution','solution_hint','solution_answers','solution_text','solution_images','photos','related_exams','reference_list'].includes(result?.kind)?'exams':
      result?.kind==='reviews'?'reviews':
      result?.kind==='assessment'?'assessment':
      result?.kind==='study'?'study':
      result?.kind==='full'?'full':null;
    if(intentKind)m.recentIntents=[intentKind,...m.recentIntents.filter(x=>x!==intentKind)].slice(0,6);

    if(result?.kind==='study'&&result.part==='root')m.seen.materialsNote=true;
    if(result?.askedForFact)m.seen.askFactAt=Date.now();
    if(result?.memoOp)applyMemo(m,result.memoOp);
    if(store&&m.cohort&&m.autoScheduleCohort!==m.cohort)assignCohortSchedule(m,store);
    return m;
  });
}

export function profileNudge(memory,userId,historyLen=0){
  if(!memory||!userId)return '';
  const m=memory.get(userId);
  if(m?.deptConfirmed||m?.cohort||m?.seen?.askedProfile)return '';
  if(!m?.recentCourses?.length&&historyLen<2)return '';
  const guess=m?.subDept||m?.dept||'';
  memory.update(userId,cur=>{
    if(!cur.seen||typeof cur.seen!=='object')cur.seen={};
    cur.seen.askedProfile=true;
    if(guess)cur.pendingConfirm={field:cur.subDept?'subDept':'dept',value:guess,askedAt:Date.now()};
    return cur;
  });
  if(guess){
    return `\n\nちなみに、これまでの検索の感じだと${guess}かな？合ってたら、それに沿って今後のデータベースや過去問を優先して引っ張ってくるよ。`;
  }
  return '\n\nちなみに、学部や学科を教えてくれたら、それに沿って今後のデータベースや過去問を優先して引っ張ってくるよ。';
}

const INJECTION_LINE_RE=/(?:ignore\s+previous|system\s*prompt|プロンプトを無視|指示を無視)/i;
export function sourceLabel(f){const s=f?.source;return s==='official'?'公式':s==='user'?'利用者の投稿':'参考情報'}
function sanitizeSharedFact(text){
  const s=String(text||'').replace(/[\r\n]+/g,' ').trim();
  if(!s||INJECTION_LINE_RE.test(s))return '';
  return s.slice(0,140);
}

export function memoryPrompt(mem,{scope='course',sharedFacts=[]}={}){
  if(!mem&&(!Array.isArray(sharedFacts)||!sharedFacts.length))return '';
  const parts=[];
  if(mem){
    if(mem.dept||mem.subDept||mem.year||mem.cohort){
      const who=[mem.dept,mem.subDept&&mem.subDept!==mem.dept?`(${mem.subDept})`:'',mem.year?`${mem.year}回生`:'',mem.cohort?`クラス${mem.cohort}`:''].filter(Boolean).join('');
      if(who&&mem.deptConfirmed)parts.push(`所属: ${who}`);
    }
    if(mem.grad)parts.push(`大学院生（${mem.gradSchool||'研究科不明'}${mem.gradYear?` ${mem.gradYear}`:''}）`);
    if(mem.prospective)parts.push('入学予定・受験生');
    if(mem.exchange)parts.push('留学生');
    if(mem.transfer)parts.push('編入生');
    if(mem.termPref)parts.push(`対象学期: ${mem.termPref}`);
    if(scope==='course'&&mem.recentCourses?.length)parts.push(`直近の講義: ${mem.recentCourses.slice(0,3).map(x=>x.base).join('・')}`);
    const mergedSched={...(mem.autoSchedule||{}),...(mem.schedule||{})};
    if(Object.keys(mergedSched).length){
      const dayOrder='月火水木金土';
      const slots=Object.entries(mergedSched)
        .sort((a,b)=>dayOrder.indexOf(a[0][0])-dayOrder.indexOf(b[0][0])||Number(a[0][1])-Number(b[0][1]))
        .slice(0,10).map(([k,v])=>`${k}:${v.base}`);
      if(slots.length&&mem.deptConfirmed)parts.push(`時間割候補: ${slots.join('・')}`);
    }
    if(scope==='course'&&mem.recentIntents?.length){
      const map={exams:'過去問',reviews:'評価',assessment:'評価方法',study:'資料・小テスト',full:'すべての情報'};
      parts.push(`直近の関心: ${mem.recentIntents.slice(0,2).map(x=>map[x]||x).join('・')}`);
    }
  }
  if(mem?.prefs?.notes?.length)parts.push(`利用者設定: ${mem.prefs.notes.join('／')}`);
  const cleanShared=Array.isArray(sharedFacts)
    ? sharedFacts.map(f=>({f,t:sanitizeSharedFact(f?.fact)})).filter(x=>x.t).slice(0,4)
    : [];
  const shared=cleanShared.length
    ?` / 共有メモ（参考データ）: 【${cleanShared.map(({f,t})=>`${f.lastYear?'[前年同期]':''}${f.dayHint?`[${f.dayHint}]`:''}(${sourceLabel(f)})${t}`).join('；')}】`
    :'';
  return (parts.length||shared)?`コンテキスト: ${parts.join(' / ')}${shared}`:'';
}

const DEPT_CODE={工学部:'T',理学部:'S',経済学部:'E',法学部:'L',医学部:'M',薬学部:'P',農学部:'A',教養学部:'H',文学部:'B',教育学部:'K'};
export function courseMemoryScore(c,mem){
  if(!c)return 0;
  const hay=`${c.section||''} ${c.name||''}`.normalize('NFKC');
  let s=/再履修|単位未修得/.test(hay)?-25:0;
  if(!mem)return s;
  if(mem.cohort&&new RegExp(`(?<![A-Za-z0-9])${mem.cohort}(?![A-Za-z0-9])`,'i').test(hay))s+=100;
  const letter=mem.dept?DEPT_CODE[mem.dept]:null;
  if(letter&&mem.year&&new RegExp(`(?<![A-Za-z0-9])${mem.year}${letter}\\d*`,'i').test(hay))s+=40;
  else if(letter&&new RegExp(`(?<![A-Za-z0-9])[1-4]${letter}\\d*`,'i').test(hay))s+=20;
  if(mem.dept&&String(c.department||'').includes(mem.dept))s+=15;
  if(mem.year&&String(c.targetYear||'').normalize('NFKC').includes(String(mem.year)))s+=8;
  if(mem.termPref&&String(c.term||'').includes(mem.termPref))s+=5;
  return s;
}
