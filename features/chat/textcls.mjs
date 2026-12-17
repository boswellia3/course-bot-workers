// Lightweight intent classifier: softmax regression over character 1-3-grams
// loaded from data/assistant/intent-model.json. Runs in sub-millisecond time and returns null when uncertain.
import {dataUrl} from '../../shared/paths.mjs';
import {readFileSync,existsSync,statSync} from 'node:fs';
export const normText=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s、。,.!！?？「」『』（）()…・〜~w笑]+/g,'');
export function features(text){
  const s='^'+normText(text)+'$';const a=Array.from(s);const f=new Map();
  for(let n=1;n<=3;n++)for(let i=0;i+n<=a.length;i++){const g=a.slice(i,i+n).join('');if(g==='^'||g==='$')continue;f.set(g,(f.get(g)||0)+1)}
  // Length-normalised counts, so a long message does not outvote a short one.
  let norm=0;for(const v of f.values())norm+=v*v;norm=Math.sqrt(norm)||1;for(const [k,v] of f)f.set(k,v/norm);
  return f;
}
export function predictWith(model,text){
  const f=features(text);const z=model.bias.slice();
  for(const [g,v] of f){const row=model.w[g];if(!row)continue;for(const [j,x] of row)z[j]+=x*v}
  const m=Math.max(...z);const e=z.map(x=>Math.exp(x-m));const sum=e.reduce((a,b)=>a+b,0);const p=e.map(x=>x/sum);
  const order=p.map((x,i)=>[x,i]).sort((a,b)=>b[0]-a[0]);
  return {label:model.labels[order[0][1]],p:order[0][0],second:model.labels[order[1][1]],p2:order[1][0]};
}
const FILE=dataUrl('assistant/intent-model.json');
let cache={mtime:0,model:null};
function model(){
  if(!existsSync(FILE))return null;
  const m=statSync(FILE).mtimeMs;if(cache.model&&cache.mtime===m)return cache.model;
  try{cache={mtime:m,model:JSON.parse(readFileSync(FILE,'utf8'))}}catch{cache={mtime:m,model:null}}
  return cache.model;
}
// Returns a label only above the thresholds measured in training (data/assistant/intent-model.json → threshold), else null.
export function classify(text){
  const md=model();if(!md)return null;
  const r=predictWith(md,text);
  return r.p>=(md.threshold?.p??0.6)&&r.p-r.p2>=(md.threshold?.margin??0.25)?r:null;
}
