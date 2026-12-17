// Lazy D1 solution loader: full solutions live in D1 blobs ("sol:<id>" or "sol:<id>#alt", split into parts).
// The Worker bundles only a compact index (/bundle/snapshot/solutions.json) so lists and badges render immediately;
// accessing heavy fields (problems, editorial, ...) marks the key needed and triggers a D1 fetch before re-rendering.
import {readFileSync} from 'node:fs';
import {useSolutions,parseSolution,holdUnverifiedExtraction} from '../features/exams/exampage.mjs';

const items=new Map();
export const needed=new Set();
const full=new Set();

// Asked of any object by the language itself (await, JSON.stringify, String()), not by the bot.
const QUIET=new Set(['then','toJSON','constructor','valueOf','toString','inspect']);
function standIn(key,light){
  return new Proxy(light,{
    get(t,k){if(typeof k==='symbol'||k in t)return t[k];if(!QUIET.has(k))needed.add(key);return undefined},
    has(t,k){if(k in t)return true;needed.add(key);return false},
    ownKeys(t){needed.add(key);return Reflect.ownKeys(t)},
  });
}

export function loadIndex(){
  const index=JSON.parse(readFileSync('/bundle/snapshot/solutions.json','utf8'));
  for(const [key,light] of Object.entries(index))if(!holdUnverifiedExtraction(light))items.set(key,standIn(key,light));
  useSolutions(items);
  return items.size;
}

async function readBlob(db,key){
  const {results}=await db.prepare('SELECT data FROM blobs WHERE key=? ORDER BY part').bind(key).all();
  return results.length?results.map(r=>r.data).join(''):null;
}
// Fetch the full editions for these keys (once per Worker isolate); keys are "<id>" or "<id>#alt".
// An edition missing in D1 is dropped from the index rather than queried repeatedly.
// Returns how many editions changed, so the caller knows whether rebuilding the reply can differ.
export async function fetchSolutions(db,keys){
  const todo=[...keys].filter(k=>items.has(k)&&!full.has(k));
  await Promise.all(todo.map(async key=>{
    const text=await readBlob(db,'sol:'+key).catch(()=>null);
    const e=text&&parseSolution(text);
    if(e){items.set(key,key.endsWith('#alt')?{...e,variant:'alt'}:e);full.add(key)}
    else{items.delete(key);console.error('solution_missing',key)}
  }));
  return todo.length;
}
export {readBlob};
