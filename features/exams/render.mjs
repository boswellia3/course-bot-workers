import {problemLabel} from './problemref.mjs';
// One PNG per problem: the statement and the answers typeset (MathJax SVG for the math, the system CJK font for the text),
// composed as an SVG page and rasterised with sharp. Cached on disk; the LINE image message points at the photo proxy.
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {mathjax} from 'mathjax-full/js/mathjax.js';
import {TeX} from 'mathjax-full/js/input/tex.js';
import {SVG} from 'mathjax-full/js/output/svg.js';
import {liteAdaptor} from 'mathjax-full/js/adaptors/liteAdaptor.js';
import {RegisterHTMLHandler} from 'mathjax-full/js/handlers/html.js';
import {AllPackages} from 'mathjax-full/js/input/tex/AllPackages.js';
import {fixDeep} from './latexfix.mjs';

const adaptor=liteAdaptor();RegisterHTMLHandler(adaptor);
const doc=mathjax.document('',{InputJax:new TeX({packages:AllPackages}),OutputJax:new SVG({fontCache:'none'})});
const W=1200,PAD=64,FS=34,LH=54,EX=FS*0.47;   // page width, padding, font size, line height, one ex in px
const BG='#101C30',TEXT='#ECF0F7',MUTED='#96A3B9',ACCENT='#78AAFF',LINE='#243450';
const FONT='Noto Sans CJK JP, Noto Sans JP, Yu Gothic, Meiryo, sans-serif';
const esc=s=>String(s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const unescapeTex=s=>String(s||'').replace(/\\\\(?=[A-Za-z(\[])/g,'\\');
// A TeX string to {svg inner markup, width px, height px, baseline shift px}; null when MathJax cannot parse it.
function tex2svg(tex,display){
  try{
    const node=doc.convert(tex,{display});
    const svg=adaptor.firstChild(node);
    const w=parseFloat(adaptor.getAttribute(svg,'width'))*EX,h=parseFloat(adaptor.getAttribute(svg,'height'))*EX;
    const style=adaptor.getAttribute(svg,'style')||'';const va=parseFloat((style.match(/vertical-align:\s*(-?[\d.]+)ex/)||[])[1]||'0')*EX;
    const viewBox=adaptor.getAttribute(svg,'viewBox');
    const inner=adaptor.innerHTML(svg);
    if(!Number.isFinite(w)||!Number.isFinite(h))return null;
    return {inner,viewBox,w,h,va};
  }catch{return null}
}
const charW=ch=>/[　-鿿豈-﫿＀-￯]/.test(ch)?FS:/[A-Z]/.test(ch)?FS*0.66:/[a-z0-9]/.test(ch)?FS*0.56:/\s/.test(ch)?FS*0.3:FS*0.5;
// Split a paragraph into text and math segments.
function segments(src){
  const s=unescapeTex(src).replace(/\r/g,'');
  const out=[];let i=0;const re=/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g;let m;
  while((m=re.exec(s))){if(m.index>i)out.push({text:s.slice(i,m.index)});if(m[1]!=null||m[2]!=null)out.push({math:(m[1]??m[2]).trim(),display:true});else out.push({math:(m[3]??m[4]).trim(),display:false});i=m.index+m[0].length}
  if(i<s.length)out.push({text:s.slice(i)});
  return out;
}
// Lay a paragraph out into lines of runs; returns {lines:[{runs:[...],height}], blocks}.
function layout(src,{size=FS,color=TEXT,indent=0}={}){
  const maxW=W-2*PAD-indent;const lines=[];let cur=[],x=0,asc=0,dep=0;
  const flush=()=>{if(cur.length){const a=Math.max(LH*(size/FS)*0.72,asc+4),d=Math.max(LH*(size/FS)*0.28,dep+4);lines.push({runs:cur,h:a+d,asc:a})}cur=[];x=0;asc=0;dep=0};
  for(const seg of segments(src)){
    if(seg.math!=null){
      const m=tex2svg(seg.math,seg.display);
      if(!m){for(const ch of seg.math)pushChar(ch);continue}
      if(seg.display){flush();lines.push({runs:[{svg:m,x:Math.max(0,(maxW-m.w)/2)}],h:m.h+16,display:true});continue}
      if(x+m.w>maxW&&cur.length)flush();
      const depth=Math.max(0,-m.va);asc=Math.max(asc,m.h-depth);dep=Math.max(dep,depth);
      cur.push({svg:m,x,depth});x+=m.w+4;continue;
    }
    for(const ch of seg.text){if(ch==='\n'){flush();continue}pushChar(ch)}
  }
  function pushChar(ch){const w=charW(ch);if(x+w>maxW&&cur.length){flush();if(/\s/.test(ch))return}const last=cur[cur.length-1];if(last&&last.text!=null){last.text+=ch;last.w+=w}else cur.push({text:ch,x,w});x+=w}
  flush();
  return lines.map(l=>({...l,size,color,indent}));
}
function draw(lines,y0){
  let y=y0;const parts=[];
  for(const l of lines){
    const base=y+(l.display?8:l.asc);
    for(const r of l.runs){
      const x=PAD+l.indent+r.x;
      if(r.text!=null)parts.push(`<text x="${x.toFixed(1)}" y="${base.toFixed(1)}" font-family="${FONT}" font-size="${l.size}" fill="${l.color}" xml:space="preserve">${esc(r.text)}</text>`);
      else{const m=r.svg;const top=l.display?y+8:base-(m.h-(r.depth||0));parts.push(`<svg x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${m.w.toFixed(1)}" height="${m.h.toFixed(1)}" viewBox="${m.viewBox}" style="color:${l.color}">${m.inner}</svg>`)}
    }
    y+=l.h;
  }
  return {parts,y};
}
// The page for one problem of one solved paper.
export function problemPage(sol,problem,course){
  const s=fixDeep({problems:[problem]}).problems[0];
  const ed=(sol.editorial?.problems||[]).find(x=>String(x.id)===String(s.id))||{};
  const stars='★'.repeat(Math.max(1,Math.min(3,ed.stars||1)))+'☆'.repeat(3-Math.max(1,Math.min(3,ed.stars||1)));
  const blocks=[];
  blocks.push(layout(`${course?.base||sol.courseName||''}　${sol.year||''}年${sol.teacher?'　'+sol.teacher:''}`,{size:26,color:MUTED}));
  blocks.push(layout(`${problemLabel(s.id)}　${stars}${ed.minutes?`　目安 ${ed.minutes}分`:''}`,{size:40,color:ACCENT}));
  blocks.push('gap');
  if(s.statement)blocks.push(layout(s.statement));
  for(const part of s.parts||[]){blocks.push('small');blocks.push(layout(`${part.label||''} ${part.statement||''}`,{indent:0}))}
  const finals=Object.entries(s.final||{});
  if(finals.length){blocks.push('rule');blocks.push(layout('答え',{size:30,color:ACCENT}));for(const [k,v] of finals){const tex=String(v).replace(/^\$+|\$+$/g,'').trim();blocks.push('small');blocks.push(layout(`${k}　\\(\\displaystyle ${tex}\\)`))}}
  if(ed.approach){blocks.push('rule');blocks.push(layout('方針　'+ed.approach,{size:28,color:MUTED}))}
  blocks.push('small');blocks.push(layout(`状態：${s.status||'未査読'}${/未査読|要確認/.test(s.status||'')?'　ダブルチェック未了':''}`,{size:24,color:MUTED}));
  // compose
  let y=PAD;const parts=[];
  for(const b of blocks){
    if(b==='gap'){y+=18;continue}if(b==='small'){y+=10;continue}
    if(b==='rule'){y+=22;parts.push(`<line x1="${PAD}" y1="${y}" x2="${W-PAD}" y2="${y}" stroke="${LINE}" stroke-width="2"/>`);y+=26;continue}
    const d=draw(b,y);parts.push(...d.parts);y=d.y;
  }
  const H=Math.ceil(y+PAD);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${BG}"/>${parts.join('')}</svg>`;
}
const dir=()=>{const d=process.env.EXAM_RENDER_DIR||join(process.env.EXAM_MEDIA_DIR||join(process.env.EXAM_SOLUTIONS_DIR||'.','..','exam-media'),'render');try{mkdirSync(d,{recursive:true})}catch{}return d};
export const renderId=(sourceId,pid)=>`r_${sourceId}_${String(pid).replace(/[^\w-]/g,'')}`;
// PNG bytes for one problem, rendered on first use and cached by the edition's completion time.
export async function renderProblem(sol,problem,course){
  const stamp=String(sol.completedAt||'').replace(/[^\d]/g,'').slice(0,12);
  const file=join(dir(),`${renderId(sol.sourceId,problem.id)}-${stamp}.png`);
  if(existsSync(file))return readFileSync(file);
  const svg=problemPage(sol,problem,course);
  const sharp=(await import('sharp')).default;
  const png=await sharp(Buffer.from(svg),{density:96}).png({compressionLevel:8}).toBuffer();
  try{writeFileSync(file,png)}catch{}
  return png;
}
