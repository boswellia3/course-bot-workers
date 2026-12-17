// The bot does not log into university LMS/portal systems; users paste or type their classes ("月2 線形代数学B", one per line or
// separated by 、). Each entry is matched to the course catalog and stored in user memory (memory.schedule, tier 'told').

const SEG_SPLIT=/[\n、,，;；\/／]+/;
const SLOT_HEAD=/^([月火水木金土])(?:曜(?:日)?)?\s*([1-6])\s*(?:限|時限|コマ)?\s*[:：.\-]?\s*(.+)$/;
const SLOT_TAIL=/^(.+?)\s*[（(]?\s*([月火水木金土])(?:曜(?:日)?)?\s*([1-6])\s*(?:限|時限)?\s*[)）]?$/;

// [{slot:'月2'|null, name}] when the text looks like a timetable, otherwise null.
export function parseTimetable(text){
  const t=String(text||'').normalize('NFKC').trim();
  if(t.length<8||t.length>1500||/[?？]/.test(t))return null;
  const segs=t.split(SEG_SPLIT).map(s=>s.trim()).filter(Boolean);
  if(segs.length<2)return null;
  const out=[];
  for(const s of segs){
    let m=s.match(SLOT_HEAD);
    if(m){out.push({slot:`${m[1]}${m[2]}`,name:m[3].replace(/\s+/g,' ').trim()});continue}
    m=s.match(SLOT_TAIL);
    if(m){out.push({slot:`${m[2]}${m[3]}`,name:m[1].trim()});continue}
    out.push({slot:null,name:s.replace(/\s+/g,' ').trim()});
  }
  const withSlot=out.filter(x=>x.slot).length;
  // Two or more "曜日+限 講義名", or three or more short lines (a list of class names).
  if(withSlot>=2)return out.filter(x=>x.name.length>=2&&x.name.length<=40);
  if(t.includes('\n')&&out.length>=3&&out.every(x=>x.name.length<=30))return out;
  return null;
}

const currentTerm=(now=Date.now())=>{const mo=new Date(now+9*3600e3).getUTCMonth()+1;return mo>=4&&mo<=9?'前期':'後期'};

// One class for an entry: of the hits for its name, the section that meets on that day and period this term, then one
// named for the person's class code (1A01 …); without a day and period, the first hit (the class itself, not a section).
export function pickSection(hits,{slot=null,cohort=null,teacher=null,now=Date.now(),name=''}={}){
  let list=Array.isArray(hits)?hits:[];
  // Re-take classes only when the timetable says so; a longer title that only contains the name (歴史学 → 歴史学特論演習)
  const retake=/再履|単位未修得/.test(String(name));
  {const reg=list.filter(c=>retake||!/再履修|単位未修得/.test(String(c.name||'')));if(reg.length)list=reg}
  {const key=s=>String(s||'').normalize('NFKC').replace(/[\s（）()［］\[\]・]/g,'');const want=key(name);
   if(want){const exact=list.filter(c=>{const b=key(c.base||c.name);return b===want||b.startsWith(want)&&/^[ＡＢＣＤABCDＩIⅠⅡ0-9０-９]*$/.test(b.slice(want.length))});if(exact.length)list=exact;
   else if(want.length<=6&&list.length&&list.every(c=>key(c.base||c.name).length>=want.length+3))return null}}
  if(!list.length)return null;
  const term=currentTerm(now);
  // Normalize common kanji variants (高/髙, 崎/﨑, 辺/邊, 斎/齋, etc.) between timetables and syllabi.
  const nm=s=>String(s||'').normalize('NFKC').replace(/\s+/g,'').replace(/[髙﨑邊邉齋齊濵德]/g,ch=>({髙:'高',﨑:'崎',邊:'辺',邉:'辺',齋:'斎',齊:'斎',濵:'浜',德:'徳'})[ch]||ch);
  const t=nm(teacher);
  const byTeacher=c=>t.length>=2&&(Array.isArray(c.teachers)?c.teachers:[]).some(x=>{const n=nm(x);return n&&(n.includes(t)||t.includes(n))});
  const atSlot=c=>slot&&nm(c.schedule).replace(/曜/g,'').includes(slot);
  // The teacher on the timetable names the section even where the day and period are listed differently
  if(t){const mine=list.filter(byTeacher);if(mine.length){const both=mine.filter(atSlot);const pool=both.length?both:mine;
    const inTerm=pool.filter(c=>String(c.term||'').includes(term));return (inTerm.length?inTerm:pool)[0]}}
  let pool=list.filter(c=>String(c.term||'').includes(term));
  if(!pool.length)pool=list;
  // A day and period that no section of the class meets at: the class itself, not a guessed section (no teacher shown).
  if(slot){const at=pool.filter(atSlot);if(at.length)pool=at;else return {...pool[0],slotMissed:true}}
  if(cohort){const mine=pool.filter(c=>String(c.name||'').normalize('NFKC').includes(cohort));if(mine.length)pool=mine}
  const teachersLeft=new Set(pool.map(c=>(Array.isArray(c.teachers)?c.teachers[0]:'')||''));
  return teachersLeft.size>1?{...pool[0],ambiguous:true}:pool[0];
}

export function timetableMessage(rows,missing,{cohort=null,cohortLabel=''}={}){
  const lines=rows.map(r=>`・${r.slot?`${r.slot} `:''}${r.title}${r.teacher?`（${r.teacher}）`:''}${r.exams?`　過去問 ${r.exams}件`:''}`);
  let msg=`時間割として覚えた（今学期のあいだ）：\n${lines.join('\n')}`;
  if(missing.length)msg+=`\n\n見つからなかった：${missing.join('、')}（正式な講義名で送り直してくれたら足す）`;
  if(cohort)msg+=`\n\n君は ${cohort}${cohortLabel?`（${cohortLabel}）`:''}のクラスっぽい。違ったら教えて。`;
  msg+='\n\nこれからは、この講義の過去問・資料・同じクラスの人の話を先に出すね。';
  return msg;
}
