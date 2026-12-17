// アキネーター: finds a course the person has never heard of, by questions. The population is only the titles people have
// written about (blog, X), so whatever comes out can be shown with what was said about it. Each question is the condition
// that splits the remaining titles most evenly; はい／いいえ／どちらでも are taps. No model is involved.
import {CONDITIONS} from './conditions.mjs';
import {groupCourses,sourceType} from '../chat/router.mjs';

const QUESTION={
  '1限以外':'1限は避けたい？','午前だけ':'午前がいい？','午後だけ':'午後がいい？','前期だけ':'前期？','後期だけ':'後期？',
  '出席が軽い':'出席は軽い方がいい？','試験一発':'試験一発がいい？','レポートだけ':'レポートだけがいい？','発表なし':'発表は避けたい？','毎週課題なし':'毎週の課題は避けたい？','持ち込み可':'持ち込み可がいい？',
  '単位が取りやすい':'単位の取りやすさ重視？','過去問がある':'過去問が欲しい？','学生記事で楽単':'楽単と言われているのがいい？','X投稿がある':'Xで話題のがいい？',
  '全学共通だけ':'全学共通がいい？','学部専門だけ':'学部専門がいい？','1回生':'1回生？','2回生':'2回生？','3回生':'3回生？',
  '工学部':'工学部？','理学部':'理学部？','農学部':'農学部？','文学部':'文学部？','法学部':'法学部？','経済学部':'経済学部？','教育学部':'教育学部？','教養学部':'教養学部？',
};
const BANK=CONDITIONS.flatMap(g=>g.items).filter(x=>QUESTION[x.label]);
// A title satisfies a condition when any of its classes does; text-dependent conditions count an unreadable class as "no".
const holds=(cond,g)=>g.courses.some(c=>(!cond.needsText||c.assessment)&&cond.keep(c,g));
export function population(pool){return groupCourses(pool.filter(c=>c.reports.length))}
export function nextQuestion(groups,asked){
  let best=null;
  for(const cond of BANK){
    if(asked.includes(cond.label))continue;
    const yes=groups.filter(g=>holds(cond,g)).length;
    if(!yes||yes===groups.length)continue;
    const balance=Math.abs(yes/groups.length-0.5);
    if(!best||balance<best.balance)best={cond,balance,yes};
  }
  return best?{label:best.cond.label,q:QUESTION[best.cond.label],yes:best.yes,no:groups.length-best.yes}:null;
}
export function answer(groups,label,reply){
  const cond=BANK.find(x=>x.label===label);if(!cond)return groups;
  if(reply==='はい')return groups.filter(g=>holds(cond,g));
  if(reply==='いいえ')return groups.filter(g=>!holds(cond,g));
  return groups;
}
// What people said, one line per title, with where it was said.
export function quoteOf(g){
  const r=g.courses.flatMap(c=>c.reports).find(x=>x.excerpt||x.summary);
  if(!r)return null;
  const where=sourceType(r.url);
  return {where:where==='X'?'Xで':where==='ブログ'?'ブログで':`${where}で`,text:String(r.excerpt||r.summary).replace(/\s+/g,' ').slice(0,90),year:r.year||null,url:r.url||null};
}
export const MAX_QUESTIONS=8;
