// Matching: character pairs weighted by how rare they are across all answers (a course name counts, 「とった方がいい」 hardly),
// cosine against every wording of every answer. Only a message that asks something (CUE) is matched, so a bare course name
// still opens the course.
import {dataUrl} from '../../shared/paths.mjs';
import {readFileSync,existsSync} from 'node:fs';
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s、。，．,.！!？?「」『』（）()・…〜~ー-]/g,'');
// Features: character pairs, plus Latin words whole (E3, GPA, AI would otherwise be one weak pair each).
const pairs=s=>{const t=norm(s),out=new Map();const add=p=>out.set(p,(out.get(p)||0)+1);for(let i=0;i<t.length-1;i++)add(t.slice(i,i+2));if(t.length===1)add(t);for(const w of t.match(/[a-z0-9]+/g)||[])add('#'+w);return out};
export const CUE=/[?？]|[しめびりき]方$|不安|こわい|怖い|大事|重要|意味(?:ある|ない)|何年|いつ|教えて|べき|方が(?:いい|良い)|ほうが(?:いい|良い)|どう(?:なの|思う|かな|する)?|おすすめ|オススメ|楽(?:なの|かな|です|？|\?)|きつい|大変|しんどい|取る|とる|取っ|とっ|必要|いる(?:の|か)|コツ|注意|気をつけ|迷っ|悩ん|どれ|どっち|何(?:を|が)|微妙|後悔|やめ(?:た|とけ)|避け/;
let index;
function build(){
  const f=dataUrl('assistant/faq-v1.json');
  const faqs=existsSync(f)?JSON.parse(readFileSync(f,'utf8')).faqs||[]:[];
  const df=new Map();
  for(const q of faqs){const seen=new Set();for(const w of q.questions)for(const p of pairs(w).keys())seen.add(p);for(const p of seen)df.set(p,(df.get(p)||0)+1)}
  const N=faqs.length||1,idf=p=>Math.log((N+1)/((df.get(p)||0)+1))+0.2;
  const vec=s=>{const v=new Map();let n=0;for(const [p,c] of pairs(s)){const w=c*idf(p);v.set(p,w);n+=w*w}return {v,n:Math.sqrt(n)||1}};
  return {faqs,vec,items:faqs.flatMap((q,i)=>q.questions.map(w=>({i,...vec(w)})))};
}
const cos=(a,b)=>{let s=0;const [x,y]=a.v.size<b.v.size?[a,b]:[b,a];for(const [p,w] of x.v)if(y.v.has(p))s+=w*y.v.get(p);return s/(a.n*b.n)};
// The best prepared answer for a message (and the course on screen, which completes 「とった方がいい？」), or null.
export function matchFaq(query,{courseTitle=null,threshold=0.5,minLen=4}={}){
  if(!index)index=build();if(!index.faqs.length)return null;
  const q=String(query||'');if(!CUE.test(q)||Array.from(norm(q)).length<minLen)return null;
  const tries=[q,...(courseTitle&&!q.includes(courseTitle)?[`${courseTitle} ${q}`]:[])];
  let best=null;
  for(const t of tries){const v=index.vec(t);for(const it of index.items){const s=cos(v,it);if(!best||s>best.score)best={score:s,i:it.i,v,it}}}
  if(!best||best.score<threshold)return null;
  // The message's most telling feature (its rarest) must be in the wording matched: a shared 「とった方がいい」 is not enough.
  const key=[...best.v.v.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0];
  if(key&&!best.it.v.has(key)&&best.score<0.75)return null;
  return {...index.faqs[best.i],score:Math.round(best.score*100)/100};
}
// The nearest prepared answers (best wording per answer), for the model to choose among when no wording is close enough.
export function nearestFaqs(query,{courseTitle=null,k=8}={}){
  if(!index)index=build();if(!index.faqs.length)return [];
  const q=String(query||'');const tries=[q,...(courseTitle&&!q.includes(courseTitle)?[`${courseTitle} ${q}`]:[])];
  const best=new Map();
  for(const t of tries){const v=index.vec(t);for(const it of index.items){const s=cos(v,it);if(s>(best.get(it.i)||0))best.set(it.i,s)}}
  return [...best.entries()].sort((a,b)=>b[1]-a[1]).slice(0,k).filter(([,s])=>s>=0.2).map(([i,s])=>({...index.faqs[i],score:Math.round(s*100)/100}));
}
export const faqCount=()=>{if(!index)index=build();return index.faqs.length};
// Curated Q&A entries with title and category (used for the 相談 shelf).
export const soudanItems=()=>{if(!index)index=build();return index.faqs.filter(q=>q.title&&q.category)};
