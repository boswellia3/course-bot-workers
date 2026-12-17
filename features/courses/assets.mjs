// Static assets for the pages (served under /bot/assets/) and an allowlisted image proxy for photographed papers.
// The host's Content-Security-Policy allows only same-origin scripts, styles and images, so nothing may come from a CDN or be inline.
import {assetUrl,dataUrl} from '../../shared/paths.mjs';
import {readFileSync,existsSync,mkdirSync,writeFileSync,statSync} from 'node:fs';
import {join,normalize as pathNormalize} from 'node:path';
const assetRoot=assetUrl('').pathname.replace(/^\/([A-Za-z]:)/,'$1');
const types={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.png':'image/png','.svg':'image/svg+xml'};
// study/<lang>/...: optional study media stored beside solutions (STUDY_AUDIO_DIR).
const studyDir=()=>process.env.STUDY_AUDIO_DIR||(process.env.EXAM_SOLUTIONS_DIR?join(process.env.EXAM_SOLUTIONS_DIR,'..','study-audio'):join(assetRoot,'..','data','study-audio'));
export function asset(relPath){
  const clean=pathNormalize('/'+String(relPath||'')).replace(/^[\\/]+/,'').replace(/\\/g,'/');
  if(clean.includes('..'))return null;
  const fig=clean.match(/^fig\/([\w-]{10,})\/([\w-]+\.svg)$/);
  if(fig){const d=process.env.EXAM_FIGURES_DIR||(process.env.EXAM_SOLUTIONS_DIR?join(process.env.EXAM_SOLUTIONS_DIR,'..','exam-figures'):null);if(!d)return null;const f=join(d,fig[1],fig[2]);if(!existsSync(f)||!statSync(f).isFile())return null;return {body:readFileSync(f),contentType:'image/svg+xml; charset=utf-8',cacheControl:'public, max-age=86400'}}
  const study=clean.match(/^study\/([a-z]{2}\/[\w/-]+\.(m4a|mp4|jpg))$/);
  if(study){const f=join(studyDir(),study[1]);if(!existsSync(f)||!statSync(f).isFile())return null;return {body:readFileSync(f),contentType:{m4a:'audio/mp4',mp4:'video/mp4',jpg:'image/jpeg'}[study[2]],cacheControl:'public, max-age=604800'}}
  const file=join(assetRoot,clean);
  if(!existsSync(file)||!statSync(file).isFile())return null;
  const ext=clean.slice(clean.lastIndexOf('.'));
  if(!types[ext])return null;
  return {body:readFileSync(file),contentType:types[ext],cacheControl:'public, max-age=86400'};
}
const sniff=b=>b[0]===0xFF&&b[1]===0xD8?'image/jpeg':b[0]===0x89&&b[1]===0x50?'image/png':null;
const mediaDir=()=>{const d=process.env.EXAM_MEDIA_DIR||join(process.env.EXAM_SOLUTIONS_DIR||assetRoot,'..','exam-media');try{mkdirSync(d,{recursive:true})}catch{}return d};
// Only Drive ids that appear in the exam archive are fetched; the bytes are cached beside the solutions and must be a JPEG/PNG.
export async function paperImage(store,driveId){
  // r_<sourceId>_<problem>: a typeset page of one problem and its answers, rendered on first request.
  const r=String(driveId||'').match(/^r_([\w-]{10,})_([\w-]{1,8})$/);
  if(r){const {solutionFor}=await import('../exams/exampage.mjs');const sol=solutionFor(r[1]);const pr=sol?.problems.find(x=>String(x.id)===r[2]);if(!pr)return null;const {renderProblem}=await import('../exams/render.mjs');try{const body=await renderProblem(sol,pr,store.byId.get(sol.courseId));return {body,contentType:'image/png',cacheControl:'public, max-age=86400'}}catch(e){console.error('render_failed',r[1],r[2],String(e.message).slice(0,120));return null}}
  // p_<hash>: a provided file (data/exams/provided-exams-v1.json) kept on the media volume; PDFs are served as they are.
  const pv=String(driveId||'').match(/^(p_[0-9a-f]{12})$/);
  if(pv){
    if(store.courses.some(c=>c.exams.some(e=>e.sourceId===pv[1]&&e.relationship==='provided_note'&&!e.restricted))){const f=dataUrl(`exams/provided-pdfs/${pv[1]}.pdf`);if(existsSync(f))return {body:readFileSync(f),contentType:'application/pdf',cacheControl:'public, max-age=604800'}}
    const dir=join(mediaDir(),'provided');for(const ext of ['.pdf','.jpg','.jpeg','.png']){const f=join(dir,pv[1]+ext);if(existsSync(f))return {body:readFileSync(f),contentType:ext==='.pdf'?'application/pdf':ext==='.png'?'image/png':'image/jpeg',cacheControl:'public, max-age=604800'}}return null}
  if(!/^[\w-]{10,}$/.test(String(driveId||'')))return null;
  const known=store.searchableCourses.some(c=>c.exams.some(e=>String(e.url).includes(`/file/d/${driveId}`)));
  if(!known)return null;
  const dir=mediaDir();
  for(const ext of ['.jpg','.png']){const f=join(dir,driveId+ext);if(existsSync(f))return {body:readFileSync(f),contentType:ext==='.jpg'?'image/jpeg':'image/png',cacheControl:'public, max-age=604800'}}
  if(existsSync(join(dir,driveId+'.none')))return null;
  let target=`https://drive.google.com/uc?export=download&id=${driveId}`;
  for(let i=0;i<6;i++){
    const r=await fetch(target,{redirect:'manual',signal:AbortSignal.timeout(15000)}).catch(()=>null);if(!r)return null;
    if([301,302,303,307,308].includes(r.status)){target=new URL(r.headers.get('location'),target).href;await r.body?.cancel();continue}
    if(r.status!==200)return null;
    const buf=Buffer.from(await r.arrayBuffer());
    const mime=sniff(buf);
    if(!mime){const m=buf.toString('utf8').match(/confirm=([\w-]+)/);if(m&&i<5){target=`https://drive.google.com/uc?export=download&id=${driveId}&confirm=${m[1]}`;continue}writeFileSync(join(dir,driveId+'.none'),'');return null}
    if(buf.length>9*1024*1024)return null;
    writeFileSync(join(dir,driveId+(mime==='image/png'?'.png':'.jpg')),buf);
    return {body:buf,contentType:mime,cacheControl:'public, max-age=604800'};
  }
  return null;
}
export const isPhotoLabel=label=>/\.(jpe?g|png)$/i.test(String(label||''));
