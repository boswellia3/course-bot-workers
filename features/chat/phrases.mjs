// Deterministic phrase rules (regular expressions over NFKC-normalized text) that work without calling an LLM.
const N=s=>String(s||'').normalize('NFKC').trim();
// Words that ask for the answers of a paper. 「回答」 is a common mistype of 「解答」 and is treated the same.
export const ANSWER_WORD=/答え|こたえ|コタエ|解答|回答|正解|模範解答|かいとう|解説|かいせつ|解き方|ときかた|解法|解いて|といて|答/;
// The whole message is a request for answers (nothing that looks like a course name is left after removing the request).
const ANSWER_ONLY=/^(?:おい|ねえ|ねぇ|なあ|じゃあ|では|で|それで|じゃ|あの|えっと|とりあえず|普通に|ふつうに|はやく|早く|もう|さっさと)?[、,\s]*(?:この|その|これの|それの|あの|過去問の|かこもんの|この過去問の|全部の|全問の?|すべての|全ての)?(?:答え|こたえ|コタエ|解答|回答|正解|模範解答|かいとう|解説|かいせつ|解き方|ときかた|解法|答)(?:合わせ|あわせ)?(?:だけ|のみ|全部|ぜんぶ|一覧|まとめ|も|を|は|が|って)?(?:ある|あります|ありますか|ない|ないの|ください|下さい|ちょうだい|頂戴|ちょーだい|くれ|くれよ|くれない|くれる|ほしい|欲しい|教えて|おしえて|見せて|みせて|送って|おくって|出して|だして|プリーズ|お願い|おねがい|よこせ|ろ|て|知りたい|見たい|みたい|欲しいです|ほしいです)*(?:よ|な|ね|の|か|です|ます)*[?？!！。…w]*$/;
export const isAnswerRequest=q=>ANSWER_ONLY.test(N(q))||/^(?:答えろ|こたえろ|答えて|こたえて|解いて|といて|解けよ|解いてよ|答え合わせしたい|答え合わせ)[?？!！。]*$/.test(N(q))||/^(?:おい|おーい|ねえ)?\s*(?:答えろ|こたえろ|答えて|答えろよ)[!！。]*$/.test(N(q));
// The paper itself: its PDF, photo or link.
export const SOURCE_WORD=/原本|現物|実物|オリジナル|ソース|元の?(?:問題|PDF|pdf|ファイル|画像|写真|紙|やつ|データ)|もとの(?:問題|PDF|ファイル|画像|写真|紙)|PDF|pdf|ＰＤＦ|リンク|URL|url|出典|問題用紙|ダウンロード|どこにある|どこで見|どこから|載ってる場所|ファイル/;
export const isSourceRequest=q=>SOURCE_WORD.test(N(q))&&N(q).length<=30;
// A year, absolute or relative to the current academic year.
export function parseYear(q,now=Date.now()){
  const s=N(q);const d=new Date(now);const ay=d.getMonth()<3?d.getFullYear()-1:d.getFullYear();
  let m=s.match(/(?:^|[^\d])(20\d{2})(?:年度?|年|$|[^\d])/);if(m)return {year:Number(m[1])};
  m=s.match(/(?:^|[^\d])(\d{2})年度?/);if(m&&Number(m[1])>=0&&Number(m[1])<=40){const prefix=s.slice(m.index,m.index+m[0].indexOf(m[1]));const before=s.slice(0,m.index)+prefix;if(!/(?:[HR]|平成|令和)$/i.test(before))return {year:2000+Number(m[1])}}
  m=s.match(/(?:令和|R)\s*(\d{1,2})(?!\d|以[前降後])年?/);if(m)return {year:2018+Number(m[1])};
  m=s.match(/(?:平成|H)\s*(\d{1,2})(?!\d|以[前降後])年?/);if(m&&Number(m[1])>=10)return {year:1988+Number(m[1])};
  if(/一昨年|おととし|2年前/.test(s))return {year:ay-2};
  if(/去年|昨年|きょねん|前年|1年前|一年前/.test(s))return {year:ay-1};
  if(/今年|ことし|今年度/.test(s))return {year:ay};
  if(/最新|一番新しい|いちばん新しい|新しい(?:の|やつ|年)|最近の|直近/.test(s))return {newest:true};
  if(/一番古い|いちばん古い|最古|古い(?:の|やつ|年)/.test(s))return {oldest:true};
  return null;
}
// Asking for the papers of other years.
export const OTHER_YEARS=/(?:他|ほか|別|違う|ちがう)の(?:年|年度|過去問|やつ|も)|他の年度|ほかの年度|(?:他|ほか)にも?(?:ある|あります)|他のも|ほかのも|年度一覧|過去問一覧|一覧(?:を|に)?(?:見せて|戻|もどる)?$/;
// Short hostile or empty interjections: answered with a fixed line, never searched as a title.
export const INTERJECTION=/^(?:すごい|すげー|すげえ|えらい|天才|神|最高|やばい|ヤバい|うける|ウケる|しね|死ね|しねよ|きもい|キモい|うざい|ウザい|うるさい|だまれ|黙れ|ばか|バカ|馬鹿|あほ|アホ|カス|ゴミ|ごみ|クソ|くそ|糞|使えない|つかえない|役立たず|ポンコツ|ぽんこつ|おい|おーい|は|はぁ|はあ|え|えっ|ええ|へえ|へー|ふーん|ふむ|なるほど|そう|そうか|そっか|うん|ううん|いや|いやいや|ちがう|違う|は\?|は？|w+|草|笑|あ|ん|\.+|。+|…+|\?+|？+|!+|！+)[?？!！。w]*$/i;
// Which model is answering: a fixed line, the same as other questions about what this is.
export const MODEL_QUESTION=/(?:何|なん|どこ)の(?:モデル|AI|ai|LLM|llm)|(?:モデル|LLM|llm)(?:は|って|名|の名前)|GPT|gpt|ChatGPT|ジーピーティー|Gemini|gemini|ジェミニ|Claude|claude|クロード|Gemma|gemma|使ってる(?:AI|モデル)|中身(?:は|って)(?:何|なに|AI)|(?:内部|中の|中身の)?モデル(?:なに|何|は何|って何|名|なん)|^(?:モデル|もでる)[?？]*$|(?:なん|何)の(?:もでる|モデル)/;
// Conditions in plain words → the labels of the tap menu (conditions.mjs). The rest of the message is returned as a title.
const CONDITION_PHRASES=[
  [/出席(?:は)?(?:いらず|いらない|要らない|不要)|ピ逃げ|ぴにげ|ピニゲ/,'出席なし'],
  [/(?:試験|テスト)も(?:なく|無く|ない|なし)|(?:試験|テスト)(?:なく|無く)/,'試験なし'],
  [/(?:レポート|課題|感想)(?:課題|提出)?(?:や|と|か|・|、)?(?:毎回の)?(?:感想|課題|レポート)?(?:提出)?(?:のみ|だけ)/,'レポートだけ'],
  [/出席(?:が|は|も)?(?:軽い|ゆるい|緩い|甘い|少ない|関係ない|重視されない|重視されていない|取らない|とらない|とられない|ない|なし|無し|無い|不要|いらない|要らない|あまりない)|出席(?:点)?(?:を)?(?:取らない|とらない)|出欠(?:を)?(?:取らない|とらない|なし)|出席しなくて(?:も)?(?:いい|良い|大丈夫)|サボれる|さぼれる|休んで(?:も)?(?:いい|大丈夫)|切れる/,'出席が軽い'],
  [/レポート(?:だけ|のみ|一本|1本|で(?:評価|決まる|終わる))|試験(?:が)?(?:ない|なし|無し)(?:で)?レポート/,'レポートだけ'],
  [/(?:試験|テスト)(?:だけ|のみ|一発|一本|1発|1本)|(?:一発|1発)(?:試験|勝負)/,'試験一発'],
  [/(?:グループワーク|グループ活動|グループ学習|グループ|班活動|ディスカッション)(?:が|は)?(?:ない|なし|無し|無い|しない|不要|苦手|嫌|いや|避けたい|ないやつ)/,'グループワークなし'],
  [/(?:グループワーク|グループ活動|グループ学習|班活動|ディスカッション|グループでの?(?:作業|発表|課題))(?:が|の)?(?:ある|あり|有り|多い|する|したい|中心|メイン)?/,'グループワークあり'],
  [/(?:発表|プレゼン|スピーチ)(?:が|は)?(?:ない|なし|無し|無い|しない|しなくて|不要|苦手|嫌|いや|避けたい|ないやつ)/,'発表なし'],
  [/(?:毎週の?|毎回の?)?課題(?:が|は)?(?:ない|なし|無し|少ない|ゆるい)|宿題(?:が|は)?(?:ない|なし|少ない)/,'毎週課題なし'],
  [/レポート(?:が|は)?(?:ない|なし|無し|無い|不要|嫌|いや|苦手)/,'レポートなし'],
  [/(?:期末)(?:試験|テスト)?(?:が|は)?(?:ない|なし|無し)/,'期末試験なし'],
  [/中間(?:試験|テスト)?(?:が|は)?(?:ない|なし|無し)/,'中間試験なし'],
  [/小テスト(?:が|は)?(?:ない|なし|無し)/,'小テストなし'],
  [/(?<!期末|中間|小)(?:試験|テスト)(?:が|は)?(?:ない|なし|無し|無い|不要)|ノー?テスト/,'試験なし'],
  [/持ち?込み?(?:が|は)?(?:可|OK|ok|オッケー|できる|あり|有り|自由|可能)|持込可|持ち込み可/,'持ち込み可'],
  [/単位(?:が|を)?(?:取り|とり|取れ|とれ)やすい|単位(?:が|を)?(?:落としにくい|落ちにくい)|(?:落単|落とす人|落ちる人)(?:が)?少ない|合格率(?:が)?高い|取得率(?:が)?高い|修得率(?:が)?高い/,'単位が取りやすい'],
  [/(?:楽単|らくたん|楽な)(?:って|と)?(?:言われ|いわれ|評判|噂|うわさ)|(?:ブログ|記事|口コミ|評判)で楽|学生記事で楽単/,'学生記事で楽単'],
  [/1限(?:以外|じゃない|は(?:嫌|いや|無理)|なし|がない)|朝(?:が)?(?:弱い|苦手|早くない)/,'1限以外'],
  [/午前(?:だけ|中|のみ|の|に|で|$)/,'午前だけ'],[/午後(?:だけ|のみ|の|に|で|から|$)/,'午後だけ'],
  [/現(?:担当|在の先生)の過去問|今の先生の過去問/,'現担当の過去問がある'],
  [/(?:AI|ai|ＡＩ)(?:の)?(?:解答|回答|答え|解説)(?:が|の)?(?:ある|あり|付き|つき|存在|作成済)|解答(?:が|の)?(?:ある|あり|付き|つき|存在)|解説(?:が)?(?:ある|付き|つき)/,'AI解答がある'],
  [/過去問(?:が|の)?(?:ある|あり|有り|付き|つき|存在|収録|載って)|過去問.{0,14}(?:存在する|存在|があるもの|がある講義|があるやつ|のある)/,'過去問がある'],
  [/(?:傾向|出題)(?:が)?(?:変わらない|同じ|毎年同じ|安定)|毎年同じ(?:問題)?/,'傾向が変わらない'],
  [/(?:傾向|出題)(?:が)?(?:よく)?変わる|年(?:度)?(?:で|ごとに)変化/,'年度で変化が大きい'],
  [/X(?:の)?投稿|ツイート|twitter|ツイッター/i,'X投稿がある'],
  [/(?:学生の)?(?:記録|口コミ|評判|レビュー|感想)(?:が)?(?:ある|あり|付き|載って)/,'学生の記録がある'],
  [/全学共通|般教|一般教養|教養(?:科目)?|パンキョー|ぱんきょう/,'全学共通だけ'],
  [/学部専門/,'学部専門だけ'],
  [/発表を課さない先生/,'発表を課さない先生'],[/毎週課題を出さない先生/,'毎週課題を出さない先生'],[/出席を取らない先生/,'出席を取らない先生'],
];
const JUNK=/(?:する|した|して|されて|されている|している|いづれか|いずれか|どれか|どれでも|なんでも|何でも|でも|とか|など|みたいな|的な|系の?|もの|もん|やつ|ヤツ|の(?:が|を|は)?|を|が|は|で|に|と|な|も|ある|あります|ありますか|ない|ないかな|ないですか|ない[?？]|探して|さがして|教えて|おしえて|知りたい|ほしい|欲しい|ください|一覧|リスト|講義|授業|科目|コマ|おすすめ|オススメ|お勧め|だけ|のみ|[?？!！。、,\s　])+/g;
export function parseConditions(query){
  let rest=N(query);const labels=[];
  for(const [re,label] of CONDITION_PHRASES){const m=rest.match(re);if(m&&!labels.includes(label)){labels.push(label);rest=rest.replace(m[0],' ')}}
  rest=rest.replace(JUNK,' ').replace(/\s+/g,' ').trim();
  return {labels,rest};
}
// The whole message reads like a request for a list (not a question about the course on screen).
export const LISTISH=/講義|授業|科目|コマ|もの|やつ|一覧|リスト|探|おすすめ|オススメ|ない[?？]?$|ある[?？]?$|ありますか|ないですか|ないかな|教えて|知りたい|ほしい|欲しい/;
// Particles and request words left around a title once an intent phrase is removed: 「微分の」「線形代数ってさ」.
// A leading particle left over from a longer sentence is dropped only before a non-hiragana letter: 「でんじき」 keeps its で.
export const trimTitle=s=>N(s).replace(/^(?:(?:の|を|は|が|って|で|に|と|も)(?![ぁ-ん])|、|,|\s)+/,'').replace(/(?:の|を|は|が|って|で|に|と|も|とか|など|ってさ|ってある|ある|ない|どう|どんな|教えて|知りたい|見せて|ちょうだい|ください|ほしい|欲しい|、|,|[?？!！。]|\s)+$/,'').trim();

