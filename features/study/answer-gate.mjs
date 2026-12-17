// Progressive answer gate for study exercises and exam solutions:
//  - 答え opens only after that item's ヒント was opened and confirmed once:
//    「この解答は学習の補助として置いています。ヒントと方針で考えましたか？」 → [答えを見る]
//  - Homework and quizzes with a deadline (data/exams/deadlines.json) keep 答え closed until the deadline has passed;
//    ヒント and 方針 stay open. Items with no known deadline are not locked.
import {dataUrl} from '../../shared/paths.mjs';
import {readFileSync} from 'node:fs';

export const ANSWER_CONFIRM='この解答は学習の補助として置いています。ヒントと方針で考えましたか？';
export const ANSWER_SEE='答えを見る';
const CONFIRM_MS=2*60_000;

let DEADLINES={};
try{DEADLINES=JSON.parse(readFileSync(dataUrl('exams/deadlines.json'),'utf8')).items||{}}catch{}
export const setDeadlines=d=>{DEADLINES=d||{}};

/** What an answer belongs to: a listening unit, a textbook lesson's homework or listening, or a solved paper. */
export function gateKey(r){
  if(!r)return null;
  if(r.kind==='study'){
    if(r.lb&&r.unit!=null)return `en:${r.lb}:${r.unit}`;
    const n=r.lesson?.n??r.n,bk=r.book||'vol1';
    if(n!=null&&/^(?:homework_all|exercise)$/.test(r.part||''))return `cn:${bk}:${n}:homework`;
    if(n!=null&&r.part==='listen_answer')return `cn:${bk}:${n}:listen`;
    return null;
  }
  if(r.sol?.sourceId&&/^solution_/.test(r.kind||''))return `sol:${r.sol.sourceId}`;
  return null;
}
const isAnswer=r=>(r?.kind==='study'&&(r.view==='answer'||r.part==='listen_answer'))||r?.kind==='solution_answers'||r?.kind==='solution_text';
const isHint=r=>(r?.kind==='study'&&r.view==='hint')||r?.kind==='solution_hint';
// Listening order answers have no hint to open first. Exam papers are already gated per problem in the router (gateAid).
const needsHint=r=>r?.kind==='study'&&r.part!=='listen_answer';

// The hint of the same item: the answer's own path with 答え→ヒント (「答え全部載せて」 used to put that sentence itself on the button).
const hintPath=(r,input)=>{const p=String(r?.path||'');if(/\/答え$/.test(p))return p.replace(/答え$/,'ヒント');const t=String(input||'');return /答え$/.test(t)?t.replace(/答え$/,'ヒント'):p?p.replace(/\/[^/]*$/,'/ヒント'):'ヒント'};
const fmt=t=>{const d=new Date(Date.parse(t)+9*3600_000);return `${d.getUTCMonth()+1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`};
export function deadlineFor(key){
  if(!key)return null;
  const base=key.replace(/:(?:homework|listen)$/,'');
  return DEADLINES[key]||DEADLINES[base]||null;
}

/** Before routing: 「答えを見る」 after a confirmation becomes the answer that was asked for. */
export function preAnswer(input,{sessions,userId,now=Date.now()}={}){
  const q=String(input||'').normalize('NFKC').trim();
  if(q!==ANSWER_SEE||!sessions||userId==null)return input;
  const ctx=sessions.get(userId);
  if(!ctx?.pendingAnswer)return input;
  sessions.set(userId,{answerOkUntil:now+CONFIRM_MS,answerOkKey:ctx.pendingKey||null,pendingAnswer:null,pendingKey:null});
  return ctx.pendingAnswer;
}

/** After routing: hints are remembered; an answer is held back for a deadline, a missing hint, or the confirmation. */
export function gateAnswer(r,input,{sessions,userId,now=Date.now()}={}){
  if(!r||!sessions||userId==null)return r;
  const ctx=sessions.get(userId)||{};
  const key=gateKey(r);
  if(isHint(r)&&key){sessions.set(userId,{hintSeen:{...(ctx.hintSeen||{}),[key]:now}});return r}
  if(!isAnswer(r)||!key)return r;
  const base={now,query:String(input||'').slice(0,300),course:r.course,courses:r.courses||[]};
  const dl=deadlineFor(key);
  if(dl&&now<Date.parse(dl))return {...base,kind:'answer_gate',route:'answer_locked',gateKey:key,
    message:`この答えは締切（${fmt(dl)}）を過ぎてから開ける。ヒントと方針は今でも開ける。`,
    actions:needsHint(r)?[hintPath(r,input)]:[]};
  if(needsHint(r)&&!(ctx.hintSeen||{})[key])return {...base,kind:'answer_gate',route:'answer_needs_hint',gateKey:key,
    message:'答えは、先にヒントを開いたあとで見られるようにしてある（まず自分で考えてもらうため）。下の「ヒントを見る」を開けば、その次から答えも開ける。',
    actions:[hintPath(r,input)]};
  if(ctx.answerOkUntil>now&&ctx.answerOkKey===key)return r;
  sessions.set(userId,{pendingAnswer:String(input),pendingKey:key});
  return {...base,kind:'answer_gate',route:'answer_confirm',gateKey:key,message:ANSWER_CONFIRM,actions:[ANSWER_SEE]};
}
