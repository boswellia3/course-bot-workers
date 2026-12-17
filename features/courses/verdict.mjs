// Teacher display cleanup & causal course verdict generation (0ms deterministic base + optional LLM polish).
// Never invents facts or emits meta-commentary.
import {flagText} from '../chat/formatter.mjs';
// Teacher-name helpers live in their own zero-dependency module so every renderer
// (formatter -> verdict -> study) can use them without an import cycle.
import {PLACEHOLDER_TEACHER,cleanTeachers,surname,teacherLabel,teacherDisplay} from './teacher-name.mjs';
export {PLACEHOLDER_TEACHER,cleanTeachers,surname,teacherLabel,teacherDisplay};

export function displayTeacherNames(c,{full=false}={}){
  const list=cleanTeachers(c?.teachers);
  if(!list.length)return '';
  const shown=full?list.map(t=>t.replace(/[\s　]+/g,' ')):list.map(surname);
  return shown.length>=5?`${shown[0]}ほか${shown.length-1}名`:shown.join('・');
}

export function reviewMediaLabel(reports=[]){
  const kinds=new Set();
  for(const r of reports||[]){
    const u=String(r?.url||r?.sourceURL||r?.sourceUrl||'');
    if(/twitter|x\.com/i.test(u)||r?.sourceLabel==='X')kinds.add('X');
    else if(/note\.com|hatena|ameblo|blog/i.test(u))kinds.add('ブログ');
    else if(r?.campus)kinds.add('外部レビュー');
  }
  const arr=[...kinds];
  if(!arr.length)return '';
  return arr.slice(0,2).join('・');
}

/**
 * Deterministic 2-3 sentence causal summary built strictly from verified catalog/stat/archive facts.
 * Leads with what the course is like (grading format), then unit rate, exams/reference exams, and reviews.
 * Never includes weekday/period clutter or a single teacher name when summarizing a multi-class group.
 */
export function buildDeterministicVerdict(c,counts,{hasReferenceExams=false,reviewMedia='',groupTitle=''}={}){
  if(!c)return '';
  const exams=Number(counts?.exams)||0;
  const reviews=Number(counts?.reviews)||0;
  const a=c.assessmentInfo||{};
  const u=c.unitRate2025?.registered>=5?c.unitRate2025:c.unitRate?.registered>=5?c.unitRate:null;
  const subject=groupTitle||c.base||c.name;
  const parts=[];

  // 1. Lead with what the course is like in plain words
  const att=a.attendance==='none'?'出席点なし':a.attendanceWeight!=null?`出席・平常点${a.attendanceWeight}%`:a.attendance==='heavy'?'出席重視':a.attendance==='light'?'出席は軽め':a.attendance==='some'?'出席・平常点あり':'';
  const rawEval=flagText(c.flags)||[a.exam&&'試験',a.report&&'レポート',a.quiz&&'小テスト',a.presentation&&'発表'].filter(Boolean).join('・');
  const evalParts=rawEval.split('・').filter(Boolean);
  // Avoid duplicate 「出席・出席・平常点あり」 when both flags and attendanceInfo mention 出席.
  const dedupEval=att&&/出席/.test(att)?evalParts.filter(x=>x!=='出席').join('・'):rawEval;
  const bring=a.bringIn===true?'持ち込み可':a.bringIn===false?'持ち込み不可':'';
  const details=[dedupEval,att,bring].filter(Boolean).join('・');

  if(a.exam===false){
    const mode=a.report?'レポート中心':a.presentation?'発表・演習中心':/実験|実習/.test(`${c.name} ${c.assessment||''}`)?'実験・実習中心':'平常評価';
    parts.push(`${subject}は、期末テストがなく${mode}の形式${att?`（${att}）`:''}。`);
  }else if(details){
    parts.push(`${subject}は、${details}の形式。`);
  }

  // 2. Unit pass rate
  if(u){
    const pct=Math.round(u.rate*1000)/10;
    parts.push(`${u.year}年度の単位修得率は${pct}%${u.registered<10?'（少人数参考値）':''}。`);
  }

  // 3. Past exams + reviews
  if(exams===0&&a.exam===false){
    parts.push(hasReferenceExams?'過去問は0件だけど、そもそも期末テストがない形式で、関連の過去問もある。':'過去問は0件だけど、そもそも期末テストがない形式。');
  }else if(exams===0&&hasReferenceExams){
    parts.push('この講義の過去問は0件だけど、関連講義や同じ先生の参考過去問がある。');
  }else if(exams===0){
    parts.push('過去問は未収録。');
  }else{
    parts.push(`過去問は${exams}件ある。`);
  }

  if(counts?.classReviews===0&&Number(counts?.groupReviews)>0){
    const where=reviewMedia?`${reviewMedia}などに`:'';
    parts.push(`このクラスの直接評価は未収録だけど、同じ科目全体では${where}${counts.groupReviews}件ある。`);
  }else if(reviews>0){
    const where=reviewMedia?`${reviewMedia}などに`:'';
    parts.push(`${where}受講者の評価が${reviews}件ある${exams===0&&reviews===1&&a.exam!==false?'（件数が少なく実態は未検証）':''}。`);
  }else if(exams===0&&a.exam!==false){
    parts.push('評価も未収録のため実態は未検証。');
  }

  return parts.join('');
}

