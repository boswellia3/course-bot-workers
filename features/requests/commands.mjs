// Slash commands. Plain chat stays plain chat (everything is understood as before); a message that starts with 「/」 calls
// one function by name and sets a mode, so the next messages are read for that function:
//   /過去問と回答         a course name → its past papers and, where solved, the problems, answers and explanations
//   /講義の超詳細分析     a course name → every card about that class at once
//   /ユーザー評価の閲覧   a course name → what students wrote about it
//   /ユーザー評価の投稿   the text at once (the course from the text or the screen) → shown back, then saved for review
//   /授業内課題と小テスト the study tree (hub/資料, features/study/study.mjs): language decks, tips, and published practice sets
//   /終了                 leaves the mode
// The mode lives in the session (12 hours), like everything else the conversation remembers.
export const COMMANDS=[
  {mode:'exams',name:'過去問と回答',note:'講義名を送ると過去問の一覧。AI解答がある年度は問題・答え・解説まで。',
   re:/^(?:過去問(?:と(?:回答|解答|答え|解説))?|かこもん|解答|回答|答え|解説|exams?)$/i},
  {mode:'full',name:'講義の超詳細分析',note:'講義名を送ると、評価方法・過去問・学生の記録・単位修得率を全部一度に。',
   re:/^(?:超詳細(?:モード|分析)?|講義の超詳細(?:分析)?|詳細(?:モード)?|全部|full)$/i},
  {mode:'reviews',name:'ユーザー評価の閲覧',note:'講義名を送ると、その講義について学生が書いた記録（ブログ・X など）。',
   re:/^(?:ユーザー評価(?:の閲覧|を見る|閲覧)?|ユーザ評価(?:の閲覧)?|評価(?:の閲覧|を見る)?|評判|レビュー(?:を見る|閲覧)?|口コミ|reviews?)$/i},
  {mode:'post',name:'ユーザー評価の投稿',note:'評価をそのまま書くと（講義名は文中か、いま見ている講義）、確認してから送る。匿名で、確認のうえ学生の記録に加わる。',
   re:/^(?:ユーザー評価(?:への|に|を|の)投稿|ユーザ評価(?:への)?投稿|投稿|とうこう|評価(?:を)?(?:投稿|書く)|レビュー(?:を)?(?:書く|投稿)|感想(?:を)?(?:書く|投稿)?|post)$/i},
  {mode:'practice',name:'授業内課題と小テスト',note:'有志による小テストや課題のデータ。講義名を送って探す（先生が公開している演習・宿題の解答例も含む）。無い講義はシラバスにある課題・小テストの扱い。',
   re:/^(?:授業内課題(?:と小テスト)?|課題(?:と小テスト)?|課題\/小テスト(?:\/チップス)?|小テスト|演習(?:問題)?|宿題|資料|チップス|practice)$/i},
  {mode:'request',name:'機能の要望',note:'要望か不具合を一つ書いて送る。',
   re:/^(?:(?:追加してほしい)?機能の要望|きのうの(?:要望|ようぼう)|要望|要望・不具合|不具合|バグ|リクエスト|request|feature|bug)$/i},
  {mode:'takedown',name:'削除申請',note:'掲載されている資料・情報の削除を申請する。消してほしいもの（講義名・資料名・URL）と理由を書いて送る。',
   re:/^(?:削除申請|削除依頼|削除のお願い|掲載の削除|取り下げ|takedown)$/i},
  {mode:null,name:'終了',note:'モードを抜ける。',re:/^(?:終了|終わり|おわり|やめる|抜ける|exit|quit|end|stop)$/i},
];
// Modes shown as quick chips; lookup modes still work when typed explicitly.
const LOOK=new Set(['exams','full','reviews']);
export const commandList=()=>COMMANDS.filter(c=>c.mode&&!LOOK.has(c.mode)).map(c=>'/'+c.name);
// 「/過去問と回答」「／超詳細」「/投稿 微積」 → {word, arg, cmd}; anything not starting with a slash → null.
export function parseCommand(input){
  const m=String(input||'').normalize('NFKC').trim().match(/^\/\s*([^\s]*)\s*([\s\S]*)$/);
  if(!m)return null;
  const word=m[1],arg=m[2].trim();
  return {word,arg,cmd:COMMANDS.find(c=>c.re.test(word))||null};
}
export const helpText=()=>['「/」で始めると、その機能を直接呼べる（モードに入る）。講義は、講義名を送るか「講義を探す」と言う。',...COMMANDS.filter(c=>!LOOK.has(c.mode)).map(c=>`/${c.name}　${c.note}`)].join('\n');
