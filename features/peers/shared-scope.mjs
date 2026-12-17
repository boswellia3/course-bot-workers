// Scope hierarchy from closest group outward: cohort (e.g. 1A01) -> dept@year -> dept -> year -> campus.
// User-contributed facts persist for one year so seasonal notes can resurface the following year,
// with current-year facts ranked first.

const DAY=86400000;
export const USER_FACT_TTL=380*DAY;     // a year and two weeks, so last year's same weeks are still there
export const RECENT_WINDOW=30*DAY;      // this year's facts: the last month
export const LAST_YEAR_WINDOW=21*DAY;   // last year's facts: within three weeks of today's date a year ago

// The scopes for this person, closest first.
export function scopesFor(mem,groupKey=null){
  const out=[];const add=s=>{if(s&&!out.includes(s))out.push(s)};
  if(groupKey)add(`course:${groupKey}`);
  if(mem?.cohort)add(`cohort:${mem.cohort}`);
  const y=Number(mem?.year)||0;
  for(const d of [mem?.subDept,mem?.dept]){if(!d)continue;if(y)add(`dept:${d}@${y}`);add(`dept:${d}`)}
  if(y)add(`year:${y}`);
  return out;
}

// The scope a told fact is saved under: a department-wide fact is narrowed to the teller's year when it is known
// (1回生の話を3回生に出さない).
export function userScope(scope,mem){
  const s=String(scope||'campus');const y=Number(mem?.year)||0;
  if(y&&/^dept:[^@]+$/.test(s))return `${s}@${y}`;
  return s;
}

// Whether a row is in season: from this year (the last month) or from last year around today's date.
export function season(row,now=Date.now()){
  if(row?.source!=='user')return {ok:true,lastYear:false};
  const age=now-Number(row?.created_at||0);
  if(age>=0&&age<=RECENT_WINDOW)return {ok:true,lastYear:false};
  if(Math.abs(age-365*DAY)<=LAST_YEAR_WINDOW)return {ok:true,lastYear:true};
  return {ok:false,lastYear:false};
}

// Rows in season, closest scope first, this year before last year, newest first. lastYear is marked on each row.
export function rankFacts(rows,scopes,now=Date.now()){
  const rank=s=>{const i=scopes.indexOf(String(s||''));return i<0?scopes.length:i};
  return (Array.isArray(rows)?rows:[])
    .map(r=>({r,s:season(r,now)})).filter(x=>x.s.ok)
    .map(x=>({...x.r,lastYear:x.s.lastYear}))
    .sort((a,b)=>rank(a.scope)-rank(b.scope)||Number(a.lastYear)-Number(b.lastYear)||Number(b.created_at||0)-Number(a.created_at||0));
}

// Formats a scope key into a readable Japanese label (e.g. "工学部 1回生", "1A01のクラス").
export function scopeLabel(sc){
  const s=String(sc||'');
  if(s.startsWith('cohort:'))return `${s.slice(7)}のクラス`;
  if(s.startsWith('dept:')){const [d,y]=s.slice(5).split('@');return y?`${d} ${y}回生`:d}
  if(s.startsWith('year:'))return `${s.slice(5)}回生`;
  if(s.startsWith('course:'))return s.slice(7);
  return 'このbotの利用者全体';
}
