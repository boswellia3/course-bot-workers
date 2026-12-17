import {geminiToolTurn,SELF_AWARENESS} from '../chat/semantic.mjs';
import {searchToolDeclarations,dispatchSearchTool} from './search-tools.mjs';
import {topicById} from '../chat/topics.mjs';

const MAX_ROUNDS=3,MAX_CALLS=6,MAX_MS=10000,MAX_TEXT=600;
const VALID_VIEWS=new Set(['detail','exams','reviews','assessment','rate','full']);
const declarations=[...searchToolDeclarations[0].functionDeclarations,
  {name:'search_materials',description:'Search the indexed study materials by title or topic.',parameters:{type:'OBJECT',properties:{query:{type:'STRING'},limit:{type:'INTEGER'}},required:['query']}},
  {name:'open_material',description:'Open one known study material by its stable ID and return bounded metadata plus its validated local study command.',parameters:{type:'OBJECT',properties:{id:{type:'STRING'}},required:['id']}},
  {name:'open_course_view',description:'Hand off to the bot UI to display a verified course card/view (detail, exams, reviews, assessment, rate, or full) for a known courseId.',parameters:{type:'OBJECT',properties:{courseId:{type:'STRING'},view:{type:'STRING',enum:['detail','exams','reviews','assessment','rate','full']}},required:['courseId','view']}},
  {name:'start_review_post',description:'Start the verified student review submission flow when the user wants to post a course review/impression.',parameters:{type:'OBJECT',properties:{courseQuery:{type:'STRING'},reviewText:{type:'STRING'}}}},
  {name:'open_topic',description:'Open a curated university discussion topic by topicId.',parameters:{type:'OBJECT',properties:{topicId:{type:'STRING'}},required:['topicId']}}];
const SYSTEM=`講義・過去問・評判・資料データベースを検索できる対話エージェント（サンプルプロンプト）。
${SELF_AWARENESS}
- ツールで事実を確認してから短く答える。ツール結果にない事実は作らない。`;

const object=(v)=>v&&typeof v==='object'&&!Array.isArray(v);
const extractSources=(value,out=[])=>{
  if(Array.isArray(value)){for(const x of value)extractSources(x,out);return out}
  if(!object(value))return out;
  const id=typeof value.id==='string'?value.id:null;
  const url=['url','uri','officialUrl','sourceUrl','page'].map(k=>value[k]).find(v=>typeof v==='string'&&/^https?:\/\//i.test(v))||null;
  const title=typeof value.title==='string'?value.title:typeof value.name==='string'?value.name:null;
  if(id||url)out.push({...(id?{id}:{}),...(url?{url}:{}),...(title?{title}:{})});
  for(const [k,v] of Object.entries(value))if(k!=='sources')extractSources(v,out);
  return out;
};
const uniqueSources=items=>[...new Map(items.map(s=>[`${s.id||''}|${s.url||''}`,s])).values()].slice(0,12);
const groundedUrls=(text,sources)=>{
  const allowed=new Set(sources.map(s=>s.url).filter(Boolean));
  return text.replace(/https?:\/\/[^\s)\]}>」』]+/gi,url=>{
    const clean=url.replace(/[.,。！？!?,]+$/,'');
    return allowed.has(clean)?url:'';
  });
};
const toolResult=async(name,args,store)=>{
  if(name==='search_materials'){
    if(typeof args?.query!=='string'||!args.query.trim())return {ok:true,result:{status:'ok',items:[],total:0,limit:0}};
    const {search_materials}=await import('../study/material-search.mjs');
    return {ok:true,result:await search_materials(args.query,{store,limit:args.limit})};
  }
  if(name==='open_material'){
    if(typeof args?.id!=='string'||!args.id)return {ok:false,result:{error:'invalid_arguments'}};
    const {open_material,isMaterialCommand}=await import('../study/material-search.mjs');
    const r=await open_material(args.id,{store});
    if(r?.status!=='ok'||!r.material)return {ok:true,result:r};
    const valid=typeof r.material.command==='string'&&await isMaterialCommand(r.material.command,{store});
    // Only commands returned by the material registry and accepted by its validator
    // are eligible for the parent route.
    return {ok:true,result:{item:{...r.material,command:valid?r.material.command:null}}};
  }
  if(name==='open_course_view'){
    const cid=String(args?.courseId||'').trim(),view=String(args?.view||'detail').trim();
    const c=store.byId?.get?.(cid)||(store.courses||[]).find(x=>x.id===cid);
    if(!c||!VALID_VIEWS.has(view))return {ok:true,result:{status:'not_found'}};
    return {ok:true,action:{type:'course_view',courseId:c.id,view},result:{status:'ok',courseId:c.id,title:c.base||c.name,view}};
  }
  if(name==='start_review_post'){
    const courseQuery=typeof args?.courseQuery==='string'?args.courseQuery.trim().slice(0,80):'';
    const reviewText=typeof args?.reviewText==='string'?args.reviewText.trim().slice(0,300):'';
    return {ok:true,action:{type:'review_post',courseQuery,reviewText},result:{status:'ok',courseQuery,reviewText}};
  }
  if(name==='open_topic'){
    const t=topicById(String(args?.topicId||'').trim());
    if(!t)return {ok:true,result:{status:'not_found'}};
    return {ok:true,action:{type:'topic',topicId:t.id},result:{status:'ok',topicId:t.id,label:t.label}};
  }
  const known=new Set(['search_courses','get_course','search_archives','get_archive','search_records','list_topics','get_topic']);
  if(!known.has(name))return {ok:false,result:null};
  try{return {ok:true,result:await dispatchSearchTool(store,name,args)}}catch{return {ok:true,result:{error:'tool_failed'}}}
};