// 「バグってる」「おかしい」: a complaint about the bot itself. It is asked to say what, and that goes to the review log.
export const COMPLAINT=/^(?:バグ(?:ってる|った|ってない)?|壊れてる|こわれてる|おかしい|変だ?|へん|ちがう(?:よ|って)?|違う(?:よ|って)?|間違ってる|まちがってる|動かない|反応(?:しない|ない)|返事(?:が)?ない|使いにくい|わかりにくい)[?？!！。w]*$/;
// Detects pasted homework/quiz problems so they are distinguished from database queries
// Heuristic detector for pasted problem statements (customize thresholds via env or policy module).
const TASK=/(?:求めよ|求めなさい|示せ|証明せよ|計算せよ|答えよ|選べ|述べよ|説明せよ|訳せ|解け)/;
const SOLVE_ME=/(?:解いて|計算して|証明して|訳して|添削して|求めて|答え(?:を)?教えて)/;
const MATH=/[∫∑∏√∞≤≥≠±×÷∂]|\\(?:frac|int|sum|sqrt|lim)/i;
const DB_REF=/過去問|小テスト|中間|期末|\d{4}年|年度|hub\//i;
export function isPastedProblem(q){
  const s=N(q),len=Array.from(s).length;
  if(len<10||/^(?:hub|資料)[/／]/i.test(s))return false;
  if(DB_REF.test(s)&&!MATH.test(s)&&len<=40)return false;
  return TASK.test(s)||(MATH.test(s)&&SOLVE_ME.test(s));
}
// Off-topic lines the model used to classify; caught by rule so they cost nothing when the model is off.
export const OFFTOPIC_RULES=[
  [/株|投資|FX|為替|仮想通貨|暗号資産|ビットコイン|NISA|相場|儲か/,'offtopic_invest'],
  [/他(?:の)?大学/,'offtopic_otheruniv'],
  [/(?:レポート|課題|宿題|作文|論文|感想文|ES|エントリーシート)(?:を)?(?:書いて|やって|代わりに|作って|代筆)|代わりに(?:書|解|や)/,'offtopic_homework'],
  [/天気|ラーメン|ご飯|ごはん|ランチ|レストラン|飲み会|バイト|恋愛|彼女|彼氏|好きな人|告白|失恋|寂しい|さみしい|眠い|ねむい|疲れた|つかれた|暇|ひま|ゲーム|映画|アニメ|音楽/,'offtopic_chat'],
];
// Facts a course card already holds: asked as questions, answered by rule.
export const SCHEDULE_Q=/何曜日|何曜|なんようび|なんよう|何限|なんげん|何時(?:から|限)?|いつ(?:ある|やる|開講|の授業)?[?？]?$|曜日|時限|時間割|開講(?:日|時期|学期)|前期(?:か|なの)|後期(?:か|なの)|何単位|単位数/;
export const ROOM_Q=/教室(?:は|って)?(?:どこ)?|どこで(?:ある|やる)|場所|キャンパス|どの建物|何号館/;
export const TEXTBOOK_Q=/教科書|テキスト|参考書|指定図書|買う本|教材/;
export const EASY_Q=/^(?:この講義|この授業|これ)?(?:って|は)?(?:楽|らく|ラク|簡単|かんたん|ゆるい|緩い|ちょろい|楽単|単位(?:が|は)?(?:取り|とり|取れ|とれ)やすい|落ちやすい|落としやすい|厳しい|きびしい|難しい|むずい|むずかしい)(?:の|なの|か|い|かな|ですか)?[?？]*$/;
export const COUNT_Q=/(?:レポート|課題|宿題|小テスト|テスト|試験|中間|発表)(?:は|が|って)?(?:何回|なんかい|いくつ|どれくらい|どのくらい|多い|少ない|量|頻度|ある|あります)/;
// On a solved paper, a question about whether the AI-made solution can be trusted: 「間違ってない？」「誰が作ったの？」「AI？」.
export const TRUST_Q=/間違(?:って|い|え)|合って(?:る|ます|ん)|あって(?:る|ます)|正し(?:い|く)|信頼|信用|検算|チェック(?:した|済|ずみ|して)|誰が(?:作|書|解|つく)|だれが|AIが(?:作|解|書)|^(?:これ|この解答|この答え)?(?:は|って)?(?:AI|ＡＩ|ai)(?:が)?(?:作った|書いた|解いた)?(?:の|なの)?[?？]*$|本当に?(?:合って)?[?？]|ほんと(?:に)?[?？]|ミスない|怪し|あやし/;
// Short acknowledgements: they keep whatever is on screen and offer the next step.
export const ACK=/^(?:なるほど(?:ね)?|わかった|分かった|わかりました|分かりました|了解(?:です)?|りょ(?:うかい)?|おk|ok|okay|オッケー?|おっけー?|おけ|サンキュー|さんきゅー?|thx|thanks|thank you|助かる|助かった|助かります|いいね|すごい|すげー?|さすが|ふむ|ふむふむ|へえ|へー|ほう|そうなんだ|そっか)[!！。.w〜ー]*$/i;
// Distress: a line of care and where to talk, never a course search. CRISIS adds a phone line.
export const CRISIS=/死にたい|しにたい|死んでしまいたい|しんでしまいたい|消えたい|きえたい|消えてしまいたい|自殺|死のう|生きてる意味|生きる意味がない|生きていたくない|生きてたくない|いなくなりたい|リスカ|リストカット|自分を傷つけ/;
export const QUIT=/(?:大学|学校)(?:を|は)?(?:もう)?(?:やめたい|辞めたい|やめよう|辞めよう|やめようかな|辞めようかな)|退学(?:したい|しよう|しようかな|を考え|考えて)/;
export const FAILING=/留年(?:したら|しそう|確定|こわい|怖い|かも|する)|単位(?:を)?(?:落とし|おとし)(?:そう|た|ちゃ)|進級(?:でき(?:ない|なさそう)|やばい|が危ない)/;
export const CRISIS_EN=/\b(?:want(?:\s+to)?|wanna)\s+die\b|\bkill(?:ing)?\s+myself\b|\bsuicid(?:e|al)\b|\bend\s+(?:my|it)\s+(?:life|all)\b|\bhurt(?:ing)?\s+myself\b|\bself[-\s]?harm\b|\bno\s+reason\s+to\s+live\b|\bdon'?t\s+want\s+to\s+(?:live|be\s+alive)\b/i;
export const CARE_CRISIS_EN='That sounds really hard. Please don\'t carry it alone. You can talk to someone right now: TELL Lifeline (English, free) 03-5774-0992, or the Japanese mental health line 0570-064-556. Your university\'s Student Counseling Center also listens to any worry, in confidence.';
export const CARE_CRISIS='それはかなりしんどい状態だと思う。一人で抱えないでほしい。今すぐ話せる窓口：こころの健康相談統一ダイヤル 0570-064-556。大学の学生相談窓口でも、どんな悩みでも相談できる（秘密は守られる）。';
export const CARE_QUIT='そう思うくらいしんどいんだね。決める前に、話を聞いてもらえる場所がある：大学の学生相談窓口（秘密は守られる）。休学や履修の組み直しは所属学部の教務窓口で相談できる。単位のことで手伝えることがあれば、講義名を送って。';
export const CARE_FAILING='焦るよね。危ない講義名を送ってくれれば、過去問・評価方法・修得率をすぐ出す。留年や進級の決まりは学部ごとに違うので、所属学部の教務窓口か学生便覧が確かだ。気持ちがしんどいときは学生相談窓口でも話を聞いてもらえる。';
export const DISTRESS=/^(?:つらい|辛い|しんどい|疲れた|つかれた|病んだ|やんだ|もう無理|もうむり|限界|泣きたい|眠れない|ねむれない|落ち込(?:む|んでる)|鬱|うつ)[。!！…w]*$/;
// When the exam is: the university publishes the timetable; this data does not have it.
export const TEST_WHEN=/(?:テスト|試験|期末|中間|定期試験)(?:は|って|の日程|の日|日程)?(?:いつ|何日|なんにち|何時|日程|何曜)/;
// 「写真」「写真の」「画像で」: the photographed sheet itself.
export const PHOTO_Q=/^(?:写真|画像|写メ|スキャン|紙)(?:の|で|を|は|が)?(?:やつ|ほう|方)?(?:見せて|みせて|ちょうだい|頂戴|くれ|ください|見たい|ある|ほしい|欲しい)?[?？]*$/;
// 「なんでそうなるの」「どうやって解くの」: the worked solution of the problem on screen.
export const WHY_Q=/^(?:なんで|なぜ|何で|どうして)(?:そう|こう|こんな|この)?(?:答え)?(?:に)?(?:なる|なった|なります|なるん|なんの)?(?:の|ん|か)?(?:です)?(?:か)?[?？]*$|^どうやって(?:解く|解いた|求める|求めた|出す|出した)?(?:の)?[?？]*$|^どう(?:解く|解いた|やる)(?:の)?[?？]*$/;
// 「もう一回」「もっかい」: the same screen again.
export const AGAIN_Q=/^(?:もう一回|もう一度|もっかい|もういっかい|再送|もう一回送って|もう一度見せて)[!！?？。]*$/;
// 「解説あるやつ」「答えがある年」: only the papers that have a solution.
export const SOLVED_Q=/(?:解説|解答|答え|AI解答)(?:が|の)?(?:ある|あり|付き|つき|付いてる|ついてる)(?:の)?(?:やつ|年|年度|もの|紙|過去問|の)(?:は|を|だけ)?(?:どれ|ある|教えて|見せて)?[?？]*$/;
// 「返事遅ない？」「遅い」: about the bot's speed, not a course.
export const SLOW=/^(?:返事|レス|返信|反応)?(?:が)?(?:遅|おそ)(?:い|ない|くない|すぎ|すぎる|すぎない)(?:よ|ね|な|わ)?[?？!！。w]*$/;

