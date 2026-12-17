// CourseBot on Cloudflare Workers (free plan).
// Verifies webhook signatures, deduplicates events, responds 200 quickly, and stores state/logs in D1.
import {d1Footprints,footprintKey} from '../features/peers/footprint.mjs';
import {pending,setFile} from './vfs.mjs';
import {hash16} from '../shared/hash.mjs';
import {writeLogs,consentLines} from '../platform/d1/logs.mjs';
import {loadSession,saveSessionIfChanged,loadUserState,saveUserState,claimEvent,claimTap,pruneSeenIfDue,pruneAiSessionsIfDue} from '../platform/d1/state.mjs';
import {d1CourseFacts,loadSharedFacts,makeSharedDbSearch,saveUserSharedFact,loadSharedPace,recordPaceBumps,recordPrediction} from '../platform/d1/shared.mjs';
import {d1Briefs,d1VerdictCache,d1FrontierQuota,d1DeepCache} from '../platform/d1/cache.mjs';
import {buildLineReply,sessions,usage,memory,store,coursePage,examPage,pageAsset,renderNotFound,runBriefJob} from '../features/chat/line-adapter.mjs';
import {loadIndex,needed,fetchSolutions,readBlob} from './solutions.mjs';
import {deliverReply} from './line-delivery.mjs';
import {canonicalFile} from '../features/exams/exact-duplicates.mjs';
import {renderFileLanding,renderTextFileLanding} from '../features/exams/hosted.mjs';
import {guide,ask as aiAsk,go as aiGo,aiPage,respond as aiRespond} from './ai.mjs';
import {aiAskAllowed,aiModelAllowed,RULES_ONLY_LLM,AI_BUSY} from './caps.mjs';
import {withNotice} from './bulk-notice.mjs';
import {fileGuard} from './file-guard.mjs';
import {ensurePerson,tagLinks,accessKind,identify,withPersonCookie,recordAccess} from './people.mjs';
import {saveIncoming,inboxPage} from './inbox.mjs';
import {handleWikiRequest,getWikiMeta,getRakugakiBody,getContributorNames,issueWikiLinkToken} from './wiki.mjs';
import {extractSharedFact} from '../features/chat/semantic.mjs';
import {createDeadline} from '../shared/deadline.mjs';
import {userScope,USER_FACT_TTL} from '../features/peers/shared-scope.mjs';
import {readTimetablePhoto} from '../features/person/timetable-photo.mjs';
import {hasConsent} from '../features/care/consent.mjs';
import {memoOp} from '../features/person/memo.mjs';
import {courseScopeFor} from '../features/courses/course-facts.mjs';
import {subjectOf} from '../features/peers/peers.mjs';
loadIndex();

// Every fetch the bot starts (Discord notices are fire-and-forget) is awaited before the background work ends.
const inflight=new Set();
const realFetch=globalThis.fetch.bind(globalThis);
globalThis.fetch=(...a)=>{const p=realFetch(...a);inflight.add(p);p.finally(()=>inflight.delete(p)).catch(()=>{});return p};

const enc=new TextEncoder();
async function signatureOk(raw,given,secret){
  if(!given||!secret)return false;
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const mac=new Uint8Array(await crypto.subtle.sign('HMAC',key,raw));
  const want=btoa(String.fromCharCode(...mac));
  if(want.length!==given.length)return false;
  let d=0;for(let i=0;i<want.length;i++)d|=want.charCodeAt(i)^given.charCodeAt(i);return d===0;
}
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
const html=(status,body)=>new Response(body,{status,headers:{'content-type':'text/html; charset=utf-8','cache-control':'public, max-age=120','x-content-type-options':'nosniff'}});

async function eventKey(e){
  const id=e.webhookEventId??JSON.stringify([e.type,e.timestamp,e.replyToken,e.message?.id]);
  const h=await crypto.subtle.digest('SHA-256',enc.encode(id));
  return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('');
}

