// Peer activity and class-deadline helpers (the bot does not log into university LMS systems).
//   1. Class deadline/submission questions: explains the bot cannot inspect LMS, surfaces shared notes, and invites updates.
//   2. Peer activity ("みんな何してる？"): shows aggregate counts from shared_pace / pace_obs once >= 3 users match.

export const PEERS_ASK=/(?:みんな|皆|ほかの人|他の人|周り|まわり|同じ(?:学科|クラス|学部|回生|学年))(?:は|が|って|の人|の人は|の人が)?.{0,14}(?:何|なに|よく|見て|勉強|やって|使って|開いて)/;
const ASSIGN_THING=/(?:レポート|課題|宿題|感想|提出物|小テスト|中間|期末|フォーム|forms|予習報告|報告|資料|pdf|スライド|演義の|プリント)/i;
const ASSIGN_WHEN_WHERE=/(?:いつまで|締め?切|〆切|期限|どこから|どこに|どこで|出し方|提出先|どうやって出|いつ(?:ある|やる|から)?(?:の|なの)?(?:[?？]|$)|っていつ|いつ(?:見れ|見られ|公開|出る|上が|アップ|配ら))/;
const NOT_ASSIGN=/(?:履修|取消|取り消し|登録|試験期間|休講|休み|ヒント|答え|過去問|解説|範囲)/;
export const isAssignmentAsk=q=>{const s=String(q||'').normalize('NFKC');return s.length<=60&&ASSIGN_THING.test(s)&&ASSIGN_WHEN_WHERE.test(s)&&!NOT_ASSIGN.test(s)};

import {scopeLabel} from './shared-scope.mjs';
import {MEMO_OFFER} from '../person/memo.mjs';
const day=ts=>{const d=new Date(Number(ts)+9*3600e3);return `${d.getUTCMonth()+1}/${d.getUTCDate()}`};

// Extracts the subject from a deadline question (e.g. "線形代数のレポートいつまで？" -> "線形代数").
export function subjectOf(q){
  return String(q||'').normalize('NFKC')
    .replace(/[?？!！。、\s]/g,'')
    .replace(/(?:って|は|の|が)?(?:いつまで|締め?切り?|〆切|期限|どこから|どこに|どこで|出し方|提出先|どうやって出す|いつ(?:ある|やる|から)?)(?:の|なの|ですか|だっけ|かな|出すの|出す|提出)?.*$/,'')
    .replace(/(?:の|って|は)?(?:授業)?(?:レポート|課題|宿題|感想|提出物|小テスト|中間|期末|フォーム|forms|予習報告|報告|資料|pdf|スライド|プリント)(?:課題|試験|テスト)?$/i,'')
    .replace(/(?:の|って|は)$/,'');
}

const norm=t=>String(t||'').normalize('NFKC').toLowerCase().replace(/\s/g,'');
// Short aliases students use for common subjects.
const ALIASES=[[/^英語r$|^英語リーディング$/,['英語リーディング','英語r']],[/^微積(?:分)?/,['微積','微分積分']],[/^線形/,['線形代数']]];
function namesFor(subject){
  const n=norm(subject);if(!n||n==='その授業')return [];
  const out=new Set([n]);for(const [re,names] of ALIASES)if(re.test(n))names.forEach(x=>out.add(norm(x)));
  return [...out];
}
const clip=t=>{const s=String(t||'').replace(/\s+/g,' ').trim();return s.length>160?s.slice(0,158)+'…':s};