const BANNED_META=/システムプロンプト|内部設定|available/i;
const WEEKDAY_CLUTTER=/(?:月|火|水|木|金|土)(?:曜日?|[1-7]限?)/;
const POLITE_END=/(?:です|ます|ました|ません|でしょう)[。！!]?(?:\s|$)/;

/** Fact & style guard for LLM-polished verdicts. Returns null if unsafe or off-tone. */
export function validateVerdict(text,c,counts,{groupOverview=false}={}){
  const clean=String(text||'').replace(/[*#`]/g,'').replace(/\s*\n+\s*/g,'').replace(/\s{2,}/g,' ').trim();
  if(!clean||clean.length<12||clean.length>240)return null;
  if(BANNED_META.test(clean))return null;
  // Enforce consistent casual/plain (常体) tone so verdicts never clash with adjacent conversational lines.
  if(POLITE_END.test(clean))return null;
  // Reject weekday/period clutter unless the course name itself contains it
  if(WEEKDAY_CLUTTER.test(clean)&&!WEEKDAY_CLUTTER.test(String(c?.base||c?.name||'')))return null;
  // In subject-wide overview mode, never claim a single teacher teaches the whole subject
  if(groupOverview&&/(?:担当で|担当は|先生が担当)/.test(clean))return null;
  // Reject invented percentages that don't match the course's actual unit rate, attendance weight, or syllabus assessment text
  const u=c?.unitRate2025?.registered>=5?c.unitRate2025:c?.unitRate?.registered>=5?c.unitRate:null;
  const assessPcts=[...String(c?.assessment||'').matchAll(/(\d+(?:\.\d+)?)\s*[%％]/g)].map(m=>m[1]);
  const allowedPcts=new Set([u?String(Math.round(u.rate*1000)/10):null,u?String(Math.round(u.rate*100)):null,c?.assessmentInfo?.attendanceWeight!=null?String(c.assessmentInfo.attendanceWeight):null,...assessPcts].filter(Boolean));
  for(const m of clean.matchAll(/(\d+(?:\.\d+)?)\s*[%％]/g)){
    if(!allowedPcts.has(m[1]))return null;
  }
  const exams=Number(counts?.exams)||0;
  if(exams===0&&/(?:過去問(?:が|は)?\s*[1-9]\d*\s*件)/.test(clean))return null;
  return clean;
}

export function verdictFactsForLlm(c,counts,{hasReferenceExams=false,reviewMedia='',sampleExcerpt='',group=null}={}){
  const u=c?.unitRate2025?.registered>=5?c.unitRate2025:c?.unitRate?.registered>=5?c.unitRate:null;
  const a=c?.assessmentInfo||{};
  const subjectLine=group
    ?`科目: ${group.title}（科目全体・複数クラス。特定の教員1人の名前は出さない）`
    :`科目: ${c.base||c.name}${displayTeacherNames(c,{full:true})?`（担当: ${displayTeacherNames(c,{full:true})}）`:''}`;
  return [
    subjectLine,
    u?`単位修得率: ${u.year}年度 ${Math.round(u.rate*1000)/10}%（${u.registered}人中${u.earned}人）`:'単位修得率: 統計なし',
    `評価方法(公式): ${c.assessment||'未収録'}`,
    `評価構造: 試験=${a.exam===true?'あり':a.exam===false?'なし':'不明'}, レポート=${a.report?'あり':'なし'}, 出席=${a.attendance||'不明'}${a.attendanceWeight!=null?`(${a.attendanceWeight}%)`:''}, 持ち込み=${a.bringIn===true?'可':a.bringIn===false?'不可':'不明'}`,
    `過去問件数: ${Number(counts?.exams)||0}件${hasReferenceExams?'（関連の過去問あり）':''}`,
    `ユーザー評価件数: ${Number(counts?.reviews)||0}件${reviewMedia?`（出典: ${reviewMedia}）`:''}${sampleExcerpt?` / 抜粋: ${sampleExcerpt.slice(0,80)}`:''}`,
  ].join('\n');
}
