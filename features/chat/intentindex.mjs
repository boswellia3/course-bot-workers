// Fast inverted-index front-end for intent classification: seed examples (data/assistant/intent-examples.json)
// plus previously labelled phrasings appended to INTENT_INDEX_FILE. Matching bigrams resolve in milliseconds.
// Keys are normalized (NFKC, no punctuation or spaces).
import {dataUrl} from '../../shared/paths.mjs';
import {readFileSync,appendFileSync,existsSync,statSync} from 'node:fs';
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s、。,.!！?？「」『』（）()…・ー〜~w笑]+/g,'');
const grams=s=>{const a=Array.from(s);const out=new Map();if(a.length===1)out.set(a[0],1);for(let i=0;i<a.length-1;i++){const g=a[i]+a[i+1];out.set(g,(out.get(g)||0)+1)}return out};
const cosine=(a,b)=>{let dot=0,na=0,nb=0;for(const [g,v] of a){na+=v*v;const w=b.get(g);if(w)dot+=v*w}for(const v of b.values())nb+=v*v;return na&&nb?dot/Math.sqrt(na*nb):0};
const SEED=dataUrl('assistant/intent-examples.json');
let state={at:0,mtime:0,exact:new Map(),entries:[],byGram:new Map(),slot:new Map(),rejected:new Set()};
const RANK={local:0,cloud:1,seed:2};
// User negative feedback drops the learned label for that phrasing (never a seed) and prevents re-learning.
function drop(text,ctx){const k=norm(text);if(!k)return;const key=k+'|'+(ctx||'');state.rejected.add(key);const at=state.slot.get(key);if(at!=null&&state.entries[at].src!=='seed'){state.entries[at].dead=true;state.exact.delete(key)}}
function add(text,label,ctx,src='seed'){
  const k=norm(text);if(!k||k.length>60)return;
  const key=k+'|'+(ctx||'');
  if(src!=='seed'&&state.rejected.has(key))return;
  // One label per phrasing: higher-priority sources override lower ones (cloud overrides local).
  const at=state.slot.get(key);
  if(at!=null){const e=state.entries[at];if(RANK[src]>=RANK[e.src]){e.label=label;e.src=src;state.exact.set(key,label)}return}
  state.exact.set(key,label);
  const e={k,label,ctx:ctx||'',src,g:grams(k)};const i=state.entries.push(e)-1;state.slot.set(key,i);
  // Inverted index: bigram → entries, so a lookup scores only the entries sharing a bigram (the B-tree-like narrowing).
  for(const g of e.g.keys()){if(!state.byGram.has(g))state.byGram.set(g,[]);state.byGram.get(g).push(i)}
}
function load(){
  const file=process.env.INTENT_INDEX_FILE;
  const m=file&&existsSync(file)?statSync(file).mtimeMs:0;
  if(state.at&&Date.now()-state.at<60000&&m===state.mtime)return;
  state={at:Date.now(),mtime:m,exact:new Map(),entries:[],byGram:new Map(),slot:new Map(),rejected:new Set()};
  try{const seed=JSON.parse(readFileSync(SEED,'utf8'));for(const [label,list] of Object.entries(seed.examples))for(const t of list)add(t,label,'')}catch{}
  if(file&&existsSync(file))for(const line of readFileSync(file,'utf8').split('\n')){if(!line.trim())continue;try{const r=JSON.parse(line);if(r.src==='reject'){drop(r.text,r.ctx);continue}add(r.text,r.label,r.ctx,r.src||'cloud')}catch{}}
}
// ctx: 'course' when a course is on screen, 'list' for a list, '' otherwise; a learned label is reused only in the same situation.
export function lookup(text,ctx=''){
  load();const k=norm(text);if(!k)return null;
  const exact=state.exact.get(k+'|'+ctx)??state.exact.get(k+'|');
  if(exact)return {label:exact,score:1,how:'exact'};
  const q=grams(k);const cand=new Map();
  for(const g of q.keys())for(const i of state.byGram.get(g)||[])cand.set(i,true);
  let best=null,second=null;
  for(const i of cand.keys()){const e=state.entries[i];if(e.dead||(e.ctx&&e.ctx!==ctx))continue;const s=cosine(q,e.g);
    if(!best||s>best.score){if(best&&best.label!==e.label)second=best;best={label:e.label,score:s,k:e.k,src:e.src}}
    else if(e.label!==best.label&&(!second||s>second.score))second={label:e.label,score:s}}
  // Require a stricter threshold for local-classifier labels than for seed/cloud labels.
  if(best&&best.score>=(best.src==='local'?0.88:0.72)&&(!second||best.score-second.score>=0.12))return {label:best.label,score:Math.round(best.score*100)/100,how:'near',like:best.k};
  return null;
}
export function learn(text,label,ctx='',src='cloud'){
  const file=process.env.INTENT_INDEX_FILE;const k=norm(text);
  if(!file||!k||k.length>60||!label)return;
  load();if(state.rejected.has(k+'|'+ctx))return;const at=state.slot.get(k+'|'+ctx);if(at!=null&&!state.entries[at].dead&&(state.entries[at].label===label||RANK[src]<RANK[state.entries[at].src]))return;
  try{appendFileSync(file,JSON.stringify({at:new Date().toISOString(),text:k,label,ctx,src})+'\n');add(k,label,ctx,src)}catch{}
}
export const indexSize=()=>{load();return state.entries.length};
export function reject(text,ctx=''){
  const file=process.env.INTENT_INDEX_FILE;const k=norm(text);
  if(!k||k.length>60)return;load();drop(k,ctx);
  if(file)try{appendFileSync(file,JSON.stringify({at:new Date().toISOString(),text:k,label:'',ctx,src:'reject'})+'\n')}catch{}
}
