// Tracks anonymous page/course view counts (total, recent 14-day distinct users, and live viewers).
// Computed purely from user navigation events with no LLM involvement.

export const RECENT_DAYS=14;
// The fewest people shown as a number; below this only the total is said.
export const MIN_PEOPLE=3;

/** The key a reply counts towards, or null. c:<course group>, en:<book>:<unit>, cn:<book>:<lesson>. */
export function footprintKey(r){
  if(!r||typeof r!=='object')return null;
  if(r.kind==='study'){
    if(r.lb&&r.unit!=null&&/^study_en_(?:lmenu|lunit)$/.test(r.route||'')&&!r.view)return `en:${r.lb}:${r.unit}`;
    const n=r.lesson?.n;if(n!=null&&r.route==='study_lesson')return `cn:${r.book||'vol1'}:${n}`;
    return null;
  }
  const base=r.course?.baseKey;
  if(!base)return null;
  // Openings only: the course map, and the course's first page in the older flow (detail / class list). Taps inside a page do not add.
  if(['coursemap','detail','sections'].includes(r.kind))return `c:${base}`;
  return null;
}

const jstDay=ms=>new Date(ms+9*3600_000).toISOString().slice(0,10);
export const footprintDay=jstDay;
export const LIVE_MS=10*60_000;

/** One line for a card or a reply. fp = {total, people, since, live}
 *  people = distinct people in the last RECENT_DAYS; live = other people who opened it within LIVE_MS (the viewer is not counted). */
export function footprintLine(fp){
  if(!fp||!fp.total)return '';
  const since=fp.since?`${Number(fp.since.slice(5,7))}/${Number(fp.since.slice(8,10))}〜`:'';
  // Shown only when someone besides the viewer is there; the number includes the viewer.
  const live=fp.live>=1?`いま見ている人 ${fp.live+1}人・`:'';
  const dept=fp.dept&&fp.deptPeople>=MIN_PEOPLE?`（うち${fp.dept} ${fp.deptPeople}人）`:'';
  const people=fp.people>=MIN_PEOPLE?`直近2週間 ${fp.people}人${dept}・`:'';
  return `開いた人：${live}${people}のべ${fp.total}回${since?`（${since}）`:''}`;
}

/** D1-backed store. Table: footprints(day, key, user, n, last_at) — see worker/schema.sql. */
export function d1Footprints(db,{now=()=>Date.now()}={}){
  if(!db)return null;
  return {
    async record(key,user){
      if(!key||!user)return;
      const t=now();
      await db.prepare('INSERT INTO footprints(day,key,user,n,last_at) VALUES(?,?,?,1,?) ON CONFLICT(day,key,user) DO UPDATE SET n=n+1,last_at=excluded.last_at').bind(jstDay(t),key,user,t).run();
    },
    /** user: the viewer's hash, left out of the live count. */
    async lookup(key,user='',dept=''){
      if(!key)return null;
      const t=now(),from=jstDay(t-(RECENT_DAYS-1)*86400_000);
      const dRow=dept?await db.prepare('SELECT COUNT(DISTINCT user) AS n FROM footprints WHERE key=? AND day>=?').bind(`${key}@${dept}`,from).first():null;
      const row=await db.prepare('SELECT SUM(n) AS total, MIN(day) AS since, COUNT(DISTINCT CASE WHEN day>=? THEN user END) AS people, COUNT(DISTINCT CASE WHEN last_at>=? AND user<>? THEN user END) AS live FROM footprints WHERE key=?').bind(from,t-LIVE_MS,String(user||''),key).first();
      return row?.total?{total:Number(row.total),people:Number(row.people)||0,since:row.since||null,live:Number(row.live)||0,...(dept?{dept,deptPeople:Number(dRow?.n)||0}:{})}:null;
    }
  };
}

/** In-memory store for tests and the local tools. */
export function memoryFootprints({now=()=>Date.now()}={}){
  const rows=new Map();
  return {
    async record(key,user){if(!key||!user)return;const t=now();const k=`${jstDay(t)}\u0000${key}\u0000${user}`;const r=rows.get(k)||{n:0,last:0};rows.set(k,{n:r.n+1,last:t})},
    async lookup(key,user=''){
      const t=now(),from=jstDay(t-(RECENT_DAYS-1)*86400_000);let total=0,since=null;const people=new Set(),live=new Set();
      for(const [k,r] of rows){const [day,kk,u]=k.split('\u0000');if(kk!==key)continue;total+=r.n;if(!since||day<since)since=day;if(day>=from)people.add(u);if(r.last>=t-LIVE_MS&&u!==user)live.add(u)}
      return total?{total,people:people.size,since,live:live.size}:null;
    }
  };
}
