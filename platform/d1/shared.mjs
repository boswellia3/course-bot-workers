// Shared campus memory (shared_memory) and hierarchical study pace (pace_obs, shared_pace) in D1.
// Write-reduction rules:
//   - pace_obs and shared_pace bumps for one turn are written in a single D1 batch instead of up to 8 separate .run() calls.
//   - Expired shared_memory cleanup is throttled per Worker isolate.
import {scopesFor,rankFacts} from '../../features/peers/shared-scope.mjs';
import {scoreJapaneseOverlap,isoWeekKey,recentWeekKeys,lastYearWindowWeekKeys,medianOf} from '../../shared/text-match.mjs';

const MEMORY_PRUNE_MS=60*60*1000;
let lastMemoryPrune=0;

// Notes kept under one class (features/courses/course-facts.mjs): course:<key> and course:<key>@<teacher>.
export const d1CourseFacts=db=>async key=>{
  if(!db||!key)return [];
  const now=Date.now();
  const rs=await db.prepare('SELECT scope,category,fact,day_hint AS dayHint,created_at,source FROM shared_memory WHERE expires_at>? AND (scope=? OR scope LIKE ?) ORDER BY created_at DESC LIMIT 20')
    .bind(now,`course:${key}`,`course:${key}@%`).all().catch(()=>null);
  return Array.isArray(rs?.results)?rs.results:[];
};

// Always-on compact hot items for prompts: upcoming campus exam/task deadlines + user's closest scopes.
export async function loadSharedFacts(db,savedMem,groupKey=null,{now=Date.now()}={}){
  if(!db)return [];
  try{
    const scopes=scopesFor(savedMem,groupKey);
    const hotRs=await db.prepare("SELECT scope,category,fact,day_hint AS dayHint,source FROM shared_memory WHERE expires_at>? AND scope='campus' AND category IN ('exam','task') ORDER BY created_at DESC LIMIT 2").bind(now).all();
    const hot=Array.isArray(hotRs?.results)?hotRs.results:[];
    let scoped=[];
    if(scopes.length){
      const ph=scopes.map(()=>'?').join(',');
      const scRs=await db.prepare(`SELECT scope,category,fact,day_hint AS dayHint,source,created_at FROM shared_memory WHERE expires_at>? AND scope IN (${ph}) ORDER BY created_at DESC LIMIT 40`).bind(now,...scopes).all();
      scoped=rankFacts(Array.isArray(scRs?.results)?scRs.results:[],scopes,now).slice(0,3);
    }
    return [...scoped,...hot].slice(0,4);
  }catch{return []}
}

// On-demand shared knowledge search: Japanese bigram + keyword overlap scoring over active rows.
export function makeSharedDbSearch(db,{savedMem=null,groupKey=null,rankByScope=false}={}){
  return async(q='',limit=6)=>{
    if(!db)return [];
    const nowTs=Date.now(),kw=String(q||'').trim();
    const rs=await db.prepare('SELECT scope,category,fact,day_hint AS dayHint,source,created_at FROM shared_memory WHERE expires_at>? ORDER BY created_at DESC LIMIT 300').bind(nowTs).all().catch(()=>null);
    let rows=Array.isArray(rs?.results)?rs.results:[];
    if(rankByScope){
      const near=scopesFor(savedMem,groupKey);
      rows=rankFacts(rows,near,nowTs);
    }
    if(!kw)return rows.slice(0,limit);
    return rows
      .map(r=>({r,score:scoreJapaneseOverlap(kw,`${r.scope||''} ${r.category||''} ${r.dayHint||''} ${r.fact||''}`)}))
      .filter(x=>x.score>=1.5)
      .sort((a,b)=>b.score-a.score||(!rankByScope?Number(a.r.lastYear)-Number(b.r.lastYear):0)||(b.r.created_at||0)-(a.r.created_at||0))
      .slice(0,limit)
      .map(x=>x.r);
  };
}

