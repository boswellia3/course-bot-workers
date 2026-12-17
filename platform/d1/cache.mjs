// AI caches (ai_briefs, verdict_cache, deep_cache) and model quota (file_guard) in D1.
// Write-reduction rule:
//   - d1FrontierQuota skips all D1 reads and writes when both dailyGlobal and dailyPerUser are unbounded.
import {hash16} from '../../shared/hash.mjs';
import {scoreJapaneseOverlap} from '../../shared/text-match.mjs';

export const d1Briefs=db=>db?{
  async get(k){
    const r=await db.prepare('SELECT text,model,at FROM ai_briefs WHERE k=?').bind(k).first();
    return r?{text:r.text,model:r.model,at:Number(r.at)}:null;
  },
  async put(k,v){
    await db.prepare('INSERT INTO ai_briefs(k,text,model,at) VALUES(?,?,?,?) ON CONFLICT(k) DO UPDATE SET text=excluded.text,model=excluded.model,at=excluded.at')
      .bind(k,String(v.text).slice(0,1600),String(v.model||''),Number(v.at)||Date.now()).run();
  }
}:null;

export function d1VerdictCache(db){
  if(!db)return null;
  return {
    async get(k){const row=await db.prepare('SELECT text FROM verdict_cache WHERE k=?').bind(k).first().catch(()=>null);return row?.text||null},
    async set(k,text){await db.prepare('INSERT INTO verdict_cache(k,text,at) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET text=excluded.text,at=excluded.at').bind(k,text,Date.now()).run().catch(()=>{})}
  };
}

// When both limits are Infinity, skip D1 reads/writes completely.
export function d1FrontierQuota(db,{bucket='line',dailyGlobal=Infinity,dailyPerUser=Infinity,failOpen=true}={}){
  if(!db)return null;
  return {
    async allow(userId){
      if(!Number.isFinite(dailyGlobal)&&!Number.isFinite(dailyPerUser))return true;
      try{
        const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
        const until=Date.now()+2*86400000;
        const gKey=`frontier:${bucket}:day:${day}`;
        const uKey=userId&&Number.isFinite(dailyPerUser)?`frontier:${bucket}:u:${hash16(userId)}:${day}`:null;
        if(Number.isFinite(dailyGlobal)){
          const gRow=await db.prepare('SELECT n FROM file_guard WHERE k=?').bind(gKey).first();
          if((gRow?.n||0)>=dailyGlobal)return false;
        }
        const stmts=[];
        if(uKey){
          const uRow=await db.prepare('SELECT n FROM file_guard WHERE k=?').bind(uKey).first();
          if((uRow?.n||0)>=dailyPerUser)return false;
          stmts.push(db.prepare('INSERT INTO file_guard(k,n,until) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET n=n+1,until=excluded.until').bind(uKey,until));
        }
        if(Number.isFinite(dailyGlobal)){
          stmts.push(db.prepare('INSERT INTO file_guard(k,n,until) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET n=n+1,until=excluded.until').bind(gKey,until));
        }
        if(stmts.length)await db.batch(stmts);
        return true;
      }catch{return failOpen}
    }
  };
}

export function d1DeepCache(db){
  return {
    async lookup(q,topicId=''){
      if(!db)return '';
      try{
        const rs=await db.prepare('SELECT topic,query,answer,created_at FROM deep_cache ORDER BY created_at DESC LIMIT 80').all();
        const rows=Array.isArray(rs?.results)?rs.results:[];
        if(!rows.length)return '';
        const scored=rows.map(r=>{
          let s=scoreJapaneseOverlap(q,`${r.query||''} ${r.answer||''}`);
          if(topicId&&r.topic===topicId)s+=4;
          return {r,s};
        }).filter(x=>x.s>=3).sort((a,b)=>b.s-a.s||(b.r.created_at||0)-(a.r.created_at||0));
        if(scored[0]?.r?.answer)return String(scored[0].r.answer).slice(0,550);
      }catch{}
      return '';
    },
    async save(q,topicId,ans){
      if(!db)return;
      try{
        await db.prepare('INSERT INTO deep_cache(topic,query,answer,created_at) VALUES(?,?,?,?)').bind(String(topicId||''),String(q||'').slice(0,200),String(ans||'').slice(0,750),Date.now()).run();
      }catch{}
    }
  };
}
