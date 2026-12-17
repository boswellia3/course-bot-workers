// Answers schedule and weekly deadline questions from user-provided timetables (memory.schedule, tier 'told').
// Because the bot does not log into university LMS systems, deadlines fall back to shared user notes.
import {normalize} from '../courses/store.mjs';
import {factsForClass,teacherKey} from '../courses/course-facts.mjs';

const DAYS='日月火水木金土';
export const DAY_ASK=/(?:明日|あした|あす|今日|きょう|明後日|あさって|([月火水木金土])曜(?:日)?)(?:の|は|って)?\s*(?:授業|講義|コマ|時間割|何限|なん限|何がある|なにがある|なに(?:が)?ある|何ある)/;
export const WEEK_DEADLINE_ASK=/(?:今週|こんしゅう|週末|来週)(?:の|は|って)?\s*(?:締め?切|〆切|しめきり|課題|提出|やること|何がある|なにがある)/;

const jstDay=now=>new Date(Number(now)+9*3600e3).getUTCDay();
export function dayOf(q,now=Date.now()){
  const s=String(q||'').normalize('NFKC');
  const m=s.match(/([月火水木金土])曜/);if(m)return m[1];
  const d=jstDay(now);
  if(/明後日|あさって/.test(s))return DAYS[(d+2)%7];
  if(/明日|あした|あす/.test(s))return DAYS[(d+1)%7];
  if(/今日|きょう/.test(s))return DAYS[d];
  return null;
}

// The told rows: {slots:['月2','水3'],base,teacher}.
export function toldRows(mem){
  const sch=mem?.schedule&&typeof mem.schedule==='object'?mem.schedule:{};
  const out=[];
  for(const [k,v] of Object.entries(sch)){
    if(v?.tier!=='told')continue;
    const slots=String(k).split('・').filter(x=>/^[月火水木金土][1-7]$/.test(x));
    const same=out.find(r=>r.base===v.base);
    if(same){for(const s of slots)if(!same.slots.includes(s))same.slots.push(s);continue}
    out.push({slots,base:v.base,teacher:v.teacher||''});
  }
  return out;
}

export function dayReply(mem,q,now=Date.now()){
  const rows=toldRows(mem);
  if(!rows.length)return {message:'まだ君の時間割を知らないから分からない。',chips:[]};
  const day=dayOf(q,now);
  if(!day)return null;
  const today=rows.flatMap(r=>r.slots.filter(s=>s[0]===day).map(s=>({p:Number(s.slice(1)),r}))).sort((a,b)=>a.p-b.p);
  if(day==='日')return {message:'日曜は授業なし。',chips:[]};
  if(!today.length)return {message:`${day}曜は、覚えている時間割には授業がない。`,chips:[]};
  return {message:`${day}曜の授業：\n${today.map(({p,r})=>`・${p}限 ${r.base}${r.teacher?`（${r.teacher}）`:''}`).join('\n')}`,chips:today.map(x=>x.r.base).slice(0,6)};
}

const norm=t=>String(t||'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
// 「今週の締め切りある？」: the bot cannot inspect LMS directly; lists shared notes from other users when present.
export async function weekReply(mem,sharedDbSearch,courseFacts=null,now=Date.now()){
  const rows=toldRows(mem);
  const head='締め切りは学内LMS（各授業のお知らせ・課題）に載っており、このbotはログインしないため直接は確認できない。';
  if(!rows.length)return {message:`${head}`};
  const lines=[];
  for(const r of rows.slice(0,10)){
    const gk=normalize(r.base);
    if(courseFacts){const cf=factsForClass(await courseFacts(gk).catch(()=>[]),gk,teacherKey(r.teacher),now)[0];if(cf){lines.push(`・${r.base}：${String(cf.fact).replace(/\s+/g,' ').slice(0,90)}（${cf.sameSection?'同じ先生のクラス':'同じ授業'}の利用者の話${cf.lastYear?'・去年の今ごろ':''}）`);continue}}
    if(courseFacts)continue;
    const key=norm(r.base).replace(/[(（].*$/,'').slice(0,8);
    const hits=sharedDbSearch?await sharedDbSearch(`${r.base} 課題 締め切り`,6).catch(()=>[]):[];
    const h=(hits||[]).find(x=>['task','exam'].includes(x.category)&&(i=>i>=0&&i<=20)(norm(String(x.fact).replace(/^\s*\[[^\]]*\]\s*/,'')).indexOf(key)));
    if(h)lines.push(`・${r.base}：${String(h.fact).replace(/\s+/g,' ').slice(0,90)}${h.source==='user'?(h.lastYear?'（去年の今ごろの話）':'（ほかの利用者の話）'):''}`);
  }
  if(!lines.length)return {message:`${head}\n君の時間割の授業について、ほかの利用者から聞いた話もまだない。`};
  return {message:`${head}\nほかの利用者から聞いた話（確かめていない）：\n${lines.join('\n')}`};
}
