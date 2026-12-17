// Community Wiki + Public Board + LIFF ID-token auth + UUID v4 moderation support.
// Flat wiki typography, strict CSP (style-src 'self'), coarsened timestamps.
import {groupTraitLine} from '../features/courses/traits.mjs';
import {moderatePost,addedText,moderationMessage} from '../features/care/moderate.mjs';
import {moderateAi} from '../features/chat/semantic.mjs';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {hash16} from '../shared/hash.mjs';
import {hasReviewed,logOps} from '../platform/d1/logs.mjs';
import {examCollection} from '../features/exams/exam-collection.mjs';
import {WIKI_LOGO_B64} from './wiki-logo.mjs';

const PLACES=['北','南','東','西','森','海','空','星','丘','川','湖','風','雲','月','花','雪','虹','港','岬','峰'];
const ANIMALS=['狸','梟','狐','鹿','鶴','鷺','亀','鯉','雀','燕','鷹','鳶','兎','猿','熊','狼','蛙','蛍','蝉','鴨'];
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
const stripEmptyParens=s=>String(s||'').replace(/[（(]\s*[）)]/g,'').replace(/\s+/g,' ').trim();
const cleanTeacher=s=>{const t=stripEmptyParens(s).replace(/(?:先生|教授)+$/,'').trim();return t?`${t}先生`:''};

export function handleForId(id,salt='sample-handle-salt:'){
  const h=createHash('sha256').update(String(salt)+String(id)).digest();
  return `${PLACES[h[0]%PLACES.length]}の${ANIMALS[h[1]%ANIMALS.length]}`;
}
export function formatMemberTag(memberNo){
  const n=Number(memberNo);
  if(!Number.isFinite(n)||n<=0)return '#0';
  return n<100?`#${String(n).padStart(3,'0')}`:`#${n}`;
}
export function formatUserHandle(memberNo,displayName='名無し',isAdmin=0){
  const n=Number(memberNo);
  const clean=String(displayName||'').trim();
  if(n===0||isAdmin){
    const name=!clean||clean==='名無し'?'システム':clean;
    return `${name} #0・運営`;
  }
  const tag=formatMemberTag(n);
  if(!clean||clean==='名無し')return `名無しの学生 ${tag}`;
  return `${clean} ${tag}`;
}
export function coarseTime(ts,now=Date.now()){
  const d=Math.max(0,now-Number(ts||0));
  if(d<86400000)return '今日';
  if(d<7*86400000)return '今週';
  if(d<30*86400000)return '今月';
  const dt=new Date(Number(ts||now)+9*3600000);
  return `${dt.getUTCFullYear()}/${String(dt.getUTCMonth()+1).padStart(2,'0')}`;
}
export function renderWikiArticle(raw,{editHref='#edit'}={}){
  const blocks=String(raw||'').replace(/\r\n/g,'\n').split(/\n{2,}/).map(b=>b.trim()).filter(Boolean);
  if(!blocks.length)return '<p class="muted">まだ内容がありません。</p>';
  const linkCites=s=>esc(s).replace(/\[(\d+)\]/g,'<sup class="cite"><a href="#ref-$1">[$1]</a></sup>');
  const out=[];
  for(const block of blocks){
    const lines=block.split('\n').map(l=>l.trim()).filter(Boolean);
    let i=0;
    const hm=lines[0]?.match(/^【(.+?)】$/);
    if(hm){
      out.push(`<h2 class="wiki-h2"><span>${esc(hm[1])}</span><a class="edit-sec" href="${esc(editHref)}">[編集]</a></h2>`);
      i=1;
    }
    const rest=lines.slice(i);
    if(!rest.length)continue;
    if(rest.every(l=>/^[・\-•*]/.test(l))){
      out.push('<ul class="wiki-ul">'+rest.map(l=>`<li>${linkCites(l.replace(/^[・\-•*]\s*/,''))}</li>`).join('')+'</ul>');
    }else{
      out.push(rest.map(l=>`<p class="wiki-p">${linkCites(l)}</p>`).join(''));
    }
  }
  return out.join('');
}
function getCookie(req,name){
  const raw=req.headers.get('cookie')||'';
  for(const part of raw.split(';')){
    const [k,...v]=part.trim().split('=');
    if(k===name)return decodeURIComponent(v.join('='));
  }
  return null;
}
const EPHEMERAL_SESSION_SECRET=randomBytes(32).toString('hex');
function sessionSecret(env){return String(env?.WIKI_SESSION_SECRET||'').trim()||EPHEMERAL_SESSION_SECRET}
function signId(id,secret){return createHmac('sha256',secret).update(String(id)).digest('hex').slice(0,32)}
function constEq(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0}
function verifySignedCookie(raw,secret){
  if(!raw||!raw.includes('.'))return null;
  const idx=raw.lastIndexOf('.');
  const id=raw.slice(0,idx),mac=raw.slice(idx+1);
  if(!/^[A-Za-z0-9_:-]{16,64}$/.test(id)||!/^[0-9a-f]{32}$/.test(mac))return null;
  return constEq(signId(id,secret),mac)?id:null;
}
function identityFrom(req,env){
  const secret=sessionSecret(env);
  const salt=String(env?.WIKI_HANDLE_SALT||'').trim()||secret;
  let id=verifySignedCookie(getCookie(req,'kw_id'),secret),isNew=false;
  if(!id){id=randomBytes(16).toString('hex');isNew=true}
  const voterHash=createHmac('sha256',salt).update('vote:'+id).digest('hex').slice(0,24);
  return {id,isNew,handle:handleForId(id,salt),voterHash};
}
function cookieHeader(id,env){
  const signed=`${id}.${signId(id,sessionSecret(env))}`;
  return `kw_id=${encodeURIComponent(signed)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax; Secure`;
}

