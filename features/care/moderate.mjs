// Pre-publication content moderation:
// (1) Personally identifiable information (phone, email, student ID, address, etc.)
// (2) Personal attacks / defamation. Course criticism is allowed.
// Applies deterministic rules first and optional LLM check when configured.

const RULES=[
  [/[\w.+-]+@[\w-]+\.[\w.-]+/,'メールアドレス'],
  [/(?<!\d)\d{10}(?!\d)/,'学籍番号のような番号'],
  // A phone number starts with 0 and is not part of a longer number (「2020-2021年度」 is not one).
  [/(?<![\d.])0\d{1,4}[-‐ー−]?\d{1,4}[-‐ー−]?\d{3,4}(?![\d.])/,'電話番号'],
  [/(?:学籍番号|学生番号|学内ID)\s*[:：]?\s*[A-Za-z0-9]{6,}/i,'学籍番号'],
  [/(?:住所|自宅|家は)\s*[:：は]?\s*\S*[都道府県市区町村丁目番地]/,'住所'],
  [/(?:LINE\s*ID|インスタ|instagram|twitter|ツイッター|X\s*のアカウント)\s*[:：は@＠]\s*@?[A-Za-z0-9_.]{3,}/i,'SNSのアカウント'],
];

/** Lines added by this edit (the page is replaced whole; only the new lines are checked). */
export function addedText(before,after){
  const old=new Set(String(before||'').split('\n').map(s=>s.trim()).filter(Boolean));
  return String(after||'').split('\n').map(s=>s.trim()).filter(s=>s&&!old.has(s)).join('\n');
}

export function ruleCheck(text){
  for(const [re,what] of RULES)if(re.test(String(text||'')))return {ok:false,kind:'personal_info',reason:`${what}が含まれている`};
  return {ok:true};
}

const SYSTEM=`投稿されたレビュー文章を公開前に確認します。個人情報（personal_info）または特定個人への誹謗中傷（attack）に当たる場合のみ止め、それ以外は ok を返してください。`;

/** {ok, kind, reason}. ai: async ({system,user,schema}) => {status,data}; omitted or failing → rules only. */
export async function moderatePost(text,{ai=null}={}){
  const t=String(text||'').trim();
  if(!t)return {ok:true};
  const rule=ruleCheck(t);if(!rule.ok)return rule;
  if(!ai)return {ok:true,checkedBy:'rules'};
  try{
    const r=await ai({system:SYSTEM,user:t.slice(0,1500),schema:{type:'OBJECT',properties:{verdict:{type:'STRING',enum:['ok','personal_info','attack']},reason:{type:'STRING'}},required:['verdict']}});
    const v=r?.status==='ok'?r.data?.verdict:null;
    if(v==='personal_info'||v==='attack')return {ok:false,kind:v,reason:String(r.data.reason||'').slice(0,80)};
    return {ok:true,checkedBy:v?'ai':'rules'};
  }catch{return {ok:true,checkedBy:'rules'}}
}

export function moderationMessage(m){
  const what=m.kind==='attack'?'特定の人への中傷にあたるかもしれない部分':'人を特定できる情報';
  return `公開前の確認で止まりました：${what}があります${m.reason?`（${m.reason}）`:''}。その部分を直して、もう一度送ってください。授業への批判や辛口の感想はそのまま書いて大丈夫です。`;
}
