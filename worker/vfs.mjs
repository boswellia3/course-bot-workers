// The bot reads its data with readFileSync/readdirSync on paths built from import.meta.url; the build bundles those files
// (worker/build.mjs → dist/vfs-files.mjs, one Data module = ArrayBuffer per file) under /bundle/. Writes under /d1/ are kept
// here and handed to the Worker, which stores them in D1 after each reply (logs, consent, requests, reviews).
// Other writes stay in memory only.
import {Buffer} from 'node:buffer';
import FILES from '../dist/vfs-files.mjs';

const binary=FILES;   // path → ArrayBuffer; decoded on each read, so the data is held once, as bytes
const text=new Map(); // nothing is kept decoded
const written=new Map();
const decoder=new TextDecoder();
export const pending=[];

const norm=p=>{
  let s=p instanceof URL?decodeURIComponent(p.pathname):String(p);
  if(s.startsWith('file://'))s=decodeURIComponent(new URL(s).pathname);
  s=s.replace(/\\/g,'/').replace(/^\/([A-Za-z]:)/,'$1');
  const out=[];for(const part of s.split('/')){if(!part||part==='.')continue;if(part==='..')out.pop();else out.push(part)}
  return '/'+out.join('/');
};
const enoent=p=>Object.assign(new Error(`ENOENT: no such file or directory, '${p}'`),{code:'ENOENT'});
const isFile=p=>written.has(p)||text.has(p)||binary.has(p);
const isDir=p=>{const pre=p.endsWith('/')?p:p+'/';for(const m of [text,binary,written])for(const k of m.keys())if(k.startsWith(pre))return true;return false};
// Bundled files share one fixed time, so the mtime caches in the bot read each file once.
const MTIME=1;

export function setFile(path,content){written.set(norm(path),String(content))}
export function readFileSync(path,opts){
  const p=norm(path);const enc=typeof opts==='string'?opts:opts?.encoding;
  if(written.has(p)){const s=written.get(p);return enc?s:Buffer.from(s)}
  if(text.has(p)){const s=text.get(p);return enc?s:Buffer.from(s)}
  if(binary.has(p)){const ab=binary.get(p);return enc?decoder.decode(ab):Buffer.from(ab)}
  throw enoent(p);
}
export const existsSync=path=>{const p=norm(path);return isFile(p)||isDir(p)};
export function statSync(path){
  const p=norm(path);
  if(isFile(p)){const size=written.has(p)?written.get(p).length:binary.get(p).byteLength;return {isFile:()=>true,isDirectory:()=>false,mtimeMs:MTIME,size}}
  if(isDir(p))return {isFile:()=>false,isDirectory:()=>true,mtimeMs:MTIME,size:0};
  throw enoent(p);
}
export function readdirSync(path){
  const p=norm(path),pre=p+'/';const names=new Set();
  for(const m of [text,binary,written])for(const k of m.keys())if(k.startsWith(pre))names.add(k.slice(pre.length).split('/')[0]);
  if(!names.size&&!isDir(p))throw enoent(p);
  return [...names].sort();
}
export function mkdirSync(){}
export function writeFileSync(path,data){const p=norm(path);const s=typeof data==='string'?data:Buffer.from(data).toString('utf8');written.set(p,s);if(p.startsWith('/d1/'))pending.push({file:p.slice(4),mode:'write',data:s})}
export function appendFileSync(path,data){const p=norm(path);const s=String(data);written.set(p,(written.get(p)??text.get(p)??'')+s);if(p.startsWith('/d1/'))pending.push({file:p.slice(4),mode:'append',data:s})}
export function renameSync(from,to){const a=norm(from),b=norm(to);if(written.has(a)){written.set(b,written.get(a));written.delete(a)}}
export const promises={
  readFile:async(p,o)=>readFileSync(p,o),
  appendFile:async(p,d)=>appendFileSync(p,d),
  writeFile:async(p,d)=>writeFileSync(p,d),
  readdir:async p=>readdirSync(p),
  stat:async p=>statSync(p),
};
export const {readFile,appendFile,writeFile,readdir,stat}=promises;
export default {readFileSync,existsSync,statSync,readdirSync,mkdirSync,writeFileSync,appendFileSync,renameSync,promises};