const WIKI_CSS_VER='1';
const WIKI_CSS=`:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#FFFFFF;color:#202122;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Yu Gothic UI","Noto Sans JP",sans-serif;font-size:15px;line-height:1.75;-webkit-font-smoothing:antialiased}main{max-width:740px;margin:0 auto;padding:8px 16px 56px;background:#FFFFFF}a{color:#0645AD;text-decoration:none}a:hover{text-decoration:underline}
.site-head{padding:8px 0 10px;border-bottom:1px solid #A2A9B1;margin-bottom:8px}
.brand{display:flex;align-items:center;gap:10px;color:#000000;text-decoration:none}.brand:hover{text-decoration:none}
.brand-logo{display:block;width:38px;height:38px;object-fit:contain;flex:0 0 38px}
.brand-text{display:flex;flex-direction:column;line-height:1.2}
.brand-text strong{font-family:"Hiragino Mincho ProN","Yu Mincho",Georgia,serif;font-size:21px;font-weight:700;letter-spacing:.03em;color:#000000}
.brand-sub{font-size:11px;color:#54595D;margin-top:2px}
.topbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:4px 0 8px;border-bottom:1px solid #EAECF0;margin-bottom:10px;font-size:12.5px;color:#54595D}
.topbar strong{color:#202122}.topbar summary{list-style:none;cursor:pointer;color:#0645AD}.topbar summary::-webkit-details-marker{display:none}
.crumb{font-size:12px;color:#54595D;margin:0 0 6px;display:flex;gap:8px;flex-wrap:wrap}
h1.page-title{font-family:"Hiragino Mincho ProN","Yu Mincho",Georgia,serif;font-size:24px;font-weight:500;margin:0 0 4px;padding-bottom:6px;border-bottom:1px solid #A2A9B1;line-height:1.3;color:#000000}
.subline{font-size:12.5px;color:#54595D;margin:4px 0 8px}
.tabs{display:flex;align-items:center;gap:10px;border-bottom:1px solid #A2A9B1;margin:8px 0 12px;font-size:13.5px}
.tab-sep{color:#A2A9B1;font-size:12px;user-select:none}
.tab{padding:6px 4px;color:#0645AD;border-bottom:2px solid transparent;margin-bottom:-1px}.tab.active{color:#000000;font-weight:600;border-bottom-color:#0645AD}
.wiki-h2{display:flex;justify-content:space-between;align-items:baseline;font-family:"Hiragino Mincho ProN","Yu Mincho",Georgia,serif;font-size:18px;font-weight:600;margin:18px 0 8px;padding-bottom:4px;border-bottom:1px solid #A2A9B1;color:#000000}
.edit-sec{font-family:sans-serif;font-size:12.5px;font-weight:400;color:#0645AD;margin-left:8px;white-space:nowrap}
.wiki-p{margin:0 0 10px;word-break:break-word}.wiki-ul{margin:4px 0 12px;padding-left:20px}.wiki-ul li{margin:4px 0}
.cite{font-size:11px;margin-left:2px}
.ref-list{font-size:12.5px;color:#54595D;padding-left:20px;margin:6px 0 16px}.ref-list li{margin:4px 0}
.rate-row{display:flex;align-items:center;gap:5px;flex-wrap:nowrap;overflow-x:auto;margin:8px 0 14px;padding:7px 0;border-top:1px solid #EAECF0;border-bottom:1px solid #EAECF0;font-size:12.5px}
.rate-label{white-space:nowrap;color:#54595D;margin-right:2px}
.rate-btn{appearance:none;cursor:pointer;padding:3px 8px;border:1px solid #A2A9B1;background:#F8F9FA;color:#202122;border-radius:2px;font-size:12.5px;white-space:nowrap}.rate-btn.active{background:#0645AD;border-color:#0645AD;color:#FFFFFF;font-weight:600}
.edit-fold{margin:14px 0;padding-top:8px;border-top:1px solid #EAECF0}
.edit-fold>summary{cursor:pointer;color:#0645AD;font-size:14px;font-weight:600;padding:4px 0}
textarea,input[type=text],input[type=url],select{display:block;width:100%;padding:9px 10px;border:1px solid #A2A9B1;border-radius:2px;background:#FFFFFF;color:#202122;font-family:inherit;font-size:15px;line-height:1.6}
textarea{min-height:170px;resize:vertical}
textarea:focus,input:focus,select:focus{outline:2px solid #3366CC;border-color:#3366CC}
.name-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:10px 0 8px;font-size:13px;color:#54595D}
.name-row input[type=text]{display:inline-block;width:180px;padding:4px 8px;font-size:13.5px}
.btn{appearance:none;cursor:pointer;border:1px solid #A2A9B1;background:#F8F9FA;color:#202122;border-radius:2px;padding:7px 14px;font-size:14px;font-weight:600}
.btn-primary{background:#3366CC;border-color:#3366CC;color:#FFFFFF}
.btn-sm{padding:3px 8px;font-size:12px;margin-top:4px}
.inline-form{display:flex;gap:6px;margin-top:6px}.inline-form input[type=text]{width:170px;padding:4px 8px;font-size:13px}
.field{margin:0 0 8px}.muted{color:#54595D;font-size:13px}.check-row{display:flex;align-items:center;gap:6px;font-size:13px;color:#54595D;margin:6px 0 10px}
.rev-list{list-style:none;padding:0;margin:6px 0}.rev-list li{padding:8px 0;border-bottom:1px solid #EAECF0;font-size:13px}
.fold summary{cursor:pointer;color:#0645AD;font-size:13.5px;margin:8px 0}
.raku-board{white-space:pre-wrap;word-break:break-word;font-size:16px;line-height:1.75;padding:14px 0;border-bottom:1px solid #EAECF0;min-height:80px}
.notice-box{border:1px solid #A2A9B1;background:#F8F9FA;padding:10px 14px;margin:12px 0 16px}.notice-box h2{margin-top:0;border-bottom:none;font-size:15px}
.log-table{width:100%;border-collapse:collapse;font-size:13px;margin:12px 0}.log-table th,.log-table td{border:1px solid #A2A9B1;padding:6px 8px;text-align:left}.log-table th{background:#F8F9FA}
.field label{display:block;font-size:13px;font-weight:bold;margin:8px 0 4px}.field input[type=text],.field select,.field textarea{width:100%;padding:7px 8px;border:1px solid #A2A9B1;font-size:14px;background:#FFF;color:#202122;box-sizing:border-box}
.site-footer{margin-top:28px;padding-top:12px;border-top:1px solid #A2A9B1;font-size:12px;color:#54595D;display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px}`;

