// Per-course shared notes stored in shared_memory under:
//   course:<baseKey>@<teacher key>   when the contributor's section is known (timetable or active course);
//   course:<baseKey>                 otherwise.
// Section-scoped notes are only shown to matching sections (or un-scoped notes).
// Personal task records stay in per-user memory (features/person/memo.mjs), never here.
import {dataUrl} from '../../shared/paths.mjs';
import {normalize} from './store.mjs';
import {surname} from './teacher-name.mjs';
import {season} from '../peers/shared-scope.mjs';
import {readFileSync} from 'node:fs';
let ALIASES=null;
const aliasTable=()=>ALIASES||(ALIASES=(()=>{try{return JSON.parse(readFileSync(dataUrl('assistant/aliases.json'),'utf8'))}catch{return {}}})());
const TERM=150*86400e3;

export const teacherKey=t=>{const s=normalize(surname(String(t||'').normalize('NFKC').replace(/[,，、]/g,' '))||'');return s?Array.from(s).slice(0,8).join(''):''};

// Ordered subsequence check so abbreviated course names match full catalog titles.
const within=(short,long)=>{let i=0;for(const ch of long){if(ch===short[i])i++;if(i===short.length)return true}return false};
// The classes a person takes: the timetable they told and the class on screen.
export function myClasses(store,{mem=null,courseId=null}={}){
  const out=[];const sch=mem?.schedule&&typeof mem.schedule==='object'?mem.schedule:{};
  for(const v of Object.values(sch))if(v?.tier==='told'&&v.base){const k=normalize(v.base);if(!out.includes(k))out.push(k)}
  const c=courseId&&store?.byId?.get(courseId);if(c?.baseKey&&!out.includes(c.baseKey))out.push(c.baseKey);
  return out;
}
// Resolves a colloquial course name to the store's group key, preferring the user's own enrolled classes first.
export function groupKeyFor(store,name,aliases=aliasTable(),mine=[]){
  const raw=String(name||'').replace(/^course:/,'').replace(/@.*$/,'').replace(/の(?:演義|演習|講義|授業)$/,'').trim();
  if(!raw||!store?.groups)return null;
  const n=normalize(raw);if(Array.from(n).length<2)return null;
  const tries=[n];
  for(const [a,exp] of Object.entries(aliases||{})){const na=normalize(a);if(n===na||n.startsWith(na))for(const e of exp)tries.push(normalize(e)+n.slice(na.length))}
  for(const t of tries){const hit=(mine||[]).filter(k=>k[0]===t[0]&&within(t,k));if(hit.length===1)return hit[0]}
  if(store.groups.has(n))return n;
  for(const t of tries){
    if(store.groups.has(t))return t;
    const starts=[...store.groups.keys()].filter(k=>k.startsWith(t));
    // Several classes fit (微積 → 微分積分学A/B/講義・演義…): not guessed; a note under the wrong class is worse than none.
    if(starts.length===1)return starts[0];
  }
  return null;
}

// The teller's section of that class: from the timetable they told, or the class on screen.
export function sectionTeacher(store,key,{mem=null,courseId=null}={}){
  const sch=mem?.schedule&&typeof mem.schedule==='object'?mem.schedule:{};
  for(const v of Object.values(sch)){if(v?.tier==='told'&&normalize(v.base||'')===key&&v.teacher)return teacherKey(v.teacher)}
  const c=courseId&&store?.byId?.get(courseId);
  if(c&&c.baseKey===key&&Array.isArray(c.teachers)&&c.teachers[0])return teacherKey(c.teachers[0]);
  return '';
}

// Where a told fact goes: the class (with the section when known), or null to keep the extractor's own scope.
export function courseScopeFor(store,aliases=aliasTable(),{scope='',subject='',mem=null,courseId=null}={}){
  const mine=myClasses(store,{mem,courseId});
  const key=groupKeyFor(store,String(scope).startsWith('course:')?scope:'',aliases,mine)||groupKeyFor(store,subject,aliases,mine)
    ||(courseId&&String(scope).startsWith('course:')?store?.byId?.get(courseId)?.baseKey:null);
  if(!key)return null;
  const tk=sectionTeacher(store,key,{mem,courseId});
  return tk?`course:${key}@${tk}`:`course:${key}`;
}

// The notes for one class as one person should see them: their own section first, then notes with no section;
// other sections' notes left out.
// How a class runs (course_note) holds all term; a dated task or test follows features/peers/shared-scope.mjs season.
export function inClassSeason(r,now=Date.now()){
  const s=season(r,now);if(s.ok)return s;
  if(r?.category==='course_note'){const age=now-Number(r.created_at||0);if(age>=0&&age<=TERM)return {ok:true,lastYear:false}}
  return s;
}
export function factsForClass(rows,key,tk='',now=Date.now()){
  const mine=[],plain=[];
  for(const r0 of Array.isArray(rows)?rows:[]){
    const sea=inClassSeason(r0,now);if(!sea.ok)continue;const r={...r0,lastYear:sea.lastYear};
    const s=String(r?.scope||'');
    if(tk&&s===`course:${key}@${tk}`)mine.push({...r,sameSection:true});
    else if(s===`course:${key}`)plain.push(r);
  }
  const byNew=(a,b)=>Number(a.lastYear)-Number(b.lastYear)||(b.created_at||0)-(a.created_at||0);
  return [...mine.sort(byNew),...plain.sort(byNew)];
}