// Consent is read fresh for every event (another copy of the Worker may have recorded it), under a new path so consent.mjs reloads.
let consentReads=0;
async function loadConsent(db){
  const path=`/d1/c${++consentReads}/bot-consent.jsonl`;
  setFile(path,await consentLines(db));
  return path;
}
async function flushWrites(db){
  const items=pending.splice(0);if(!items.length)return;
  // Which table each line goes to: platform/d1/logs.mjs (one row per turn in turns, consents, user_submissions, …).
  await writeLogs(db,items);
}

// The bot keeps one shared context store and one list of pending writes per Worker copy, so replies are built one at a time
// (LINE events and /ai/ask requests can arrive together).
let chain=Promise.resolve();
const exclusive=fn=>{const p=chain.then(fn,fn);chain=p.catch(()=>{});return p};

// /ai/ask (worker/ai.mjs): the same reply as LINE for an AI chat service. The context is kept like a LINE user's, under
// 'ai:<conversation id>'; no terms gate (the guide links the terms), no 「よく使うもの」, logs in their own files.
async function aiRun(env,query,userId,ctx=null,rulesOnly=false){
  const metaOut={};
  const saved=await loadSession(env.DB,userId);
  let messages;
  const turnMemo=new Map();
  const deadline=createDeadline(24000);
  const sharedDbSearch=makeSharedDbSearch(env.DB);
  try{
    for(let attempt=0;attempt<3;attempt++){
      sessions.clear(userId);if(saved)sessions.put(userId,structuredClone(saved));usage.clear(userId);
      const mark=pending.length;needed.clear();
      messages=await buildLineReply(query,{...(rulesOnly?{llm:RULES_ONLY_LLM}:{}),courseFacts:d1CourseFacts(env.DB),userId,consent:false,turnMemo,deadline,metaOut,sharedDbSearch,footprintLookup:k=>d1Footprints(env.DB).lookup(k),briefStore:d1Briefs(env.DB),verdictCache:d1VerdictCache(env.DB),frontierQuota:d1FrontierQuota(env.DB,{bucket:'ai',dailyGlobal:6,dailyPerUser:2,failOpen:false}),conversationPath:'/d1/bot-ai-conversations.jsonl',logPath:'/d1/bot-ai-routes.jsonl'});
      if(!needed.size||attempt===2)break;
      if(!await fetchSolutions(env.DB,needed))break;
      pending.length=mark;
    }
    await saveSessionIfChanged(env.DB,userId,sessions.get(userId),saved);
  }finally{sessions.clear(userId);usage.clear(userId)}
  return messages;
}

