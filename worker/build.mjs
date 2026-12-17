// Build the Cloudflare Worker: the code into dist/worker.mjs, and every data file the bot reads as its own Data module
// (dist/vfs/N.bin, an ArrayBuffer outside the JavaScript) listed by dist/vfs-files.mjs. worker/vfs.mjs serves them as node:fs.
// Keeping data out of JavaScript avoids holding multiple copies in memory during startup.
import {build} from 'esbuild';
import {readdirSync,readFileSync,writeFileSync,mkdirSync,statSync,rmSync,copyFileSync,existsSync,cpSync} from 'node:fs';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {externalizeUnitRates} from './unit-rate-shards.mjs';
import {EXAM_WORK,MEDIA_DATA} from '../build/sources.mjs';
import {repoFiles} from '../build/repo-files.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const dist=join(root,'dist');rmSync(dist,{recursive:true,force:true});mkdirSync(join(dist,'vfs'),{recursive:true});
const entries=[];let bytes=0;
// data/, assets/, and prompts/ are bundled via build/repo-files.mjs (shared with rebundle).
for(const [path,buf] of repoFiles(root)){const n=entries.length;writeFileSync(join(dist,'vfs',`${n}.bin`),buf);bytes+=buf.length;entries.push([path,n])}
// External media/solution data directory (AI solutions, figures, trends).
// Full solutions and figure SVGs are stored in D1 (worker/upload-blobs.mjs); here only lightweight indexes are bundled.
const EXAM_DATA=MEDIA_DATA;
const WORK=EXAM_WORK;
const EXTRA_SOL=process.env.BOT_EXTRA_SOLUTIONS||join(WORK,'solutions'),EXTRA_FIG=process.env.BOT_EXTRA_FIGURES||join(WORK,'figures');
{
  const addAs=(file,path)=>{const n=entries.length;let buf=readFileSync(file);try{buf=Buffer.from(JSON.stringify(JSON.parse(buf.toString('utf8'))))}catch{}writeFileSync(join(dist,'vfs',`${n}.bin`),buf);bytes+=buf.length;entries.push([path,n])};
  const tdir=join(EXAM_DATA,'exam-trends');
  if(existsSync(tdir))for(const f of readdirSync(tdir))if(f.endsWith('.json'))addAs(join(tdir,f),`/bundle/exam-trends/${f}`);
  const fdir=join(EXAM_DATA,'exam-figures');
  const figIdx=new Map();for(const d of [fdir,EXTRA_FIG]){let names=[];try{names=readdirSync(d)}catch{}for(const f of names)if(f.endsWith('.json')&&!f.startsWith('figures-'))figIdx.set(f,join(d,f))}
  for(const [f,p] of figIdx)addAs(p,`/bundle/exam-figures/${f}`);
  const index={};
  const light=(s,variant)=>{const o={variant:variant||null,file:null,mtime:0};for(const [k,v] of Object.entries(s))if(v===null||typeof v!=='object')o[k]=v;return o};
  const scan=(dir,alt)=>{let names=[];try{names=readdirSync(dir)}catch{return}
    for(const f of names){if(!f.endsWith('.json')||f.startsWith('batch'))continue;let s;try{s=JSON.parse(readFileSync(join(dir,f),'utf8'))}catch{continue}
      if(!s.completedAt||!s.problems?.length)continue;index[alt?s.sourceId+'#alt':s.sourceId]=light(s,alt?'alt':null)}};
  scan(join(root,'data','exams','solutions'),false);scan(join(EXAM_DATA,'exam-solutions'),false);scan(join(EXAM_DATA,'exam-solutions','alt'),true);scan(EXTRA_SOL,false);
  for(const k of Object.keys(index))if(k.endsWith('#alt')){const main=index[k.slice(0,-4)];if(!main)delete index[k]}
  const buf=Buffer.from(JSON.stringify(index));const n=entries.length;writeFileSync(join(dist,'vfs',`${n}.bin`),buf);bytes+=buf.length;
  entries.push(['/bundle/snapshot/solutions.json',n]);
  console.log(`solutions index: ${Object.keys(index).length} editions`);
}
// Study media and images: Workers static assets, served at /bot/assets/study/... without invoking the Worker.
// Each static asset must stay under 25 MiB.
{
  const src=process.env.BOT_STUDY_AUDIO||join(EXAM_DATA,'study-audio');
  const out=join(dist,'static','bot','assets','study');let n=0,size=0;
  const copy=(from,to)=>{mkdirSync(to,{recursive:true});for(const name of readdirSync(from)){const f=join(from,name),t=join(to,name);
    if(statSync(f).isDirectory())copy(f,t);else if(/\.(m4a|mp4|jpg)$/.test(name)){copyFileSync(f,t);n++;size+=statSync(f).size}}};
  // Same folder names linked by features/courses/assets.mjs (study/<two-letter code>/...).
  if(existsSync(src))for(const d of readdirSync(src))if(/^([a-z]{2})$/.test(d)&&statSync(join(src,d)).isDirectory())copy(join(src,d),join(out,d));
  console.log(`static study files: ${n}, ${(size/1048576).toFixed(0)} MB`);
  // Provided papers (exam-media/provided/p_<hash>.pdf ...) and cached exam images:
  // served at /bot/media/..., looked up by /bot/img/<id> (worker/index.mjs).
  const media=join(EXAM_DATA,'exam-media'),mout=join(dist,'static','bot','media');let m=0;
  mkdirSync(join(mout,'provided'),{recursive:true});
  if(existsSync(join(media,'provided')))for(const f of readdirSync(join(media,'provided')))if(/^p_[0-9a-f]{12}\.(pdf|jpe?g|png)$/.test(f)){copyFileSync(join(media,'provided',f),join(mout,'provided',f));m++}
  if(existsSync(media))for(const f of readdirSync(media))if(/^[\w-]{10,}\.(jpg|png)$/.test(f)){copyFileSync(join(media,f),join(mout,f));m++}
  const noteFile=join(root,'data','exams','user-provided-exam-notes-v1.json');
  if(existsSync(noteFile))for(const item of JSON.parse(readFileSync(noteFile,'utf8')).items||[]){
    if(item.restricted)continue;
    if(!/^p_[0-9a-f]{12}\.pdf$/.test(item.file||'')||item.file!==item.sourceId+'.pdf')throw Error('Invalid provided-note PDF filename');
    const from=join(root,'data/exams/provided-pdfs',item.file);
    if(!existsSync(from))throw Error('Provided-note PDF missing: '+item.file);
    copyFileSync(from,join(mout,'provided',item.file));m++;
  }
  console.log(`static media files: ${m}`);
  // Static images served via /bot/img/dropbox:<file id> when sending paper previews over LINE.
  const log=join(EXAM_WORK,'source-files.jsonl');
  try{
    const links=JSON.parse(readFileSync(join(root,'data','exams','source-links-v1.json'),'utf8'));const idOf=new Map();
    for(const p of [...links.pages,...(links.unmatched||[])])for(const i of p.items||[])if(String(i.sourceId).startsWith('dropbox:'))idOf.set(i.url,i.sourceId.slice(8));
    const dout=join(mout,'dropbox');mkdirSync(dout,{recursive:true});let n=0;
    for(const line of readFileSync(log,'utf8').split('\n')){if(!line.trim())continue;let r;try{r=JSON.parse(line)}catch{continue}const id=r.ok&&idOf.get(r.url);
      if(id&&/^[\w-]+$/.test(id)&&/\.(jpe?g|png)$/i.test(r.file)){copyFileSync(join(EXAM_WORK,'files',r.file),join(dout,id+r.file.slice(r.file.lastIndexOf('.')).toLowerCase()));n++}}
    console.log(`static dropbox photos: ${n}`);
    // Source files under /bot/media/src/<file>, served as static assets (files over 25 MiB stay external links).
    // Mapped by features/exams/hosted.mjs from sourceId or external file id.
    const files=join(EXAM_WORK,'files');const onDisk=new Map();for(const f of readdirSync(files))if(/^[\w-]+\.(?:pdf|jpe?g|png|webp|txt|zip|docx?|xlsx?|pptx?|rtf|mp3|m4a|mp4)$/i.test(f))onDisk.set(f.replace(/\.[^.]+$/,''),f);
    const driveOf=u=>String(u||'').match(/\/file\/d\/([\w-]+)/)?.[1];
    const want=new Map();const add=(url,key)=>{if(!url||!key)return;const sid=driveOf(url)||'x_'+createHash('sha1').update(url).digest('hex').slice(0,16);if(!want.has(key))want.set(key,sid)};
    for(const p of [...links.pages,...(links.unmatched||[])])for(const i of p.items||[])add(i.url,String(i.sourceId||driveOf(i.url)||''));
    for(const f of ['past-exams-web-v2.json','archive-links-v1.json']){const fp=join(root,'data','exams',f);if(existsSync(fp))for(const m of readFileSync(fp,'utf8').matchAll(/https:\/\/drive\.google\.com\/file\/d\/([\w-]{20,})/g))add(m[0],m[1])}
    const webEx=join(root,'data','exams','web-exams-v1.json');if(existsSync(webEx))for(const item of JSON.parse(readFileSync(webEx,'utf8')).items||[])add(item.url,item.sourceId);
    const {canonicalFile,applyHostedExactDuplicates,exactDuplicateStats}=await import(new URL('../features/exams/exact-duplicates.mjs',import.meta.url));
    const stem=f=>String(f||'').split(/[\\/]/).pop().replace(/\.[^.]+$/,'');
    const sout=join(mout,'src');mkdirSync(sout,{recursive:true});const map={};let sn=0,big=0;const copied=new Set();
    for(const [key,sid] of want){
      // Pick the verified representative file when it is present locally. If only a member copy is available,
      // serve that one file for every alias; the original source files on disk are never removed.
      const representative=canonicalFile(key)||canonicalFile(sid)||sid;
      const canonicalName=onDisk.get(stem(representative))||onDisk.get(stem(canonicalFile(onDisk.get(sid)||sid)));
      const f=canonicalName||onDisk.get(sid);if(!f)continue;
      const from=join(files,f);const size=statSync(from).size;
      if(size>25*1024*1024-1024){big++;continue}
      if(!copied.has(f)){copyFileSync(from,join(sout,f));copied.add(f);sn++}
      map[key]='media/src/'+f
    }
    // Hosted map read by features/exams/hosted.mjs. Dropbox photos keep the /img/ route for LINE image messages.
    for(const f of readdirSync(dout))map['dropbox:'+f.replace(/\.[^.]+$/,'')]='img/dropbox:'+f.replace(/\.[^.]+$/,'');
    const hostedMap=applyHostedExactDuplicates(map);
    // Optional pre-converted static HTML notes under /bot/notes/<id>/ replace their source PDFs.
    const notesSite=join(EXAM_WORK,'convert','site');
    if(existsSync(join(notesSite,'index.json'))){
      const notes=JSON.parse(readFileSync(join(notesSite,'index.json'),'utf8'));const to=new Map();
      for(const [id,v] of Object.entries(notes)){to.set('media/src/'+v.file,'notes/'+id+'/');rmSync(join(sout,v.file),{force:true})}
      for(const [k,v] of Object.entries(hostedMap))if(to.has(v))hostedMap[k]=to.get(v);
      for(const id of Object.keys(notes))hostedMap[id]='notes/'+id+'/';
      cpSync(notesSite,join(dist,'static','bot','notes'),{recursive:true,filter:s=>!s.endsWith('index.json')});
      console.log(`notes pages: ${Object.keys(notes).length} (their PDFs are not served)`);
    }
    const aliased=Object.keys(hostedMap).filter(k=>map[k]&&map[k]!==hostedMap[k]).length;
    const hb=Buffer.from(JSON.stringify({map:hostedMap}));const hn=entries.length;writeFileSync(join(dist,'vfs',`${hn}.bin`),hb);entries.push(['/bundle/built/hosted-media.json',hn]);
    console.log(`static source files: ${sn} unique (over 25MiB, left as links: ${big}; exact-duplicate aliases: ${aliased}/${exactDuplicateStats.files} members)`);
  }catch(e){if(existsSync(log))throw e;console.log('static dropbox photos: none ('+e.message+')')}
}
// Build the course store once at build time and encode shared sub-objects into a compact snapshot.
{
  const {loadStore}=await import(new URL('../features/courses/store.mjs',import.meta.url));
  const {encode}=await import(new URL('./snapshot.mjs',import.meta.url));
  const store=loadStore();
  // Large exam group indexes live in individual VFS modules. This keeps them
  // out of startup-time snapshot decoding; a request reads only its own group.
  if(store.examBuckets?.size){
    const paths=new Map();let groupNo=0;
    for(const [key,buckets] of store.examBuckets){
      const path=`/bundle/exam-buckets/${groupNo}.json`,payload={buckets:[...buckets],teacherNames:store.examBucketTeacherNames?.get(key)||[]};
      const bytesForGroup=Buffer.from(JSON.stringify(payload)),fileNo=entries.length;
      writeFileSync(join(dist,'vfs',`${fileNo}.bin`),bytesForGroup);bytes+=bytesForGroup.length;entries.push([path,fileNo]);paths.set(key,path);groupNo++;
    }
    store.examBucketFiles=paths;delete store.examBuckets;delete store.examBucketTeacherNames;
  }
  externalizeUnitRates(store,(path,payload)=>{
    const part=Buffer.from(payload),fileNo=entries.length;
    writeFileSync(join(dist,'vfs',`${fileNo}.bin`),part);bytes+=part.length;entries.push([path,fileNo]);
  });
  const buf=Buffer.from(encode(store));
  const n=entries.length;writeFileSync(join(dist,'vfs',`${n}.bin`),buf);bytes+=buf.length;
  entries.push(['/bundle/snapshot/store.json',n]);
}
writeFileSync(join(dist,'vfs-files.mjs'),
  entries.map(([,n])=>`import f${n} from './vfs/${n}.bin';`).join('\n')+
  '\nexport default new Map(['+entries.map(([p,n])=>`[${JSON.stringify(p)},f${n}]`).join(',')+']);\n');
