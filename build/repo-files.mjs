// Selects repository files (data/, assets/, prompts/) to bundle into the Worker VFS.
import {readdirSync,readFileSync,statSync,existsSync} from 'node:fs';
import {join,relative} from 'node:path';

// Files excluded from the runtime VFS bundle (consumed only at build time or stored in D1/static assets).
export const SKIP=new Set(['data/MANIFEST.json','data/sources.json','data/README.md','data/sources.json.example']);
export const SKIP_DIRS=['data/checks/','data/exams/provided-pdfs/','data/exams/solutions/'];
const UNIT_RATES=/^data\/courses\/unit-rates-\d{4}\.json$/;
export const REPO_DIRS=['data','assets','prompts'];
export const isRepoPath=p=>REPO_DIRS.some(d=>p.startsWith('/bundle/'+d+'/'));

export function repoFiles(root){
  const out=[];
  const walk=dir=>{
    if(!existsSync(dir))return;
    for(const name of readdirSync(dir).sort()){
      const f=join(dir,name);
      if(statSync(f).isDirectory()){walk(f);continue}
      const rel=relative(root,f).replace(/\\/g,'/');
      if(SKIP.has(rel)||SKIP_DIRS.some(d=>rel.startsWith(d))||UNIT_RATES.test(rel))continue;
      let buf=readFileSync(f);
      if(rel.endsWith('.json'))try{buf=Buffer.from(JSON.stringify(JSON.parse(buf.toString('utf8'))))}catch{}
      out.push(['/bundle/'+rel,buf]);
    }
  };
  for(const d of REPO_DIRS)walk(join(root,d));
  return out;
}
