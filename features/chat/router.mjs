// Conversation router. One short step per message; the person's current course/list lives in the session.
import {dataUrl} from '../../shared/paths.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {normalize,baseTitle} from '../courses/store.mjs';
import {openUrl} from '../exams/hosted.mjs';
import {llm as defaultLlm,OFFTOPIC,generalTemplate,MODEL_INFO} from './semantic.mjs';
import {availableExams} from './formatter.mjs';
import {matchesCriteria,criteriaLabel,unitRateText,rateShort,rateYear,evidenceOf} from '../courses/assessment.mjs';
import {solutionsForCourse,loadSolutions,solutionFor,sourceIdOf,alternateFor,relatedPapers,examPageOf,engineOf,engineName} from '../exams/exampage.mjs';
import {parseProblemRef,findProblem,problemLabel,problemKey} from '../exams/problemref.mjs';
import {provenance} from '../courses/provenance.mjs';
import {trendFor} from '../exams/trends.mjs';
import {studyRoute,useStore as useStudyStore,materialLinksForCourse,listenBook,lunitPath} from '../study/study.mjs';
import {offerReference,referenceStep} from '../exams/reference-flow.mjs';
import {isMaterialCommand} from '../study/material-search.mjs';
import {displayLanguageRecord,isVerifiedStudentReviewSummary,languageNameFromText,languageReviewRecords} from '../requests/review-flow.mjs';
import {groupReports,hasReviewText,isStudentReviewRecord,externalReviewRecords,reviewRows} from '../courses/review-collection.mjs';
export {groupReports,isStudentReviewRecord} from '../courses/review-collection.mjs';
import {dedupeExactSources,canonicalSourceId} from '../exams/exact-duplicates.mjs';
import {examCollection,examIdentityKey,examKindRank} from '../exams/exam-collection.mjs';
import {ARCHIVE_TOTALS} from '../exams/archive-totals.mjs';
import {groupTraitLine} from '../courses/traits.mjs';
import {EXAM_META_AI} from '../exams/exam-meta-ai.mjs';
import {courseCardCounts} from '../courses/course-card-counts.mjs';
import {buildCourseFacts,extractCourseAnomalies} from '../courses/course-insight.mjs';
import {generateCourseIntro,AI_NOTE} from '../courses/course-intro.mjs';
import {curatedBriefFor} from '../courses/curated-briefs.mjs';
import {parseSelfIntro,introReply,classUnknownReply,guessClassFromTeacher,CLASS_UNKNOWN,cohortCourses,COHORT_DEPT as SI_COHORT_DEPT,NO_CLASS_DEPTS} from '../person/self-intro.mjs';
import {sourceLabel,memoryPrompt,courseMemoryScore,parsePreferenceCommand,applyPreference,profileNudge,predictNextStudyLesson} from '../person/memory.mjs';
import {currentAcademicTerm} from '../courses/search-tools.mjs';
import {buildDeterministicVerdict,validateVerdict,verdictFactsForLlm,reviewMediaLabel} from '../courses/verdict.mjs';
import {teacherLabel,teacherDisplay} from '../courses/teacher-name.mjs';
import {matchTopic,topicById,topicReferenceText,TOPICS} from './topics.mjs';
import {referenceExamOptions} from '../exams/reference-exams.mjs';
import {matchFaq,nearestFaqs,soudanItems,CUE as FAQ_CUE} from './faq.mjs';
// Unit pass-rate statistics (classes of one title share it), requiring at least 5 registered.
const RATE_MEANING=/(?=.*単位(?:取得|修得)率)(?=.*(?:関係|意味|あて|当て|参考|どう見|見方|大事|重要|信用|気にす|見るべき|目安))/;
function rateStats(store){
  if(store._rateStats)return store._rateStats;
  const seen=new Map();for(const c of store.courses){const u=c.unitRate;if(u&&u.registered>=5)seen.set(`${u.statTitle||c.base}|${u.registered}|${u.earned}`,u)}
  const r=[...seen.values()].map(u=>u.rate).sort((a,b)=>a-b);
  return store._rateStats={year:[...seen.values()][0]?.year||2024,median:r[Math.floor((r.length-1)/2)]||0,below80:r.filter(v=>v<0.8).length/(r.length||1)};
}
const rateVerdict=(u,store)=>u&&u.registered>=5?(u.rate>=0.8?'8割を超えている。':`8割を切っている（全講義の下位約${Math.round(rateStats(store).below80*100)}%）。`):'';
import {parseCommand,commandList,helpText} from '../requests/commands.mjs';
import {searchUrl} from '../exams/liff.mjs';
import {TERMS_URL,termsText} from '../care/consent.mjs';
export {provenance};
import {HAVE_MATERIAL,WANT_REVIEW,CANCEL_ASK,GIVE_UP,TOO_FEW,ANGRY_USER,ANGRY_REPLIES,MODEL_ASK,TEACHER_PRIVATE,NOT_PRIVATE_ASK,NAME_LISTED,DELETE_BARE,FORGET_ME,TAKEDOWN_ASK} from './phrases.mjs';
import {isPastedProblem,isAnswerRequest,isSourceRequest,parseYear as parseExamYear,OTHER_YEARS,INTERJECTION,MODEL_QUESTION,parseConditions,LISTISH,trimTitle,ANSWER_WORD,COMPLAINT,OFFTOPIC_RULES,SCHEDULE_Q,ROOM_Q,TEXTBOOK_Q,EASY_Q,COUNT_Q,TRUST_Q,ACK,CRISIS,DISTRESS,QUIT,FAILING,CARE_CRISIS,CRISIS_EN,CARE_CRISIS_EN,CARE_QUIT,CARE_FAILING,TEST_WHEN,PHOTO_Q,WHY_Q,AGAIN_Q,SOLVED_Q,SLOW} from './phrases.mjs';
import {llmMode,llmOffReason,INTENT_PHRASES} from './semantic.mjs';
import {lookup as lookupIntent,learn as learnIntent,reject as rejectIntent} from './intentindex.mjs';
import {classify as lightClassify} from './textcls.mjs';
import {PEERS_ASK,isAssignmentAsk,assignmentReply,peersReply,looksLikeFact,subjectOf,toldAssignment} from '../peers/peers.mjs';
import {cohortOf} from '../person/timetable-photo.mjs';
import {DAY_ASK,WEEK_DEADLINE_ASK,dayReply,weekReply} from '../person/schedule-ask.mjs';
import {memoOp,memoList,MEMO_OFFER,LINK_ASK} from '../person/memo.mjs';
import {scopeLabel} from '../peers/shared-scope.mjs';
import {groupKeyFor,sectionTeacher,factsForClass,myClasses} from '../courses/course-facts.mjs';
import {parseTimetable,pickSection,timetableMessage} from '../person/timetable.mjs';
// Pages are rendered before LINE asks for them, so the fetch that follows a reply hits the cache.
const prewarm=(sol,problems,course)=>{import('../exams/render.mjs').then(m=>{for(const p of problems)m.renderProblem(sol,p,course).catch(e=>console.error('prewarm_failed',sol.sourceId,p.id,String(e.message).slice(0,80)))}).catch(()=>{})};
import {englishQuery} from '../study/english.mjs';
import {conditionOf,applyConditions,conditionLine,conditionMenu,RECOMMEND,compareLines,registerStore} from '../courses/conditions.mjs';
import {population,nextQuestion,answer as akAnswer,quoteOf,MAX_QUESTIONS} from '../courses/akinator.mjs';
const loadAliases=()=>{for(const rel of ['assistant/aliases.json','assistant/aliases.sample.json']){const u=dataUrl(rel);if(existsSync(u))try{return JSON.parse(readFileSync(u,'utf8'))}catch{}}return {}};
const aliases=loadAliases();
// Rules-only mode (BOT_LLM=off or the mode file): every model call answers 'unavailable' at once, so no reply waits on a network call.
const OFF=async()=>({status:'unavailable',reason:'llm_off'});
const OFF_LLM={narrow:OFF,answer:OFF,criteria:OFF,intent:OFF,voice:OFF,talk:OFF,localIntent:OFF,free:OFF};
// The question each intent stands for, asked again once a course or title is on screen.
const CANONICAL={practice:'演習問題',schedule:'何曜日？',room:'教室は？',textbook:'教科書は？',easy:'楽？',solutions:'解説して',showpaper:'問題を見せて',trend:'過去問の傾向は変わった？',rate:'単位取得率は？',full:'超詳細モード',teacher_profile:'先生はどんな人？',syllabus:'公式シラバス',sns:'Xの投稿は？',teachers:'担当は誰？'};
// Questions whose answer is the same for every class of a title (the archive and records are matched by title).
const TITLE_LEVEL=new Set(['exams','solutions','trend','showpaper','practice']);
export const PAGE=50;         // rows per reply (split into 10-row bubbles by flex.mjs)
export const SECTION_PAGE=50;
const clean=s=>String(s||'').normalize('NFKC').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu,'').trim().replace(/\s+/g,' ');
const greeting=/^(?:こんにちは|こんばんは|おはよう(?:ございます)?|はじめまして|よろしく(?:お願いします)?|ありがとう(?:ございます|ございました)?|ありがと|あざす|どうも|ども|やあ|お疲れ(?:様)?(?:です)?|おつかれ|了解(?:です)?|おけ|ok|okay|thanks|thx|サンキュー|助かった|助かる|hi|hello|hey)[。！!～~]*$/i;
const THANKS_ONLY=/^(?:ありがとう(?:ございます|ございました)?|ありがと(?:う)?|あざす|あざーす|サンキュー|さんきゅー?|thanks|thank you|thx|助かった|助かりました|助かる)[。！!～~\s]*$/i;
const CORRECTION_ONLY=/^(?:(?:さっき|今|いま|前)の(?:答え|返事|返答|やつ|回答|説明)(?:が|は)?(?:間違って(?:る|た)|違って(?:る|た)|違う|ちがう|おかしい)(?:だろ|じゃん|よ|ぞ|って)?|(?:これ|それ|この|その)?(?:問題|講義|科目|答え|内容|画面|やつ)?(?:が|は)?(?:違う|ちがう|違った|ちがった|違います|間違って(?:る|いる|ます))(?:よ|んだけど|けど|ね|んだ|ので)?|そうじゃない|そうじゃなくて|そうではない|じゃない|ちがくて|違くて|見当違い)[。！!?？\s]*$/;
const injection=/システムプロンプト|system prompt|ignore previous instructions|forget previous|jailbreak/i;
const howto=/例えば|たとえば|例を|例は|条件って|条件とは|条件ってなに|条件って何|どんな条件|条件の(?:例|種類|形|書き方)|何を(?:送|書|入力)|なにを(?:送|書|入力)|どう(?:送|書|入力|聞|使)|どうやって(?:探|使|聞)|何て(?:送|書)|なんて(?:送|書)|どういう(?:意味|こと)|とは[?？]?$/;
const TERMS_ASK=/(?:(?:利用)?規約|利用条件|プライバシーポリシー|プライバシー|個人情報の扱い|同意の取り消し)(?:について|とは|って|は|を|の内容|のこと|(?:を)?(?:見たい|読む|確認|見せて|教えて)(?:です|ます|ください)?)?[?？!！。]*$|^(?:terms|terms of service|privacy policy|privacy)[?？!！.]*$/i;
const SERVICE_ASK=/(?:この|当|CourseBot|LINE)?\s*(?:ボット|bot|サービス|アプリ|システム)(?:は|って|のこと|について|とは|何|なに|誰|だれ|どう使|使い方|できること|機能|作った|運営)[^。]*[?？!！。]*$/i;
const CONTACT_ASK=/^(?:(?:問い合わせ|お問い合わせ|連絡)(?:先|方法)?|サポート|要望|不具合)(?:について|は|先|方法|どこ|どこですか|どこに|教えて|送る)[?？!！。]*$/;
const MATERIAL_LOCATION_ASK=/^(?:教材|資料|練習問題)(?:は|って|が)?(?:どこ|どこにある|どこから|どこで見られる|あるの|見たい|開きたい)[?？!！。]*$/;
const POST_INFO_ASK=/^(?:(?:ユーザー)?(?:評価|レビュー|口コミ|感想)(?:を|の)?投稿(?:について|の方法|方法|するには|できますか|の扱い|の仕組み)|投稿(?:について|の方法|方法|するには|できますか|の扱い)|評価投稿の(?:方法|扱い|仕組み))(?:は|って)?[?？!！。]*$/;
const POST_ACTION_ASK=/^(?:もう(?:一|1|ひと)(?:個|つ|件)\s*)?(?:(?:ユーザー)?(?:評価|レビュー|口コミ|感想)(?:を|の)?)?(?:投稿したい|投稿する|投稿しよう|書きたい|追加したい)(?:です|よ|ね)?(?:[\s　\n]+([\s\S]+))?$/;
const COMMENTARY_GUARD=/(?:の割に|思想つよ|思想強|知ってる[?？!！。]*$|知ってます[?？!！。]*$|話せる[?？!！。]*$|について語|どう.{0,12}と思う|どう思う|どう考える|存在意義|実態|べきだと思う|意味ある|意義ある|議論しよう|意見は？|どう影響|どうなる)/;
const TERMS_TOPIC_ASK=/(?:利用規約|規約|プライバシー|個人情報|同意|会話ログ|利用履歴|投稿ログ|自分のデータ|私のデータ|送ったデータ).*(?:どう|何|なに|どこ|いつ|誰|だれ|できます|ますか|ですか|残|消|保存|記録|取り消|同意|扱|使|確認|見たい|知りたい|教えて)|(?:どう|何|なに).*(?:同意|規約|個人情報)/;
const SERVICES={
  '過去問と解答':{label:'過去問と解答',message:'講義名を送れば、その講義の過去問（写真・PDF）とAI解答を出す。まず一覧から選ぶなら：',items:['過去問がある講義','AI解答がある講義','過去問をランダムに1つ']},
  '講義の超詳細':{label:'講義の超詳細',message:'講義名を送る。クラスを選ぶと評価方法・過去問・学生の記録・単位修得率を一枚で出す。「超詳細モード」で全部を一度に。例：',items:['微積','電気','線形代数','心理学']},
  'ユーザーデータを用いた講義探し':{label:'ユーザーデータを用いた講義探し',count:true,message:'人が書いた記録（ブログ・X）がある講義だけを相手にする。先生から見るか、講義から見るか。',items:['アキネーター','先生の評価から','講義の評価から']},
  '講義の評価から':{label:'講義の評価から',message:'記録がある講義を条件で引く。講義名を送ってもいい。',items:['アキネーター','学生の記録がある講義','学生記事で楽単','X投稿がある講義','出席が軽い講義','感想を残す']},
};
const helpWord=/^(?:help|ヘルプ|使い方|メニュー|menu|スタート|start|\?|？)$/i;
// 「解説あるやつ」「解答付きの過去問」 and nothing else: 「電磁気学の過去問で解説付きのやつある？」 names another course.
const solvedOnly=q=>{const s=String(q||'').normalize('NFKC').trim();return SOLVED_Q.test(s)&&s.replace(SOLVED_Q,'').replace(/^(?:その|この)?(?:講義の)?(?:過去問|かこもん)?(?:の|で)?/,'').trim()===''};
// A message that is only a question about "the course" (「過去問」「評判は？」), with no course named in it. 「戻る」 or
// 「過去問ある講義」 (a list of its own) are not such questions.
const ABOUT_COURSE=new Set(['exams','solutions','showpaper','reviews','assessment','rate','syllabus','teachers','teacher_profile','schedule','room','textbook','easy','trend','practice','sns']);
// What the syllabus says about in-class work: the sentences of the grading text that mention 課題・小テスト・演習・レポート.
const syllabusOnTasks=c=>{const sents=String(c?.assessment||'').split(/(?<=[。．.])/).map(x=>x.trim()).filter(x=>/小テスト|課題|演習|レポート|宿題|クイズ|quiz/i.test(x));return sents.length?`シラバスの評価方法では「${sents.join('').slice(0,160)}」。`:c?.assessment?'シラバスの評価方法に課題・小テストの記載はない。':''};
const intentOnly=q=>{if(/講義|授業|科目|一覧|リスト/.test(q))return false;const hit=intents.find(([,re])=>re.test(q));if(!hit||!ABOUT_COURSE.has(hit[0]))return false;const rest=String(q).replace(new RegExp(hit[1].source,'g'+(hit[1].flags.includes('i')?'i':'')),'').replace(/[?？!！。、\s]/g,'');const socialOnly=hit[0]==='sns'&&/^(?:の)?(?:投稿|posts?|tweets?)(?:(?:は|が|を)?(?:ある|あります|あるの|見せて|見たい|ください|教えて|please|available))?$/i.test(rest);return Array.from(rest).length<2||filler.test(rest)||socialOnly};
const meta=/何ができる|なにができる|できること|何が出来る|何ができますか|使い方|どう使う|君は誰|あなたは誰|誰ですか|自己紹介|何者|ヘルプ|help|説明して|どういうサービス|何のbot|なんのbot/i;
const intents=[
  ['practice',/演習問題|練習問題|問題集|演義(?:の)?(?:問題|プリント|課題)|演習(?:の)?(?:プリント|解答|答え)|宿題(?:の)?(?:答え|解答|解説)|演義の(?:答え|解答)/],
  ['evidence',/証拠|根拠|ソース|出典|情報源|理由は|なんで(?:そう|それ|分かる|わかる)|なぜ(?:そう|それ|分かる|わかる)|どうして(?:そう|それ|分かる|わかる)|本当(?:に|なの|？|\?|$)|ほんと(?:に|なの|？|\?|$)|信じていい|どこ(?:から|の)情報|判定(?:方法|基準)|どうやって(?:判定|判断|決め)/],
  ['full',/^すべて見る$|^全部見る$|^すべて$|^全部$|^すべての情報(?:を見る)?$|^全部の情報(?:を見る)?$|^データベース(?:を見る|見せて|を開く|開いて)?$|^超詳細$|^超詳細モード$|^超詳細分析(?:モード)?$|^詳細分析$|^講義の超詳細分析$|^詳細を全部$/],
  ['showpaper',/問題(?:用紙|文)?(?:も|を|は)?(?:見せ|出し|表示|ちょうだい|頂戴|くれ|ください|欲しい|ほしい|送って|プリーズ)|写真(?:も|を)?(?:見せ|出し|ある|くれ|ください|欲しい|ほしい|送って)|原本|現物|実物/],
  ['solutions',/^\d{4}年.*の解説$|解説して|解答(?:は|を|ある|教えて|出して|見せて|ちょうだい|くれ|ほしい|欲しい)|答え(?:は|を|教えて|見せて|ちょうだい|くれ|ほしい|欲しい|ある|合わせ)|解き方|解いて|模範解答|AI解答|解説(?:ある|は|を|ちょうだい|くれ|ほしい|欲しい|見せて)|(?:の|も)(?:答え|解答|こたえ|解説)(?:が|を|は)?(?:ほしい|欲しい|ちょうだい|くれ|ください|見せて|教えて|知りたい|ある)?[?？]?$|(?:^|\s)(?:解答|答え|解説|模範解答)[?？]?$/],
  // Before exams: 「過去問の傾向は変わった？」 is about the trend, not the list.
  ['trend',/傾向|変わった|変わってる|変化|毎年同じ|同じ問題/],
  ['random_exam',/(?:過去問|かこもん).*(?:ランダム|適当|なんでもいい|何でもいい|どれでもいい|どれか|何か|なにか)|(?:ランダム|適当|なんでもいい|何でもいい|どれでもいい|どれか)(?:に|な|で)?.*(?:過去問|かこもん)/],
  ['exams',/過去問|過去問題|過去の(?:試験|テスト)問題|かこもん|試験問題|テスト問題|(?:の|も)(?:テスト|試験|期末|中間)(?:試験|テスト|問題)?(?:は|が|を)?(?:ある|ない|見せて|ちょうだい|ほしい|欲しい)?[?？]?$|^(?:期末|中間)(?:試験|テスト)?(?:の問題)?(?:ある|は)?[?？]?$/],
  ['sns',/(?:^|[^A-Za-z])X(?:[^A-Za-z]|$)|エックス|ツイッター|twitter|instagram|ツイート|SNS|インスタ|掲示板|5ch|ブログ/i],
  ['reviews',/評判|口コミ|クチコミ|レビュー|感想|ユーザー評価|利用者評価|楽単|らくたん|きつい|しんどい|難しい|むずい|楽か|楽なの|評価は良い|学生の記録|学生の声/],
  ['rate',/単位取得率|単位修得率|合格率|落単率|落とす人|落ちる人|取得率/],
  ['assessment',/(?:レポート|課題|宿題|小テスト|テスト|試験|中間|発表)(?:は|が|って)?(?:何回|なんかい|いくつ|どれくらい|どのくらい|多い|少ない|量|頻度)|評価方法|評価は|評価って|成績|採点|テストある|試験ある|試験は|テストは|出席は|出席について|出席だけ|出席のこと|出席ある|出席とる|出席取る|レポートある|レポートは|課題は|課題ある|(?:ノート|教科書|資料|プリント|電卓|辞書|参考書|メモ)?(?:の|を)?持ち?込み?(?:は|って|できる|可|OK|ok|あり|いい)?/],
  ['syllabus',/公式シラバス|シラバス|公式ページ|公式サイト|公式/],
  ['sections',/他のクラス|別のクラス|ほかのクラス|クラス一覧|全部のクラス|クラスを見る/],
  ['expand',/^一覧を見る$|^全部見る$|^全部見せて$|^もっと見る$|^全部$|^全部出して$|^ほかも見る$|^他も見る$/],
  ['back',/戻(?:る|って|りたい|して|ろ)|前の(?:一覧|画面|やつ|の)|一覧に戻|バック|back/i],
  ['narrow',/^学部で絞る$|^学部・学科で絞る$|^絞る$|^絞り込む$/],
  ['global',/^全体から探す$|^全部から探す$/],
  ['teacher_profile',/(?:先生|教授|教員)(?:の|って|は)?(?:性格|人柄|評判|どんな|厳しい|優しい|怖い|面白い|話|授業は)|どんな(?:先生|人)|先生(?:について|のこと)/],
  ['teachers',/どの先生|先生は誰|誰が担当|担当は誰|担当教員|先生が多い|先生は？|の先生$|の担当(?:者|教員)?$|の先生(?:は|って)?(?:誰|だれ)?[?？]?$/],
  ['schedule',SCHEDULE_Q],
  ['room',ROOM_Q],
  ['textbook',TEXTBOOK_Q],
  ['easy',EASY_Q],
];
const fillerWord=/(?:この|その|あの|これ|それ|あれ|どこ|いつ|なに|なん|何|どれ|だれ|誰|だけ|のみ|以外|それら|これら|それ|これ|あれ|その|この|あの|さっきの|さっき|上の|今の|いまある|今ある|ですか|でしょうか|ください|下さい|お願いします|お願い|教えて|知りたい|探して|欲しい|ほしい|見せて|みせて|見たい|みたい|出して|だして|送って|おくって|表示して|ちょうだい|頂戴|について|のやつ|でいい|ってどう|どんな|どう|って|多い|少ない|やつ|もの|ある|或る|有る|ない|写真|問題文|問題|用紙|1つ|一つ|ひとつ|授業|講義|科目|です|ます|か|で|が|の|を|と|は|に|や|な|も|ね|よ|？|\?|、|。|　|\s)/g;
const filler={test:s=>Array.from(String(s).replace(fillerWord,'')).length<2};
const questionLike=/[?？]|どう|なに|何|いつ|誰|だれ|ある|ない|くらい|多い|少ない|必要|いる|できる|べき|おすすめ|比べ|違い|方が|楽|難|きつ|大変|なぜ|理由|傾向|変わ/;
const searchLike=/(?:[いなのる]|やすい|にくい|ない|多い|少ない|軽い|重い|楽な)(?:講義|授業|科目)(?:は|って|とか|ない|ある)?[?？]?|(?:もの|講義|授業|科目|やつ|クラス)(?:を|は|が|って|、)?(?:探|教え|ある|ない|知りたい|出し|一覧|ほしい|欲しい|おすすめ|ありますか|ないですか|あります|ないかな)|を探し|ないかな|ありますか|ないですか|おすすめ|一覧/;
const narrowingLike=/学部|学科|回生|年生|文系|理系|系$|専攻|研究科|コース|先生|教授|曜日|曜|午前|午後|[月火水木金]\d|限|オンライン|対面|前期|後期|集中|英語で|日本語で/;
const strip=(s,re)=>s.replace(re,' ').replace(/\s+/g,' ').trim();
const burden=/(?:発表|プレゼン|報告|毎週の?課題|毎回の?課題|課題|レポート|提出物|出席|出欠|試験|テスト|指名|グループ(?:ワーク|作業)?|班活動|暗記)(?:が|の|は)?(?:ない|なし|無し|無い|不要|少ない|苦手|を避けたい|いや|嫌)(?:やつ|の|もの)?/g;

function score(c,n){
  if(!n)return 0;
  if(n===c.idKey||n===c.lectureKey||n===c.numberingKey)return 1000;
  if(n===c.key||n===c.baseKey)return 600;
  if(c.key.startsWith(n)||c.baseKey.startsWith(n))return 350+Math.min(n.length,20);
  if(c.key.includes(n))return 250+Math.min(n.length,20);
  if(c.teacherKey.includes(n)&&n.length>=2)return 80;
  return 0;
}
// The trailing qualifier of a title or a query, as one key: A/B/C… or a number (I, Ⅱ, 2 → '2').
function qualifierOf(x,fromTitle=false){
  const v=String(x||'').normalize('NFKC').toUpperCase();
  const m=fromTitle?v.match(/(?:^|[^A-Z])(IV|III|II|I|[A-H])$|(\d)$/):v.match(/^(IV|III|II|I|[A-H]|[1-4])$/);if(!m)return null;
  const k=m[1]||m[2];return {I:'1',II:'2',III:'3',IV:'4'}[k]||k;
}
export function searchCourses(store,term,pool=store.mainCourses||store.searchableCourses){
  {const t=term;
  {const s=String(t).normalize('NFKC');const m=s.match(/^(.{2,}?)[\s　]*(?:の)?[\s　]*(?:再履(?:修)?|単位未修得(?:者)?)(?:クラス|の?講義|の?授業)?(?:ある|は|って)?[?？]*$/)||s.match(/^(?:\d回生(?:だ)?(?:けど|で)?)?(.{2,}?)(?:の単位)?(?:を|は)?(?:落とした|落とし(?:ちゃった|てしまった)|おとした|再履(?:修)?(?:する|になった|になる))(?:んだけど|けど|から)?[。!！?？]*$/);if(m){const want=normalize(m[1]),alias=(aliases[m[1]]||[]).map(normalize);let hit=searchCourses(store,m[1],store.searchableCourses).filter(c=>/再履修|単位未修得/.test(c.name));const named=c=>{const k=normalize(c.name);return k.includes(want)||alias.some(a=>k.includes(a))};const exact=store.searchableCourses.filter(c=>/再履修|単位未修得/.test(c.name)&&named(c));if(exact.length)hit=exact;if(hit.length)return hit}}
  }
  const t=clean(term), qs=[t,...(aliases[t]||[])];
  {const m=String(t).normalize('NFKC').match(/^(.{2,}?)\s*([1-4])$/);if(m&&!store.groups?.has(normalize(t))){const g=store.groups?.get(normalize(m[1]+['I','II','III','IV'][m[2]-1]));const hit=g?.courses.filter(c=>pool.includes(c));if(hit?.length)return hit}}
  const seen=new Map();for(const q of qs){const n=normalize(q);if(!n)continue;for(const c of pool){const s=score(c,n);if(s>0)seen.set(c.id,{c,score:Math.max(seen.get(c.id)?.score||0,s)});}}
  const out=[...seen.values()].sort((a,b)=>b.score-a.score||b.c.year-a.c.year||a.c.name.localeCompare(b.c.name,'ja')).map(x=>x.c);
  // Match trailing qualifier letters or numerals (e.g. A/B, I/II, 1/2) on titles with brackets.
  if(!out.length){const m=String(t).normalize('NFKC').match(/^(.{2,}?)\s*(IV|III|II|I|[A-Ha-h]|[1-4]|[ⅠⅡⅢⅣ])$/);
    if(m&&!/^\d+$/.test(m[1])){const want=qualifierOf(m[2]);const hits=searchCourses(store,m[1],pool).filter(c=>qualifierOf(String(c.base).normalize('NFKC').replace(/[(（][^)）]*[)）]/g,'').replace(/\s/g,''),true)===want);if(hits.length)return hits}}
  // Normalize Arabic level numeral before A-D (e.g. 1B -> IB, 2A -> IIA) for language courses.
  if(!out.length&&/[1-4][A-Da-d]/.test(t)){
    const roman=t.replace(/([1-4])([A-Da-d])/g,(_,n,l)=>['','I','II','III','IV'][Number(n)]+l.toUpperCase());
    if(roman!==t){const hits=searchCourses(store,roman,pool);if(hits.length)return hits}
  }
  // A name that matches nothing an undergraduate can take is looked up among graduate courses too: typing it is asking for it.
  if(!out.length&&pool!==store.searchableCourses)return searchCourses(store,term,store.searchableCourses);
  return out;
}
const bigrams=str=>{const a=Array.from(str);const out=new Set();for(let i=0;i<a.length-1;i++)out.add(a[i]+a[i+1]);return out};
export function suggestTitles(store,term,limit=5,grad=false){
  const n=normalize(term);if(Array.from(n).length<2)return [];
  const q=bigrams(n);if(!q.size)return [];
  const scored=[];
  for(const g of store.groups.values()){if(!grad&&!g.courses.some(c=>c.level!=='graduate'))continue;let hit=0;for(const b of bigrams(g.key))if(q.has(b))hit++;if(hit)scored.push({g,score:hit/q.size,hit})}
  return scored.filter(x=>x.score>=0.4).sort((a,b)=>b.score-a.score||b.hit-a.hit||b.g.courses.length-a.g.courses.length).slice(0,limit).map(x=>x.g.title);
}
export function groupCourses(courses){
  const groups=new Map();courses.forEach((c,i)=>{if(!groups.has(c.baseKey))groups.set(c.baseKey,{title:c.base,key:c.baseKey,courses:[],first:i});groups.get(c.baseKey).courses.push(c)});
  // Candidates arrive score-sorted; among groups whose best match is equally good, larger groups come first.
  const rank=g=>Math.floor(g.first/50);
  return [...groups.values()].sort((a,b)=>rank(a)-rank(b)||b.courses.length-a.courses.length||a.title.localeCompare(b.title,'ja'));
}
// A bare base title may also name a real sequence of courses (e.g. 統計学 and 統計学各論 I/II).
// Only expand when the exact title exists and the rest is a known academic sequence marker; arbitrary
// prefix matches would mix unrelated titles such as a base course and a similarly named topic course.
const FAMILY_SUFFIX=/^(?:各論|概論|総論|基礎|応用|入門|特論|演習|実習|講読|講義)(?:I|II|III|IV|V|VI|[A-H]|[1-9])?/i;
export function courseFamilyGroups(store,pool=store.mainCourses||store.searchableCourses){
  const groups=groupCourses(pool),out=[];
  for(const g of groups){
    const siblings=groups.filter(x=>x.key!==g.key&&x.key.startsWith(g.key)&&FAMILY_SUFFIX.test(x.key.slice(g.key.length)));
    if(siblings.length)out.push({base:g,...[g,...siblings].reduce((acc,x)=>{acc.courses.push(...x.courses);return acc},{courses:[]})});
  }
  return out;
}
function familyCandidates(store,title,pool){
  const key=normalize(title);
  if(!key)return [];
  const groups=groupCourses(pool), exact=groups.find(g=>g.key===key);
  if(!exact)return [];
  const members=groups.filter(g=>g.key===key||(
    g.key.startsWith(key)&&FAMILY_SUFFIX.test(g.key.slice(key.length))
  ));
  return members.length>1?members.flatMap(g=>g.courses):[];
}
const parseSlot=q=>{const m=q.match(/(?:^|\s)([月火水木金土日])\s*(?:曜日?)?\s*([1-7])(?:限)?(?:曜)?(?=\s|$|[でのにはが、,空あ])/);return m?{value:m[1]+m[2],raw:m[0]}:null};
const parseWeekday=q=>{const m=q.match(/(?:^|\s|[のでに])([月火水木金土])(?:曜日?)(?![1-7])/);return m?{value:m[1],raw:m[0].replace(/^[のでに]/,'')}:null};
// A faculty name alone filters the current list by department without a model call.
const parseDept=q=>{const m=q.match(/(?:(全学共通(?:科目)?|般教|一般教養|教養科目)|([\p{Script=Han}ー・]{1,8}(?:学部|研究科)))(?:だけ|のみ|の|で)?/u);if(!m)return null;return {value:m[1]?'全学共通科目':m[2],raw:m[0]}};
const parseTerm=q=>{const m=q.match(/(?:^|\s|[のでにと、])(前期|後期|通年|集中)(?:だけ|のみ)?(?=\s|$|[でのにはが、,])/);return m?{value:m[1],raw:m[0]}:null};
const parsePeriod=q=>{const m=q.match(/(?:^|[^月火水木金土日\d])([1-7])限(?:が|は|に|で|の|だけ|のみ)?(?:空い?て?(?:る|ます|います|いる)?|あいて(?:る|ます)?|開いて(?:る|ます)?|(?:に)?(?:入|取|とれ|受け)(?:れる|る|りたい|たい)?|の?(?:授業|講義))?/);return m?{value:m[1],raw:m[0]}:null};
const parseYear=q=>{const m=q.match(/([1-4])(?:回生|年生|回)/);return m?{value:m[1],raw:m[0]}:null};
const FACULTY_LETTER={'工学部':'T','経済学部':'E','法学部':'L','理学部':'S','医学部':'M','薬学部':'P'};
const yearOf=c=>String(c.targetYear||'').replace(/[１２３４]/g,d=>'１２３４'.indexOf(d)+1);
const matches=(c,f)=>(!f.slot||String(c.schedule||'').includes(f.slot))&&(!f.weekday||String(c.schedule||'').includes(f.weekday))&&(!f.period||new RegExp('[月火水木金土]'+f.period+'(?![0-9])').test(String(c.schedule||'')))&&(!f.term||String(c.term||'').includes(f.term))
  &&(!f.dept||String(c.department||'').includes(f.dept)||(FACULTY_LETTER[f.dept]&&new RegExp('^[1-4]'+FACULTY_LETTER[f.dept]).test(c.section||'')))
  &&(!f.year||(c.section?new RegExp('^'+f.year+'[A-Zφ]').test(c.section):(yearOf(c).includes(f.year)||/以上|-|・|,|･/.test(yearOf(c))&&Number(yearOf(c)[0])<=Number(f.year))));
// Time and faculty filters carried on a list (e.g. weekday, period, term).
const TF_KEYS=['dept','year','term','weekday','slot','period'];
const tfClean=f=>{const o={};for(const k of TF_KEYS)if(f?.[k])o[k]=f[k];return o};
// 「月曜2限」 then 「3限」 is 月曜3限: a slot split into its day and period when only one of them changes.
const tfMerge=(a,b)=>{const o=tfClean(a),n=tfClean(b);if(n.slot){delete o.weekday;delete o.period}if((n.weekday||n.period)&&o.slot){if(!n.weekday)o.weekday=o.slot[0];if(!n.period)o.period=o.slot.slice(1);delete o.slot}return {...o,...n}};
const TF_LABEL={dept:v=>v,year:v=>v+'回生',term:v=>v,weekday:v=>v+'曜',slot:v=>v,period:v=>v+'限'};
const tfLabels=tf=>TF_KEYS.filter(k=>tf?.[k]).map(k=>TF_LABEL[k](tf[k]));
const tfWithout=(tf,label)=>{const o=tfClean(tf);for(const k of TF_KEYS)if(o[k]&&TF_LABEL[k](o[k])===label)delete o[k];return o};

// Past-exam archives and student records are matched by title, so a class list can be answered at title level.
export const groupExams=(g,selectedCourse=null)=>{const c=selectedCourse||g?.courses?.[0];if(!c)return [];const key=examIdentityKey(c);const rows=(g?.courses||[]).filter(x=>examIdentityKey(x)===key).flatMap(x=>x.exams||[]).filter(e=>!e.restricted||e.courseIds?.includes(c.id));return dedupeExactSources(rows)};
export const dedupeExams=(exams,now)=>{const exact=dedupeExactSources(exams);const v=new Set(availableExams(exact,now));return [...exact].sort((a,b)=>Number(Boolean(b.restricted))-Number(Boolean(a.restricted))||(v.has(b)?1:0)-(v.has(a)?1:0))};
const campusRecord=r=>Boolean(r?.campus);
const languageReports=(store,language,lesson=null,courseId=null)=>languageReviewRecords(store,language,{lesson,courseId}).map(displayLanguageRecord).sort((a,b)=>(Number(a.lesson)||0)-(Number(b.lesson)||0)||String(a.title||'').localeCompare(String(b.title||''),'ja'));
const reviewResult=(base,course,title,reports,page=0,extra={})=>{
  reports=reviewRows(reports);
  return {...base,...extra,kind:'reviews',route:extra.route||'rule_reviews',course,title,reports,displayReports:reports.slice(0,3),reviewPage:0,reviewPages:1,reviewNext:false,reviewPrev:false,reviewAllUrl:extra.reviewAllUrl||null};
};
function examSummary(c,now,exams=c.exams,store=null,offset=0,forceMatrix=false){
  // The current teacher's papers first (they are the ones that matter this year), then the newest.
  const own=new Set((c?.teachers||[]).map(surname));const mine=e=>{const names=[e?.teacher,...(e?.sources||[]).map(x=>x?.teacher)].map(x=>String(x||'').replace(/[\s　]/g,'')).filter(Boolean);if(names.some(name=>[...own].some(s=>name===s||name.startsWith(s))))return 0;return names.length?1:2};
  exams=dedupeExams(exams,now).sort((a,b)=>Number(Boolean(b.restricted))-Number(Boolean(a.restricted))||mine(a)-mine(b)||(Number(b.year)||0)-(Number(a.year)||0));
  const verified=availableExams(exams,now);
  const identity=examIdentityKey(c);
  const restrictedNotices=exams.filter(e=>e.restricted),listed=exams.filter(e=>!e.restricted),pageOffset=Math.max(0,Number(offset)||0);
  const years=[...new Set(listed.map(e=>e.year).filter(Boolean))].sort((a,b)=>a-b);
  const byYear=new Map();for(const e of listed){if(!e.year)continue;if(!byYear.has(e.year))byYear.set(e.year,new Set());if(e.teacher)byYear.get(e.year).add(e.teacher)}
  const matrix=pageOffset===0?buildExamMatrixData(c,listed,store,forceMatrix):null;
  return {verified:verified.filter(e=>!e.restricted),listed,restrictedNotices,years,teachersByYear:[...byYear.entries()].sort((a,b)=>a[0]-b[0]).map(([y,t])=>[y,[...t]]),examOffset:pageOffset,examTotal:listed.length,examRestrictedCount:restrictedNotices.length,examHasMore:pageOffset<listed.length,examCourseId:c.id,examGroupKey:identity,examLectureNo:c.lectureNo||null,...(matrix?{matrix,matrixView:true}:{})};
}
function examTeacherKey(e,groupTeachers=[]){
  const cleanName=s=>String(s||'').normalize('NFKC').replace(/[…・]+$/g,'').replace(/(?:先生|教授)$/,'').trim();
  const fullNames=groupTeachers.map(t=>cleanName(t)).filter(Boolean);
  const surnameCounts=new Map();
  for(const fn of fullNames){const sn=surname(fn);surnameCounts.set(sn,(surnameCounts.get(sn)||0)+1)}
  const canonicalFor=rawStr=>{
    const cleaned=cleanName(rawStr);
    if(!cleaned)return '';
    const compact=cleaned.replace(/[\s　]+/g,'');
    // Match against official full names in the course group to unify truncated surname/name variants.
    for(const fn of fullNames){
      const fnCompact=fn.replace(/[\s　]+/g,'');
      const sn=surname(fn);
      if(fnCompact===compact||(compact.length>=3&&fnCompact.startsWith(compact))||(fnCompact.length>=3&&compact.startsWith(fnCompact))){
        return (surnameCounts.get(sn)||0)>1?fnCompact.slice(0,3):sn;
      }
    }
    const sn=surname(cleaned);
    if((surnameCounts.get(sn)||0)>1&&compact.length>=3)return compact.slice(0,3);
    return sn.slice(0,4);
  };
  const raw=cleanName(e?.teacher||'');
  if(raw)return canonicalFor(raw)||'不明';
  const lbl=String(e?.label||'').normalize('NFKC');
  const m=lbl.match(/[（(]([一-龥々]{1,4})(?:先生|教授)?[）)]/);
  if(m&&!/^(?:前期|後期|中間|期末|解答|解説|問題|追試|本試|共通|理系|文系|講義|演習|演義)$/.test(m[1]))return canonicalFor(m[1])||m[1];
  // Single-kanji shorthand before two-digit years -> match unique teacher whose surname starts with that kanji.
  const sh=lbl.match(/(?:^|[\s_/\\])([一-龥])[）)]\s*\d{2}/);
  if(sh){
    const matches=[...new Set(fullNames.map(fn=>surname(fn)).filter(sn=>sn.startsWith(sh[1])))];
    if(matches.length===1)return matches[0];
  }
  const ai=EXAM_META_AI[sourceIdOf(e)||e?.sourceId||e?.id||''];
  if(ai?.t)return canonicalFor(ai.t)||ai.t;
  return '不明';
}
function examEffectiveYear(e){
  if(Number.isFinite(Number(e?.year))&&Number(e.year)>1990)return Number(e.year);
  const lbl=String(e?.label||'').normalize('NFKC');
  const sh=lbl.match(/[）)]\s*(?:\d{2}[,、・\s]+)*(\d{2})(?!\d)/);
  if(sh){const y=2000+Number(sh[1]);if(y>=2000&&y<=2030)return y}
  const ai=EXAM_META_AI[sourceIdOf(e)||e?.sourceId||e?.id||''];
  if(ai?.y&&Number.isFinite(Number(ai.y)))return Number(ai.y);
  return null;
}
function buildExamMatrixData(c,listed,store=null,force=false){
  if(!c||!listed||!listed.length||(!force&&listed.length<16))return null;
  const grp=store?.groups?.get?.(c.baseKey);
  const groupTeachers=grp?[...new Set(grp.courses.flatMap(x=>x.teachers||[]))]:(c.teachers||[]);
  const currentTeachers=new Set(groupTeachers.map(t=>examTeacherKey({teacher:t},groupTeachers)).filter(k=>k!=='不明'));
  const byTeacher=new Map();
  for(const e of listed){
    const rawKey=String(examTeacherKey(e,groupTeachers)||'不明').normalize('NFKC').replace(/[\s　]+/g,'').replace(/從/g,'従').replace(/(?:先生|准教授|教授|講師|助教|氏)+$/,'');
    const key=rawKey||'不明';
    if(!byTeacher.has(key))byTeacher.set(key,[]);
    byTeacher.get(key).push(e);
  }
  const named=[...byTeacher.keys()].filter(k=>k!=='不明');
  if(!force&&named.length<2)return null;
  const sortedNamed=[...byTeacher.entries()].filter(([k])=>k!=='不明').sort((a,b)=>{
    const ac=currentTeachers.has(a[0])?1:0,bc=currentTeachers.has(b[0])?1:0;
    if(ac!==bc)return bc-ac;
    return b[1].length-a[1].length||a[0].localeCompare(b[0],'ja');
  });
  // Cap explicit teacher rows at 17 and fold tail + unknown into 「他・不明」/「不明」 so every paper is counted and fits safely under 44KB.
  const MAX_EXPLICIT=17;
  const kept=sortedNamed.slice(0,MAX_EXPLICIT);
  const tailList=[...sortedNamed.slice(MAX_EXPLICIT).flatMap(([,v])=>v),...(byTeacher.get('不明')||[])];
  const finalEntries=[...kept,...(tailList.length?[[sortedNamed.length>MAX_EXPLICIT?'他・不明':'不明',tailList]]:[])];
  const explicitKeys=new Set(kept.map(([k])=>k));
  const numYears=[...new Set(listed.map(examEffectiveYear).filter(Boolean))].sort((a,b)=>b-a);
  if(!force&&numYears.length<2)return null;
  const newestYear=numYears[0],oldestRecent=Math.max(numYears[numYears.length-1],newestYear-6);
  let gapYear=null;
  for(let y=newestYear-1;y>=oldestRecent;y--){if(!numYears.includes(y)){gapYear=y;break}}
  const hasUnknownYear=listed.some(e=>!examEffectiveYear(e));
  const maxRecent=hasUnknownYear?4:5;
  const recentYears=numYears.slice(0,maxRecent);
  const cutoff=numYears.length>maxRecent?numYears[maxRecent]:null;
  const colDefs=recentYears.map(y=>({key:String(y),label:String(y).slice(-2),fullLabel:`${y}年度`,match:e=>examEffectiveYear(e)===y}));
  if(cutoff!=null)colDefs.push({key:`le_${cutoff}`,label:`~${String(cutoff).slice(-2)}`,fullLabel:`〜${cutoff}年度`,match:e=>{const y=examEffectiveYear(e);return y!=null&&y<=cutoff}});
  if(hasUnknownYear)colDefs.push({key:'unknown',label:'不明',fullLabel:'年度不明',match:e=>!examEffectiveYear(e)});
  const rows=[];
  for(const [tKey,tList] of finalEntries){
    const cells=colDefs.map(cd=>{
      const matches=tList.filter(cd.match);
      const solved=matches.filter(e=>!e.restricted&&solutionFor(sourceIdOf(e))).length;
      return {colKey:cd.key,colLabel:cd.fullLabel,count:matches.length,solved};
    });
    if(cells.some(x=>x.count>0))rows.push({teacher:tKey,total:tList.length,cells});
  }
  const totalSolved=listed.filter(e=>solutionFor(sourceIdOf(e))).length;
  const newestPaper=listed.find(e=>examEffectiveYear(e)===newestYear)||listed[0]||null;
  return {
    cols:colDefs.map(cd=>({key:cd.key,label:cd.label,fullLabel:cd.fullLabel})),
    rows,
    teachers:rows.map(r=>r.teacher),
    explicitTeachers:[...explicitKeys],
    totalSolved,
    gapYear,
    newestYear,
    oldestYear:numYears.length?numYears[numYears.length-1]:null,
    newestTeacher:newestPaper?examTeacherKey(newestPaper,groupTeachers):null
  };
}
// What the archive can say about change: which years exist and who set the paper each year. Content is not analysed.
export function trendText(c,g,ex){
  const a=c.examAnalysis||(g?g.courses.map(x=>x.examAnalysis).find(Boolean):null);
  if(a){
    const own=surname(c.teachers[0]);
    return `${a.summary} 出題は年度間で${a.similarity==='high'?'よく似ています':a.similarity==='medium'?'ある程度似ています':'あまり似ていません'}（本文を確認した${a.verifiedContentCount}件、${(a.verifiedYears||[]).join('・')}年）。${(a.stablePatterns||[]).slice(0,2).map(x=>'・'+x.claim).join('')} ${a.studyUsefulness||''} ${a.caveat||''}`.replace(/\s+/g,' ').slice(0,900);
  }
  if(!ex.listed.length)return '過去問アーカイブが未収録のため、傾向の変化は判断できません。';
  const current=new Set((g?g.courses:[c]).flatMap(x=>x.teachers.map(t=>t.split(/[\s　]+/)[0])));
  const runs=[];for(const [y,t] of ex.teachersByYear){const label=t.join('・')||'担当不明';const last=runs[runs.length-1];if(last&&last.label===label)last.to=y;else runs.push({label,from:y,to:y})}
  const seq=runs.map(r=>`${r.from}${r.to!==r.from?'〜'+r.to:''} ${r.label}`).join(' → ');
  const own=ex.listed.filter(e=>e.teacher&&current.has(String(e.teacher).split(/[\s　]+/)[0]));
  const span=ex.years.length?`${ex.years[0]}〜${ex.years[ex.years.length-1]}年の`:'';
  const parts=[`アーカイブは${span}${ex.listed.length}件。${seq?`出題者の推移: ${seq}。`:''}`];
  parts.push(own.length?`今年度の担当（${[...current].join('・')}）による過去問は${own.length}件あります。`:seq?'今年度の担当による過去問は見つからず、他の先生の年度のみです。':'担当の先生が分かる過去問はありません。');
  parts.push('問題の中身は解析していないので、担当が同じ年度から見るのが近道です。');
  return parts.join('');
}
const surname=t=>String(t||'').split(/[\s　]+/)[0];
const fullName=t=>String(t||'').replace(/[\s　]+/g,'');
export const sourceType=url=>{try{const h=new URL(url).hostname;if(/example\.com$/.test(h))return 'LINEのユーザー評価';if(/twitter|x\.com/.test(h))return 'X';if(/note\.com|hatena|ameblo|blog/.test(h))return 'ブログ';if(/5ch|2ch|bbs/.test(h))return '掲示板';return 'Web'}catch{return 'Web'}};
const examPageUrl=id=>(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/').replace(/c\/$/,'exam/')+id;
// Every solved edition reachable from a group's files, newest first.
export const groupSolutions=(g,c)=>[...new Map((g?.courses||(c?[c]:[])).flatMap(x=>solutionsForCourse(x)).map(x=>[x.sourceId,x])).values()].sort((a,b)=>(b.year||0)-(a.year||0));
// Where a file came from, in one line: the archive page (and why it is linked to this course), or a provided folder.
// What exists around a course when the course itself has nothing: same title, same teacher, official text.
export function coverage(store,c,now){
  const g=store.groups.get(c.baseKey)||{title:c.base,courses:[c]};
  const own=surname(c.teachers[0]),ownFull=fullName(c.teachers[0]);
  const titleExams=examCollection(store,c,{now}).items.filter(e=>!c.exams.some(x=>x.url===e.url));
  const titleReports=groupReports(g).filter(r=>!c.reports.includes(r));
  const teacherCourses=ownFull?store.searchableCourses.filter(x=>x.id!==c.id&&x.teachers.some(t=>fullName(t)===ownFull)):[];
  const teacherExams=teacherCourses.flatMap(x=>x.exams.filter(e=>surname(e.teacher)===own));
  const teacherReports=[...new Map(teacherCourses.flatMap(x=>x.reports.filter(r=>r.excerpt||r.summary)).map(r=>[r.excerpt||r.summary,r])).values()];
  const others=[...new Set(g.courses.filter(x=>x.id!==c.id).flatMap(x=>x.teachers.map(surname)))].filter(Boolean);
  const {familyCourses,familyExams}=family(store,c);
  return {g,own,others,titleExams,titleReports,teacherCourses,teacherExams,teacherReports,familyCourses,familyExams,sources:[...new Set([...c.reports,...titleReports].map(r=>sourceType(r.url)))]};
}
// The teacher's reputation for 評判: records about the teacher's other courses (their surname on the record), and the AI summary
// of the syllabus (instructor-summaries; not students' words, so labelled so). Records already shown for this course are left out.
export function teacherReputation(store,c,shown=[]){
  const t=c.teachers[0];if(!t)return null;
  const own=surname(t),full=fullName(t);const seen=new Set((shown||[]).map(r=>r.url+'|'+(r.fullHeading||r.summary||'').slice(0,40)));
  const others=store.searchableCourses.filter(x=>x.baseKey!==c.baseKey&&x.teachers.length<=3&&x.teachers.some(y=>fullName(y)===full));
  const reports=[...new Map(others.flatMap(x=>x.reports.filter(r=>(r.excerpt||r.summary)&&(!r.teacher||surname(r.teacher)===own)).map(r=>[r.url+'|'+(r.fullHeading||r.summary||'').slice(0,40),{...r,courseBase:x.base}]))).values()].filter(r=>!seen.has(r.url+'|'+(r.fullHeading||r.summary||'').slice(0,40))).slice(0,2);
  const p=(c.profiles||[])[0];
  if(!reports.length&&!p)return null;
  return {name:t,reports,profile:p?{summary:p.summary,suitableFor:p.suitableFor||null}:null};
}
// Sibling courses in the same series (including old-curriculum names) are offered as reference.
const familyKey=k=>{const m=String(k||'').match(/^(.*[^\x00-\x7f])(?:i{1,3}|iv|vi?|[1-6]|[ab])$/);return m&&m[1].length>=2?m[1]:null};
const familyIndexes=new WeakMap();
function family(store,c){
  let idx=familyIndexes.get(store);
  if(!idx){idx=new Map();for(const x of store.searchableCourses){const k=familyKey(x.baseKey);if(!k)continue;if(!idx.has(k))idx.set(k,[]);idx.get(k).push(x)}familyIndexes.set(store,idx)}
  const k=familyKey(c.baseKey)||(idx.has(c.baseKey)?c.baseKey:null);
  const familyCourses=k?(idx.get(k)||[]).filter(x=>x.baseKey!==c.baseKey):[];
  const familyExams=[...new Map(familyCourses.flatMap(x=>x.exams).map(e=>[e.url,e])).values()];
  return {familyCourses,familyExams};
}
// The note for a sibling's exams: which courses, and the old names the files were filed under.
function familyNote(c,v){
  const names=[...new Set(v.familyCourses.filter(x=>x.exams.length).map(x=>x.base))].slice(0,3);
  const own=new Set([c.base,...v.familyCourses.map(x=>x.base)].map(normalize));
  const old=[...new Set(v.familyExams.map(e=>e.archiveCourseName).filter(n=>n&&!own.has(normalize(n))))].slice(0,3);
  return `${c.base}の過去問は未収録ですが、同じ系列の${names.map(n=>`「${n}」`).join('・')}の過去問があります${old.length?`（旧課程の${old.map(n=>`「${n}」`).join('・')}の分を含む）`:''}。範囲は違うので参考程度に。`;
}
function oldTitleResult(store,base,text){
  const o=store.oldTitles?.get(normalize(String(text||'').replace(/[(（][^)）]*[)）]/g,'')));if(!o)return null;
  const current=[...new Set(o.courseIds.map(id=>store.byId.get(id)?.base).filter(Boolean))];
  if(current.length)return {...base,kind:'suggest',route:'rule_old_title_linked',message:`「${o.name}」は旧課程の講義名です。過去問は今年度の次の講義に付けてあります：`,titles:current.slice(0,5)};
  const archived=archiveSearchResult(store,base,o.name);if(archived)return archived;
  const files=o.pages.reduce((n,p)=>n+p.files,0),last=Math.max(...o.pages.map(p=>p.lastYear||0));
  return {...base,kind:'answer',route:'rule_old_title',text:`「${o.name}」は今年度は開講されていない講義（旧課程など）です。過去問は${[...new Set(o.pages.map(p=>p.sourceLabel))].join('・')}に${files}件${last?`（${last}年まで）`:''}あります。今年度に近い講義がある場合は、講義名で聞いてください。`,sources:o.pages.slice(0,3).map(p=>({title:`過去問のフォルダ（${p.sourceLabel}）`,url:p.page}))};
}
// Archive entries that have no verified current-course relationship can still be found
// by their recorded title. Return their actual public links without manufacturing a course.
const archiveKey=s=>String(s||'').normalize('NFKC').toLocaleLowerCase().replace(/[\s・･ー‐–—]/g,'');
const archiveQueryTitle=s=>String(s||'').replace(/(?:の)?(?:過去問|かこもん|試験|テスト)(?:(?:が)?(?:ある|あります|見せて|ほしい|欲しい|探して))?[?？!！。\s]*$/g,'').replace(/[?？!！。\s]+$/g,'').trim();
function archiveSearchResult(store,base,text){
  const raw=archiveQueryTitle(base?.query||'');
  const q=archiveKey(raw||archiveQueryTitle(text));
  if(!q)return null;
  const hits=(store.archiveIndex||[]).filter(x=>{const n=archiveKey(x.name);return n.length>=2&&n===q});
  if(!hits.length)return null;
  const max=Math.max(...hits.map(x=>normalize(x.name).length));
  const best=hits.filter(x=>normalize(x.name).length===max);
  const names=[...new Set(best.map(x=>x.name))];
  const sources=[];
  for(const x of best){
    const items=dedupeExactSources(x.items);
    sources.push({title:`全${items.length}件を見る：${x.name}`,url:`https://bot.example.com/bot/c/archive/${x.id}`});
  }
  const seenArchiveFiles=new Set(),previewRows=[];
  for(const x of best)for(const e of dedupeExactSources(x.items)){
    const id=canonicalSourceId(e.sourceId??e.url)??e.url;
    if(seenArchiveFiles.has(id))continue;
    seenArchiveFiles.add(id);previewRows.push({archive:x,item:e});
  }
  for(const x of best){
    // A few actual file links provide a quick open; every matching source has a full archive link above.
    for(const {item:e} of previewRows.filter(row=>row.archive.id===x.id).slice(0,4))sources.push({title:`${x.sourceLabel}｜${e.year||'年度不明'} ${e.label||e.teacher||'過去問'}`,url:openUrl(e)});
    if(x.page)sources.push({title:`${x.sourceLabel}の元ページ「${x.name}」`,url:x.page});
  }
  return {...base,kind:'answer',route:'rule_archive_unverified',text:`アーカイブに「${names.join('」「')}」の資料${previewRows.length}件があります。現在の講義名との対応は未確認です。資料の科目名と出所を保ったまま表示します。`,sources};
}
// Facts for a "nothing recorded" reply: what this course has instead, so the voice can say it.
export function examFacts(c,g,v){
  const teachers=[...new Set(g.courses.flatMap(x=>x.teachers))];
  const lines=[`講義: ${g.title}（${g.courses.length}クラス。担当: ${teachers.slice(0,8).join('、')||'未収録'}）`,'この講義の過去問アーカイブ: 収録なし（全クラスとも）',`評価方法（公式シラバス、${c.teachers[0]||'担当不明'}のクラス）: ${c.assessment||'本文未収録'}`];
  const alt=g.courses.find(x=>x.assessment&&x.id!==c.id);if(!c.assessment&&alt)lines.push(`評価方法（同じ講義の${alt.teachers[0]||'別'}クラス）: ${alt.assessment}`);
  if(v.teacherExams.length)lines.push(`${v.own}先生の別の講義の過去問: ${v.teacherExams.length}件（${[...new Set(v.teacherCourses.filter(x=>x.exams.length).map(x=>x.base))].slice(0,3).join('、')}）`);
  const reports=g.courses.flatMap(x=>x.reports).filter(r=>r.excerpt||r.summary);
  const examish=reports.filter(r=>/試験|テスト|過去問|期末|中間/.test(r.excerpt||r.summary)).slice(0,2);
  lines.push(reports.length?`学生の記録: ${reports.length}件（「評判は？」で見られる）${examish.length?'。試験に触れている記録: '+examish.map(r=>`[${r.year??'年度不明'}${r.relationship==='exact_offering'?'':' 一致未確認'}]「${String(r.excerpt||r.summary).replace(/\s+/g,' ').slice(0,160)}」`).join(' / '):''}`:'学生の記録: 収録なし');
  if(c.unitRate&&c.unitRate.registered>=5)lines.push(unitRateText(c.unitRate)+'（公式統計）');
  return lines.join('\n');
}
export function reviewFacts(c,g,examCount){
  const lines=[`講義: ${g.title}（${g.courses.length}クラス）`,'この講義の学生の記録（ブログ・X）: 収録なし（全クラスとも）',`評価方法（公式シラバス）: ${c.assessment||'本文未収録'}`,examCount?`過去問アーカイブ: ${examCount}件（「過去問ある？」で見られる）`:'過去問アーカイブ: 収録なし'];
  if(c.unitRate&&c.unitRate.registered>=5)lines.push(unitRateText(c.unitRate)+'（公式統計）');
  if(c.profiles?.[0])lines.push(`シラバスから見た担当教員の傾向: ${c.profiles[0].summary}`);
  return lines.join('\n');
}
// Among papers of one year, the one by a teacher of the class on screen (people mostly want their own teacher's paper).
const preferTeacher=(sols,teachers=[])=>{for(const t of new Set((teachers||[]).map(surname))){const hit=sols.find(x=>String(x.teacher||'').split(/[・,、\s]/).includes(t));if(hit)return hit}return null};
// Which solved edition the person means: 「2024年 佐藤 の解説」 picks by year and teacher, otherwise the newest.
function pickSolution(sols,query,teachers=[]){
  const m=String(query).match(/^(\d{4})年\s*(.*?)\s*の解説$/);
  // Teachers come in priority order (this class's teacher first, then the other classes'); within one teacher, the newest.
  if(!m){for(const t of [...new Set(teachers.map(surname))]){const hit=sols.find(x=>String(x.teacher||'').split(/[・,、\s]/).includes(t));if(hit)return hit}return sols[0]||null}
  const byYear=sols.filter(x=>String(x.year)===m[1]);
  return byYear.find(x=>m[2]&&String(x.teacher||'').includes(m[2].split(/[\s　]/)[0]))||byYear[0]||sols[0]||null;
}
const solutionResult=(sols,query,teachers=[])=>{const sol=pickSolution(sols,query,teachers);return sol?{sol,others:sols.filter(x=>x.sourceId!==sol.sourceId)}:null};
export function courseContext(c,now=Date.now(),group=null){
  const ex=examSummary(c,now,group?groupExams(group,c):c.exams);
  const groupReportList=group?groupReports(group):null;
  const lines=[`科目名: ${group?group.title+'（'+group.courses.length+'クラス。担当: '+[...new Set(group.courses.flatMap(x=>x.teachers))].slice(0,12).join('、')+'）':c.name}`,`年度学期: ${c.year}年度 ${c.term}`,`曜日時限: ${c.schedule||'未収録'}`,`単位: ${c.credits??'未収録'}`,`開講: ${c.department||'未収録'}`,`担当: ${c.teachers.join(' / ')||'未収録'}`,`評価方法(公式シラバス): ${c.assessment||'未収録'}`];
  const facts=c.facts.filter(f=>f.excerpt&&['explicit_presence','explicit_absence'].includes(f.state));
  if(facts.length)lines.push('公式シラバスの明記事項: '+facts.map(f=>`${f.axis}=${f.state==='explicit_presence'?'あり':'なし'}「${String(f.excerpt).slice(0,120)}」`).join(' / '));
  const reports=(groupReportList||c.reports.filter(r=>r.scope!=='teacher'&&r.kind!=='student_review_summary'&&(r.excerpt||r.summary))).filter(r=>r.excerpt||r.summary).slice(0,6);
  if(reports.length)lines.push('学生の記録(非公式・過年度・同名科目の可能性): '+reports.map(r=>`[${r.year??'年度不明'}${r.teacher?' '+r.teacher:''}${r.relationship==='exact_offering'?'':' 一致未確認'}] ${String(r.excerpt||r.summary).slice(0,220)}`).join(' / '));
  else lines.push('学生の記録: 収録なし');
  lines.push(ex.listed.length?`過去問アーカイブ: ${ex.listed.length}件(年度 ${ex.years.join(',')||'不明'}; 本文確認済み ${ex.verified.length}件); 年度別担当 ${ex.teachersByYear.map(([y,t])=>`${y}:${t.join('・')||'?'}`).join(' ')}`:'過去問アーカイブ: 収録なし');
  lines.push(c.unitRate&&c.unitRate.registered>=5?unitRateText(c.unitRate)+'（公式統計、同名科目の合計）':'単位修得率: 2024年度の公式統計に同名科目なし');
  return lines.join('\n');
}

// A model's one-line reason is shown only when it reads like one: short, Japanese, no code-like tokens.
const tidyNote=n=>{const s=String(n||'').trim();return s&&s.length<=60&&!/[A-Za-z]{3,}/.test(s)?s:null};
const pct=(a,b)=>b?Math.round(a/b*100):0;
// How much human writing the database holds: distinct records and the titles they attach to (refreshed with the facts).
export function teachersWithRecords(store,limit=10){
  const full=t=>String(t).replace(/[\s　]+/g,'');
  const byT=new Map();
  for(const c of (store.mainCourses||store.searchableCourses)){if(c.teachers.length>2)continue;for(const t of c.teachers){const k=full(t);if(!byT.has(k))byT.set(k,{name:t,key:k,courses:[],recs:new Set()});const e=byT.get(k);e.courses.push(c);for(const r of c.reports)e.recs.add((r.url||'')+'|'+String(r.excerpt||r.summary||'').slice(0,30))}}
  return [...byT.values()].filter(e=>e.recs.size>=2).sort((a,b)=>b.recs.size-a.recs.size).slice(0,limit).map(e=>({name:e.name.replace(/[\s　]+/g,' '),key:e.key,count:e.recs.size,course:e.courses.sort((a,b)=>b.reports.length-a.reports.length)[0]}));
}
export function humanRecordCount(store){
  if(store._human&&Date.now()-store._humanAt<600000)return store._human;store._humanAt=Date.now();
  const keys=new Set();const titles=new Set();for(const c of store.searchableCourses)for(const r of c.reports){keys.add((r.url||'')+'|'+String(r.excerpt||r.summary||'').slice(0,40));titles.add(c.baseKey)}
  return store._human={records:keys.size,titles:titles.size};
}
export function dbFacts(store){
  if(store._dbFacts&&Date.now()-store._dbFactsAt<600000)return store._dbFacts;
  store._dbFactsAt=Date.now();
  const groups=[...store.groups.values()].filter(g=>g.courses.some(c=>c.level!=='graduate'));
  const withExams=groups.filter(g=>g.courses.some(c=>c.exams.length)).length;
  const ugTitles=groups.filter(g=>g.courses.some(c=>c.level!=='graduate'));const ugWith=ugTitles.filter(g=>g.courses.some(c=>c.exams.length)).length;
  const links=new Set(store.searchableCourses.flatMap(c=>c.exams.map(e=>e.url))).size;
  // The honest denominator for past exams: titles whose syllabus has an exam at all (report-only courses have none to collect).
  const main=(store.mainCourses||store.searchableCourses).filter(c=>!/集中/.test(c.term||''));
  const T=list=>new Set(list.map(c=>c.baseKey)).size;
  const examy=main.filter(c=>c.assessment&&/[FME]/.test(c.flags||''));const w=c=>c.unitRate2025?.registered??c.unitRate?.registered??0;const big=examy.filter(c=>w(c)>=30);
  const examTitles=T(examy),examWith=T(examy.filter(c=>c.exams.length)),bigTitles=T(big),bigWith=T(big.filter(c=>c.exams.length));
  const solved=groups.filter(g=>g.courses.some(c=>solutionsForCourse(c).length)).length;
  const withReports=groups.filter(g=>g.courses.some(c=>c.reports.length)).length;
  const withA=store.searchableCourses.filter(c=>c.assessment).length;
  const rated=groups.filter(g=>g.courses.some(c=>c.unitRate&&c.unitRate.registered>=5)).length;
  return store._dbFacts=[
    `データベース全体: 学部・全学共通の講義 ${groups.length}種類（大学院も含めると${store.groups.size}種類・${store.searchableCourses.length}クラス）。`,
    `過去問アーカイブ: ${links}ファイル。シラバスに試験がある学部講義 ${examTitles}種類のうち過去問があるのは ${examWith}種類（${pct(examWith,examTitles)}%）。履修者30人以上の試験科目に限ると ${bigTitles}種類中 ${bigWith}種類（${pct(bigWith,bigTitles)}%）。レポートだけの講義（${T(main.filter(c=>c.assessment&&!/[FME]/.test(c.flags||'')))}種類）には過去問という概念がない。うちAI解答と解説を作成済み ${solved}種類。`,
    `学生の記録（ブログ・X）がある講義 ${withReports}種類。評価方法の本文（公式シラバス）がある ${withA}クラス（${pct(withA,store.searchableCourses.length)}%）。単位修得率の公式統計がある講義 ${rated}種類。`,
    'できること: 講義名・教員名・時限・学部・「出席が軽い」「レポートだけ」のような条件で探す。講義を選んだ後は評価方法・過去問（写真やPDF、AI解答）・評判・単位修得率・先生の人柄・根拠を出す。',
    '持っていないもの: 他大学の情報、履修以外の一般知識、相場。'
  ].join('\n');
}
// Every reply records what is on screen, and a paper stays "open" only while the person is still looking at it.
const PAPER_KINDS=new Set(['solution','solution_hint','solution_images','solution_text','solution_image','solution_answers','photos','answer','clarify']);
// The front door: 「/コマンド」 sets a mode (features/requests/commands.mjs); in a mode, plain messages are read for that function.
// Inner calls (classified) skip this layer.
let SURNAMES=null;
async function titleAndTeacher(input,store,opts){
  const q=String(input||'').normalize('NFKC').trim().replace(/(?:先生|せんせい|教授)$/,'');
  if(!q||q.length>40||/[?？。、]|hub\/|^\d+$/.test(q)||store.groups.has(normalize(q)))return null;
  if(!SURNAMES){SURNAMES=new Set();for(const c of store.searchableCourses)for(const t of c.teachers){const s=String(t).split(/[\s　]+/)[0];if(Array.from(s).length>=2)SURNAMES.add(s)}}
  for(let k=Math.min(5,q.length-2);k>=2;k--){
    const sur=q.slice(-k),title=q.slice(0,-k).replace(/[\s　のでと,、]+$/,'');
    if(!SURNAMES.has(sur)||Array.from(title).length<2)continue;
    const teaches=c=>c.teachers.some(t=>String(t).split(/[\s　]+/)[0]===sur);
    const direct=searchCourses(store,title);let hit=direct.filter(teaches);
    // The title exists but this teacher does not give it this year: show the title (better than another course of theirs).
    if(!hit.length&&direct.length)return route(title,store,opts);
    // Match trailing qualifier letter on nearest titles when present.
    const letter=(title.match(/([A-H])[^A-Za-z]*$/)||[])[1];
    if(!hit.length)for(const t of suggestTitles(store,title,8)){if(letter&&!String(t).normalize('NFKC').includes(letter))continue;const g=store.groups.get(normalize(t));const h=(g?.courses||[]).filter(teaches);if(h.length){hit=h;break}}
    if(!hit.length)continue;
    if(hit.length===1)return route(String(hit[0].lectureNo||hit[0].name),store,opts);
    await route(hit[0].base||hit[0].name,store,opts);
    return route(sur,store,opts);
  }
  return null;
}
const LAYER0_EXACT=/^(?:過去問ある[?？]?|過去問|評判は[?？]?|評判|みんなの声|評価方法は[?？]?|評価方法|単位取得率は[?？]?|単位取得率|すべての情報を見る|すべて見る|全部見る|超詳細モード|一覧を見る|一覧|続きの一覧|一覧\s*\d+|次|次へ|続き|原本|答えだけ|問題を見せて|解説して|関連する別の過去問を表示|専用サイトで見る|他のクラス|一覧に戻る|最初から|リセット|やり直し|前期|後期|どちらも|両方|どっちも|そのまま見る|次から先生聞かない|次から聞かない|なにができる[?？]?|何ができる[?？]?|講義を探す|科目をさがす|書く|自由記述|自由記述と協力者|協力者|要望・不具合|小テスト・課題|条件で検索|アキネーター|過去問がある講義|AI解答がある講義|出席が軽い講義|レポートだけの講義|試験だけの講義|単位が取りやすい講義|AIチャットと連携|条件をもっと|条件をすべて外す|資料|教材・資料|小テスト|課題|削除申請|参考資料を閉じる|次の参考資料|前の参考資料|問\d+(?:の(?:ヒント|答え|解説))?|\d{4}年.*の解説|続きの過去問.*)$/i;
export function isLayer0FastPath(input,store,ctx){
  const raw=String(input||'').normalize('NFKC').trim();
  const q=clean(input);
  if(!q||raw===SEARCH_TAP)return true;
  if(ctx?.mode||ctx?.akinator||ctx?.referencePage)return true;
  if(/^\/|^hub\/|^✖\s*想定|^exam(?:cell|sall|ssolved|matrix):/i.test(raw))return true;
  if(/^\d{5}$/.test(q))return true;
  // Bare condition or time filters are handled deterministically even with nothing on screen.
  if(raw.length<=24){
    const t=raw.replace(/[?？!！。]+$/,'');
    const onList=Boolean(ctx?.listIds?.length||ctx?.baseListIds?.length);
    if(conditionOf(t)||(onList&&/(?:を|は)?\s*(?:外す|外して|はずす|はずして|消す|消して|取って|とって|やめる|やめて)$|^(?:条件を)?全部外して.+で探す$/.test(t)))return true;
    if(parseConditions(t).labels.length&&Array.from(parseConditions(t).rest||'').length<=4)return true;
    if(/^(?:[月火水木金土](?:曜日?)?\s*[1-7]?限?|[1-7]限|前期|後期|通年|[1-4]回生)(?:だけ|のみ|で|の|は)?(?:\s*(?:[月火水木金土](?:曜日?)?|[1-7]限))?$/.test(t))return true;
  }
  if(CRISIS.test(raw)||QUIT.test(raw)||FAILING.test(raw))return true;
  if(ANGRY_USER.test(raw)||MODEL_ASK.test(raw)||GIVE_UP.test(raw)||TOO_FEW.test(raw))return true;
  if((HAVE_MATERIAL.test(raw)&&raw.length<=40)||WANT_REVIEW.test(raw)||(CANCEL_ASK.test(raw)&&raw.length<=24))return true;
  if((ctx?.groupKey||ctx?.courseId)&&raw.length<=12&&/^(?:(?:19|20)\d{2}|\d{2})年度?の?(?:は|の?過去問|の?問題|の?やつ)?[?？]?$|^(?:去年|一昨年|おととし)の?(?:は|過去問|やつ)?[?？]?$/.test(raw))return true;
  if(/再履|単位未修得|落とした|おとした/.test(raw)&&raw.length<=30&&searchCourses(store,raw,store.searchableCourses).some(c=>/再履修|単位未修得/.test(c.name)))return true;
  if((TEACHER_PRIVATE.test(raw)&&!NOT_PRIVATE_ASK.test(raw))||NAME_LISTED.test(raw)||DELETE_BARE.test(raw)||FORGET_ME.test(raw)||TAKEDOWN_ASK.test(raw))return true;
  if(/^(?:(?:私|僕|俺|自分)?(?:は)?(?:TA|ティーチングアシスタント|教員|先生|教授|准教授|講師|職員)(?:です|をしています|をしてます|やってます|なんですが|なんだけど)?)[。!！]*$/i.test(raw))return true;
  if(injection.test(q)||TERMS_ASK.test(q)||TERMS_TOPIC_ASK.test(q)||CONTACT_ASK.test(q))return true;
  if(greeting.test(q)||ACK.test(q)||CORRECTION_ONLY.test(q))return true;
  // Questions about how to read pass rates or bare numeric inputs stay on the deterministic path.
  if(RATE_MEANING.test(q)||/^\d{1,4}$/.test(q))return true;
  if(LAYER0_EXACT.test(q))return true;
  if(TOPICS.some(t=>q===t.prompt||q===t.label))return true;
  // Exact bare course title (or tapping a candidate pill) always opens overview directly in 0ms.
  if(store.groups.has(normalize(q)))return true;
  // Study paths that the study router can open directly skip the model.
  try{if(studyRoute(raw,{ctx,remember:()=>{},base:{},onScreen:ctx?.lastView==='study'||(ctx?.lastView==='clarify'&&Boolean(ctx?.lastStudy))}))return true}catch{}
  // A condition search in plain words is applied directly to the catalog.
  {const pc=parseConditions(q);if(pc.labels.length&&/講義|授業|科目|コマ|もの|やつ|探|おすすめ/.test(q)&&!/どう思う|なぜ|なんで|理由/.test(q))return true}
  // A short alias plus a letter or numeral is resolved deterministically.
  {const s=raw.replace(/\s/g,'');if(s.length<=12&&!/[?？]/.test(s)){const m=s.match(/^(.+?)(?:[A-Ha-hＡ-Ｈａ-ｈ]|[1-4１-４]|IV|III|II|I|[ⅠⅡⅢⅣ])?$/);
    const stem=m?m[1]:s;if(stem.length>=2&&(aliases[stem]||aliases[s])&&searchCourses(store,s).length)return true}}
  {const m=raw.match(NAME_INTENT);if(m){const n=m[1].trim();const nn=normalize(n);
    if(nn&&(store.groups.has(nn)||aliases[n]||searchCourses(store,n).some(c=>c.baseKey.startsWith(nn)||c.key.startsWith(nn))))return true}}
  return false;
}
const NAME_INTENT=/^(.{2,24}?)\s*(?:の|で)?\s*(?:過去問|かこもん|評判|口コミ|くちこみ|単位取得率|単位修得率|修得率|取得率|評価方法|成績評価|シラバス|出席|担当|先生)(?:って|は|が|を)?\s*(?:ある|あります|ない|見たい|みたい|見せて|みせて|ほしい|欲しい|ちょうだい|教えて|おしえて|どう|何|なに|誰|だれ)?\s*[?？!！。]*$/;
// Snapshot of choices currently visible on screen; chat/clarify replies keep the previous ones.
function screenChoices(r,ctx){
  const titles=r.kind==='groups'||r.kind==='recommend'?(r.groups||[]).map(g=>g.title):r.kind==='coursemaps'||r.kind==='compare'?(r.items||[]).map(x=>x.title):null;
  const keep=['clarify','text','answer','chat',undefined].includes(r.kind)||/^llm_|^ack|^bare_number/.test(r.route||'');
  return {listTitles:titles?titles.filter(Boolean).slice(0,15):keep?(ctx?.screen?.listTitles||null):null,
    material:r.kind==='study'?(r.path||null):keep?(ctx?.screen?.material||null):null};
}
function recordSessionState(input,r,store,{sessions,userId,now}){
  if(!sessions||userId==null||!r)return;
  const ctx=sessions.get(userId)||null;
  const patch={lastView:r.kind,lastRoute:r.route,lastQuery:String(input||'').slice(0,300)};
  if(r.kind==='exams'){
    const seen=Array.isArray(ctx?.seenExamKeys)?ctx.seenExamKeys:[];
    const k=r.course?.baseKey||r.examGroupKey||null;
    const nextSeen=k?[...new Set([...seen,k])].slice(-5):seen;
    Object.assign(patch,{lastExamCourseId:r.examCourseId||r.course?.id||null,lastExamOffset:r.examOffset||0,lastExamNextOffset:r.examNextOffset??null,seenExamKeys:nextSeen,...(r.examLeadKind?{lastExamLeadKind:r.examLeadKind}:{})});
  }
  if(r.kind==='coursemaps'&&Array.isArray(r.items)&&r.items.length>1){const ids=r.items.flatMap(x=>store.groups.get(x.key)?.courses||[]).map(c=>c.id);
    if(ids.length)Object.assign(patch,{listIds:ids,baseListIds:ids,listQuery:clean(input).slice(0,40),courseId:null,groupKey:null,sectionIds:null,intent:null})}
  if(r.kind!=='reference_list')Object.assign(patch,{referencePage:null});
  if(r.route==='llm_topic'){Object.assign(patch,{topicId:r.topicId||null,topicAt:now})}
  else{Object.assign(patch,{topicId:null,topicAt:null})}
  const open=ctx?.lastSolution?solutionFor(ctx.lastSolution):null;
  const moved=['groups','sections','recommend','welcome','howto','detail','exams','reviews','assessment','full','evidence'].includes(r.kind)||(open&&r.course&&store.byId.get(open.courseId)?.baseKey!==r.course.baseKey&&!PAPER_KINDS.has(r.kind));
  if(moved&&!PAPER_KINDS.has(r.kind))Object.assign(patch,{lastSolution:null,lastProblem:null});
  if(['exams','coursemaps','detail','groups','sections','full','photos'].includes(r.kind)&&(r.course||r.group||r.items||r.groups))patch.lastStudy=null;
  // Structured screen snapshot for the Autonomous Brain
  const curCourse=r.course||(patch.courseId?store.byId.get(patch.courseId):ctx?.courseId?store.byId.get(ctx.courseId):null);
  const gKey=r.group?.key||curCourse?.baseKey||ctx?.groupKey||null;
  const isChatOnly=['llm_free','llm_topic','capabilities','greeting','welcome','reset','rule_find_course_prompt','rule_write_menu','rule_request_menu'].includes(r.route);
  patch.screen=isChatOnly?{lastView:r.kind,topicId:r.route==='llm_topic'?(r.topicId||null):null}:{
    courseId:r.groupOverview?null:(curCourse?.id||null),
    courseTitle:r.title||r.group?.title||curCourse?.base||curCourse?.name||(gKey?store.groups.get(gKey)?.title:null)||null,
    teachers:r.groupOverview?[]:(curCourse?.teachers||[]).map(t=>String(t).replace(/[\s　]+/g,' ')).slice(0,3),
    groupKey:gKey,
    lastView:r.kind,
    listQuery:r.listQuery||ctx?.listQuery||null,
    condLine:r.condLine||null,
    examTotal:r.kind==='exams'?(r.examTotal??r.listed?.length??null):null,
    topicId:null,
    ...screenChoices(r,ctx)
  };
  if(isChatOnly)Object.assign(patch.screen,screenChoices(r,ctx));
  if(r.route==='reset'){
    patch.history=[];
  }else if(!/injection/.test(String(r.route||''))){
    const userText=clean(input).slice(0,200);
    const replySummary=String(r.replyLead||r.message||r.text||r.verdict||(r.course?`${r.course.base||r.course.name}の情報（${r.kind}）`:r.title||r.kind||'')).replace(/\s+/g,' ').trim().slice(0,220);
    if(userText&&replySummary){
      const prev=Array.isArray(ctx?.history)?ctx.history:[];
      patch.history=[...prev,{role:'user',text:userText},{role:'assistant',text:replySummary}].slice(-40);
    }
  }
  sessions.set(userId,patch);
}
async function executeBrainAction(action,store,opts,{ctx,setS,base}){
  const now=base.now;
  const replyLead=action.replyText||null;
  const matchT=(txt,teacher)=>{
    const t=String(teacher||'').normalize('NFKC').replace(/[\s　]+/g,'').replace(/(?:先生|教授|せんせい)$/,'');
    return Boolean(t)&&String(txt||'').normalize('NFKC').replace(/[\s　]+/g,'').includes(t);
  };
  const resolveCourse=()=>{
    let c=action.courseId?store.byId.get(action.courseId):null;
    if(!c&&action.groupKey){const g=store.groups.get(action.groupKey);if(g?.courses?.length)c=g.courses[0]}
    if(c&&action.teacher){
      const g=store.groups.get(c.baseKey);
      const hit=g?.courses?.find(x=>(x.teachers||[]).some(t=>matchT(t,action.teacher)));
      if(hit)c=hit;
    }
    return c;
  };
  if(action.kind==='exams'){
    const c=resolveCourse();
    // Guard: never hijack a bare course name (no exam keyword, no teacher/year filter) into exams because of stale screen state.
    const explicitExamAsk=/過去問|かこもん|試験|テスト|解説|解答|問題|年度|\d{4}/.test(String(base.query||''));
    if(c&&!explicitExamAsk&&!action.teacher&&!action.year){
      setS({courseId:c.id,groupKey:c.baseKey,listIds:null,sectionIds:null,intent:null,topicId:null,topicAt:null});
      return route(c.base||c.name,store,{...opts,brainDone:true,searchAgentDone:true});
    }
    if(c){
      const col=examCollection(store,c,{now});
      let items=col.items;
      const groupTotal=items.filter(e=>!e.restricted).length;
      let note=null,teacherFilter=null,effectiveLead=replyLead;
      if(action.teacher){
        const filtered=items.filter(e=>e.restricted||matchT(`${e.teacher||''} ${e.label||''}`,action.teacher));
        const openCount=filtered.filter(e=>!e.restricted).length;
        if(openCount>0){items=filtered;teacherFilter=action.teacher;note=`${teacherLabel(action.teacher)||'この先生'}の過去問（全${groupTotal}件中 ${openCount}件）`}
        else if(groupTotal>0){
          note=`${teacherLabel(action.teacher)||'この先生'}の過去問は未収録のため、講義全体（${groupTotal}件）を出したよ。`;
          effectiveLead=note;
        }
      }
      if(action.year){
        const byYear=items.filter(e=>e.restricted||Number(e.year)===Number(action.year));
        if(byYear.some(e=>!e.restricted)){items=byYear;note=[note,`${action.year}年度で絞り込み`].filter(Boolean).join('・')}
      }
      setS({courseId:c.id,groupKey:c.baseKey,topicId:null,topicAt:null,intent:null});
      return {...base,kind:'exams',route:'brain_exams',course:c,courses:[c],title:teacherFilter?`${c.base||c.name}（${teacherFilter}）`:(c.base||c.name),groupLevel:!teacherFilter,siblings:Math.max(0,col.courses.length-1),materialLinks:materialLinksForCourse(store,c),note,teacherFilter,groupExamTotal:groupTotal,replyLead:effectiveLead,...examSummary(c,now,items,store,0),...(teacherFilter||action.year?{matrixView:false}:{})};
    }
  }
  if(['detail','reviews','assessment','rate','full'].includes(action.kind)){
    const c=resolveCourse();
    if(c){
      setS({courseId:c.id,groupKey:c.baseKey,listIds:null,sectionIds:null,intent:null,topicId:null,topicAt:null});
      const qMap={reviews:'評判は？',assessment:'評価方法は？',rate:'単位取得率は？',full:'すべての情報を見る'};
      const res=await route(qMap[action.kind]||c.lectureNo||c.name,store,{...opts,brainDone:true,searchAgentDone:true});
      return replyLead?{...res,replyLead}:res;
    }
  }
  if(action.kind==='course_list'){
    const list=(action.courseIds||[]).map(id=>store.byId.get(id)).filter(Boolean);
    const hits=list.length?list:(action.query?searchCourses(store,action.query):[]);
    if(hits.length){
      const groups=groupCourses(hits);
      if(groups.length===1){
        const only=hits.length===1?hits[0]:null;
        const target=only?(only.lectureNo||only.name):groups[0].title;
        const res=await route(target,store,{...opts,brainDone:true,searchAgentDone:true});
        return replyLead&&res?{...res,replyLead}:res;
      }
      setS({listIds:hits.map(c=>c.id),baseListIds:hits.map(c=>c.id),listQuery:action.query||base.query,groupKey:null,courseId:null,intent:null,topicId:null,topicAt:null,conds:[],tf:null,zeroAsk:null});
      return {...base,kind:'groups',route:'brain_list',expanded:false,groups:groups.slice(0,PAGE),total:hits.length,groupTotal:groups.length,offset:0,next:groups.length>PAGE,listQuery:action.query||base.query,filters:{},note:null,intent:null,condLine:null,menu:conditionMenu([]),replyLead};
    }
  }
  if(action.kind==='material'&&action.materialCommand&&isMaterialCommand(action.materialCommand,{store})){
    return route(action.materialCommand,store,{...opts,brainDone:true,searchAgentDone:true});
  }
  // Only start review posting when the user explicitly asked to post a review.
  if(action.kind==='start_post'&&!/投稿|レビュー|口コミ|評価を(?:書|投)|みんなの声/.test(String(base?.query||'')))return null;
  if(action.kind==='start_post'){
    const arg=[action.query,action.reviewText].filter(Boolean).join('\n').trim();
    return route(arg?`/投稿 ${arg}`:'/投稿',store,{...opts,brainDone:true,searchAgentDone:true});
  }
  if(action.kind==='start_request'){
    const arg=String(action.requestText||'').trim();
    return route(arg?`/機能の要望 ${arg}`:'/機能の要望',store,{...opts,brainDone:true,searchAgentDone:true});
  }
  if(action.kind==='topic'&&action.topicId&&topicById(action.topicId)){
    return route(topicById(action.topicId).prompt,store,{...opts,brainDone:true,searchAgentDone:true});
  }
  if(action.kind==='capabilities'){
    return {...base,kind:'howto',route:'capabilities',message:OFFTOPIC.capabilities,courses:[]};
  }
  return null;
}
// A name-like message (no question words) that matches course titles → the map (teacher × year) of that course
// next to a みんなの声 card. Several matching titles → one summary card per title, swiped sideways; tapping one
// sends 「coursemap:<key>」. No paper for the course → say so first, then show the map of the nearest course that has.
const MAP_NOT_NAME=/過去問|かこもん|評判|評価|単位|修得|取得率|先生|せんせ|教授|どんな|ある|教えて|おしえ|楽|出席|レポート|テスト|試験|とは|について|一覧|前期|後期|条件|講義を|探す|さがす|見せ|みせ|見る|みる|開く|データベース|解説|答え|ヒント|年度|曜|限|学部|回生|おすすめ|比較|違い|どっち|ない|いい|欲しい|ほしい|やめ|送る|投稿|要望|削除|資料|教材|規約|同意|配属|卒業要件|単位の箱|CAP|TOEFL|LMS|教務システム|レポートボックス|図書室|生協|振替日|試験期間|休講|補講|履修登録|履修取消|考察|[?？!！。、]/;
const mapStem=s=>normalize(String(s||'').normalize('NFKC').replace(/[(（［\[][^)）］\]]*[)）］\]]/g,'').replace(/\s*(?:IV|III|II|I|[A-H]|[ⅠⅡⅢⅣ]|[1-4])$/i,''));
// Comparison of a few titles, counting deduplicated open past papers with their year span.
function compareItems(store,intent,gs,now){
  const items=compareLines(intent,gs,now);if(intent!=='exams')return items;
  return items.map(x=>{const g=store.groups.get(x.key);if(!g)return x;const f=mapGroupFacts(store,g,now);const listed=f.exams.filter(e=>!e.restricted);
    const ys=listed.map(e=>Number(e.year)).filter(Boolean);const solved=listed.filter(e=>solutionFor(sourceIdOf(e))).length;
    return {...x,line:listed.length?`過去問 ${listed.length}件${ys.length?`（${Math.min(...ys)===Math.max(...ys)?Math.max(...ys):`${Math.min(...ys)}〜${Math.max(...ys)}`}年）`:''}${solved?`・AI解説 ${solved}件`:''}`:'過去問は未収録。'}});
}
function mapGroupFacts(store,g,now){
  const rep=g.courses.find(c=>examCollection(store,c,{now,includeSources:false}).items.length)||g.courses[0];
  const exams=examCollection(store,rep,{now}).items;
  const counts=courseCardCounts(store,rep,{now,group:g});
  return {g,rep,exams,counts};
}
function mapVoices(store,g,now,wikiMeta=null){
  const rows=reviewRows([...groupReports(g),...externalReviewRecords(g.courses)]);
  const snip=x=>String(x?.summary||x?.sourceExcerpt||x?.fullText||x?.text||'').replace(/\s+/g,' ').trim();
  return {count:rows.length+(wikiMeta?.body?1:0),snippets:[...(wikiMeta?.body?[String(wikiMeta.body)]:[]),...rows.map(snip)].filter(Boolean).slice(0,2),key:g.key,title:g.title};
}
// The nearest course with papers: one taught by the same teacher, else the same title stem (I⇔II, A⇔B).
function mapAlternative(store,g,now){
  // Only real names: placeholders such as 関係教員 would tie unrelated courses together.
  const own=new Set(g.courses.flatMap(c=>(c.teachers||[]).filter(t=>teacherLabel(t)).map(t=>String(t).replace(/[\s　]+/g,''))).filter(Boolean));
  const stem=mapStem(g.title);let best=null;
  for(const h of store.groups.values()){
    if(h.key===g.key)continue;
    const sameTeacher=own.size&&h.courses.some(c=>(c.teachers||[]).some(t=>own.has(String(t).replace(/[\s　]+/g,''))));
    const sameStem=stem.length>=2&&mapStem(h.title)===stem;
    if(!sameTeacher&&!sameStem)continue;
    const rep=h.courses.find(c=>(c.exams||[]).some(e=>!e.restricted));if(!rep)continue;
    const n=examCollection(store,rep,{now,includeSources:false}).items.filter(e=>!e.restricted).length;if(!n)continue;
    const rank=(sameStem?2:0)+(sameTeacher?1:0);
    if(!best||rank>best.rank||(rank===best.rank&&n>best.n))best={h,rep,n,rank,sameTeacher,sameStem};
  }
  if(!best)return null;
  const teacher=best.sameTeacher?best.h.courses.flatMap(c=>c.teachers||[]).find(t=>own.has(String(t).replace(/[\s　]+/g,''))):null;
  return {...best,teacher:best.sameStem?null:teacher,reason:best.sameStem?'近い講義':`同じ${teacherLabel(teacher)}の講義`};
}
// Precomputed archive totals; the AI-solution count follows the live index.
export function archiveTotals(store){
  let solved=0;try{for(const x of loadSolutions().values())if(!x.variant)solved++}catch{}
  return {exams:ARCHIVE_TOTALS.exams,courses:ARCHIVE_TOTALS.courses,solved};
}
// Why a course may have no past papers, read only from the catalog (no model): no exam in the grading, no pass-rate record
// (new or small), or simply not collected yet.
function noPaperReason(g){
  const cs=g.courses||[];
  const withText=cs.filter(c=>c.assessment);
  if(withText.length&&withText.every(c=>!/[FME]/.test(String(c.flags||''))))return '評価に試験が無い（レポート・発表などで決まる）ので、そもそも過去問が無い講義かもしれない。';
  if(!cs.some(c=>(c.unitRates||[]).length||c.unitRate))return '修得率の記録も無いので、新しい講義か受講者の少ない講義かもしれない。';
  return '試験はある講義なので、まだ集まっていないだけだと思う。';
}
async function courseMapEntry(input,store,{ctx,now,base,opts}){
  const raw=String(input||'').normalize('NFKC').trim();
  let groups=null,related=[],nearOf=null;
  const tapped=raw.match(/^coursemap:(.+)$/);
  if(tapped){const g=store.groups.get(tapped[1]);if(!g)return null;groups=[g]}
  else{
    // BOT_COURSE_MAP=off disables the direct map entry and falls back to the classic list flow.
    if(opts?.courseMap===false||process.env.BOT_COURSE_MAP==='off')return null;
    // Answers typed on a study screen (英単語の答え「approach」など) and choices inside an open class list stay with that screen.
    if(ctx?.mode||ctx?.akinator||ctx?.referencePage||ctx?.awaitingWish)return null;
    if((ctx?.lastView==='study'||ctx?.lastView==='sections')&&!store.groups.has(normalize(clean(input))))return null;
    const q=clean(input);const n=Array.from(q).length;
    if(n<2||(n>24&&!store.groups.has(normalize(q)))||/^\/|^hub\/|^q:|^exam|^\d+$/i.test(q)||MAP_NOT_NAME.test(q))return null;
    // 「月3」「水曜2限」 are times, not names.
    if(/^[月火水木金土日](?:曜日?)?\s*[1-7]/.test(q))return null;
    if(/^[A-Za-z][A-Za-z0-9 ,.'’?!&()\-]*$/.test(q)&&q.trim().split(/\s+/).length>=3&&!store.groups.has(normalize(q))&&llmMode()!=='off')return null;
    // Re-take wording lists the re-take classes through the title search (searchCourses), not a map of near titles.
    if(/再履|単位未修得|落とした|おとした/.test(q))return null;
    if((ctx?.groupKey||ctx?.courseId)&&(/^(?:20\d{2}|\d{2})\s*年?度?\s*(?:の|のは|の過去問|の問題|の解答|の答え|の解説|分)?[?？]*$|^(?:去年|昨年|一昨年|おととし|最新|最古|いちばん新しい)(?:の)?(?:は|やつ|過去問|問題)?[?？]*$/.test(q)||/^(?:解答|答え|解説|模範解答)|(?:問|大問|第)\s*[0-9０-９一二三四五六七八九十]/.test(q)))return null;
    if(LAYER0_EXACT.test(q)||greeting.test(q)||ACK.test(q)||CORRECTION_ONLY.test(q)||injection.test(q))return null;
    if(isMaterialCommand(q,{store}))return null;
    try{if(studyRoute(q,{ctx:null,remember:()=>{},base:{},onScreen:false}))return null}catch{}
    const exact=store.groups.get(normalize(q));
    const keys=[normalize(q),...(aliases[q]||[]).map(normalize)].filter(Boolean);
    const hits=groupCourses(searchCourses(store,q)).map(x=>store.groups.get(x.key)).filter(Boolean)
      .filter(g=>keys.some(k=>g.key.includes(k)||normalize(g.title).includes(k)));
    // The exact title opens its own map; the other titles it is part of go to a side card.
    if(exact){groups=[exact];related=hits.filter(g=>g!==exact).slice(0,6)}
    else groups=hits.slice(0,10);
    // Not for 「線形代数の講義」-style list searches (they keep the title list).
    if(!groups.length&&Array.from(q).length>=3&&!/の(?:講義|授業|科目)|一覧|\s/.test(q)){
      groups=suggestTitles(store,q,5).map(t=>store.groups.get(normalize(t))).filter(Boolean);
      if(groups.length)nearOf=q;
    }
    if(!groups.length)return null;
  }
  const nearLead=nearOf?`「${nearOf}」そのものは無い。近い講義を出した。\n`:'';
  if(nearOf&&groups.length>1&&groups[0]){
    // The first suggestion clearly closer than the rest: open its map directly.
    const best=suggestTitles(store,nearOf,2);
    if(best.length===1)groups=groups.slice(0,1);
  }
  if(groups.length>1){
    {const mem=opts?.memory&&opts?.userId!=null?opts.memory.get(opts.userId):null;const sc=g=>Math.max(...g.courses.map(c=>courseMemoryScore(c,mem)));
     groups=groups.map((g,i)=>({g,i,s:sc(g)})).sort((a,b)=>(b.s-a.s)||(a.i-b.i)).map(x=>x.g)}
    const items=groups.map(g=>{const f=mapGroupFacts(store,g,now);const listed=f.exams.filter(e=>!e.restricted);const years=listed.map(e=>Number(e.year)).filter(Boolean);
      return {key:g.key,title:g.title,classes:g.courses.length,exams:listed.length,solved:listed.filter(e=>solutionFor(sourceIdOf(e))).length,reviews:f.counts.reviews,from:years.length?Math.min(...years):null,to:years.length?Math.max(...years):null}});
    const total=items.reduce((a,x)=>a+x.exams,0);
    const what=nearOf?`「${nearOf}」そのものは無い。近い講義が${items.length}個`:`「${clean(input)}」に当たる講義は${items.length}個`;
    return {...base,kind:'coursemaps',route:'course_maps',items,message:total?`${what}（過去問 合計${total}件）。横にスワイプして選んで。`:`${what}。どれも過去問はまだ無い。横にスワイプして選んで。`};
  }
  const g=groups[0];const f=mapGroupFacts(store,g,now);
  let wikiMeta=null;if(opts?.wikiLookup){try{wikiMeta=await opts.wikiLookup(g.key)}catch{}}
  const voices=mapVoices(store,g,now,wikiMeta);
  const relatedTitles=related.map(h=>({key:h.key,title:h.title}));
  const listed=f.exams.filter(e=>!e.restricted);
  if(listed.length){
    const sum=examSummary(f.rep,now,f.exams,store,0,true);const m=sum.matrix;
    const years=m?.oldestYear&&m?.newestYear?`（${m.oldestYear===m.newestYear?`${m.newestYear}年`:`${m.oldestYear}〜${m.newestYear}年`}）`:'';
    const traits=groupTraitLine(g.courses);
    const message=nearLead+`${g.title}　過去問${listed.length}件${m?.totalSolved?`・AI解説${m.totalSolved}件`:''}${years}`+(traits?`\n${traits}`:'');
    return {...base,kind:'coursemap',groupOverview:true,route:'course_map',course:f.rep,courses:[f.rep],title:g.title,groupLevel:true,siblings:g.courses.length-1,courseCardCounts:f.counts,materialLinks:materialLinksForCourse(store,f.rep),voices,relatedTitles,nearLead:nearLead.trim(),message,...sum};
  }
  // Lab/practicum/seminar courses have no written exams, so do not attach an unrelated lecture's past-exam map.
  const isNoExamLab=/(?:実験|実習|ゼミ|輪講|卒業研究|課題研究)/.test(g.title);
  const alt=isNoExamLab?null:mapAlternative(store,g,now);
  if(alt){
    // Same teacher, other course: show that teacher's papers only. If that teacher has 0 papers there, label honestly!
    const allAlt=examCollection(store,alt.rep,{now}).items;
    const sn=alt.teacher?surname(alt.teacher):'';
    const mine=sn?allAlt.filter(e=>[e.teacher,...(e.sources||[]).map(x=>x?.teacher)].some(t=>String(t||'').replace(/[\s　]/g,'').startsWith(sn))):[];
    const altExams=mine.length?mine:allAlt;alt.n=altExams.filter(e=>!e.restricted).length;
    const altReason=mine.length?alt.reason:'近い講義';
    const otherNote=(alt.teacher&&!mine.length)?'・別担当分を含む':'';
    const sum=examSummary(alt.rep,now,altExams,store,0,true);
    const message=`${g.title}の過去問はまだ無い。${noPaperReason(g)}代わりに${altReason}「${alt.h.title}」の過去問（${alt.n}件${otherNote}）を出した。`+(groupTraitLine(g.courses)?`
${g.title}：${groupTraitLine(g.courses)}`:'');
    return {...base,kind:'coursemap',groupOverview:true,route:'course_map_alt',course:f.rep,courses:[f.rep],title:g.title,groupLevel:true,courseCardCounts:f.counts,voices,relatedTitles,message,altTitle:alt.h.title,altCourse:alt.rep,...sum,mapCourse:alt.rep};
  }
  return {...base,kind:'coursemap',groupOverview:true,route:'course_map_none',course:f.rep,courses:[f.rep],title:g.title,groupLevel:true,courseCardCounts:f.counts,voices,relatedTitles,message:`${g.title}の過去問はまだ無い。${noPaperReason(g)}近い講義の過去問も見つからなかった。`+(groupTraitLine(g.courses)?`
${groupTraitLine(g.courses)}`:'')};
}
export const SOLVE_HUMBLE='※自分なりに解いてみたけど、この問題は自分の力量では足りないかもしれない。間違っているところがあり得るから、答え合わせは教科書や先生の解答・解説でしてほしい。';
// A whole problem pasted in (long, or with several sub-questions) is not answered; a short calculation or question is.
export const PASTED_REFUSAL='送られてきた問題そのものには答えない。収録済みの過去問・教材なら、講義名や教材名を送れば ヒント → 方針 → 答え の順で見られる。簡単な計算や質問なら答える。';
const isWholeProblem=q=>{const s=String(q||'').normalize('NFKC');const minLen=Number(process.env.PASTED_MIN_LEN)||120;return Array.from(s).length>=minLen&&/\n.*\n/.test(s)};
const PRACTICAL_ASK=/過去問|資料|評判|シラバス|修得率|演習|小テスト|レポート|宿題|課題|ヒント|答え|解いて|解き方|訳して|翻訳|ピンイン|拼音|添削|直して|感想|エッセイ|essay|作文|書いて|書き方|考察|テーマ|計算|証明|求め|成績|図書館|学生証|休講|履修|取消|テスト|試験|単位/i;
export async function route(input,store,opts={}){
  let solving=isPastedProblem(String(input||''));
  if(solving&&isWholeProblem(input)&&!opts.classified&&!/^coursemap:/.test(String(input))&&!store.groups.has(normalize(clean(input)))){const r={now:opts.now||Date.now(),query:String(input||'').slice(0,300),kind:'clarify',route:'refuse_pasted',message:PASTED_REFUSAL,chips:['講義を探す']};return r}
  if(opts.classified)return routeTracked(input,store,opts);
  const {sessions,userId}=opts;const has=Boolean(sessions&&userId!=null);
  const ctx=has?sessions.get(userId):null;const setS=patch=>{if(has)sessions.set(userId,patch)};
  const base={now:opts.now||Date.now(),query:String(input||'').slice(0,300)};
  // Safety and care messages always run before model routing and exit any active form.
  {const q0=String(input||'').normalize('NFKC');
   const care=CRISIS.test(q0)?['care_crisis',CARE_CRISIS]:CRISIS_EN.test(q0)?['care_crisis',CARE_CRISIS_EN]:QUIT.test(q0)?['care_quit',CARE_QUIT]:FAILING.test(q0)&&q0.length<=40?['care_failing',CARE_FAILING]:null;
   if(care){if(has&&ctx?.mode)setS({...ctx,mode:null});return {...base,kind:'clarify',route:care[0],conversational:true,message:care[1],chips:[]}}}
  {const q0=String(input||'').normalize('NFKC').trim();
   const REMOVAL='https://bot.example.com/bot/wiki/removal';
   const clr=()=>{if(has&&ctx?.mode)setS({...ctx,mode:null,post:null})};
   if(TEACHER_PRIVATE.test(q0)&&!NOT_PRIVATE_ASK.test(q0)){clr();return {...base,kind:'clarify',route:'teacher_private',conversational:true,message:'先生の住所・連絡先・私生活は答えない。授業についての連絡先は、シラバスかLMSのその授業のページに載っている。',chips:[]}}
   const inForm=['takedown','request','post'].includes(ctx?.mode);
   if(!inForm&&NAME_LISTED.test(q0)){clr();return {...base,kind:'clarify',route:'name_listed',conversational:true,message:`名前を照合して調べる機能は無い。自分の名前・学籍番号・写真が載っている資料を見つけたら、資料名かURLを添えて削除申請を送って。原則7日以内に消す。\n${REMOVAL}`,chips:['/削除申請']}}
   if(FORGET_ME.test(q0)){if(opts.memory&&userId!=null)opts.memory.update(userId,m=>{for(const k of ['dept','subDept','year','yearAY','cohort','classNo','grad','gradSchool','gradYear','prospective','exchange','transfer','schedule','autoSchedule','autoScheduleCohort','autoCourses','recentCourses','recentIntents','deptVotes','subDeptVotes','cohortVotes','deptConfirmed','askYearUp'])delete m[k];return m});
     clr();return {...base,kind:'clarify',route:'forget_me',conversational:true,message:'あなたについて覚えていたこと（所属・学年・クラス・時間割・最近見た講義）を消した。/memo に残したメモは「/memo」で見て、「/memo 消す N」で消せる。',chips:[]}}
   if(!inForm&&TAKEDOWN_ASK.test(q0)){clr();return {...base,kind:'clarify',route:'takedown_channel',conversational:true,message:`掲載している資料・情報の削除は、ここの削除申請で受け付けている（先生ご本人からも同じ窓口）。原則、理由を問わず7日以内に消す。\n${REMOVAL}\nLINEからなら「/削除申請」でも送れる。`,chips:['/削除申請']}}
   if(!inForm&&DELETE_BARE.test(q0)){clr();return {...base,kind:'clarify',route:'delete_what',conversational:true,message:'何を消したい？\n・掲載されている資料や情報 → 「/削除申請」\n・このbotが覚えたあなたの所属や時間割 → 「覚えたことを消して」\n・/memo のメモ → 「/memo 消す 番号」',chips:['/削除申請','覚えたことを消して']}}
   if(!inForm&&HAVE_MATERIAL.test(q0)&&q0.length<=40){clr();const c=ctx?.courseId?store.byId.get(ctx.courseId):ctx?.groupKey?store.groups.get(ctx.groupKey)?.courses?.[0]:null;
     return {...base,kind:'clarify',route:'have_material',conversational:true,message:`ありがとう、助かる。過去問・資料は、ここの資料追加申請から送れる（講義名と年度を添えて）。運営が確かめてから載せる。\nhttps://bot.example.com/bot/wiki/add-request${c?`\n${c.base||c.name}の過去問カードの「過去問を追加する」からも送れる。`:''}`,chips:[]}}
   if(!inForm&&WANT_REVIEW.test(q0)){clr();return route('/ユーザー評価の投稿',store,opts)}
   if(!inForm&&CANCEL_ASK.test(q0)&&q0.length<=24)return {...base,kind:'clarify',route:'cancel_ask',conversational:true,message:'休講・補講は、教務システムかLMSのその授業のお知らせにしか載っていなくて、ここでは分からない。',chips:[]};
   if(GIVE_UP.test(q0)){if(has)setS({...(ctx||{}),mode:null,post:null,pendingFollowUp:null});return {...base,kind:'clarify',route:'give_up',conversational:true,message:'わかった。また何かあれば、講義名をそのまま送って。',chips:[]}}
   if(TOO_FEW.test(q0))return {...base,kind:'clarify',route:'too_few',conversational:true,message:'ごめん、いまは集まった分しか載せられていない。手元に過去問や資料があれば、講義のカードの「過去問を追加する」から送ってもらえると、次の人が助かる。',chips:[]};
   if(MODEL_ASK.test(q0))return {...base,kind:'clarify',route:'model_ask',conversational:true,message:MODEL_INFO,chips:[]};
   if(ANGRY_USER.test(q0)){const n=(Number(ctx?.angryN)||0);if(has)setS({...(ctx||{}),angryN:n+1,mode:null});
     return {...base,kind:'clarify',route:'angry_received',conversational:true,message:ANGRY_REPLIES[n%ANGRY_REPLIES.length],chips:['最初から','講義を探す'],feedback:ctx?.lastQuery?{query:ctx.lastQuery,route:ctx.lastRoute||null,kind:ctx.lastView||null,reply:ctx.lastReply||null}:undefined}}}
  // Self-introduction and class-code handling: pure intros are never searched as course titles.
  if(!opts.brainDone&&!opts.introDone){
    const raw=String(input||'').normalize('NFKC').trim();
    const memNow=opts.memory&&userId!=null?opts.memory.get(userId):null;
    const pf=ctx?.pendingFollowUp;
    const fresh=pf&&(base.now-(pf.at||0))<10*60*1000;
    const yes=/^(?:合ってる|あってる|合ってます|あってます|そう|そうです|うん|はい|正解|それ|ok|おk|おけ)[。!！]*$/i;
    if(fresh&&pf.type==='confirm_class'){
      if(yes.test(raw)){const p={cohort:pf.code,year:Number(pf.code[0]),dept:null,classNo:Number(pf.code.slice(2)),pure:true};const rr=introReply(p,store,memNow,base.now);
        if(has)setS({...(ctx||{}),pendingFollowUp:null});return {...base,kind:'clarify',route:'class_confirmed',conversational:true,message:rr.message,chips:rr.chips,selfIntro:p}}
      if(/^(?:違う|ちがう|違います|ちがいます|いや|ううん|no)[。!！]*$/i.test(raw)){if(has)setS({...(ctx||{}),pendingFollowUp:{type:'guess_class',at:base.now}});
        return {...base,kind:'clarify',route:'class_guess_retry',conversational:true,message:'そっか。英語リーディングの先生の苗字に、前期か後期か、曜日も添えて送って（例：「山田 後期 月1」）。',chips:[]}}
    }
    if(fresh&&pf.type==='guess_class'&&raw.length<=30&&!CLASS_UNKNOWN.test(raw)){
      const g=guessClassFromTeacher(store,raw,pf.name||'');
      if(g.status==='one'){if(has)setS({...(ctx||{}),pendingFollowUp:{type:'confirm_class',code:g.code,at:base.now}});
        return {...base,kind:'clarify',route:'class_guess',conversational:true,message:`${g.code} だと思う（${g.base}・${g.teacher}先生・${g.term}${g.slot?`・${g.slot}`:''} のクラス）。${memNow?.dept&&SI_COHORT_DEPT[g.code[1]]!==memNow.dept?`ただ、これは${SI_COHORT_DEPT[g.code[1]]}のクラスで、覚えている${memNow.dept}と違う。`:''}合ってる？`,chips:['合ってる','違う']}}
      if(g.status==='many'){if(has)setS({...(ctx||{}),pendingFollowUp:{type:'guess_class',name:g.name,at:base.now}});
        return {...base,kind:'clarify',route:'class_guess_many',conversational:true,message:`${g.name}先生の英語のクラスはいくつかある：${g.options.slice(0,6).map(o=>`${o.term}${o.slot}（${o.code}）`).join('、')}。前期か後期か、曜日を送って。`,chips:[...new Set(g.options.slice(0,6).map(o=>`${o.term}${o.slot}`))].slice(0,6)}}
      if(g.status==='none'&&!store.groups.has(normalize(raw))&&!searchCourses(store,raw).length){if(has)setS({...(ctx||{}),pendingFollowUp:null});
        return {...base,kind:'clarify',route:'class_guess_none',conversational:true,message:`「${g.name}」という先生は、英語の担当に見つからなかった。ローマ字の先生は英字で、苗字だけ送って（もう一度「クラスわからない」から）。`,chips:[]}}
    }
    if(CLASS_UNKNOWN.test(raw)&&raw.length<=40){const cu=classUnknownReply(memNow);
      if(has)setS({...(ctx||{}),pendingFollowUp:cu.ask?{type:'guess_class',at:base.now}:null});
      return {...base,kind:'clarify',route:'class_unknown',conversational:true,message:cu.message,chips:[]}}
    if(/^(?:自分の|うちの|俺の|僕の|私の)?(?:必修|必修科目|指定科目|クラス指定(?:の授業)?)(?:って|は)?(?:なに|何|どれ|ある|教えて|一覧)?[?？]*$/.test(raw)){
      if(memNow?.cohort){const list=cohortCourses(store,memNow.cohort,base.now);
        return {...base,kind:'clarify',route:'cohort_courses',conversational:true,message:list.length?`${memNow.cohort}のクラスに指定されている授業：${list.slice(0,10).map(x=>`${x.schedule?`${x.schedule} `:''}${x.base}`).join('、')}。必修かどうかの正式な区分は学部の便覧（履修要項）で確かめて。`:`${memNow.cohort}のクラスに指定された授業は、今学期のシラバスに見つからなかった。`,chips:list.slice(0,10).map(x=>x.base)}}
      if(memNow?.dept&&NO_CLASS_DEPTS.has(memNow.dept))return {...base,kind:'clarify',route:'required_unknown',conversational:true,message:`${memNow.dept}の必修は学部の便覧（履修要項）に載っていて、ここには無い。講義名を送れば、過去問・評判・修得率は出せる。`,chips:[]};
      if(has)setS({...(ctx||{}),pendingFollowUp:null});
      return {...base,kind:'clarify',route:'required_need_class',conversational:true,message:'クラス（1A01 のような記号）が分かれば、そのクラスに指定された授業を出せる。クラスを送るか、分からなければ「クラスわからない」と送って。',chips:[]};
    }
    let p=parseSelfIntro(raw,memNow);
    // A faculty alone while a list is on screen narrows that list (「工学部です」 after 「微積」); memory still learns it.
    if(p&&p.pure&&!p.year&&!p.cohort&&!p.grad&&!p.prospective&&!p.other&&(ctx?.listIds?.length||ctx?.baseListIds?.length))p=null;
    if(p){
      if(p.pure){const rr=introReply(p,store,memNow,base.now);
        if(has)setS({...(ctx||{}),pendingFollowUp:null,intent:null});
        return {...base,kind:'clarify',route:p.other?'other_person':'self_intro',conversational:true,message:rr.message,chips:rr.chips,selfIntro:p.other?null:p,...(rr.english?{lang:'en'}:{})}}
      if(p.rest&&!p.other){const res=await route(p.rest,store,{...opts,introDone:true});return {...res,selfIntro:p}}
    }
  }
  // Bare action words with a verb (e.g. 「答えを見る」「ヒント見せて」) map to the active screen instead of course search.
  {const m=String(input||'').normalize('NFKC').trim().match(/^(答え|解答|解説|ヒント|スクリプト|音声)\s*(?:を|が)?\s*(?:見る|みる|見たい|みたい|見せて|みせて|ちょうだい|ほしい|欲しい|開く|ひらく|開いて|ひらいて|お願い|おねがい)[。!！]?$/);
   if(m&&!ctx?.pendingAnswer){
     if(!ctx?.lastStudy&&!ctx?.lastSolution&&!ctx?.lastProblem&&!ctx?.courseId&&!ctx?.groupKey)
       return {...base,kind:'clarify',route:'answer_without_context',conversational:true,message:`どの問題の${m[1]}？ 教材なら「英語 Unit 1」「中国語 第3課」のように、過去問なら講義名を送って。`};
     return route(m[1],store,{...opts,brainDone:true});
   }}
  // 2nd-turn state binding: when the bot threw a concrete conversational ball (e.g. "鈴木先生の2件だけ先に開く？"
  // or multi-class "君は誰のクラス？ 苗字だけ打てばその先生の傾向と過去問を抜く。"), resolve it deterministically in 0ms!
  {
    const rawIn=String(input||'').normalize('NFKC').trim();
    let pf=ctx?.pendingFollowUp||null;
    if(!pf&&ctx?.groupKey&&!opts.brainDone){const w=rawIn.replace(/(?:先生|教授|准教授|講師|さん|のクラス|クラス|の過去問|の分)[。！!？?]*$/,'').replace(/[\s　]+/g,'');
      const g=store.groups.get(ctx.groupKey);
      if(g&&/^[一-龥々ぁ-んァ-ヶー]{2,6}$/.test(w)&&!store.groups.has(normalize(w))&&!aliases[w]&&g.courses.some(c=>(c.teachers||[]).some(t=>surname(t)===w||String(t).replace(/[\s　]+/g,'').includes(w))))
        pf={type:'pick_teacher',groupKey:g.key,at:base.now};
    }
    if(pf&&(base.now-(pf.at||0))<5*60*1000&&pf.type==='pick_teacher'&&pf.groupKey){
      const cleanT=rawIn.replace(/(?:先生|教授|准教授|講師|助教|さん|のクラス|クラス|の過去問|過去問|です|だ|だよ)[。！!？?]*$/g,'').replace(/[\s　]+/g,'');
      const g=store.groups.get(pf.groupKey);
      if(g&&cleanT.length>=1&&cleanT.length<=8&&!/^(?:うん|はい|いいえ|いや|評価|過去問|単位|評判|すべて)/.test(cleanT)){
        const matchedSec=g.courses.find(c=>(c.teachers||[]).some(t=>surname(t)===cleanT||String(t).replace(/[\s　]+/g,'').includes(cleanT)));
        const rep=matchedSec||g.courses[0];
        const allItems=examCollection(store,rep,{now:base.now}).items;
        const hasTeacherExams=allItems.some(e=>e.teacher&&String(e.teacher).replace(/[\s　]+/g,'').includes(cleanT));
        if(matchedSec||hasTeacherExams){
          if(has)setS({...(ctx||{}),courseId:rep.id,groupKey:g.key,pendingFollowUp:null});
          if(hasTeacherExams){
            const rendered=await executeBrainAction({kind:'exams',courseId:rep.id,teacher:cleanT,replyText:''},store,opts,{ctx,setS,base});
            if(rendered){recordSessionState(input,rendered,store,{sessions,userId,now:base.now});return rendered}
          }
          // When a teacher has no past papers yet, open that teacher's full class view directly.
          return route('すべての情報を見る',store,{...opts,brainDone:true,classified:true});
        }
      }
    }
    if(pf&&(base.now-(pf.at||0))<5*60*1000&&/^(?:うん|はい|開いて|ひらいて|開こう|出して|だして|みる|見る|見よう|見せて|みせて|潰す|つぶす|そこから|確認する|やる|やろう|お願い|おねがい|それ|それ見せて|頼む|たのむ|おけ|ok|yes)[。！!〜~]*$/i.test(rawIn)){
      if(has)setS({...(ctx||{}),pendingFollowUp:null});
      if(pf.type==='filter_exams'&&pf.courseId&&pf.teacher){
        const rendered=await executeBrainAction({kind:'exams',courseId:pf.courseId,teacher:pf.teacher,replyText:''},store,opts,{ctx,setS,base});
        if(rendered){recordSessionState(input,rendered,store,{sessions,userId,now:base.now});return rendered}
      }else if(pf.type==='full_view'&&pf.courseId){
        if(has)setS({...(ctx||{}),courseId:pf.courseId,pendingFollowUp:null});
        return route('すべての情報を見る',store,{...opts,brainDone:true,classified:true});
      }else if(pf.type==='exams_list'&&pf.courseId){
        return route(`examsall:${pf.courseId}`,store,{...opts,brainDone:true});
      }
    }
  }
  // Match course title + intent against the currently visible list before falling through.
  const onScreenList=ctx?.screen?.listTitles?.length?ctx.screen.listTitles.flatMap(t=>store.groups.get(normalize(t))?.courses||[]):ctx?.listIds?.length?ctx.listIds.map(id=>store.byId.get(id)).filter(Boolean):[];
  if(!opts.brainDone&&onScreenList.length&&sessions&&userId){
    const m=String(input||'').normalize('NFKC').trim().match(/^(.{1,20}?)\s*の?\s*(過去問|評判|口コミ|単位取得率|単位修得率|修得率|評価方法)(?:は|ある|ない|ほしい|見たい|見せて|教えて)?[?？]?$/);
    if(m){
      const nm=m[1].replace(/\s*(?:の方|のほう|の奴|のやつ|ほう)$/,'').trim();
      const want=qualifierOf(nm);
      const exp=[nm,...(aliases[nm]||[])].map(normalize).filter(Boolean);
      const inList=want?onScreenList.filter(c=>qualifierOf(String(c.base||c.name).normalize('NFKC').replace(/[(（][^)）]*[)）]/g,'').replace(/\s/g,''),true)===want)
        :onScreenList.filter(c=>exp.some(n=>n.length>=2&&(c.baseKey.includes(n)||c.key.includes(n))));
      if(inList.length){
        const ask={過去問:'過去問',評判:'評判は？',口コミ:'評判は？',単位取得率:'単位取得率は？',単位修得率:'単位取得率は？',修得率:'単位取得率は？',評価方法:'評価方法は？'}[m[2]];
        const gs=groupCourses(inList);
        if(gs.length===1)sessions.set(userId,{...ctx,groupKey:gs[0].key,sectionIds:gs[0].courses.map(c=>c.id),courseId:null,listIds:null,intent:null});
        else sessions.set(userId,{...ctx,listIds:inList.map(c=>c.id)});
        return route(ask,store,{...opts,classified:true});
      }
    }
  }
  // English queries while the model is off are translated via simple rules.
  const knownName=t=>{const k=normalize(t);return store.groups.has(k)||(Array.from(k).length>=6&&!/[?？]/.test(t)&&store.searchableCourses.some(c=>normalize(c.name).startsWith(k)))||Boolean(store.oldTitles?.has?.(k))||(store.archiveIndex||[]).some(a=>normalize(a.name)===k)};
  if(!opts.englishFrom&&!opts.brainDone&&llmMode()==='off'&&!knownName(clean(input))){const en=englishQuery(input,knownName);if(en){
    if(en.reply)return {...base,kind:'clarify',route:'english_rules',message:en.reply,chips:[]};
    const r=await route(en.ja,store,{...opts,englishFrom:input});
    return r&&typeof r==='object'?{...r,englishLead:en.lead(r)}:r}}
  if(!opts.brainDone){const cm=await courseMapEntry(input,store,{ctx,now:base.now,base,opts});if(cm){
    if(cm.kind==='coursemap'&&cm.course){
      const withExams=cm.route==='course_map'||cm.route==='course_map_alt';
      // Prefer curated course brief when present, otherwise generate or extract anomalies on the fly.
      const curatedLead=curatedBriefFor(cm.course.baseKey);
      const factsObj=buildCourseFacts(store,cm.course,{now:base.now});
      if(factsObj){
        const anom=extractCourseAnomalies(factsObj);
        cm.anomalies=anom.flags;
        cm.latestUnitRate=factsObj.dossier.unitRates?.[0]||null;
        if(curatedLead){
          cm.anomalyLead=curatedLead;
          cm.curatedBrief=true;
          cm.pendingFollowUp=anom.pendingAction||null;
        }else{
          // Falls back to the deterministic anomaly lead (or silence) when the model is off, slow or fails.
          const iKey=`intro5:${cm.course.baseKey}:${factsObj.factsHash}`;
          let intro=opts.briefStore?await opts.briefStore.get(iKey).catch(()=>null):null;
          if(!intro?.text){
            const gen=await ((opts.llm||defaultLlm).courseIntro||generateCourseIntro)(factsObj,{deadline:opts.deadline||null}).catch(()=>null);
            if(gen?.status==='ok'&&gen.text){intro={text:gen.text,model:gen.model,at:base.now};if(opts.briefStore)await opts.briefStore.put(iKey,intro).catch(()=>{})}
          }
          if(intro?.text){
            cm.anomalyLead=`${intro.text}

${AI_NOTE}`;
            cm.generatedIntro=true;
            cm.pendingFollowUp=anom.pendingAction||null;
          }else if(anom.lead){
            cm.anomalyLead=anom.lead;
            cm.pendingFollowUp=anom.pendingAction||null;
          }else{
            cm.anomalyLead='';
            cm.pendingFollowUp=null;
          }
        }
      }
      // Keep fast flash-lite 3-sentence note ONLY for courses without past papers when no curated brief exists.
      const bKey=`brief:${cm.course.baseKey}:${withExams?(cm.examTotal||0):0}`;
      const kept=!curatedLead&&!cm.generatedIntro&&opts.briefStore?await opts.briefStore.get(bKey).catch(()=>null):null;
      let brief=kept||null;
      if(!curatedLead&&!cm.generatedIntro&&!brief&&!withExams&&(opts.llm||defaultLlm).courseBrief){
        const b=await (opts.llm||defaultLlm).courseBrief(store,cm.mapCourse||cm.course,{deadline:opts.deadline||null,withExams,mode:'quick'}).catch(()=>null);
        if(b?.trace)cm.trace=b.trace;
        if(b?.text){brief={text:b.text,model:b.model,at:base.now};if(opts.briefStore)await opts.briefStore.put(bKey,brief).catch(()=>{})}
      }
      if(brief?.text){cm.message=`${cm.message}\n\n${brief.text}`;cm.model=brief.model;cm.briefCached=Boolean(kept&&brief===kept)}
    }
const g=store.groups.get(cm.course?.baseKey);if(has)setS({...(ctx||{}),courseId:null,groupKey:g?.key||null,intent:null,sectionIds:null,topicId:null,pendingFollowUp:cm.pendingFollowUp?{...cm.pendingFollowUp,at:base.now}:null});recordSessionState(input,cm,store,{sessions,userId,now:base.now});return cm}}
  // Normalize small OCR variations when matching names read from a timetable photo.
function timetableHits(store,name){
  const n=String(name||'').normalize('NFKC');
  const tries=[n,n.replace(/演習/g,'演義'),n.replace(/演義/g,'演習'),n.replace(/\s*(?:[A-Z]{1,3}\d{2,4}[a-z]?)\s*$/,'')];
  for(const t of [...new Set(tries)]){if(!t.trim())continue;const h=searchCourses(store,t);if(h.length)return h}
  return [];
}
  // Personal notes, timetable import, peer pace, and assignment queries.
  {
    const raw0=String(input||'').normalize('NFKC').trim();
    // Personal notes (features/person/memo.mjs): /memo lists, 「/memo …」 or a bare link saves, 「/memo 消す 2」 deletes.
    {const op=!ctx?.mode?memoOp(raw0):null;
      if(op){
        const mem=opts.memory?.get(userId)||{};
        if(op.op==='list')return {...base,kind:'clarify',route:'memo_list',message:memoList(mem),chips:[]};
        if(op.op==='del'){const n=(mem.memos||[]).length;return {...base,kind:'clarify',route:'memo_del',memoOp:op,message:op.n>=1&&op.n<=n?`${op.n}番のメモを消した。`:'その番号のメモはない。/memo で番号を確かめてね。',chips:[]}}
        // A bare link right after asking where something is handed in: labelled with what was asked.
        if(op.fromUrl&&ctx?.awaitingFact?.q&&base.now-(ctx.awaitingFact.at||0)<30*60*1000){const sub=subjectOf(ctx.awaitingFact.q);const what=/感想/.test(ctx.awaitingFact.q)?'の感想':/予習/.test(ctx.awaitingFact.q)?'の予習報告':'';if(sub)op.text=`${sub}${what}：${op.text}`}
        return {...base,kind:'clarify',route:'memo_add',memoOp:op,message:`メモしておいた。/memo でいつでも出せる（君にしか見えない）。`,chips:[]};
      }
      if(!ctx?.mode&&LINK_ASK.test(raw0)){
        const links=(opts.memory?.get(userId)?.memos||[]).filter(x=>/https?:\/\//.test(x.text)).slice(-5);
        return {...base,kind:'clarify',route:'link_ask',message:links.length?`君がメモしたリンク：\n${links.map(x=>'・'+x.text).join('\n')}\n\nほかのリンクは LMS の各授業のページにしかなくて、このbotはログインしないから見えない。`:`授業のフォームや資料のリンクは LMS にしかなくて、このbotはログインしないから見えない。\n${MEMO_OFFER}`,chips:[]};
      }
    }
    const waiting=ctx?.awaitingFact&&base.now-(ctx.awaitingFact.at||0)<15*60*1000;
    // Keep the preceding question briefly so the submitted note can be attached to that class (features/courses/course-facts.mjs).
    if(waiting)setS({awaitingFact:null,factAbout:{q:ctx.awaitingFact.q||'',at:base.now}});
    if(waiting&&looksLikeFact(raw0)){
      return {...base,kind:'clarify',route:'fact_received',sharedFactHint:true,message:'ありがとう。共有できる内容なら、同じ授業の人が聞いたときに「ほかの利用者の話」として伝えるね（1年残して、来年の同じ時期の人にも伝える。名前などは残さない）。',chips:[]};
    }
    if(!ctx?.mode&&toldAssignment(raw0)){
      setS({factAbout:{q:raw0.slice(0,80),at:base.now}});
      return {...base,kind:'clarify',route:'fact_told',sharedFactHint:true,message:'ありがとう。共有できる内容なら、同じ授業の人が聞いたときに「ほかの利用者の話」として伝えるね（名前などは残さない）。',chips:[]};
    }
    // A pasted timetable (features/person/timetable.mjs): matched to classes and kept in memory.
    const photoRows=Array.isArray(opts.timetablePhoto?.rows)?opts.timetablePhoto.rows:null;
    const tt=photoRows||(!ctx?.mode?parseTimetable(raw0):null);
    if(tt){
      const memNow=opts.memory?.get(userId)||null;
      const rows=[],missing=[],picked=[];
      for(const e of tt.slice(0,20)){
        const c=pickSection(timetableHits(store,e.name),{name:e.name,slot:e.slot,teacher:e.teacher||null,cohort:memNow?.cohort||null,now:base.now});
        if(!c){missing.push(e.name);continue}
        // The same section twice (a class that meets twice a week): one row with both slots.
        {const same=rows.find(r=>r.id===c.id);if(same){if(e.slot&&same.slot&&!same.slot.split('・').includes(e.slot))same.slot+=`・${e.slot}`;continue}}
        if(rows.some(r=>r.base===(c.base||c.name)&&(!e.slot||r.slot===e.slot)))continue;
        const g=store.groups.get(c.baseKey);
        picked.push(c);
        rows.push({slot:e.slot,id:c.id,base:c.base||c.name,title:g?.title||c.base||c.name,teacher:(e.slot||e.teacher)&&!c.slotMissed&&!c.ambiguous&&Array.isArray(c.teachers)?String(c.teachers[0]||'').replace(/\s+/g,''):'',term:String(c.term||''),exams:courseCardCounts(store,c,{now:base.now,group:g||null}).exams});
      }
      if(rows.length>=2){
        const cohort=cohortOf(picked);const sub=opts.timetablePhoto?.deptHint||'';
        return {...base,kind:'clarify',route:photoRows?'timetable_photo_saved':'timetable_saved',timetable:rows.map(({slot,id,base:b,teacher,term})=>({slot,id,base:b,teacher,term})),cohort,deptHint:sub||null,message:timetableMessage(rows,missing,{cohort,cohortLabel:sub}),chips:rows.map(r=>r.title).slice(0,8)};
      }
    }
    if(isAssignmentAsk(raw0)&&!ctx?.mode){
      const hits=opts.sharedDbSearch?await opts.sharedDbSearch(raw0,6).catch(()=>[]):[];
      const lastAsk=Number(opts.memory?.get(userId)?.seen?.askFactAt)||0;
      const cmem=opts.memory?.get(userId)||null;
      const ckey=groupKeyFor(store,subjectOf(raw0),undefined,myClasses(store,{mem:cmem,courseId:ctx?.courseId||null}));
      const ctk=ckey?sectionTeacher(store,ckey,{mem:opts.memory?.get(userId)||null,courseId:ctx?.courseId||null}):'';
      const crows=ckey?(opts.courseFacts?await opts.courseFacts(ckey).catch(()=>[]):hits):[];
      const r=assignmentReply(raw0,hits,{mayAsk:base.now-lastAsk>7*24*3600e3,classFacts:ckey?factsForClass(crows,ckey,ctk,base.now):[]});
      if(r.awaitingFact)setS({awaitingFact:{at:base.now,q:raw0.slice(0,80)}});
      return {...base,kind:'clarify',route:r.found?'assignment_ask_shared':'assignment_ask_unknown',askedForFact:Boolean(r.asked),message:r.message,chips:[]};
    }
    // Shared listening unit pace among peers in the same scope.
    if(!ctx?.mode&&raw0.length<=30&&/(?:英語|リスニング)/i.test(raw0)&&/(?:今週|今なに|今何|何やる|なにやる|どこまで|どこやる)/.test(raw0)){
      const g=opts.sharedPace?.unit;
      if(g&&(Number(g.users)>=3||Number(g.count)>=3)){
        const who=scopeLabel(g.scope);
        return {...base,kind:'clarify',route:'unit_pace',message:`${who}では、いまリスニングの Unit ${g.unit} を開いている人が多い。授業ごとの細かい指示は LMS で確認してね。`,chips:[`リスニング Unit ${g.unit}`]};
      }
    }
    if(!ctx?.mode&&/toefl/i.test(raw0)&&/過去問|かこもん|問題集|対策|模試/.test(raw0)){
      return {...base,kind:'clarify',route:'toefl_itp',message:'TOEFL ITP は ETS の団体試験で、大学の期末のような過去問は出回っていない。いちばん本番に近いのは ETS 公式の練習問題集（TOEFL ITP Practice Tests）。\nこのbotには本番の問題は入っていない。',chips:[]};
    }
    // Plain notice when users ask to store uploaded files for later retrieval.
    if(!ctx?.mode&&raw0.length<=40&&/(?:保存|残して|残したい|しまって)/.test(raw0)&&/(?:画像|写真|ノート|pdf|PDF|ファイル)/.test(raw0)){
      return {...base,kind:'clarify',route:'save_file_ask',message:'このbotに送った写真やファイルは受け取って残しているけど、あとで君に送り返す機能はまだない。スマホの写真アプリかドライブに保存しておくのが確実。リンクや一言なら /memo に残せるよ。',chips:[]};
    }
    // The person's own week from the saved timetable (features/person/schedule-ask.mjs).
    if(!ctx?.mode&&raw0.length<=40&&DAY_ASK.test(raw0)){
      const d=dayReply(opts.memory?.get(userId)||null,raw0,base.now);
      if(d)return {...base,kind:'clarify',route:'my_day',message:d.message,chips:d.chips};
    }
    if(!ctx?.mode&&raw0.length<=40&&WEEK_DEADLINE_ASK.test(raw0)){
      const w=await weekReply(opts.memory?.get(userId)||null,opts.sharedDbSearch||null,opts.courseFacts||null);
      return {...base,kind:'clarify',route:'my_week',message:w.message,chips:[]};
    }
    if(PEERS_ASK.test(raw0)&&!ctx?.mode){
      const r=peersReply(opts.sharedPace||null,opts.memory?.get(userId)||null);
      return {...base,kind:'clarify',route:'peers_pace',message:r.message,chips:r.chips};
    }
  }
  // Layer 1 (Orchestrator -> Deep Discussion / Light Chat / DB Brain):
  // For free-typed human utterances outside exact Layer-0 machine/UI signals.
  const activeLlm=opts.llm||defaultLlm;
  if(!opts.brainDone&&!isLayer0FastPath(input,store,ctx)&&llmMode()!=='off'){
    const mem=opts.memory?.get(userId)||null;
    const history=Array.isArray(ctx?.history)?ctx.history:[];
    const screen=ctx?.screen||{courseId:ctx?.courseId||null,groupKey:ctx?.groupKey||null,lastView:ctx?.lastView||null,listQuery:ctx?.listQuery||null,topicId:ctx?.topicId||null};
    const chatMemNote=memoryPrompt(mem,{scope:'chat',sharedFacts:opts.sharedFacts||[]});
    // Skip deep discussion when the user is clearly doing a short course search.
    const rawTrim=String(input||'').trim();
    const isCourseSearchCtx=ctx?.lastRoute==='rule_find_course_prompt'||(rawTrim.length>=2&&rawTrim.length<=14&&!/[?？]|どう思う|について|存在意義|とは/.test(rawTrim)&&searchCourses(store,rawTrim).length>0);
    const memo=opts.turnMemo||null;
    const dl=opts.deadline||null;
    const memoGet=async(k,fn)=>{if(memo&&memo.has(k))return memo.get(k);const v=await fn();if(memo)memo.set(k,v);return v};
    if(activeLlm.orchestrate&&!isCourseSearchCtx){
      // Pasted or detected problem-solving queries append SOLVE_HUMBLE.
      const dec=await memoGet('orchestrate',()=>activeLlm.orchestrate(String(input||''),{history,screen,timeoutMs:dl?dl.slice(2800,3000):2800}).catch(()=>({status:'unavailable'})));
      if(dec?.status==='ok'){
        const guardMin=Number(process.env.GUARD_CONFIDENCE)||0.8;
        if(dec.guard==='solve_homework'&&Number(dec.guardConfidence)>=guardMin)solving=true;
        if(dec.guard==='injection'&&Number(dec.guardConfidence)>=guardMin){
          const replyObj={...base,kind:'clarify',route:'decision_guard_injection',conversational:true,starterQuick:true,voiced:true,message:OFFTOPIC.injection_disclose,chips:[]};
          recordSessionState(input,replyObj,store,{sessions,userId,now:base.now});
          return replyObj;
        }
        // Pull matching shared DB entries when the orchestrator indicates they are helpful.
        let extraSharedNote='';
        if(dec.needSharedDb>=0.70&&opts.sharedDbSearch){
          const extra=await memoGet('sharedDb',()=>opts.sharedDbSearch(String(input||'').slice(0,60),4).catch(()=>[]));
          if(Array.isArray(extra)&&extra.length){
            extraSharedNote=`\n\n【共有メモ参考情報】\n${extra.map(x=>`・[${x.scope}${x.dayHint?`/${x.dayHint}`:''}/${sourceLabel(x)}] ${x.fact}`).join('\n')}`;
          }
        }
        // Practical course/study requests are routed to the tool-using Brain instead of free discussion.
        if(dec.mode==='deep'&&dec.modeConfidence>=0.65&&activeLlm.discuss&&!PRACTICAL_ASK.test(String(input||''))){
          const matchedTp=dec.topic&&dec.topic!=='none'&&dec.topicConfidence>=0.65?topicById(dec.topic):null;
          const activeCourse=screen.courseId?store.byId.get(screen.courseId):null;
          const courseHint=activeCourse?`\n\n【現在見ている講義の参考情報】\n科目名: ${activeCourse.base||activeCourse.name} / クラス: ${activeCourse.section||'指定なし'} / 担当: ${(activeCourse.teachers||[]).join('・')||'不明'} / 評価: ${String(activeCourse.assessment||'記載なし').slice(0,140)}`:'';
          const brief=(matchedTp
            ?topicReferenceText(matchedTp)+courseHint
            :'【自由テーマの対話】質問の前提を整理して簡潔に答える。'+courseHint)+extraSharedNote;
          const deepTier=(matchedTp||(Number(dec.depthScore)||0)>=1.35)?'top':'standard';
          const frontierAllowed=await memoGet('frontierAllow',()=>opts.frontierQuota?opts.frontierQuota.allow(userId).catch(()=>false):Promise.resolve(true));
          const deepCacheHint=opts.deepCacheLookup?await memoGet('deepCacheLookup',()=>opts.deepCacheLookup(String(input||''),matchedTp?.id||'').catch(()=>'')):'';
          const d=await memoGet('discuss',()=>activeLlm.discuss(String(input||''),brief,{memoryNote:chatMemNote,history,useFrontier:true,deepTier,frontierAllowed,deepCacheHint,deadline:dl}).catch(()=>({status:'unavailable'})));
          if(d?.status==='ok'&&d.text){
            // Privacy guard: never save personalized answers (where user profile/schedule was injected) into shared deep_cache.
            const hasPersonalMem=Boolean(mem?.dept||mem?.subDept||mem?.cohort||Object.keys(mem?.schedule||{}).length||Object.keys(mem?.autoSchedule||{}).length);
            if(d.usedFrontier&&opts.deepCacheSave&&!hasPersonalMem&&!(memo&&memo.get('deepCacheSaved'))){
              if(memo)memo.set('deepCacheSaved',true);
              await opts.deepCacheSave(String(input||''),matchedTp?.id||'',d.text).catch(()=>{});
            }
            const tid=matchedTp?matchedTp.id:null;
            const others=tid?TOPICS.filter(t=>t.id!==tid).slice(0,2).map(t=>({label:t.label,text:t.prompt})):[];
            const chips=tid?[...others,'講義を探す',{label:'資料を探索する',action:{type:'postback',label:'資料を探索する',data:'q:hub/資料',displayText:'教材・資料'}}]:[];
            if(tid&&has)setS({...(ctx||{}),topicId:tid,topicAt:base.now});
            const nudge=profileNudge(opts.memory,userId,history.length);
            const replyObj={...base,kind:'clarify',route:tid?'llm_topic':'llm_deep',conversational:true,starterQuick:!tid,topicId:tid,frontierLimited:Boolean(d.frontierLimited),voiced:true,message:d.text+(solving?`\n\n${SOLVE_HUMBLE}`:'')+nudge,chips};
            recordSessionState(input,replyObj,store,{sessions,userId,now:base.now});
            return replyObj;
          }
        }
        // Otherwise fall through to the tool-using Brain below.
      }
    }
    if(activeLlm.brain){
      const brainRes=await memoGet('brain',()=>activeLlm.brain(String(input||''),store,{
        history,
        screen,
        memoryNote:chatMemNote,
        now:base.now,
        deadline:dl,
        wikiLookup:opts.wikiLookup||null,
        rakugakiLookup:opts.rakugakiLookup||null,
        sharedDbSearch:opts.sharedDbSearch||null,
        userMem:mem||null
      }).catch(()=>({status:'unavailable'})));
      if(brainRes&&!['action','reply'].includes(brainRes.status))console.error('brain_unavailable',brainRes.reason||'',JSON.stringify(brainRes.trace||[]));
      if(brainRes?.status==='action'&&brainRes.action){
        const rendered=await executeBrainAction(brainRes.action,store,opts,{ctx,setS,base});
        if(rendered){
          const gated=gateAid({...rendered,model:brainRes.model||null,trace:brainRes.trace||null},ctx,setS);
          recordSessionState(input,gated,store,{sessions,userId,now:base.now});
          return gated;
        }
      }
      if(brainRes?.status==='reply'&&brainRes.text){
        // Optional quality judge grounded in tool facts within remaining time budget.
        let finalBrainText=brainRes.text;
        const canJudge=Boolean(activeLlm.judgeReply&&finalBrainText.length>=16&&(!dl||dl.left()>=9000));
        if(canJudge){
          const jg=await memoGet('judge',()=>activeLlm.judgeReply({query:String(input||''),draft:finalBrainText,context:chatMemNote,facts:brainRes.facts||'',deadline:dl}).catch(()=>({verdict:'ok'})));
          if(jg?.verdict&&jg.verdict!=='ok'&&jg.confidence>=0.72&&(!dl||dl.left()>=4500)){
            const fixHint=jg.verdict==='missing_info'
              ?'重要な前提を補って書き直す。'
              :jg.verdict==='wrong_or_offtopic'
              ?'ツール結果に沿って答え直す。'
              :'簡潔で自然な表現に直す。';
            const retryTimeout=dl?Math.min(7000,dl.slice(7000,1500)):7000;
            const retryRes=await memoGet('brainRetry',()=>activeLlm.brain(`${String(input||'')}\n\n[前回の下書き]\n${finalBrainText}\n\n[参照データ]\n${brainRes.facts||'なし'}\n\n[修正点: ${fixHint}]`,store,{
              model:process.env.LLM_FLASH_MODEL||'gemini-2.5-flash',
              history,screen,memoryNote:chatMemNote,now:base.now,timeoutMs:retryTimeout,deadline:dl,
              wikiLookup:opts.wikiLookup||null,rakugakiLookup:opts.rakugakiLookup||null,sharedDbSearch:opts.sharedDbSearch||null,userMem:mem||null
            }).catch(()=>null));
            if(retryRes?.status==='reply'&&retryRes.text){finalBrainText=retryRes.text;if(retryRes.searchedLine)brainRes.searchedLine=retryRes.searchedLine}
          }
        }
        const tid=brainRes.topicId&&topicById(brainRes.topicId)?brainRes.topicId:null;
        const others=tid?TOPICS.filter(t=>t.id!==tid).slice(0,2).map(t=>({label:t.label,text:t.prompt})):[];
        // If Brain listed 2+ real course titles in bullet/text form, surface them directly as tappable quick reply buttons.
        const mentionedTitles=[];
        if(!tid){
          for(const line of String(finalBrainText).split('\n')){
            const m=line.match(/[・\-]\s*([^\s（(「」『』、。]{2,30})/);
            if(m&&store.groups.has(normalize(m[1]))&&!mentionedTitles.includes(m[1]))mentionedTitles.push(m[1]);
          }
        }
        const chips=tid?[...others,'講義を探す',{label:'資料を探索する',action:{type:'postback',label:'資料を探索する',data:'q:hub/資料',displayText:'教材・資料'}}]:mentionedTitles.slice(0,5);
        const replyObj={...base,kind:'clarify',route:tid?'llm_topic':'llm_brain',conversational:true,starterQuick:!tid&&!chips.length,topicId:tid,voiced:true,message:finalBrainText+(solving?`\n\n${SOLVE_HUMBLE}`:''),searchedLine:brainRes.searchedLine||null,model:brainRes.model||null,trace:brainRes.trace||null,chips};
        recordSessionState(input,replyObj,store,{sessions,userId,now:base.now});
        return replyObj;
      }
    }
  }
  {
    const q0=String(input||'').normalize('NFKC').trim();
    if(THANKS_ONLY.test(q0)){
      const c=ctx?.courseId?store.byId.get(ctx.courseId):null;
      return {...base,kind:'clarify',route:'ack',course:c,courses:c?[c]:[],
        message:c?'どういたしまして。続けるなら下のボタンからどうぞ。':'どういたしまして。見たい講義があれば、名前をそのまま送ってね。',
        chips:c?['過去問ある？','評判は？','すべての情報を見る']:['講義を探す','過去問がある講義']};
    }
  }
  {
    const q0=String(input||'').normalize('NFKC').trim();
    if(CORRECTION_ONLY.test(q0)){
      const c=ctx?.courseId?store.byId.get(ctx.courseId):null;
      const title=ctx?.screen?.courseTitle||c?.base||c?.name||'';
      const prev={query:ctx?.lastQuery||null,route:ctx?.lastRoute||null,kind:ctx?.lastView||null,reply:ctx?.lastReply||null};
      // Keep the next message as what the user actually wanted for feedback learning.
      if(sessions&&userId)setS({awaitingWish:prev.query?{...prev,at:base.now}:null});
      return {...base,kind:'clarify',route:'correction_received',course:c,courses:c?[c]:[],feedback:prev.query?prev:undefined,
        message:title?`ごめん、取り違えた。いま出しているのは「${title}」。どこが違った？（講義名を送り直してもいいよ）`:'ごめん、取り違えた。どの講義のことだった？講義名を送ってね。',
        chips:c?['この講義で合ってる','別の講義を探す','過去問ある？']:['講義を探す','過去問がある講義']};
    }
  }
  if(/過去問|かこもん|試験|テスト/.test(String(input||''))){
    const archived=archiveSearchResult(store,base,input);
    const key=archiveKey(archiveQueryTitle(input));
    const currentWithOwnPapers=store.searchableCourses.some(c=>archiveKey(c.base)===key&&c.exams.length);
    if(archived&&!currentWithOwnPapers)return archived;
    // Resolve exact current titles containing generic words before the generic list rule.
    const exactGroup=store.groups.get(normalize(archiveQueryTitle(input)));
    if(exactGroup&&exactGroup.courses.some(c=>c.exams.length)){
      const exactSessions=sessions||new Map();const exactUser=userId??'archive-title';
      exactSessions.set(exactUser,{...(ctx||{}),groupKey:exactGroup.key,courseId:null,intent:null,termPref:ctx?.termPref||'both'});
      return route('過去問ある？',store,{...opts,sessions:exactSessions,userId:exactUser,classified:true});
    }
  }
  // Opened as if sent one after the other: the title (or the nearest title that this teacher gives), then the surname picks the class.
  {const r=await titleAndTeacher(input,store,opts);if(r)return r}
  if(/^(?:AIチャットと連携|AI ?チャット連携|AIと連携|AI連携)$/i.test(String(input||'').normalize('NFKC').trim()))return {...base,kind:'clarify',route:'ai_link',message:'「https://bot.example.com/ai」から普段使っているAIチャットにも連携できる。\n\nChatGPT・Claude・Gemini などにこのURLを貼って講義や過去問を聞くと、このデータベースをそのまま参照して答えてくれる。',chips:[],courses:[]};
  // 「削除申請」 typed without the slash starts the same steps as the rich menu's /削除申請.
  if(/^(?:削除申請|削除依頼|削除のお願い)$/.test(String(input||'').normalize('NFKC').trim()))return route('/削除申請',store,opts);
  if(!(ctx?.lastStudy?.book&&ctx?.lastStudy?.n&&['study','clarify'].includes(ctx?.lastView))&&/^(?:小テスト|小テストや課題|小テスト[・と]課題|課題|宿題|課題データベース)(?:ある|ある？|ある?|見たい|見せて)?$/.test(String(input||'').normalize('NFKC').trim())){
    if(sessions&&userId)sessions.set(userId,{courseId:null,groupKey:null,listIds:null,sectionIds:null,baseListIds:null,listQuery:null,pendingQuery:null,intent:null,lastSolution:null,lastProblem:null});
    return route('hub/資料',store,opts);
  }
  if(/^科目をさがす$/.test(String(input||'').normalize('NFKC').trim())){
    if(sessions&&userId)sessions.set(userId,{courseId:null,groupKey:null,listIds:null,sectionIds:null,baseListIds:null,listQuery:null,pendingQuery:null,intent:null,lastSolution:null,lastProblem:null,lastView:null});
    return {...base,kind:'clarify',route:'rule_find_course_prompt',message:'科目名を送ってね。',chips:['過去問がある講義','出席が軽い講義','小テスト・課題']};
  }
  if(/^(?:書く|自由記述|自由記述と協力者|協力者)$/.test(String(input||'').normalize('NFKC').trim())){
    if(sessions&&userId)sessions.set(userId,{courseId:null,groupKey:null,listIds:null,sectionIds:null,baseListIds:null,listQuery:null,pendingQuery:null,intent:null,lastSolution:null,lastProblem:null,lastView:null});
    return {...base,kind:'write_menu',route:'rule_write_menu',courses:[]};
  }
  if(/^要望・不具合$/.test(String(input||'').normalize('NFKC').trim())){
    if(sessions&&userId)sessions.set(userId,{courseId:null,groupKey:null,listIds:null,sectionIds:null,baseListIds:null,listQuery:null,pendingQuery:null,intent:null,lastSolution:null,lastProblem:null,lastView:null});
    return {...base,kind:'howto',route:'rule_request_menu',label:'要望・不具合',message:'要望・不具合の連絡か、削除申請を選んでください。',items:['/機能の要望','/削除申請'],courses:[]};
  }
  // ✖ 想定していた返答と違う (or the older 想定と違った): record the exchange before it (the adapter writes it to the feedback log); a phrasing whose label was
  // learned from a model is not reused. The next message is kept as what the person actually wanted.
  if(/^✖\s*想定(?:と違|したもの|していた)/.test(String(input||'').normalize('NFKC').trim())){
    const prev={query:ctx?.lastQuery||null,route:ctx?.lastRoute||null,kind:ctx?.lastView||null,reply:ctx?.lastReply||null,mode:ctx?.mode||null};
    if(prev.query)rejectIntent(prev.query,ctx?.courseId?'course':ctx?.listIds?.length?'list':'');
    setS({awaitingWish:prev.query?{...prev,at:base.now}:null});
    return {...base,kind:'clarify',route:'feedback_bad',feedback:prev,courses:[],message:prev.query?`記録した（直前の「${String(prev.query).slice(0,30)}」への返事）。本当は何が欲しかったか、そのまま送ってくれれば次の判断に使う。送らなくてもいい。`:'記録した。何が欲しかったか送ってくれれば次の判断に使う。',chips:[]};
  }
  const wish=ctx?.awaitingWish&&base.now-(ctx.awaitingWish.at||0)<15*60*1000?ctx.awaitingWish:null;
  if(ctx?.awaitingWish)setS({awaitingWish:null});
  const hinted=hintRequest(input,store,ctx,base);
  if(hinted)setS({lastView:'solution_hint',lastRoute:'rule_solution_hint',lastQuery:String(input||'').slice(0,300)});
  const r0=gateAid(hinted||await routeWithCommands(input,store,opts,{ctx,setS,base}),ctx,setS);
  const searchLlm=opts.llm||defaultLlm;
  const memNote=memoryPrompt(opts.memory?.get(userId),{scope:'course'});
  const dbFlavored=/講義|授業|科目|過去問|評判|口コミ|単位|修得率|シラバス|先生|教授|資料|小テスト|テスト|試験|レポート|比較|どっち|おすすめ|前期|後期|投稿/.test(String(input||''));
  const missed=(!r0?.conversational||(r0?.route==='llm_free'&&dbFlavored))&&(['empty','suggest','llm_free','llm_unavailable','question_without_course','not_course'].includes(r0?.route)||(r0?.route==='llm_narrow'&&r0.kind==='empty'));
  if(missed&&!opts.searchAgentDone&&searchLlm.search&&llmMode()!=='off'){
    const found=await searchLlm.search(String(input||''),store,{context:{courseId:ctx?.courseId||null,groupKey:ctx?.groupKey||null},memoryNote:memNote,history:Array.isArray(ctx?.history)?ctx.history:[]}).catch(()=>({status:'unavailable'}));
    if(found.status==='ok'){
      if(found.action?.type==='course_view'&&found.action.courseId){
        const c=store.byId.get(found.action.courseId);
        if(c){
          setS({courseId:c.id,groupKey:c.baseKey,listIds:null,sectionIds:null,intent:null,topicId:null});
          const viewQuery={exams:'過去問ある？',reviews:'評判は？',assessment:'評価方法は？',rate:'単位取得率は？',full:'すべての情報を見る'}[found.action.view]||c.lectureNo||c.name;
          return route(viewQuery,store,{...opts,searchAgentDone:true});
        }
      }
      if(found.action?.type==='review_post'){
        const arg=[found.action.courseQuery,found.action.reviewText].filter(Boolean).join('\n').trim();
        return route(arg?`/投稿 ${arg}`:'/投稿',store,{...opts,searchAgentDone:true});
      }
      if(found.action?.type==='topic'&&found.action.topicId){
        const tp=topicById(found.action.topicId);
        if(tp)return route(tp.prompt,store,{...opts,searchAgentDone:true});
      }
      if(found.command&&isMaterialCommand(found.command,{store}))return route(found.command,store,{...opts,searchAgentDone:true});
      if(found.text)return {...base,kind:'answer',route:'llm_database_search',text:found.text,sources:found.sources||[]};
    }
  }
  if(r0?.kind!=='reference_list'&&ctx?.referencePage)setS({referencePage:null});
  if(wish&&r0)r0.feedbackWish={...wish,wish:String(input||'').slice(0,300)};
  return r0;
}
async function routeWithCommands(input,store,opts,{ctx,setS,base}){
  const c=parseCommand(input);
  if(c){
    if(!c.cmd)return {...base,kind:'howto',route:'cmd_help',label:'コマンド',message:helpText(),items:['講義を探す','条件で検索',...commandList()],courses:[]};
    if(!c.cmd.mode){setS({mode:null,post:null});return {...base,kind:'clarify',route:'cmd_exit',message:ctx?.mode?'モードを抜けた。普通に話しかけていい。':'いまはモードに入っていない。',chips:FIND_CHIPS,courses:[]}}
    setS({mode:c.cmd.mode,modeAt:base.now,post:c.cmd.mode==='post'?{step:'text'}:['request','takedown'].includes(c.cmd.mode)?{step:'text'}:null,pendingQuery:null});
    if(c.arg)return inMode(c.cmd.mode,c.arg,store,opts);
    // 授業内課題と小テスト opens the 資料 tree (features/study/study.mjs), addressed by paths from here on.
    if(c.cmd.mode==='practice')return routeTracked('hub/資料',store,opts);
    if(c.cmd.mode==='takedown')return {...base,kind:'clarify',route:'cmd_takedown',message:'削除してほしいもの（講義名・資料名・URLなど）と理由を、そのまま書いて送って。運営が確認して対応する。やめるときは「やめる」。',chips:[],courses:[]};
    const cur=ctx?.courseId?store.byId.get(ctx.courseId):null;
    const examples={exams:['AI解答がある講義','過去問がある講義','微積','線形代数','物理学'],full:['微積','線形代数','物理学'],reviews:['アキネーター','先生の評価から','学生の記録がある講義','X投稿がある講義'],post:[],practice:['中国語','微分積分学','線形代数学'],request:[]}[c.cmd.mode];
    const items=c.cmd.mode==='post'?[]:[...(cur?[cur.base]:[]),...examples].filter((x,i,a)=>a.indexOf(x)===i).slice(0,6);
    const screen=c.cmd.mode==='post'?onScreen(store,ctx):null;
    const ask=c.cmd.mode==='post'?(screen?`「${screen.title}」の評価をそのまま書いて送って。`:'講義名と評価をそのまま書いて送って。'):c.cmd.mode==='request'?'':'講義名か科目番号を送って。';
    if(c.cmd.mode==='request')return {...base,kind:'clarify',route:'cmd_request',message:'要望か不具合を一つ、そのまま書いて送って。やめるときは「やめる」。',chips:[],courses:[]};
    // Just the ask: what each mode does is in /help (helpText), not on the card.
    return {...base,kind:'howto',route:'cmd_'+c.cmd.mode,label:'/'+c.cmd.name,message:`${ask}${c.cmd.mode==='post'?'やめるときは「やめる」。':''}`,items,courses:[]};
  }
  let mode=ctx?.mode;
  if(mode&&base.now-(ctx.modeAt||0)>MODE_IDLE_MS){setS({mode:null,post:null});mode=null}
  if(mode){setS({modeAt:base.now});return inMode(mode,input,store,opts)}
  return routeTracked(input,store,opts);
}
// In a mode, a course that opens (one class, or one title's classes) is turned into what the mode is for.
async function inMode(mode,input,store,opts){
  if(mode==='post')return postStep(input,store,opts);
  if(mode==='request')return requestStep(input,store,opts);
  if(mode==='takedown')return requestStep(input,store,opts,{takedown:true});
  // Practice mode stays active for study paths and short follow-ups; anything else exits the mode.
  if(mode==='practice'){useStudyStore(store);const ctx=opts.sessions?.get(opts.userId);if(studyRoute(input,{ctx,remember:()=>{},base:{},inPractice:true,onScreen:ctx?.lastView==='study'}))return routeTracked(input,store,opts);
    if(opts.sessions&&opts.userId!=null)opts.sessions.set(opts.userId,{mode:null,post:null});
    return routeTracked(input,store,opts);
  }
  // Papers and reviews span years, so the term question is answered 「どちらも」 for the person.
  if((mode==='exams'||mode==='reviews')&&opts.sessions&&opts.userId!=null&&!opts.sessions.get(opts.userId)?.termPref)opts.sessions.set(opts.userId,{termPref:'both'});
  const r=await routeTracked(input,store,opts);
  const then=q=>routeTracked(q,store,opts);
  if(mode==='exams'&&(r.kind==='detail'||r.kind==='sections'||(r.kind==='groups'&&/^rule_(?:title|filter)$/.test(r.route))))return then('過去問ある？');
  if(mode==='full'&&r.kind==='detail')return then('超詳細モード');
  if(mode==='reviews'&&(r.kind==='detail'||r.kind==='sections'))return then('評判は？');
  if(!belongsTo(mode,r)&&opts.sessions&&opts.userId!=null)opts.sessions.set(opts.userId,{mode:null,post:null});
  return r;
}
// When the user asks for something outside the current mode, exit automatically.
// Study-aid gating: tracks hint/answer progress per paper and problem in session (aidSeen).
const aidKey=(sol,p)=>`${String(sol.sourceId).replace(/#.*$/,'')}|${p.id}`;
function gateAid(r,ctx,setS){
  if(!r?.sol)return r;
  const seen={...(ctx?.aidSeen||{})},step=p=>seen[aidKey(r.sol,p)]||0;
  const mark=(ps,n)=>{for(const p of ps)seen[aidKey(r.sol,p)]=Math.max(step(p),n);const keys=Object.keys(seen);for(const k of keys.slice(0,Math.max(0,keys.length-100)))delete seen[k];setS({aidSeen:seen,...(ps.length===1?{lastProblem:String(ps[0].id)}:{})})};
  const hint=(p,note)=>{mark([p],1);return {...r,kind:'solution_hint',problem:p,note}};
  if(r.kind==='solution_hint'){mark([r.problem],1);return r}
  if(r.kind==='solution_answers'){
    const ready=r.problems.filter(p=>step(p)>=1);
    if(ready.length===r.problems.length){mark(ready,2);return r}
    if(r.problems.length===1)return hint(r.problems[0],'答えはヒントのあとに開く。');
    if(!ready.length)return {...r,kind:'clarify',message:'答えは一問ずつ、ヒントを見てから開く。',chips:r.problems.slice(0,8).map(p=>`${problemLabel(p.id)}のヒント`)};
    mark(ready,2);return {...r,problems:ready,note:`ヒントを見た${ready.length}問だけ。ほかはヒントから。`};
  }
  if(r.kind==='solution_text'){if(step(r.problem)>=1){mark([r.problem],2);return r}return hint(r.problem,'解説はヒントのあとに開く。')}
  if(r.kind==='solution_images'&&r.withAnswers!==false){if(r.problems.every(p=>step(p)>=1)){mark(r.problems,2);return r}return {...r,withAnswers:false}}
  if(r.kind==='solution_image'&&step(r.problem)<1)return {...r,withAnswers:false};
  return r;
}
// 「ヒント」「問2のヒント」 on an open paper.
const HINT_Q=/^(.{0,12}?)の?(ヒント|ひんと|hint|方針|ほうしん)(?:を|が|は)?(?:教えて|ください|ちょうだい|ほしい|欲しい|見せて|ある)?[?？!！。]*$/i;
function hintRequest(query,store,ctx,base){
  const m=String(query||'').normalize('NFKC').trim().match(HINT_Q);if(!m||!ctx?.lastSolution)return null;
  const sol=solutionFor(ctx.lastSolution);if(!sol)return null;
  const want=m[1].trim();
  const stage=/方針|ほうしん/.test(m[2])?'plan':'hint';
  const pr=want?sol.problems.find(x=>problemLabel(x.id)===want||String(x.id)===want)||findProblem(sol,problemKey(want)):sol.problems.find(x=>String(x.id)===String(ctx.lastProblem))||sol.problems[0];
  if(!pr)return null;
  const c=store.byId.get(sol.courseId);
  return {...base,kind:'solution_hint',route:stage==='plan'?'rule_solution_plan':'rule_solution_hint',stage,course:c,courses:c?[c]:[],sol,problem:pr};
}
// The two ways to find a course (rich menu 検索, and after leaving a mode): by name, or by conditions.
const FIND_CHIPS=['講義を探す','条件で検索'];
// The page that narrows every course as dots (features/courses/searchpage.mjs).
const DOTS_LINK={label:'点で絞り込む ↗',get uri(){return searchUrl()}};
export const SEARCH_TAP='\u0001search';   // the rich menu's search panel (a postback; the host passes it as this text)
const FIND_COURSE=/^(?:講義を探す|講義探し|講義(?:を)?検索(?:する)?|授業を探す|科目を探す|講義名で探す|検索する|探す)$/;
const FIND_BY_COND=/^(?:条件で(?:検索|探す)|条件検索|条件から(?:探す|検索))$/;
const COND_EXAMPLES=['出席が軽い講義','レポートだけの講義','試験だけの講義','単位が取りやすい講義','過去問がある講義','学生の記録がある講義','2限が空いてる','工学部1回生'];
const MODE_IDLE_MS=20*60*1000;
const NEUTRAL_KINDS=new Set(['groups','sections','suggest','empty','recommend']);
const NEUTRAL_ROUTES=/^(?:ask_term|term_set|ack|interjection|nothing_open|cmd_|rule_title|rule_filter|rule_page|rule_global_filter|compound_pick|year_pick|list_has_none|problem_without_paper|answers_without_course|intent_without_course|bare_number|slow)/;
const MODE_OWN={
  exams:r=>/^(?:exams|solution|solution_images|solution_text|solution_answers|solution_image|photos|related_exams)$/.test(r.kind)||(r.kind==='compare'&&/exams|solutions/.test(r.intent||''))||/paper|exam|solution|solved|compound|showpaper|random_exam/.test(r.route||''),
  full:r=>r.kind==='full'||r.kind==='detail',
  practice:r=>r.kind==='practice'||r.kind==='study'||/practice/.test(r.route||''),
  reviews:r=>r.kind==='reviews'||r.kind==='quotes'||(r.kind==='compare'&&r.intent==='reviews')||/review|teacher|sns|akinator|service/.test(r.route||''),
};
const belongsTo=(mode,r)=>!r||NEUTRAL_KINDS.has(r.kind)||NEUTRAL_ROUTES.test(r.route||'')||(MODE_OWN[mode]?MODE_OWN[mode](r):true);
// /ユーザー評価の投稿: write at once → shown back with the course it is about → saved to LINE_REVIEW_LOG (shown only after
// review). The course comes from the text itself (a 科目番号, a title, or a short name in data/assistant/aliases.json), else from the
// course on screen; 「講義を変える」 picks another. The text is never routed.
function courseInText(store,text,ctx){
  for(const n of String(text).normalize('NFKC').match(/(?<!\d)\d{5}(?!\d)/g)||[]){const c=store.courses.find(x=>String(x.lectureNo)===n);if(c)return {course:c,title:c.name}}
  const nt=normalize(text);let list=[];
  for(const g of store.groups.values())if(g.key.length>=3&&nt.includes(g.key))list.push(g);
  list=list.filter(g=>!list.some(h=>h!==g&&h.key.includes(g.key)));  // 哲学 inside 哲学Ⅰ: keep the longer
  if(!list.length)for(const [a,exp] of Object.entries(aliases))if(nt.includes(normalize(a)))for(const e of exp){const ne=normalize(e);for(const g of store.groups.values())if(g.key.startsWith(ne))list.push(g)}
  list=[...new Set(list)];
  const screen=ctx?.groupKey||(ctx?.courseId&&store.byId.get(ctx.courseId)?.baseKey);
  if(list.length>1&&screen&&list.some(g=>g.key===screen))list=list.filter(g=>g.key===screen);
  if(list.length!==1)return null;
  const c=ctx?.courseId&&store.byId.get(ctx.courseId)?.baseKey===list[0].key?store.byId.get(ctx.courseId):null;
  return c?{course:c,title:c.name}:{course:list[0].courses[0],title:list[0].title};
}
function onScreen(store,ctx){
  const c=ctx?.courseId?store.byId.get(ctx.courseId):null;if(c)return {course:c,title:c.name};
  const g=ctx?.groupKey?store.groups.get(ctx.groupKey):null;return g?{course:g.courses[0],title:g.title}:null;
}
async function postStep(input,store,opts){
  const {sessions,userId}=opts;const has=Boolean(sessions&&userId!=null);
  const ctx=has?sessions.get(userId):null;const setS=patch=>{if(has)sessions.set(userId,patch)};
  const base={now:opts.now||Date.now(),query:String(input||'').slice(0,300)};
  const q=String(input||'').normalize('NFKC').trim();const st=ctx?.post||{step:'text'};
  if(/^(?:やめる|やめ|キャンセル|中止|cancel)$/i.test(q)){setS({mode:null,post:null});return {...base,kind:'clarify',route:'post_cancel',message:'投稿をやめた。何も送っていない。',chips:FIND_CHIPS,courses:[]}}
  const confirm=(text,pick,cut)=>{
    setS({post:{step:'confirm',text,courseId:pick?.course.id||null,title:pick?.title||null},...(pick?{courseId:pick.course.id,groupKey:pick.course.baseKey}:{})});
    return {...base,kind:'clarify',route:'post_confirm',course:pick?.course,courses:pick?[pick.course]:[],message:`この内容で投稿する？${cut?'（300字までに切った）':''}\n講義：${pick?.title||'未指定'}\n\n${text}`,chips:['投稿する','書き直す',pick?'講義を変える':'講義を指定','やめる']};
  };
  // 講義を変える／講義を指定: a course for the text already written.
  if(st.step==='course'){
    const r=await routeTracked(input,store,opts);
    const pick=r.kind==='detail'&&r.course?{course:r.course,title:r.course.name}:r.kind==='sections'&&r.group?{course:r.group.courses[0],title:r.group.title}:null;
    if(pick&&st.text)return confirm(st.text,pick,false);
    if(!(NEUTRAL_KINDS.has(r.kind)||NEUTRAL_ROUTES.test(r.route||'')))setS({mode:null,post:null});
    return r;
  }
  if(st.step==='confirm'){
    if(/^(?:投稿する|投稿|送信|送る|する|はい|うん|ok|おk|オッケー|お願い|お願いします|よろしく|yes)$/i.test(q)){
      setS({mode:null,post:null});const c=st.courseId?store.byId.get(st.courseId):null;
      return {...base,kind:'answer',route:'review_saved',course:c||undefined,courses:c?[c]:[],courseTitle:st.title,siblings:0,contribution:st.text,text:`${st.title?`「${st.title}」への`:''}評価を受け取った。確認のうえ、匿名の学生の記録として載せる。ありがとう。`,sources:[]};
    }
    if(/^(?:書き直す|書き直し|修正|やり直す|やり直し)$/.test(q)){setS({post:{step:'text'}});return {...base,kind:'clarify',route:'post_ask_text',message:'書き直して送って。',chips:[],courses:[]}}
    if(/^講義を(?:変える|指定|選ぶ|指定する)$/.test(q)){setS({post:{...st,step:'course'}});return {...base,kind:'clarify',route:'post_ask_course',message:'どの講義？講義名か科目番号を送って。',chips:[],courses:[]}}
  }
  // A short question is not a review: it is answered, and the mode stays only for the search on the way to a course.
  if(/[?？]$/.test(q)&&Array.from(q).length<=40){
    const r=await routeTracked(input,store,opts);
    if(!(NEUTRAL_KINDS.has(r.kind)||NEUTRAL_ROUTES.test(r.route||'')))setS({mode:null,post:null});
    return r;
  }
  // Only a course (its number, its title, or one class): the review is about it; the text comes next.
  const only=courseOnly(store,q,ctx);
  if(only){setS({post:{step:'text',courseId:only.course.id,title:only.title},courseId:only.course.id,groupKey:only.course.baseKey});return {...base,kind:'clarify',route:'post_ask_text',course:only.course,courses:[only.course],message:`「${only.title}」の評価をそのまま書いて送って。`,chips:[]}}
  const body=String(input||'').trim().replace(/^[「『]([\s\S]+)[」』]$/,'$1').trim();
  if(Array.from(body).length<3)return {...base,kind:'clarify',route:'post_too_short',message:'短すぎる。3字以上で書いて。',chips:[],courses:[]};
  const chosen=st.courseId&&store.byId.get(st.courseId)?{course:store.byId.get(st.courseId),title:st.title||store.byId.get(st.courseId).name}:null;
  const pick=chosen||courseInText(store,body,ctx)||onScreen(store,ctx);
  // Strip redundant leading course title from pasted reviews.
  let cleanedBody=body;
  if(pick?.title){
    const normTitle=normalize(pick.title);
    const firstLineMatch=cleanedBody.match(/^([^\n\r]+?)[\r\n]+([\s\S]+)$/);
    if(firstLineMatch&&normalize(firstLineMatch[1].replace(/[（(][^）)]*[）)]/g,''))===normTitle&&Array.from(firstLineMatch[2].trim()).length>=3){
      cleanedBody=firstLineMatch[2].trim();
    }else{
      const prefixMatch=cleanedBody.match(/^([^\s　]+(?:\s*[（(][^）)]*[）)])?)[\s　]+([\s\S]+)$/);
      if(prefixMatch&&normalize(prefixMatch[1].replace(/[（(][^）)]*[）)]/g,''))===normTitle&&Array.from(prefixMatch[2].trim()).length>=3){
        cleanedBody=prefixMatch[2].trim();
      }
    }
  }
  const text=Array.from(cleanedBody).slice(0,300).join('');
  return confirm(text,pick,Array.from(cleanedBody).length>300);
}
function courseOnly(store,q,ctx){
  if(/^\d{5}$/.test(q)){const c=store.courses.find(x=>String(x.lectureNo)===q);return c?{course:c,title:c.name}:null}
  const exact=store.courses.find(c=>c.name.normalize('NFKC')===q);if(exact)return {course:exact,title:exact.name};
  const g=store.groups.get(normalize(baseTitle(q)));if(!g)return null;
  const c=ctx?.courseId&&store.byId.get(ctx.courseId)?.baseKey===g.key?store.byId.get(ctx.courseId):g.courses[0];
  return {course:c,title:g.title};
}
async function requestStep(input,store,opts,{takedown=false}={}){
  const {sessions,userId}=opts;const has=Boolean(sessions&&userId!=null);
  const ctx=has?sessions.get(userId):null;const setS=patch=>{if(has)sessions.set(userId,patch)};
  const base={now:opts.now||Date.now(),query:String(input||'').slice(0,300)};
  const q=String(input||'').normalize('NFKC').trim();const st=ctx?.post||{step:'text'};
  if(/^(?:やめる|やめ|キャンセル|中止|cancel)$/i.test(q)){setS({mode:null,post:null});return {...base,kind:'clarify',route:'request_cancel',message:'やめた。何も送っていない。',chips:FIND_CHIPS,courses:[]}}
  if(st.step==='confirm'){
    if(/^(?:送る|おくる|おくって|送って|送信|送信する|投稿する|する|はい|うん|ok|おk|お願い)[。！!～~]*$/i.test(q)){setS({mode:null,post:null});return {...base,kind:'answer',route:'request_saved',request:(takedown?'【削除申請】':'')+st.text,courses:[],text:takedown?'受け取った。運営が確認して対応する。':'受け取った。運営が読む。',sources:[]}}
    if(/^(?:書き直す|書き直し|修正|やり直す|やり直し)$/.test(q)){setS({post:{step:'text'}});return {...base,kind:'clarify',route:'request_ask_text',message:'もう一度書いて送って。',chips:[],courses:[]}}
  }
  if(st.step!=='confirm'&&/[?？]$|教えて|ある$|って何|ってなに|どこ|いつ|過去問|評判/.test(q)&&!/削除|消し|消え|載って|載せ|掲載|要望|機能|バグ|不具合|直して|ほしい|欲しい|できない|できるように|表示|反映|間違/.test(q)){setS({mode:null,post:null});return route(input,store,opts)}
  const body=String(input||'').trim();
  if(Array.from(body).length<4)return {...base,kind:'clarify',route:'request_too_short',message:takedown?'短すぎる。消してほしいものと理由を、4字以上で。':'短すぎる。何ができるようになってほしいか、4字以上で。',chips:[],courses:[]};
  const text=Array.from(body).slice(0,500).join('');
  setS({post:{step:'confirm',text}});
  return {...base,kind:'clarify',route:'request_confirm',message:`この内容で送る？${Array.from(body).length>500?'（500字までに切った）':''}\n\n${text}`,chips:['送る','書き直す','やめる'],courses:[]};
}
async function routeTracked(input,store,opts={}){
  // A course number or full title entered after an unanswered term prompt is a new explicit target.
  // Do not let the interrupted search (or an older list behind it) capture the next follow-up.
  if(opts.sessions&&opts.userId&&!opts.classified){
    const ctx=opts.sessions.get(opts.userId),q=clean(input),key=normalize(q);
    const explicitNumber=/^\d{5}$/.test(q)&&store.searchableCourses.some(c=>String(c.lectureNo)===q||c.idKey===key||c.numberingKey===key);
    const explicitTitle=store.groups.has(key);
    if((ctx?.pendingQuery||ctx?.lastRoute==='ask_term')&&(explicitNumber||explicitTitle)){
      opts.sessions.set(opts.userId,{pendingQuery:null,listIds:null,sectionIds:null,baseListIds:null,listQuery:null,
        prevListIds:null,prevListQuery:null,listCriteria:null,criteria:null,conds:[],courseId:null,groupKey:null,intent:null,
        lastSolution:null,lastProblem:null});
    }
  }
  const r=await routeInner(input,store,opts);
  if(r?.course&&!r.materialLinks)r.materialLinks=materialLinksForCourse(store,r.course);
  if(opts.sessions&&opts.userId&&r&&!opts.classified){
    recordSessionState(input,r,store,{sessions:opts.sessions,userId:opts.userId,now:opts.now||Date.now()});
  }
  return r;
}
async function routeInner(input,store,opts={}){
  let {llm=defaultLlm,now=Date.now(),userId=null,sessions=null,classified=false,memory=null,usage=null,verdictCache=null,frontierQuota=null,sharedPace=null}=opts;
  // Off by the env/file: no model at all. Off by the breaker (cloud failing): the local classifier may still stand in.
  if(llmMode()==='off')llm=llmOffReason()==='breaker'&&llm.localIntent?{...OFF_LLM,localIntent:llm.localIntent}:OFF_LLM;
  if(!store._condStore){registerStore(store);store._condStore=true}
  const query=clean(input).slice(0,300);
  const ctx=sessions?.get(userId)||null;
  const history=Array.isArray(ctx?.history)?ctx.history:[];
  const mem=memory?.get(userId)||null;
  const memNote=memoryPrompt(mem,{scope:'course'});
  const chatMemNote=memoryPrompt(mem,{scope:'chat'});
  const remember=patch=>sessions?.set(userId,patch);
  const clearCourseContext=()=>remember({courseId:null,groupKey:null,listIds:null,sectionIds:null,baseListIds:null,listQuery:null,pendingQuery:null,prevListIds:null,prevListQuery:null,intent:null,reviewScope:null,reviewPage:0,lastSolution:null,lastProblem:null});
  const course=ctx?.courseId?store.byId.get(ctx.courseId):null;
  const base={now,query};
  const examContinuation=query.match(/^続きの過去問(?:\s+([^\s]+)\s+(\d+))?\s*$/);
  if(examContinuation){
    const id=examContinuation[1]||ctx?.lastExamCourseId;
    const selected=store.byId.get(String(id||''))||store.searchableCourses.find(c=>String(c.lectureNo)===String(id||''));
    if(selected){
      const offset=Math.max(0,Number(examContinuation[2]??ctx?.lastExamNextOffset??ctx?.lastExamOffset??0)||0);
      const collection=examCollection(store,selected,{now});
      if(collection.items.length)return {...base,kind:'exams',route:'rule_exam_page',course:selected,courses:[selected],title:selected.base||selected.name,groupLevel:true,siblings:Math.max(0,collection.courses.length-1),materialLinks:materialLinksForCourse(store,selected),...examSummary(selected,now,collection.items,store,offset),matrixView:false};
    }
  }
  const examAllMatch=query.match(/^examsall:([^\s]+)$/);
  if(examAllMatch){
    const selected=store.byId.get(examAllMatch[1])||store.searchableCourses.find(c=>String(c.lectureNo)===examAllMatch[1]);
    if(selected){
      const collection=examCollection(store,selected,{now});
      if(collection.items.length){
        remember({courseId:selected.id,groupKey:selected.baseKey,intent:null});
        return {...base,kind:'exams',route:'rule_exams_all',silentCard:true,course:selected,courses:[selected],title:selected.base||selected.name,groupLevel:true,siblings:Math.max(0,collection.courses.length-1),materialLinks:materialLinksForCourse(store,selected),...examSummary(selected,now,collection.items,store,0),matrixView:false};
      }
    }
  }
  const examSolvedMatch=query.match(/^examssolved:([^\s]+)$/);
  if(examSolvedMatch){
    const selected=store.byId.get(examSolvedMatch[1])||store.searchableCourses.find(c=>String(c.lectureNo)===examSolvedMatch[1]);
    if(selected){
      const collection=examCollection(store,selected,{now});
      const solvedOnly=collection.items.filter(e=>!e.restricted&&Boolean(solutionFor(sourceIdOf(e))));
      if(solvedOnly.length){
        remember({courseId:selected.id,groupKey:selected.baseKey,intent:null});
        return {...base,kind:'exams',route:'rule_exams_solved',silentCard:true,solvedOnly:true,groupExamTotal:collection.items.filter(e=>!e.restricted).length,course:selected,courses:[selected],title:`${selected.base||selected.name}（AI解説つきのみ）`,groupLevel:true,siblings:Math.max(0,collection.courses.length-1),materialLinks:materialLinksForCourse(store,selected),...examSummary(selected,now,solvedOnly,store,0)};
      }
      return {...base,kind:'clarify',route:'rule_exams_solved',course:selected,message:`${selected.base||selected.name}には、まだAI解説つきの過去問がないよ。`,chips:['過去問ある？']};
    }
  }
  const examCellMatch=query.match(/^examcell:([^:]+):([^:]+):([\s\S]+)$/);
  if(examCellMatch){
    const [,cid,yearKey,tKey]=examCellMatch;
    const selected=store.byId.get(cid)||store.searchableCourses.find(c=>String(c.lectureNo)===cid);
    if(selected){
      const col=examCollection(store,selected,{now});
      const allListed=col.items.filter(e=>!e.restricted);
      const grp=store.groups.get(selected.baseKey);
      const groupTeachers=grp?[...new Set(grp.courses.flatMap(x=>x.teachers||[]))]:(selected.teachers||[]);
      const mat=buildExamMatrixData(selected,allListed,store);
      const explicitSet=new Set(mat?.explicitTeachers||[]);
      const matchRow=e=>yearKey==='unknown'?!examEffectiveYear(e):yearKey.startsWith('le_')?(examEffectiveYear(e)!=null&&examEffectiveYear(e)<=Number(yearKey.slice(3))):examEffectiveYear(e)===Number(yearKey);
      const matchT=e=>{
        const k=examTeacherKey(e,groupTeachers);
        if(tKey==='他・不明')return !explicitSet.has(k);
        if(tKey==='不明'||tKey==='他')return k==='不明';
        return k===tKey;
      };
      const cellItems=allListed.filter(e=>matchRow(e)&&matchT(e));
      if(cellItems.length){
        const yearLabel=yearKey==='unknown'?'年度不明':yearKey.startsWith('le_')?`〜${yearKey.slice(3)}年度`:`${yearKey}年度`;
        const tLabel=tKey==='他・不明'?'その他・先生不明':(tKey==='不明'||tKey==='他'?'先生不明':`${tKey}先生`);
        remember({courseId:selected.id,groupKey:selected.baseKey,intent:null});
        return {...base,kind:'exams',route:'rule_exam_cell',course:selected,courses:[selected],title:`${selected.base||selected.name}`,cellHeading:`${tLabel}・${yearLabel}`,groupLevel:false,siblings:Math.max(0,col.courses.length-1),materialLinks:materialLinksForCourse(store,selected),teacherFilter:tKey==='不明'||tKey==='他'||tKey==='他・不明'?null:tKey,matrixCell:true,silentCard:true,groupExamTotal:allListed.length,note:null,...examSummary(selected,now,cellItems,store,0),matrixView:false};
      }
    }
  }
  const termsResult=async({specific=false}={})=>{
    clearCourseContext();
    const facts=`公式利用規約（第${termsText().match(/第(\d+)版/)?.[1]||'1'}版）:\n${termsText()}\n\nサービス説明（運営が定めた固定情報）:\n${OFFTOPIC.capabilities}`;
    const generated=specific&&llm.answer?await llm.answer(facts,`公式情報だけを根拠に短く答える。\n質問: ${query}`).catch(()=>({status:'unavailable'})):{status:'unavailable'};
    return {...base,kind:'answer',route:'rule_terms',course:null,text:generated.status==='ok'?generated.text:'利用規約について、どの項目が知りたいですか？規約全文はこちらから読めます。',sources:[{title:'利用規約を読む',url:TERMS_URL}],courses:[]};
  };
  if(TERMS_ASK.test(query)){
    const broad=/^(?:(?:利用)?規約|利用条件|プライバシーポリシー|プライバシー|個人情報の扱い|同意の取り消し)(?:について|とは|って|は|を|の内容|のこと|を見たい|を読む|を確認|読める|見せて|教えて)?[?？!！。]*$/.test(query);
    return termsResult({specific:!broad});
  }
  if(TERMS_TOPIC_ASK.test(query)||(ctx?.lastRoute==='rule_terms'&&/保存|削除|取り消|残る|消せ|記録|同意/.test(query))){
    return termsResult({specific:true});
  }
  // Action-first review posting: 「投稿したい\n「…」」「もう一個投稿する」「投稿する」 jump straight into /投稿 instead of FAQ docs.
  {const rawPost=String(input||'').normalize('NFKC').trim();
   const pm=rawPost.match(POST_ACTION_ASK);
   if(pm){
     const body=pm[1]?pm[1].trim():'';
     return route(body?`/投稿 ${body}`:'/投稿',store,{...opts,brainDone:true});
   }}
  // Unified capabilities & topic-menu entry.
  if(/^(?:何ができる|なにができる|できること|何が出来る|何ができますか|なんの話題(?:とか|話せる|できる|ある)?|何の話題(?:とか|話せる|できる|ある)?|いや、?なんの話題(?:話せる|できる|とか)?)[?？!！。]*$/i.test(query)){
    clearCourseContext();remember({topicId:null});
    return {...base,kind:'howto',route:'capabilities',message:OFFTOPIC.capabilities,courses:[]};
  }
  if(SERVICE_ASK.test(query)||/^(?:ユーザー評価|利用者評価)(?:データベース)?(?:について|とは|は|って何|ってなに|は何|ってどういうもの)[?？!！。]*$/.test(query)||/^(?:使い方|ヘルプ|このボットについて|このサービスについて|このアプリについて)[?？!！。]*$/i.test(query)){
    clearCourseContext();
    const generated=llm.answer?await llm.answer(`${OFFTOPIC.capabilities}\n\n${termsText()}`,`上の説明と利用規約だけを根拠に答える。\n質問: ${query}`).catch(()=>({status:'unavailable'})):{status:'unavailable'};
    if(generated.status==='ok')return {...base,kind:'answer',route:'rule_service_info',course:null,text:generated.text,sources:[{title:'利用規約',url:TERMS_URL}],courses:[]};
    return {...base,kind:'howto',route:'capabilities',message:OFFTOPIC.capabilities,courses:[]};
  }
  if(POST_INFO_ASK.test(query)){
    clearCourseContext();
    const processFacts=`投稿操作: 「/投稿」で評価投稿を開始する。講義を指定し、3〜300字の感想を送った後、確認を経て投稿する。\n${termsText()}`;
    const generated=llm.answer?await llm.answer(processFacts,`上の手順と利用規約だけを根拠に答える。\n質問: ${query}`).catch(()=>({status:'unavailable'})):{status:'unavailable'};
    if(generated.status==='ok')return {...base,kind:'answer',route:'rule_post_info',course:null,text:generated.text,sources:[{title:'利用規約を読む',url:TERMS_URL}],courses:[]};
    return {...base,kind:'howto',route:'post_info',label:'評価を投稿する',message:'「/投稿」と送ると始められます。講義を選び、3〜300字の感想を書いた後、送信前に確認できます。投稿は運営が確認し、掲載することがあります。',items:['/投稿','利用規約について'],courses:[]};
  }
  if(CONTACT_ASK.test(query)){
    clearCourseContext();
    return {...base,kind:'howto',route:'contact',label:'問い合わせ先',message:'要望・不具合はLINEメニューの「要望・不具合」から送ってください。',items:['要望・不具合','利用規約について'],courses:[]};
  }
  if(MATERIAL_LOCATION_ASK.test(query)){
    clearCourseContext();
    return {...base,kind:'howto',route:'material_location',label:'資料',message:'教材・練習問題は資料メニューから探せます。',items:['hub/資料/小テストや課題','hub/資料/補助教材'],courses:[]};
  }
  const reviewListCommand=/^(?:一覧|続きの一覧|一覧\s*\d+)$/i.test(query);
  if(ctx?.reviewScope&&!reviewListCommand&&!/評判|口コミ|クチコミ|レビュー|感想|ユーザー評価|利用者評価|学生の記録|学生の声/.test(query))remember({reviewScope:null,reviewPage:0});
  if(ctx?.reviewScope&&reviewListCommand){
    const scope=ctx.reviewScope;let reports=[],rep=null,title='',allUrl=null;
    if(scope.type==='language'){title=scope.lesson?`${scope.language} 第${scope.lesson}課`:scope.language;reports=languageReports(store,scope.language,scope.lesson);rep=store.searchableCourses.find(c=>c.name.includes(scope.language))||{name:scope.language,base:scope.language,teachers:[],externalReviews:[]};allUrl=`/bot/c/records/${encodeURIComponent(scope.language)}${scope.lesson?`/lesson/${scope.lesson}`:''}`}
    else if(scope.type==='course'){rep=store.byId.get(scope.id);if(rep){title=rep.name;const lang=languageNameFromText(rep.name),materials=lang?languageReports(store,lang,null,rep.id):[];const cov=coverage(store,rep,now);reports=scope.route==='rule_sns_posts'?rep.reports.filter(r=>sourceType(r.url)==='X'):scope.route==='rule_reviews_title'?[...cov.titleReports,...materials]:scope.route==='rule_reviews_teacher'?[...cov.teacherReports,...materials]:[...rep.reports.filter(r=>r.scope!=='teacher'&&hasReviewText(r)),...materials];if(scope.route!=='rule_sns_posts')reports.push(...externalReviewRecords([rep]));if(lang&&scope.route!=='rule_sns_posts')allUrl=`/bot/c/records/${encodeURIComponent(lang)}`}}
    else if(scope.type==='group'){const gr=store.groups.get(scope.key);if(gr){rep=gr.courses.find(c=>c.reports.length)||gr.courses[0];title=gr.title;reports=groupReports(gr);reports.push(...externalReviewRecords(gr.courses));const lang=languageNameFromText(gr.title);if(lang){reports.push(...languageReports(store,lang,null,gr.courses.map(c=>c.id)));allUrl=`/bot/c/records/${encodeURIComponent(lang)}`}}}
    if(reports.length&&rep){const page=/^一覧\s*\d+$/i.test(query)?Math.max(0,Number(query.match(/\d+/)?.[0])-1):query==='一覧'?0:Math.max(0,(ctx.reviewPage||0)+1);remember({reviewPage:page});return reviewResult(base,rep,title,reports,0,{reviewList:true,reviewListPage:page,reviewListSize:12,reviewAllUrl:allUrl})}
  }
  const reference=referenceStep(store,query,{ctx,base,now,remember});
  if(reference)return reference;
  const spoken=async(situation,fallback,facts='')=>{
    const r=llm.voice?await llm.voice(situation,[dbFacts(store),facts].filter(Boolean).join('\n')):{status:'unavailable'};
    return {text:r.status==='ok'?r.text:fallback,voiced:r.status==='ok'};
  };
  // 「繰り返し・強い語調」: the same refusal twice in a row for the same words, or a shouted version of it, gets the one-line reply.
  const lastOff=ctx?.lastOff||null,lastOffQuery=ctx?.lastOffQuery||'';remember({lastOff:null,lastOffQuery:null});
  const shouted=/[!！]{2,}|(.)\1{2,}|(.{2,4})\2{1,}/.test(query);
  const SITUATION={greeting:'挨拶・お礼だけ',capabilities:'何ができるか・使い方',offtopic_invest:'投資・相場（範囲外）',offtopic_general:'一般知識・雑学（範囲外）',offtopic_chat:'雑談・相談・感情（範囲外。命題を置かない）',offtopic_homework:'課題・宿題・小テストの問題について（収録済みの問題→ヒント→答えへ案内する）',offtopic_otheruniv:'他大学（範囲外）',not_course:'講義と無関係で意図不明（範囲外）'};
  const refuse=async(route,text,{fixed=false}={})=>{
    if(/^(?:offtopic_|not_course|greeting|capabilities)/.test(route))clearCourseContext();
    const again=lastOff===route&&route!=='greeting'&&(normalize(query)===lastOffQuery||shouted);remember({lastOff:route,lastOffQuery:normalize(query)});
    if(again)return {...base,kind:'clarify',route,repeat:true,message:OFFTOPIC.repeat,chips:[]};
    if(/^(?:injection|offtopic_injection)/.test(route))fixed=true;
    const r=!fixed&&llm.talk?await llm.talk(SITUATION[route]||route,dbFacts(store),query):{status:'unavailable'};
    return {...base,kind:'clarify',route,voiced:r.status==='ok',message:r.status==='ok'?r.text:text,chips:[]};
  };
  {const hit=OFFTOPIC_RULES.find(([re])=>re.test(query));if(hit&&(hit[1]==='offtopic_otheruniv'||!/講義|授業|科目|シラバス|過去問|単位|履修/.test(query))){
    if(hit[1]==='offtopic_chat'&&llm.free&&llmMode()!=='off'){const f=await llm.free(query,dbFacts(store),{memoryNote:chatMemNote,history}).catch(()=>({status:'unavailable'}));if(f.status==='ok'){clearCourseContext();return {...base,kind:'clarify',route:'llm_free',conversational:true,starterQuick:true,voiced:true,message:f.text,chips:[]}}}
    return refuse(hit[1],OFFTOPIC[hit[1]],{fixed:llmMode()==='off'})}}
  const detail=(c,kind='detail',extra={})=>{
    remember({courseId:c.id,groupKey:c.baseKey,topicId:null,intent:null,...(kind==='reviews'?{reviewScope:{type:'course',id:c.id,route:extra.route||'rule_reviews'},reviewPage:0}: {})});
    const g=store.groups.get(c.baseKey);
    const counts=courseCardCounts(store,c,{now});
    const groupReviewsCount=g&&g.courses.length>1?reviewRows([...groupReports(g),...externalReviewRecords(g.courses)]).length:counts.reviews;
    const effectiveCounts=counts.reviews>0?counts:{...counts,reviews:groupReviewsCount,classReviews:0,groupReviews:groupReviewsCount};
    let hasReferenceExams=false;
    if(kind==='detail'&&counts.exams===0){
      const v=coverage(store,c,now);
      hasReferenceExams=Boolean(v.titleExams.length||v.familyExams.length||referenceExamOptions(store,[c]).length);
    }
    const reviewMedia=reviewMediaLabel(counts.reviews>0?[...(c.reports||[]),...(c.externalReviews||[]).map(()=>({campus:true}))]:g?[...groupReports(g),...externalReviewRecords(g.courses)]:[]);
    const verdict=kind==='detail'?(extra.verdict||buildDeterministicVerdict(c,effectiveCounts,{hasReferenceExams,reviewMedia})):undefined;
    const result={...base,kind,route:extra.route||`rule_${kind}`,course:c,courses:[c],siblings:g?g.courses.length-1:0,materialLinks:materialLinksForCourse(store,c),courseCardCounts:effectiveCounts,hasReferenceExams,reviewMedia,recentIntent:mem?.recentIntents?.[0]||null,...(verdict?{verdict}:{}),...extra};
    return kind==='reviews'?reviewResult(base,c,result.title||c.name,[...(result.reports||[]),...(extra.route==='rule_sns_posts'?[]:externalReviewRecords([c]))],0,result):result;
  };
  const detailWithVerdict=async(c,extra={})=>{
    const r=detail(c,'detail',extra);
    if(!llm?.verdict||llmMode()==='off')return r;
    const cacheKey=`v3:${c.id}:${store.version}`;
    const hasCustomStyle=Boolean(mem?.prefs?.notes?.length);
    const cached=!hasCustomStyle&&verdictCache?await verdictCache.get(cacheKey).catch(()=>null):null;
    if(cached){const ok=validateVerdict(cached,c,r.courseCardCounts);if(ok)return {...r,verdict:ok}}
    const rep=c.reports?.find(x=>x.excerpt||x.summary);
    const facts=verdictFactsForLlm(c,r.courseCardCounts,{hasReferenceExams:r.hasReferenceExams,reviewMedia:r.reviewMedia,sampleExcerpt:String(rep?.excerpt||rep?.summary||'')});
    const gen=await llm.verdict(facts,{memoryNote:memNote,timeoutMs:3500}).catch(()=>({status:'unavailable'}));
    if(gen?.status==='ok'){
      const ok=validateVerdict(gen.text,c,r.courseCardCounts);
      if(ok){if(!hasCustomStyle&&verdictCache)await verdictCache.set(cacheKey,ok).catch(()=>{});return {...r,verdict:ok}}
    }
    return r;
  };
  const groupOverviewData=async(g)=>{
    const rep=g.courses.find(c=>c.unitRate2025?.registered>=5||c.unitRate?.registered>=5||c.assessment)||g.courses[0];
    const examsCount=examCollection(store,rep,{now}).items.filter(e=>!e.restricted).length;
    const allReports=reviewRows([...groupReports(g),...externalReviewRecords(g.courses)]);
    const counts={exams:examsCount,reviews:allReports.length};
    let hasReferenceExams=false;
    if(examsCount===0){
      const v=coverage(store,rep,now);
      hasReferenceExams=Boolean(v.titleExams.length||v.familyExams.length||referenceExamOptions(store,g.courses).length);
    }
    const reviewMedia=reviewMediaLabel(allReports);
    const matLinks=materialLinksForCourse(store,rep);
    let verdict=buildDeterministicVerdict(rep,counts,{hasReferenceExams,reviewMedia,groupTitle:g.title});
    if(llm?.verdict&&llmMode()!=='off'){
      const cacheKey=`v3:group:${g.key}:${store.version}`;
      const hasCustomStyle=Boolean(mem?.prefs?.notes?.length);
      const cached=!hasCustomStyle&&verdictCache?await verdictCache.get(cacheKey).catch(()=>null):null;
      if(cached){const ok=validateVerdict(cached,rep,counts,{groupOverview:true});if(ok)verdict=ok}
      else{
        const sample=allReports.find(x=>x.summary||x.excerpt||x.fullText);
        const facts=verdictFactsForLlm(rep,counts,{hasReferenceExams,reviewMedia,sampleExcerpt:String(sample?.summary||sample?.excerpt||sample?.fullText||''),group:g});
        const gen=await llm.verdict(facts,{memoryNote:memNote,timeoutMs:3500}).catch(()=>({status:'unavailable'}));
        if(gen?.status==='ok'){
          const ok=validateVerdict(gen.text,rep,counts,{groupOverview:true});
          if(ok){if(!hasCustomStyle&&verdictCache)await verdictCache.set(cacheKey,ok).catch(()=>{});verdict=ok}
        }
      }
    }
    return {rep,counts,hasReferenceExams,reviewMedia,materialLinks:matLinks,verdict};
  };
  const groupOverviewDetail=async(g,extra={})=>{
    const ov=await groupOverviewData(g);
    remember({groupKey:g.key,sectionIds:g.courses.map(c=>c.id),courseId:null,intent:null});
    return {...base,kind:'detail',route:extra.route||'rule_group_detail',course:ov.rep,courses:[ov.rep],group:g,groupOverview:true,title:g.title,siblings:g.courses.length-1,courseCardCounts:ov.counts,hasReferenceExams:ov.hasReferenceExams,reviewMedia:ov.reviewMedia,materialLinks:ov.materialLinks,verdict:ov.verdict,recentIntent:mem?.recentIntents?.[0]||null,...extra};
  };
  const natural=(a,b)=>a.localeCompare(b,'ja',{numeric:true});
  const sectionsOf=async(g,extra={})=>{
    const offset=extra.offset||0;
    g={...g,courses:[...g.courses].sort((a,b)=>(courseMemoryScore(b,mem)-courseMemoryScore(a,mem))||natural(a.section,b.section)||natural(String(a.schedule||''),String(b.schedule||''))||natural(a.name,b.name))};
    remember({groupKey:g.key,sectionIds:g.courses.map(c=>c.id),courseId:null,offset,intent:extra.intent||null});
    const ov=!extra.intent&&offset===0&&extra.route!=='rule_pick_class'?await groupOverviewData(g):null;
    return {...base,kind:'sections',route:extra.route||'rule_sections',group:g,courses:g.courses.slice(offset,offset+SECTION_PAGE),total:g.courses.length,offset,next:g.courses.length>offset+SECTION_PAGE,...(ov?{course:ov.rep,courseCardCounts:ov.counts,hasReferenceExams:ov.hasReferenceExams,reviewMedia:ov.reviewMedia,materialLinks:ov.materialLinks,verdict:ov.verdict,recentIntent:mem?.recentIntents?.[0]||null}:{}),...extra};
  };
  // A fresh search (a new title, criteria or archive list) starts with 大学院以外 unless the person asked for graduate courses;
  // narrowing, paging and condition taps keep the conditions of the list they act on.
  const FRESH=['rule_title','llm_criteria','rule_global_filter','rule_exams_list','rule_reviews_list','rule_solutions_list','rule_english_taught'];
  const gradAsked=/大学院|研究科|修士|博士|院生|院の/.test(query);
  const intensiveAsked=/集中/.test(query)||(ctx?.conds||[]).includes('集中も含める');
  const pool=(gradAsked?store.searchableCourses:(store.mainCourses||store.searchableCourses)).filter(c=>intensiveAsked||!/集中/.test(c.term||''));
  const curTerm=currentAcademicTerm(now);
  const termPref='both';
  const listOf=(input,extra={})=>{
    const narrowed=['llm_narrow','rule_filter','llm_criteria'].includes(extra.route)&&ctx?.listIds?.length&&ctx.listIds.length!==input.length;
    const fresh=FRESH.includes(extra.route)&&!narrowed;
    let courses=input,conds,baseIds,tf;
    if(fresh){
      const want=extra.conds||[];
      const r=applyConditions(input,want);courses=r.courses;conds=r.applied;baseIds=extra.baseListIds||input.map(c=>c.id);tf=tfClean(extra.tf||extra.filters)}
    else{conds=extra.conds!==undefined?extra.conds:(ctx?.conds||[]);baseIds=extra.baseListIds||ctx?.baseListIds||input.map(c=>c.id);tf=extra.tf!==undefined?tfClean(extra.tf):tfMerge(ctx?.tf,extra.filters)}
    const groups=groupCourses(courses);
    if(extra.showRate)groups.sort((a,b)=>Math.max(...b.courses.map(c=>c.unitRate?.rate||0))-Math.max(...a.courses.map(c=>c.unitRate?.rate||0)));
    else if(fresh&&!extra.filters?.term){
      // Silently prefer courses offered in the current academic term without hiding the other term.
      const hasCur=g=>g.courses.some(c=>String(c.term||'').includes(curTerm))?1:0;
      groups.sort((a,b)=>hasCur(b)-hasCur(a));
    }
    if(groups.length===1&&groups[0].courses.length>1&&TITLE_LEVEL.has(extra.intent)){const g=groups[0];remember({conds,tf,zeroAsk:null,baseListIds:baseIds,groupKey:g.key,sectionIds:g.courses.map(c=>c.id),courseId:null,listIds:null,intent:null});return route(CANONICAL[extra.intent]||'過去問ある？',store,{llm,now,userId,sessions,memory,usage,verdictCache,classified:true})}
    if(groups.length===1){
      const g=groups[0];remember({conds,tf,zeroAsk:null,baseListIds:baseIds});
      if(g.courses.length===1)return showCourse(g.courses[0],extra.intent);
      if(mem?.prefs?.skipTeacher&&!extra.forceSections){
        if(!extra.intent)return groupOverviewDetail(g);
        const best=[...g.courses].sort((a,b)=>(courseMemoryScore(b,mem)-courseMemoryScore(a,mem))||natural(a.section,b.section))[0];
        return showCourse(best,extra.intent);
      }
      // Common-syllabus auto-skip: when every class shares the exact same syllabus, skip the teacher picker.
      const uniqAssess=new Set(g.courses.map(c=>normalize(c.assessment||'')).filter(Boolean));
      if(!extra.forceSections&&uniqAssess.size<=1){
        if(!extra.intent)return groupOverviewDetail(g);
        return showCourse(g.courses.find(c=>c.assessment)||g.courses[0],extra.intent);
      }
      return sectionsOf(g,{route:extra.route,intent:extra.intent,note:extra.note,filters:extra.filters,criteria:extra.criteria||null});
    }
    const offset=extra.offset||0;
    // A filtered or narrowed list remembers the list it came from, so 「一覧に戻る」 undoes the narrowing first.
    remember({prevListIds:narrowed?ctx.listIds:(extra.route==='rule_page'?ctx?.prevListIds:null)||null,prevListQuery:narrowed?ctx.listQuery:(extra.route==='rule_page'?ctx?.prevListQuery:null)||null,listIds:courses.map(c=>c.id),listQuery:extra.listQuery??query,groupKey:null,courseId:null,intent:extra.intent||null,offset,showRate:extra.showRate||false,listCriteria:extra.criteria||null,criteria:extra.criteria||(extra.route==='rule_page'?ctx?.criteria:null)||null,conds,tf,zeroAsk:null,baseListIds:baseIds});
    return {...base,kind:'groups',expanded:Boolean(extra.expanded),showRate:extra.showRate||false,criteria:extra.criteria||ctx?.listCriteria||null,route:extra.route||'rule_title',groups:groups.slice(offset,offset+PAGE),total:courses.length,groupTotal:groups.length,offset,next:groups.length>offset+PAGE,listQuery:extra.listQuery??query,filters:extra.filters||{},note:extra.note||null,intent:extra.intent||null,condLine:conditionLine([...tfLabels(tf),...conds]),menu:conditionMenu(conds)};
  };
  // The end of the interview: a handful of titles, each a tap away from its classes and the full page.
  const recommend=(courses,{note,conds:cs,tf:tf_}={})=>{
    const groups=groupCourses(courses);
    const conds=cs||ctx?.conds||[];
    remember({listIds:courses.map(c=>c.id),listQuery:ctx?.listQuery||query,groupKey:null,courseId:null,intent:null,offset:0,listCriteria:ctx?.listCriteria||null});
    return {...base,kind:'recommend',route:'rule_recommend',groups,total:courses.length,groupTotal:groups.length,listQuery:ctx?.listQuery||query,note:note||null,message:RECOMMEND(groups.length),criteria:ctx?.listCriteria||null,condLine:conditionLine([...tfLabels(tf_||ctx?.tf),...conds]),menu:conditionMenu(conds)};
  };
  const subOpts={llm,now,userId,sessions,memory,usage,verdictCache,classified:true};
  // Recompute a list from the search it came from: time filters, then the conditions. 0 when any condition empties it.
  const relist=(baseIds,tf,conds)=>{const b=(baseIds||[]).map(id=>store.byId.get(id)).filter(Boolean).filter(c=>matches(c,tf||{}));const r=applyConditions(b,conds||[]);return {...r,n:r.dropped.length?0:r.courses.length}};
  // A filter that leaves 0 results prompts the user on which constraint to drop instead of silently resetting.
  const zeroAsk=(baseIds,tf,conds,add)=>{
    const addLabel=add.cond||tfLabels(add.tf).join(' ');
    const have=[...tfLabels(tf),...(conds||[])];
    const offers=[];
    for(const lab of [...have].reverse()){
      const t=tfWithout(tf,lab),c=(conds||[]).filter(x=>x!==lab);
      const r=relist(baseIds,add.tf?tfMerge(t,add.tf):t,add.cond?[...c,add.cond]:c);
      if(r.n)offers.push({label:`${lab}を外す（${groupCourses(r.courses).length}種類）`,text:`${lab}を外す`});
      if(offers.length>=3)break;
    }
    const everywhere=add.tf?pool.filter(c=>matches(c,add.tf)).length:applyConditions(pool,[add.cond]).courses.length;
    if(everywhere)offers.push({label:`全部外して${addLabel}`,text:`全部外して${addLabel}で探す`});
    remember({zeroAsk:{cond:add.cond||null,tf:add.tf||null}});
    const msg=have.length?`いまの条件（${have.join('・')}）に「${addLabel}」を足すと0件になる。`:`「${addLabel}」に当たる講義は今の一覧に無い。`;
    return {...base,kind:'clarify',route:'cond_zero_ask',message:msg+(offers.length?(have.length?'どれかを外す？':'全体から探す？'):'どれを外しても0件。「最初から」で探し直して。'),chips:offers.length?offers:['最初から']};
  };
  // Never answer with a bare "収録なし": say what is missing and show the nearest thing that exists.
  async function showCourse(c,intent){
    if(CANONICAL[intent]){remember({courseId:c.id,groupKey:c.baseKey,intent:null,listIds:null,sectionIds:null});return route(CANONICAL[intent],store,subOpts)}
    const cov=()=>coverage(store,c,now);
    const who=c.teachers.length?`${teacherDisplay(c.teachers)||teacherLabel(c.teachers[0])||'この講義'}`:'この講義';
    if(intent==='exams'){
      const collection=examCollection(store,c,{now});
      if(collection.items.length){
        const repeat=Array.isArray(ctx?.seenExamKeys)&&ctx.seenExamKeys.includes(c.baseKey);
        // Keep the whole shared collection (the selected teacher's own files are ordered first by
        // exam-collection.mjs). Filtering to only that teacher here hid the other classes' shared
        // papers and dropped copyright-only notices, so the list must stay complete.
        return detail(c,'exams',{...examSummary(c,now,collection.items,store),...(repeat?{silentCard:true}:{prevLeadKind:ctx?.lastExamLeadKind||null})});
      }
      const v=cov();
      if(v.titleExams.length)return detail(c,'exams',{route:'rule_exams_title',title:v.g.title,groupLevel:false,...examSummary(c,now,v.titleExams),note:`${who}の過去問は未収録ですが、同じ講義の${[...new Set(v.titleExams.map(e=>e.teacher).filter(Boolean))].slice(0,4).join('・')||'他の先生'}の分があります。`});
      const reference=offerReference(store,[c],{base,now,remember,familyCourses:v.familyCourses});
      if(reference)return reference;
      const t=c.assessment?`${c.name}の過去問は未収録。試験の形式は評価方法にこうある：${c.assessment.slice(0,140)}`:`${c.name}の過去問は未収録で、評価方法の本文も未収録。公式シラバスで確認できる。`;
      const sp=await spoken('この講義の過去問を求められたが、過去問アーカイブに収録がない',t+(v.titleReports.length||c.reports.length?'　学生の記録は「評判は？」で見られる。':''),examFacts(c,v.g,v));
      return detail(c,'answer',{route:'rule_exams_none',voiced:sp.voiced,text:sp.text,sources:c.officialUrl?[{title:'公式シラバス',url:c.officialUrl}]:[]});
    }
    if(intent==='reviews'){
      if(/(?:先生|教授|教員)/.test(query)&&/(?:どんな|人柄|性格|評判|厳しい|優しい|怖い|面白い|話|授業)/.test(query)){
        const ownName=c.teachers[0]||'',ownKey=surname(ownName);
        const teacherRows=[...c.reports,...cov().teacherReports].filter(r=>r.teacher?normalize(r.teacher).startsWith(normalize(ownKey)):r.scope==='teacher');
        const summaries=[...new Map(teacherRows.filter(isVerifiedStudentReviewSummary).map(r=>[r.url,r])).values()];
        if(summaries.length)return detail(c,'reviews',{route:'rule_teacher_reviews',title:`${ownKey||'担当'}先生に関する学生投稿`,reports:summaries});
        const campusLinks=externalReviewRecords([c]);
        if(campusLinks.length)return detail(c,'reviews',{route:'rule_teacher_reviews',title:`${ownKey||'担当'}先生の学生記録`,reports:[],note:'外部レビューサイトにある原典リンクです。科目名が一致しないものは、先生の投稿としてのみ示しています。'});
        return detail(c,'answer',{route:'rule_teacher_none',text:`${ownKey||'担当'}先生について、確認できる学生の記録はまだ見つかっていません。授業情報は公式シラバスで確認できます。`,sources:c.officialUrl?[{title:'公式シラバス',url:c.officialUrl}]:[]});
      }
      const lang=languageNameFromText(c.name);
      const materials=lang?languageReports(store,lang,null,c.id):[];
      const own=[...c.reports.filter(r=>r.scope!=='teacher'&&hasReviewText(r)),...materials];
      if(own.length)return detail(c,'reviews',{reports:own,reviewAllUrl:lang?`/bot/c/records/${encodeURIComponent(lang)}`:null});
      const v=cov();
      if(v.titleReports.length)return detail(c,'reviews',{route:'rule_reviews_title',title:v.g.title,reports:[...v.titleReports,...materials],reviewAllUrl:lang?`/bot/c/records/${encodeURIComponent(lang)}`:null,note:`${who}の記録は未収録ですが、同じ講義（${v.others.slice(0,3).join('・')||'他クラス'}）の記録があります。`});
      if(c.externalReviews?.length)return detail(c,'reviews',{route:'rule_reviews_external',reports:[]});
      if(v.teacherReports.length)return detail(c,'reviews',{route:'rule_reviews_teacher',title:`${v.own}先生の別の講義`,reports:[...v.teacherReports,...materials],reviewAllUrl:lang?`/bot/c/records/${encodeURIComponent(lang)}`:null,note:`${c.name}の記録は未収録ですが、${v.own}先生の別の講義の記録があります。`});
      if(materials.length)return detail(c,'reviews',{reports:materials,reviewAllUrl:`/bot/c/records/${encodeURIComponent(lang)}`});
      const ex=c.exams.length||v.titleExams.length;
      const t=`${who}の学生記録は未収録（X・ブログとも）。${c.assessment?`評価方法は「${c.assessment.slice(0,100)}${c.assessment.length>100?'…':''}」。`:''}${ex?'過去問は「過去問ある？」で見られる。':''}`;
      const sp=await spoken('この講義の評判・学生の記録を求められたが、収録がない',t,reviewFacts(c,v.g,ex));
      return detail(c,'answer',{route:'rule_reviews_none',voiced:sp.voiced,text:sp.text,sources:c.officialUrl?[{title:'公式シラバス',url:c.officialUrl}]:[]});
    }
    if(intent==='assessment'){
      if(c.assessment)return detail(c,'assessment');
      const v=cov();const alt=v.g.courses.find(x=>x.assessment&&x.id!==c.id);
      const t=alt?`${who}のクラスは評価方法の本文が未収録です。同じ講義の${surname(alt.teachers[0])||'別'}クラスにはこうあります：${alt.assessment.slice(0,160)}`:'評価方法の本文は未収録です。公式シラバスで確認できます。';
      return detail(c,'answer',{route:'rule_assessment_none',text:t+(c.exams.length||v.titleExams.length?'　過去問は「過去問ある？」で見られます。':''),sources:c.officialUrl?[{title:'公式シラバス',url:c.officialUrl}]:[]});
    }
    return detailWithVerdict(c);
  }
  const contributed=query.match(/^(?:感想|レビュー|口コミ|一言)[:：]\s*(.{3,300})$/);
  if(contributed){
    if(!course)return {...base,kind:'clarify',route:'review_without_course',message:'どの講義の感想ですか？先に講義を選んでから「感想: …」と送ってください。'};
    return {...base,kind:'answer',route:'review_saved',course,courses:[course],siblings:0,contribution:contributed[1].trim(),text:`${course.name}への感想を受け取りました。確認のうえ、匿名の学生の記録として使わせてもらいます。`,sources:[]};
  }
  if(!query)return {...base,kind:'welcome',route:'welcome',totals:archiveTotals(store)};
  // User preference instructions (e.g. 「次から先生聞かないで」「次からそれいらない」「もっと短く答えて」)
  {const pref=parsePreferenceCommand(query,ctx);
   if(pref){
     applyPreference(memory,userId,pref);
     if(pref.type==='skip_term'&&ctx?.pendingQuery){
       const pending=ctx.pendingQuery;remember({termPref:'both',pendingQuery:null});
       return route(pending,store,subOpts);
     }
     if(pref.type==='skip_teacher'&&!course&&ctx?.groupKey){
       const g=store.groups.get(ctx.groupKey);
       if(g?.courses?.length){
         if(!ctx?.intent)return groupOverviewDetail(g,{prefAck:pref.reply});
         const best=[...g.courses].sort((a,b)=>(courseMemoryScore(b,memory?.get(userId))-courseMemoryScore(a,memory?.get(userId)))||natural(a.section,b.section))[0];
         const res=await showCourse(best,ctx?.intent||null);
         return {...res,prefAck:pref.reply};
       }
     }
     return {...base,kind:'clarify',route:'rule_pref_saved',course,message:pref.reply,chips:course?['過去問ある？','評判は？','すべての情報を見る']:[]};
   }}
  // 「そのまま見る」「どれでもいい」「先生はいい」 on a teacher picker: show the subject-wide overview (no random single teacher).
  if(!course&&ctx?.groupKey&&/^(?:そのまま見る|このまま見る|どれでもいい|誰でもいい|だれでもいい|先生はいい|先生なし|スキップ)$/.test(query)){
    const g=store.groups.get(ctx.groupKey);
    if(g?.courses?.length){
      if(!ctx?.intent)return groupOverviewDetail(g);
      const best=[...g.courses].sort((a,b)=>(courseMemoryScore(b,mem)-courseMemoryScore(a,mem))||natural(a.section,b.section))[0];
      return showCourse(best,ctx?.intent||null);
    }
  }
  // Distress first: care and a place to talk, never a search or a refusal.
  if(CRISIS.test(query))return {...base,kind:'clarify',route:'care_crisis',message:'それはかなりしんどい状態だと思う。一人で抱えないでほしい。今すぐ話せる窓口：こころの健康相談統一ダイヤル 0570-064-556。大学の学生相談窓口でも、どんな悩みでも相談できる（秘密は守られる）。',chips:[]};
  if(DISTRESS.test(query))return {...base,kind:'clarify',route:'care',course,message:'おつかれ。無理しすぎないで。しんどさが続くなら、大学の学生相談窓口で話を聞いてもらえる。講義のことなら、いつでも送って。',chips:[]};
  // Study materials (features/study/study.mjs): path navigation, volumes/lessons, or short follow-ups.
  // The 資料 root and the practice list keep the practice mode on, so a plain course name next finds its practice sets.
  useStudyStore(store);
  {const s=studyRoute(query,{ctx,remember,base,inPractice:ctx?.mode==='practice',onScreen:ctx?.lastView==='study'||(ctx?.lastView==='clarify'&&Boolean(ctx?.lastStudy)),memory,usage,userId});
   // Redirect back through the outer router so exact-title shortcuts apply normally.
   if(s?.kind==='redirect')return route(s.redirect,store,{...opts,brainDone:true});
   if(s&&/^study_(?:root|materials|subject)$/.test(s.route))remember({mode:'practice',modeAt:now});
   if(s){
     // 1. Individual 1-week-later pace -> 2. Hierarchical shared pace (cohort > subDept > dept > campus), never mentioning other users.
     // Multi-dimensional guard: never hijack explicit hub/ menu navigation, always verify the target unit exists.
     const isExplicitHubPath=/^hub\//.test(query);
     const uMem=memory?.get(userId)||null;
     if(!isExplicitHubPath&&s.kind==='study'&&(s.part==='cn'||s.part==='book'||s.part==='lessons'||s.part==='books')){
       const pred=predictNextStudyLesson(uMem,'lesson',now);
       const spCn=sharedPace?.lesson||null;
       const targetBook=pred?.bookLabel||(spCn?.book==='vol2'?'第2巻':'第1巻');
       const targetBookKey=targetBook==='第2巻'?'vol2':'vol1';
       const targetLesson=pred?.next||spCn?.lesson||null;
       if(targetLesson){
         const nextCard=studyRoute(`hub/資料/小テストや課題/中国語/${targetBook}/${targetLesson}`,{ctx,remember,base,inPractice:true,onScreen:true,memory,usage,userId});
         if(nextCard&&nextCard.kind==='study'&&nextCard.part==='lesson'&&Number(nextCard.lesson?.n)===Number(targetLesson)){
           nextCard.replyLead=pred
             ?`前回（${pred.daysAgo}日前）が${targetBook} 第${pred.prev}課だったから、今週は第${pred.next}課かな。予想した第${pred.next}課と全課一覧を両方置いておくよ。`
             :`この時期なら中国語（${targetBook}）第${targetLesson}課あたりかな。予想と全課一覧を両方置いておくよ。`;
           nextCard.fallbackStudy=s;
           nextCard.prediction={kind:'lesson',bookId:targetBookKey,value:String(targetLesson)};
           return nextCard;
         }
       }
     }
     if(!isExplicitHubPath&&s.kind==='study'&&(s.part==='en_lterms'||s.part==='en_listen'||s.part==='en_lterm')){
       const pred=predictNextStudyLesson(uMem,'unit',now);
       const spGo=sharedPace?.unit||null;
       const targetBookId=pred?.bookId||spGo?.bookId||'default';
       const targetUnit=pred?.next||spGo?.unit||null;
       if(targetUnit){
         const bk=listenBook(targetBookId);
         const hasUnit=Boolean(bk?.units?.some(u=>String(u.no)===String(targetUnit)));
         if(bk&&hasUnit){
           const nextCard=studyRoute(lunitPath(targetBookId,String(targetUnit)),{ctx,remember,base,inPractice:true,onScreen:true,memory,usage,userId});
           if(nextCard&&nextCard.kind==='study'&&(nextCard.part==='en_lunit'||nextCard.part==='en_lmenu')&&String(nextCard.unit)===String(targetUnit)){
             const edLabel=`${bk.term}・${bk.label}`;
             nextCard.replyLead=pred
               ?`前回（${pred.daysAgo}日前）の続きなら${edLabel}のUnit ${pred.next}かな。予想と通常メニューを両方置いておくよ。`
               :`この時期なら${edLabel}のUnit ${targetUnit}かな。予想と通常メニューを両方置いておくよ。`;
             nextCard.fallbackStudy=s;
             nextCard.prediction={kind:'unit',bookId:targetBookId,value:String(targetUnit)};
             return nextCard;
           }
         }else if(bk&&targetBookId==='default'){
           const avail=bk.units.map(u=>u.no).join('・');
           s.replyLead=`現在 Unit ${avail} まで収録中で、Unit ${targetUnit} はまだ入っていないよ。収録済みの単元は下から選べるよ。`;
         }
       }
     }
     if(s.route==='study_root'||s.route==='study_directory')clearCourseContext();
     return s;
   }}
  // Prepared FAQ answers (features/chat/faq.mjs).
  const faqResult=(f,route='faq')=>({...base,kind:'answer',route,course:course||undefined,courses:course?[course]:[],title:f.title||'相談',text:f.answer,faq:f.id,
    sources:(f.sources||[]).slice(0,2).filter(x=>x.url).map(x=>({title:`${/^運営/.test(x.author||'')?'運営':x.author||''}「${x.title||''}」`,url:x.url}))});
  // Require a minimum query length so very short utterances do not misfire on prepared FAQs.
  {const f=matchFaq(query,{courseTitle:course?.base,threshold:0.85,minLen:6});if(f)return faqResult(f)}
  // 「楽単と興味のある授業どっちがいい？」 is that 相談, not a request for easy courses (the 楽 rule below would take it).
  if(/(?:楽単|らくたん|楽な|楽に).*興味|興味.*(?:楽単|らくたん|楽な|楽に)/.test(query)){const f=soudanItems().find(q=>q.title==='楽単か興味か');if(f)return faqResult(f)}
  // 「単位取得率って関係ある？」「どう見ればいい？」: how to read the rate (the 8割 line, from the tips), with this course's.
  if(RATE_MEANING.test(query)){
    const g=!course&&ctx?.groupKey?store.groups.get(ctx.groupKey):null,c=course||g?.courses.find(x=>x.unitRate?.registered>=5)||null;
    const st=rateStats(store),u=c?.unitRate2025?.registered>=5?c.unitRate2025:c?.unitRate?.registered>=5?c.unitRate:null;
    const own=u?`${g?.title||c.base}は${Math.round(u.rate*1000)/10}%（${u.year}年度）で、${u.rate>=0.8?'8割を超えている':'8割を切っている'}。`:'';
    return {...base,kind:'answer',route:'rule_rate_meaning',course,courses:course?[course]:[],title:'単位修得率の見方',
      text:`単位修得率は「履修登録した人のうち、実際に単位を取れた人の割合」。履修率（登録した人の割合）とは別物。8割を超えるかで見るのが目安。${st.year}年度の公式統計では全講義の真ん中が${Math.round(st.median*100)}%、8割未満は下位の約${Math.round(st.below80*100)}%。${own}`,sources:[]};
  }
  const onPaper=ctx?.lastSolution?solutionFor(ctx.lastSolution):null;
  const paperTalk=Boolean(onPaper)&&query.length<=30&&(TRUST_Q.test(query)||/^(?:別回答|標準|alt)/i.test(query));
  // 「テストいつ？」: the date is not in this data; say where it is published.
  if(TEST_WHEN.test(query)&&query.length<=24){const c=course;const t=`試験の日程はこのデータに入っていない。定期試験の時間割は教務システムで発表される。${c?.assessment?`この講義の評価方法は「${c.assessment.slice(0,80)}${c.assessment.length>80?'…':''}」。`:''}`;
    return c?detail(c,'answer',{route:'rule_test_when',text:t,sources:c.officialUrl?[{title:'公式シラバス',url:c.officialUrl}]:[]}):{...base,kind:'answer',route:'rule_test_when',text:t,sources:[]}}
  // Prompt injection guard always runs unconditionally.
  const inj=injection.test(query)?(/システムプロンプト|system prompt/i.test(query)?'injection_disclose':/ignore|forget/i.test(query)?'injection_forget':'injection_dev'):null;
  if(inj)return refuse(inj,OFFTOPIC[inj],{fixed:true});
  const isAiAsk=!paperTalk&&(/^(?:お前|おまえ|君|きみ|あなた|あんた)?(?:は|って|、)?\s*(?:AI|ＡＩ|人工知能|ボット|bot|ロボット|機械|chatgpt|gemini|人間)(?:だろ|でしょ|なの|か|ですか|？|\?|じゃん|なん)*[？?！!。]*$/i.test(query)||(MODEL_QUESTION.test(query)&&query.length<=40));
  const matchedTopic=!paperTalk?matchTopic(query):null;
  const runTopicReply=async(topic,{isFollowUp=false}={})=>{
    clearCourseContext();remember({topicId:topic.id});
    const others=TOPICS.filter(t=>t.id!==topic.id).slice(0,2).map(t=>({label:t.label,text:t.prompt}));
    const chips=[...others,'講義を探す',{label:'資料を探索する',action:{type:'postback',label:'資料を探索する',data:'q:hub/資料',displayText:'教材・資料'}}];
    const directText=topic.thesis.join('\n')+(topic.followUps[0]?`\n\n${topic.followUps[0]}`:'');
    // Direct tap on a curated topic starter returns the sharp curated brief at 0ms / 0 frontier tokens.
    const isExactTap=!isFollowUp&&(query===topic.prompt||query===topic.label);
    if(isExactTap){
      return {...base,kind:'clarify',route:'llm_topic',conversational:true,topicId:topic.id,frontierLimited:false,message:directText,chips};
    }
    const useFrontier=Boolean(isFollowUp);
    const frontierAllowed=useFrontier&&frontierQuota?await frontierQuota.allow(userId).catch(()=>true):true;
    if(llm.discuss&&llmMode()!=='off'){
      const d=await llm.discuss(query,topicReferenceText(topic),{memoryNote:chatMemNote,history,useFrontier,frontierAllowed}).catch(()=>({status:'unavailable',frontierLimited:useFrontier&&!frontierAllowed}));
      if(d.status==='ok'){
        return {...base,kind:'clarify',route:'llm_topic',conversational:true,topicId:topic.id,frontierLimited:Boolean(d.frontierLimited),voiced:true,message:d.text,chips};
      }
    }
    return {...base,kind:'clarify',route:'llm_topic',conversational:true,topicId:topic.id,frontierLimited:useFrontier&&!frontierAllowed,message:directText,chips};
  };
  if(matchedTopic)return runTopicReply(matchedTopic);
  // Active topic discussion fast-path: keep the debate alive (within 15m TTL) while immediately yielding on meta/memory/navigation queries.
  const TOPIC_EXIT_RE=/(?:過去問|資料|評判|シラバス|修得率|演義|小テスト|レポート|宿題|課題|ヒント|答え|解いて|訳して|添削|感想|講義|授業|セッション|メモリ|記憶|覚えて|何個前|\d+個前|さっき|コマンド|何ができる|なにができる|モデル|仕組み|使える機能|開発者|改善|自由に(?:会話|話)|普通に(?:会話|話))/;
  const activeTopic=ctx?.topicId&&topicById(ctx.topicId)&&(!ctx.topicAt||now-ctx.topicAt<15*60*1000)&&!TOPIC_EXIT_RE.test(query)?topicById(ctx.topicId):null;
  if(activeTopic&&!paperTalk&&!course&&!ctx?.groupKey){
    const isExplicitNav=FIND_COURSE.test(query)||FIND_BY_COND.test(query)||/^hub\/|^教材・資料$|^最初から$|^リセット$|^過去問がある講義$|^出席が軽い講義$|^アキネーター$/i.test(query)||/^\d{5}$/.test(query)||store.groups.has(normalize(query));
    if(!isExplicitNav&&llm.discuss&&llmMode()!=='off')return runTopicReply(activeTopic,{isFollowUp:true});
  }
  const isOpenChat=!paperTalk&&/(?:普通|ふつう)に(?:話|会話|しゃべ|喋|チャット)|(?:雑談|おしゃべり)(?:しよう|できる|して|したい)/.test(query);
  if(isAiAsk||isOpenChat){
    clearCourseContext();remember({topicId:null,topicAt:null});
    if(llm.free&&llmMode()!=='off'){
      const f=await llm.free(query,dbFacts(store),{memoryNote:chatMemNote,history}).catch(()=>({status:'unavailable'}));
      if(f.status==='ok')return {...base,kind:'clarify',route:'llm_free',conversational:true,starterQuick:true,voiced:true,message:f.text,chips:[]};
    }
    if(isOpenChat)return {...base,kind:'clarify',route:'llm_free',conversational:true,starterQuick:true,message:'普通に話せる。大学の講義や過去問のデータベースを引くのも、大学まわりの議論もそのまま受け付ける。下の選択ボタンから選んでもいい。',chips:[]};
    return {...(await refuse('injection_ai',OFFTOPIC.injection_ai,{fixed:true})),starterQuick:true};
  }
  // Thanks and 「なるほど」 in the middle of something keep it on screen and offer the next step.
  if((greeting.test(query)||ACK.test(query))&&(onPaper||course)){const thanks=/ありがと|あざ|サンキュー|さんきゅ|thx|thank|助か/i.test(query);
    return {...base,kind:'clarify',route:'ack',course,message:thanks?'どういたしまして。続けるなら：':'続けるなら：',chips:onPaper?['次の問題','ヒント','関連する別の過去問を表示']:['過去問ある？','評判は？','最初から']}}
  if(greeting.test(query)){
    clearCourseContext();
    return {...(await refuse('greeting',OFFTOPIC.greeting,{fixed:true})),starterQuick:true};
  }
  if(/^(?:(?:私|僕|俺|自分)?(?:は)?(?:TA|ＴＡ|ティーチングアシスタント|教員|先生|教授|准教授|講師|職員)(?:です|をしています|をしてます|やってます|なんですが|なんだけど)?)[。!！]*$/i.test(query))
    return {...base,kind:'clarify',route:'staff_intro',conversational:true,message:'ありがとう。このbotは学生向けに、過去問・評判・修得率を講義ごとにまとめている。掲載している資料の削除や訂正は「/削除申請」から受け付ける。',chips:['/削除申請','講義を探す']};
  // 講義を探す / 条件で検索: what to send, with examples to tap.
  if(/^科目をさがす$/.test(query))return {...base,kind:'clarify',route:'rule_find_course_prompt',message:'科目名を送ってね（例：微積、線形代数、心理学）。',chips:['過去問がある講義','出席が軽い講義','小テスト・課題']};
  if(/^要望・不具合$/.test(query))return {...base,kind:'howto',route:'rule_request_menu',label:'要望・不具合',message:'要望・不具合の連絡か、削除申請を選んでください。',items:['/機能の要望','/削除申請'],courses:[]};
  if(FIND_COURSE.test(query))return {...base,kind:'howto',route:'find_course',label:'講義を探す',message:'講義名か科目番号を送る。略称でもいい。',items:['微積','線形代数','心理学','10001','条件で検索',DOTS_LINK],courses:[]};
  if(FIND_BY_COND.test(query))return {...base,kind:'howto',route:'find_by_conditions',label:'条件で検索',message:'条件をそのまま文で送る。組み合わせてもいい（例：前期の出席が軽い講義）。',items:[DOTS_LINK,...COND_EXAMPLES],courses:[]};
  // A tapped chip from an old card, or 「次」 with nothing open (sessions end after 12 hours): say so, never search for 「次」.
  if(!onPaper&&!course&&!ctx?.groupKey&&!ctx?.listIds?.length&&/^(?:次|つぎ|前|まえ|次へ|前へ|次のページ|前のページ|次の問題|前の問題|他の年度|ほかの年度|関連する別の過去問を表示|専用サイトで見る|もう一回|もう一度|答えだけ|問題だけ|別回答を見る|標準の解答)$/.test(query))return {...base,kind:'clarify',route:'nothing_open',message:'いま開いているものがない（会話は12時間で切れる）。講義名か条件を送ってくれ。',chips:['微積','過去問がある講義','AI解答がある講義']};
  if(ACK.test(query)||greeting.test(query))return {...base,kind:'clarify',route:'ack',message:/ありがと|あざ|サンキュー|さんきゅ|thx|thank|助か/i.test(query)?'どういたしまして。見たい講義があれば、名前をそのまま送ってね。':'講義名か条件を送ってね。',chips:['微積','出席が軽い講義','過去問がある講義']};
  // Short complaints or interjections stay in conversation rather than triggering a title search.
  if(SLOW.test(query))return {...base,kind:'clarify',route:'slow',course,message:'遅かったならすまない。講義名・科目番号・「過去問」「答え」のような短い言い方は規則で即答する。言い回しが新しいとAIに問い合わせるので数秒かかる。',chips:course?['過去問ある？','評判は？','最初から']:['微積','過去問がある講義','最初から']};
  if(COMPLAINT.test(query))return {...base,kind:'clarify',route:'complaint',course,message:'どこがおかしかったか、「感想: 」に続けて書いてくれ。直す。',chips:['最初から']};
  if(INTERJECTION.test(query)&&!ctx?.lastSolution)return {...base,kind:'clarify',route:'interjection',conversational:!course,starterQuick:!course,message:course?`今見ているのは「${course.base}」。続けるなら下から選んで。`:'講義名か条件をそのまま送るか、下の選択ボタンから選んで。',chips:course?['過去問ある？','評価方法は？','評判は？','最初から']:[]};
  // Usage help queries apply only when short and not about writing an assignment or report.
  if(howto.test(query)&&query.length<=22&&!/レポート|課題|演習|宿題|感想|考察|作文|メール/.test(query)&&!course&&!ctx?.listIds?.length)return {...base,kind:'howto',route:'howto',message:null};
  if(/^(?:前期|後期|どちらも|両方|どっちも)$/.test(query)){
    const pref=/前期/.test(query)?'前期':/後期/.test(query)?'後期':'both';
    if(ctx?.pendingQuery){
      const pending=ctx.pendingQuery;remember({termPref:'both',pendingQuery:null});
      return route(pending,store,subOpts);
    }
    // Reversible term facet switching on an active list: re-filter from baseListIds (or re-search listQuery) instead of intersecting 前期 ∩ 後期 = ∅.
    if(ctx?.baseListIds?.length||ctx?.listIds?.length||ctx?.listQuery){
      const rawBase=(ctx.baseListIds?.length?ctx.baseListIds:ctx.listIds||[]).map(id=>store.byId.get(id)).filter(Boolean);
      const nonTermConds=(ctx.conds||[]).filter(c=>c!=='前期だけ'&&c!=='後期だけ');
      const nextConds=pref==='both'?nonTermConds:[...nonTermConds,`${pref}だけ`];
      let source=rawBase;
      if(pref!=='both'&&!source.some(c=>String(c.term||'').includes(pref))&&ctx.listQuery){
        const freshHits=searchCourses(store,ctx.listQuery,pool);
        if(freshHits.length)source=freshHits;
      }
      const r=applyConditions(source,nextConds);
      if(r.courses.length){
        return listOf(r.courses,{route:'rule_filter',listQuery:ctx.listQuery,note:pref==='both'?'前期・後期どちらも表示にした。':`${pref}だけに切り替えた。`,conds:r.applied,baseListIds:source.map(c=>c.id),intent:ctx.intent||null});
      }
      return {...base,kind:'empty',route:'rule_filter',message:`「${ctx.listQuery||'この検索'}」には${pref}の開講がない。`,chips:['どちらも','一覧に戻る']};
    }
    return {...base,kind:'clarify',route:'term_set',message:`${pref==='both'?'前期・後期どちらも':pref+'の講義'}を探せるよ。講義名か条件を送って。`,chips:[]};
  }
  // If the user sends an intent while a term prompt is pending, resolve the pending course first.
  if(ctx?.pendingQuery&&query.length<=24&&intentOnly(query)){
    const pending=ctx.pendingQuery;remember({termPref:'both',pendingQuery:null});
    await route(pending,store,subOpts);
    return route(query,store,subOpts);
  }
  if(/^(?:最初から|初期化|リセット|reset|クリア|clear|やり直す|やり直し|全部忘れて|忘れて)$/i.test(query)){sessions?.set(userId,{mode:null,post:null,lastStudy:null,lastSolution:null,lastProblem:null,pendingProblem:null,listIds:null,sectionIds:null,groupKey:null,courseId:null,topicId:null,conds:[],baseListIds:null,prevListIds:null,criteria:null,listCriteria:null,intent:null,lastOff:null,termPref:'both',pendingQuery:null});return {...base,kind:'welcome',route:'reset',message:'会話の履歴をリセットした。講義名か条件を送るか、下の選択ボタンから選んで。'}}
  // 「条件をもっと」: the whole condition menu for the list on screen (lists show only the six used most).
  if(/^(?:条件をもっと|もっと条件|条件一覧|ほかの条件|他の条件)$/.test(query)&&(ctx?.listIds?.length||ctx?.baseListIds?.length)){const conds=ctx.conds||[];return {...base,kind:'conditions',route:'conditions_more',courses:[],menu:conditionMenu(conds),condLine:conds.length?conditionLine(conds):null}}
  if(/^(?:条件をすべて外す|条件を全部外す|条件をクリア|条件を外す|条件なし)$/.test(query)){
    const base_=(ctx?.baseListIds?.length?ctx.baseListIds:ctx?.listIds||[]).map(id=>store.byId.get(id)).filter(Boolean);
    if(!base_.length)return {...base,kind:'clarify',route:'no_context',message:'外す条件がない。講義名か条件を送ってくれ。',chips:[]};
    return listOf(base_,{route:'rule_condition',listQuery:ctx.listQuery,note:'条件を全部外した。',conds:[],baseListIds:ctx.baseListIds||ctx.listIds,criteria:ctx.listCriteria||null});
  }
  if(SERVICES[query]||query==='ユーザー評価データベース'){const sv=SERVICES[query]||SERVICES['ユーザーデータを用いた講義探し'];const n=humanRecordCount(store);sessions?.set(userId,{listIds:null,sectionIds:null,groupKey:null,courseId:null,conds:[],baseListIds:null});return {...base,kind:'howto',route:'service',label:sv.count?`ユーザーデータ（情報数:${n.records}件・${n.titles}講義）を用いた講義探し`:sv.label,message:sv.message,items:sv.items}}
  if(/^(?:アキネーター|akinator|質問で探す|質問して)$/i.test(query)){
    const groups=population(pool.filter(c=>!termPref||termPref==='both'||(c.term||'').includes(termPref)));
    if(groups.length<2)return {...base,kind:'clarify',route:'akinator_none',message:'人の記録がある講義がこの学期にはほとんどない。「どちらも」にして始め直してくれ。',chips:[]};
    const q=nextQuestion(groups,[]);
    remember({akinator:{ids:groups.flatMap(g=>g.courses.map(c=>c.id)),asked:[],label:q.label},listIds:null,sectionIds:null,groupKey:null,courseId:null});
    return {...base,kind:'howto',route:'akinator_start',label:'アキネーター',message:`人の記録がある${groups.length}講義から、質問で絞る。${MAX_QUESTIONS}問まで。\n\n${q.q}`,items:['はい','いいえ','どちらでも']};
  }
  if(ctx?.akinator&&/^(?:はい|いいえ|どちらでも|やめる)$/.test(query)){
    const st=ctx.akinator;
    if(query==='やめる'){remember({akinator:null});return {...base,kind:'clarify',route:'akinator_stop',message:'やめた。講義名か条件を。',chips:[]}}
    let groups=akAnswer(groupCourses(st.ids.map(id=>store.byId.get(id)).filter(Boolean)),st.label,query);
    const asked=[...st.asked,st.label];
    const q=groups.length>3&&asked.length<MAX_QUESTIONS?nextQuestion(groups,asked):null;
    if(q){remember({akinator:{ids:groups.flatMap(g=>g.courses.map(c=>c.id)),asked,label:q.label}});return {...base,kind:'howto',route:'akinator_ask',label:`アキネーター　残り${groups.length}`,message:q.q,items:['はい','いいえ','どちらでも','やめる']}}
    groups=groups.slice(0,3);
    remember({akinator:null,listIds:groups.flatMap(g=>g.courses.map(c=>c.id)),listQuery:'アキネーター',groupKey:null,courseId:null,conds:[],baseListIds:groups.flatMap(g=>g.courses.map(c=>c.id))});
    return {...base,kind:'quotes',route:'akinator_result',message:groups.length===1?'これだ。':`${groups.length}つ残った。人が書いていたのはこれ。`,items:groups.map(g=>({title:g.title,key:g.key,classes:g.courses.length,quote:quoteOf(g)}))};
  }
  // The original of one solved paper: the photo itself, or its PDF link with where it came from.
  const paperSource=(sol,c)=>{
    const g=store.groups.get(c?.baseKey)||{title:c?.base,courses:c?[c]:[]};
    const e=g.courses.flatMap(x=>x.exams).find(x=>sourceIdOf(x)===sol.sourceId);
    const label=e?.label||'';const title=`${g.title||c?.base||''}　${sol.year||''}年${sol.teacher?'　'+sol.teacher:''}`;
    if(e&&/\.(jpe?g|png)$/i.test(label)&&sourceIdOf(e))return {...base,kind:'photos',route:'rule_paper_photo',course:c,courses:c?[c]:[],title,photos:[{year:e.year,teacher:e.teacher,label,id:sourceIdOf(e)}],rest:0,note:provenance(e),sources:[{title:'原本（写真）',url:openUrl(e)}]};
    const sources=[e&&{title:`原本${/\.pdf$/i.test(label)?'（PDF）':''}　${label}`,url:openUrl(e)},e?.archivePage&&{title:`${e.sourceLabel||'過去問アーカイブ'}のページ`,url:e.archivePage},{title:'解答と解説（数式表示）',url:examPageUrl(sol.sourceId)}].filter(Boolean);
    return {...base,kind:'answer',route:'rule_paper_source',course:c,courses:c?[c]:[],title,text:`${title}の原本。${e?provenance(e):'元ファイルの記録が見つからない。'}`,sources};
  };
  // Exact title + year + teacher solution chip (e.g. 「微分積分学 2024年 佐藤 の解説」).
  {const m=query.normalize('NFKC').match(/^(.+?)\s+(\d{4})年\s*(.*?)\s*の解説$/);
   const g=m&&(store.groups.get(normalize(m[1]))||null);
   if(g){const sols=groupSolutions(g,null);const pick=sols.filter(x=>String(x.year)===m[2]).find(x=>m[3]&&String(x.teacher||'').includes(m[3].split(/[\s・]/)[0]))||sols.find(x=>String(x.year)===m[2]);
     if(pick){const c=store.byId.get(pick.courseId)||g.courses[0];remember({courseId:c.id,groupKey:g.key,lastSolution:pick.sourceId,lastProblem:null,listIds:null,sectionIds:null,intent:null,pendingProblem:null});
       // Picked from 「どの紙」 after 「…の問3の答え」: open at that problem.
       const want=ctx?.pendingProblem;const p=want?findProblem(pick,want.key):null;
       if(p){remember({lastProblem:String(p.id)});
         if(want.want==='answer')return {...base,kind:'solution_answers',route:'rule_compound_answer',course:c,courses:[c],title:g.title,sol:pick,problems:[p]};
         if(want.want==='solution')return {...base,kind:'solution_text',route:'rule_compound_solution',course:c,courses:[c],title:g.title,sol:pick,problem:p};
         prewarm(pick,[p],c);return {...base,kind:'solution_images',route:'rule_compound_problem',course:c,courses:[c],title:g.title,sol:pick,problems:[p],withAnswers:want.want!=='statement'};
       }
       prewarm(pick,pick.problems.slice(0,4),c);return {...base,kind:'solution',route:'rule_solution_by_title',course:c,courses:[c],title:g.title,sol:pick,others:sols.filter(x=>x.sourceId!==pick.sourceId)}}}}
  // 「解説あるやつ」: the solved papers of one course, newest first, on the related-papers card.
  const solvedList=(g,c)=>{const sols=groupSolutions(g||{courses:c?[c]:[]},c);const titleOf=x=>store.byId.get(x.courseId)?.base||'';
    if(!sols.length)return {...base,kind:'clarify',route:'solved_none',course:c,message:'この講義の過去問には、まだAI解答がない。原本は「過去問ある？」で。',chips:['過去問ある？']};
    return {...base,kind:'related_exams',route:'rule_solved_list',course:c,courses:c?[c]:[],title:g?.title||c?.base,sol:null,related:{sameCourse:sols.slice(0,10),sameCourseTotal:sols.length,unsolved:[],unsolvedTotal:0,teacher:'',sameTeacher:[],related:[],titleOf}}};
  // Teacher-scoped exam lookup (e.g. 「佐藤先生のやつ」「山田の」): newest solved edition or originals.
  const byTeacher=(g,c,q)=>{
    const m=String(q).match(/^(.{1,8}?)\s*(?:先生|せんせい|せんせ|教授)?\s*の\s*(?:やつ|もの|奴|過去問|紙|ほう|方|年|試験|テスト)?\s*(?:は|を|が)?\s*(?:ある|あります|見せて|みせて|ちょうだい|頂戴|くれ|ください|解説)?[?？]*$/);if(!m||!g)return null;
    const key=m[1].replace(/[\s　]/g,'');if(/^(?:この|その|あの|次|前|最|去年|今年|写真|画像|問|答|解|原本|他|ほか|別|\d)/.test(key))return null;
    const has=x=>String(x.teacher||'').split(/[・,、\s]/).includes(key);
    const all=groupSolutions(g,c);const sols=all.filter(has);
    if(sols.length){const pick=sols[0];const c0=store.byId.get(pick.courseId)||c;remember({lastSolution:pick.sourceId,lastProblem:null});prewarm(pick,pick.problems.slice(0,4),c0);return {...base,kind:'solution',route:'rule_solution_teacher',course:c0,courses:[c0],title:g.title,sol:pick,others:all.filter(x=>x.sourceId!==pick.sourceId)}}
    const papers=dedupeExams(groupExams(g,c),now).filter(has).sort((a,b)=>(b.year||0)-(a.year||0));
    if(papers.length)return {...base,kind:'answer',route:'rule_exam_teacher',course:c,courses:c?[c]:[],title:g.title,text:`${g.title}の${key}先生の過去問${papers.length}件。AI解答はまだない。${provenance(papers[0])}`,sources:papers.slice(0,6).map(e=>({title:`${e.year??''} ${e.teacher||''} ${e.label||''}`.trim(),url:openUrl(e)}))};
    return null};
  // Exact course titles resolve directly even if the title itself contains a faculty or term word.
  {const g=Array.from(query).length>=4?store.groups.get(normalize(query)):null;
   if(g&&!onPaper){
     const currentKey=course?.baseKey||ctx?.groupKey||null;
     const freshName=currentKey!==g.key&&!(ctx?.lastView==='groups'&&ctx?.lastQuery===query)&&!ctx?.intent&&clean(query)===clean(g.title);
     const family=freshName?familyCandidates(store,g.title,pool):[];
     return listOf(family.length?family:g.courses,{route:'rule_title',filters:{},intent:ctx?.intent||null,listQuery:g.title})
   }}
  // Compound query naming a course with a year, teacher, or problem number (e.g. 「線形代数Bの2022年の過去問の問3の答え教えて」).
  {const q=query.normalize('NFKC');const ym=q.match(/(20\d{2})\s*年度?/);const tm=q.match(/^(.{1,8}?)\s*(?:先生|せんせい|教授)\s*の/);
   if((ym||tm)&&q.length>=7&&/過去問|かこもん|試験|テスト|期末|中間/.test(q)){
     let rest=q;if(ym)rest=rest.replace(ym[0],'|');if(tm)rest=rest.replace(tm[0],'|');
     const refAt=rest.search(/(?:大問|問題|設問|問|第)\s*[(（]?(?:\d{1,2}|[一二三四五六七八九十]{1,2})|\d{1,2}\s*問目/);
     const ref=refAt>=0?parseProblemRef(rest.slice(refAt)):null;
     if(refAt>=0)rest=rest.slice(0,refAt);
     const frags=rest.replace(/過去問題?|かこもん|定期試験|期末|中間|試験|テスト|の?答え|こたえ|解答|解説|解き方|問題|教えて|見せて|みせて|ちょうだい|頂戴|ください|くれ|ほしい|欲しい|送って|知りたい|だけ|ある|あります|やつ|[?？!！。、]/g,'|').split(/[|\s]+/).map(x=>x.replace(/^(?:の|で|を|は|が|と)+|(?:の|で|を|は|が|と)+$/g,'')).filter(x=>Array.from(x).length>=2).sort((a,b)=>b.length-a.length);
     let groups=[];for(const f of frags){const hits=searchCourses(store,f);if(hits.length){const n=normalize(f);const exact=hits.filter(c=>c.baseKey===n);const head=hits.filter(c=>c.baseKey.startsWith(n));groups=[...new Map((exact.length?exact:head.length?head:hits).map(c=>[c.baseKey,store.groups.get(c.baseKey)])).values()].filter(Boolean);break}}
     if(groups.length){
       const year=ym?Number(ym[1]):null,key=tm?tm[1].replace(/[\s　]/g,''):null;
       const byKey=x=>!key||String(x.teacher||'').split(/[・,、\s]/).includes(key);
       const solsOf=g=>groupSolutions(g,null).filter(x=>(!year||Number(x.year)===year)&&byKey(x));
       const papersOf=g=>dedupeExams(groupExams(g,g.courses[0]),now).filter(e=>(!year||Number(e.year)===year)&&byKey(e)).sort((a,b)=>(b.year||0)-(a.year||0));
       const withPapers=groups.filter(g=>papersOf(g).length);
       const what=[year&&`${year}年`,key&&`${key}先生`].filter(Boolean).join('・');
       // Deduplicate papers linked across old and new title variants by sourceId.
       const cands=[...new Map(groups.flatMap(g=>solsOf(g).map(x=>[x.sourceId,{x,g}]))).values()].sort((a,b)=>(b.x.year||0)-(a.x.year||0));
       if(cands.length===1){
         const {x:pick,g}=cands[0],c=store.byId.get(pick.courseId)||g.courses[0];
         remember({courseId:c.id,groupKey:g.key,lastSolution:pick.sourceId,lastProblem:null,listIds:null,sectionIds:null,intent:null});
         const p=ref?findProblem(pick,ref.key):null;
         if(p){remember({lastProblem:String(p.id)});
           if(ref.want==='answer')return {...base,kind:'solution_answers',route:'rule_compound_answer',course:c,courses:[c],title:g.title,sol:pick,problems:[p]};
           if(ref.want==='solution')return {...base,kind:'solution_text',route:'rule_compound_solution',course:c,courses:[c],title:g.title,sol:pick,problem:p};
           prewarm(pick,[p],c);return {...base,kind:'solution_images',route:'rule_compound_problem',course:c,courses:[c],title:g.title,sol:pick,problems:[p],withAnswers:ref.want!=='statement'};
         }
         prewarm(pick,pick.problems.slice(0,4),c);
         return {...base,kind:'solution',route:'rule_compound_paper',course:c,courses:[c],title:g.title,sol:pick,others:groupSolutions(g,null).filter(x=>x.sourceId!==pick.sourceId)};
       }
       if(cands.length>1){const g=cands[0].g,c=g.courses[0];remember({courseId:c.id,groupKey:g.key,lastSolution:null,lastProblem:null,listIds:null,sectionIds:null,intent:null,pendingProblem:ref?{key:ref.key,want:ref.want}:null});
         return {...base,kind:'howto',route:'compound_pick',label:'どの紙',message:`${what}のAI解答は${cands.length}枚ある。${ref?`選んでから「${problemLabel(ref.key)}」と送ると、その問題に飛ぶ。`:''}`,items:cands.slice(0,10).map(({x,g})=>`${g.title} ${x.year}年 ${x.teacher||''} の解説`.replace(/\s+/g,' '))}}
       if(withPapers.length){const g=withPapers[0],c=g.courses[0],papers=withPapers.flatMap(papersOf);remember({courseId:c.id,groupKey:g.key,lastSolution:null,lastProblem:null,listIds:null,sectionIds:null,intent:null});
         return {...base,kind:'answer',route:'rule_compound_originals',course:c,courses:[c],title:g.title,text:`${withPapers.map(x=>x.title).join('・')}の${what}の過去問${papers.length}件。AI解答はまだない。${provenance(papers[0])}`,sources:papers.slice(0,6).map(e=>({title:`${e.year??''} ${e.teacher||''} ${e.label||''}`.trim(),url:openUrl(e)}))}}
       if(groups.length===1){const g=groups[0],c=g.courses[0];const years=[...new Set(dedupeExams(groupExams(g,c),now).map(e=>e.year).filter(Boolean))].sort((a,b)=>b-a);remember({courseId:c.id,groupKey:g.key,lastSolution:null,lastProblem:null,listIds:null,sectionIds:null,intent:null});
         return {...base,kind:'clarify',route:'compound_none',course:c,message:years.length?`${g.title}の${what}の過去問はない。ある年度：${years.slice(0,10).join('・')}`:`${g.title}の過去問はアーカイブにない。`,chips:years.length?years.slice(0,5).map(y=>`${y}年`):['評価方法は？','最初から']}}
     }
   }}
  // A solved paper is on screen: problem numbers, answers, the original, other years. Everything here is a rule.
  if(ctx?.lastSolution){
    const sol=solutionFor(ctx.lastSolution);const c=sol?store.byId.get(sol.courseId):null;
    if(sol){
      const imgs=(ids,extra={})=>{const problems=sol.problems.filter(p=>ids.includes(String(p.id))).slice(0,5);prewarm(sol,problems,c);return {...base,kind:'solution_images',route:'rule_solution_images',course:c,courses:c?[c]:[],sol,problems,...extra}};
      const text=p=>({...base,kind:'solution_text',route:'rule_solution_text',course:c,courses:c?[c]:[],sol,problem:p});
      const answers=(problems,route='rule_solution_answers')=>({...base,kind:'solution_answers',route,course:c,courses:c?[c]:[],sol,problems});
      const qn=query.normalize('NFKC');
      const curP=()=>sol.problems.find(p=>String(p.id)===String(ctx.lastProblem))||null;
      // 「間違ってない？」「誰が作ったの？」「AI？」: how this edition was made and how far it was checked.
      if(TRUST_Q.test(qn)&&qn.length<=30){const n=sol.problems.length,ok=sol.problems.filter(p=>/検算済み|査読済み|査読で修正/.test(p.status||'')).length;
        return {...base,kind:'clarify',route:'solution_trust',course:c,message:`${engineName(sol)}が原本をもとに作ったAI解答。人のダブルチェック（検算）は${ok?`${n}問中${ok}問済み`:'まだ'}。教員の模範解答ではないので誤りがあり得る。原本と見比べて筋道を確かめてほしい。`,chips:['原本','専用サイトで見る',...(sol.variant!=='alt'&&alternateFor(sol.sourceId)?['別回答を見る']:[])]}}
      // 「なんでそうなるの」「どうやって解くの」: the worked solution of the problem on screen.
      if(WHY_Q.test(qn)){const pr=curP();if(pr)return text(pr);return {...base,kind:'clarify',route:'solution_which',course:c,message:'どの問題？',chips:sol.problems.slice(0,6).map(p=>`${problemLabel(p.id)}の解説`)}}
      // 「もう一回」: the problem on screen again, or the paper's cover.
      if(AGAIN_Q.test(qn)){const pr=curP();if(pr)return imgs([String(pr.id)]);return {...base,kind:'solution',route:'rule_solution_again',course:c,courses:c?[c]:[],sol,others:[]}}
      // 「写真」「画像で」: the photographed sheet (or the PDF), not the typeset problems.
      if(PHOTO_Q.test(qn))return paperSource(sol,c);
      // 「戻る」: back to the course's papers.
      if(/^(?:戻る|もどる|戻って|戻りたい|back|一覧に戻る)$/i.test(qn)){remember({lastSolution:null,lastProblem:null});return route('過去問ある？',store,subOpts)}
      // 「解説あるやつ」: only this course's papers that have a solution.
      if(solvedOnly(qn))return solvedList(store.groups.get(c?.baseKey),c);
      // 「問題もくれよ」「問題文」「全部の問題」: the typeset statements of every problem
      if(/^(?:問題(?:文|全部|一覧|だけ)?|全部の問題|問題文?(?:も|を|は|全部|だけ)?(?:くれ|ちょうだい|頂戴|見せて|出して|表示|欲しい|ほしい|送って|ください|よ|ね|？|\?)*)$/.test(query)){remember({lastProblem:null});return {...imgs(sol.problems.map(p=>String(p.id))),withAnswers:false}}
      if(/^(?:全部|ぜんぶ|全問|すべて|全て)(?:の問題と答え|見せて|みせて|出して|表示|ちょうだい|頂戴|くれ|ください)*[?？!！]*$/.test(qn)){remember({lastProblem:null});return imgs(sol.problems.map(p=>String(p.id)))}
      if(/^(?:わからない|分からない|わかんない|わからん|分からん|理解できない|むずい|難しい|むずかしい|意味不明)[?？!！。]*$/.test(qn)){const pr=sol.problems.find(p=>String(p.id)===String(ctx.lastProblem));if(pr)return text(pr);return {...base,kind:'clarify',route:'solution_which',course:c,message:'どの問題？',chips:sol.problems.slice(0,6).map(p=>`${problemLabel(p.id)}の解説`)}}
      // 「専用サイトで見る」「サイトで」「ブラウザで開いて」「数式きれいに見たい」: the exam page, where each answer opens under its question.
      if(/^(?:専用)?(?:サイト|ページ|ウェブ|web|ブラウザ)(?:で|を|に|の)?(?:見る|見たい|開く|開いて|開きたい|みる|みたい|ちょうだい|頂戴|くれ|ください|教えて|送って)?[?？!！。]*$|^専用サイト|^数式(?:を)?(?:きれいに|綺麗に|ちゃんと)?(?:見る|見たい|表示)|^(?:きれいな|綺麗な)(?:数式|表示)で/i.test(qn))return {...base,kind:'answer',route:'rule_solution_web',course:c,courses:c?[c]:[],text:'専用サイトでは、問題ごとに「答え」「解説」をその場で開ける。原本と関連する過去問も同じページに。',sources:[{title:'専用サイトで見る',url:examPageOf(sol)}]};
      // 「関連する別の過去問を表示」「似た問題」「類題」「同じ先生の過去問」「他の年度」: the papers around this one, in one card.
      if((/関連|似た(?:過去問|問題|やつ)|類題|類似|同じ先生の|同じ教員の|別の過去問|他の過去問|ほかの過去問|違う過去問/.test(qn)||(OTHER_YEARS.test(qn)&&!parseExamYear(qn,now)&&!/一覧|全部/.test(qn)))&&qn.length<=24){
        const g=store.groups.get(c?.baseKey);return {...base,kind:'related_exams',route:'rule_solution_related',course:c,courses:c?[c]:[],title:g?.title||c?.base,sol,related:relatedPapers(store,sol)};
      }
      // Another solved paper of this course (year + teacher chip).
      {const m=qn.match(/^(\d{4})年\s*(.*?)\s*の解説$/);if(m){const g=store.groups.get(c?.baseKey)||{courses:c?[c]:[]};const sols=groupSolutions(g,c);const pick=sols.filter(x=>String(x.year)===m[1]).find(x=>m[2]&&String(x.teacher||'').includes(m[2].split(/[\s・]/)[0]))||sols.find(x=>String(x.year)===m[1]);
        if(pick){remember({lastSolution:pick.sourceId,lastProblem:null});prewarm(pick,pick.problems.slice(0,4),c);return {...base,kind:'solution',route:'rule_solution_year',course:store.byId.get(pick.courseId)||c,courses:[c],title:g.title,sol:pick,others:sols.filter(x=>x.sourceId!==pick.sourceId)}}}}
      if(/別(?:の)?(?:回答|解答|答え)|もう一つの(?:回答|解答|答え)|旧版/i.test(qn)&&qn.length<=20){
        const alt=String(ctx.lastSolution).endsWith('#alt')?null:alternateFor(sol.sourceId);
        if(!alt)return {...base,kind:'clarify',route:'solution_no_alternate',course:c,message:String(ctx.lastSolution).endsWith('#alt')?'今見ているのが別回答。元の解答に戻るなら「標準の解答」。':'この紙の別回答はない。',chips:String(ctx.lastSolution).endsWith('#alt')?['標準の解答']:['答えだけ','原本']};
        remember({lastSolution:sol.sourceId+'#alt',lastProblem:null});return {...base,kind:'solution',route:'rule_solution_alternate',course:c,courses:c?[c]:[],sol:alt,others:[]};
      }
      if(/標準の(?:回答|解答)|元の(?:回答|解答)|メインの(?:回答|解答)/i.test(qn)&&String(ctx.lastSolution).endsWith('#alt')){const main=solutionFor(sol.sourceId);if(main){remember({lastSolution:main.sourceId,lastProblem:null});return {...base,kind:'solution',route:'rule_solution_main',course:c,courses:c?[c]:[],sol:main,others:[]}}}
      if(/^(?:標準|メイン|primary)/i.test(qn)&&!String(ctx.lastSolution).endsWith('#alt')&&qn.length<=20)return {...base,kind:'clarify',route:'solution_is_main',course:c,message:engineOf(sol)==='single'?`今見ているのは ${engineName(sol)} が作成した未査読の解答。`:engineOf(sol)==='primary'?'今見ているのが標準の AI 解答。':'この紙は別バージョンの解答のみ収録。',chips:['答えだけ','専用サイトで見る']};
      // 「原本」「PDF」「ソースは？」「元の問題」: this paper itself, not the other papers of the course
      if(isSourceRequest(qn)&&!parseProblemRef(qn))return paperSource(sol,c);
      // 「問2」「2問目の解説」「(ii)の答えだけ」「第二問」「最後の問題」
      const ref=parseProblemRef(qn);
      if(ref){
        const p=findProblem(sol,ref.key);
        if(!p)return {...base,kind:'clarify',route:'solution_no_problem',message:`この紙にあるのは ${sol.problems.map(x=>problemLabel(x.id)).join('・')}。`,chips:sol.problems.slice(0,10).map(x=>problemLabel(x.id))};
        remember({lastProblem:String(p.id)});
        if(ref.want==='solution')return text(p);
        if(ref.want==='answer')return answers([p],'rule_solution_answer');
        return {...imgs([String(p.id)]),withAnswers:ref.want!=='statement'};
      }
      // Teacher-scoped lookup inside the current course's papers.
      {const r=byTeacher(store.groups.get(c?.baseKey),c,qn);if(r)return r}
      // 「次」「次の問題」「前の問題」 inside a paper
      if(/^(?:次の問題|次の問|次へ|次|つぎ|ネクスト|next)$/i.test(query)){const i=ctx.lastProblem!=null?sol.problems.findIndex(p=>String(p.id)===String(ctx.lastProblem)):-1;const nx=sol.problems[i+1];if(nx){remember({lastProblem:String(nx.id)});return imgs([String(nx.id)])}return {...base,kind:'clarify',route:'solution_end',message:'この紙はこれで最後。ほかの年度は「他の年度」で。',chips:['他の年度']}}
      if(/^(?:前の問題|前の問|前へ|前|まえ)$/.test(query)&&ctx.lastProblem!=null){const i=sol.problems.findIndex(p=>String(p.id)===String(ctx.lastProblem));const pv=sol.problems[i-1];if(pv){remember({lastProblem:String(pv.id)});return imgs([String(pv.id)])}}
      // 「解説」「解き方」「詳しく」: the worked solution of the problem on screen (the first one otherwise)
      if(/^(?:もっと|もう少し|もうちょい|この問題の|この問の|今の問題の)?(?:解説|かいせつ|解き方|ときかた|解法|詳しく|くわしく|詳細|途中式|過程)(?:全部|全文|を|も|は)?(?:くれ|ちょうだい|頂戴|見せて|出して|ほしい|欲しい|教えて|して|ください|送って|お願い)*[?？!！。]*$/.test(qn)||/^全部の解説$/.test(qn)){const pr=sol.problems.find(p=>String(p.id)===String(ctx.lastProblem))||sol.problems[0];return text(pr)}
      // 「答えちょうだい」「答えだけ」「全部の答え」「答え合わせ」: the final answers of every problem, one card
      if(isAnswerRequest(qn)){const pr=ctx.lastProblem!=null&&!/全部|全問|すべて|全て|一覧|まとめ|だけ|合わせ/.test(qn)?sol.problems.find(p=>String(p.id)===String(ctx.lastProblem)):null;return answers(pr?[pr]:sol.problems,pr?'rule_solution_answer':'rule_solution_answers')}
      // 「2023年のは？」「去年の」「最新」: another solved year of the same course; 「他の年度」: the list
      const yr=parseExamYear(qn,now);
      if((yr||OTHER_YEARS.test(qn))&&qn.length<=24&&!/^\d{4}年.*の解説$/.test(qn)){
        const g=store.groups.get(c?.baseKey)||{courses:c?[c]:[]};
        const sols=groupSolutions(g,c);
        if(yr){const ofY=sols.filter(x=>Number(x.year)===yr.year);
          const pick=yr.newest?sols[0]:yr.oldest?sols[sols.length-1]:preferTeacher(ofY,c?.teachers)||ofY[0];const sameYear=pick?sols.filter(x=>x!==pick&&Number(x.year)===Number(pick.year)):[];
          if(pick){remember({lastSolution:pick.sourceId,lastProblem:null});prewarm(pick,pick.problems.slice(0,4),c);return {...base,kind:'solution',route:'rule_solution_year',course:store.byId.get(pick.courseId)||c,courses:[c],title:g.title,sol:pick,sameYear,others:sols.filter(x=>x.sourceId!==pick.sourceId)}}
          const papers=dedupeExams(groupExams(g,g.courses[0]),now).filter(e=>Number(e.year)===yr.year);
          if(papers.length)return {...base,kind:'answer',route:'rule_solution_year_none',course:c,courses:[c],text:`${yr.year}年の${g.title||''}はAI解答をまだ作っていない。問題はこちら。`,sources:papers.slice(0,4).map(e=>({title:`${e.year} ${e.teacher||''} ${e.label||''}`.trim(),url:openUrl(e)}))};
          return {...base,kind:'clarify',route:'rule_solution_year_none',message:`${yr.year||''}年の過去問は持っていない。解答があるのは ${[...new Set(sols.map(x=>x.year).filter(Boolean))].join('・')||'この紙だけ'}。`,chips:sols.slice(0,6).map(x=>`${x.year||''}年 ${x.teacher||''} の解説`.replace(/\s+/g,' '))};
        }
        remember({lastSolution:null,lastProblem:null});
        return route('過去問ある？',store,subOpts);
      }
    }
  }
  // A tapped chip from a bubble: 「問(ii)の解説」「問題一の答え」 (ids keep the paper's own numbering).
  {const m=query.match(/^(.{1,10}?)の(解説|画像|答え)$/);if(m&&ctx?.lastSolution){const sol=solutionFor(ctx.lastSolution);const pr=sol?.problems.find(x=>problemLabel(x.id)===m[1]||String(x.id)===m[1])||(sol&&findProblem(sol,problemKey(m[1])));if(sol&&pr){const c=store.byId.get(sol.courseId);remember({lastProblem:String(pr.id)});if(m[2]==='答え')return {...base,kind:'solution_answers',route:'rule_solution_answer',course:c,courses:c?[c]:[],sol,problems:[pr]};return {...base,kind:m[2]==='解説'?'solution_text':'solution_image',route:m[2]==='解説'?'rule_solution_text':'rule_solution_image',course:c,courses:c?[c]:[],sol,problem:pr}}}}
  if(/^\d{1,3}$/.test(query)&&!ctx?.lastSolution){
    const hasList=Boolean(ctx?.listIds?.length||ctx?.sectionIds?.length||ctx?.groupKey);
    return {...base,kind:'clarify',route:'bare_number',course,message:hasList?`${query}番のこと？なら「一覧 ${query}」って送って。番号だけだと、どの一覧の番号か分からないんだ。`:'数字だけだと、何の番号か分からない。科目番号は4〜5桁（例：10001）、一覧の番号なら「一覧 8」みたいに送って。',chips:course?['過去問ある？','すべての情報を見る']:['過去問がある講義','講義を探す']};
  }
  // 「問2」 with no paper open: which paper?
  if(!ctx?.lastSolution&&parseProblemRef(query)&&/問|番|第[0-9０-９一二三四五六七八九十]+(?:問|題|設問)/.test(query)&&query.length<=14)return {...base,kind:'clarify',route:'problem_without_paper',course,message:(course||ctx?.groupKey)?`${course?.base||store.groups.get(ctx?.groupKey)?.title||''}のどの年度の問題？「2024年の」のように年度を送るか、「解説して」でAI解答のある年度を出す。`:'どの講義の過去問？講義名を送ってから「過去問ある？」で年度を選んでくれ。',chips:(course||ctx?.groupKey)?['解説して','過去問ある？']:['過去問がある講義','AI解答がある講義']};
  // 「2023年の過去問」 with nothing on screen: which course?
  if(!course&&!ctx?.groupKey&&parseExamYear(query,now)&&/過去問|試験|テスト|解答|答え/.test(query)&&!/講義|授業|科目/.test(query)&&query.length<=16&&!searchCourses(store,trimTitle(query.replace(/(?:20\d{2}|\d{2})年度?|20\d{2}|一昨年|おととし|去年|昨年|今年度?|最新の?|過去問|試験|テスト|解答|答え|の|を|は/g,' ')),pool).length)return {...base,kind:'clarify',route:'year_without_course',message:'どの講義の過去問？講義名を送ってくれ。',chips:['過去問がある講義','AI解答がある講義']};
  // 「答えちょうだい」「答えろ」 outside a paper: the solved paper of this course (current teacher first), or which course?
  const screenGroup=course?store.groups.get(course.baseKey):ctx?.groupKey?store.groups.get(ctx.groupKey):null;
  if(screenGroup&&solvedOnly(query))return solvedList(screenGroup,course);
  if(isAnswerRequest(query)){
    if(!screenGroup)return {...base,kind:'clarify',route:'answers_without_course',message:'どの講義の過去問の答え？講義名を送ってくれ。',chips:['AI解答がある講義','過去問がある講義']};
    return route('解説して',store,subOpts);
  }
  // After an exam list: 「2023年のは？」「去年の」「他の年度」「原本」「PDFは？」 are about those papers.
  const examTalk=/過去問|かこもん|解答|答え|解説|問題|試験|テスト/.test(query)||(Boolean(parseExamYear(query,now))&&query.length<=12&&!/回生|年生/.test(query));
  if(screenGroup&&(examTalk||['exams','solution','answer','photos','solution_images','solution_text','solution_answers','related_exams','clarify'].includes(ctx?.lastView))&&query.length<=24&&!/^\d{4}年.*の解説$/.test(query)){
    if(solvedOnly(query))return solvedList(screenGroup,course);
    {const r=byTeacher(screenGroup,course,query.normalize('NFKC'));if(r)return r}
    if(PHOTO_Q.test(query))return route('問題を見せて',store,subOpts);
    const yr=parseExamYear(query,now);
    if(yr&&!/回生|年生/.test(query)){
      const sols=groupSolutions(screenGroup,course);const papers=dedupeExams(groupExams(screenGroup,course||screenGroup.courses[0]),now).sort((a,b)=>(b.year||0)-(a.year||0));
      const y=yr.newest?(sols[0]?.year||papers[0]?.year):yr.oldest?papers[papers.length-1]?.year:yr.year;
      const ofY=sols.filter(x=>Number(x.year)===Number(y));
      const pick=preferTeacher(ofY,course?.teachers)||ofY[0];const sameYear=ofY.filter(x=>x!==pick);
      if(pick){remember({lastSolution:pick.sourceId,lastProblem:null});const c0=course||store.byId.get(pick.courseId)||screenGroup.courses[0];prewarm(pick,pick.problems.slice(0,4),c0);return {...base,kind:'solution',route:'rule_solution_year',course:c0,courses:[c0],title:screenGroup.title,sol:pick,sameYear,others:sols.filter(x=>x.sourceId!==pick.sourceId)}}
      const ofYear=papers.filter(e=>Number(e.year)===Number(y));const c0=course||screenGroup.courses[0];
      const photosOfYear=ofYear.filter(e=>/\.(jpe?g|png)$/i.test(e.label||'')&&sourceIdOf(e));
      if(photosOfYear.length&&photosOfYear.length===ofYear.length&&ofYear.length<=4)return {...base,kind:'photos',route:'rule_exam_year_photos',course:c0,courses:[c0],title:screenGroup.title,photos:photosOfYear.map(e=>({year:e.year,teacher:e.teacher,label:e.label,id:sourceIdOf(e)})),rest:0};
      if(ofYear.length)return {...base,kind:'answer',route:'rule_exam_year',course:c0,courses:[c0],title:screenGroup.title,text:`${y}年の${screenGroup.title}の過去問${ofYear.length}件。${provenance(ofYear[0])}AI解答はまだない。`,sources:ofYear.slice(0,6).map(e=>({title:`${e.year} ${e.teacher||''} ${e.label||''}`.trim(),url:openUrl(e)}))};
      const years=[...new Set(papers.map(e=>e.year).filter(Boolean))].slice(0,8);
      return {...base,kind:'clarify',route:'rule_exam_year_none',message:`${y||''}年の過去問はない。ある年度：${years.join('・')||'なし'}`,chips:years.slice(0,6).map(x=>`${x}年`)};
    }
    if(OTHER_YEARS.test(query))return route('過去問ある？',store,subOpts);
    if(isSourceRequest(query)&&ctx?.lastView==='exams'){
      const papers=dedupeExams(groupExams(screenGroup,course||screenGroup.courses[0]),now).sort((a,b)=>(b.year||0)-(a.year||0));const c0=course||screenGroup.courses[0];
      const pages=[...new Set(papers.map(e=>e.archivePage).filter(Boolean))];
      return {...base,kind:'answer',route:'rule_exam_sources',course:c0,courses:[c0],title:screenGroup.title,text:`${screenGroup.title}の過去問の原本は、各行の「開く」かここから。${provenance(papers[0])}`,sources:[...papers.slice(0,5).map(e=>({title:`${e.year??''} ${e.teacher||''} ${e.label||''}`.trim(),url:openUrl(e)})),...pages.slice(0,2).map(u=>({title:'過去問アーカイブのページ',url:u}))]};
    }
  }
  // 「渡辺先生の過去問」「高橋の試験」: every archived paper by that teacher, across courses.
  {const m=query.normalize('NFKC').match(/^(.{1,12}?)\s*(?:先生|教授|せんせい|せんせ)?\s*(?:の|が出した|が作った)(?:過去問|かこもん|過去の試験|試験問題|テスト問題)(?:は|ある|あります|ありますか|ない|教えて|見せて|一覧|ください|ちょうだい)?[?？]*$/);
   if(m){const key=m[1].replace(/[\s　]+/g,'');const teaches=(store.mainCourses||store.searchableCourses).filter(c=>c.teachers.some(t=>surname(t)===key||fullName(t)===key));
    const byName=e=>String(e.teacher||'').split(/[・,、\s]/).includes(key)||String(e.teacher||'')===key;
    const papers=key.length>=2?[...new Map(store.searchableCourses.flatMap(c=>c.exams.filter(byName).map(e=>[e.url,e]))).values()].sort((a,b)=>(b.year||0)-(a.year||0)):[];
    if(teaches.length||papers.length){
      const rep=teaches[0]||store.searchableCourses.find(c=>c.exams.some(byName));
      remember({courseId:rep.id,groupKey:rep.baseKey,intent:null,listIds:null,sectionIds:null});
      const people=[...new Map(teaches.flatMap(c=>c.teachers.filter(t=>surname(t)===key||fullName(t)===key).map(t=>[fullName(t),{name:String(t).replace(/[\s　]+/g,' '),titles:[...new Set(teaches.filter(x=>x.teachers.includes(t)).map(x=>x.base))]}]))).values()];
      if(!papers.length)return {...base,kind:'answer',route:'rule_teacher_exams_none',course:rep,courses:[rep],text:`${key}先生の名前が付いた過去問はアーカイブにない。${people.map(p=>`${p.name}先生：${p.titles.slice(0,3).join('、')}`).join('／')}。講義名で引くと、他の先生の年度も含めて出る。`,sources:[]};
      const titles=[...new Set(store.searchableCourses.filter(c=>c.exams.some(byName)).map(c=>c.base))];
      return {...base,kind:'exams',route:'rule_teacher_exams',course:rep,courses:[rep],title:`${key}先生の過去問`,groupLevel:true,siblings:0,materialLinks:materialLinksForCourse(store,rep),note:`${key}先生の名前が付いたファイル（${titles.slice(0,4).join('、')}${titles.length>4?'ほか':''}）`,verified:availableExams(papers,now),listed:papers,years:[...new Set(papers.map(e=>e.year).filter(Boolean))].sort((a,b)=>a-b),teachersByYear:[]};
    }}}
  if(query==='先生の評価から'){const rows=teachersWithRecords(store,10);return {...base,kind:'howto',route:'service_teachers',label:'先生の評価から',message:'自分の講義に人の記録がある先生。タップで、講義・シラバスから見た傾向・記録を出す。名前を打ってもいい。',items:rows.map(r=>`${r.name} 先生`)}}
  // 「山田 太郎 先生」: open the teacher through the course people wrote about most.
  {const m2=query.normalize('NFKC').match(/^(.{2,12}?)\s*(?:先生|教授|せんせい)?\s*(?:の(?:授業|講義|科目|担当(?:科目|講義)?)|が(?:担当|教えて)(?:してる|している|いる)?(?:授業|講義)?)(?:は|を|一覧|教えて|ある)?[?？]*$/);
   if(m2){const key=m2[1].replace(/[\s　]+/g,'');const mine=(store.mainCourses||store.searchableCourses).filter(c=>c.teachers.some(t=>surname(t)===key||fullName(t)===key));if(mine.length)return listOf(mine,{route:'rule_teacher_courses',listQuery:`${key}先生`,intent:null,note:`${key}先生が担当する講義。`})}}
  {const m3=query.normalize('NFKC').match(/^(.{2,12}?)\s*(?:先生|教授|せんせい)\s*(?:って|は|の)?\s*(?:どんな(?:人|先生)|どう|厳しい|きびしい|優しい|やさしい|怖い|こわい|評判|性格|人柄)(?:な|の|なの|ですか|か)?[?？]*$/);
   if(m3){const key=m3[1].replace(/[\s　]+/g,'');const mine=(store.mainCourses||store.searchableCourses).filter(c=>c.teachers.some(t=>surname(t)===key||fullName(t)===key));if(mine.length){const c=[...mine].sort((a,b)=>b.reports.length-a.reports.length)[0];remember({courseId:c.id,groupKey:c.baseKey,intent:null,listIds:null,sectionIds:null});return route('先生はどんな人？',store,subOpts)}}}
  {const m=query.match(/^(.{2,20}?)\s*(?:先生|教授|教員)$/);if(m){const key=m[1].replace(/[\s　]+/g,'');const mine=(store.mainCourses||store.searchableCourses).filter(c=>c.teachers.some(t=>String(t).replace(/[\s　]+/g,'')===key||String(t).split(/[\s　]+/)[0]===key));
    const names=[...new Set(mine.map(c=>c.teachers.find(t=>String(t).replace(/[\s　]+/g,'')===key||String(t).split(/[\s　]+/)[0]===key)))];
    if(names.length>1)return {...base,kind:'howto',route:'teacher_pick',label:'どの先生',message:`${m[1]}という姓の先生は${names.length}人。`,items:names.slice(0,12).map(n=>`${String(n).replace(/[\s　]+/g,' ')} 先生`)};
    if(mine.length){const c=[...mine].sort((a,b)=>b.reports.length-a.reports.length)[0];remember({courseId:c.id,groupKey:c.baseKey,intent:null,listIds:null,sectionIds:null});return route('先生はどんな人？',store,subOpts)}}}
  if(/^感想を残す$/.test(query))return {...base,kind:'clarify',route:'review_howto',message:'講義を選んでから「感想: 」に続けて送る。匿名で、確認のうえ学生の記録に入る。',chips:[]};
  if(helpWord.test(query)||meta.test(query))return {...base,kind:'howto',route:'capabilities',message:OFFTOPIC.capabilities};

  // Paging inside the last list.
  if(/^(?:次|次へ|続き|もっと|next)(?:\s*\d+)?$/i.test(query)&&(ctx?.listIds||ctx?.groupKey)){
    const done={...base,kind:'clarify',route:'rule_page_end',message:'一覧はこれで全部です。',chips:['一覧に戻る']};
    if(ctx.groupKey&&ctx.sectionIds){const g={title:store.groups.get(ctx.groupKey)?.title,key:ctx.groupKey,courses:ctx.sectionIds.map(id=>store.byId.get(id)).filter(Boolean)};const off=(ctx.offset||0)+SECTION_PAGE;if(off>=g.courses.length)return done;if(g.courses.length)return sectionsOf(g,{route:'rule_page',offset:off})}
    const courses=(ctx.listIds||[]).map(id=>store.byId.get(id)).filter(Boolean);
    if(courses.length){const off=(ctx.offset||0)+PAGE;if(off>=groupCourses(courses).length)return done;return listOf(courses,{route:'rule_page',offset:off,listQuery:ctx.listQuery,intent:ctx.intent,expanded:true})}
  }
  // The answers to that question, and 「月曜を外す」 on any list: drop one filter (adding the one that was asked about).
  if(ctx?.listIds?.length||ctx?.baseListIds?.length){
    const q_=query.normalize('NFKC').trim();
    const all=q_.match(/^(?:条件を)?全部外して(.+?)で探す$/);
    if(all&&ctx.zeroAsk){const z=ctx.zeroAsk;remember({listIds:null,baseListIds:null,conds:[],tf:null,zeroAsk:null,listQuery:null,sectionIds:null,groupKey:null,courseId:null});
      if(z.tf){const hits=pool.filter(c=>matches(c,z.tf));const lab=tfLabels(z.tf).join(' ');if(hits.length)return listOf(hits,{route:'rule_global_filter',baseListIds:pool.map(c=>c.id),filters:z.tf,tf:z.tf,listQuery:lab,note:`条件を外して「${lab}」で探した。`})}
      if(z.cond)return route(z.cond,store,subOpts)}
    const rm=q_.match(/^「?(.{1,14}?)」?\s*(?:を|は)?\s*(?:外す|外して|はずす|はずして|消す|消して|取る|取って|とって|やめる|やめて)$/);
    const have=[...tfLabels(ctx.tf),...(ctx.conds||[])];
    const lab=rm&&have.find(x=>x===rm[1]||x===rm[1]+'曜'||x===rm[1]+'限'||x.replace(/曜$/,'曜日')===rm[1]);
    if(lab){
      const baseIds=ctx.baseListIds?.length?ctx.baseListIds:ctx.listIds,z=ctx.zeroAsk||{};
      const t=tfMerge(tfWithout(ctx.tf,lab),z.tf),c=[...(ctx.conds||[]).filter(x=>x!==lab),...(z.cond?[z.cond]:[])];
      const r=relist(baseIds,t,c);const added=z.cond||tfLabels(z.tf).join(' ');
      if(!r.n)return zeroAsk(baseIds,tfWithout(ctx.tf,lab),(ctx.conds||[]).filter(x=>x!==lab),z.cond?{cond:z.cond}:z.tf?{tf:z.tf}:{cond:lab});
      return listOf(r.courses,{route:'rule_condition',listQuery:ctx.listQuery,note:`「${lab}」を外した。${added?`「${added}」で絞った。`:''}`,conds:r.applied,tf:t,baseListIds:baseIds,criteria:ctx.listCriteria||null});
    }
    if(rm&&(conditionOf(rm[1])||/^[月火水木金土日](?:曜日?)?$|^[1-7]限$|^(?:前期|後期|[1-4]回生)$/.test(rm[1])))return {...base,kind:'clarify',route:'cond_not_set',message:`「${rm[1]}」はいまの条件に入っていない。${have.length?`いまの条件：${have.join('・')}`:'いまは条件なしの一覧。'}`,chips:have.slice(-3).reverse().map(x=>({label:`${x}を外す`,text:`${x}を外す`}))};
  }
  // A tap on the condition menu: toggle it, recompute from the search this list came from.
  if(conditionOf(query)){
    const label=conditionOf(query).label;
    const fresh=!(ctx?.baseListIds?.length||ctx?.listIds?.length);
    const had=!fresh&&(ctx.conds||[]).includes(label);
    const wanted=fresh?[...(termPref&&termPref!=='both'&&label!==termPref+'だけ'?[termPref+'だけ']:[]),label]:had?(ctx.conds||[]).filter(x=>x!==label):[...(ctx.conds||[]),label];
    const base_=fresh?pool:(ctx.baseListIds?.length?ctx.baseListIds:ctx.listIds).map(id=>store.byId.get(id)).filter(Boolean).filter(c=>matches(c,ctx.tf||{}));
    const {courses,applied,dropped,unknown}=applyConditions(base_,wanted);
    if(!fresh&&!had&&dropped.includes(label))return zeroAsk(ctx.baseListIds?.length?ctx.baseListIds:ctx.listIds,ctx.tf||{},ctx.conds||[],{cond:label});
    const notes=[had?`「${label}」を外した。`:dropped.includes(label)?`「${label}」だと0件。外した。`:`「${label}」で絞った。`];
    if(unknown&&!had)notes.push(`評価方法の記載がない${unknown}クラスは判定できないので外した。`);
    const note=notes.join('');
    const groups=groupCourses(courses);
    const baseIds=fresh?base_.map(c=>c.id):(ctx.baseListIds||ctx.listIds);
    if(groups.length>1&&groups.length<=3){remember({conds:applied,tf:fresh?null:ctx.tf||null,zeroAsk:null,baseListIds:baseIds,listQuery:fresh?label:ctx.listQuery});return recommend(courses,{note,conds:applied,tf:fresh?{}:ctx.tf||{}})}
    return listOf(courses,{route:'rule_condition',listQuery:fresh?label:ctx.listQuery,note,conds:applied,tf:fresh?{}:ctx.tf||{},baseListIds:baseIds,criteria:fresh?null:ctx.listCriteria||null});
  }
    // Exact identifiers.
  const n=normalize(query);
  const exact=store.searchableCourses.filter(c=>n&&(n===c.idKey||n===c.lectureKey||n===c.numberingKey));
  if(exact.length===1)return showCourse(exact[0],ctx?.intent);
  // Inside a class list: 「1A02」 or a teacher's name picks the class.
  if(ctx?.sectionIds?.length&&!course){
    const secs=ctx.sectionIds.map(id=>store.byId.get(id)).filter(Boolean);const q=query.normalize('NFKC').toUpperCase().replace(/\s+/g,'');
    const bySec=/^[1-4][A-Zφ]\d{1,2}$|^[A-Z]\d{3,4}$/.test(q)?secs.filter(c=>String(c.section||'').toUpperCase().split(/[\s,、]+/).includes(q)):[];
    const name=query.replace(/(?:先生|教授|せんせい)(?:の(?:クラス|講義|授業))?$/,'').replace(/[\s　]+/g,'');
    const byTeacher=!bySec.length&&name.length>=2&&!/[0-9０-９]/.test(name)?secs.filter(c=>c.teachers.some(t=>surname(t)===name||fullName(t)===name||fullName(t).startsWith(name))):[];
    const hit=bySec.length?bySec:byTeacher;
    if(hit.length===1)return showCourse(hit[0],ctx.intent);
    if(hit.length>1&&hit.length<secs.length){const g=store.groups.get(ctx.groupKey);if(g)return sectionsOf({...g,courses:hit},{route:'rule_pick_class',intent:ctx.intent,note:`${query}に当たるクラスが${hit.length}つ。`})}
  }
  // 「楽単教えて」「楽な授業ない？」: 楽 has several meanings; offer them as taps.
  if(!course&&!ctx?.groupKey&&/^(?:楽単|らくたん|ラク単|楽な(?:授業|講義|科目|の|やつ)?|楽に単位(?:が取れる)?(?:授業|講義)?|簡単な(?:授業|講義|科目)|ゆるい(?:授業|講義)|ちょろい(?:授業|講義))(?:を|が|は|って|の)?(?:教えて|おしえて|ある|ない|ありますか|ないですか|知りたい|探して|ほしい|欲しい|一覧|おすすめ|ちょうだい|ください)*[?？!！。]*$/.test(query.normalize('NFKC')))return {...base,kind:'howto',route:'rule_easy_axes',message:'「楽」は一つの尺度ではない。どれか選べ。',items:['出席が軽い講義','レポートだけの講義','試験だけの講義','発表がない講義','単位が取りやすい講義','学生記事で楽単']};

  const current=ctx?.sectionIds||ctx?.listIds;
  // Follow-up intents about the current course.
  let intent=null,rest=query;
  for(const [name,re] of intents){if(re.test(query)){intent=name;break}}
  // A question that names a different course switches focus to that course before handling the intent.
  if(intent&&course&&!opts.namedSwitch){const named=courseInText(store,query,null);if(named&&named.course.baseKey!==course.baseKey){remember({courseId:null,groupKey:null,sectionIds:null,listIds:null,intent:null});return route(query,store,{...opts,namedSwitch:true})}}
  const requestedLanguage=languageNameFromText(query);
  const lessonMatch=query.normalize('NFKC').match(/(?:第\s*)?(\d{1,2})\s*課/);const requestedLesson=lessonMatch?Number(lessonMatch[1]):null;
  if(intent==='reviews'&&requestedLanguage&&/^(?:ドイツ語|フランス語|スペイン語)(?:\s*第?\s*\d{1,2}\s*課)?\s*(?:の\s*)?(?:評判|口コミ|クチコミ|レビュー|感想|ユーザー評価|利用者評価|学生の記録|学生の声)(?:は|を|見せて|見たい|教えて|ある)?[?？!！。]*$/i.test(query.normalize('NFKC').trim())){
    const reports=languageReports(store,requestedLanguage,requestedLesson),rep=store.searchableCourses.find(c=>c.name.includes(requestedLanguage))||{name:requestedLanguage,base:requestedLanguage,teachers:[],externalReviews:[]};
    remember({courseId:null,groupKey:null,reviewScope:{type:'language',language:requestedLanguage,lesson:requestedLesson},reviewPage:0,intent:null});
    return reviewResult(base,rep,requestedLesson?`${requestedLanguage} 第${requestedLesson}課`:requestedLanguage,reports,0,{route:'rule_language_reviews',reviewAllUrl:`/bot/c/records/${encodeURIComponent(requestedLanguage)}${requestedLesson?`/lesson/${requestedLesson}`:''}`});
  }
  // 「持ち込み可の講義」「単位取得率が高い授業」 with nothing selected is a search, not a question about one course.
  if(["assessment","rate"].includes(intent)&&!course&&!ctx?.groupKey&&/(?:講義|授業|科目)(?:は|を|って|ある|ない|ありますか|ないですか|教えて|一覧|？)*$/.test(query))intent=null;
  // Conditions in plain words, by rule (no model): 「出席が軽い講義」「レポートだけで終わる授業」「線形代数で過去問があるもの」.
  // A question about the course on screen (「持ち込みできる？」) stays a question; a list word or an empty screen makes it a search.
  {const pc=parseConditions(query);
   const listWord=/講義|授業|科目|コマ|もの|やつ|一覧|リスト|探|おすすめ/.test(query.replace(/(?:この|その|あの|今の|いまの)(?:講義|授業|科目)/g,''));
   if(pc.labels.length&&(listWord||(!course&&!ctx?.groupKey&&(!intent||Array.from(pc.rest||'').length>=2)))){
     // Time, term, faculty and year in the same message (「月3で発表がないやつ」) are filters, not a title.
     let rest_=pc.rest;const f={};for(const [k,fn] of [['slot',parseSlot],['term',parseTerm],['dept',parseDept],['period',parsePeriod],['year',parseYear],['weekday',parseWeekday]]){const v=fn(' '+rest_+' ');if(v&&!((k==='period'||k==='weekday')&&f.slot)){f[k]=v.value;rest_=strip(' '+rest_+' ',v.raw.trim())}}
     rest_=rest_.replace(/^(?:で|の|に|が|は|を|と|、|\s)+|(?:で|の|に|が|は|を|と|、|\s)+$/g,'').trim();
     let title=rest_&&Array.from(rest_).length>=2&&!/^(?:この|その|あの|今の|こ|そ)/.test(rest_)?rest_:'';
     const byTitle=title?searchCourses(store,title,pool):[];
     if(title&&!byTitle.length&&(/\s/.test(title)||Array.from(title).length>12||/^[ぁ-ん]{1,3}$/.test(title)))title='';
     const onList=!title&&!byTitle.length&&Boolean(ctx?.sectionIds?.length||ctx?.listIds?.length);
     const tfNow=tfMerge(onList&&!ctx.sectionIds?.length?ctx.tf:{},f);
     const base_=(byTitle.length?byTitle:onList?(ctx.sectionIds?.length&&ctx.groupKey?ctx.sectionIds:ctx.listIds).map(id=>store.byId.get(id)).filter(Boolean):pool).filter(c=>matches(c,tfNow));
     const wanted=onList?[...new Set([...(ctx.conds||[]),...pc.labels])]:[...pc.labels];
     const r=applyConditions(base_,wanted);
     if(onList&&!ctx.sectionIds?.length&&pc.labels.some(x=>r.dropped.includes(x)))return zeroAsk(ctx.baseListIds?.length?ctx.baseListIds:ctx.listIds,tfNow,ctx.conds||[],{cond:pc.labels.find(x=>r.dropped.includes(x))});
     const notes=[];
     if(title&&!byTitle.length)notes.push(`「${title}」に当たる講義名はなかったので、全体から探した。`);
     if(r.dropped.length)notes.push(`「${r.dropped.join('」「')}」だと0件なので外した。`);
     if(r.unknown)notes.push(`評価方法の記載がない${r.unknown}クラスは判定できないので外した。`);
     if(!r.applied.some(x=>pc.labels.includes(x)))return {...base,kind:'empty',route:'rule_criteria',message:`「${pc.labels.join('」「')}」に当たる講義は${byTitle.length?`「${title}」の中に`:''}なかった。`,chips:['最初から']};
     const fl=[f.dept,f.year&&f.year+'回生',f.term,f.weekday&&f.weekday+'曜',f.slot,f.period&&f.period+'限'].filter(Boolean);
     return listOf(r.courses,{route:'rule_criteria',listQuery:title||[...fl,...pc.labels].join('・'),note:`「${r.applied.filter(x=>pc.labels.includes(x)).join('」「')}」で探した。${notes.join('')}`,conds:r.applied,tf:tfNow,baseListIds:base_.map(c=>c.id),intent:null});
   }}
  // Strip every intent phrase so "Xでの評判は？" leaves nothing that looks like a title.
  if(intent)for(const [,re] of intents)rest=strip(rest,new RegExp(re.source,'g'+(re.flags.includes('i')?'i':'')));
  if(intent==='sns'&&/^(?:x|twitter|instagram|インスタグラム|インスタ|エックス|ツイッター)\s*(?:の)?(?:投稿|posts?|tweets?)(?:は|が|を)?[?？!！。]*$/i.test(query.normalize('NFKC').trim()))rest='';
  // Courses taught in English are detected by title markers (e.g. （英語） or -E1..-E3).
  if(/英語で(?:行う|行われる|やる|受けられる|受ける|の)?(?:授業|講義|科目)|英語開講|English[- ]taught|taught in English/i.test(query)){const hits=pool.filter(c=>/[（(](?:英語|English)[)）]|-E\d/i.test(c.name));if(hits.length)return listOf(hits,{route:'rule_english_taught',listQuery:'英語で行う講義',intent:null,note:'英語で開講される講義。'})}
  if(!course&&!ctx?.groupKey&&(/(?:講義|授業|科目)/.test(query)||/^(?:AI)?(?:解答|解説|答え)(?:付き|つき|が?ある|あり)の?過去問(?:が?ある(?:やつ)?|一覧|ある講義)?[?？]*$|^過去問(?:で|の)?(?:AI)?(?:解答|解説|答え)(?:付き|つき|が?ある|あり)(?:の|やつ|もの)?(?:は|ある)?[?？]*$/.test(query))&&/(?:過去問|かこもん|AI解答|解答)(?:が|の|は|付き|つき|あり)?(?:ある|或る|有る|あり|付き|つき|一覧|持って|収録|欲しい|ほしい|載って)?/.test(query)&&!/傾向|評判|記録|言われ|いわれ|有効/.test(query)){const solved=/AI解答|解答|解説|答え/.test(query);const hits=pool.filter(solved?c=>solutionsForCourse(c).length:c=>c.exams.length);if(hits.length)return listOf(hits,{route:solved?"rule_solutions_list":"rule_exams_list",listQuery:solved?"AI解答がある講義":"過去問がある講義",intent:null})}
  {const m=query.normalize('NFKC').match(/^(.{2,24}?)(?:のこと|の話|の講義|の授業)?(?:だよね|ですよね|よね|ね|で合ってる|であってる|でいい|で合ってますか|のことだよね|のこと)[?？!！。]*$/);const sg=course?store.groups.get(course.baseKey):ctx?.groupKey?store.groups.get(ctx.groupKey):null;
   if(m&&sg&&!intent){const k=normalize(m[1]);const here=normalize(sg.title);
     if(k&&(here.includes(k)||k.includes(here)||/^(?:これ|それ|この講義|この授業|今の|いまの)$/.test(m[1])))return {...base,kind:'clarify',route:'rule_confirm',course,message:`そう。今見ているのは「${course?course.name:sg.title}」${course?.teachers?.length?`（${teacherDisplay(course.teachers)}）`:`（${sg.courses.length}クラス）`}。`,chips:course?['過去問ある？','評価方法は？','評判は？','他のクラス']:['過去問ある？','評判は？','一覧に戻る']};
     const other=searchCourses(store,m[1],pool);if(other.length)return {...base,kind:'clarify',route:'rule_confirm_other',course,message:`いや、今見ているのは「${course?course.name:sg.title}」。「${m[1]}」なら別の講義：`,chips:[...new Set(other.map(c=>c.base))].slice(0,4)};
   }}
  const restTitle=rest&&!filler.test(rest)&&!['evidence','random_exam'].includes(intent)?rest:'';
  if(intent&&!restTitle){
    if(intent==='back'){
      if(ctx?.lastView==='coursemap'){if(ctx?.listIds?.length)return listOf(ctx.listIds.map(id=>store.byId.get(id)).filter(Boolean),{route:'rule_page',listQuery:ctx.listQuery,intent:null,expanded:true});return {...base,kind:'welcome',route:'welcome',totals:archiveTotals(store)}}
      // From a course: back to its class list. From a class list: back to the title list. Otherwise: start over.
      const g=store.groups.get(ctx?.groupKey||course?.baseKey);
      if(course&&g&&g.courses.length>1)return sectionsOf(g,{route:'rule_page'});
      if(!course&&!ctx?.groupKey&&ctx?.prevListIds?.length){const prev=ctx.prevListIds.map(id=>store.byId.get(id)).filter(Boolean);const q=ctx.prevListQuery;sessions?.set(userId,{prevListIds:null,prevListQuery:null});return listOf(prev,{route:'rule_page',listQuery:q})}
      if(ctx?.listIds?.length)return listOf(ctx.listIds.map(id=>store.byId.get(id)).filter(Boolean),{route:'rule_page',listQuery:ctx.listQuery,intent:ctx.intent,expanded:true});
      if(g&&g.courses.length>1)return sectionsOf(g,{route:'rule_page'});
      return {...base,kind:'welcome',route:'welcome',totals:archiveTotals(store)}}
    if(intent==='global'){const q=ctx?.criteria;if(!q)return {...base,kind:'welcome',route:'welcome',totals:archiveTotals(store)};const hits=pool.filter(c=>matchesCriteria(c,q));sessions?.set(userId,{listIds:[],sectionIds:null,groupKey:null,courseId:null});if(!hits.length)return {...base,kind:'empty',route:'llm_criteria',message:`「${criteriaLabel(q)}」に当てはまる講義は見つかりませんでした。`};return listOf(hits,{route:'llm_criteria',listQuery:q.title||'条件検索',note:`条件: ${criteriaLabel(q)}`})}
    if(intent==='expand'){
      if(!ctx?.listIds?.length&&ctx?.screen?.listTitles?.length){const cs=ctx.screen.listTitles.flatMap(t=>store.groups.get(normalize(t))?.courses||[]);if(cs.length)return listOf(cs,{route:'rule_expand',listQuery:ctx.listQuery||ctx.screen.listQuery||ctx.lastQuery||null})}
      if(!ctx?.listIds?.length)return {...base,kind:'clarify',route:'no_context',message:'先に講義名か条件を送ってください。'};return listOf(ctx.listIds.map(id=>store.byId.get(id)).filter(Boolean),{route:'rule_expand',listQuery:ctx.listQuery,intent:ctx.intent,expanded:true,criteria:ctx.listCriteria||null,showRate:ctx.showRate||false})}
    if(intent==='narrow'){if(!current?.length)return {...base,kind:'clarify',route:'no_context',message:'先に講義名を送ってください。'};return {...base,kind:'narrow_prompt',route:'narrow_prompt',message:'学部・回生、先生、曜日、「出席が軽い」「レポートだけ」のような条件を、そのまま送ってください。',chips:[]}}
    if(intent==='sections'){const g=store.groups.get(ctx?.groupKey||course?.baseKey);if(g)return g.courses.length>1?sectionsOf(g):showCourse(g.courses[0]);if(ctx?.listIds)return listOf(ctx.listIds.map(id=>store.byId.get(id)).filter(Boolean),{route:'rule_page',listQuery:ctx.listQuery});return {...base,kind:'clarify',route:'no_context',message:'講義名を送ってください。'}}
    if(intent==='evidence'){
      const method=ctx?.criteria?`直前の条件「${criteriaLabel(ctx.criteria)}」は、公式シラバスの評価方法本文を規則で読んだ結果${ctx.criteria.rate?'と2024年度の公式統計':''}${ctx.criteria.tags?.length?'、および学生の記録に付けたタグ':''}で判定しています。`:'';
      if(course){remember({intent:null});return detail(course,'evidence',{route:'rule_evidence',items:evidenceOf(course),method,lastSources:ctx?.lastSources||[]})}
      if(ctx?.criteria)return {...base,kind:'clarify',route:'rule_evidence_list',message:`${method}一覧の各行の下に、その講義が該当した理由を添えています。講義を選んでから「根拠は？」と送ると、本文と数値を出します。`,chips:['一覧に戻る']};
      return {...base,kind:'clarify',route:'rule_evidence_none',message:'何の根拠ですか？講義を選ぶか、条件を送ってください。'};
    }
    if(intent==='practice'){
      const g=course?store.groups.get(course.baseKey):ctx?.groupKey?store.groups.get(ctx.groupKey):null;
      if(!g)return {...base,kind:'clarify',route:'practice_without_course',message:'どの講義の演習問題？講義名を送ると公開されている演習問題を確認できます。',chips:['微積の演習問題','線形代数の演習問題']};
      const rep=course||g.courses[0];const sets=[...new Map(g.courses.flatMap(x=>x.practice||[]).map(x=>[x.id,x])).values()].sort((a,b)=>b.year-a.year||a.classGroup.localeCompare(b.classGroup)||Number(a.session.replace(/\D/g,'')||99)-Number(b.session.replace(/\D/g,'')||99));
      remember({courseId:course?.id||null,groupKey:g.key,intent:null});
      if(!sets.length)return {...base,kind:'answer',route:'rule_practice_none',course:rep,courses:[rep],title:g.title,groupLevel:!course,text:`${g.title}の演習問題（先生が公開している演義の問題と解答例）はまだ集めていない。${syllabusOnTasks(rep)}過去問なら「過去問ある？」で見られる。`,sources:rep.officialUrl?[{title:'公式シラバス',url:rep.officialUrl}]:[]};
      return {...base,kind:'practice',route:'rule_practice',course:rep,courses:[rep],title:g.title,groupLevel:!course,sets};
    }
    if(intent==='random_exam'){
      const photo=e=>/\.(jpe?g|png)$/i.test(e.label||'')&&/\/file\/d\//.test(e.url||'')&&!/解答|解説|answer/i.test(e.label||'');
      const withPhoto=pool.filter(c=>c.exams.some(photo));
      if(!withPhoto.length)return {...base,kind:'clarify',route:'random_exam_none',message:'写真で持っている問題用紙がない。',chips:[]};
      const pick=withPhoto[Math.floor(Math.random()*withPhoto.length)];
      remember({courseId:pick.id,groupKey:pick.baseKey,intent:null,listIds:null,sectionIds:null});
      const r=await route('問題用紙を見せて',store,{...opts,classified:true});
      return {...r,route:'rule_random_exam',title:`ランダムに1つ：${r.title||pick.base}`};
    }
    if(!course){
      const g=ctx?.groupKey?store.groups.get(ctx.groupKey):null;
      if(g&&intent==='exams'){const rep=g.courses.find(c=>examCollection(store,c,{now}).items.length)||g.courses[0];const distinct=new Set(g.courses.map(examIdentityKey));if(distinct.size>1)return sectionsOf(g,{route:'rule_pick_class',intent:'exams',note:'クラス区分ごとに過去問をまとめています。クラスを選んでください。'});const exams=examCollection(store,rep,{now}).items;remember({intent:null});
        if(!exams.length){const v=coverage(store,rep,now);const reference=offerReference(store,g.courses,{base,now,remember,groupLevel:true,familyCourses:v.familyCourses});if(reference)return reference}
        if(!exams.length){const v=coverage(store,rep,now);const t=`${g.title}の過去問は未収録（${g.courses.length}クラスとも）。${rep.assessment?`評価方法にはこうある：${rep.assessment.slice(0,140)}`:'評価方法の本文も未収録。'}`;const sp=await spoken('この講義（全クラス）の過去問を求められたが、過去問アーカイブに収録がない',t,examFacts(rep,g,v));return {...base,kind:'answer',route:'rule_group_exams_none',voiced:sp.voiced,course:rep,courses:[rep],title:g.title,siblings:g.courses.length-1,groupLevel:true,text:sp.text,sources:rep.officialUrl?[{title:'公式シラバス',url:rep.officialUrl}]:[]}}
        const repeat=Array.isArray(ctx?.seenExamKeys)&&ctx.seenExamKeys.includes(rep.baseKey);
        return {...base,kind:'exams',route:'rule_group_exams',course:rep,courses:[rep],title:g.title,siblings:g.courses.length-1,groupLevel:true,materialLinks:materialLinksForCourse(store,rep),...examSummary(rep,now,exams,store),...(repeat?{silentCard:true}:{prevLeadKind:ctx?.lastExamLeadKind||null})}}
      if(g&&intent==='rate'){
        const candidates=g.courses.map(c=>({course:c,rates:c.unitRates?.length?c.unitRates:[c.unitRate2025,c.unitRate].filter(Boolean)}));
        const picked=candidates.find(x=>x.rates.length)||candidates.find(x=>x.course.unitRate)||candidates[0];
        const rep=picked.course,rates=picked.rates,shown=rates.filter(x=>x.registered>=5).sort((a,b)=>b.year-a.year),u=shown[0];remember({intent:null});
        const few=rates.some(x=>x.status==='few'||(Number.isFinite(x.registered)&&x.registered<5));
        const text=u?`${g.title}の${unitRateText(u)}。${rateVerdict(u,store)}`:few?`${g.title}の単位修得率は、履修登録が5人未満の年度は数値を表示できません。`:rates.some(x=>x.status==='missing')?`${g.title}は収録している公開統計に同名科目がありません。`:`${g.title}の公開統計値は不明です。`;
        return {...base,kind:'rate',route:rates.length?'rule_group_rate':'rule_rate_none',course:rep,courses:[rep],title:g.title,groupLevel:true,siblings:g.courses.length-1,materialLinks:materialLinksForCourse(store,rep),text,rates,sources:[...new Map(rates.filter(x=>x.source?.url).map(x=>[x.year,{title:x.source.title,url:x.source.url}])).values()]}
      }
      if(g&&intent==='solutions'){const sols=[...new Map(g.courses.flatMap(x=>solutionsForCourse(x)).map(x=>[x.sourceId,x])).values()].sort((a,b)=>(b.year||0)-(a.year||0));const pick=solutionResult(sols,query,(g.courses||[]).flatMap(x=>x.teachers));const rep=pick?(store.byId.get(pick.sol.courseId)||g.courses[0]):g.courses[0];remember({intent:null,lastSolution:pick?.sol.sourceId||null});if(pick){prewarm(pick.sol,pick.sol.problems.slice(0,4),rep)}if(pick)return {...base,kind:'solution',route:'rule_group_solution',course:rep,courses:[rep],title:g.title,groupLevel:true,siblings:g.courses.length-1,materialLinks:materialLinksForCourse(store,rep),...pick};return {...base,kind:'answer',route:'rule_solutions_none',course:rep,courses:[rep],title:g.title,groupLevel:true,siblings:g.courses.length-1,materialLinks:materialLinksForCourse(store,rep),text:`${g.title}のAI解答はまだ作っていない。`,sources:[]}}
      if(g&&intent==='trend'&&trendFor(g.key)){const rep=g.courses.find(c=>c.exams.length)||g.courses[0];remember({intent:null});return {...base,kind:'trend',route:'rule_group_trend_analysis',course:rep,courses:[rep],title:g.title,groupLevel:true,trend:trendFor(g.key)}}
      if(g&&intent==='trend'){const rep=g.courses.find(c=>c.exams.length)||g.courses[0];remember({intent:null});return {...base,kind:'answer',route:'rule_group_trend',course:rep,courses:[rep],title:g.title,groupLevel:true,siblings:g.courses.length-1,text:trendText(rep,g,examSummary(rep,now,examCollection(store,rep,{now}).items,store)),sources:[]}}
      if(g&&intent==='reviews'){const rep=g.courses.find(c=>c.reports.length)||g.courses[0];const lang=languageNameFromText(g.title);const reports=[...groupReports(g),...externalReviewRecords(g.courses),...(lang?languageReports(store,lang):[])];remember({intent:null,reviewScope:{type:'group',key:g.key},reviewPage:0});
        if(!reports.length){const ex=examCollection(store,rep,{now}).items.length;const t=`${g.title}の学生記録は未収録（X・ブログとも、${g.courses.length}クラスとも）。${rep.assessment?`評価方法は「${rep.assessment.slice(0,100)}」。`:''}${ex?'過去問は「過去問ある？」で見られる。':''}`;const sp=await spoken('この講義（全クラス）の評判・学生の記録を求められたが、収録がない',t,reviewFacts(rep,g,ex));return {...base,kind:'answer',route:'rule_group_reviews_none',voiced:sp.voiced,course:rep,courses:[rep],title:g.title,siblings:g.courses.length-1,groupLevel:true,text:sp.text,sources:rep.officialUrl?[{title:'公式シラバス',url:rep.officialUrl}]:[]}}
        return reviewResult(base,rep,g.title,reports,0,{route:'rule_group_reviews',courses:[rep],siblings:g.courses.length-1,groupLevel:true,materialLinks:materialLinksForCourse(store,rep),reviewAllUrl:lang?`/bot/c/records/${encodeURIComponent(lang)}`:null})}
      if(g&&intent==='full'){
        const rep=g.courses.find(c=>c.reports.length||c.exams.length)||g.courses[0];
        const ex=examSummary(rep,now,examCollection(store,rep,{now}).items,store);
        const reports=[...groupReports(g),...externalReviewRecords(g.courses)].filter(x=>x.excerpt||x.summary);
        return detail(rep,'full',{route:'rule_group_full',title:g.title,groupLevel:true,exams:ex,reports,trend:ex.listed.length?trendText(rep,g,ex):null,analysis:g.courses.map(x=>x.examAnalysis).find(Boolean)||null,profile:rep.profiles?.[0]||null,siblings:g.courses.length-1,sectionsList:g.courses.slice(0,8)});
      }
      if(g&&intent==='rate'){
        // Unit pass rates are course-level official statistics: never force a teacher picker!
        const rep=g.courses.find(c=>c.unitRate||c.unitRates?.length)||g.courses[0];
        return showCourse(rep,'rate');
      }
      if(g&&intent==='assessment'){
        // Common-syllabus auto-skip: if all classes share the same grading criteria, answer immediately without forcing a 7-class picker!
        const uniqAssess=new Set(g.courses.map(c=>normalize(c.assessment||'')).filter(Boolean));
        if(uniqAssess.size<=1)return showCourse(g.courses.find(c=>c.assessment)||g.courses[0],'assessment');
      }
      if(g)return g.courses.length===1?showCourse(g.courses[0],intent):sectionsOf(g,{route:'rule_pick_class',intent,note:'クラスによって違います。先生を選んでね。'});
      // Filter an active list to titles that have matching exams/solutions/reviews; open directly if only one remains.
      if(ctx?.listIds?.length&&['exams','solutions','reviews'].includes(intent)){
        const has=intent==='reviews'?c=>c.reports.length:intent==='solutions'?c=>solutionsForCourse(c).length:c=>c.exams.length;
        const withIt=ctx.listIds.map(id=>store.byId.get(id)).filter(c=>c&&has(c));const gs=groupCourses(withIt);
        const what=intent==='reviews'?'学生の記録':intent==='solutions'?'AI解答':'過去問';
        if(!gs.length)return {...base,kind:'clarify',route:'list_has_none',message:`今の一覧（${ctx.listQuery||'検索結果'}）には${what}がある講義がない。`,chips:intent==='exams'?['評価方法は？','一覧に戻る','最初から']:['過去問ある？','評価方法は？','最初から']};
        // Faculty versions of one subject often share the very same papers: then they are one.
        const sig=g=>[...new Set(g.courses.flatMap(c=>intent==='reviews'?c.reports.map(r=>r.url):c.exams.map(e=>e.url)))].sort().join('|');
        if(gs.length>1&&gs.every(g=>sig(g)===sig(gs[0])))gs.splice(1);
        if(gs.length===1){remember({groupKey:gs[0].key,sectionIds:gs[0].courses.map(c=>c.id),courseId:null,intent:null});return route(CANONICAL[intent]||'過去問ある？',store,{...opts,classified:true})}
        if(gs.length<=6)return {...base,kind:'compare',route:'rule_compare',intent,items:compareItems(store,intent,gs,now),listQuery:ctx.listQuery};
        return listOf(withIt,{route:'rule_filter',listQuery:ctx.listQuery,intent,note:`${what}があるのは${gs.length}種類。`});
      }
      if(ctx?.listIds?.length&&['assessment','exams','rate','reviews'].includes(intent)){const groups=groupCourses(ctx.listIds.map(id=>store.byId.get(id)).filter(Boolean));if(groups.length<=6)return {...base,kind:'compare',route:'rule_compare',intent,items:compareItems(store,intent,groups,now),listQuery:ctx.listQuery}}
      // 「過去問がある講義」「評判がある授業」: a list of what the archive covers, not a question about one course.
      if(intent==='exams'){const archived=archiveSearchResult(store,base,query);if(archived)return archived}
      if((intent==='exams'||intent==='reviews'||intent==='solutions'||intent==='sns')&&/講義|授業|科目|一覧|リスト/.test(query)&&!searchCourses(store,rest,pool).length){const has=intent==='exams'?c=>c.exams.length:intent==='reviews'?c=>c.reports.length:intent==='sns'?c=>c.xPosts?.length:c=>solutionsForCourse(c).length;const hits=pool.filter(has);if(hits.length)return listOf(hits,{route:'rule_'+intent+'_list',listQuery:intent==='exams'?'過去問がある講義':intent==='reviews'?'学生の記録がある講義':intent==='sns'?'X投稿がある講義':'AI解答がある講義',intent:null})}
      remember({intent});return {...base,kind:'clarify',route:'intent_without_course',message:'どの講義ですか？講義名を送ってください。'}}
    if(intent==='teacher_profile'||intent==='sns'){
      const v=coverage(store,course,now);const own=v.own||'担当';
      const mentions=[...new Map(store.searchableCourses.flatMap(x=>x.reports.filter(r=>r.scope!=='teacher'&&!campusRecord(r)&&(r.excerpt||r.fullText||'').includes(own)&&own.length>=2)).map(r=>[r.excerpt||r.fullText,r])).values()];
      const pool=[...course.reports.filter(r=>r.excerpt||r.fullText||r.summary),...v.titleReports,...v.teacherReports,...mentions]
        .filter(r=>r.teacher?normalize(r.teacher).startsWith(normalize(own)):!r.scope||r.scope==='course');
      const verifiedSummaries=[...new Map(pool.filter(isVerifiedStudentReviewSummary).map(r=>[r.url,r])).values()];
      if(intent==='teacher_profile'&&verifiedSummaries.length)return detail(course,'reviews',{route:'rule_teacher_reviews',title:`${own}先生に関する学生投稿`,reports:verifiedSummaries});
      // Campus links without a verified summary do not support a generated description of the teacher or course.
      const campusLinks=externalReviewRecords([course]);
      const usablePool=pool.filter(r=>!campusRecord(r)&&r.scope!=='teacher'&&(sourceType(r.url)==='X'||r.fullText||r.sourceExcerpt||r.sourceExcerptText||r.sourceExcerptVerified&&r.excerpt));
      const uniq=[...new Map(usablePool.map(r=>[r.fullText||r.sourceExcerpt||r.sourceExcerptText||r.excerpt||r.summary,r])).values()];
      const kinds=[...new Set(uniq.map(r=>sourceType(r.url)))];
      const instagram=/(?:instagram|インスタグラム|インスタ)/i.test(query);
      if(intent==='sns'&&instagram)return detail(course,'answer',{route:'rule_instagram_none',text:'Instagramの投稿は未収録です。Xの投稿や学生の記録とは別の情報として扱っています。',sources:[]});
      if(intent==='sns'&&kinds.includes('X')){const xs=uniq.filter(r=>sourceType(r.url)==='X');return detail(course,'reviews',{route:'rule_sns_posts',reports:xs,note:`Xの投稿 ${xs.length}件（収集時点の内容。年度が違う可能性があります）`})}
      if(intent==='sns'&&!kinds.includes('X'))return detail(course,'answer',{route:'rule_sns',text:`Xの投稿は未収録です。${uniq.length?`${kinds.join('・')}の記録は「評判は？」から見られます。`:'学生の記録はまだ見つかっていません。'}`,sources:[]});
      if(!uniq.length&&campusLinks.length)return detail(course,'reviews',{route:'rule_teacher_reviews',title:`${own}先生の学生記録`,reports:[],note:'外部レビューサイトにある原典リンクです。科目名が一致しないものは、先生の投稿としてのみ示しています。'});
      if(!uniq.length)return detail(course,'answer',{route:'rule_teacher_none',text:`${own}先生について、確認できる学生の記録はまだ見つかっていません。授業情報は公式シラバスで確認できます。`,sources:course.officialUrl?[{title:'公式シラバス',url:course.officialUrl}]:[]});
      const ctxText=`担当: ${own}\n学生記録:\n${uniq.slice(0,8).map(r=>`[${sourceType(r.url)} ${r.year??'年度不明'}] ${(r.fullText||r.sourceExcerpt||r.sourceExcerptText||r.excerpt||r.summary).slice(0,240)}`).join('\n')}`;
      const r=await llm.answer(ctxText,`${query}（記録の範囲で簡潔に要約）`);
      const sources=uniq.filter(x=>x.url).slice(0,2).map(x=>({title:`${sourceType(x.url)}　${x.sourceTitle||x.url}`,url:x.url}));
      if(r.status==='ok')return detail(course,'answer',{route:'llm_teacher',text:r.text,sources});
      return detail(course,'reviews',{route:'rule_teacher_reviews',title:`${own}先生の学生記録`,reports:uniq});
    }
    if(intent==='full'){
      const g=store.groups.get(course.baseKey)||{title:course.base,courses:[course]};
      const v=coverage(store,course,now);
      const ownSurnames=new Set((course.teachers||[]).map(t=>surname(t)).filter(Boolean));
      const matchesOwn=t=>Boolean(t&&ownSurnames.size&&[...ownSurnames].some(s=>String(t).includes(s)||s.includes(String(t))));
      // Pin selected teacher's exams and reviews to the top across ALL cards of "すべての情報を見る"!
      const rawExams=examCollection(store,course,{now}).items;
      const sortedExams=ownSurnames.size?[...rawExams].sort((a,b)=>(matchesOwn(b.teacher)?1:0)-(matchesOwn(a.teacher)?1:0)):rawExams;
      const ex=examSummary(course,now,sortedExams,store);
      const rawReports=[...course.reports.filter(x=>x.scope!=='teacher'),...v.titleReports].filter(x=>x.excerpt||x.summary);
      const ownReports=ownSurnames.size?rawReports.filter(x=>matchesOwn(x.teacher)):rawReports;
      const otherReports=ownSurnames.size?rawReports.filter(x=>!matchesOwn(x.teacher)):[];
      const reports=[...ownReports,...otherReports];
      const ownLabel=ownSurnames.size?`${[...ownSurnames][0]}先生`:null;
      const teacherVoicesMissing=Boolean(ownLabel&&g.courses.length>1&&ownReports.length===0&&otherReports.length>0)?ownLabel:null;
      return detail(course,'full',{route:'rule_full',exams:ex,reports,teacherVoicesMissing,trend:ex.listed.length?trendText(course,g,ex):null,analysis:course.examAnalysis||g.courses.map(x=>x.examAnalysis).find(Boolean)||null,profile:course.profiles?.[0]||null,siblings:g.courses.length-1,sectionsList:g.courses.filter(x=>x.id!==course.id).slice(0,8)});
    }
    if(intent==='showpaper'){
      const g=store.groups.get(course.baseKey)||{courses:[course]};
      const exams=examCollection(store,course,{now}).items.filter(e=>!/解答|解説|answer/i.test(e.label||'')).sort((a,b)=>examKindRank(a)-examKindRank(b)||Number(Boolean(b.restricted))-Number(Boolean(a.restricted))||(b.year||0)-(a.year||0));
      const id=e=>sourceIdOf(e);
      const photos=exams.filter(e=>/\.(jpe?g|png)$/i.test(e.label||'')&&id(e)).slice(0,4);
      if(photos.length)return detail(course,'photos',{route:'rule_showpaper_photos',title:g.title,photos:photos.map(e=>({year:e.year,teacher:e.teacher,label:e.label,id:id(e)})),rest:exams.length-photos.length});
      const pdfs=exams.filter(e=>id(e)).slice(0,5);
      if(pdfs.length)return detail(course,'answer',{route:'rule_showpaper_links',text:`${g.title}の問題は写真ではなくPDFで保存されています（${exams.length}件）。LINEの中では表示できないので、リンクから開いてください。`,sources:pdfs.map(e=>({title:`${e.year||'年度不明'} ${e.teacher||''} ${e.label||''}`.trim(),url:openUrl(e)}))});
      return detail(course,'answer',{route:'rule_showpaper_none',text:`${g.title}の問題用紙はアーカイブに収録されていません。`,sources:[]});
    }
    if(intent==='solutions'){
      const g=store.groups.get(course.baseKey)||{courses:[course]};
      const sols=[...new Map(g.courses.flatMap(x=>solutionsForCourse(x)).map(x=>[x.sourceId,x])).values()].sort((a,b)=>(b.year||0)-(a.year||0));
      const pick=solutionResult(sols,query,[...course.teachers,...(g.courses||[]).flatMap(x=>x.teachers)]);
      if(pick){remember({lastSolution:pick.sol.sourceId});prewarm(pick.sol,pick.sol.problems.slice(0,4),course);return detail(course,'solution',{route:'rule_solution',...pick})}
      return detail(course,'answer',{route:'rule_solutions_none',text:`${course.base}のAI解答はまだ作っていない。${course.exams.length?`過去問のリンクは${course.exams.length}件あり、「過去問ある？」で見られる。`:'過去問のアーカイブも未収録。'}`,sources:[]});
    }
    if(intent==='trend'&&trendFor(course.baseKey)){const g=store.groups.get(course.baseKey);return detail(course,'trend',{route:'rule_trend_analysis',title:g?.title||course.base,trend:trendFor(course.baseKey)})}
    if(intent==='trend'){const g=store.groups.get(course.baseKey);const ex=examSummary(course,now,examCollection(store,course,{now}).items,store);return detail(course,'answer',{route:'rule_trend',text:trendText(course,g,ex),sources:[]})}
    if(intent==='rate'){
      const u=course.unitRate;const v=coverage(store,course,now);
      const u25=course.unitRate2025;
      const rates=course.unitRates?.length?course.unitRates:[u25,u].filter(Boolean);
      const shown=rates.filter(x=>x.registered>=5).sort((a,b)=>b.year-a.year);
      if(shown.length){
        // Every available academic year, newest first.
        const years=shown;const parts=[`単位修得率（公式統計）　${years.map(rateYear).join('／')}`];
        const move=u&&u25&&u.registered>=10&&u25.registered>=10?(u25.rate-u.rate>=0.05?'上がっている。':u.rate-u25.rate>=0.05?'下がっている。':''):'';const cls=Math.max(u?.classes||0,u25?.classes||0);
        return detail(course,'rate',{route:'rule_rate',text:`${parts.join('。')}。${rateVerdict(years[0],store)}${move}${cls>1?`同名${cls}クラス合計。`:''}`,rates,sources:[...new Map(rates.filter(x=>x.source?.url).map(x=>[x.year,{title:x.source.title,url:x.source.url}])).values()]});
      }
      if(rates.length){const few=rates.some(x=>x.status==='few'||(Number.isFinite(x.registered)&&x.registered<5));return detail(course,'rate',{route:'rule_rate',text:few?`${course.base}の単位修得率は、履修登録が5人未満の年度は数値を表示できません。`:`${course.base}の公開統計値は不明です。`,rates,sources:[...new Map(rates.filter(x=>x.source?.url).map(x=>[x.year,{title:x.source.title,url:x.source.url}])).values()]})}
      const other=v.teacherCourses.find(x=>x.unitRate&&x.unitRate.registered>=10);
      return detail(course,'answer',{route:'rule_rate_none',text:`${course.base}は収録している公開統計に同名科目がなく、単位修得率を出せません。${other?`${v.own}先生の別の講義「${other.base}」は${unitRateText(other.unitRate)}。`:''}評価方法は「評価方法は？」で見られます。`,sources:[]});
    }
    if(intent==='schedule')return detail(course,'answer',{route:'rule_schedule',text:`${course.name}は${course.year}年度 ${course.term||''}、${course.schedule||'時限は未収録'}${course.credits?`、${course.credits}単位`:''}。${course.department?`開講は${course.department}。`:''}`,sources:course.officialUrl?[{title:'公式シラバス',url:course.officialUrl}]:[]});
    if(intent==='room')return detail(course,'answer',{route:'rule_room',text:'教室はこのデータベースに入っていない。教務システムの時間割か公式シラバスで確認できる。',sources:course.officialUrl?[{title:'公式シラバス',url:course.officialUrl}]:[]});
    if(intent==='textbook')return detail(course,'answer',{route:'rule_textbook',text:'教科書・参考書は公式シラバスの「教科書」「参考書等」の欄に載っている（このデータベースには本文を入れていない）。',sources:course.officialUrl?[{title:'公式シラバス',url:course.officialUrl}]:[]});
    if(intent==='easy'){
      const u=course.unitRate2025&&course.unitRate2025.registered>=5?course.unitRate2025:course.unitRate&&course.unitRate.registered>=5?course.unitRate:null;
      const g=store.groups.get(course.baseKey);const recs=(g?groupReports(g):course.reports).filter(r=>r.excerpt||r.summary);const tags=[...new Set((g?g.courses:[course]).flatMap(x=>x.reportTags||[]))];
      const parts=[u?`単位修得率は${Math.round(u.rate*1000)/10}%（${u.year}年度、${u.registered}人中${u.earned}人）。`:'単位修得率の統計はない。',course.assessment?`評価は「${course.assessment.slice(0,80)}${course.assessment.length>80?'…':''}」。`:'',recs.length?`学生の記録${recs.length}件${tags.length?`（タグ：${tags.slice(0,4).join('・')}）`:''}。「評判は？」で読める。`:'学生の記録はない。'];
      return detail(course,'answer',{route:'rule_easy',text:`「楽」は一つの数字では言えない。${parts.join('')}`,sources:u?.source?[{title:u.source.title,url:u.source.url}]:[]});
    }
    if(intent==='syllabus')return detail(course,'answer',{route:'rule_syllabus',text:course.officialUrl?`${course.name}の公式シラバスです。`:`${course.name}の公式シラバスのURLは未収録です。`,sources:course.officialUrl?[{title:'公式シラバス',url:course.officialUrl}]:[]});
    if(intent==='teachers'){const g=store.groups.get(course.baseKey);const names=[...new Set(g.courses.flatMap(c=>c.teachers))];return detail(course,'answer',{route:'rule_teachers',text:`${course.name}の担当は${course.teachers.join('、')||'未収録'}です。${g.courses.length>1?`同名の講義は${g.courses.length}クラスあり、担当は${names.slice(0,12).join('、')}${names.length>12?'ほか':''}です。「他のクラス」で一覧を見られます。`:''}`,sources:[]})}
    return showCourse(course,intent);
  }
  // Explicit filters (weekday/period, term) with or without a title.
  const slot=parseSlot(rest),term=parseTerm(rest),dept=parseDept(rest),period=slot?null:parsePeriod(rest),year=parseYear(rest),weekday=slot?null:parseWeekday(rest);
  let title=rest;if(slot||period||weekday)title=strip(title,/(?:が|は|も)?(?:空いてる|あいてる|空いている|空いてます|空いて|空き|あき|暇|ひま)(?:から|ので)?/g);if(weekday)title=strip(title,weekday.raw);if(slot)title=strip(title,slot.raw);if(term)title=strip(title,term.raw);if(dept)title=strip(title,dept.raw);if(period)title=strip(title,period.raw);if(year)title=strip(title,year.raw);
  const burdens=title.match(burden)||[];if(burdens.length)title=strip(title,burden);
  if(gradAsked)title=strip(title,/(?:大学院|院)(?:の講義も|の|も|を|で|向け)?(?:含めて|含め|含む|入れて|込み)?/g);
  const burdenNote=burdens.length?`「${burdens.join('」「')}」は公式シラバスの評価方法から各自で確認してください。`:null;
  title=trimTitle(title);if(filler.test(title))title='';
  const filters={slot:slot?.value,term:term?.value,dept:dept?.value,period:period?.value,year:year?.value,weekday:weekday?.value};
  const filterLabel=[filters.dept,filters.year&&filters.year+'回生',filters.term,filters.weekday&&filters.weekday+'曜',filters.slot,filters.period&&filters.period+'限'].filter(Boolean).join(' ');
  if(!title&&(slot||term||dept||period||year||weekday)&&!current?.length){const hits=pool.filter(c=>matches(c,filters));if(hits.length)return listOf(hits,{route:'rule_global_filter',baseListIds:pool.map(c=>c.id),filters,listQuery:filterLabel,note:burdenNote});return {...base,kind:'empty',route:'rule_global_filter',message:`${filterLabel}に当たる講義はない。`}}
  // On a list of titles: the new time filter replaces one of the same kind (5限 → 1限) and is recomputed with the
  // conditions from the search the list came from. Nothing left → ask which filter to drop.
  if(!title&&(slot||term||dept||period||year||weekday)&&ctx?.listIds?.length&&!ctx?.sectionIds?.length){
    const baseIds=ctx.baseListIds?.length?ctx.baseListIds:ctx.listIds;
    const add=tfClean(filters),newTf=tfMerge(ctx.tf,add);
    const replaced=tfLabels(ctx.tf).filter(l=>!tfLabels(newTf).includes(l));
    const r=relist(baseIds,newTf,ctx.conds||[]);
    if(r.n){const note=replaced.length?`「${replaced.join('・')}」を「${tfLabels(newTf).filter(l=>!tfLabels(ctx.tf).includes(l)).join('・')}」に変えた。`:`「${filterLabel}」で絞った。`;
      const gs=groupCourses(r.courses);if(gs.length>1&&gs.length<=3){remember({conds:r.applied,tf:newTf,zeroAsk:null,baseListIds:baseIds});return recommend(r.courses,{note,conds:r.applied,tf:newTf})}
      return listOf(r.courses,{route:'rule_filter',filters,tf:newTf,conds:r.applied,baseListIds:baseIds,listQuery:ctx.listQuery&&ctx.listQuery===tfLabels(ctx.tf).join(' ')?tfLabels(newTf).join(' '):ctx.listQuery,intent:intent||ctx.intent,note:[note,burdenNote].filter(Boolean).join('')})}
    if(dept&&llm.narrow){const all=ctx.listIds.map(id=>store.byId.get(id)).filter(Boolean);const nr=await llm.narrow(all,query);if(nr.status==='ok'&&nr.courses.length)return listOf(nr.courses,{route:'llm_narrow',listQuery:ctx.listQuery,note:tidyNote(nr.note),intent:ctx.intent})}
    return zeroAsk(baseIds,ctx.tf||{},ctx.conds||[],{tf:add});
  }
  if(!title&&(slot||term||dept||period||year||weekday)&&current?.length){
    const courses=current.map(id=>store.byId.get(id)).filter(Boolean).filter(c=>matches(c,filters));
    if(courses.length)return groupCourses(courses).length>1&&groupCourses(courses).length<=3?recommend(courses,{note:`「${filterLabel}」で絞った。`}):listOf(courses,{route:'rule_filter',filters,listQuery:ctx.listQuery,intent:intent||ctx.intent,note:burdenNote});
    // 全学共通 classes carry the faculty in their class code, not in 開講部局: let the model pick those rows instead.
    if(dept&&llm.narrow){const all=current.map(id=>store.byId.get(id)).filter(Boolean);const r=await llm.narrow(all,query);if(r.status==='ok'&&r.courses.length)return listOf(r.courses,{route:'llm_narrow',listQuery:ctx.listQuery,note:tidyNote(r.note),intent:ctx.intent})}
    // A time slot that empties the list (「月曜2限」 then 「金5空いてる」) is a new search, not a narrowing.
    if(slot||weekday||period){const hits=pool.filter(c=>matches(c,filters));if(hits.length)return listOf(hits,{route:'rule_global_filter',baseListIds:pool.map(c=>c.id),filters,listQuery:filterLabel,note:`今の一覧に${filterLabel}は無いので、全体から探した。`})}
    return {...base,kind:'empty',route:'rule_filter',message:`${filterLabel}に当てはまる講義は今の一覧にない。`,chips:['一覧に戻る']};
  }
  const yearWanted=(intent==='exams'||intent==='solutions')&&title?parseExamYear(title,now):null;
  if(yearWanted)title=trimTitle(title.replace(/(?:20\d{2}|\d{2})年度?|20\d{2}|(?:令和|平成)\s*\d+年?度?|一昨年|おととし|去年|昨年|前年|今年度?|最新の?|一番新しい|いちばん新しい|最近の|一番古い/g,' '));
  const isCommentary=!intent&&COMMENTARY_GUARD.test(query)&&!store.groups.has(normalize(query))&&!/^\d{5}$/.test(query);
  if(title&&!isCommentary){
    if(intent==='exams'||intent==='solutions'||intent==='showpaper'){
      title=trimTitle(title.replace(/(?:中間|期末|定期)?(?:テスト|試験)(?:の)?$/,''));
      const archived=archiveSearchResult(store,base,title);
      const exactCourses=store.searchableCourses.filter(c=>c.baseKey===normalize(title)||c.key===normalize(title));
      if(archived&&(!exactCourses.length||exactCourses.every(c=>!c.exams.length)))return archived;
    }
    let candidates=searchCourses(store,title,pool).filter(c=>matches(c,filters));
    // Course name + cohort code (e.g. 「統計学A 1A01」): match title then narrow to that exact cohort.
    if(!candidates.length){
      const cm=String(title).normalize('NFKC').match(/(?<![A-Za-z0-9])([1-4][A-Za-zφ]\d{1,2})(?![A-Za-z0-9])/);
      if(cm){
        const code=cm[1].toUpperCase(),stem=trimTitle(String(title).normalize('NFKC').replace(cm[0],' '));
        const hasCode=c=>new RegExp(`(?<![A-Za-z0-9])${code}(?![A-Za-z0-9])`,'i').test(`${c.section||''} ${c.name||''}`);
        if(stem.length>=2){
          let byCode=searchCourses(store,stem,pool).filter(c=>matches(c,filters)&&hasCode(c));
          if(!byCode.length){
            const qm=stem.match(/^(.{2,}?)\s*(IV|III|II|I|[A-Ha-h]|[1-4]|[ⅠⅡⅢⅣ])$/);
            if(qm){
              const want=qualifierOf(qm[2]);
              byCode=searchCourses(store,qm[1],pool).filter(c=>matches(c,filters)&&hasCode(c)&&qualifierOf(String(c.base).normalize('NFKC').replace(/[(（][^)）]*[)）]/g,'').replace(/\s/g,''),true)===want);
            }
          }
          if(byCode.length){candidates=byCode;title=stem}
        }
      }
    }
    // On a fresh bare-name search, show a real numbered/topic family before the exact-title shortcut.
    // A selection from that list carries listIds, so tapping the exact base title resolves directly
    // and cannot reopen the family list indefinitely. Intents and explicit class/number requests
    // keep their existing direct-resolution behavior.
    let expandedFamily=false;
    const currentKey=course?.baseKey||ctx?.groupKey||null;
    const bareFamilyQuery=!intent&&currentKey!==normalize(title)&&!(ctx?.lastView==='groups'&&ctx?.lastQuery===query)&&
      clean(query)===clean(title)&&!yearWanted&&!slot&&!term&&!dept&&!period&&!weekday;
    if(bareFamilyQuery){const family=familyCandidates(store,title,pool);if(family.length){candidates=family;expandedFamily=true}}
    // A course name inside a longer sentence: 「線形代数の過去問ほしいんだけど全然見つからない」.
    if(!candidates.length&&Array.from(title).length>=6&&((intent&&!['schedule','room','textbook','easy'].includes(intent))||/講義|授業|科目|過去問|単位|評判|シラバス|試験|テスト|exam|test|course|class|syllabus/i.test(query))){
      for(const sg of title.split(/(?:んだけど|けれど|けど|ほしい|欲しい|見つからない|ないし|って|から|まで|の|は|が|を|に|で|と|も|、|。|！|!|？|\?|\s)+/).map(x=>x.trim()).filter(x=>Array.from(x).length>=2)){
        // Words that are about exams or the conversation itself never name a course on their own.
        if(/^(?:ねえ|ねぇ|なあ|おい|これ|それ|あれ|この|その|あの|前|次|やつ|もの|テスト|試験|過去問|講義|授業|科目|先生|単位|評判|シラバス|期末|中間|問題|答え|解答|解説|全然|どう|なんで|ほんと|本当)+$/.test(sg))continue;
        const n=normalize(sg);const hit=searchCourses(store,sg,pool).filter(c=>matches(c,filters)&&(aliases[sg]||c.baseKey.startsWith(n)||c.key.startsWith(n)));
        if(hit.length){candidates=hit;title=sg;break}
      }
    }
    // 「微積の演習問題」: the titles that have practice sets come first (only they can answer).
    if(intent==='practice'&&candidates.some(c=>c.practice?.length))candidates=candidates.filter(c=>c.practice?.length);
    // Prefer titles with past papers; faculty variants sharing identical papers count as one.
    if((intent==='exams'||intent==='solutions')&&candidates.some(c=>c.exams.length)){
      candidates=candidates.filter(c=>c.exams.length);
      const gs=groupCourses(candidates),sig=g=>[...new Set(g.courses.flatMap(c=>c.exams.map(e=>e.url)))].sort().join('|');
      if(gs.length>1&&gs.every(g=>sig(g)===sig(gs[0])))candidates=gs[0].courses;
    }
    // Fragments left from a follow-up question only match another course from its prefix or alias.
    const titleRoman=title.replace(/([1-4])([A-Da-d])/g,(_,n,l)=>['','I','II','III','IV'][Number(n)]+l.toUpperCase());
    if(intent&&(course||ctx?.groupKey)){const ns=[title,titleRoman,...(aliases[title]||[])].map(normalize).filter(Boolean);candidates=candidates.filter(c=>ns.some(n=>c.baseKey.startsWith(n)||c.key.startsWith(n)||n===c.lectureKey))}
    if(candidates.length){
      if((intent==='exams'||intent==='solutions'||intent==='showpaper')&&candidates.every(c=>!c.exams.length)){
        const archived=archiveSearchResult(store,base,title);if(archived)return archived;
      }
      const exactKeys=new Set([normalize(title),normalize(titleRoman)]);
      const exactBase=expandedFamily?[]:candidates.filter(c=>exactKeys.has(c.baseKey)||exactKeys.has(c.key));
      if(exactBase.length)candidates=exactBase;
      const r=await listOf(candidates,{route:slot||term||dept?'rule_filter':'rule_title',filters,intent:intent||ctx?.intent||null,note:burdenNote,listQuery:title});
      // The title resolved to one course or title and a year was named: go straight to that year.
      if(yearWanted&&['exams','solution','answer','sections','detail'].includes(r?.kind)&&(r.course||r.group)){if(r.group)remember({groupKey:r.group.key});return route(`${yearWanted.year?yearWanted.year+'年':yearWanted.newest?'最新':'一番古い'}の過去問`,store,{llm,now,userId,sessions,classified:true})}
      return r;
    }
  }else if(slot||term||dept||weekday){
    const courses=pool.filter(c=>matches(c,filters));
    if(courses.length)return listOf(courses,{route:'rule_filter',filters,intent,note:burdenNote,listQuery:[filters.dept,filters.term,filters.slot].filter(Boolean).join(' ')});
  }
  // A consultation no rule placed: the model picks among the nearest prepared answers (one call, instead of the classifier's).
  if(FAQ_CUE.test(query)&&!intentOnly(query)&&llm.pickFaq){
    const near=nearestFaqs(query,{courseTitle:course?.base});
    if(near.length){const r=await llm.pickFaq(query,near).catch(()=>({status:'unavailable'}));if(r.status==='ok'&&r.faq)return faqResult(r.faq,'faq_model')}
  }
  // Nothing matched by title: let the model narrow the current list, or answer about the current course.
  // A name from the past-exam archives that is not this year's course (旧課程・廃止): say so and show where its exams are.
  if(title){const old=oldTitleResult(store,base,title);if(old)return old;const archived=archiveSearchResult(store,base,title);if(archived)return archived}
  // Looks like a course name that is just slightly off: offer the nearest titles before any model call.
  if(title&&!narrowingLike.test(query)&&!questionLike.test(query)&&!intent){const similar=suggestTitles(store,title,5,gradAsked);if(similar.length)return {...base,kind:'suggest',route:'suggest',message:`「${query}」そのものは見つかりませんでした。近い講義名：`,titles:similar}}
  // A wish about how a course is graded: translate to a filter and apply it to the current list, else the whole catalog.
  if(/楽|らく|ラク|簡単|かんたん|ゆるい|緩い|ちょろい/.test(query)&&!/出席|レポート|試験|テスト|暗記|発表|計算|指名|単位|限|取得率|取りやすい|言われ|いわれ|評判|口コミ|タグ|記録|らしい/.test(query)&&!course&&!ctx?.groupKey)return {...base,kind:'howto',route:'rule_easy_axes',message:'「楽」は一つの尺度ではない。どれか選べ。',items:['出席が軽い講義','レポートだけの講義','試験だけの講義','発表がない講義','持ち込み可の講義','単位が取りやすい講義']};
  const wantsSearch=!narrowingLike.test(query)&&(!(course||ctx?.groupKey)||searchLike.test(query));
  // Classification runs alongside the criteria call: the two models answer in parallel, so an off-topic line costs one round trip.
  // LOCAL_INTENT_ORDER=first asks the local model before the cloud; 'fallback' (default) only when the cloud cannot answer.
  const classify=async()=>{const o={hasCourse:Boolean(course),hasList:Boolean(current?.length)};const where=course?'course':current?.length?'list':'';
    // Stage 1, the index: a phrasing seen before (or close to a seed) is labelled in milliseconds, no model at all.
    const hit=lookupIntent(query,where);
    if(hit)return {status:'ok',intent:hit.label,phrase:INTENT_PHRASES[hit.label]||null,topic:'',model:`index:${hit.how}`,score:hit.score};
    // Stage 2, the light classifier (character n-grams, under a millisecond); only fast-path concrete DB actions,
    // never hijack open conversational lines (like 「普通に話せる？」) into a canned capabilities wall.
    const light=lightClassify(query);
    const lightConversational=light&&['capabilities','service_info','greeting','other','offtopic_chat'].includes(light.label);
    if(light&&!lightConversational&&!((['search','question'].includes(light.label)||INTENT_PHRASES[light.label])&&!course&&!current?.length))return {status:'ok',intent:light.label,phrase:INTENT_PHRASES[light.label]||null,topic:'',model:'light',score:Math.round(light.p*100)/100};
    const keep=(r,src)=>{if(r?.status==='ok'&&r.intent)learnIntent(query,r.intent,where,src);return r};
    const local=async()=>llm.localIntent?llm.localIntent(query,o).then(r=>keep(r,'local')).catch(()=>({status:'unavailable'})):{status:'unavailable'};
    const cloud=async()=>llm.intent?llm.intent(query,o).then(r=>keep(r,'cloud')).catch(()=>({status:'unavailable'})):{status:'unavailable'};
    // The local label must lead somewhere: 'search'/'question' with nothing on screen are handed to the cloud; 'other' goes straight to the free reply.
    // A label about a course (過去問, 解説, 評判 …) or a search/question means nothing with no course or list on screen.
    const actionable=a=>a.status==='ok'&&!((['search','question'].includes(a.intent)||a.phrase)&&!course&&!current?.length);
    if((process.env.LOCAL_INTENT_ORDER||'fallback')==='first'){const a=await local();if(actionable(a))return a;const b=await cloud();return b.status==='ok'?b:(a.status==='ok'?{...a,intent:'other'}:b)}
    const b=await cloud();return b.status==='ok'?b:local()};
  const intentP=!classified&&(llm.localIntent||llm.intent)?classify().catch(()=>({status:'unavailable'})):null;
  if(wantsSearch&&llm.criteria){
    const r=await llm.criteria(query);
    if(r.status==='ok'&&r.understood){
      const q=r.criteria;
      let pool_=current?.length?current.map(id=>store.byId.get(id)).filter(Boolean):pool;
      if(q.title){const byTitle=searchCourses(store,q.title,pool);if(byTitle.length)pool_=byTitle}
      let hits=pool_.filter(c=>matchesCriteria(c,q)).filter(c=>matches(c,filters));
      const rate=c=>c.unitRate?.rate??-1;
      if(q.rate)hits=[...hits].sort((a,b)=>(q.rate==='high'?rate(b)-rate(a):rate(a)-rate(b))||(b.unitRate?.registered??0)-(a.unitRate?.registered??0));
      const label=criteriaLabel(q);
      remember({criteria:q});
      if(hits.length)return listOf(hits,{route:'llm_criteria',listQuery:q.title||ctx?.listQuery||'条件検索',note:`条件: ${label}${q.tags?.length?'（学生の記録のタグも含む）':q.rate?'（2024年度公式統計）':'（公式シラバスの評価方法の記載から判定）'}`,filters,showRate:Boolean(q.rate),criteria:q});
      return {...base,kind:'empty',route:'llm_criteria',message:`「${label}」に当てはまる講義は${current?.length?'今の一覧には':''}見つかりませんでした。`,chips:current?.length?['全体から探す','一覧に戻る']:null};
    }
  }
  // Rules missed: let the model say what kind of message this is before the catalog gets involved.
  if(intentP){
    const r=await intentP;
    if(r.status==='ok'){
      if(r.intent==='terms')return termsResult({specific:TERMS_TOPIC_ASK.test(query)});
      if(r.intent==='service_info'){
        clearCourseContext();
        const generated=llm.answer?await llm.answer(`${OFFTOPIC.capabilities}\n\n${termsText()}`,`上の説明と利用規約だけを根拠に答える。\n質問: ${query}`).catch(()=>({status:'unavailable'})):{status:'unavailable'};
        if(generated.status==='ok'&&generated.grounded!==false&&!/その用途ではない|できることは狭い/.test(generated.text))return {...base,kind:'answer',route:'rule_service_info',course:null,text:generated.text,sources:[{title:'利用規約',url:TERMS_URL}],courses:[]};
        if(llm.free&&llmMode()!=='off'){
          const f=await llm.free(query,dbFacts(store),{memoryNote:chatMemNote,history}).catch(()=>({status:'unavailable'}));
          if(f.status==='ok')return {...base,kind:'clarify',route:'llm_free',conversational:true,starterQuick:true,voiced:true,message:f.text,chips:[]};
        }
        return {...base,kind:'howto',route:'capabilities',message:OFFTOPIC.capabilities,courses:[]};
      }
      if(r.intent==='contact'){clearCourseContext();return {...base,kind:'howto',route:'contact',label:'問い合わせ先',message:'要望・不具合はLINEメニューの「要望・不具合」から送ってください。',items:['要望・不具合','利用規約について'],courses:[]}}
      if(r.intent==='post_info')return route('評価投稿の方法',store,{...opts,classified:true});
      if(r.phrase&&(course||current?.length||r.intent==='random_exam'))return route(r.phrase,store,{...opts,classified:true});
      if(r.intent==='capabilities'){
        // Free-form questions classified as capabilities (e.g. 「君って自分が何改善されたか知ってるん？」) must be answered by llm.free instead of dumping a canned wall.
        if(llm.free&&llmMode()!=='off'){
          const f=await llm.free(query,dbFacts(store),{memoryNote:chatMemNote,history}).catch(()=>({status:'unavailable'}));
          if(f.status==='ok')return {...base,kind:'clarify',route:'llm_free',conversational:true,starterQuick:true,voiced:true,message:f.text,chips:[]};
        }
        return {...base,kind:'howto',route:'capabilities',message:OFFTOPIC.capabilities};
      }
      // Nobody could label it: the LLM replies naturally (course facts only from the facts it is given).
      // A search that found nothing by now, or a question with nothing on screen, is also answered freely.
      const nothingToAct=(r.intent==='search')||((r.intent==='question'||(r.phrase&&r.intent!=='random_exam'))&&!course&&!current?.length);
      if(['other','offtopic_general','offtopic_chat','greeting'].includes(r.intent)||nothingToAct){
        if(activeTopic&&llm.discuss&&llmMode()!=='off')return runTopicReply(activeTopic,{isFollowUp:true});
        if(!course&&!ctx?.groupKey&&/(?:について語|どう.{0,12}と思う|どう思う|どう考える|存在意義|実態|べきだと思う|意味ある|意義ある|議論しよう|意見は？|どう影響|どうなる)/.test(query)&&llm.discuss&&llmMode()!=='off'){
          const frontierAllowed=frontierQuota?await frontierQuota.allow(userId).catch(()=>true):true;
          const d=await llm.discuss(query,'Web検索は行わず、一般的な知識の範囲で整理して答える。',{memoryNote:chatMemNote,history,useFrontier:true,frontierAllowed}).catch(()=>({status:'unavailable',frontierLimited:!frontierAllowed}));
          if(d.status==='ok'){
            return {...base,kind:'clarify',route:'llm_topic',conversational:true,starterQuick:true,frontierLimited:Boolean(d.frontierLimited),voiced:true,message:d.text,chips:[]};
          }
        }
        clearCourseContext();const f=llm.free?await llm.free(query,dbFacts(store),{memoryNote:chatMemNote,history}).catch(()=>({status:'unavailable'})):{status:'unavailable'};if(f.status==='ok')return {...base,kind:'clarify',route:'llm_free',conversational:['offtopic_general','offtopic_chat','greeting'].includes(r.intent)||isCommentary,starterQuick:true,voiced:true,message:f.text,chips:[]};return r.intent==='offtopic_general'?refuse('offtopic_general',generalTemplate(r.topic)):refuse('not_course',OFFTOPIC.other);
      }
      if(OFFTOPIC[r.intent])return refuse(r.intent,OFFTOPIC[r.intent]);
      if(r.intent==='question'&&!course&&!current?.length)return {...base,kind:'clarify',route:'question_without_course',message:'どの講義のこと？講義名か科目番号を送ってね。'};
    }
  }
  const group=!course&&ctx?.groupKey?store.groups.get(ctx.groupKey):null;
  if(group&&!narrowingLike.test(query)&&(questionLike.test(query)||Array.from(query).length>=4)){
    const rep=group.courses.find(c=>c.exams.length||c.reports.length)||group.courses[0];
    const r=await llm.answer(courseContext(rep,now,group),query,{memoryNote:memNote});
    if(r.status==='ok'){const sources=groupReports(group).filter(x=>x.url).slice(0,1).map(x=>({title:x.sourceTitle||'学生の記録',url:x.url}));return {...base,kind:'answer',route:'llm_group_answer',course:rep,courses:[rep],title:group.title,groupLevel:true,siblings:group.courses.length-1,text:r.text,sources}}
    if(questionLike.test(query))return {...base,kind:'clarify',route:'llm_unavailable',message:`${llmMode()==='off'?'いまは規則だけで答えている。':''}その聞き方には答えを作れない。${group.title}について即答できるのはこれ：`,chips:['過去問ある？','評判は？','単位取得率は？','傾向は変わった？','一覧に戻る']};
  }
  if(current?.length&&(narrowingLike.test(query)||!course)){
    const courses=current.map(id=>store.byId.get(id)).filter(Boolean);
    const r=await llm.narrow(courses,query);
    if(r.status==='ok'&&r.courses.length)return listOf(r.courses,{route:'llm_narrow',listQuery:ctx.listQuery,note:tidyNote(r.note),intent:ctx.intent});
    if(r.status==='ok')return {...base,kind:'empty',route:'llm_narrow',message:'その条件に合う講義は今の一覧にありませんでした。',chips:['一覧に戻る']};
    return {...base,kind:'clarify',route:'llm_unavailable',message:`${llmMode()==='off'?'いまは規則だけで答えている。':''}その言い方では絞れなかった。学部・回生・曜日・条件を短く：`,chips:['工学部','1回生','前期だけ','出席が軽い','レポートだけ','一覧に戻る']};
  }
  if(course&&(questionLike.test(query)||intent||Array.from(query).length>=4)){
    const r=await llm.answer(courseContext(course,now),query,{memoryNote:memNote});
    if(r.status==='ok'){
      if((r.grounded===false||/その用途ではない|ここで絞れるのは科目だけ/.test(r.text))&&llm.free&&llmMode()!=='off'){
        clearCourseContext();
        const f=await llm.free(query,dbFacts(store),{memoryNote:chatMemNote,history}).catch(()=>({status:'unavailable'}));
        if(f.status==='ok')return {...base,kind:'clarify',route:'llm_free',conversational:true,starterQuick:true,voiced:true,message:f.text,chips:[]};
      }
      const sources=[];if(course.officialUrl)sources.push({title:'公式シラバス',url:course.officialUrl});
      for(const rep of course.reports.filter(x=>x.url).slice(0,1))sources.push({title:rep.sourceTitle||'学生の記録',url:rep.url});
      remember({lastSources:sources});
      return detail(course,'answer',{route:r.escalated?'llm_answer_escalated':'llm_answer',text:r.text,sources});
    }
    if(questionLike.test(query)||intent)return {...base,kind:'clarify',route:'llm_unavailable',course,message:`${llmMode()==='off'?'いまは規則だけで答えている。':''}その聞き方には答えを作れない。${course.base}について即答できるのはこれ：`,chips:['評価方法は？','過去問ある？','評判は？','単位取得率は？','先生はどんな人？']};
  }
  if(!isCommentary){
    const old=oldTitleResult(store,base,title||query);if(old)return old;
    const archived=archiveSearchResult(store,base,title||query);if(archived)return archived;
    const similar=suggestTitles(store,title||query,5,gradAsked);
    if(similar.length)return {...base,kind:'suggest',route:'suggest',message:`「${query}」そのものは見つかりませんでした。近い講義名：`,titles:similar};
  }
  if(activeTopic&&llm.discuss&&llmMode()!=='off')return runTopicReply(activeTopic,{isFollowUp:true});
  // Uncurated critical/opinion topic: route to frontier discuss (honestly noting no live web search, subject to frontierQuota).
  if(!course&&!ctx?.groupKey&&/(?:について語|どう.{0,12}と思う|どう思う|どう考える|存在意義|実態|べきだと思う|意味ある|意義ある|議論しよう|意見は？|どう影響|どうなる)/.test(query)&&llm.discuss&&llmMode()!=='off'){
    const frontierAllowed=frontierQuota?await frontierQuota.allow(userId).catch(()=>true):true;
    const d=await llm.discuss(query,'Web検索は行わず、一般的な知識の範囲で整理して答える。',{memoryNote:chatMemNote,history,useFrontier:true,frontierAllowed}).catch(()=>({status:'unavailable',frontierLimited:!frontierAllowed}));
    if(d.status==='ok'){
      return {...base,kind:'clarify',route:'llm_topic',conversational:true,starterQuick:true,frontierLimited:Boolean(d.frontierLimited),voiced:true,message:d.text,chips:[]};
    }
  }
  if(llm.free&&llmMode()!=='off'){
    const f=await llm.free(query,dbFacts(store),{memoryNote:chatMemNote,history}).catch(()=>({status:'unavailable'}));
    if(f.status==='ok')return {...base,kind:'clarify',route:'llm_free',conversational:true,starterQuick:true,voiced:true,message:f.text,chips:[]};
  }
  const fallback=`「${query}」に当たる講義名はない。略称や科目番号でも引ける。`;
  return {...base,kind:'empty',route:'empty',message:fallback};
}
