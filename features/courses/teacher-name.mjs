// Teacher-name display helpers with no dependencies, so every renderer can use them
// without creating an import cycle (study -> verdict -> formatter -> flex -> study).
export const PLACEHOLDER_TEACHER=/(?:授業担当教員|担当教員|関係\s*教員|関連教員|指導教員|教員全員|全教員|研究科教員|講座教員|コース教員|学科教員|専攻\s*教員|未定)$/;

/** Strip generic non-human placeholder labels when real instructor names are present. */
export function cleanTeachers(teachers){
  const list=(teachers||[]).map(t=>String(t||'').trim()).filter(Boolean);
  if(!list.length)return [];
  const humans=list.filter(t=>!PLACEHOLDER_TEACHER.test(t.replace(/[\s　]+/g,' ')));
  return humans.length?humans:list;
}

export const surname=t=>String(t||'').trim().split(/[\s　]+/)[0];

/**
 * Format a teacher name as a polite label (avoids duplicate suffixes or generic placeholders).
 * Returns '' for generic placeholders so callers can fall back to a plain phrase.
 */
export function teacherLabel(name){
  const t=String(name||'').replace(/[\s　]+/g,' ').trim();
  if(!t||PLACEHOLDER_TEACHER.test(t))return '';
  const bare=t.replace(/(?:先生|教授|教員|せんせい)+$/,'').trim();
  return bare?`${bare}先生`:'';
}

/** 「藤原先生・田中先生」 from a teacher list (placeholders dropped, 5+ shortened). */
export function teacherDisplay(teachers,{short=true}={}){
  const list=cleanTeachers(teachers).map(t=>short?surname(t):t).map(teacherLabel).filter(Boolean);
  if(!list.length)return '';
  return list.length>=5?`${list[0]}ほか${list.length-1}名`:list.join('・');
}
