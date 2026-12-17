// Hourly/daily rate caps for /ai endpoints backed by D1 file_guard.
export const AI_ASK_PER_HOUR=Number(process.env.AI_ASK_PER_HOUR||60);
export const AI_MODEL_PER_DAY=Number(process.env.AI_MODEL_PER_DAY||200);

const hourKey=now=>new Date(now+9*3600e3).toISOString().slice(0,13);
const dayKey=now=>new Date(now+9*3600e3).toISOString().slice(0,10);

export async function underCap(db,key,limit,ttlMs,now=Date.now()){
  if(!db||!Number.isFinite(limit)||limit<=0)return true;
  try{
    const row=await db.prepare('SELECT n,until FROM file_guard WHERE k=?').bind(key).first();
    if(row&&row.until>now&&Number(row.n)>=limit)return false;
    if(row&&row.until<=now)await db.prepare('DELETE FROM file_guard WHERE k=?').bind(key).run();
    await db.prepare('INSERT INTO file_guard(k,n,until) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET n=n+1').bind(key,now+ttlMs).run();
    return true;
  }catch{return false}
}

export const aiAskAllowed=(db,now=Date.now())=>underCap(db,`aiask:${hourKey(now)}`,AI_ASK_PER_HOUR,3600e3+60e3,now);
export const aiModelAllowed=(db,now=Date.now())=>underCap(db,`aimodel:${dayKey(now)}`,AI_MODEL_PER_DAY,86400e3+3600e3,now);
export const RULES_ONLY_LLM=new Proxy({},{get:(_,k)=>k==='then'?undefined:async()=>({status:'unavailable',reason:'llm_off'})});
export const AI_BUSY='現在アクセスが集中しているため、少し時間をおいてからお試しください。';
