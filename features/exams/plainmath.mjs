// LaTeX to something a chat bubble can show: fractions as (a)/(b), roots as √(), Greek and operators as Unicode,
// superscript digits, markdown stripped. Lossy on purpose; the web page keeps the typeset version.
const GREEK={alpha:'α',beta:'β',gamma:'γ',delta:'δ',epsilon:'ε',varepsilon:'ε',zeta:'ζ',eta:'η',theta:'θ',vartheta:'θ',iota:'ι',kappa:'κ',lambda:'λ',mu:'μ',nu:'ν',xi:'ξ',pi:'π',rho:'ρ',sigma:'σ',tau:'τ',upsilon:'υ',phi:'φ',varphi:'φ',chi:'χ',psi:'ψ',omega:'ω',Gamma:'Γ',Delta:'Δ',Theta:'Θ',Lambda:'Λ',Xi:'Ξ',Pi:'Π',Sigma:'Σ',Phi:'Φ',Psi:'Ψ',Omega:'Ω'};
const SYM={cdot:'·',times:'×',pm:'±',mp:'∓',infty:'∞',le:'≤',leq:'≤',ge:'≥',geq:'≥',neq:'≠',ne:'≠',approx:'≈',sim:'∼',simeq:'≃',equiv:'≡',propto:'∝',to:'→',rightarrow:'→',Rightarrow:'⇒',leftrightarrow:'↔',Leftrightarrow:'⇔',partial:'∂',nabla:'∇',int:'∫',iint:'∬',oint:'∮',sum:'Σ',prod:'Π',sqrt:'√',ln:'ln',log:'log',exp:'exp',sin:'sin',cos:'cos',tan:'tan',sinh:'sinh',cosh:'cosh',tanh:'tanh',lim:'lim',max:'max',min:'min',det:'det',deg:'°',circ:'∘',degree:'°',ldots:'…',cdots:'⋯',dots:'…',quad:' ',qquad:'  ',langle:'⟨',rangle:'⟩',hbar:'ℏ',ell:'ℓ',prime:'′',star:'⋆',ast:'∗',in:'∈',subset:'⊂',cup:'∪',cap:'∩',forall:'∀',exists:'∃',emptyset:'∅',Re:'Re',Im:'Im',gg:'≫',ll:'≪',perp:'⊥',parallel:'∥',angle:'∠'};
const SUP={'0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','+':'⁺','-':'⁻','n':'ⁿ','i':'ⁱ','(':'⁽',')':'⁾'};
const SUB={'0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'₆','7':'₇','8':'₈','9':'₉','+':'₊','-':'₋','n':'ₙ','i':'ᵢ','x':'ₓ','(':'₍',')':'₎'};
// Return the brace group starting at s[i]==='{' and the index after it.
function group(s,i){let d=0,j=i;for(;j<s.length;j++){if(s[j]==='{')d++;else if(s[j]==='}'){d--;if(d===0)return [s.slice(i+1,j),j+1]}}return [s.slice(i+1),s.length]}
function arg(s,i){ // one argument: a brace group, a control word, or a single character
  if(s[i]==='{')return group(s,i);
  if(s[i]==='\\'){const m=s.slice(i).match(/^\\[A-Za-z]+/);if(m)return [m[0],i+m[0].length]}
  return [s[i]||'',i+1];
}
const script=(t,map)=>{const a=[...t];return a.every(ch=>map[ch])?a.map(ch=>map[ch]).join(''):null};
function tex(s){
  let out='';
  for(let i=0;i<s.length;){
    const ch=s[i];
    if(ch==='\\'){
      const m=s.slice(i).match(/^\\([A-Za-z]+|.)/);const name=m[1];i+=m[0].length;
      if(name==='frac'||name==='dfrac'||name==='tfrac'){const [a,i2]=arg(s,i);const [b,i3]=arg(s,i2);i=i3;const A=tex(a),B=tex(b);out+=(A.length>1?`(${A})`:A)+'/'+(B.length>1?`(${B})`:B);continue}
      if(name==='sqrt'){let [a,i2]=arg(s,i);if(a==='['){const k=s.indexOf(']',i);a=s.slice(i+1,k);const [b,i3]=arg(s,k+1);i=i3;out+=`${tex(a)}√(${tex(b)})`;continue}i=i2;out+=`√(${tex(a)})`;continue}
      if(['mathrm','text','textrm','mathbf','boldsymbol','mathit','mathcal','operatorname','textbf','textit'].includes(name)){const [a,i2]=arg(s,i);i=i2;out+=tex(a);continue}
      if(name==='dot'){const [a,i2]=arg(s,i);i=i2;out+=tex(a)+'\u0307';continue}
      if(name==='ddot'){const [a,i2]=arg(s,i);i=i2;out+=tex(a)+'\u0308';continue}
      if(name==='vec'||name==='overrightarrow'){const [a,i2]=arg(s,i);i=i2;out+=tex(a)+'\u20D7';continue}
      if(name==='hat'){const [a,i2]=arg(s,i);i=i2;out+=tex(a)+'\u0302';continue}
      if(name==='bar'||name==='overline'){const [a,i2]=arg(s,i);i=i2;out+=tex(a)+'\u0304';continue}
      if(name==='tilde'){const [a,i2]=arg(s,i);i=i2;out+=tex(a)+'\u0303';continue}
      if(name==='left'||name==='right'){const d=s[i];if(d==='.')i++;continue}
      if(name==='begin'||name==='end'){const [,i2]=arg(s,i);i=i2;out+=name==='end'?'\n':'';continue}
      if(name==='\\'){out+='\n';continue}
      if(name===','||name===';'||name==='!'||name===' '){out+=' ';continue}
      if(name==='{'||name==='}'){out+=name;continue}
      if(GREEK[name]){out+=GREEK[name];continue}
      if(SYM[name]){out+=SYM[name];continue}
      out+=name;continue;
    }
    if(ch==='^'||ch==='_'){const [a,i2]=arg(s,i+1);i=i2;const t=tex(a);const sc=script(t,ch==='^'?SUP:SUB);out+=sc!==null?sc:(ch==='^'?'^':'_')+(t.length>1?`(${t})`:t);continue}
    if(ch==='{'||ch==='}'){i++;continue}
    if(ch==='&'){out+=' ';i++;continue}
    if(ch==='~'){out+=' ';i++;continue}
    out+=ch;i++;
  }
  return out;
}
// Markdown + inline/display math to plain text.
export function plainMath(src){
  // Doubled backslashes (JSON escapes that survived transcription) are single ones before a control word.
  let s=String(src||'').replace(/\r/g,'').replace(/\\\\(?=[A-Za-z(\[])/g,'\\');
  s=s.replace(/\$\$([\s\S]*?)\$\$/g,(_,m)=>'\n'+tex(m.trim())+'\n');
  s=s.replace(/\\\[([\s\S]*?)\\\]/g,(_,m)=>'\n'+tex(m.trim())+'\n');
  s=s.replace(/\\\(([\s\S]*?)\\\)/g,(_,m)=>tex(m.trim()));
  s=s.replace(/\$([^$\n]+?)\$/g,(_,m)=>tex(m.trim()));
  s=s.replace(/^#{1,6}\s*/gm,'').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/\*([^*\n]+)\*/g,'$1').replace(/`([^`]+)`/g,'$1');
  s=s.replace(/^\s*[-*]\s+/gm,'・').replace(/[ \t]+$/gm,'').replace(/\n{3,}/g,'\n\n');
  return s.trim();
}
export const plainTex=s=>tex(String(s||'').replace(/^\$+|\$+$/g,''));
// Blocks for a card: display formulas become their own {math} block, everything else a {text} block with inline math flattened.
export function plainMathBlocks(src){
  const s=String(src||'').replace(/\r/g,'').replace(/\\\\(?=[A-Za-z(\[])/g,'\\');
  const out=[];let i=0;const re=/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g;let m;
  const text=x=>{const t=plainMath(x);if(t)out.push({type:'text',text:t})};
  while((m=re.exec(s))){if(m.index>i)text(s.slice(i,m.index));out.push({type:'math',text:tex((m[1]??m[2]).trim())});i=m.index+m[0].length}
  if(i<s.length)text(s.slice(i));
  return out;
}
