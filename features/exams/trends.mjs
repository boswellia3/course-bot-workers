// Loads per-course exam trend summaries from data/exam-trends or EXAM_TRENDS_DIR. One file may map to multiple course keys.
import {dataUrl} from '../../shared/paths.mjs';
import {readdirSync,readFileSync,statSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
const dirs=[dataUrl('exam-trends/').pathname.replace(/^\/([A-Za-z]:)/,'$1'),process.env.EXAM_TRENDS_DIR||(process.env.EXAM_SOLUTIONS_DIR?join(dirname(process.env.EXAM_SOLUTIONS_DIR.replace(/[\\/]+$/,'')),'exam-trends'):null)].filter(Boolean);
let cache={at:0,byKey:new Map(),files:new Map()};
function load(){
  if(Date.now()-cache.at<60000)return cache.byKey;
  const byKey=new Map(),files=new Map();
  for(const d of dirs){if(!existsSync(d))continue;
    for(const f of readdirSync(d)){if(!f.endsWith('.json'))continue;const file=join(d,f);let mtime;try{mtime=statSync(file).mtimeMs}catch{continue}
      const prev=cache.files.get(file);let t=prev&&prev.mtime===mtime?prev.t:null;
      if(!t){try{t=JSON.parse(readFileSync(file,'utf8'))}catch{t=null}}
      files.set(file,{mtime,t});if(t?.summary&&Array.isArray(t.keys))for(const k of t.keys)byKey.set(k,t)}}
  cache={at:Date.now(),byKey,files};return byKey;
}
export const trendFor=groupKey=>load().get(groupKey)||null;
