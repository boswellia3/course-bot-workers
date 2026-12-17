// Code-only fast rebuild (dist/worker.mjs). Reuses prebuilt snapshot/index VFS modules in dist/vfs
// instead of re-running the full static asset copy in worker/build.mjs.
// Repository files (data/, assets/, prompts/) are refreshed via build/repo-files.mjs.
// Then deploy with `npx wrangler deploy -c worker/wrangler.toml`.
//   BOT_DIST=<dir> overrides the target dist directory for testing.
import {build} from 'esbuild';
import {existsSync,statSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {repoFiles,isRepoPath} from '../build/repo-files.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const dist=process.env.BOT_DIST||join(root,'dist');
for(const need of ['vfs-files.mjs','vfs'])
  if(!existsSync(join(dist,need)))throw new Error(`${dist}/${need} がない。先に node worker/build.mjs を実行してください。`);

// いまの一覧：[Worker の中の名前, 番号]
const listed=[...readFileSync(join(dist,'vfs-files.mjs'),'utf8').matchAll(/\["([^"]+)",f(\d+)\]/g)].map(m=>[m[1],Number(m[2])]);
const RENAMED={'/bundle/data/hosted-media.json':'/bundle/built/hosted-media.json'};
const kept=[],dropped=[];
for(const [p,n] of listed){const q=RENAMED[p]||p;if(isRepoPath(q))dropped.push(n);else kept.push([q,n])}
for(const [p,n] of kept)if(!existsSync(join(dist,'vfs',`${n}.bin`)))throw new Error(`${p} の dist/vfs/${n}.bin がない。node worker/build.mjs で作り直してください。`);
for(const n of dropped)rmSync(join(dist,'vfs',`${n}.bin`),{force:true});
let next=Math.max(-1,...listed.map(([,n])=>n))+1;
const repo=repoFiles(root).map(([p,buf])=>{const n=next++;writeFileSync(join(dist,'vfs',`${n}.bin`),buf);return [p,n]});
// 並びは build と同じく リポジトリのファイル → build が作ったもの。
const entries=[...repo,...kept];
writeFileSync(join(dist,'vfs-files.mjs'),
  entries.map(([,n])=>`import f${n} from './vfs/${n}.bin';`).join('\n')+
  '\nexport default new Map(['+entries.map(([p,n])=>`[${JSON.stringify(p)},f${n}]`).join(',')+']);\n');

const inApp=p=>p.includes(join(root,'features'));
const shims={
  name:'worker-shims',
  setup(b){
    b.onResolve({filter:/^node:fs(\/promises)?$/},()=>({path:join(root,'worker','vfs.mjs')}));
    b.onResolve({filter:/(^|\/)render\.mjs$/},a=>inApp(a.importer)?{path:join(root,'worker','render-stub.mjs')}:undefined);
    b.onResolve({filter:/\.bin$/},a=>({path:a.path,external:true}));
    // worker/vfs.mjs reads ../dist/vfs-files.mjs; redirect when BOT_DIST is overridden.
    b.onResolve({filter:/(^|\/)vfs-files\.mjs$/},()=>({path:join(dist,'vfs-files.mjs')}));
    b.onResolve({filter:/(^|\/)store\.mjs$/},a=>inApp(a.importer)&&!a.importer.endsWith('store-snapshot.mjs')&&a.path.startsWith('.')?{path:join(root,'worker','store-snapshot.mjs')}:undefined);
  }
};
await build({
  entryPoints:[join(root,'worker','index.mjs')],outfile:join(dist,'worker.mjs'),bundle:true,format:'esm',platform:'neutral',
  mainFields:['module','main'],external:['node:*'],plugins:[shims],minify:true,
  define:{'import.meta.url':'"file:///bundle/worker/index.mjs"'},logLevel:'error',
});
console.log(`リポジトリのファイル ${repo.length} 件を入れ直し、build が作ったもの ${kept.length} 件はそのまま。worker.mjs: ${(statSync(join(dist,'worker.mjs')).size/1048576).toFixed(2)} MB`);