export async function saveUserSharedFact(db,{scope,category,fact,dayHint='',now=Date.now(),ttlMs}){
  if(!db||!fact)return;
  await db.prepare("INSERT INTO shared_memory(scope,category,fact,day_hint,created_at,expires_at,source) VALUES(?,?,?,?,?,?,'user')")
    .bind(scope,category,fact,dayHint,now,now+ttlMs).run().catch(()=>{});
  if(now-lastMemoryPrune>=MEMORY_PRUNE_MS){
    lastMemoryPrune=now;
    await db.prepare('DELETE FROM shared_memory WHERE expires_at<?').bind(now).run().catch(()=>{});
  }
}

// Hierarchical study pace (cohort > subDept > dept > campus): prefers week-bucketed pace_obs (>=3 distinct users),
// falling back to legacy shared_pace until pace_obs accumulates enough users.
export async function loadSharedPace(db,savedMem,{now=Date.now()}={}){
  const sharedPace={lesson:null,unit:null,courses:[],courseCounts:[],lastYearHints:[]};
  if(!db)return sharedPace;
  try{
    const tierScopes=[
      savedMem?.cohort?`cohort:${savedMem.cohort}`:null,
      savedMem?.subDept?`dept:${savedMem.subDept}`:null,
      savedMem?.dept?`dept:${savedMem.dept}`:null,
      'campus'
    ].filter(Boolean);
    const curWeeks=recentWeekKeys(now,2);
    const lyWeeks=lastYearWindowWeekKeys(now,2);
    const phS=tierScopes.map(()=>'?').join(',');
    const phW=[...curWeeks,...lyWeeks].map(()=>'?').join(',');
    const obsRs=await db.prepare(`SELECT week_key,scope,kind,book,user_hash,max_value FROM pace_obs WHERE scope IN (${phS}) AND week_key IN (${phW})`).bind(...tierScopes,...curWeeks,...lyWeeks).all().catch(()=>null);
    const obsRows=Array.isArray(obsRs?.results)?obsRs.results:[];
    const curWeekSet=new Set(curWeeks);
    const pickObs=(rows,source)=>{
      for(const sc of tierScopes){
        for(const [k,field] of [['lesson','lesson'],['unit','unit']]){
          if(sharedPace[field])continue;
          const byUser=new Map();
          const bookCounts=new Map();
          for(const r of rows){
            if(r.scope!==sc||r.kind!==k)continue;
            const prev=byUser.get(r.user_hash)||0;
            if(Number(r.max_value)>prev)byUser.set(r.user_hash,Number(r.max_value));
            bookCounts.set(r.book,(bookCounts.get(r.book)||0)+1);
          }
          if(byUser.size>=3){
            const med=medianOf([...byUser.values()]);
            const topBook=[...bookCounts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]||'default';
            if(med>=1){
              sharedPace[field]=k==='lesson'?{book:topBook,lesson:med,scope:sc,source,users:byUser.size}:{bookId:topBook,unit:med,scope:sc,source,users:byUser.size};
            }
          }
        }
      }
    };
    pickObs(obsRows.filter(r=>curWeekSet.has(r.week_key)),'pace_obs_this_year');
    pickObs(obsRows.filter(r=>!curWeekSet.has(r.week_key)),'pace_obs_last_year');

    const sinceTs=now-14*86400000;
    const lyStart=now-(365+14)*86400000,lyEnd=now-(365-14)*86400000;
    const prs=await db.prepare(`SELECT scope,kind,value,count,updated_at FROM shared_pace WHERE ((updated_at>?) OR (updated_at BETWEEN ? AND ?)) AND scope IN (${phS}) ORDER BY (updated_at>?) DESC, updated_at DESC, count DESC LIMIT 40`).bind(sinceTs,lyStart,lyEnd,...tierScopes,sinceTs).all();
    const rows=Array.isArray(prs?.results)?prs.results:[];
    const thisYearRows=rows.filter(r=>r.updated_at>sinceTs);
    const lastYearRows=rows.filter(r=>r.updated_at<=sinceTs);
    const pickFrom=(list,source)=>{
      for(const sc of tierScopes){
        if(!sharedPace.lesson){
          const hit=list.find(r=>r.scope===sc&&r.kind==='lesson');
          if(hit){const [bk,ln]=String(hit.value||'').split(':');if(Number(ln)>=1)sharedPace.lesson={book:bk||'default',lesson:Number(ln),scope:sc,source,count:Number(hit.count)||0}}
        }
        if(!sharedPace.unit){
          const hit=list.find(r=>r.scope===sc&&r.kind==='unit');
          if(hit){const [bk,un]=String(hit.value||'').split(':');if(Number(un)>=1)sharedPace.unit={bookId:bk||'default',unit:Number(un),scope:sc,source,count:Number(hit.count)||0}}
        }
      }
    };
    pickFrom(thisYearRows,'this_year');
    pickFrom(lastYearRows,'last_year_window');
    const seenC=new Set();
    for(const sc of tierScopes){
      for(const r of thisYearRows.filter(x=>x.scope===sc&&x.kind==='course')){
        if(!seenC.has(r.value)&&sharedPace.courses.length<4){seenC.add(r.value);sharedPace.courses.push(r.value);sharedPace.courseCounts.push({value:r.value,count:Number(r.count)||0,scope:sc})}
      }
    }
    sharedPace.lastYearHints=lastYearRows.slice(0,5).map(r=>({scope:r.scope,kind:r.kind,value:r.value,count:r.count}));
  }catch{}
  return sharedPace;
}