console.log(`vfs: ${entries.length} files, ${(bytes/1048576).toFixed(1)} MB as Data modules`);

const inApp=p=>p.includes(join(root,'features'));
const shims={
  name:'worker-shims',
  setup(b){
    b.onResolve({filter:/^node:fs(\/promises)?$/},()=>({path:join(root,'worker','vfs.mjs')}));
    b.onResolve({filter:/(^|\/)render\.mjs$/},a=>inApp(a.importer)?{path:join(root,'worker','render-stub.mjs')}:undefined);
    b.onResolve({filter:/\.bin$/},a=>({path:a.path,external:true}));
    b.onResolve({filter:/(^|\/)store\.mjs$/},a=>inApp(a.importer)&&!a.importer.endsWith('store-snapshot.mjs')&&a.path.startsWith('.')?{path:join(root,'worker','store-snapshot.mjs')}:undefined);
  }
};
await build({
  entryPoints:[join(root,'worker','index.mjs')],outfile:join(dist,'worker.mjs'),bundle:true,format:'esm',platform:'neutral',
  mainFields:['module','main'],external:['node:*'],plugins:[shims],minify:true,
  define:{'import.meta.url':'"file:///bundle/worker/index.mjs"'},logLevel:'error',
});
console.log(`worker.mjs: ${(statSync(join(dist,'worker.mjs')).size/1048576).toFixed(2)} MB`);
