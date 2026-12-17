// Structured reading of the official syllabus assessment text. Rules only; evidence kept as a short excerpt.
const num=s=>{const m=String(s).match(/(\d{1,3})\s*(?:%|％|点|割)/);if(!m)return null;let v=Number(m[1]);if(/割/.test(m[0]))v*=10;return v>100?null:v};
const ATT=/(?:出席|出欠|平常点|授業への参加|参加状況|参加度|受講態度|授業態度|出席状況|授業への貢献|参加態度)/;
export function readAssessment(text,flags=''){
  const a=String(text||'').normalize('NFKC');
  const has=re=>re.test(a);
  const r={attendance:null,attendanceWeight:null,exam:null,report:null,presentation:null,quiz:null,bringIn:null,evidence:''};
  if(!a)return r;
  // attendance
  if(!ATT.test(a))r.attendance='none';
  else{
    const seg=a.match(new RegExp(ATT.source+'[^。．\\n]{0,40}'));
    const w=seg?num(seg[0]):null;r.attendanceWeight=w;
    if(has(/出席(?:は|を)(?:評価|成績)(?:に(?:は)?)?(?:含め|入れ|考慮し)?(?:ない|ません)|出席点(?:は|を)?(?:ない|設けない|付けない)|出席(?:のみ|だけ)では(?:評価|単位)しない/))r.attendance='light';
    else if(has(/(?:平常点|出席)(?:のみ|だけ)(?:で|により|によって|による)|欠席.{0,6}(?:不可|失格|単位(?:を)?認め)|出席(?:必須|を重視|を厳しく|は必須)|出席(?:率|回数)が.{0,6}(?:未満|以下|に満たない).{0,8}(?:不可|失格|評価しない|認めない)/))r.attendance='heavy';
    else if(w!=null)r.attendance=w<=20?'light':w>=50?'heavy':'some';
    else r.attendance='some';
    if(seg)r.evidence=seg[0].slice(0,60);
  }
  const f=String(flags||'');
  r.exam=f.includes('F')||f.includes('M')||f.includes('E')||has(/(?:期末|中間|定期|筆記|学期末)?試験|テスト(?!は行わない|は実施しない|なし)/)&&!has(/試験(?:は|を)(?:行わない|実施しない|課さない|しない)/);
  if(has(/試験(?:は|を)(?:行わない|実施しない|課さない|しない)|試験(?:なし|無し)/))r.exam=false;
  r.report=f.includes('R')||has(/レポート|報告書|論文/);
  r.presentation=f.includes('P')||has(/発表|プレゼン|報告(?:を|の)(?:行|担当)/);
  r.quiz=f.includes('Q')||has(/小テスト|クイズ|確認テスト|ミニテスト/);
  if(has(/持ち?込み?(?:は)?(?:可|自由|OK|を認め|可能|できる)/))r.bringIn=true;
  else if(has(/持ち?込み?(?:は)?(?:不可|禁止|できない|認めない)/))r.bringIn=false;
  return r;
}
// Match one course against a criteria object (from the model or from rules). null fields are ignored.
export function matchesCriteria(c,q){
  const s=c.assessmentInfo;if(!s)return false;
  // Student-record tags are an alternative source: a course matches if the official text satisfies the structured part, or a tagged record says so.
  // The pass-rate condition is official and applies regardless of tags.
  // Pass-rate searches are for students choosing lectures: need a real class size, and skip graduate courses unless asked for a 研究科.
  if(q.rate&&!(c.unitRate&&c.unitRate.registered>=20))return false;
  if(q.rate&&c.level==='graduate'&&!/研究科|大学院/.test(q.department||''))return false;
  if(q.rate==='high'&&c.unitRate.rate<0.85)return false;
  if(q.rate==='low'&&c.unitRate.rate>0.7)return false;
  const tagHit=q.tags?.length&&(c.reportTags||[]).some(t=>q.tags.includes(t));
  const structured=q.attendance||q.exam!=null||q.report!=null||q.presentation!=null||q.quiz!=null||q.bringIn!=null||q.examOnly||q.reportOnly||q.rate;
  if(q.tags?.length&&!structured)return Boolean(tagHit)&&(!q.department||String(c.department||'').includes(q.department));
  if(tagHit)return !q.department||String(c.department||'').includes(q.department);
  if(q.attendance){const want=Array.isArray(q.attendance)?q.attendance:[q.attendance];if(!want.includes(s.attendance))return false}
  for(const k of ['exam','report','presentation','quiz','bringIn'])if(q[k]===true&&s[k]!==true)return false;else if(q[k]===false&&s[k]!==false)return false;
  if(q.examOnly&&!(s.exam&&!s.report&&!s.presentation&&s.attendance==='none'))return false;
  if(q.reportOnly&&!(s.report&&!s.exam&&!s.quiz&&!s.presentation))return false;
  if(q.keywords?.length){const a=String(c.assessment||'').normalize('NFKC');if(!q.keywords.every(k=>a.includes(String(k).normalize('NFKC'))))return false}
  if(q.department&&!String(c.department||'').includes(q.department))return false;
  if(q.level&&c.level!==q.level)return false;
  return true;
}
// Display text for an official pass rate, following the small-number rule (hide <5, flag 5–9).
export const rateYear=u=>u&&u.registered>=5?`${u.year}年 ${Math.round(u.rate*1000)/10}%（${u.registered}人中${u.earned}人）`:'';
export const rateShort=u=>u&&u.registered>=5?`${u.year}年は${u.registered}人中${u.earned}人が単位取得`:'';
export function unitRateText(u){
  if(!u||u.registered<5)return '';
  const pct=Math.round(u.rate*1000)/10;
  return `単位修得率 ${pct}%（${u.year}年度・${u.registered}人中${u.earned}人${u.classes>1?'・同名'+u.classes+'クラス合計':''}${u.registered<10?'・少人数の参考値':''}）`;
}
export const criteriaLabel=q=>{
  const p=[];
  const att={none:'出席・平常点の配点なし',light:'出席の比重が軽い（2割以下か明記なし）',heavy:'出席の比重が重い',some:'出席・平常点あり'};
  if(q.attendance)(Array.isArray(q.attendance)?q.attendance:[q.attendance]).forEach(a=>p.push(att[a]));
  if(q.examOnly)p.push('試験のみで評価');if(q.reportOnly)p.push('レポートのみで評価');
  for(const [k,l] of [['exam','試験'],['report','レポート'],['presentation','発表'],['quiz','小テスト'],['bringIn','持ち込み可']]){if(q[k]===true)p.push(`${l}あり`);if(q[k]===false)p.push(`${l}なし`)}
  if(q.keywords?.length)p.push(`記載に「${q.keywords.join('」「')}」`);
  if(q.tags?.length)p.push(`学生の記録に「${q.tags.join('」「')}」`);
  if(q.rate==='high')p.push('単位修得率が高い（85%以上、20人以上の学部・全学共通）');if(q.rate==='low')p.push('単位修得率が低い（70%以下、20人以上の学部・全学共通）');
  if(q.department)p.push(q.department);
  return p.join('・');
};