// Writes pace_obs + shared_pace observations for a turn in a single D1 batch.
export async function recordPaceBumps(db,snapMem,uHash,{now=Date.now()}={}){
  if(!db||!snapMem||!uHash)return 0;
  const scopes=['campus',snapMem?.dept?`dept:${snapMem.dept}`:null,snapMem?.subDept?`dept:${snapMem.subDept}`:null,snapMem?.cohort?`cohort:${snapMem.cohort}`:null].filter(Boolean);
  const bumps=[];
  const ls=snapMem?.studyProgress?.lesson;
  if(ls?.lesson&&ls.at&&now-ls.at<60000){
    const bk=ls.book||'default';
    bumps.push(['lesson',`${bk}:${ls.lesson}`,bk,Number(ls.lesson)]);
  }
  const un=snapMem?.studyProgress?.unit;
  if(un?.unit&&un.at&&now-un.at<60000){
    const bk=un.bookId||'default';
    bumps.push(['unit',`${bk}:${un.unit}`,bk,Number(un.unit)]);
  }
  const rc=snapMem?.recentCourses?.[0];
  if(rc?.base&&rc.at&&now-rc.at<60000)bumps.push(['course',rc.base,'',0]);
  if(!bumps.length)return 0;
  const wk=isoWeekKey(now);
  const stmts=[];
  for(const [kind,val,bk,numVal] of bumps){
    for(const sc of scopes){
      if((kind==='lesson'||kind==='unit')&&numVal>=1){
        stmts.push(db.prepare('INSERT INTO pace_obs(week_key,scope,kind,book,user_hash,max_value,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(week_key,scope,kind,book,user_hash) DO UPDATE SET max_value=MAX(pace_obs.max_value,excluded.max_value),updated_at=excluded.updated_at').bind(wk,sc,kind,bk,uHash,numVal,now));
      }
      stmts.push(db.prepare('INSERT INTO shared_pace(scope,kind,value,count,updated_at) VALUES(?,?,?,1,?) ON CONFLICT(scope,kind,value) DO UPDATE SET count=count+1,updated_at=excluded.updated_at').bind(sc,kind,val,now));
    }
  }
  if(!stmts.length)return 0;
  await db.batch(stmts).catch(()=>{});
  return stmts.length;
}

export async function recordPrediction(db,{kind,predicted,actual,hit,now=Date.now()}){
  if(!db)return;
  await db.prepare('INSERT INTO prediction_log(kind,predicted,actual,hit,at) VALUES(?,?,?,?,?)')
    .bind(kind,String(predicted),actual,hit,now).run().catch(()=>{});
}

export const _test={reset(){lastMemoryPrune=0}};
