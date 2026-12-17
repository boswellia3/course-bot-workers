// Uploads large solution JSON and figure SVG blobs to Cloudflare D1 (`blobs` table).
// Usage: node worker/upload-blobs.mjs [--local]
import {readdirSync,readFileSync,writeFileSync,existsSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {MEDIA_DATA} from '../build/sources.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const local=process.argv.includes('--local');
const dbName=process.env.D1_DATABASE_NAME||'course-bot';
const EXAM_DATA=process.env.BOT_EXAM_DATA||MEDIA_DATA;
const PART=24000,BATCH=40;
const esc=s=>"'"+String(s).replace(/'/g,"''")+"'";

const rows=[];
const add=(key,text)=>{
  for(let i=0;i<text.length;i+=PART)rows.push(`(${esc(key)},${i/PART},${esc(text.slice(i,i+PART))})`);
};

const solDir=EXAM_DATA?join(EXAM_DATA,'exam-solutions'):'';
const solFiles=solDir&&existsSync(solDir)?readdirSync(solDir).filter(f=>f.endsWith('.json')).sort():[];
for(const f of solFiles)add(`sol:${f.slice(0,-5)}`,readFileSync(join(solDir,f),'utf8'));
const altDir=solDir?join(solDir,'alt'):'';
if(altDir&&existsSync(altDir))for(const f of readdirSync(altDir).filter(f=>f.endsWith('.json')).sort())add(`sol:${f.slice(0,-5)}#alt`,readFileSync(join(altDir,f),'utf8'));

const figDir=EXAM_DATA?join(EXAM_DATA,'exam-figures'):'';
const figDirs=figDir&&existsSync(figDir)?readdirSync(figDir,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name).sort():[];
let svgs=0;
for(const id of figDirs)for(const f of readdirSync(join(figDir,id)).filter(x=>x.endsWith('.svg')).sort()){
  add(`fig:${id}/${f}`,readFileSync(join(figDir,id,f),'utf8'));svgs++;
}
console.log(`blobs: ${solFiles.length} solutions, ${svgs} figures -> ${rows.length} rows`);

const tmp=join(root,'dist','.blob-sql');
rmSync(tmp,{recursive:true,force:true});mkdirSync(tmp,{recursive:true});
const files=[];
for(let i=0;i<rows.length;i+=BATCH){
  const f=join(tmp,`b${files.length}.sql`);
  writeFileSync(f,'INSERT OR REPLACE INTO blobs(key,part,data) VALUES\n'+rows.slice(i,i+BATCH).join(',\n')+';\n');
  files.push(f);
}
const bin=process.platform==='win32'?'npx.cmd':'npx';
for(const [i,f] of files.entries()){
  execFileSync(bin,['wrangler','d1','execute',dbName,local?'--local':'--remote','-c','worker/wrangler.toml','--file',f,'-y'],{cwd:root,stdio:['ignore','ignore','inherit']});
  if((i+1)%25===0||i===files.length-1)console.log(`  ${i+1}/${files.length}`);
}
rmSync(tmp,{recursive:true,force:true});