export const ANGRY_USER=/^(?:(?:お前|おまえ|こいつ|このbot|このボット|これ)?(?:ほんと|まじ|マジ|本当に)?(?:使えねー?|使えない|つかえない|役に立たない|役立たず|ポンコツ|ぽんこつ|クソ|くそ|糞|ゴミ|ごみ|無能|バカ|ばか|アホ|あほ|話にならない|意味わからん|意味ない|いらない)(?:bot|ボット|AI|すぎ|かよ|じゃん|だな|だろ|やな|や|か|ね|な)*|(?:何回|なんかい|何度)(?:言|い)(?:えば|ったら)(?:わかる|分かる)(?:の|んだ)?|(?:話|はなし)(?:を)?聞(?:け|いて)(?:よ)?|ちゃんと(?:答え|こたえ)(?:ろ|て)(?:よ)?|さっきから(?:同じ|おなじ)(?:こと|事)(?:ばっか|ばかり)?(?:言|い)(?:ってる|ってんな)?)[。！!？?w笑]*$/i;
export const GIVE_UP=/^(?:もういい|もういいや|もういいわ|もう大丈夫|いいや|いいよもう|やめた|もうやめる)[。!！wｗ…]*$/;
export const TOO_FEW=/^(?:過去問|資料|評判|口コミ|データ)(?:が|は|って)?(?:少なすぎ|少ない|すくない|足りない|ない|無い)(?:ね|な|じゃん|よ|わ|やん|だろ)?[。!！？?wｗ]*$/;
export const ANGRY_REPLIES=[
  'ごめん、役に立てていない。何を探していたか、もう一度だけ教えて。講義名だけでもいい。',
  'ごめん、同じ答えを繰り返してた。欲しかったものを一言で送ってくれれば、そこから調べ直す。',
  '悪かった。どこでずれたか教えてくれると直せる。違う画面なら「最初から」でやり直せる。',
];
export const MODEL_ASK=/^(?:(?:お前|おまえ|君|きみ|あなた|あんた|これ|このbot|このボット)(?:の|って|は)?)?(?:中身|なかみ|使ってる|つかってる)?(?:の)?(?:モデル|もでる|AI|ＡＩ|LLM|llm)(?:は|って|の名前|名)?(?:なに|何|なん|どれ|どこ|何使ってる|なに使ってる)?(?:の|です|ですか)?[?？]*$|^(?:GPT|ChatGPT|Gemini|Claude|ジェミニ|クロード)(?:なの|使ってる|なん|ですか)?[?？]*$/i;

