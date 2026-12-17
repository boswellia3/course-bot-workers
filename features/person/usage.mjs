// Tracks per-user frequently opened items (courses, past exams, study units) for quick-reply buttons
// and the "あなたがよく使うもの" card. Persisted in D1 via worker/index.mjs.
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
export const USAGE_TEXT='あなたがよく使うもの';
const MAX=60,DAY=86400000;
export const LIST_MAX=16,QUICK_MAX=13;
export function createUsage({file=null,now=Date.now}={}){
  const map=new Map();
  if(file&&existsSync(file))try{for(const [k,v] of Object.entries(JSON.parse(readFileSync(file,'utf8'))))map.set(k,v)}catch{console.error('usage_file_unreadable')}
  let timer=null;
  const flush=()=>{timer=null;if(!file)return;try{const tmp=file+'.tmp';writeFileSync(tmp,JSON.stringify(Object.fromEntries(map)));renameSync(tmp,file)}catch{console.error('usage_file_unwritable')}};
  return {
    get(userId){return userId?map.get(userId)||null:null},
    put(userId,value){if(userId&&value)map.set(userId,value)},
    clear(userId){map.delete(userId)},
    // One more use of {text,label}; the list keeps the MAX most used.
    add(userId,s){if(!userId||!s)return;const u=map.get(userId)||{items:{}};const it=u.items[s.text]||{label:s.label,n:0};it.label=s.label;it.n++;it.last=now();u.items[s.text]=it;
      const keys=Object.keys(u.items);if(keys.length>MAX){keys.sort((a,b)=>score(u.items[a],now())-score(u.items[b],now()));for(const k of keys.slice(0,keys.length-MAX))delete u.items[k]}
      map.set(userId,u);if(file&&!timer)timer=setTimeout(flush,1500)},
    // The most used first; something not used for weeks slowly gives way to what is used now.
    top(userId,n=QUICK_MAX,{except=null}={}){const u=map.get(userId);if(!u)return [];const t=now();
      return Object.entries(u.items).filter(([k,v])=>!String(k).includes('/一覧')&&!/^一覧(?:\s+\d+)?$/.test(String(v.label||''))&&![].concat(except||[]).includes(k)).sort((a,b)=>score(b[1],t)-score(a[1],t)).slice(0,n).map(([text,v])=>({text,label:currentLabel(text,v.label),n:v.n}))},
    flush
  };
}
const currentLabel=(text,label)=>label;
const score=(v,t)=>v.n*Math.pow(0.5,(t-(v.last||t))/(14*DAY));
const cut=(s,n)=>{s=String(s||'');return s.length>n?s.slice(0,n-1)+'…':s};
// Converts a reply into reopenable shortcuts (courses, exams, study shelves); returns [] for non-navigable replies.
export function shortcutsOf(said,r){
  if(!r||/^(?:internal_error|consent|feedback|cmd_|request|review_)/.test(r.route||''))return [];
  const path=r.kind==='study'?String(r.path||(/^hub\/資料\/./.test(said)?said:'')):'';
  if(path){
    const all=path.split('/');const SHELVES=['小テストや課題','補助教材','小テスト・宿題・資料'];const at=all.findIndex((s,i)=>i>=2&&!SHELVES.includes(s));
    if(at<0)return [];
    const seg=all.slice(at,at+(all[at]==='中国語'?4:5));
    if(passThrough(seg))return [];
    const shelf=all.slice(2,at).includes('補助教材')?'補助教材':'小テストや課題';
    return [{text:['hub','資料',shelf,...seg].join('/'),label:cut(studyLabel(seg),20)}];
  }
  const s=shortcutOf(said,r);return s?[s]:[];
}
// Intermediate menus passed through on the way to a lesson or unit.
function passThrough([a,b,...rest]){
  if(a==='一覧')return true;
  if(a==='中国語')return rest.length<1;
  if(a==='英語'&&b==='リスニング'){const u=rest.filter(s=>!/^(?:前期|後期|教材|default)$/.test(s));return !u.length}
  if(a==='英語')return !b||(b==='単語'&&!rest.length);
  return false;
}
// Formats a study path segment array into a short button label.
export function studyLabel(seg){
  const [a,b,...rest]=seg;
  if(a==='中国語')return [a,b,rest[0]&&/^\d+$/.test(rest[0])?`第${rest[0]}課`:rest[0],...rest.slice(1)].filter(Boolean).join(' ');
  if(a==='英語'&&b==='リスニング'){
    const [term,...r2]=rest;const deck=r2[0]&&/^(?:教材|default)$/.test(r2[0])?r2.shift():'';const unit=r2.shift();
    const u=!unit?'':/^\d+$/.test(unit)?(deck?`Unit ${unit}`:`第${unit}回`):unit;
    return [`リスニング${term||''}`,u,...r2].filter(Boolean).join(' ');
  }
  if(a==='英語'&&b)return [`英語${b}`,...rest].join(' ');
  return seg.join(' ');
}
export function shortcutOf(said,r){
  if(!r||/^(?:internal_error|consent|feedback|cmd_|request|review_)/.test(r.route||''))return null;
  if(r.kind==='study')return shortcutsOf(said,r)[0]||null;
  // Reopen a course by its 5-digit lecture number when available (e.g. "00001の過去問").
  const c=r.course;if(!c)return null;
  const id=c.lectureNo&&/^\d{5}$/.test(String(c.lectureNo))?String(c.lectureNo):c.name;
  if(r.kind==='exams')return {text:`${id}の過去問`,label:cut(`${c.base}の過去問`,20)};
  if(r.kind==='detail')return {text:id,label:cut(c.base,20)};
  return null;
}
// The quick reply under a reply (at most 13 items, labels at most 20 characters).
// Uses postback with displayText so tapping shows a clean human label instead of raw lectureNo or hub/ paths.
const usageAction=s=>{
  const label=cut(s.label,20)||'開く';
  const data=`q:${cut(s.text,298)}`;
  return {type:'postback',label,data,displayText:cut(s.label,300)||label};
};
export const quickItems=items=>items.slice(0,QUICK_MAX).map(s=>({type:'action',action:usageAction(s)}));
// The list the rich menu opens: one card, a dark navy button per item (up to 16; a quick reply could hold only 13).
export function usageCard(items){
  const row=s=>({type:'box',layout:'horizontal',backgroundColor:'#1E235B',cornerRadius:'4px',paddingAll:'12px',action:usageAction(s),
    contents:[{type:'text',text:s.label,color:'#FFFFFF',size:'sm',weight:'bold',wrap:true,flex:1},{type:'text',text:`${s.n}回`,color:'#AEB4E8',size:'xxs',align:'end',gravity:'center',flex:0}]});
  return {type:'flex',altText:'あなたがよく使うもの',contents:{type:'bubble',size:'mega',body:{type:'box',layout:'vertical',spacing:'sm',contents:[
    {type:'text',text:'あなたがよく使うもの',weight:'bold',size:'md',color:'#1E235B'},
    {type:'text',text:'よく開くものほど上に並びます。',size:'xxs',color:'#6B7280',margin:'xs'},
    ...items.slice(0,LIST_MAX).map(row)]}}};
}
