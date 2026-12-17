// Read-only, local index for Gemini's material tools. Results only name existing
// study routes; this module never returns textbook text, answers, audio, or hidden data.
import {createHash} from 'node:crypto';
import {
  BOOKS,book,EN_NAME,EN_PATH,EN_WORDS,enData,listenBooks,lbookPath,lunitPath,
  lessonPath,LANGS,languageRecordsFor,isAnswerReadyMaterial,MATH,ROOT,QUIZ,AID
} from './study.mjs';
import {analyzeMaterialCoverage} from './coverage.mjs';

const _indexCache=new WeakMap();
let _nullIndexCache=null;

const ROOT_QUIZ=ROOT+'/'+QUIZ;
const CHINESE_PATH=ROOT_QUIZ+'/中国語';
const norm=s=>String(s||'').normalize('NFKC').toLocaleLowerCase().replace(/[\s　・･ー‐–—/／:：,，.。!?！？「」『』（）()［］\[\]{}]/g,'');
const stableId=(kind,path)=>createHash('sha256').update('material-v1|'+kind+'|'+path).digest('hex').slice(0,20);
const entry=(kind,title,path,summary,aliases=[],meta={})=>({
  id:stableId(kind,path),kind,title,path,command:path,summary,
  aliases:[title,path,...aliases].filter(Boolean),...meta
});

// Build from the same data and paths used by studyRoute. Only titles, labels,
// availability counts, and navigation commands enter this local search index.
export function materialIndex(store=null){
  if(store&&_indexCache.has(store))return _indexCache.get(store);
  if(!store&&_nullIndexCache)return _nullIndexCache;
  const out=[];
  const add=x=>out.push(x);
  add(entry('menu','教材・小テスト一覧',ROOT_QUIZ,'既存の教材一覧を開く。',['資料','教材','小テスト','課題','宿題']));

  add(entry('book_catalog','中国語教材',CHINESE_PATH,'中国語教材の巻を選ぶ。',['中国語','中文','ちゅうごくご','中国語の教科書','中国語の宿題','Chinese','Chinese textbook','Chinese listening']));
  for(const [id,meta] of Object.entries(BOOKS)){
    const data=book(id);if(!data?.lessons?.length)continue;
    const shelf=CHINESE_PATH+'/'+meta.label;
    add(entry('book','中国語 '+meta.label,shelf,data.lessons.length+'課の語彙・本文・リスニング・練習問題へ進む。',
      [meta.label,meta.label+' 中国語',meta.year+' 中国語']));
    for(const l of data.lessons){
      const path=lessonPath(id,l.n);
      const features=[];
      if(l.words?.length)features.push('単語');
      if(l.text?.length)features.push('本文');
      if(l.listen?.length)features.push('リスニング');
      if(l.exercises?.length)features.push('宿題');
      add(entry('lesson','中国語 '+meta.label+' 第'+l.n+'課',path,
        '利用できる項目: '+(features.join('・')||'課のメニュー')+'.',
        ['中国語 第'+l.n+'課',meta.label+' 第'+l.n+'課',meta.label+' '+l.n+'課','中国語 '+(l.title||'')]));
      if(l.listen?.length)add(entry('chinese_listening','中国語 '+meta.label+' 第'+l.n+'課 リスニング',path+'/リスニング',
        '音声'+l.listen.length+'件の既存リスニングメニュー.',
        ['中国語 リスニング 第'+l.n+'課',meta.label+' 第'+l.n+'課 リスニング','Chinese listening '+meta.label+' lesson '+l.n]));
      if(l.exercises?.length)add(entry('chinese_homework','中国語 '+meta.label+' 第'+l.n+'課 宿題',path+'/宿題',
        '練習問題'+l.exercises.length+'件の既存宿題メニュー.',
        ['中国語 第'+l.n+'課 宿題',meta.label+' 第'+l.n+'課 宿題']));
    }
  }

  add(entry('english_menu',EN_NAME,EN_PATH,'英語の単語とリスニング教材メニューを開く。',['English','英語','英語教材']));
  add(entry('english_words',EN_NAME+' 単語',EN_WORDS,'基本英単語の学習メニュー。',['英単語','英語単語']));
  const E=enData();
  for(const s of E?.sets||[]){
    const path=EN_WORDS+'/'+s.from+'-'+s.to;
    add(entry('english_word_set',EN_NAME+' 単語 '+s.from+'–'+s.to,path,'この範囲の英単語問題を開く。',
      ['英単語 '+s.from+'-'+s.to,s.from+'-'+s.to+' 英単語']));
  }
  const listenPath=EN_PATH+'/リスニング';
  add(entry('listening_selector',EN_NAME+' リスニング 前期・後期',listenPath,
    '前期・後期を選ぶ。',
    ['英語リスニング','英語のリスニング','listening','リスニング','英語聞き取り']));
  for(const term of ['前期','後期']){
    const path=listenPath+'/'+term;
    add(entry('listening_term',EN_NAME+' リスニング '+term,path,term+'の教材一覧を開く。',
      ['英語リスニング '+term,'リスニング '+term]));
  }
  for(const b of listenBooks()){
    const bookPath=lbookPath(b.id);
    const label=EN_NAME+' '+b.term+' '+(b.label||'')+' リスニング';
    const unitList=(b.units||[]).map(u=>String(u.no)).join(',');
    const yearTag=`${b.term||''} ${b.label||b.id}（収録済み: ${unitList||'なし'}）`.trim();
    add(entry('listening_book',label.trim(),bookPath,`${yearTag}。既存のリスニング教材一覧を開く。`,
      [b.label,b.term+' リスニング'].filter(Boolean),
      {term:b.term,edition:b.label,year:b.year||null,availableUnits:(b.units||[]).map(u=>String(u.no))}));
    for(const u of b.units||[]){
      const unit=String(u.no);
      const heading=`${EN_NAME} ${b.label||''} ${b.id==='default'?'Unit '+unit:'第'+unit+'回'}`.trim();
      const unitAliases=[`${b.term||''} リスニング ${unit}`,`英語リスニング ${unit}`,`unit ${unit}`];
      add(entry('listening_unit',heading,lunitPath(b.id,unit),`${yearTag}の${b.id==='default'?'Unit '+unit:'第'+unit+'回'}（問題・ヒント・答え）。`,
        unitAliases,{term:b.term,edition:b.label,year:b.year||null,unit}));
    }
  }

  for(const lang of LANGS){
    const rows=languageRecordsFor(store,lang);if(!rows.length)continue;
    const shelf=ROOT_QUIZ+'/'+lang;
    add(entry('language_material',lang,shelf,`${rows.length}件の公開教材・練習リンクを開く。`,[lang+' 教材',lang+' 課題']));
    for(const r of rows){
      const path=`${shelf}/項目/${encodeURIComponent(r.id)}`;
      add(entry('language_record',r.title,path,r.summary||`${lang}の公開教材`,[lang+' '+(r.subtype||''),r.sourceType||'',r.scope||''].filter(Boolean),{
        language:r.language,subtype:r.subtype||null,lesson:r.lesson??null,sourceType:r.sourceType||null,url:r.url||null,
      }));
    }
  }

  const practised=new Map();
  for(const c of store?.searchableCourses||[])if(c.practice?.some(isAnswerReadyMaterial)){
    const subject=MATH.find(x=>x.re.test(c.base))?.name||c.base;
    if(!practised.has(subject))practised.set(subject,new Set());
    practised.get(subject).add(c.base);
  }
  for(const [subject,courses] of practised){
    const path=ROOT+'/'+AID+'/'+subject;
    add(entry('practice_subject',subject+' 公開演習問題',path,
      '公開問題がある講義'+courses.size+'種類の既存メニュー。',[subject+' 演習',subject+' 練習問題',...courses]));
  }
  const deduped=[...new Map(out.map(x=>[x.id,x])).values()];
  if(store)_indexCache.set(store,deduped);
  else _nullIndexCache=deduped;
  return deduped;
}

