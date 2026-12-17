// Plain-text rendering of a route result (CLI, altText, tests). Only supplied records become text.
import {footprintLine} from '../peers/footprint.mjs';
import {flexMessages} from './flex.mjs';
import {problemLabel} from '../exams/problemref.mjs';
import {openUrl} from '../exams/hosted.mjs';
import {cleanTeachers,teacherLabel} from '../courses/teacher-name.mjs';
export const labels = {assessment_components:'評価', attendance_requirement:'出席', presentation:'発表', weekly_work:'毎週課題', submitted_work:'提出物', exam:'試験', quizzes:'小テスト', memorization:'暗記', cold_call:'指名', group_work:'グループ作業'};
export const flagLabels={F:'期末試験',M:'中間試験',E:'試験',R:'レポート',P:'発表',A:'出席',W:'毎週課題',Q:'小テスト'};
export const flagText=f=>{const set=[...String(f||'')];return set.filter(x=>x!=='E'||!(set.includes('F')||set.includes('M'))).map(x=>flagLabels[x]).filter(Boolean).join('・')};
export const short=(s,n=650)=>{const a=Array.from(String(s??''));return a.length>n?a.slice(0,n-1).join('')+'…':a.join('')};
// A reply that is only an internal token (undefined, null, [object Object], ok…) must never reach the person.
const INTERNAL_ONLY=/^(?:undefined|null|true|false|nan|ok|error|success|done|\[object object\]|object|\[\]|\{\})$/i;
export const humanOr=(msg,fallback='')=>{const s=String(msg??'').trim();return s&&!INTERNAL_ONLY.test(s)?s:fallback};
export const meta=c=>[c.year&&`${c.year}年度`,c.term,c.schedule,c.credits&&`${c.credits}単位`].filter(Boolean).join('　');
export function availableExams(exams,now=Date.now()) {
  return exams.filter(e=>e.access?.status==='verified_content' && e.access.url===e.url && e.access.contentHash && now-Date.parse(e.access.checkedAt)>=0 && now-Date.parse(e.access.checkedAt)<7*86400000 && /^https:\/\//.test(e.url));
}
export function header(c){const ts=cleanTeachers(c.teachers);return [c.name,meta(c),c.department,ts.length&&`担当　${ts.join(' / ')}`,c.lectureNo&&`科目番号　${c.lectureNo}`].filter(Boolean).join('\n')}
export function formatResult(r){
  const c=r.course;
  switch(r.kind){
    case 'capabilities':return 'できること：講義名や略称で探す（微積）／条件で探す（出席が軽い講義、レポートだけの講義）／講義を選んで聞く（評価方法は？ 過去問ある？ 評判は？ 先生はどんな人？ 公式シラバス）';
    case 'welcome':return r.message||`${r.totals?.exams?`過去問 ${r.totals.exams.toLocaleString('en-US')}件（${r.totals.courses.toLocaleString('en-US')}講義）${r.totals.solved?`・AI解説 ${r.totals.solved.toLocaleString('en-US')}件`:''}\n`:''}講義名でも、条件でも、そのまま送って。例：微積／出席が軽い講義`;
    case 'answer_gate':return r.message;
    case 'clarify':return r.searchedLine?`${r.message}

${r.searchedLine}`:r.message;
    case 'howto':if(r.items)return [r.label,r.message,...r.items.map(x=>typeof x==='string'?x:x?.label)].filter(Boolean).join('\n');return [r.message,'講義名で：微積／線形代数／心理学','条件で：出席が軽い講義／レポートだけの講義／2限が空いてる／工学部1回生','講義を選んだ後で：評価方法は？／過去問ある？／評判は？'].filter(Boolean).join('\n');
    case 'empty':return r.message||'該当する講義　0件';
    case 'suggest':return [r.message,...r.titles].join('\n');
    case 'groups':{const compact=!r.expanded&&r.groupTotal>3&&(r.offset||0)===0;const shown=compact?r.groups.slice(0,3):r.groups;return [`「${r.listQuery}」の講義　${r.groupTotal}種類（${r.total}クラス）`,r.note,...shown.map(g=>g.courses.length>1?`${g.title}　${g.courses.length}クラス`:g.title),compact?`ほか${r.groupTotal-3}種類は「一覧を見る」`:r.next?'続きは「次」':null,r.condLine].filter(Boolean).join('\n')}
    case 'recommend':return [r.message,r.note,...r.groups.map(g=>g.courses.length>1?`${g.title}　${g.courses.length}クラス`:g.title),r.condLine].filter(Boolean).join('\n');
    case 'full':return [c.name,c.assessment||'評価方法の本文は未収録',`過去問 ${r.exams.listed.length}件`,`学生の記録 ${r.reports.length}件`,r.analysis?.summary||r.trend||null].filter(Boolean).join('\n');
    case 'solution':{const allUnrev=r.sol.problems.length>1&&r.sol.problems.every(p=>/未査読/.test(p.status||'未査読'));return [`${r.title||c.base}　${r.sol.year||''}年 ${r.sol.teacher||''}`,r.sol.editorial?.headline,allUnrev?`全${r.sol.problems.length}問（AI解答・未査読）`:r.sol.problems.map(p=>`${problemLabel(p.id)}　${p.status||'未査読'}`).join(' / ')].filter(Boolean).join('\n')}
    case 'quotes':return [r.message,...r.items.map(x=>`${x.title}：${x.quote?x.quote.where+'「'+x.quote.text+'…」':''}`)].join('\n');
    case 'practice':return [`${r.title||c.name}　演習問題と解答例 ${r.sets.length}回分（先生の公開ページ）`,...r.sets.slice(0,10).map(x=>`${x.year} ${x.teacher||''} ${x.session}${x.classGroup?'（'+x.classGroup+'）':''}　${(x.files.find(f=>/problem|homework/.test(f.kind))||{}).url||''}`)].join('\n');
    case 'solution_text':return `${problemLabel(r.problem.id)}の解説`;
    case 'solution_hint':return `${problemLabel(r.problem.id)}のヒント`;
    case 'service_link':return `${r.notice?r.notice+'\n':''}${r.title?r.title+'　':''}${r.sub}　${r.url}`;
    case 'study':return studyText(r);
    case 'trend':return [`${r.title||''}　過去問の傾向`,r.trend.summary,...(r.trend.stable||[]).slice(0,4).map(s=>`毎年：${s.topic}`),...(r.trend.changes||[]).slice(0,3).map(c=>`変化（${c.when}）：${c.what}`)].join('\n');
    case 'related_exams':{const x=r.related;return [r.sol?`関連する過去問（${r.sol.year||''}年 ${r.sol.teacher||''} の紙から）`:`${r.title||''}　AI解答がある過去問`,x.sameCourse.length&&`${r.sol?'同じ講義のほかの年度':'年度'}：${x.sameCourse.map(y=>`${y.year||'?'} ${y.teacher||''}`).join('、')}`,x.sameTeacher.length&&`${teacherLabel(x.teacher)||'この先生'}の別の講義：${x.sameTeacher.map(y=>`${x.titleOf(y)} ${y.year||''}`).join('、')}`,x.related.length&&`関連する講義：${x.related.map(y=>`${x.titleOf(y)} ${y.year||''}`).join('、')}`,x.unsolvedTotal&&`解答はまだ・原本のみ：${x.unsolvedTotal}件`].filter(Boolean).join('\n')||'関連する過去問はまだない。'}
    case 'solution_answers':return r.problems.map(p=>`${problemLabel(p.id)}の答え：${Object.entries(p.final||{}).map(([k,v])=>(k?k+' ':'')+String(v).slice(0,60)).join(' ／ ')||'記述（解説を見る）'}`).join('\n');
    case 'solution_image':return `${problemLabel(r.problem.id)}の画像`;
    case 'solution_images':return r.problems.map(p=>`${problemLabel(p.id)}${r.withAnswers===false?'':'と答え'}`).join('\n');
    case 'conditions':return [r.condLine,...r.menu.map(g=>`${g.group}：${g.items.join('／')}`)].filter(Boolean).join('\n');
    case 'compare':return r.items.map(x=>`${x.title}：${x.line}`).join('\n');
    case 'sections':return [`${r.group.title}　${r.total}クラス`,r.note,...r.courses.map(c=>[c.section||c.name,c.schedule,cleanTeachers(c.teachers).join(' / '),c.lectureNo&&`科目番号 ${c.lectureNo}`].filter(Boolean).join('　'))].filter(Boolean).join('\n');
    case 'detail':return [header(c),flagText(c.flags)&&`評価　${flagText(c.flags)}`,c.unitRate&&c.unitRate.registered>=5&&`単位修得率　${Math.round(c.unitRate.rate*1000)/10}%（${c.unitRate.year}年度）`].filter(Boolean).join('\n');
    case 'assessment':return [c.name,'評価方法（公式シラバス）',c.assessment||'評価方法の本文は未収録です。',c.officialUrl].filter(Boolean).join('\n');
    case 'exams':{
      const v=r.verified,l=r.listed;
      if(!l.length)return `${r.title||c.name}\n過去問アーカイブ　収録なし`;
      const lines=[`${r.title||c.name}`,r.note,`過去問アーカイブ　${l.length}件（${r.years[0]===r.years[r.years.length-1]?r.years[0]:`${r.years[0]}〜${r.years[r.years.length-1]}`}年）`,v.length?`本文確認済み　${v.length}件`:null];
      lines.push(...l.slice(0,8).map(e=>`${e.year??'年度不明'}${e.teacher?`　${e.teacher}`:''}　${e.label}${v.includes(e)?'　✓':''}${e.attributionNote?'\n'+e.attributionNote:''}\n${e.restricted?e.copyrightNotice:openUrl(e)}`));
      return lines.filter(Boolean).join('\n');
    }
    case 'reference_list':return [r.warning,`${r.title}の参考資料`,`${r.offset+1}〜${r.offset+r.items.length}件／全${r.total}件`,...r.items.map(x=>`${x.course.base||x.course.name}／${x.kind} ${x.paper.year||'年度不明'} ${x.paper.teacher||''}\n${x.paper.label||''}\n${openUrl(x.paper)}`)].join('\n');
    case 'reviews':{
      if(!r.reports.length)return `${r.title||c.name}\n学生の記録　${c.externalReviews?.length?`外部レビュー ${c.externalReviews.reduce((a,l)=>a+l.count,0)}件（リンク）`:'収録なし'}`;
      const original=x=>x.fullText||x.sourceExcerpt||(x.sourceExcerptVerified?x.excerpt:'');
      return [r.title||c.name,r.reviewList?`学生の記録 ${r.reports.length}件`:`学生の記録 ${r.reports.length}件`,...(r.reviewList?r.reports.slice((r.reviewListPage||0)*12,(r.reviewListPage||0)*12+12):r.displayReports||r.reports.slice(0,3)).map(x=>[`${x.kindLabel||'学生の記録'}　${x.year?`${x.year}年度`:'年度不明'}${x.teacher?`　${x.teacher}`:''}${x.relationship&&x.relationship!=='exact_offering'?'　一致未確認':''}`,x.fullHeading||x.sourceTitle||x.title,original(x),x.url].filter(Boolean).join('\n')),r.reviewList&&((r.reviewListPage||0)+1)*12<r.reports.length?'続きの一覧':'一覧（タップして横にスワイプ）'].filter(Boolean).join('\n\n');
    }
    case 'evidence':return [c.name,'根拠',r.method,...r.items.flatMap(it=>[it.head,...it.lines,it.url])].filter(Boolean).join('\n');
    case 'photos':return [r.title||c.name,`問題用紙の写真 ${r.photos.length}枚`,...r.photos.map(ph=>`${ph.year??'年度不明'} ${ph.teacher||''} ${ph.label}`)].join('\n');
    case 'answer':return [r.text,...(r.sources||[]).map(s=>`${s.title}\n${s.url}`)].join('\n');
    case 'rate':{
      const rows=(r.rates||[]).map(x=>x.registered!=null&&x.registered<5
        ?`${x.year}年度　—　5人未満のため非表示`
        :`${x.year}年度　履修 ${x.registered??'不明'}人　修得 ${x.earned??'不明'}人　修得率 ${Number.isFinite(x.rate)?`${Math.round(x.rate*1000)/10}%`:'不明'}`);
      return [r.text,'年度　履修登録　単位修得　修得率',...rows,...(r.sources||[]).map(s=>`${s.title}\n${s.url}`)].filter(Boolean).join('\n');
    }
    case 'coursemap':return [r.message,footprintLine(r.footprint),...(r.matrix?.rows||[]).map(x=>`${x.teacher}　${x.total}件`),r.voices?`みんなの声 ${r.voices.count}件`:'',...(r.relatedTitles||[]).map(x=>`ほかの近い講義：${x.title}`)].filter(Boolean).join('\n');
    case 'coursemaps':return [r.message,...(r.items||[]).map(x=>`${x.title}　過去問 ${x.exams}件${x.solved?`・AI解説 ${x.solved}件`:''}・みんなの声 ${x.reviews}件`)].join('\n');
    default:return '該当する講義　0件';
  }
}
// Study shelf (features/study/study.mjs) as plain text for altText and CLI output.
function studyText(r){
  const L=r.lesson,rawP=r.path||'';
  let subP=rawP.replace(/^hub\/資料(?:\/(?:小テストや課題|補助教材|小テスト・宿題・資料))?\/?/,'').replace(/^資料\/?/,'').trim();
  if(r.part==='course_materials'&&r.title)subP=r.title;
  else if(r.part==='course_assessments'&&r.title)subP=`${r.title} / 課題`;
  else if(/course-/i.test(subP))subP=r.title||'講義資料';
  const P=subP?`教材・資料 / ${subP}`:'教材・資料';
  if(r.about)return `${P}/説明`;
  switch(r.part){
    case 'root':return `${P}　${(r.subjects||[]).map(s=>s.name).join('／')}`;
    case 'quiz':case 'aid':return `${P}　${(r.subjects||[]).map(s=>s.name).join('／')}`;
    case 'soudan':return `${P}　${(r.cats||[]).map(c=>c.name).join('／')}`;
    case 'soudan_cat':return `${P}　${(r.items||[]).join('／')}`;
    case 'soudan_item':return `${P}　${r.faq?.answer||''}`;
    case 'books':return `${P}　${(r.books||[]).map(b=>b.label).join('／')}`;
    case 'en_menu':return `${P}　単語／リスニング（前期・後期）`;
    case 'en_lterm':return `${P}　${(r.books||[]).map(b=>b.label+(b.status?`（${b.status}）`:b.source?`（${b.source}）`:'')).join('／')}`;
    case 'phys':return `${P}　${(r.parts||[]).map(x=>`${x}（現在つくり中）`).join('／')}`;
    case 'math':return `${P}　公開問題／過去問`;
    case 'sched':return `${P}　今日 ${r.today}${(r.todayItems||[]).map(e=>`／今日：${e.title}`).join('')}${(r.next||[]).map(e=>`／${e.start} ${e.title}`).join('')}`;
    case 'sched_all':return `${P}　${(r.events||[]).map(e=>`${e.start} ${e.title}`).join('／')}`;
    case 'lang':case 'language_records':return r.items?`${P}　資料 ${r.offset+1}〜${Math.min(r.offset+r.items.length,r.total)}件／全${r.total}件：${r.items.map(x=>`${x.title||''}${x.url?'（出典リンク）':''}`).join('／')}`:`${P}　${r.message||''}`;
    case 'language_record':return `${P}　${r.item?.title||'教材情報'}${r.item?.url?'／原典リンク':''}`;
    case 'language_none':return `${P}　${r.message||'公開資料は未収録'}`;
    case 'math_pick':return `${P}　${(r.courses||[]).join('／')}`;
    case 'en_lterms':return `${P}　${(r.terms||[]).map(x=>x.term).join('／')}`;
    case 'en_listen':return `${P}　${r.term||''} ${r.label||''}${r.source?`（${r.source}）`:''}：${(r.units||[]).map(u=>`${u.name} ${u.title}`).join('／')}${(r.patterns||[]).length?`／${r.patterns.map(b=>b.label).join('／')}（出典不明）`:''}`;
    case 'en_laudio':return `${P}　${(r.audio||[]).map(a=>a.name).join('／')}`;
    case 'wip':return `${P}　${r.note||'現在つくり中'}`;
    case 'en_lunit':return `${P}　${(r.items||[]).length}問${r.listMode?`（${{problem:'問題',hint:'ヒント',answer:'答え'}[r.view]}）`:''}`;
    case 'en_lscript':return `${P}　${(r.script||[]).map(s=>s.title).join('／')}`;
    case 'en_litem':return `${P}　${r.item.q}${r.view!=='problem'?`\nヒント：${r.item.hint}`:''}${r.view==='answer'?`\n答え：${r.item.answer}`:''}`;
    case 'en_sets':return `${P}　${(r.sets||[]).join('／')}`;
    case 'en_set':return `${P}　日→英／英→日／穴埋め／一覧`;
    case 'en_list':return `${P}　${r.words.slice(0,10).map(w=>`${w.no} ${w.word} ${w.ja}`).join('、')}…`;
    case 'en_q':return `${P}　${r.mode==='je'?r.word.ja:r.mode==='ej'?r.word.word:r.word.blank}`;
    case 'en_a':return `${P}　${r.mode==='je'?r.word.word:r.mode==='ej'?r.word.ja:(r.word.answer||r.word.word)}`;
    case 'en_end':return `${P}　ここまで`;
    case 'subject':return `${P}　${(r.subjectInfo?.practice||[]).map(()=>'演習').join('／')}`;
    case 'lessons':return `${P}　第${r.lessons[0].n}〜${r.lessons[r.lessons.length-1].n}課`;
    case 'lesson':return `${P}　単語／リスニング／宿題／宿題ヒント／宿題答え／本文`;
    case 'words':return `${P}　${L.words.map(w=>`${w.hanzi} ${w.pinyin} ${w.ja}`).join('、')}`;
    case 'listen':return `${P}　リスニング（全${r.listen.order.length}語）`;
    case 'listen_answer':return `${P}　${r.listen.order.join('、')}`;
    case 'homework':return `${P}　${L.exercises.map(e=>`練習問題${e.no}`).join('／')}`;
    case 'homework_all':return `${P}　${L.exercises.map(e=>`練習問題${e.no}`).join('／')}（${{problem:'問題',hint:'ヒント',answer:'答え'}[r.view]||'問題'}）`;
    case 'en_lmenu':return `${P}　${r.unitName||''}　問題／ヒント／答え`;
    case 'exercise':{const v=r.view,qa=r.exercise.items.some(x=>x.answer);return [P,...(v==='problem'&&!qa?[`${r.exercise.items.length}問`]:r.exercise.items.map((x,i)=>v==='problem'?`(${i+1}) ${x.hanzi}`:v==='hint'?`(${i+1}) ${qa?x.hanzi+' ':''}${x.ja}`:[`(${i+1}) ${x.hanzi}`,x.pinyin,x.ja,x.answer&&`答え ${x.answer}`].filter(Boolean).join(' ')))].join('\n')}
    case 'exercise_video':return `${P}　動画`;
    case 'text_video':return `${P}　動画`;
    case 'exercise_audio':return `${P}　音声 ${r.items.map(x=>`(${x.i})`).join('')}`;
    case 'text':return [P,...L.text.map(x=>`${x.speaker?x.speaker+'：':''}${x.hanzi}`)].join('\n');
    default:return humanOr(r.message,P);
  }
}
export function messages(result){return flexMessages(result)}