// Guard patterns for privacy and takedown requests before entering generic forms.
export const TEACHER_PRIVATE=/(?:先生|教授|准教授|教員|講師)(?:の|って|は)?.{0,8}(?:住所|家|自宅|電話番号|電話|携帯|ケータイ|メアド|メールアドレス|LINE|ライン|インスタ|Twitter|SNS|結婚|既婚|独身|彼女|彼氏|奥さん|旦那|年収|給料|年齢|何歳|子供|子ども|家族|出身)/;
export const NOT_PRIVATE_ASK=/書(?:く|いて|き方)|下書き|文面|送り方|例文|テンプレ/;
export const NAME_LISTED=/(?:俺|おれ|私|わたし|僕|ぼく|自分)の(?:名前|本名|氏名|学籍番号|個人情報|写真|顔)(?:が|って|は)?.{0,6}(?:載って|のって|出て|ある|書かれて|使われて)/;
export const DELETE_BARE=/^(?:削除して|消して|けして|削除お願い(?:します)?|削除したい|消したい|削除|消去して)[。!！]*$/;
export const FORGET_ME=/^(?:(?:俺|私|僕|自分)の)?(?:覚えたこと|記憶|情報|所属|プロフィール|データ)(?:を)?(?:全部|ぜんぶ)?(?:消して|忘れて|わすれて|削除して|リセットして)[。!！]*$/;
export const TAKEDOWN_ASK=/(?:過去問|資料|解答|レポート|ノート|ファイル|PDF|pdf|写真|評価|口コミ|みんなの声)(?:を|が|は)?.{0,12}(?:消して|削除して|削除してほしい|消してほしい|載せないで|取り下げ|非公開に)/;

export const HAVE_MATERIAL=/(?:過去問|資料|PDF|pdf|プリント|ノート|レジュメ|解答)(?:を|が)?(?:持ってる|もってる|持ってます|持っている|あるんだけど|あります|あげたい|上げたい|送りたい|提供したい|共有したい|追加したい|載せたい|アップしたい|アップロードしたい)/;
export const WANT_REVIEW=/^(?:(?:この)?(?:講義|授業|先生)の?)?(?:評判|評価|感想|レビュー|口コミ)(?:を)?(?:書きたい|書く|投稿したい|投稿する|書いていい|残したい)[。!！?？]*$/;
export const CANCEL_ASK=/休講|補講/;