function canonicalQuery(q){
  return norm(String(q||'').normalize('NFKC').trim());
}
function scoreEntry(q,e){
  const hay=[e.title,e.path,...e.aliases].map(norm);
  let best=0;
  for(const a of hay){
    if(!a)continue;
    if(a===q)best=Math.max(best,100+Math.min(a.length,30)/100);
    else if(q.includes(a))best=Math.max(best,70+Math.min(a.length,30)/100);
    else if(a.includes(q))best=Math.max(best,55+Math.min(q.length,30)/100);
  }
  const tokens=String(q||'').normalize('NFKC').toLocaleLowerCase().split(/[\s　]+/).map(norm).filter(x=>x.length>=2);
  if(tokens.length&&tokens.every(t=>hay.some(a=>a.includes(t))))best=Math.max(best,35+tokens.length);
  return best;
}

// search_materials(query): local title/alias search only; model sees this small bounded result.
export function search_materials(query,{store,limit=6}={}){
  if(!store)return {status:'error',items:[],total:0,limit:0,error:'store_required'};
  const q=canonicalQuery(query);if(!q)return {status:'ok',items:[],total:0,limit:0};
  const cov=analyzeMaterialCoverage(query);
  const rows=materialIndex(store).map(e=>({e,score:scoreEntry(q,e)})).filter(x=>x.score>0)
    .sort((a,b)=>b.score-a.score||a.e.title.localeCompare(b.e.title,'ja'));
  const cap=Math.max(1,Math.min(10,Number(limit)||6));
  return {
    status:cov.status==='out_of_coverage'?'out_of_coverage':'ok',
    items:rows.slice(0,cap).map(({e})=>({id:e.id,title:e.title,kind:e.kind,path:e.path,command:e.command,summary:e.summary,...(e.year!=null?{year:e.year}:{}),...(e.term?{term:e.term}:{}),...(e.edition?{edition:e.edition}:{}),...(e.availableUnits?{availableUnits:e.availableUnits}:{})})),
    total:rows.length,
    limit:cap,
    ...(cov.coverage?{coverage:cov.coverage}:{}),
    ...(cov.hints.length?{coverageHints:cov.hints}:{}),
  };
}

// open_material(id): resolve an opaque, stable id back to its existing study command.
export function open_material(id,{store}={}){
  if(!store)return {status:'error',material:null,error:'store_required'};
  const e=materialIndex(store).find(x=>x.id===String(id||''));
  return {status:'ok',material:e?{id:e.id,title:e.title,kind:e.kind,path:e.path,command:e.command,summary:e.summary}:null};
}

// Exact allow-list check for a route command returned by the material index.
export function isMaterialCommand(command,{store}={}){
  if(!store||typeof command!=='string')return false;
  return materialIndex(store).some(e=>e.command===command);
}

// Bind the read-only tools once per bot/store and expose the names expected by Gemini.
export function createMaterialTools(store){
  return {
    search_materials:({query,limit}={})=>search_materials(query,{store,limit}),
    open_material:({id}={})=>open_material(id,{store})
  };
}