export async function searchAgent(query,store,options={}){
  const started=Date.now(),timeoutMs=Math.min(MAX_MS,Math.max(1,Number(options.timeoutMs)||MAX_MS));
  const fetchImpl=options.fetchImpl||fetch;
  const context=object(options.context)?options.context:{};
  const contextHint=[typeof context.courseId==='string'?`表示中の講義ID: ${context.courseId.slice(0,100)}`:'',typeof context.groupKey==='string'?`クラス情報: ${context.groupKey.slice(0,100)}`:'',typeof options.memoryNote==='string'?options.memoryNote.slice(0,220):''].filter(Boolean).join('\n');
  const hist=(Array.isArray(options.history)?options.history:[]).slice(-40).filter(h=>h&&typeof h.text==='string'&&h.text.trim()).map(h=>({role:h.role==='assistant'?'model':'user',parts:[{text:h.text.slice(0,260)}]}));
  let contents=[...hist,{role:'user',parts:[{text:`質問: ${String(query||'').slice(0,500)}${contextHint?`\n\n画面コンテキスト:\n${contextHint}`:''}`}]}],calls=0;
  const sources=[],commands=[];let evidenceCount=0;
  const model=options.model||undefined;
  for(let round=0;round<MAX_ROUNDS;round++){
    const remaining=timeoutMs-(Date.now()-started);
    if(remaining<=0)return {status:'unavailable',reason:'timeout'};
    const response=await (options.turn||geminiToolTurn)({contents,system:SYSTEM,tools:[{functionDeclarations:declarations}],timeoutMs:remaining,fetchImpl,maxOutputTokens:MAX_TEXT,...(model?{model}:{})});
    if(response?.status!=='ok')return {status:'unavailable',reason:response?.reason||'model_unavailable'};
    const candidate=response.candidate;
    if(!object(candidate)||!Array.isArray(candidate.parts))return {status:'unavailable',reason:'invalid_response'};
    // Preserve the complete model content, including thoughtSignature, for native multi-turn calls.
    contents.push({role:'model',parts:candidate.parts});
    const callsInRound=candidate.parts.filter(p=>object(p.functionCall));
    if(!callsInRound.length){
      const src=uniqueSources(sources);
      const text=groundedUrls(candidate.parts.filter(p=>p.thought!==true).map(p=>typeof p.text==='string'?p.text:'').join('').trim(),src).slice(0,MAX_TEXT);
      if(!text||!calls||!evidenceCount)return {status:'not_found',sources:src};
      return {status:'ok',text,sources:src,...(commands.length?{command:commands[0]}:{})};
    }
    const responses=[];
    for(const part of callsInRound){
      calls++;
      if(calls>MAX_CALLS)return {status:'unavailable',reason:'tool_call_limit'};
      const call=part.functionCall;
      if(!object(call)||typeof call.name!=='string'||!object(call.args||{}))return {status:'unavailable',reason:'invalid_tool_call'};
      const result=await toolResult(call.name,call.args||{},store);
      if(!result.ok)return {status:'unavailable',reason:'unknown_function'};
      if(result.action){
        return {status:'ok',action:result.action,sources:uniqueSources(sources)};
      }
      extractSources(result.result,sources);
      const item=result.result?.item;
      if(item||((result.result?.items||[]).length>0))evidenceCount++;
      if(call.name==='open_material'&&item&&typeof item.command==='string'&&item.command.trim()){
        commands.push(item.command.trim());evidenceCount++;
        return {status:'ok',text:`教材「${String(item.title||'').slice(0,100)}」を開きます。`,sources:uniqueSources(sources),command:item.command.trim()};
      }
      const functionResponse={name:call.name,response:result.result};
      if(typeof call.id==='string'&&call.id)functionResponse.id=call.id;
      responses.push({functionResponse});
    }
    contents.push({role:'user',parts:responses});
  }
  return {status:'unavailable',reason:'round_limit'};
}

