// Per-user D1 state (sessions, usage, user_memory) and webhook deduplication (seen).
// Write-reduction rules:
//   - sessions / usage / user_memory are only written when their serialized JSON actually changed, and batched together.
//   - DELETE cleanups on seen and ai:% sessions are throttled per Worker isolate so warm requests don't pay a write every turn.
import {createHash} from 'node:crypto';
import {hash16} from '../../shared/hash.mjs';

const SEEN_PRUNE_MS=10*60*1000;
const AI_SESSION_PRUNE_MS=60*60*1000;
let lastSeenPrune=0;
let lastAiSessionPrune=0;

const parseJson=raw=>{if(!raw)return null;try{return JSON.parse(raw)}catch{return null}};

export async function loadSession(db,userId){
  if(!db||!userId)return null;
  const row=await db.prepare('SELECT data FROM sessions WHERE user=?').bind(userId).first().catch(()=>null);
  return parseJson(row?.data);
}

export async function saveSessionIfChanged(db,userId,next,prev,{now=Date.now()}={}){
  if(!db||!userId||!next)return false;
  const nextJson=JSON.stringify(next);
  if(prev&&nextJson===JSON.stringify(prev))return false;
  await db.prepare('INSERT INTO sessions(user,data,at) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET data=excluded.data,at=excluded.at')
    .bind(userId,nextJson,now).run().catch(()=>{});
  return true;
}

// Loads session, usage (with legacy hash16 key migration), and user_memory for a LINE user.
export async function loadUserState(db,userId){
  const hashed=userId?hash16(userId):null;
  if(!db||!userId)return {saved:null,used:null,savedMem:null,hashed,fromHash:false};
  const [sRow,uRs,mRow]=await Promise.all([
    db.prepare('SELECT data FROM sessions WHERE user=?').bind(userId).first().catch(()=>null),
    db.prepare('SELECT user,data FROM usage WHERE user IN (?,?)').bind(userId,hashed).all().catch(()=>null),
    db.prepare('SELECT data FROM user_memory WHERE user=?').bind(userId).first().catch(()=>null),
  ]);
  const uRow=uRs?.results?.find(x=>x.user===userId)||uRs?.results?.[0]||null;
  return {
    saved:parseJson(sRow?.data),
    used:parseJson(uRow?.data),
    savedMem:parseJson(mRow?.data),
    hashed,
    fromHash:Boolean(uRow&&uRow.user!==userId),
  };
}

// Writes only the changed user state rows, in a single D1 batch.
export async function saveUserState(db,userId,{session,prevSession,usage,prevUsage,memory,prevMemory,fromHash=false,hashed=null,now=Date.now()}){
  if(!db||!userId)return 0;
  const stmts=[];
  if(session){
    const sJson=JSON.stringify(session);
    if(!prevSession||sJson!==JSON.stringify(prevSession)){
      stmts.push(db.prepare('INSERT INTO sessions(user,data,at) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET data=excluded.data,at=excluded.at').bind(userId,sJson,now));
    }
  }
  if(usage){
    const uJson=JSON.stringify(usage);
    if(fromHash||!prevUsage||uJson!==JSON.stringify(prevUsage)){
      if(fromHash&&hashed)stmts.push(db.prepare('DELETE FROM usage WHERE user=?').bind(hashed));
      stmts.push(db.prepare('INSERT INTO usage(user,data,at) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET data=excluded.data,at=excluded.at').bind(userId,uJson,now));
    }
  }
  if(memory){
    const mJson=JSON.stringify(memory);
    if(!prevMemory||mJson!==JSON.stringify(prevMemory)){
      stmts.push(db.prepare('INSERT INTO user_memory(user,data,at) VALUES(?,?,?) ON CONFLICT(user) DO UPDATE SET data=excluded.data,at=excluded.at').bind(userId,mJson,now));
    }
  }
  if(!stmts.length)return 0;
  await db.batch(stmts);
  return stmts.length;
}

// Returns true if this event key is new (and records it), false if already seen.
export async function claimEvent(db,key,{now=Date.now()}={}){
  if(!db||!key)return true;
  const r=await db.prepare('INSERT OR IGNORE INTO seen(id,at) VALUES(?,?)').bind(key,now).run();
  return Boolean(r?.meta?.changes);
}

// Ignore accidental double-taps (same user + same query within 4 seconds).
export async function claimTap(db,userId,qText,{now=Date.now()}={}){
  if(!db||!userId||!qText)return true;
  const bucket=Math.floor(now/4000);
  const dKey='tap:'+createHash('sha256').update(`${userId}|${qText}|${bucket}`).digest('hex').slice(0,24);
  const dr=await db.prepare('INSERT OR IGNORE INTO seen(id,at) VALUES(?,?)').bind(dKey,now).run().catch(()=>({meta:{changes:1}}));
  return Boolean(dr?.meta?.changes);
}

export async function pruneSeenIfDue(db,{now=Date.now(),intervalMs=SEEN_PRUNE_MS}={}){
  if(!db||now-lastSeenPrune<intervalMs)return false;
  lastSeenPrune=now;
  await db.prepare('DELETE FROM seen WHERE at<?').bind(now-86400000).run().catch(()=>{});
  return true;
}

export async function pruneAiSessionsIfDue(db,{now=Date.now(),intervalMs=AI_SESSION_PRUNE_MS}={}){
  if(!db||now-lastAiSessionPrune<intervalMs)return false;
  lastAiSessionPrune=now;
  await db.prepare("DELETE FROM sessions WHERE user LIKE 'ai:%' AND at<?").bind(now-7*86400000).run().catch(()=>{});
  return true;
}

export const _test={reset(){lastSeenPrune=0;lastAiSessionPrune=0}};