let handled=0;
function postbackQuery(e){
  const data=String(e?.postback?.data||'');
  if(data==='open-keyboard')return '\u0001search';
  if(data.startsWith('q:'))return data.slice(2).trim().slice(0,1000);
  if(data.startsWith('confirm:'))return data.slice(0,120);
  return '';
}
async function handleEvent(e,env){
  const token=env.LINE_CHANNEL_ACCESS_TOKEN;
  const userId=e.source?.userId??null;
  const query=e.type==='postback'?postbackQuery(e):e.message?.type==='text'?String(e.message.text).trim().slice(0,1000):'';
  try{
    const {saved,used,savedMem,hashed,fromHash}=await loadUserState(env.DB,userId);
    const verdictCache=d1VerdictCache(env.DB);
    const frontierQuota=d1FrontierQuota(env.DB);
    const [sharedFacts,sharedPace]=await Promise.all([
      loadSharedFacts(env.DB,savedMem,saved?.groupKey||null),
      loadSharedPace(env.DB,savedMem),
    ]);
    const sharedDbSearch=makeSharedDbSearch(env.DB,{savedMem,groupKey:saved?.groupKey||null,rankByScope:true});
    const {lookup:deepCacheLookup,save:deepCacheSave}=d1DeepCache(env.DB);
    // Replies referencing full AI solutions fetch them lazily from D1; turnMemo prevents duplicate model calls.
    let messages,attempts=0,fetched=0;
    const turnMemo=new Map();
    const deadline=createDeadline(24000);
    // A photo from someone who has agreed: if it is a timetable screenshot, it is read and kept in memory
    // (features/person/timetable-photo.mjs); any other photo is stored normally.
    let timetablePhoto=null;
    if(e.message?.type==='image'&&userId&&env.LINE_CHANNEL_ACCESS_TOKEN&&e.message.contentProvider?.type!=='external'){
      try{
        if(hasConsent(userId,await loadConsent(env.DB))){
          const r=await realFetch(`https://api-data.line.me/v2/bot/message/${e.message.id}/content`,{headers:{authorization:`Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}`}});
          if(r.ok){const buf=await r.arrayBuffer();if(buf.byteLength<8e6)timetablePhoto=await readTimetablePhoto(buf,r.headers.get('content-type')||'image/jpeg',{fetchImpl:realFetch})}
        }
      }catch(err){console.error('timetable_photo_failed',String(err?.message||err).slice(0,120))}
    }
    const metaOut={};
    const footprints=d1Footprints(env.DB);
    for(let attempt=0;attempt<3;attempt++){attempts=attempt+1;
      sessions.clear(userId);if(saved)sessions.put(userId,structuredClone(saved));
      usage.clear(userId);if(used)usage.put(userId,structuredClone(used));
      memory.clear(userId);if(savedMem)memory.put(userId,structuredClone(savedMem));
      const mark=pending.length;needed.clear();
      const consentPath=await loadConsent(env.DB);
      messages=await buildLineReply(query,{courseFacts:d1CourseFacts(env.DB),userId,consentPath,timetablePhoto,turnMemo,deadline,metaOut,verdictCache,frontierQuota,sharedFacts,sharedDbSearch,sharedPace,deepCacheLookup,deepCacheSave,wikiLookup:k=>getWikiMeta(env.DB,k),rakugakiLookup:()=>getRakugakiBody(env.DB),contributorsLookup:()=>getContributorNames(env.DB),footprintLookup:k=>footprints.lookup(k,hashed,savedMem?.dept||''),briefStore:d1Briefs(env.DB),conversationPath:'/d1/bot-conversations.jsonl',logPath:'/d1/bot-routes.jsonl'});
      if(!needed.size||attempt===2)break;
      const got=await fetchSolutions(env.DB,needed);fetched+=got;
      if(!got)break;
      pending.length=mark;
    }
    if(['image','video','audio','file'].includes(e.message?.type)&&!(timetablePhoto&&JSON.stringify(messages||[]).includes('時間割として覚えた')))messages=[{type:'text',text:'ファイルを受け取った。'}];
    // Brief ~900ms loading feel on initial text+card DB fetches (never on silent single-card taps).
    const isInitialDbFetch=Array.isArray(messages)&&messages.length>=2&&messages[0]?.type==='text'&&messages[1]?.type==='flex';
    const elapsedMs=e.timestamp?Date.now()-e.timestamp:900;
    if(isInitialDbFetch&&elapsedMs>=0&&elapsedMs<900){await new Promise(res=>setTimeout(res,900-elapsedMs))}
    // Attach a 10-minute one-time token to same-origin /bot/wiki/ URIs so LINE users bind to their Wiki session.
    if(userId&&/^U[0-9a-f]{16,}$/i.test(userId)&&Array.isArray(messages)&&JSON.stringify(messages).includes('/bot/wiki/')){
      const wTok=await issueWikiLinkToken(env.DB,userId);
      const expectedOrigin=(()=>{try{return new URL(env.LINE_PAGE_BASE||process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/').origin}catch{return 'https://bot.example.com'}})();
      if(wTok){
        const attachTok=node=>{
          if(!node||typeof node!=='object')return;
          if(Array.isArray(node)){node.forEach(attachTok);return}
          if(typeof node.uri==='string'&&node.uri.includes('/bot/wiki/')){
            try{const u=new URL(node.uri);if(u.origin===expectedOrigin&&u.pathname.startsWith('/bot/wiki/')){u.searchParams.set('t',wTok);node.uri=u.toString()}}catch{}
          }
          for(const v of Object.values(node))attachTok(v);
        };
        attachTok(messages);
      }
    }
    // Optional hook for per-user link tagging (stubbed in public version).
    if(userId){const person=await ensurePerson(env.DB,userId).catch(()=>null);if(person?.code)messages=tagLinks(messages,person.code)}
    const r=await deliverReply({fetcher:realFetch,token,replyToken:e.replyToken,messages});
    if(r.failure)pending.push({file:'bot-delivery-errors.jsonl',mode:'append',data:JSON.stringify({at:new Date().toISOString(),...r})+'\n'});
    if(!r.ok)console.error('line_reply_failed',r.status);
    // How long the person waited: from LINE's send time to our reply (D1 bot-timing.jsonl), with how often the reply
    // was built and how many solutions came from D1. warm=false: this copy of the Worker had just started.
    const t={at:new Date().toISOString(),waitMs:e.timestamp?Date.now()-e.timestamp:null,attempts,fetched,warm:handled++>0,ok:r.ok,fallback:r.fallback,status:r.status};
    pending.push({file:'bot-timing.jsonl',mode:'append',data:JSON.stringify(t)+'\n'});
    // Snapshot session/memory before releasing exclusive() so post-reply background work NEVER blocks other users!
    const snapSession=userId?structuredClone(sessions.get(userId)||null):null;
    const snapMem=userId?structuredClone(memory.get(userId)||savedMem||null):null;
    const typedPred=metaOut.result?.prediction||null;
    if(userId&&snapSession&&typedPred){
      snapSession.lastPrediction={kind:String(typedPred.kind||'unit'),bookId:typedPred.bookId,value:Number(typedPred.value),at:Date.now()};
      sessions.set(userId,snapSession);
    }
    if(userId){
      await saveUserState(env.DB,userId,{
        session:sessions.get(userId),prevSession:saved,
        usage:usage.get(userId),prevUsage:used,
        memory:memory.get(userId),prevMemory:savedMem,
        fromHash,hashed,
      }).catch(err=>console.error('user_state_save_failed',err?.message));
    }
    // Return post-reply background work to run OUTSIDE exclusive()!
    const postWork=async()=>{
      try{
        if(userId){
          // 1. Typed prediction audit ledger.
          const prevPred=saved?.lastPrediction||null;
          if(prevPred&&Date.now()-(prevPred.at||0)<600000){
            const bareNum=query.match(/^(\d{1,2})$/)?.[1]||null;
            const hit=bareNum?(Number(bareNum)===Number(prevPred.value)?1:0):(/^(?:単語|本文|宿題|リスニング|問題|ヒント|答え|拼音|訳)$/.test(query)?1:null);
            if(hit!==null){
              await recordPrediction(env.DB,{kind:prevPred.kind,predicted:prevPred.value,actual:bareNum||query.slice(0,20),hit});
            }
          }
          // 2. Footprints + week-bucketed per-user max pace observations (`pace_obs`) + legacy `shared_pace` batch write.
          const uHash=hashed||hash16(userId);
          const fk=footprintKey(metaOut.result);
          await footprints.record(fk,uHash).catch(()=>{});
          if(fk&&snapMem?.dept)await footprints.record(`${fk}@${snapMem.dept}`,uHash).catch(()=>{});
          await recordPaceBumps(env.DB,snapMem,uHash);
        }
        // 3. Background zero-PII shared campus memory extraction (runs outside exclusive()).
        // A memo (features/person/memo.mjs) is the person's own: never turned into a shared fact.
        if(e.message?.type==='text'&&query.length>=8&&!query.startsWith('/')&&!memoOp(query)){
          const factRes=await extractSharedFact(query,{screen:snapSession?.screen||{},mem:snapMem}).catch(()=>({status:'skip'}));
          if(factRes?.status==='ok'&&factRes.fact){
            const classScope=courseScopeFor(store,undefined,{scope:factRes.scope,subject:subjectOf((Date.now()-(snapSession?.factAbout?.at||0)<120000&&snapSession?.factAbout?.q)||query),mem:snapMem,courseId:snapSession?.courseId||null});
            await saveUserSharedFact(env.DB,{scope:classScope||userScope(factRes.scope,snapMem),category:factRes.category,fact:factRes.fact,dayHint:factRes.dayHint||'',ttlMs:USER_FACT_TTL});
          }
        }
      }catch(err){console.error('post_work_failed',err?.message)}
    };
    return {postWork};
  }catch(err){console.error('line_event_failed',err?.message);return {postWork:null}}
}

async function webhook(request,env,ctx){
  const raw=new Uint8Array(await request.arrayBuffer());
  if(raw.length>1048576)return json(413,{error:'too_large'});
  if(!await signatureOk(raw,request.headers.get('x-line-signature'),env.LINE_CHANNEL_SECRET))return json(401,{error:'invalid_signature'});
  let payload;try{payload=JSON.parse(new TextDecoder().decode(raw))}catch{return json(400,{error:'invalid_json'})}
  if(!Array.isArray(payload.events)||!payload.events.length)return json(200,{ok:true});
  if(!env.LINE_CHANNEL_ACCESS_TOKEN)return json(503,{error:'line_channel_access_token_not_configured'});
  const wanted=payload.events.filter(e=>e?.replyToken&&(['message','follow'].includes(e?.type)||(e?.type==='postback'&&(e?.postback?.data==='open-keyboard'||String(e?.postback?.data||'').startsWith('q:')||String(e?.postback?.data||'').startsWith('confirm:')))));
  // Start LINE's typing animation ("...") immediately (0ms delay) on every 1:1 message/postback without blocking reply generation.
  const typingChats=[...new Set(wanted.filter(e=>e.source?.type==='user'&&e.source.userId&&(e.type==='message'||e.type==='postback')).map(e=>e.source.userId))];
  ctx.waitUntil((async()=>{
    for(const chatId of typingChats){
      const p=realFetch('https://api.line.me/v2/bot/chat/loading/start',{method:'POST',headers:{authorization:`Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}`,'content-type':'application/json'},body:JSON.stringify({chatId,loadingSeconds:30})}).catch(()=>{});
      inflight.add(p);p.finally(()=>inflight.delete(p));
    }
    const postTasks=[];
    for(const e of wanted){
      if(!await claimEvent(env.DB,await eventKey(e)))continue;
      const uid=e.source?.userId,qText=e.type==='postback'?postbackQuery(e):e.message?.type==='text'?String(e.message.text||'').trim():'';
      if(!await claimTap(env.DB,uid,qText))continue;
      const res=await exclusive(()=>handleEvent(e,env));
      if(res?.postWork)postTasks.push(res.postWork());
      await saveIncoming(e,env,realFetch).catch(err=>console.error('inbox_save_failed',err?.message));
    }
    await Promise.allSettled([...postTasks,...inflight]);
    await flushWrites(env.DB).catch(err=>console.error('d1_write_failed',err?.message));
    await pruneSeenIfDue(env.DB);
  })());
  return json(200,{ok:true,repliesQueued:wanted.length});
}

export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url);
    if(request.method==='POST'&&url.pathname==='/webhook/line')return webhook(request,env,ctx);
    if(request.method==='GET'&&url.pathname==='/healthz')return json(200,{ok:true,service:'CourseBot',host:'cloudflare-workers',version:store.version,courses:store.courses.length});
    const kind=accessKind(url.pathname);
    if(!kind)return serve(request,env,ctx,url,null);
    const id=await identify(request,env).catch(()=>null);
    const res=await serve(request,env,ctx,url,id);
    // A refused request (the /ai cap, a stopped file fetcher) writes nothing: a flood is what fills D1.
    if(res.status!==429&&res.status!==403)ctx.waitUntil(recordAccess(request,env,kind,id).catch(()=>{}));
    return withPersonCookie(res,id?.setCode);
  }
};

async function serve(request,env,ctx,url,id){
    if(/^\/bot\/(?:media|img)\//.test(url.pathname)){const stop=await fileGuard(request,env,ctx,Date.now(),id?.person);if(stop)return stop}
    // Old direct file links remain usable after duplicate static copies have been consolidated.
    const oldFile=url.pathname.match(/^\/bot\/media\/src\/([\w-]+\.[a-z0-9]+)$/i);
    if(oldFile&&['GET','HEAD'].includes(request.method)&&env.ASSETS){
      const file=canonicalFile(oldFile[1]);
      if(file!==oldFile[1]){const target=`${url.origin}/bot/media/src/${file}`;const exists=await env.ASSETS.fetch(new Request(target,{method:'HEAD'}));if(exists.ok)return Response.redirect(target,308)}
    }
    // Static files pass through the Worker (run_worker_first) and are served with sandbox CSP headers.
    if((request.method==='GET'||request.method==='HEAD')&&url.pathname.startsWith('/bot/media/')&&env.ASSETS){
      const r=await env.ASSETS.fetch(request);
      const headers=new Headers(r.headers);
      headers.set('x-content-type-options','nosniff');
      headers.set('content-security-policy',"default-src 'none'; sandbox");
      return new Response(r.body,{status:r.status,statusText:r.statusText,headers});
    }
    // Videos from static assets with HTTP Range (206) support.
    if((request.method==='GET'||request.method==='HEAD')&&/^\/bot\/assets\/study\/.+\.mp4$/.test(url.pathname)&&env.ASSETS){
      const r=await env.ASSETS.fetch(new Request(url.origin+url.pathname));
      if(!r.ok)return r;
      const m=(request.headers.get('range')||'').match(/^bytes=(\d*)-(\d*)$/);
      const headers={'content-type':'video/mp4','accept-ranges':'bytes','cache-control':'public, max-age=86400'};
      if(!m)return new Response(request.method==='HEAD'?null:r.body,{headers:{...headers,'content-length':r.headers.get('content-length')||''}});
      const buf=await r.arrayBuffer(),size=buf.byteLength;
      let start=m[1]===''?Math.max(0,size-Number(m[2])):Number(m[1]),end=m[1]===''||m[2]===''?size-1:Math.min(Number(m[2]),size-1);
      if(start>end||start>=size)return new Response(null,{status:416,headers:{'content-range':`bytes */${size}`}});
      return new Response(request.method==='HEAD'?null:buf.slice(start,end+1),{status:206,headers:{...headers,'content-range':`bytes ${start}-${end}/${size}`,'content-length':String(end-start+1)}});
    }
    if((request.method==='GET'||request.method==='HEAD')&&url.pathname.startsWith('/bot/assets/')){
      const rel=url.pathname.slice('/bot/assets/'.length);
      // Figures (fig/<sourceId>/<name>.svg) are kept in D1, not in the Worker.
      const fig=rel.match(/^fig\/([\w-]+)\/([\w-]+\.svg)$/);
      if(fig){const svg=await readBlob(env.DB,`fig:${fig[1]}/${fig[2]}`).catch(()=>null);return svg?new Response(svg,{headers:{'content-type':'image/svg+xml','cache-control':'public, max-age=86400','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox"}}):new Response(null,{status:404})}
      const a=pageAsset(rel);
      return a?new Response(a.body,{headers:{'content-type':a.contentType,'cache-control':a.cacheControl}}):new Response(null,{status:404});
    }
    // Provided papers and cached photos served from static assets (/bot/media/...).
    if((request.method==='GET'||request.method==='HEAD')&&url.pathname.startsWith('/bot/img/')&&env.ASSETS){
      const id=url.pathname.slice('/bot/img/'.length);
      const dbx=id.match(/^dropbox(?::|%3A)([\w-]+)$/i);
      const tries=dbx?['jpg','jpeg','png'].map(x=>`dropbox/${dbx[1]}.${x}`):/^p_[0-9a-f]{12}$/.test(id)?['pdf','jpg','jpeg','png'].map(x=>`provided/${id}.${x}`):/^[\w-]{10,}$/.test(id)?['jpg','png'].map(x=>`${id}.${x}`):[];
      for(const t of tries){const r=await env.ASSETS.fetch(new Request(`${url.origin}/bot/media/${t}`));if(r.ok)return new Response(r.body,{headers:{'content-type':r.headers.get('content-type')||'application/octet-stream','cache-control':'public, max-age=604800'}})}
      return new Response(null,{status:404});
    }
    if(request.method==='GET'&&url.pathname.startsWith('/bot/exam/')){
      const key=decodeURIComponent(url.pathname.slice('/bot/exam/'.length));
      const id=key.split('/')[0];
      await fetchSolutions(env.DB,[id,id+'#alt']);
      const h=examPage(key);return aiPage(request,await withNotice(html(h?200:404,h||renderNotFound())),env.DB,ctx);
    }
    if(request.method==='GET'&&/^\/bot\/inbox(?:\/|$)/.test(url.pathname))return inboxPage(request,env);
    if(['GET','POST'].includes(request.method)&&url.pathname.startsWith('/bot/wiki/'))return handleWikiRequest(request,env,store);
    if(request.method==='GET'&&url.pathname.startsWith('/bot/c/files/')){const file=decodeURIComponent(url.pathname.slice('/bot/c/files/'.length));const h=renderFileLanding(file)||await renderTextFileLanding(file,env.ASSETS,undefined,url.origin);return aiPage(request,await withNotice(html(h?200:404,h||renderNotFound())),env.DB,ctx)}
    if(request.method==='GET'&&url.pathname.startsWith('/bot/c/')){let h=coursePage(decodeURIComponent(url.pathname.slice('/bot/c/'.length)));return aiPage(request,await withNotice(html(h?200:404,h||renderNotFound())),env.DB,ctx)}
    // AI chat entrypoint and discovery routes (worker/ai.mjs).
    if((request.method==='GET'||request.method==='HEAD')&&url.pathname==='/')return Response.redirect(url.origin+'/ai',301);
    if((request.method==='GET'||request.method==='HEAD')&&url.pathname==='/robots.txt')return new Response(`User-agent: *\nAllow: /\nDisallow: /bot/media/\nDisallow: /bot/img/\n\nSitemap: ${url.origin}/sitemap.xml\n`,{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'public, max-age=3600'}});
    if((request.method==='GET'||request.method==='HEAD')&&env.GOOGLE_VERIFICATION_FILE&&url.pathname==='/'+env.GOOGLE_VERIFICATION_FILE)return new Response(`google-site-verification: ${env.GOOGLE_VERIFICATION_FILE}`,{headers:{'content-type':'text/html; charset=utf-8'}});
    if((request.method==='GET'||request.method==='HEAD')&&env.INDEXNOW_KEY&&url.pathname===`/${env.INDEXNOW_KEY}.txt`)return new Response(env.INDEXNOW_KEY,{headers:{'content-type':'text/plain; charset=utf-8'}});
    if((request.method==='GET'||request.method==='HEAD')&&url.pathname==='/sitemap.xml'){
      const day=new Date().toISOString().slice(0,10);
      const urls=['/ai','/llms.txt','/bot/c/terms'];
      return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(p=>`  <url><loc>${url.origin}${p}</loc><lastmod>${day}</lastmod></url>`).join('\n')}\n</urlset>\n`,{headers:{'content-type':'application/xml; charset=utf-8','cache-control':'public, max-age=3600'}});
    }
    if(request.method==='GET'&&['/ai','/ai/','/llms.txt'].includes(url.pathname))return aiRespond(request,200,guide(url.origin),'public, max-age=300');
    if((request.method==='GET'||request.method==='HEAD')&&url.pathname==='/ai/go')return aiGo(request,env.DB,ctx);
    if(request.method==='GET'&&url.pathname==='/ai/ask'){
      // 60 questions an hour for everyone together (worker/caps.mjs): over the cap nothing runs and nothing is written.
      if(!await aiAskAllowed(env.DB))return aiRespond(request,429,`# CourseBot\n\n${AI_BUSY}\n`);
      const rulesOnly=!await aiModelAllowed(env.DB);
      const r=await exclusive(()=>aiAsk(request,(q,u)=>aiRun(env,q,u,ctx,rulesOnly)));
      ctx.waitUntil((async()=>{await Promise.allSettled([...inflight]);await flushWrites(env.DB).catch(err=>console.error('d1_write_failed',err?.message));
        await pruneAiSessionsIfDue(env.DB)})());
      return r;
    }
    return json(404,{error:'not_found'});
}
