import {appendFile} from 'node:fs/promises';
import {preAnswer,gateAnswer} from '../study/answer-gate.mjs';
import {llm as defaultLlmForJobs} from './semantic.mjs';
import {readFileSync,statSync} from 'node:fs';
import {hash16} from '../../shared/hash.mjs';
import {footprintKey} from '../peers/footprint.mjs';
import {loadStore} from '../courses/store.mjs';
import {route,SEARCH_TAP} from './router.mjs';
import {messages} from './formatter.mjs';
import {createSessions} from '../person/session.mjs';
import {createUsage,shortcutsOf,quickItems,usageCard,USAGE_TEXT,LIST_MAX} from '../person/usage.mjs';
import {createMemory,observeMemory,applyConfirmAction,deptConfirmQuickItems} from '../person/memory.mjs';
import {YEAR_UP_ASK,YEAR_UP_CHIPS} from '../person/self-intro.mjs';
import {renderCoursePage,renderNotFound} from '../courses/page.mjs';
import {renderExamPage,loadSolutions} from '../exams/exampage.mjs';
import {renderPapersPage} from '../exams/paperspage.mjs';
import {renderArchivePage} from '../exams/archive-page.mjs';
import {renderLanguageRecordsPage} from '../requests/review-flow.mjs';
import {renderMaterialsPage} from '../study/material-page.mjs';
import {renderSearchPage} from '../courses/searchpage.mjs';
import {renderLiffExam,liffShell} from '../exams/liffexam.mjs';
import {asset,paperImage} from '../courses/assets.mjs';
import {notifyDiscord} from '../requests/notify.mjs';
import {hasConsent,recordConsent,consentMessage,renderTermsPage,AGREE_TEXT,REVOKE_TEXT,TERMS_VERSION} from '../care/consent.mjs';
const store=loadStore();
loadSolutions();
// Context persists across restarts when LINE_SESSION_FILE is configured.
export const sessions=createSessions({file:process.env.LINE_SESSION_FILE||null});
export const usage=createUsage({file:process.env.LINE_USAGE_FILE||(process.env.LINE_SESSION_FILE?process.env.LINE_SESSION_FILE.replace(/[^/\\]*$/,'bot-usage.json'):null)});
export const memory=createMemory({file:process.env.LINE_MEMORY_FILE||(process.env.LINE_SESSION_FILE?process.env.LINE_SESSION_FILE.replace(/[^/\\]*$/,'bot-memory.json'):null)});
const examIndex=new Map();for(const c of store.courses)for(const e of c.exams){if(!examIndex.has(e.url))examIndex.set(e.url,[]);examIndex.get(e.url).push(e)}
let checksMtime=0;
function refreshLinkChecks(path){
  if(!path)return;
  try{
    const mtime=statSync(path).mtimeMs;if(mtime===checksMtime)return;
    const checks=JSON.parse(readFileSync(path,'utf8'));
    for(const [url,exams] of examIndex)for(const e of exams)e.access=checks[url]||null;
    checksMtime=mtime;
  }catch{console.error('line_link_checks_unavailable')}
}
// userId is the LINE user id; it keys conversation context and is hashed before logging.
// consent=false skips the terms-of-service gate for local dry runs.
export function yearRanges(text){return String(text).replace(/(?<!\d)((?:19|20)\d{2})\s*[〜~～－\-]\s*((?:19|20)\d{2})(?!\d)(年度|年)?/g,(m,a,b,unit)=>`${a}${unit||'年'}〜${b}${unit||'年'}`)}
const fixYearLinks=msgs=>Array.isArray(msgs)?msgs.map(m=>m?.type==='text'&&typeof m.text==='string'?{...m,text:yearRanges(m.text)}:m):msgs;
/** Writes a course brief after the reply has gone (worker postWork). Keeps a stronger model's brief over flash-lite's. */
export async function runBriefJob(job,{briefStore,llm=defaultLlmForJobs}={}){
  if(!job||!briefStore)return null;
  const course=store.byId.get(job.courseId);if(!course)return null;
  const b=await llm.courseBrief(store,course,{withExams:job.withExams,mode:'full'}).catch(()=>null);
  if(!b?.text)return {trace:b?.trace||[]};
  const kept=await briefStore.get(job.key).catch(()=>null);
  if(kept&&!/flash-lite/.test(kept.model||'')&&/flash-lite/.test(b.model||''))return {kept:true,trace:b.trace};
  await briefStore.put(job.key,{text:b.text,model:b.model,at:Date.now()});
  return {saved:true,model:b.model,trace:b.trace};
}
export async function buildLineReply(input,{courseFacts=null,logPath=process.env.LINE_ROUTE_LOG,conversationPath=process.env.LINE_CONVERSATION_LOG,consentPath=process.env.LINE_CONSENT_LOG||(conversationPath?conversationPath.replace(/[^/\\]*$/,'bot-consent.jsonl'):null),consent=true,llm,userId=null,verdictCache=null,frontierQuota=null,wikiLookup=null,rakugakiLookup=null,contributorsLookup=null,sharedFacts=[],sharedDbSearch=null,sharedPace=null,deepCacheLookup=null,deepCacheSave=null,footprintLookup=null,briefStore=null,deadline=null,turnMemo=null,metaOut=null,skipSideEffects=false,timetablePhoto=null}={}){
  const start=performance.now();let result,reply;
  // 利用規約: before agreeing, every message gets the same line (and nothing of it is kept in the conversation log).
  const said=String(input||'').normalize('NFKC').trim();
  let gate=null;
  if(consent&&userId){
    if(said===AGREE_TEXT){if(!hasConsent(userId,consentPath))recordConsent(userId,'agree',consentPath);gate='agreed'}
    else if(said===REVOKE_TEXT&&hasConsent(userId,consentPath)){recordConsent(userId,'revoke',consentPath);gate='revoked'}
    else if(!hasConsent(userId,consentPath))gate='required';
  }
  // Rich menu search button reply with a quick-reply prompt.
  if(said===SEARCH_TAP&&gate!=='required'){
    return [{type:'text',text:'検索',quickReply:{items:[{type:'action',action:{type:'message',label:'講義名を送るか「講義を探す」と言う',text:'講義を探す'}}]}}];
  }
  if(gate==='required'||gate==='revoked'){
    result={route:gate==='revoked'?'consent_revoked':'consent_required',kind:'consent'};reply=[gate==='revoked'?{...consentMessage(said),text:'同意を取り消した。'+consentMessage(said).text}:consentMessage(said)];
    const rec={at:new Date().toISOString(),inputHash:hash16(input),user:hash16(userId),route:result.route,kind:'consent',count:0,latencyMs:Math.round(performance.now()-start),version:store.version};
    if(logPath)try{await appendFile(logPath,JSON.stringify(rec)+'\n')}catch{console.error('line_route_log_unavailable')}
    return fixYearLinks(reply);
  }
  // 1-tap department/subDept confirmation postback (M4)
  if(userId&&said.startsWith('confirm:')&&gate!=='required'){
    const cf=applyConfirmAction(memory,userId,said);
    if(cf){
      result={route:'memory_confirm',kind:'clarify',message:cf.reply};
      if(metaOut)metaOut.result=result;
      return [{type:'text',text:cf.reply}];
    }
  }
  // The rich menu's 「あなたがよく使うもの」: this person's list (usage.mjs), answered here because only the adapter knows it.
  if(said===USAGE_TEXT&&gate!=='required'){
    const top=usage.top(userId,LIST_MAX);
    return [top.length?usageCard(top):{type:'text',text:'まだありません。資料・講義・過去問を開くと、ここと返事の下のボタンに並びます。'}];
  }
  // Capture previous assistant text BEFORE route() appends the current turn to session history!
  const prevHist=userId?(sessions.get(userId)?.history||[]):[];
  const prevAssistant=[...prevHist].reverse().find(h=>h?.role==='assistant'&&h.text)?.text||'';
  try{refreshLinkChecks(process.env.LINE_LINK_CHECKS);
    // Progressive answer gate (features/study/answer-gate.mjs): confirm before revealing answers.
    const asked=gate==='agreed'?'':preAnswer(input,{sessions,userId});
    result=await route(asked,store,{timetablePhoto,briefStore,llm,userId,sessions,memory,usage,verdictCache,frontierQuota,sharedFacts,wikiLookup,rakugakiLookup,sharedDbSearch,courseFacts,sharedPace,deepCacheLookup,deepCacheSave,deadline,turnMemo});
    result=gateAnswer(result,asked,{sessions,userId});
    if(wikiLookup&&result?.course&&(result.kind==='detail'||result.kind==='full'||result.kind==='reviews'||(result.kind==='sections'&&result.verdict))){
      result.wikiMeta=await wikiLookup(result.course.baseKey||result.course.id).catch(()=>null);
    }
    if(footprintLookup&&result&&(result.kind==='coursemap'||['study_en_lmenu','study_lesson'].includes(result.route))){
      const fk=footprintKey(result);if(fk)result.footprint=await footprintLookup(fk).catch(()=>null);
    }
    if(rakugakiLookup&&result?.kind==='write_menu'){
      result.rakugakiBody=await rakugakiLookup().catch(()=>'（まだ書き込みはありません）');
      if(contributorsLookup)result.contributors=await contributorsLookup().catch(()=>[]);
    }
    reply=messages(result);
    if(gate==='agreed'){result={...result,route:'consent_agreed'};reply=[{type:'text',text:'ありがとう、同意を記録した。'},...reply].slice(0,5)}
  }catch(error){
    console.error('line_route_failed',error?.message);
    result={route:'internal_error',kind:'clarify',message:'検索を処理できませんでした。もう一度送ってください。',courses:[]};reply=messages(result);
  }
  if(metaOut)metaOut.result=result;
  if(skipSideEffects)return fixYearLinks(reply);
  // Optional brief pacing when curated briefs return immediately.
  if(result?.curatedBrief&&!result?.silentRepeat){
    const waitMs=Math.max(0,1500-(performance.now()-start));
    if(waitMs>0)await new Promise(r=>setTimeout(r,waitMs));
  }
  const record={at:new Date().toISOString(),inputHash:hash16(input),user:userId?hash16(userId):null,route:result.route,kind:result.kind,count:result.total??result.courses?.length??0,latencyMs:Math.round(performance.now()-start),version:store.version};
  if(logPath)try{await appendFile(logPath,JSON.stringify(record)+'\n');}catch{console.error('line_route_log_unavailable')}
  else console.log(JSON.stringify(record));
  // Feedback and correction logs (LINE_FEEDBACK_LOG).
  const feedbackPath=process.env.LINE_FEEDBACK_LOG||(conversationPath?conversationPath.replace(/[^/\\]*$/,'bot-feedback.jsonl'):null);
  if(result.route==='feedback_bad')notifyDiscord('bad',{at:record.at,user:record.user,...result.feedback});
  if(result.feedbackWish)notifyDiscord('wish',{user:record.user,...result.feedbackWish,at:record.at});
  if(feedbackPath&&result.route==='feedback_bad')try{await appendFile(feedbackPath,JSON.stringify({at:record.at,type:'bad',user:record.user,...result.feedback})+'\n')}catch{console.error('line_feedback_log_unavailable')}
  // 「違う」で訂正された交換も残す（Discord へは送らない＝外向けの通知は増やさない）。
  if(feedbackPath&&result.feedback&&result.route!=='feedback_bad')try{await appendFile(feedbackPath,JSON.stringify({at:record.at,type:'correction',user:record.user,...result.feedback})+'\n')}catch{console.error('line_feedback_log_unavailable')}
  if(feedbackPath&&result.feedbackWish)try{await appendFile(feedbackPath,JSON.stringify({type:'wish',user:record.user,...result.feedbackWish,at0:result.feedbackWish.at,at:record.at,wishRoute:result.route})+'\n')}catch{console.error('line_feedback_log_unavailable')}
  // On dense action cards (detail/sections/study), cap quick replies to 2–3 to prevent decision fatigue.
  if(userId){
    observeMemory(memory,userId,said,result,store,prevAssistant);
    // Academic year rollover confirmation (features/person/self-intro.mjs rollYear).
    {const mm=memory.get(userId);
     if(mm?.askYearUp&&!mm.seen?.askedYearUp&&reply.length<5&&!/^care/.test(String(result?.route||''))){
       reply.push({type:'text',text:YEAR_UP_ASK,quickReply:{items:YEAR_UP_CHIPS.map(t=>({type:'action',action:{type:'message',label:t,text:t}}))}});
       memory.update(userId,x=>{if(!x.seen||typeof x.seen!=='object')x.seen={};x.seen.askedYearUp=true;delete x.askYearUp;return x});
     }}
    const now_=shortcutsOf(said,result);for(const s of now_)usage.add(userId,s);
    const last=reply[reply.length-1];
    const quickLimit=['detail','sections','study'].includes(result.kind)?2:3;
    const top=usage.top(userId,quickLimit,{except:now_.map(s=>s.text)});
    const confirmChips=deptConfirmQuickItems(memory,userId);
    if(last&&!last.quickReply){
      const items=[...confirmChips,...quickItems(top)].slice(0,5);
      if(items.length)last.quickReply={items};
    }else if(last?.quickReply?.items&&confirmChips.length&&last.quickReply.items.length<=11){
      last.quickReply={items:[...last.quickReply.items,...confirmChips]};
    }
  }
  if(userId&&result.route!=='feedback_bad')sessions.set(userId,{lastReply:String(reply[reply.length-1]?.altText||reply[reply.length-1]?.text||'').slice(0,200)});
  const requestPath=process.env.LINE_REQUEST_LOG||(conversationPath?conversationPath.replace(/[^/\\]*$/,'bot-requests.jsonl'):null);
  if(result.route==='request_saved')notifyDiscord('request',{at:record.at,user:record.user,text:result.request});
  if(requestPath&&result.route==='request_saved')try{await appendFile(requestPath,JSON.stringify({at:record.at,user:record.user,text:result.request})+'\n')}catch{console.error('line_request_log_unavailable')}
  if(result.route==='review_saved'&&process.env.LINE_REVIEW_LOG)try{await appendFile(process.env.LINE_REVIEW_LOG,JSON.stringify({at:record.at,user:record.user,courseId:result.course?.id||null,courseName:result.courseTitle||result.course?.name||null,text:result.contribution})+'\n');}catch{console.error('line_review_log_unavailable')}
  if(conversationPath)try{await appendFile(conversationPath,JSON.stringify({at:record.at,user:record.user,text:String(input).slice(0,300),route:result.route,kind:result.kind,courseId:result.course?.id||null,...(result.model?{model:result.model}:{}),...(result.trace?{trace:result.trace}:{}),reply:(reply[0]?.altText||reply[0]?.text||'').slice(0,400)})+'\n');}catch{console.error('line_conversation_log_unavailable')}
  return fixYearLinks(reply);
}
// Server-side pages routed under /bot/c/: course details, past-exam lists, archives, records, materials, search, and terms.
export function coursePage(key){if(/^(records|materials)\//.test(String(key))){const [kind,subject,segment,lesson,page]=String(key).split('/');const render=kind==='materials'?renderMaterialsPage:renderLanguageRecordsPage;return render(store,subject,segment==='lesson'?{lesson:Number(lesson),page:Number(page)||0}:{page:Number(segment)||0})}return key==='terms'?renderTermsPage():key==='search'?renderSearchPage(store):key==='liff-shell'?liffShell():String(key).startsWith('search/')?renderLiffExam(store,String(key).slice(7)):String(key).startsWith('archive/')?renderArchivePage(store,String(key).slice(8)):String(key).startsWith('papers/')?renderPapersPage(store,String(key).slice(7)):renderCoursePage(store,key)}
export function examPage(sourceId){return renderExamPage(store,sourceId)}
// Static files for the pages and the whitelisted photo proxy; both return {body,contentType,cacheControl} or null.
export function pageAsset(relPath){return asset(relPath)}
export function paperPhoto(driveId){return paperImage(store,driveId)}
export {store,renderNotFound};