// Builds a reply for a deadline/material question; throttles asking for new info when mayAsk is false.
export function assignmentReply(q,hits=[],{mayAsk=true,classFacts=[]}={}){
  const subject=subjectOf(q)||'その授業';
  const keys=namesFor(subject);
  const useful=(Array.isArray(hits)?hits:[]).filter(h=>['task','exam','course_note'].includes(h.category)&&keys.some(k=>{const f=norm(String(h.fact).replace(/^\s*\[[^\]]*\]\s*/,''));const i=f.indexOf(k);return i>=0&&i<=20})).slice(0,3);
  // Notes kept under the class itself (features/courses/course-facts.mjs) come first.
  const seen=new Set();const all=[...(classFacts||[]),...useful].filter(h=>{const k=norm(h.fact);if(seen.has(k))return false;seen.add(k);return true}).slice(0,3);
  if(all.length){
    const who=h=>h.sameSection?'同じ先生のクラスの利用者':String(h.scope||'').startsWith('course:')?'同じ授業の利用者':null;
    const lines=all.map(h=>`・${clip(h.fact)}${h.source==='user'?(h.lastYear?`（去年の今ごろ、${who(h)||scopeLabel(h.scope)+'の利用者'}の話）`:`（${who(h)||'ほかの利用者'}の話・${day(h.created_at)}）`):''}`);
    return {awaitingFact:true,found:true,message:`${subject}について、わかっていること：\n${lines.join('\n')}\n\nほかの人から聞いた話は未確認なので、LMSのお知らせでも確かめてね。違っていたら正しい内容を送ってくれると直せる。`};
  }
  const where=/どこ|出し方|提出先|フォーム|forms|リンク/i.test(String(q||''));
  const material=/資料|pdf|スライド|プリント|見れ|見られ|公開|アップ/i.test(String(q||''));
  const sample=material?`${subject}のPDFは授業の日の朝8時にLMSに上がる`:/感想/.test(String(q||''))?`${subject}の感想は毎週LMSのフォームから`:`${subject}のレポートは金曜17時まで、LMSの課題から`;
  const head=material?`${subject}の資料の公開時期は先生ごとに異なり、LMS（授業ページ）にのみ掲載される。このbotはログインしないため確認できない。`:`${subject}の締め切りや提出方法は先生ごとに異なり、LMS（授業ページ）にのみ掲載される。このbotはログインしないため確認できない。`;
  const offer=where?`\n\n${MEMO_OFFER}`:'';
  if(!mayAsk)return {awaitingFact:true,asked:false,message:head+offer};
  return {message:`${head}\n\nわかったら「${sample}」のように一言送ってくれると、同じ授業の人が聞いたときに共有できる。${offer}`,
    awaitingFact:true,asked:true};
}

export const toldAssignment=q=>{const s=String(q||'').normalize('NFKC').trim();return s.length>=10&&s.length<=160&&!/[?？]|教えて|いつ|どこ|なに|何|(?<![にで])ある[かの]?$|って$|したい|手伝/.test(s)&&ASSIGN_THING.test(s)&&/(?:までに|まで(?:に|で)?(?:出|提出)|締め?切|〆切|期限は|から出す|に出す|を出す|で出す|提出する|提出らしい|出すらしい|にある(?:らしい)?[。]?$|がある(?:らしい)?[。]?$|毎週)/.test(s)&&/(?:\d|毎週|曜|LMS|フォーム|forms|まで)/i.test(s)};

// A line sent right after the bot asked for it (within 15 minutes) that states something rather than asks.
export const looksLikeFact=q=>{const s=String(q||'').normalize('NFKC').trim();return s.length>=6&&s.length<=200&&!/[?？]$|教えて|ある[？?]?$|いつまで[？?]?$/.test(s)&&/(?:\d|まで|締め?切|提出|から出|LMS|フォーム|forms|毎週|小テスト|レポート|課題)/i.test(s)};

export function peersReply(sharedPace,mem){
  const sp=sharedPace||{};
  const items=[];
  const ok=x=>x&&(Number(x.users)>=3||Number(x.count)>=3);
  if(ok(sp.lesson))items.push({text:`中国語 第${sp.lesson.lesson}課`,chip:`中国語 第${sp.lesson.lesson}課`,scope:sp.lesson.scope,last:/last_year/.test(sp.lesson.source||'')});
  if(ok(sp.unit))items.push({text:`英語リスニング Unit ${sp.unit.unit}`,chip:`Unit ${sp.unit.unit}`,scope:sp.unit.scope,last:/last_year/.test(sp.unit.source||'')});
  for(const c of (Array.isArray(sp.courseCounts)?sp.courseCounts:[]))if(Number(c.count)>=3&&items.length<6)items.push({text:c.value,chip:c.value,scope:c.scope,last:false});
  const known=mem?.subDept||mem?.dept||mem?.cohort;
  if(!items.length){
    return {message:`まだ${known?scopeLabel(mem.cohort?`cohort:${mem.cohort}`:`dept:${mem.subDept||mem.dept}`):'同じ学科の人'}の記録が少なくて、「みんなこれを見てる」と言えるほど集まっていない（3人以上になったら出す）。`+(known?'':'\n学部・学科（例：「工学部の1回生」）を教えてくれたら、同じ学科の人がよく開いているものを出せるようにするよ。'),chips:known?[]:['工学部の1回生','理学部です']};
  }
  const now=items.filter(i=>!i.last),last=items.filter(i=>i.last);
  const parts=[];
  if(now.length)parts.push(`この2週間、${scopeLabel(now[0].scope)}でよく開かれているもの：\n${now.map(i=>`・${i.text}`).join('\n')}`);
  if(last.length)parts.push(`去年の今ごろ、${scopeLabel(last[0].scope)}でよく開かれていたもの：\n${last.map(i=>`・${i.text}`).join('\n')}`);
  return {message:parts.join('\n\n')+(known?'':'\n\n学部・学科を教えてくれたら、同じ学科の人に絞って出せる。'),chips:items.map(i=>i.chip).slice(0,6)};
}