function pageShell(title,bodyHtml,{setCookie,status=200}={}){
  const masthead=`<header class="site-head"><a class="brand" href="/bot/wiki/recent"><img class="brand-logo" src="/bot/wiki/logo.png" alt="W" width="38" height="38"><span class="brand-text"><strong>CourseWiki</strong><span class="brand-sub">誰でも編集できる講義データベース</span></span></a></header>`;
  const html=`<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)} — CourseWiki</title><link rel="stylesheet" href="/bot/wiki/wiki.css?v=${WIKI_CSS_VER}"></head><body><main>${masthead}${bodyHtml}<footer class="site-footer"><span>本サービスは大学の公式サービスではありません。— CourseBot 運営</span><span><a href="/bot/wiki/recent">最近の書き込み</a> ・ <a href="/bot/wiki/rakugaki">落書き板</a> ・ <a href="/bot/wiki/add-request">資料追加申請</a> ・ <a href="/bot/wiki/removal">削除申請</a> ・ <a href="/bot/c/terms">利用規約</a></span></footer></main></body></html>`;
  const headers={'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'self'; style-src 'self'; img-src 'self'; form-action 'self'"};
  if(setCookie)headers['set-cookie']=setCookie;
  return new Response(html,{status,headers});
}
function buildVoicesDraft(course,grp){
  const reps=(grp?grp.courses.flatMap(x=>x.reports||[]):course?.reports||[]).filter(r=>r.summary||r.sourceExcerpt).slice(0,4);
  const refs=[];
  if(reps.length){
    const lines=reps.map((r,idx)=>{
      const n=idx+1;
      const src=r.campus?'外部レビュー':/blog|hatena|note/i.test(r.url||'')?'ブログ':'学生記録';
      const t=cleanTeacher(r.teacher);
      refs.push({n,label:`${src}${t?`（${t}クラス）`:''}${r.year?` ${r.year}年度`:''}`,url:/^https?:\/\//i.test(r.url||'')?r.url:''});
      const txt=stripEmptyParens(String(r.summary||r.sourceExcerpt).slice(0,140));
      return `・${txt}[${n}]`;
    });
    return {
      text:`【みんなの声】\n${lines.join('\n')}`,
      refs
    };
  }
  return {text:'',refs:[]};
}
function buildTrendDraft(course,grp,store){
  const a=course?.examAnalysis||grp?.courses?.map(x=>x.examAnalysis).find(Boolean)||null;
  const lines=[];
  if(a?.summary){
    lines.push(`【出題傾向（PDF自動読取）】\n${stripEmptyParens(a.summary)}`);
    if(a.stablePatterns?.length){
      lines.push('【頻出分野・パターン】\n'+a.stablePatterns.slice(0,5).map(p=>`・${stripEmptyParens(p.claim||p)}`).join('\n'));
    }
    if(a.studyUsefulness)lines.push(`【対策メモ】\n${stripEmptyParens(a.studyUsefulness)}`);
    return lines.join('\n\n');
  }
  // Use the exact same examCollection deduplication as LINE cards so counts match 100%.
  const examsCount=course&&store?examCollection(store,course).items.filter(e=>!e.restricted).length:0;
  return `【出題傾向】\n・収録過去問：${examsCount}件\n・よく出る分野や難易度、先生ごとの傾向をここに書き直せます。`;
}
async function ensureTables(db){
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS wiki_pages(course_key TEXT PRIMARY KEY, course_title TEXT, body TEXT, updated_at INTEGER, editor_count INTEGER, last_handle TEXT, revision_id INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS wiki_revisions(id INTEGER PRIMARY KEY AUTOINCREMENT, course_key TEXT, course_title TEXT, body TEXT, handle TEXT, is_anon INTEGER, created_at INTEGER, reverted_from INTEGER, author_uuid TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS wiki_ratings(course_key TEXT, voter_hash TEXT, stars INTEGER, updated_at INTEGER, PRIMARY KEY(course_key, voter_hash))'),
    db.prepare('CREATE TABLE IF NOT EXISTS wiki_users(user_id TEXT PRIMARY KEY, member_no INTEGER UNIQUE, display_name TEXT, is_admin INTEGER DEFAULT 0, created_at INTEGER, uuid TEXT, banned INTEGER DEFAULT 0, code TEXT, hash16 TEXT)'),
    db.prepare('CREATE TABLE IF NOT EXISTS wiki_submissions(id INTEGER PRIMARY KEY AUTOINCREMENT, course_key TEXT, course_title TEXT, kind TEXT, label TEXT, url TEXT, note TEXT, handle TEXT, status TEXT DEFAULT \'pending\', created_at INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS wiki_rakugaki(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT, author_uuid TEXT, updated_at INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS wiki_rakugaki_log(id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT, author_uuid TEXT, created_at INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS wiki_link_tokens(token TEXT PRIMARY KEY, user_id TEXT, expires_at INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS wiki_contributors(uuid TEXT PRIMARY KEY, name TEXT, updated_at INTEGER, hidden INTEGER DEFAULT 0)'),
    db.prepare('CREATE TABLE IF NOT EXISTS wiki_contributors_log(id INTEGER PRIMARY KEY AUTOINCREMENT, uuid TEXT, name TEXT, created_at INTEGER)'),
    db.prepare("INSERT OR IGNORE INTO wiki_rakugaki(id, body, author_uuid, updated_at) VALUES(1, '（まだ書き込みはありません）', '00000000-0000-4000-8000-000000000000', 0)")
  ]).catch(()=>{});
  // Idempotently add columns if tables pre-existed without them.
  await db.prepare('ALTER TABLE wiki_users ADD COLUMN uuid TEXT').run().catch(()=>{});
  await db.prepare('ALTER TABLE wiki_users ADD COLUMN banned INTEGER DEFAULT 0').run().catch(()=>{});
  await db.prepare('ALTER TABLE wiki_revisions ADD COLUMN author_uuid TEXT').run().catch(()=>{});
}
// Issues a 10-minute one-time link token mapping a real LINE userId to the Wiki session cookie (no raw LINE userId in URLs).
export async function issueWikiLinkToken(db,userId,now=Date.now()){
  if(!db||!userId)return null;
  try{
    await db.prepare('CREATE TABLE IF NOT EXISTS wiki_link_tokens(token TEXT PRIMARY KEY, user_id TEXT, expires_at INTEGER)').run().catch(()=>{});
    const token=randomBytes(12).toString('hex');
    await db.prepare('INSERT INTO wiki_link_tokens(token, user_id, expires_at) VALUES(?,?,?)').bind(token,String(userId),now+600_000).run();
    return token;
  }catch{return null}
}
// Who may write in 協力者: sent the bot a file (D1 inbox), posted a review in LINE (bot-reviews.jsonl), or edited a course page.
// inbox and the review log keep the first 16 hex of sha256(LINE userId); wiki_users.user_id is that userId once the LINE link token was used.
export async function contributorEligible(db,user){
  if(!db||!user)return false;
  try{
    const rev=await db.prepare('SELECT 1 AS ok FROM wiki_revisions WHERE author_uuid=? LIMIT 1').bind(user.uuid).first().catch(()=>null);
    if(rev)return true;
    if(!/^U[0-9a-f]{16,}$/i.test(String(user.user_id||'')))return false;
    const h=hash16(user.user_id);
    const file=await db.prepare("SELECT 1 AS ok FROM inbox WHERE user=? AND type IN ('image','video','audio','file') LIMIT 1").bind(h).first().catch(()=>null);
    if(file)return true;
    return await hasReviewed(db,h).catch(()=>false);
  }catch{return false}
}
export async function getContributorNames(db,limit=30){
  if(!db)return [];
  try{
    const {results}=await db.prepare('SELECT c.name FROM wiki_contributors c LEFT JOIN wiki_users u ON u.uuid=c.uuid WHERE c.hidden=0 AND COALESCE(u.banned,0)=0 ORDER BY c.updated_at ASC LIMIT ?').bind(limit).all();
    return (results||[]).map(r=>String(r.name||'')).filter(Boolean);
  }catch{return []}
}
async function resolveWikiUser(db,userId,now){
  let row=await db.prepare('SELECT user_id, member_no, display_name, is_admin, uuid, banned FROM wiki_users WHERE user_id=?').bind(userId).first().catch(()=>null);
  if(!row){
    const maxRow=await db.prepare('SELECT COALESCE(MAX(member_no), 99) AS mx FROM wiki_users').first().catch(()=>({mx:99}));
    const nextNo=Math.max(100,Number(maxRow?.mx||99)+1);
    const uuid=randomUUID();
    await db.prepare('INSERT OR IGNORE INTO wiki_users(user_id, member_no, display_name, is_admin, created_at, uuid, banned) VALUES(?,?,?,?,?,?,0)').bind(userId,nextNo,'名無し',0,now,uuid).run().catch(()=>{});
    row=await db.prepare('SELECT user_id, member_no, display_name, is_admin, uuid, banned FROM wiki_users WHERE user_id=?').bind(userId).first().catch(()=>null);
    if(!row)row={user_id:userId,member_no:nextNo,display_name:'名無し',is_admin:0,uuid,banned:0};
  }else if(!row.uuid){
    const uuid=randomUUID();
    await db.prepare('UPDATE wiki_users SET uuid=? WHERE user_id=?').bind(uuid,userId).run().catch(()=>{});
    row.uuid=uuid;
  }
  const displayHandle=formatUserHandle(row.member_no,row.display_name,row.is_admin);
  return {...row,displayHandle};
}
export async function getRakugakiBody(db){
  if(!db)return '（まだ書き込みはありません）';
  try{
    await db.prepare('CREATE TABLE IF NOT EXISTS wiki_rakugaki(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT, author_uuid TEXT, updated_at INTEGER)').run().catch(()=>{});
    await db.prepare("INSERT OR IGNORE INTO wiki_rakugaki(id, body, author_uuid, updated_at) VALUES(1, '（まだ書き込みはありません）', '00000000-0000-4000-8000-000000000000', 0)").run().catch(()=>{});
    const row=await db.prepare('SELECT body FROM wiki_rakugaki WHERE id=1').first().catch(()=>null);
    return String(row?.body??'（まだ書き込みはありません）').slice(0,3000);
  }catch{return '（まだ書き込みはありません）'}
}
export async function getWikiMeta(db,courseKey,now=Date.now()){
  if(!db||!courseKey)return null;
  try{
    const page=await db.prepare('SELECT body, last_handle, updated_at, editor_count FROM wiki_pages WHERE course_key=?').bind(courseKey).first().catch(()=>null);
    const rating=await db.prepare('SELECT COUNT(*) AS n, AVG(stars) AS avg FROM wiki_ratings WHERE course_key=?').bind(courseKey).first().catch(()=>({n:0,avg:null}));
    const pend=await db.prepare("SELECT COUNT(*) AS n FROM wiki_submissions WHERE course_key=? AND status='pending'").bind(courseKey).first().catch(()=>({n:0}));
    const ratingCount=Number(rating?.n||0);
    if(!page&&!ratingCount&&!Number(pend?.n||0))return null;
    const rawBody=String(page?.body||'').replace(/^【みんなのメモ】\s*・?まだ書き込みはありません。[^\n]*\n*/,'').trim();
    return {
      hasHumanEdit:Boolean(page?.last_handle&&rawBody),
      body:rawBody||null,
      lastHandle:page?.last_handle||null,
      updatedAt:page?.updated_at||null,
      coarseTime:page?.updated_at?coarseTime(page.updated_at,now):null,
      editorCount:Number(page?.editor_count||0),
      ratingCount,
      ratingAvg:ratingCount>0?(Math.round(Number(rating.avg)*10)/10).toFixed(1):null,
      pendingCount:Number(pend?.n||0)
    };
  }catch{return null}
}

export async function handleWikiRequest(request,env,store){
  const url=new URL(request.url);
  const rel=url.pathname.slice('/bot/wiki/'.length);
  if(rel==='wiki.css')return new Response(WIKI_CSS,{status:200,headers:{'content-type':'text/css; charset=utf-8','cache-control':'public, max-age=300','x-content-type-options':'nosniff'}});
  if(rel==='logo.png')return new Response(Uint8Array.from(atob(WIKI_LOGO_B64),c=>c.charCodeAt(0)),{status:200,headers:{'content-type':'image/png','cache-control':'public, max-age=86400','x-content-type-options':'nosniff'}});
  const db=env.DB;
  if(!db)return new Response('DB unavailable',{status:503});
  await ensureTables(db);
  const now=Date.now();

  // LIFF ID-token verification endpoint (POST /bot/wiki/_auth): verifies id_token via LINE, maps sub -> wiki_users (never stores displayName).
  if(request.method==='POST'&&(rel==='_auth'||rel==='_auth/')){
    const body=await request.json().catch(()=>({}));
    const idToken=String(body?.id_token||'').trim();
    const clientId=String(env.LINE_LOGIN_CHANNEL_ID||'').trim();
    if(!clientId)return new Response(JSON.stringify({error:'auth_not_configured'}),{status:503,headers:{'content-type':'application/json'}});
    if(!idToken)return new Response(JSON.stringify({error:'missing_token'}),{status:400,headers:{'content-type':'application/json'}});
    const vf=await fetch('https://api.line.me/oauth2/v2.1/verify',{
      method:'POST',
      headers:{'content-type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({id_token:idToken,client_id:clientId})
    }).catch(()=>null);
    if(!vf||!vf.ok)return new Response(JSON.stringify({error:'invalid_token'}),{status:401,headers:{'content-type':'application/json'}});
    const claims=await vf.json().catch(()=>null);
    const lineUserId=String(claims?.sub||'').trim();
    if(!lineUserId)return new Response(JSON.stringify({error:'no_sub'}),{status:401,headers:{'content-type':'application/json'}});
    const opaqueId='u:'+hash16(lineUserId);
    const u=await resolveWikiUser(db,opaqueId,now);
    return new Response(JSON.stringify({ok:true,handle:u.displayHandle,memberNo:u.member_no}),{
      status:200,
      headers:{'content-type':'application/json','set-cookie':cookieHeader(opaqueId,env)}
    });
  }

  // Exchange one-time link token (?t=...) for signed HttpOnly session cookie, then strip ?t= via 303 redirect.
  if(request.method==='GET'&&url.searchParams.has('t')){
    const tok=String(url.searchParams.get('t')||'').trim();
    const cleanUrl=new URL(url.toString());
    cleanUrl.searchParams.delete('t');
    let claimedCookie=null;
    if(/^[0-9a-f]{16,64}$/.test(tok)){
      const tRow=await db.prepare('SELECT user_id, expires_at FROM wiki_link_tokens WHERE token=?').bind(tok).first().catch(()=>null);
      await db.prepare('DELETE FROM wiki_link_tokens WHERE token=? OR expires_at < ?').bind(tok,now).run().catch(()=>{});
      if(tRow?.user_id&&Number(tRow.expires_at||0)>now){
        const opaqueId='u:'+hash16(tRow.user_id);
        await resolveWikiUser(db,opaqueId,now);
        claimedCookie=cookieHeader(opaqueId,env);
      }
    }
    const headers={location:cleanUrl.toString()};
    if(claimedCookie)headers['set-cookie']=claimedCookie;
    return new Response(null,{status:303,headers});
  }

  const ident=identityFrom(request,env);
  const setCookie=ident.isNew?cookieHeader(ident.id,env):null;
  const user=await resolveWikiUser(db,ident.id,now);

  // Contributors list: users who submitted a file or review may list a display name; hidden flag controlled via DB.
  if(rel==='contributors'||rel==='contributors/'){
    const eligible=await contributorEligible(db,user);
    if(request.method==='POST'){
      if(user.banned)return new Response('投稿が制限されています。',{status:403});
      if(!eligible)return new Response('協力者の欄に書けるのは、ファイルの投稿かレビューをした人だけです。',{status:403});
      const form=await request.formData();
      const name=String(form.get('name')||'').replace(/[\r\n\t]+/g,' ').trim().slice(0,30);
      if(name){
        await db.prepare('INSERT INTO wiki_contributors(uuid, name, updated_at, hidden) VALUES(?,?,?,0) ON CONFLICT(uuid) DO UPDATE SET name=excluded.name, updated_at=excluded.updated_at').bind(user.uuid,name,now).run().catch(()=>{});
        await db.prepare('INSERT INTO wiki_contributors_log(uuid, name, created_at) VALUES(?,?,?)').bind(user.uuid,name,now).run().catch(()=>{});
      }
      const headers={location:`${url.origin}/bot/wiki/contributors`};
      if(setCookie)headers['set-cookie']=setCookie;
      return new Response(null,{status:303,headers});
    }
    const {results:rows}=await db.prepare('SELECT c.name FROM wiki_contributors c LEFT JOIN wiki_users u ON u.uuid=c.uuid WHERE c.hidden=0 AND COALESCE(u.banned,0)=0 ORDER BY c.updated_at ASC').all().catch(()=>({results:[]}));
    const mine=await db.prepare('SELECT name, hidden FROM wiki_contributors WHERE uuid=?').bind(user.uuid).first().catch(()=>null);
    const list=rows.length?`<ul class="wiki-ul">${rows.map(r=>`<li>${esc(r.name)}</li>`).join('')}</ul>`:'<p class="wiki-p muted">まだ名前はありません。</p>';
    const form=user.banned?'<p class="subline">投稿が制限されています。</p>'
      :eligible?`<div class="edit-box"><form method="post" action="/bot/wiki/contributors"><div class="field"><input type="text" name="name" maxlength="30" value="${esc(mine?.name||'')}" placeholder="好きな名前（30字まで）"></div><button type="submit" class="btn btn-primary">この名前で載せる</button></form><p class="subline">書き直すと前の名前と入れ替わります。</p></div>`
      :'<p class="subline">名前を書けるのは、このbotにファイルを送った人か、レビューを投稿した人です。LINEのボタンから開くと本人として扱われます。</p>';
    const body=`<div class="crumb"><a href="/bot/wiki/rakugaki">← 自由記述（落書き板）</a></div>`
      +`<h1 class="page-title">協力者</h1>`
      +`<p class="subline">ファイルの投稿やレビューで協力してくれた人が、好きな名前で載せる欄です（書いた順）。</p>`
      +list+form;
    return pageShell('協力者',body,{setCookie});
  }

  // Public free-for-all Graffiti Board: /bot/wiki/rakugaki (completely separate from course wikis; no name/ID shown, newest-first history + revert, silent UUID->LINE userId logged for BAN).
  if(rel==='rakugaki'||rel==='rakugaki/'||rel==='rakugaki/revert'){
    if(request.method==='POST'&&rel==='rakugaki/revert'){
      if(user.banned)return new Response('投稿が制限されています。',{status:403});
      const form=await request.formData();
      const targetId=Number(form.get('rev')||0);
      if(targetId>0){
        const old=await db.prepare('SELECT body FROM wiki_rakugaki_log WHERE id=?').bind(targetId).first().catch(()=>null);
        if(old?.body!=null){
          const restored=String(old.body).slice(0,3000);
          await db.prepare('INSERT INTO wiki_rakugaki(id, body, author_uuid, updated_at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body, author_uuid=excluded.author_uuid, updated_at=excluded.updated_at').bind(restored,user.uuid,now).run().catch(()=>{});
          await db.prepare('INSERT INTO wiki_rakugaki_log(body, author_uuid, created_at) VALUES(?,?,?)').bind(restored,user.uuid,now).run().catch(()=>{});
        }
      }
      const headers={location:`${url.origin}/bot/wiki/rakugaki`};
      if(setCookie)headers['set-cookie']=setCookie;
      return new Response(null,{status:303,headers});
    }
    if(request.method==='POST'){
      if(user.banned)return new Response('投稿が制限されています。',{status:403});
      const form=await request.formData();
      const text=String(form.get('body')||'').replace(/\r\n/g,'\n').slice(0,3000);
      await db.prepare('INSERT INTO wiki_rakugaki(id, body, author_uuid, updated_at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body, author_uuid=excluded.author_uuid, updated_at=excluded.updated_at').bind(text,user.uuid,now).run().catch(()=>{});
      await db.prepare('INSERT INTO wiki_rakugaki_log(body, author_uuid, created_at) VALUES(?,?,?)').bind(text,user.uuid,now).run().catch(()=>{});
      const headers={location:`${url.origin}/bot/wiki/rakugaki`};
      if(setCookie)headers['set-cookie']=setCookie;
      return new Response(null,{status:303,headers});
    }
    const row=await db.prepare('SELECT body FROM wiki_rakugaki WHERE id=1').first().catch(()=>null);
    const {results:rLogs}=await db.prepare('SELECT id, body, created_at FROM wiki_rakugaki_log ORDER BY id DESC LIMIT 20').all().catch(()=>({results:[]}));
    const boardText=String(row?.body??'（まだ書き込みはありません）').slice(0,3000);
    const histItems=[
      ...rLogs.map(rv=>`<li><span class="muted">版#${rv.id}（${esc(coarseTime(rv.created_at,now))}）</span><br>${esc(String(rv.body||'').slice(0,120))||'（空）'}<form method="post" action="/bot/wiki/rakugaki/revert"><input type="hidden" name="rev" value="${rv.id}"><button type="submit" class="btn btn-sm">この版に戻す</button></form></li>`),
      `<li><span class="muted">初版（初期状態）</span><br>（まだ書き込みはありません）</li>`
    ].join('');
    const body=`<div class="crumb"><a href="/bot/wiki/recent">← 最近の書き込み</a></div>`
      +`<h1 class="page-title">自由記述（落書き板）</h1>`
      +`<p class="subline">科目のwikiとは別の公開スペース（3000字以内）。名前もIDも表示されません。誰でも自由に書き換え・削除できます。</p>`
      +`<div class="raku-board">${esc(boardText)}</div>`
      +`<div class="edit-box"><form method="post" action="/bot/wiki/rakugaki"><div class="field"><textarea name="body" rows="10" maxlength="3000">${esc(boardText)}</textarea></div><button type="submit" class="btn btn-primary">このまま保存する（3000字以内）</button></form></div>`
      +`<h2 class="wiki-h2" id="history"><span>変更履歴一覧（新しい順・${rLogs.length+1}件）</span></h2><ul class="rev-list">${histItems}</ul>`;
    return pageShell('落書き板',body,{setCookie});
  }

  if(request.method==='POST'&&(rel==='_profile'||rel==='_profile/')){
    const form=await request.formData();
    const rawName=String(form.get('display_name')||'').replace(/[\r\n\t]+/g,' ').trim().slice(0,20);
    const nextName=rawName||'名無し';
    await db.prepare('UPDATE wiki_users SET display_name=? WHERE user_id=?').bind(nextName,ident.id).run().catch(()=>{});
    const back=String(form.get('back')||'/bot/wiki/recent');
    const safeBack=back.startsWith('/bot/wiki/')?back:'/bot/wiki/recent';
    const headers={location:`${url.origin}${safeBack}`};
    if(setCookie)headers['set-cookie']=setCookie;
    return new Response(null,{status:303,headers});
  }

  const userBarHtml=(backPath)=>`<div class="topbar"><span>あなた：<strong>${esc(user.displayHandle)}</strong></span><details><summary>名前を変える</summary><form class="inline-form" method="post" action="/bot/wiki/_profile"><input type="hidden" name="back" value="${esc(backPath)}"><input type="text" name="display_name" maxlength="20" value="${esc(user.display_name==='名無し'?'':user.display_name)}" placeholder="空欄で名無しの学生"><button type="submit" class="btn">保存</button></form></details></div>`;

  if(rel==='recent'||rel==='recent/'){
    const monthAgo=now-30*86400000;
    const stats=await db.prepare('SELECT COUNT(*) AS cnt, COUNT(DISTINCT handle) AS people FROM wiki_revisions WHERE created_at>=?').bind(monthAgo).first().catch(()=>({cnt:0,people:0}));
    const totalRow=await db.prepare('SELECT COUNT(*) AS cnt FROM wiki_revisions').first().catch(()=>({cnt:0}));
    const totalEdits=Number(totalRow?.cnt||0);
    let listHtml='<p class="muted">まだ編集が集まり始めた段階です。各講義の「みんなの声」から自由に書き足せます。</p>';
    if(totalEdits>=1){
      const {results}=await db.prepare('SELECT id, course_key, course_title, handle, is_anon, created_at, body FROM wiki_revisions ORDER BY id DESC LIMIT 15').all().catch(()=>({results:[]}));
      listHtml='<ul class="rev-list">'+results.map(r=>{
        const [ck,sec]=String(r.course_key||'').split('::');
        const href=`/bot/wiki/${encodeURIComponent(ck)}/${encodeURIComponent(sec||'みんなの声')}`;
        return `<li><a href="${href}"><strong>${esc(r.course_title||ck)}${sec?`（${esc(sec)}）`:''}</strong></a> — ${esc(r.is_anon?'匿名の修正':r.handle)}（${esc(coarseTime(r.created_at,now))}）<br><span class="muted">${esc(String(r.body||'').slice(0,90))}</span></li>`;
      }).join('')+'</ul>';
    }
    const body=userBarHtml('/bot/wiki/recent')
      +`<h1 class="page-title">最近の書き込み</h1>`
      +`<p class="subline">今月 ${Number(stats?.cnt||0)}件の編集・${Number(stats?.people||0)}人（累計 ${totalEdits}件） ・ このサイトは誰でも書き直せます。本名は残らず、ハンドル名だけが表示されます。</p>`
      +listHtml;
    return pageShell('最近の書き込み',body,{setCookie});
  }

  // --- 窓口1: 資料追加申請フォーム (/bot/wiki/add-request) ---
  if(rel==='add-request'){
    const dueStr=ts=>new Date(ts+9*3600000).toISOString().slice(0,10);
    if(request.method==='POST'){
      const form=await request.formData();
      const courseName=String(form.get('course_name')||'').trim().slice(0,120);
      const category=String(form.get('category')||'過去問').trim().slice(0,40);
      const detail=String(form.get('detail')||'').trim().slice(0,1500);
      const contact=String(form.get('contact')||'').trim().slice(0,120);
      if(courseName&&detail){
        const dueAt=now+7*86400000;
        const ins=await db.prepare('INSERT INTO material_add_requests(course_name,category,detail,contact,status,created_at,due_at,author_uuid) VALUES(?,?,?,?,?,?,?,?)')
          .bind(courseName,category,detail,contact,'受付済',now,dueAt,user.uuid||'').run();
        const reqId=ins?.meta?.last_row_id||'';
        if(env.LINE_DISCORD_WEBHOOK){
          await fetch(env.LINE_DISCORD_WEBHOOK,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'CourseBot 運営',content:`📥 **資料追加申請 #${reqId}**（判断期限: ${dueStr(dueAt)}）\n科目: ${courseName} / 種別: ${category}\n内容: ${detail.slice(0,300)}`,allowed_mentions:{parse:[]}})}).catch(()=>{});
        }
        const okBody=`<div class="crumb"><a href="/bot/wiki/recent">← 最近の書き込み</a></div>`
          +`<h1 class="page-title">資料追加申請を受け付けました</h1>`
          +`<p>申請番号：<strong>#${esc(String(reqId))}</strong>（判断目安：原則7日以内・${esc(dueStr(dueAt))}まで）</p>`
          +`<p>ご協力ありがとうございます。確認のうえデータベースへ反映します。</p>`
          +`<p class="muted">CourseBot 運営</p>`;
        return pageShell('資料追加申請（受付完了）',okBody,{setCookie});
      }
    }
    const body=`<div class="crumb"><a href="/bot/wiki/recent">← 最近の書き込み</a></div>`
      +`<h1 class="page-title">資料追加申請フォーム</h1>`
      +`<p class="subline">本サービスは大学の公式サービスではありません。未収録の過去問・配布資料・公開演習ページ・リンクなどの追加申請を受け付けています（判断は原則7日以内）。</p>`
      +`<form method="post" action="/bot/wiki/add-request">`
      +`<div class="field"><label for="cn">講義名・科目番号（必須）</label><input id="cn" type="text" name="course_name" required maxlength="120" placeholder="例：サンプル講義A（〇〇先生）"></div>`
      +`<div class="field"><label for="cat">種別</label><select id="cat" name="category"><option value="過去問">過去問</option><option value="配布資料・演習問題">配布資料・演習問題</option><option value="公開ページ・リンク">公開ページ・リンク</option><option value="その他">その他</option></select></div>`
      +`<div class="field"><label for="dt">内容・URL・年度など（必須）</label><textarea id="dt" name="detail" rows="5" required maxlength="1500" placeholder="年度・担当教員・公開URL・補足など（著作権に配慮し、教科書本文や非公開原本の無断転載はご遠慮ください）"></textarea></div>`
      +`<div class="field"><label for="ct">連絡先（任意・確認が必要な場合のみ）</label><input id="ct" type="text" name="contact" maxlength="120" placeholder="メールアドレスまたはXアカウント等"></div>`
      +`<button class="btn btn-primary" type="submit">資料追加を申請する</button>`
      +`</form>`
      +`<p class="muted">CourseBot 運営</p>`;
    return pageShell('資料追加申請',body,{setCookie});
  }

  // --- 窓口2: 削除申請フォーム (/bot/wiki/removal) ---
  if(rel==='removal'){
    const dueStr=ts=>new Date(ts+9*3600000).toISOString().slice(0,10);
    if(request.method==='POST'){
      const form=await request.formData();
      const requesterType=form.get('requester_type')==='投稿者本人'?'投稿者本人':'それ以外';
      const target=String(form.get('target')||'').trim().slice(0,200);
      const reason=String(form.get('reason')||'').trim().slice(0,1500);
      const contact=String(form.get('contact')||'').trim().slice(0,120);
      if(target&&reason){
        const dueAt=now+7*86400000;
        // source: web (this form) or line (/削除申請 in LINE, platform/d1/logs.mjs). Before migrations/0001 there is no source column.
        const vals=[requesterType,target,reason,contact,'審査中',now,dueAt,user.uuid||''];
        const ins=await db.prepare("INSERT INTO removal_requests(requester_type,target,reason,contact,status,created_at,due_at,author_uuid,source) VALUES(?,?,?,?,?,?,?,?,'web')").bind(...vals).run()
          .catch(e=>{if(!/no such column/i.test(String(e?.message||e)))throw e;return db.prepare('INSERT INTO removal_requests(requester_type,target,reason,contact,status,created_at,due_at,author_uuid) VALUES(?,?,?,?,?,?,?,?)').bind(...vals).run()});
        const reqId=ins?.meta?.last_row_id||'';
        if(env.LINE_DISCORD_WEBHOOK){
          await fetch(env.LINE_DISCORD_WEBHOOK,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'CourseBot 運営',content:`🚨 **削除申請 #${reqId}**（判断期限: ${dueStr(dueAt)}・原則7日以内）\n区分: ${requesterType}\n対象: ${target}\n理由: ${reason.slice(0,300)}`,allowed_mentions:{parse:[]}})}).catch(()=>{});
        }
        const okBody=`<div class="crumb"><a href="/bot/wiki/recent">← 最近の書き込み</a></div>`
          +`<h1 class="page-title">削除申請を受け付けました</h1>`
          +`<p>申請番号：<strong>#${esc(String(reqId))}</strong>（区分：${esc(requesterType)} ／ 目安期限：<strong>${esc(dueStr(dueAt))}</strong>）</p>`
          +`<p>原則、理由を問わず7日以内に削除します。</p>`
          +`<p class="muted">CourseBot 運営</p>`;
        return pageShell('削除申請（受付完了）',okBody,{setCookie});
      }
    }
    const body=`<div class="crumb"><a href="/bot/wiki/recent">← 最近の書き込み</a></div>`
      +`<h1 class="page-title">削除申請窓口</h1>`
      +`<p><strong>本サービスは大学の公式サービスではありません。</strong></p>`
      +`<section class="notice-box"><h2>対応方針（窓口のご案内）</h2><ul>`
      +`<li>情報流通プラットフォーム対処法（情プラ法）の考え方に準じて対応します。</li>`
      +`<li>利用者による投稿だけでなく、<strong>運営が集めた情報（過去問・資料・リンク・引用等）</strong>の削除申請も受け付けます。</li>`
      +`<li>申請受付から<strong>原則、理由を問わず7日以内に削除します。</strong></li>`
      +`</ul></section>`
      +`<form method="post" action="/bot/wiki/removal">`
      +`<div class="field"><label for="rt">申請者の区分（必須）</label><select id="rt" name="requester_type" required><option value="投稿者本人">投稿者本人</option><option value="それ以外">それ以外</option></select></div>`
      +`<div class="field"><label for="tg">削除対象（講義名・ページURL・該当箇所など・必須）</label><input id="tg" type="text" name="target" required maxlength="200" placeholder="例：〇〇学 20XX年度過去問 / https://bot.example.com/..."></div>`
      +`<div class="field"><label for="rs">削除を求める理由（必須）</label><textarea id="rs" name="reason" rows="5" required maxlength="1500" placeholder="削除を求める理由をご記入ください"></textarea></div>`
      +`<button class="btn btn-primary" type="submit">削除を申請する</button>`
      +`</form>`
      +`<p class="muted">CourseBot 運営</p>`;
    return pageShell('削除申請窓口',body,{setCookie});
  }

  // Reserved path: return 404 so it does not open as a course wiki page.
  if(rel==='removal-log'){const r=await pageShell('見つかりません','<h1 class="page-title">見つかりません</h1><p class="muted">このページはありません。</p>',{setCookie});return new Response(r.body,{status:404,headers:r.headers})}

  const parts=rel.split('/').filter(Boolean).map(p=>decodeURIComponent(p).trim());
  const courseKey=parts[0]||'';
  if(!courseKey)return Response.redirect(url.origin+'/bot/wiki/recent',302);

  const ACTIONS=new Set(['rate','edit','submit','revert']);
  let section='みんなの声',action='';
  if(parts[1]&&ACTIONS.has(parts[1])){action=parts[1]}
  else if(parts[1]){
    section=parts[1]==='傾向'?'傾向':'みんなの声';
    action=parts[2]||'';
  }

  const grp=store.groups?.get?.(courseKey)||null;
  const course=grp?.courses?.[0]||store.byId?.get?.(courseKey)||store.searchableCourses?.find?.(c=>String(c.lectureNo)===courseKey)||null;
  const canonicalKey=course?.baseKey||courseKey;
  const courseTitle=stripEmptyParens(grp?.title||course?.base||course?.name||courseKey);
  const storageKey=section==='傾向'?`${canonicalKey}::傾向`:canonicalKey;
  const voicesPath=`/bot/wiki/${encodeURIComponent(canonicalKey)}/${encodeURIComponent('みんなの声')}`;
  const trendPath=`/bot/wiki/${encodeURIComponent(canonicalKey)}/${encodeURIComponent('傾向')}`;
  const pagePath=section==='傾向'?trendPath:voicesPath;

  if(request.method==='POST'&&action==='rate'){const headers={location:`${url.origin}${voicesPath}`};if(setCookie)headers['set-cookie']=setCookie;return new Response(null,{status:303,headers})}

  if(request.method==='POST'&&action==='edit'){
    if(user.banned)return new Response('投稿が制限されています。',{status:403});
    const form=await request.formData();
    const text=String(form.get('body')||'').replace(/\r\n/g,'\n').trim().slice(0,2000);
    const isAnon=form.get('anon')==='1'?1:0;
    // Inline display-name field above submit button.
    let effectiveHandle=user.displayHandle;
    if(form.has('display_name')){
      const rawName=String(form.get('display_name')||'').replace(/[\r\n\t]+/g,' ').trim().slice(0,20);
      const nextName=rawName||'名無し';
      if(nextName!==user.display_name){
        await db.prepare('UPDATE wiki_users SET display_name=? WHERE user_id=?').bind(nextName,ident.id).run().catch(()=>{});
        effectiveHandle=formatUserHandle(user.member_no,nextName,user.is_admin);
      }
    }
    const handle=isAnon?'匿名の修正':effectiveHandle;
    if(text.length>=2){
      const prevBody=(await db.prepare('SELECT body FROM wiki_pages WHERE course_key=?').bind(storageKey).first().catch(()=>null))?.body||'';
      const verdict=await moderatePost(addedText(prevBody,text),{ai:moderateAi});
      if(!verdict.ok){
        await logOps(db,'moderation',{at:new Date(now).toISOString(),course:storageKey,kind:verdict.kind,reason:verdict.reason||'',author:user.uuid}).catch(()=>{});
        const msg=esc(moderationMessage(verdict));
        return pageShell('公開前の確認',`<p>${msg}</p><p><a href="${pagePath}?edit=1#edit">書き込みに戻る</a></p>`,{setCookie,status:422});
      }
    }
    if(text.length>=2){
      const ins=await db.prepare('INSERT INTO wiki_revisions(course_key,course_title,body,handle,is_anon,created_at,reverted_from,author_uuid) VALUES(?,?,?,?,?,?,NULL,?)').bind(storageKey,courseTitle,text,handle,isAnon,now,user.uuid).run();
      const revId=ins?.meta?.last_row_id||0;
      const cntRow=await db.prepare('SELECT COUNT(DISTINCT handle) AS n FROM wiki_revisions WHERE course_key=?').bind(storageKey).first().catch(()=>({n:1}));
      await db.prepare('INSERT INTO wiki_pages(course_key,course_title,body,updated_at,editor_count,last_handle,revision_id) VALUES(?,?,?,?,?,?,?) ON CONFLICT(course_key) DO UPDATE SET course_title=excluded.course_title,body=excluded.body,updated_at=excluded.updated_at,editor_count=excluded.editor_count,last_handle=excluded.last_handle,revision_id=excluded.revision_id').bind(storageKey,courseTitle,text,now,Number(cntRow?.n||1),handle,revId).run();
    }
    const headers={location:`${url.origin}${pagePath}`};
    if(setCookie)headers['set-cookie']=setCookie;
    return new Response(null,{status:303,headers});
  }

  if(request.method==='POST'&&action==='submit'){
    if(user.banned)return new Response('投稿が制限されています。',{status:403});
    const form=await request.formData();
    const kind=String(form.get('kind')||'過去問').slice(0,20);
    const label=String(form.get('label')||'').replace(/\s+/g,' ').trim().slice(0,100);
    const link=String(form.get('url')||'').trim().slice(0,300);
    const note=String(form.get('note')||'').replace(/\s+/g,' ').trim().slice(0,300);
    const safeLink=/^https?:\/\//i.test(link)?link:'';
    if(label.length>=2||safeLink){
      await db.prepare("INSERT INTO wiki_submissions(course_key,course_title,kind,label,url,note,handle,status,created_at) VALUES(?,?,?,?,?,?,?,'pending',?)").bind(canonicalKey,courseTitle,kind,label||'名称未記入',safeLink,note,user.displayHandle,now).run().catch(()=>{});
    }
    const headers={location:`${url.origin}${voicesPath}#pending`};
    if(setCookie)headers['set-cookie']=setCookie;
    return new Response(null,{status:303,headers});
  }

  if(request.method==='POST'&&action==='revert'){
    if(user.banned)return new Response('投稿が制限されています。',{status:403});
    const form=await request.formData();
    const targetId=Number(form.get('rev')||0);
    if(targetId>0){
      const old=await db.prepare('SELECT body FROM wiki_revisions WHERE id=? AND course_key=?').bind(targetId,storageKey).first().catch(()=>null);
      if(old?.body!=null){
        const ins=await db.prepare('INSERT INTO wiki_revisions(course_key,course_title,body,handle,is_anon,created_at,reverted_from,author_uuid) VALUES(?,?,?,?,?,?,?,?)').bind(storageKey,courseTitle,old.body,user.displayHandle,0,now,targetId,user.uuid).run();
        const revId=ins?.meta?.last_row_id||0;
        const cntRow=await db.prepare('SELECT COUNT(DISTINCT handle) AS n FROM wiki_revisions WHERE course_key=?').bind(storageKey).first().catch(()=>({n:1}));
        await db.prepare('INSERT INTO wiki_pages(course_key,course_title,body,updated_at,editor_count,last_handle,revision_id) VALUES(?,?,?,?,?,?,?) ON CONFLICT(course_key) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at,editor_count=excluded.editor_count,last_handle=excluded.last_handle,revision_id=excluded.revision_id').bind(storageKey,courseTitle,old.body,now,Number(cntRow?.n||1),user.displayHandle,revId).run();
      }
    }
    const headers={location:`${url.origin}${pagePath}`};
    if(setCookie)headers['set-cookie']=setCookie;
    return new Response(null,{status:303,headers});
  }

  // GET /bot/wiki/<courseKey>/(みんなの声|傾向)
  const page=await db.prepare('SELECT body, updated_at, editor_count, last_handle FROM wiki_pages WHERE course_key=?').bind(storageKey).first().catch(()=>null);
  const {results:revs}=await db.prepare('SELECT id, body, handle, is_anon, created_at, reverted_from FROM wiki_revisions WHERE course_key=? ORDER BY id DESC LIMIT 10').bind(storageKey).all().catch(()=>({results:[]}));

  const isTrend=section==='傾向';
  const voicesDraft=buildVoicesDraft(course,grp);
  const initialDraft=isTrend?buildTrendDraft(course,grp,store):voicesDraft.text;
  const activeBody=page?.body||initialDraft;
  const metaLine=page
    ?`最終更新：${page.last_handle||'名無しの学生'}・${coarseTime(page.updated_at,now)}（${page.editor_count||1}人が編集）`
    :'初版：システム #0（自動）';
  const articleHtml=activeBody
    ?renderWikiArticle(activeBody,{editHref:`${pagePath}?edit=1#edit`})
    :`<h2 class="wiki-h2"><span>みんなの声</span><a class="edit-sec" href="${pagePath}?edit=1#edit">[編集]</a></h2><p class="muted">まだ書き込みはありません。</p>`;

  // Wikipedia-style numbered 出典 references (when on みんなの声 and refs exist)
  const refsHtml=!isTrend&&voicesDraft.refs.length
    ?`<h2 class="wiki-h2"><span>出典</span></h2><ol class="ref-list">`+voicesDraft.refs.map(r=>`<li id="ref-${r.n}">${esc(r.label)}${r.url?` — <a href="${esc(r.url)}" target="_blank" rel="noopener">元のページ ↗</a>`:''}</li>`).join('')+'</ol>'
    :'';

  // Always include システム #0（自動） as revision #1 in history!
  const totalRevs=revs.length+1;
  const revItems=[
    ...revs.map(rv=>`<li><strong>${esc(rv.is_anon?'匿名の修正':rv.handle)}</strong>（${esc(coarseTime(rv.created_at,now))}${rv.reverted_from?`・版#${rv.reverted_from}へ戻し`:''}）<br><span class="muted">${esc(String(rv.body||'').slice(0,90))}</span><form method="post" action="${pagePath}/revert"><input type="hidden" name="rev" value="${rv.id}"><button type="submit" class="btn btn-sm">この版に戻す</button></form></li>`),
    `<li><strong>システム #0（自動）</strong>（初版・データベース自動生成）</li>`
  ].join('');

  const tabsHtml=`<div class="tabs"><a class="tab${!isTrend?' active':''}" href="${voicesPath}">みんなの声</a><span class="tab-sep">｜</span><a class="tab${isTrend?' active':''}" href="${trendPath}">出題傾向を直す</a></div>`;

  let ratingHtml='',pendingHtml='';
  if(!isTrend){
    const pendRow=await db.prepare("SELECT COUNT(*) AS n FROM wiki_submissions WHERE course_key=? AND status='pending'").bind(canonicalKey).first().catch(()=>({n:0}));
    const pendingCount=Number(pendRow?.n||0);
    {const g=store?.groups?.get?.(canonicalKey);const tr=g?groupTraitLine(g.courses):'';ratingHtml=tr?`<p class="muted">${esc(tr)}（公式シラバスの評価方法から）</p>`:'';}
    pendingHtml=`<h2 class="wiki-h2" id="pending"><span>持ち込み（未確認：確認待ち ${pendingCount}件）</span></h2><p class="muted">持ち込まれた過去問・資料は、確認後に過去問マップへ反映されます（確認前の一覧には混ざりません）。</p><details class="fold"><summary>過去問・資料を持ち込む</summary><form method="post" action="${voicesPath}/submit"><div class="field"><select name="kind"><option value="過去問">過去問</option><option value="小テスト・課題">小テスト・課題</option><option value="講義ノート・まとめ">講義ノート・まとめ</option></select></div><div class="field"><input type="text" name="label" maxlength="100" required placeholder="例：20XX年度 期末試験（〇〇先生）"></div><div class="field"><input type="url" name="url" maxlength="300" placeholder="共有URL（任意：Google Drive等）"></div><div class="field"><input type="text" name="note" maxlength="300" placeholder="補足メモ（任意）"></div><button type="submit" class="btn btn-primary">確認待ちの棚に送る</button></form></details>`;
  }

  const memberTag=user.member_no===0||user.is_admin?'#0・運営':formatMemberTag(user.member_no);
  const submitLabel=isTrend?'出題傾向を保存する':(page?'この内容で更新する':'みんなの声に書き足す');
  const editPlaceholder=isTrend?'出題の傾向・頻出分野・難易度などを書けます。':'授業の雰囲気、出席の実際、持ち込み、試験対策などを自由に書けます。';

  const openEdit=url.searchParams.get('edit')==='1'?' open':'';
  const body=userBarHtml(pagePath)
    +`<div class="crumb"><a href="/bot/wiki/recent">← 最近の書き込み</a>${course?`<span>・</span><a href="/bot/c/${encodeURIComponent(course.lectureNo||course.id)}">公式データ（修得率・シラバス）</a>`:''}</div>`
    +`<h1 class="page-title">${esc(courseTitle)}</h1>`
    +`<p class="subline">${esc(metaLine)}</p>`
    +tabsHtml
    +ratingHtml
    +articleHtml
    +refsHtml
    +`<details class="edit-fold" id="edit"${openEdit}><summary>[編集] ${esc(isTrend?'出題傾向を直す':'書き足す・直す')}</summary><p class="muted">このページは誰でも書き直せます。本名は残らず、ハンドル名だけが表示されます。</p><form method="post" action="${pagePath}/edit"><div class="field"><textarea name="body" rows="8" maxlength="2000" required placeholder="${esc(editPlaceholder)}">${esc(activeBody)}</textarea></div><div class="name-row"><input type="text" name="display_name" maxlength="20" value="${esc(user.display_name==='名無し'?'':user.display_name)}" placeholder="名無しの学生"><span>${esc(memberTag)} として書き込みます</span></div><label class="check-row"><input type="checkbox" name="anon" value="1"> 名前と番号を出さずに「匿名の修正」として保存</label><button type="submit" class="btn btn-primary">${esc(submitLabel)}</button></form></details>`
    +pendingHtml
    +`<h2 class="wiki-h2" id="history"><span>編集履歴（${totalRevs}件）</span></h2><details class="fold"><summary>履歴を表示・巻き戻し</summary><ul class="rev-list">${revItems}</ul></details>`;
  return pageShell(`${courseTitle} — ${isTrend?'出題傾向':'みんなの声'}`,body,{setCookie});
}
