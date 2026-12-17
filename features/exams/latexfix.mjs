// JSON turns "\t", "\n", "\b", "\f", "\r" into control characters, so a model that writes \tilde or \nabla inside a JSON string
// hands us TAB+"ilde". Restore the backslash only where the result is a known LaTeX command.
const commands=['tilde','times','theta','tau','textbf','textit','textrm','text','to','tanh','tan','top','therefore','tfrac','triangle','nabla','nu','neq','ne','not','newline','nonumber','beta','boldsymbol','bar','begin','bigl','bigr','big','bmod','binom','bf','bullet','frac','forall','flat','rho','rightarrow','right','rangle','real','rm','ref','rceil','rfloor','rvert'];
const ctrl={'\t':'t','\n':'n','\b':'b','\f':'f','\r':'r'};
const re=/([\t\n\b\f\r])([a-zA-Z]+)/g;
// A doubly escaped command (two backslashes, then letters, as in 「\\frac」) reaches KaTeX as a line break and the word 「frac」.
// A real break before a command is written with three backslashes or a space, so exactly two before a letter is an escape slip.
const doubled=/(^|[^\\])\\\\(?=[A-Za-z])/g;
const literalNewline=/(?<!\\)\\n(?![A-Za-z])/g;
export function fixLatex(s){
  if(typeof s!=='string')return s;
  if(s.includes('\\\\'))s=s.replace(doubled,'$1\\');
  // Convert literal "\n" not followed by a letter into real newlines; keep LaTeX commands like "\nabla" and "\neq".
  if(s.includes('\\n'))s=s.replace(literalNewline,'\n');
  if(!/[\t\b\f\r]|\n[a-z]/.test(s))return s;
  return s.replace(re,(m,c,word)=>{const full=ctrl[c]+word;return commands.some(cmd=>full.startsWith(cmd))?'\\'+full:m});
}
export function fixDeep(v){
  if(typeof v==='string')return fixLatex(v);
  if(Array.isArray(v))return v.map(fixDeep);
  if(v&&typeof v==='object'){const o={};for(const [k,x] of Object.entries(v))o[k]=fixDeep(x);return o}
  return v;
}
