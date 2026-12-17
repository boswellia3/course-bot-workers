// Deduplicating snapshot serializer: repeated objects/arrays are stored once in a lookup table.
// Shared lists (e.g. exam lists across sections, statistics sources, teacher profiles) shrink dramatically
// compared to plain JSON, and decoding preserves object sharing. Maps are preserved.
const MIN=24; // objects whose JSON is shorter than this are written inline

export function encode(root){
  const table=[],byKey=new Map(),byObj=new Map();
  const enc=v=>{
    if(v===null||typeof v!=='object'){if(typeof v==='function'||typeof v==='symbol'||typeof v==='bigint')throw Error('snapshot: unsupported '+typeof v);return v}
    if(byObj.has(v))return byObj.get(v);
    let node;
    if(v instanceof Map)node={$m:[...v].map(([k,x])=>[k,enc(x)])};
    else if(Array.isArray(v))node=v.map(enc);
    else{
      if(Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)throw Error('snapshot: unsupported object '+v.constructor?.name);
      node={};for(const [k,x] of Object.entries(v)){if(x!==undefined)node[k]=enc(x)}
    }
    const key=JSON.stringify(node);
    let out;
    if(key.length<MIN)out=node;
    else{let id=byKey.get(key);if(id===undefined){id=table.length;table.push(node);byKey.set(key,id)}out={$r:id}}
    byObj.set(v,out);return out;
  };
  const top=enc(root);
  return JSON.stringify({v:1,table,root:top});
}

export function decode(text){
  const {table,root}=JSON.parse(text);
  const done=new Array(table.length);
  const dec=n=>{
    if(n===null||typeof n!=='object')return n;
    if(Array.isArray(n))return n.map(dec);
    if('$r' in n&&Object.keys(n).length===1){const id=n.$r;if(done[id]!==undefined)return done[id];return build(id)}
    if('$m' in n&&Object.keys(n).length===1)return new Map(n.$m.map(([k,x])=>[k,dec(x)]));
    const o={};for(const k in n)o[k]=dec(n[k]);return o;
  };
  // A table entry is created before its children are filled, so a course reached twice is the same object.
  const build=id=>{
    const n=table[id];
    if(Array.isArray(n)){const a=[];done[id]=a;for(const x of n)a.push(dec(x));return a}
    if('$m' in n&&Object.keys(n).length===1){const m=new Map();done[id]=m;for(const [k,x] of n.$m)m.set(k,dec(x));return m}
    const o={};done[id]=o;for(const k in n)o[k]=dec(n[k]);return o;
  };
  return dec(root);
}