// Why a course satisfied a criteria object, in a few words, taken from its own record.
export function criteriaSnippet(c,q){
  const s=c.assessmentInfo||{},parts=[];
  if(q.attendance)parts.push(s.attendance==='none'?'出席・平常点の記載なし':s.evidence?`「${s.evidence.slice(0,28)}」`:s.attendance==='light'?'出席は軽い':s.attendance==='heavy'?'出席重視':'出席・平常点あり');
  if(q.rate&&c.unitRate)parts.push(`修得率 ${Math.round(c.unitRate.rate*100)}%（${c.unitRate.registered}人）`);
  if(q.examOnly||q.reportOnly||q.exam!=null||q.report!=null||q.presentation!=null||q.quiz!=null||q.bringIn!=null){
    const a=String(c.assessment||'').normalize('NFKC');
    const words=[q.presentation===false&&'発表',q.exam===false&&'試験',q.report===false&&'レポート',q.quiz===false&&'小テスト'].filter(Boolean);
    const present=[(q.exam||q.examOnly)&&s.exam&&'試験',(q.report||q.reportOnly)&&s.report&&'レポート',q.presentation&&s.presentation&&'発表',q.quiz&&s.quiz&&'小テスト',q.bringIn&&s.bringIn&&'持ち込み可'].filter(Boolean);
    if(present.length)parts.push(present.join('・')+'あり');
    if(words.length)parts.push(`本文に${words.join('・')}の記載なし`);
    if(!present.length&&!words.length&&a)parts.push(`「${a.slice(0,30)}」`);
  }
  if(q.tags?.length){const hit=(c.reportTags||[]).filter(t=>q.tags.includes(t));if(hit.length)parts.push(`学生の記録: ${hit.join('・')}`)}
  return parts.join('　');
}
// Everything the bot knows about one course, with where each piece came from.
export function evidenceOf(c){
  const s=c.assessmentInfo||{},out=[];
  if(c.assessment){
    const att=s.attendance==='none'?'出席・平常点の記載なし → 配点なしと判定':s.evidence?`「${s.evidence}」→ ${s.attendance==='light'?'軽い':s.attendance==='heavy'?'重い':'あり'}${s.attendanceWeight!=null?`（${s.attendanceWeight}%）`:''}`:'';
    out.push({head:'評価方法（公式シラバス）',lines:[`本文: ${c.assessment.slice(0,220)}${c.assessment.length>220?'…':''}`,att&&`出席: ${att}`,`種別: ${[s.exam&&'試験',s.report&&'レポート',s.presentation&&'発表',s.quiz&&'小テスト',s.bringIn===true&&'持ち込み可',s.bringIn===false&&'持ち込み不可'].filter(Boolean).join('・')||'記載から判定できず'}`].filter(Boolean),url:c.officialUrl,label:'公式シラバス'});
  }else out.push({head:'評価方法',lines:['本文が未収録のため、種別の判定はしていません。'],url:c.officialUrl,label:'公式シラバス'});
  if(c.unitRate&&c.unitRate.registered>=5)out.push({head:'単位修得率',lines:[`${c.unitRate.earned} ÷ ${c.unitRate.registered} = ${Math.round(c.unitRate.rate*1000)/10}%（${c.unitRate.year}年度、統計の科目名「${c.unitRate.statTitle}」${c.unitRate.classes>1?'・'+c.unitRate.classes+'クラス合計':''}）`,`公開統計 PDF ${c.unitRate.page}ページ`],url:c.unitRate.source?.url,label:'統計PDF'});
  else out.push({head:'単位修得率',lines:['公開統計に同名科目がありません。']});
  const reports=c.reports.filter(r=>r.excerpt||r.summary);
  if(reports.length)out.push({head:`学生の記録 ${reports.length}件`,lines:[`タグ: ${c.reportTags.length?c.reportTags.join('・'):'なし'}（記録本文から抽出した固定語彙ラベル）`,...reports.slice(0,2).map(r=>`${r.sourceTitle||r.url}`)],url:reports[0].url,label:'記録の出典'});
  else out.push({head:'学生の記録',lines:['この講義の記録は未収録です。']});
  if(c.exams.length){const ap=c.exams.find(e=>/^https:\/\//.test(e.archivePage||''))?.archivePage;out.push({head:`過去問 ${c.exams.length}件`,lines:['学生運営のアーカイブに載っているリンクです。本文が確認できたものだけ✓を付けています。'],url:ap,label:'アーカイブ'})}
  return out;
}
