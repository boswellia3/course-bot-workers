// LINE Flex presentation, dark navy theme. One card per turn, next steps as quick-reply questions.
import {footprintLine} from '../peers/footprint.mjs';
import {openUrl,fileLandingUrl} from '../exams/hosted.mjs';
import {formatResult,flagText,meta,short,humanOr} from './formatter.mjs';
import {sourceType,provenance,isStudentReviewRecord} from './router.mjs';
import {unitRateText,rateShort,rateYear,criteriaSnippet} from '../courses/assessment.mjs';
import {searchUrl} from '../exams/liff.mjs';
import {liffUrl} from '../exams/liffexam.mjs';
import {solutionFor,sourceIdOf,engineLabel,engineOf,alternateFor,examPageOf,hintOf} from '../exams/exampage.mjs';
import {EXAM_META_AI} from '../exams/exam-meta-ai.mjs';
import {termNote} from '../exams/paperspage.mjs';
import {problemLabel} from '../exams/problemref.mjs';
import {rateTableFlex} from '../courses/rate-table.mjs';
import {paginateExamEntries} from '../exams/exam-pagination.mjs';
import {plainMath,plainTex,plainMathBlocks} from '../exams/plainmath.mjs';
import {renderId} from '../exams/render.mjs';
import {isOperatorApprovedSourceUnknownSummary} from '../requests/review-flow.mjs';
import {audioUrl,lessonPath,ROOT,QUIZ,AID,SOUDAN,VIEWS,AUDIO_PAGE,EN_PATH,EN_WORDS as ENP,EN_MODE_SEG,EN_WORDS_NOTE,lbookPath,lunitPath} from '../study/study.mjs';
import {displayTeacherNames,buildDeterministicVerdict,reviewMediaLabel} from '../courses/verdict.mjs';
import {teacherLabel} from '../courses/teacher-name.mjs';
const EXAM_BASE=(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/').replace(/c\/$/,'exam/');
const driveId=u=>String(u||'').match(/\/file\/d\/([\w-]+)/)?.[1]||null;
const C={bg:'#101C30',head:'#101C30',line:'#1C2C46',text:'#E6ECF5',muted:'#7E92B0',accent:'#63B3FF',dim:'#1B2E4B',chev:'#4C6489',button:'#2F6FED'};
const cut=(s,n)=>short(s,n);
const txt=s=>{const v=cut(s,300).trim();return v||'—'};
const key=c=>c.lectureNo||c.numbering||c.name;
const msg=(label,text=label)=>({type:'message',label:cut(label,20)||'送信',text:cut(text,300)});
const pb=(label,command,displayText=label)=>({type:'postback',label:cut(label,20)||'開く',data:'q:'+cut(command,298),displayText:cut(displayText,300)||cut(label,20)||'開く'});
const qr=actions=>({items:actions.filter(Boolean).slice(0,13).map(action=>({type:'action',action:{...action,label:cut(action.label||action.displayText||action.text||'選ぶ',20)||'選ぶ'}}))});
const chatBubble=(body,actions=[])=>{
  const cleanText=cut(String(body||'').replace(/^#+\s*/gm,'').replace(/\*\*/g,'').trim()||'—',4900);
  return {type:'text',text:cleanText,...(actions?.length?{quickReply:qr(actions)}:{})};
};
const displayStudyPath=p=>{
  const s=String(p||'').replace(/^hub\/資料(?:\/(?:小テストや課題|補助教材|小テスト・宿題・資料))?\/?/,'').replace(/^資料\/?/,'').trim();
  return s?`教材・資料 / ${s.split('/').join(' / ')}`:'教材・資料';
};
const PAGE_BASE=process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/';
export const pageUrl=c=>PAGE_BASE+encodeURIComponent(c.lectureNo||c.id);
// LINE rejects the whole reply when a URI is not plain ASCII (e.g. non-ASCII filenames must be encoded).
export const safeUri=u=>{let s=fileLandingUrl(u);try{s=encodeURI(decodeURI(s))}catch{s=encodeURI(s)}return s.slice(0,1000)};
const uri=(label,u)=>({type:'uri',label:cut(label,20)||'開く',uri:safeUri(u)});
const surname=t=>String(t).split(/[\s　]+/)[0];
// A relay lecture lists every lecturer; five or more would fill the row, so name the first and count the rest.
const teacherNames=c=>displayTeacherNames(c);
const sep=()=>({type:'separator',color:C.line});
const t=(text,o={})=>({type:'text',text:txt(text),color:C.text,size:'sm',wrap:true,...o});
const chevron=()=>({type:'text',text:'›',size:'md',color:C.chev,flex:0,gravity:'center',margin:'md'});
function row(action,lines){
  return {type:'box',layout:'horizontal',paddingTop:'sm',paddingBottom:'sm',alignItems:'center',action,contents:[{type:'box',layout:'vertical',flex:1,spacing:'xs',contents:lines},chevron()]};
}
const ROWS=10;
// A list becomes a carousel of 10-row pages labelled 1/3, 2/3, 3/3; the person swipes instead of paging by message.
function pages(items,{label,offset,total,note,build,hint,hintItems,menu}){
  const count=Math.ceil(total/ROWS),first=Math.floor(offset/ROWS);
  const bubbles=[];
  for(let i=0;i<items.length;i+=ROWS){
    const rows=[];if(note&&i===0)rows.push(t(note,{size:'xs',color:C.muted}),sep());
    items.slice(i,i+ROWS).forEach((x,j)=>{if(j)rows.push(sep());rows.push(build(x))});
    if(i===0&&(hint||hintItems?.length))rows.push(sep(),...examples(hint||'',hintItems||[]));
    if(i===0&&menu)rows.push(sep(),...menu);
    bubbles.push(card({label,right:`${first+i/ROWS+1}/${count}`,body:rows}));
  }
  return bubbles.length===1?bubbles[0]:{type:'carousel',contents:bubbles.slice(0,12)};
}
// banner: an optional block placed above the label, for the one thing a card must say first.
function card({label,right,body,footer,banner}){
  const top={type:'box',layout:'horizontal',paddingBottom:'sm',contents:[t(label,{size:'xs',color:C.accent,weight:'bold',flex:0}),...(right?[t(right,{size:'xs',color:C.muted,align:'end',flex:1})]:[])]};
  const bubble={type:'bubble',size:'mega',body:{type:'box',layout:'vertical',paddingAll:'lg',spacing:'none',contents:[...(banner?[banner]:[]),top,...body]},styles:{body:{backgroundColor:C.bg},footer:{backgroundColor:C.bg,separator:true,separatorColor:C.line}}};
  if(footer?.length)bubble.footer={type:'box',layout:'vertical',spacing:'sm',paddingAll:'lg',contents:footer};
  return bubble;
}
// Full-width footer buttons: the first one filled, the rest quieter. Items are {label,uri} or {label,text}.
const buttons=items=>items.map((x,i)=>({type:'button',style:'primary',height:'sm',color:i===0?C.button:C.dim,action:x.uri?uri(x.label,x.uri):x.copy?{type:'clipboard',label:x.label,clipboardText:x.copy}:msg(x.label,x.text||x.label)}));
const withQuick=(m)=>m;
const alt=r=>cut(formatResult(r).replace(/\n+/g,' '),400)||'検索結果';
const flex=(r,contents,chips)=>withQuick({type:'flex',altText:alt(r),contents},chips);
const text=(r,body,chips)=>withQuick({type:'text',text:body},chips);

// What to say next, as tappable examples: a muted lead line, then rows of small accent-coloured items that send themselves.
function askItems(r){
  const k=r.kind;
  return (r.groupLevel
    ?[k!=='exams'&&'過去問ある？',k!=='reviews'&&'評判は？','単位取得率は？',k!=='answer'&&'過去問の傾向は変わった？','一覧に戻る']
    :[k!=='assessment'&&'評価方法は？',k!=='exams'&&'過去問ある？',k!=='reviews'&&'評判は？','単位取得率は？',k!=='answer'&&'先生はどんな人？',k!=='evidence'&&'根拠は？','公式シラバス',r.siblings>0&&'他のクラス',r.course&&k!=='full'&&'超詳細モード']).filter(Boolean);
}
// Rows are packed by character width (a mega bubble fits about 22 xs-size CJK characters) so nothing is clipped.
function examples(lead,items,{width=22}={}){
  const out=lead?[t(lead,{size:'xxs',color:C.muted,margin:'md'})]:[];
  const rows=[];let cur=[],len=0;
  for(const x of items){const w=Array.from(typeof x==='string'?x:x.label).length+2;if(cur.length&&len+w>width){rows.push(cur);cur=[];len=0}cur.push(x);len+=w}
  if(cur.length)rows.push(cur);
  for(const r of rows)out.push({type:'box',layout:'horizontal',spacing:'lg',margin:'sm',contents:r.map(x=>typeof x==='string'?{type:'text',text:txt(x),size:'xs',color:C.accent,flex:0,action:msg(x)}:x.uri?{type:'text',text:txt(x.label),size:'xs',color:C.accent,weight:'bold',flex:0,action:uri(x.label,x.uri)}:x.action?{type:'text',text:txt(x.label),size:'xs',color:C.accent,flex:0,action:x.action}:{type:'text',text:txt(x.label),size:'xs',color:C.accent,flex:0,action:msg(x.label,x.text)})});
  return out;
}
// Context-aware dynamic pills (max 4): never shows dead 0-count buttons, silently reorders by recent user intent.
const pillAction=(label,action,textColor='#FFFFFF')=>({type:'box',layout:'vertical',flex:0,paddingTop:'xs',paddingBottom:'xs',paddingStart:'md',paddingEnd:'md',cornerRadius:'xxl',backgroundColor:'#22406A',action,contents:[{type:'text',text:label,size:'xs',weight:'bold',color:textColor}]});
const pill=(label,text)=>pillAction(label,msg(label,text));
// A pill that opens a page (the dots page): same look, a link instead of a message.
const pillUri=(label,u)=>({...pill(label,label),action:uri(label,u)});
const materialAction=r=>{
  const c=r.course;if(!r.materialLinks?.hasMaterials||!c?.id)return null;
  const cmd=r.materialLinks.shelfPath||`${ROOT}/講義/${c.id}`;
  return pb('資料を見る',cmd,`${c.base||c.name}の資料`);
};
function dynamicCourseQuickActions(r,{max=5}={}){
  const c=r.course;if(!c)return [];
  const exams=r.courseCardCounts?Number(r.courseCardCounts.exams)||0:(c.exams||[]).filter(e=>!e.restricted).length;
  const reviews=r.courseCardCounts?Number(r.courseCardCounts.reviews)||0:(c.reports||[]).length;
  const items=[];
  if(r.kind!=='exams'){
    if(exams>0)items.push({key:'exams',action:msg(`過去問を見る (${exams})`,'過去問ある？')});
    else if(r.hasReferenceExams)items.push({key:'exams',action:msg('関連の過去問を見る','過去問ある？')});
  }
  if(r.kind!=='reviews'&&reviews>0){
    items.push({key:'reviews',action:msg(`評判を見る (${reviews})`,'評判は？')});
  }
  const matAct=materialAction(r);
  if(matAct)items.push({key:'study',action:matAct});
  if(r.kind!=='full')items.push({key:'full',action:msg('すべての情報を見る','すべての情報を見る')});
  if(!r.groupOverview&&r.kind!=='assessment'&&c.assessment)items.push({key:'assessment',action:msg('評価方法は？','評価方法は？')});
  if(r.siblings>0&&r.kind!=='sections')items.push({key:'sections',action:msg(r.groupOverview?'先生を選ぶ':'他の先生を見る','他のクラス')});
  if(!items.length)items.push({key:'full',action:msg('すべての情報を見る','すべての情報を見る')});
  if(r.recentIntent){
    const idx=items.findIndex(x=>x.key===r.recentIntent);
    if(idx>0){const [hit]=items.splice(idx,1);items.unshift(hit)}
  }
  return items.slice(0,max).map(x=>x.action);
}
function quickGuideLine(actions,{askDb=true,teacherHint=''}={}){
  const names=actions.map(a=>{
    const lbl=String(a?.label||'');
    if(/^過去問を見る/.test(lbl))return lbl.replace(/^過去問を見る\s*/,'過去問');
    if(lbl==='関連の過去問を見る')return '関連の過去問';
    if(/^評判を見る/.test(lbl))return lbl.replace(/^評判を見る\s*/,'評判');
    if(lbl==='資料を見る')return '資料';
    if(lbl==='すべての情報を見る')return 'すべての情報';
    if(lbl==='評価方法は？')return '評価方法';
    return '';
  }).filter(Boolean);
  if(!names.length&&!teacherHint)return '';
  const lead=askDb?'データベースの中身も見る？':'';
  const list=names.length?`下の選択ボタンから${names.map(n=>`「${n}」`).join('')}を見られるよ。`:'';
  return `${lead}${list}${teacherHint}`.trim();
}
function dynamicCoursePills(r,{max=4}={}){
  const c=r.course;if(!c)return [];
  const exams=r.courseCardCounts?Number(r.courseCardCounts.exams)||0:(c.exams||[]).filter(e=>!e.restricted).length;
  const reviews=r.courseCardCounts?Number(r.courseCardCounts.reviews)||0:(c.reports||[]).length;
  const items=[];
  if(r.kind!=='exams'){
    if(exams>0)items.push({key:'exams',node:pill(`過去問と解答 (${exams})`,'過去問ある？')});
    else if(r.hasReferenceExams)items.push({key:'exams',node:pill('関連の過去問','過去問ある？')});
  }
  if(r.kind!=='reviews'&&reviews>0){
    items.push({key:'reviews',node:pill(`みんなの声 (${reviews})`,'評判は？')});
  }
  const matAct=materialAction(r);
  if(matAct)items.push({key:'study',node:pillAction('資料を見る',matAct)});
  if(r.kind!=='full'&&!r.groupLevel)items.push({key:'full',node:pill('すべての情報を見る','すべての情報を見る')});
  if(r.kind!=='assessment'&&r.kind!=='full'&&c.assessment)items.push({key:'assessment',node:pill('評価方法','評価方法は？')});
  if(r.siblings>0&&r.kind!=='sections')items.push({key:'sections',node:pill('他のクラス','他のクラス')});
  if(!items.length)items.push({key:'full',node:pill('すべての情報を見る','すべての情報を見る')});
  if(r.recentIntent){
    const idx=items.findIndex(x=>x.key===r.recentIntent);
    if(idx>0){const [hit]=items.splice(idx,1);items.unshift(hit)}
  }
  const picked=items.slice(0,max).map(x=>x.node);
  const rows=[];
  for(let i=0;i<picked.length;i+=2)rows.push({type:'box',layout:'horizontal',spacing:'sm',margin:i===0?'md':'sm',contents:picked.slice(i,i+2)});
  return rows;
}
function pills(r){return dynamicCoursePills(r,{max:4})}
const askBlock=r=>!r.course&&/^faq/.test(r.route||'')?[]:dynamicCoursePills(r,{max:4});
// The condition menu under a list: the current conditions on one line, then every condition by group; ticked ones remove themselves.
// Under a list: the active conditions and the six most common ones; the rest open via 「条件をもっと」.
const COMMON_CONDS=['前期だけ','後期だけ','出席が軽い','レポートだけ','単位が取りやすい','過去問がある'];
function menuRows(r){
  if(!r.menu)return examples('条件で絞る：',['前期だけ','後期だけ','全学共通だけ','出席が軽い','レポートだけ','単位が取りやすい']);
  const marked=new Map(r.menu.flatMap(g=>g.items).map(x=>[x.replace(/^✓/,''),x]));
  const out=[];
  if(r.condLine)out.push(t(r.condLine,{size:'xs',color:C.text,weight:'bold',margin:'md'}));
  out.push(...examples('条件で絞る：',COMMON_CONDS.map(x=>marked.get(x)||x)));
  out.push({type:'box',layout:'horizontal',spacing:'sm',margin:'md',contents:[pill('条件をもっと','条件をもっと'),...(r.condLine?[pill('条件をすべて外す','条件をすべて外す')]:[]),pillUri('点で見る ↗',searchUrl())]});
  return out;
}
// 「条件をもっと」: every condition, one short card per group (tap to add, again to remove).
function conditionsMessages(r){
  const bubbles=r.menu.map((g,i)=>card({label:'条件',right:`${i+1}/${r.menu.length}`,body:[...(i===0&&r.condLine?[t(r.condLine,{size:'xs',weight:'bold'}),sep()]:[]),t(g.group,{size:'md',weight:'bold'}),...examples('',g.items).slice(1),...(i===0&&r.condLine?[{type:'box',layout:'horizontal',margin:'md',contents:[pill('条件をすべて外す','条件をすべて外す')]}]:[])]}));
  return [flex(r,{type:'carousel',contents:bubbles.slice(0,12)},[])];
}
function askLine(r){return `聞きたいことを送ってください。例：${askItems(r).join('　')}`}
const courseChips=()=>[];
const examplesChips=()=>[];
const EXAMPLES='例：微積、出席が軽い講義、単位が取りやすい講義';
export const HOWTO={exams:['過去問がある講義'],detail:['微積','電気','線形代数'],reviews:['学生の記録がある講義','出席が軽い講義','単位が取りやすい講義','2限が空いてる','工学部1回生'],study:['hub/資料/小テストや課題','/機能の要望']};

export function groupsCard(r){
  const f=[r.filters?.dept,r.filters?.term,r.filters?.slot].filter(Boolean).join('・');
  // Conversational white chat bubble for initial candidates (no heavy card or condition wall).
  if(!r.expanded&&(r.offset||0)===0){
    const shown=r.groups.slice(0,3);
    const scope=f?`（${f}）`:r.condLine?`（${r.condLine.replace(/^条件[:：]\s*/,'')}）`:'';
    const lead=r.replyLead?r.replyLead:`${r.note?r.note+'\n':''}「${r.listQuery}」${scope}の候補${r.groupTotal>1?`は${r.groupTotal}種類${r.total?`（${r.total}クラス）`:''}`:`は${r.total||r.groupTotal}件`}。どれを見る？`;
    const lines=[lead,''];
    for(const g of shown){
      const why=r.criteria?criteriaSnippet(g.courses[0],r.criteria):'';
      lines.push(`・${g.title}${why?`（${why}）`:''}`);
    }
    lines.push('',r.groupTotal>shown.length?`ほか${r.groupTotal-shown.length}件ある。下のボタンから選んで。`:'一応、下のボタンからそのまま選べるよ。');
    const actions=shown.map(g=>msg(cut(g.title,20),g.title));
    if(r.groupTotal>shown.length)actions.push(msg(`ほか${r.groupTotal-shown.length}件を見る`,'一覧を見る'));
    const hasZen=r.groups.some(g=>g.courses.some(c=>/前期/.test(c.term||'')));
    const hasKou=r.groups.some(g=>g.courses.some(c=>/後期/.test(c.term||'')));
    if(hasZen&&hasKou&&!r.filters?.term&&!/前期だけ|後期だけ/.test(r.condLine||'')){
      actions.push(msg('後期だけ','後期'),msg('前期だけ','前期'));
    }else if(/前期だけ/.test(r.condLine||'')||r.filters?.term==='前期'){
      actions.push(msg('後期に切り替える','後期'),msg('どちらも','どちらも'));
    }else if(/後期だけ/.test(r.condLine||'')||r.filters?.term==='後期'){
      actions.push(msg('前期に切り替える','前期'),msg('どちらも','どちらも'));
    }
    if((r.criteria||/^(?:rule_condition|rule_criteria|llm_criteria)$/.test(r.route||''))&&r.menu)actions.push(msg('条件をもっと','条件をもっと'));
    return chatBubble(lines.join('\n'),actions);
  }
  // Expanded full list uses a swipeable Flex carousel.
  const card_=pages(r.groups,{label:f?`${r.listQuery}　${f}`:r.listQuery,offset:r.offset||0,total:r.groupTotal,note:r.note,build:g=>{const why=r.criteria?criteriaSnippet(g.courses[0],r.criteria):'';return row(msg(g.title),[t(g.title,{size:'sm'}),...(why?[t(why,{size:'xxs',color:C.muted,maxLines:1})]:[])])}});
  return flex(r,card_,[]);
}
export function sectionsCard(r){
  const mixed=new Set(r.group.courses.map(c=>c.term)).size>1;
  const who=c=>displayTeacherNames(c,{full:true})||c.section||c.name;
  const shortWho=c=>displayTeacherNames(c)||c.section||c.name;
  const seen=new Map();for(const c of r.courses)seen.set(who(c),(seen.get(who(c))||0)+1);
  const teacherActions=[];
  for(const c of r.courses.slice(0,8)){
    const name=who(c),dup=seen.get(name)>1;
    const label=dup?`${shortWho(c)}(${mixed?c.term||c.schedule||'':c.schedule||c.section||''})`:name;
    const disp=`${r.group.title}（${shortWho(c)}${dup&&c.schedule?'・'+c.schedule:''}）`;
    teacherActions.push(pb(cut(label,20),key(c),disp));
  }
  const names=[...new Set(r.courses.map(shortWho).filter(Boolean))];
  const nameHint=names.length?`（${names.slice(0,6).join('・')}${names.length>6?'ほか':''}）`:'';
  const maxTeachers=Math.max(2,13-(r.next?1:0)-2);
  const actions=[...teacherActions.slice(0,maxTeachers),msg('先生で絞らなくていい','そのまま見る'),...(r.next?[msg('ほかの先生を見る','次')]:[]),msg('次から先生聞かない','次から先生聞かない')];
  const head=r.note?`${r.note}\n`:'';
  const lead=r.replyLead||`${r.group.title}は先生で分かれているよ（${r.total}クラス）。下に当てはまる先生はある？それとも先生で絞らなくていい？`;
  return chatBubble(`${head}${lead}`,actions);
}
export function summaryLines(c){
  const out=[];
  const rate=rateShort(c.unitRate2025)||rateShort(c.unitRate);if(rate)out.push(rate+'。');
  const rep=c.reports?.find(x=>x.excerpt||x.summary);if(rep)out.push(`学生記事では「${String(rep.excerpt||rep.summary).replace(/\s+/g,' ').slice(0,60)}…」`);
  return out;
}
const studentSourceUrl=x=>{const value=String(x?.sourceURL||x?.sourceUrl||x?.url||'').trim();try{return new URL(value).protocol==='https:'?value:''}catch{return ''}};
const isCampusStudentRecord=x=>Boolean(x?.campus);
const verifiedSourceText=x=>x?.fullText||x?.sourceExcerpt||x?.sourceExcerptText||(x?.sourceExcerptVerified?x?.excerpt:'');
const studentRecordMetadata=x=>{
  const year=x?.year?`${x.year}年度`:x?.sourceAcademicYear?`${x.sourceAcademicYear}年度`:x?.postedYear?`${x.postedYear}年投稿`:x?.postedDate?`${x.postedDate}投稿`:'';
  const relation=x?.relationshipNote||(x?.relationship==='teacher_only_course_unverified'?'先生のみ一致・科目未確認':x?.relationship==='historical_student_record'?'過年度の投稿':x?.relationship==='same_teacher_other_course'?'別科目の投稿':'');
  const tClean=x?.teacher?String(x.teacher).replace(/[\s　]+/g,' ').replace(/(?:先生|教授)+$/,'').trim():'';
  return [x?.campus?'外部レビュー':x?.sourceLabel||sourceType(studentSourceUrl(x)),year,tClean&&`担当 ${tClean}`,x?.sourceCourseName&&`出典科目 ${x.sourceCourseName}`,relation].filter(Boolean).join('　').replace(/[（(]\s*[）)]/g,'').trim();
};
const verifiedStudentSummary=x=>{
  const summary=String(x?.summary||'').trim(),url=String(studentSourceUrl(x)||'').trim();
  return isOperatorApprovedSourceUnknownSummary(x)?summary:isCampusStudentRecord(x)&&x?.kind==='student_review_summary'&&x.summaryBy==='ai'&&x.summaryVerified===true&&summary&&/^https:\/\//i.test(url)?summary:'';
};
// Everything about one course, balanced into 4 even-height cards swiped sideways:
//   1: 基本＋評価方法＋リンク（クラス記号は1枚目のみ、出席タグ重複なし）
//   2: 単位修得率（視覚ミニバー）＋学生の記録（担当違いを明記）
//   3: 過去問サマリー＋PDF出題分野の傾向（＋公開問題）
//   4: 同名の他クラス（該当時のみ）
export function fullCards(r){
  const c=r.course;const bubbles=[];
  // Show full section code (e.g. 1A1, 1A2...) only on card 1; subsequent cards use the clean base title.
  const head=(title,first=false)=>[t(first?c.name:(c.base||c.name),{size:'xs',color:C.muted}),t(title,{size:'lg',weight:'bold',margin:'sm'})];
  const sections=[];
  // 1 基本・修得率（公式の層：評価方法の長い原文は外し、基本＋タグ＋修得率グラフを1枚に統合）
  {const a=c.assessmentInfo||{};
   const att=a.attendance==='none'?'出席は点にならない':a.attendanceWeight!=null?`出席・平常点${a.attendanceWeight}%`:a.attendance==='heavy'?'出席重視':a.attendance==='light'?'出席は軽め':a.attendance==='some'?'出席・平常点あり':'';
   const rawFlag=flagText(c.flags)||'';
   const evalParts=rawFlag.split('・').filter(x=>x&&x!=='出席');
   const tagLine=evalParts.length?(evalParts.join('＋')+(att?`（${att}）`:'')):att;
   const years=(c.unitRates||[c.unitRate2025,c.unitRate].filter(Boolean)).filter(u=>u&&(u.registered>=5||u.rate!=null)).sort((a,b)=>(Number(b.year)||0)-(Number(a.year)||0));
   const body=[
     ...head('基本・修得率',true),
     t(displayTeacherNames(c,{full:true})||'担当未収録',{color:C.accent,margin:'sm'}),
     t([meta(c),c.targetYear&&`配当 ${c.targetYear}`].filter(Boolean).join('　'),{color:C.muted,size:'xs',margin:'xs'}),
     ...(tagLine?[t(tagLine,{size:'xs',weight:'bold',color:C.text,margin:'sm',wrap:true})]:[]),
   ];
   if(years.length){
     const latest=years[0],pct=Math.round(latest.rate*1000)/10;
     body.push(
       sep(),
       {type:'box',layout:'horizontal',margin:'sm',alignItems:'flex-end',spacing:'sm',contents:[
         t(`${pct}%`,{size:'xl',weight:'bold',color:'#FFFFFF',flex:0}),
         t(`${latest.year}年度（${latest.earned}/${latest.registered}）${r.siblings>0?' ※全クラス合算':''}`,{size:'xs',color:C.muted,flex:1,wrap:true})
       ]}
     );
     for(const u of years.slice(0,5)){
       const p=Math.round(u.rate*1000)/10,w=`${Math.max(4,Math.min(100,Math.round(u.rate*100)))}%`;
       body.push({type:'box',layout:'horizontal',margin:'xs',spacing:'xs',alignItems:'center',contents:[
         {type:'box',layout:'vertical',flex:0,width:'36px',contents:[t(String(u.year),{size:'xxs',color:C.muted})]},
         {type:'box',layout:'horizontal',flex:1,height:'6px',backgroundColor:'#1B2E4B',cornerRadius:'3px',contents:[{type:'box',layout:'vertical',width:w,height:'6px',backgroundColor:p<80?'#5677A8':'#63B3FF',cornerRadius:'3px',contents:[]}]},
         {type:'box',layout:'vertical',flex:0,width:'40px',contents:[t(`${p}%`,{size:'xxs',color:C.text,align:'end'})]}
       ]});
     }
   }
   body.push(
     sep(),
     {type:'box',layout:'horizontal',margin:'sm',spacing:'md',contents:[
       ...(c.officialUrl?[t('公式シラバス ↗',{size:'xs',color:C.accent,flex:0,action:uri('公式シラバス',c.officialUrl)})]:[]),
       t('ウェブで見る ↗',{size:'xs',color:C.accent,flex:0,action:uri('ウェブ',pageUrl(c))})
     ]},
     ...askBlock(r)
   );
   sections.push(body)}
  // 2 みんなの声（学生の層：このカードだけが編集できる場所。D1 wiki本文も即反映）
  {const reviewItems=(r.reports||[]).filter(isStudentReviewRecord);
   const wm=r.wikiMeta||null;
   const wikiBase=PAGE_BASE.replace(/c\/$/,'wiki/');
   const voicesUrl=`${wikiBase}${encodeURIComponent(c.baseKey||c.id)}/${encodeURIComponent('みんなの声')}?edit=1#edit`;
   const cleanT=s=>teacherLabel(s);
   const totalVoices=reviewItems.length+(wm?.body?1:0);
   const body=[...head(totalVoices?`みんなの声 ${totalVoices}件`:'みんなの声')];
   if(wm?.body){
     body.push(t(`wiki・${wm.lastHandle||'名無しの学生'}（${wm.coarseTime||'今日'}）`,{size:'xxs',color:C.muted,margin:'sm'}));
     body.push(t(cut(wm.body,220),{size:'xs',margin:'xs',wrap:true}));
   }
   if(!reviewItems.length&&!wm?.body){body.push(t('まだ書き込みはありません。授業の雰囲気や対策を書き足せます。',{size:'xs',color:C.muted,margin:'sm',wrap:true}))}
   else if(reviewItems.length){
     if(r.teacherVoicesMissing)body.push(t(`※${r.teacherVoicesMissing}の書き込みはまだ0件（他クラスの声を表示）`,{size:'xxs',color:C.accent,margin:'sm',wrap:true}));
     const ownSurnames=new Set((c.teachers||[]).map(x=>surname(x)).filter(Boolean));
     reviewItems.slice(0,wm?.body?1:2).forEach(x=>{
       const summary=verifiedStudentSummary(x),original=isCampusStudentRecord(x)?'':verifiedSourceText(x),href=studentSourceUrl(x);
       const recT=cleanT(x.teacher);
       const diffTeacher=recT&&ownSurnames.size&&![...ownSurnames].some(s=>recT.includes(s)||s.includes(recT));
       body.push(t(studentRecordMetadata(x)||'ブログ・学生記録',{size:'xxs',color:C.muted,margin:'sm'}));
       if(diffTeacher)body.push(t(`※${recT}のクラスの記録（担当が異なります）`,{size:'xxs',color:C.accent,margin:'xs',wrap:true}));
       if(summary)body.push(t(cut(summary,140),{size:'xs',margin:'xs',wrap:true}));
       else if(original)body.push(t(cut(original,140),{size:'xs',margin:'xs',maxLines:5,wrap:true}));
       if(href)body.push(t('出典を開く ↗',{size:'xxs',color:C.accent,maxLines:1,margin:'xs',action:uri('出典を開く',href)}));
     });
     if(reviewItems.length>2)body.push({type:'box',layout:'horizontal',margin:'sm',contents:[pill(`ほか${reviewItems.length-2}件も見る`,'評判は？')]});
   }
   const wikiStatus=wm?.hasHumanEdit?`最終更新：${wm.lastHandle}・${wm.coarseTime||'今日'}`:'まだwikiへの書き込みはありません';
   const fullRedBtn=(label,u)=>({type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',paddingStart:'xs',paddingEnd:'xs',cornerRadius:'md',backgroundColor:'#7F1D1D',borderWidth:'1px',borderColor:'#EF4444',alignItems:'center',justifyContent:'center',action:uri(label,u),contents:[t(label,{size:'xs',weight:'bold',color:'#FFFFFF',align:'center',wrap:true})]});
   const fullNormBtn=(label,u)=>({type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',paddingStart:'xs',paddingEnd:'xs',cornerRadius:'md',backgroundColor:'#22406A',borderWidth:'1px',borderColor:C.chev,alignItems:'center',justifyContent:'center',action:uri(label,u),contents:[t(label,{size:'xs',weight:'bold',color:'#FFFFFF',align:'center',wrap:true})]});
   body.push(
     sep(),
     t(wikiStatus,{size:'xxs',color:C.muted,margin:'sm',wrap:true}),
     {type:'box',layout:'horizontal',margin:'xs',contents:[fullRedBtn('みんなの声に書き足す ↗',voicesUrl)]}
   );
   sections.push(body)}
  // 3 過去問サマリー＋PDF出題分野の傾向（自動の層：傾向の記述を直すリンク付き）
  {const listed=r.exams.listed,restricted=r.exams.restrictedNotices||[],verified=new Set(r.exams.verified);
   const wikiBase=PAGE_BASE.replace(/c\/$/,'wiki/');
   const trendUrl=`${wikiBase}${encodeURIComponent(c.baseKey||c.id)}/${encodeURIComponent('傾向')}`;
   const submitExamUrl=`${wikiBase}${encodeURIComponent(c.baseKey||c.id)}/${encodeURIComponent('みんなの声')}#pending`;
   const removalUrl=`${wikiBase}removal`;
   const fullRedBtn=(label,u)=>({type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',paddingStart:'xs',paddingEnd:'xs',cornerRadius:'md',backgroundColor:'#7F1D1D',borderWidth:'1px',borderColor:'#EF4444',alignItems:'center',justifyContent:'center',action:uri(label,u),contents:[t(label,{size:'xs',weight:'bold',color:'#FFFFFF',align:'center',wrap:true})]});
   const fullNormBtn=(label,u)=>({type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',paddingStart:'xs',paddingEnd:'xs',cornerRadius:'md',backgroundColor:'#22406A',borderWidth:'1px',borderColor:C.chev,alignItems:'center',justifyContent:'center',action:uri(label,u),contents:[t(label,{size:'xs',weight:'bold',color:'#FFFFFF',align:'center',wrap:true})]});
   const body=[...head(`過去問 ${listed.length}件`)];
   if(r.analysis?.summary){
     body.push(t('出題傾向（PDF自動読取）',{size:'xs',color:C.accent,weight:'bold',margin:'sm'}),t(cut(r.analysis.summary,140),{size:'xs',margin:'xs',wrap:true}));
     if(r.analysis.stablePatterns?.length)body.push(...r.analysis.stablePatterns.slice(0,3).map(x=>t('・'+cut(x.claim,46),{size:'xxs',color:C.muted,margin:'xs'})));
     body.push(t('傾向の記述を直す ↗',{size:'xxs',color:C.accent,margin:'xs',action:uri('傾向の記述を直す',trendUrl)}));
   }
   restricted.forEach(e=>body.push(sep(),lockedRow(e.label||e.recordKind||'非公開資料',e.copyrightNotice||'著作権の都合により非公開です。')));
   if(!listed.length)body.push(t('アーカイブに収録なし。',{size:'xs',color:C.muted,margin:'sm'}));
   else{
     listed.slice(0,3).forEach(e=>{
       body.push(sep());
       if(e.restricted){body.push(lockedRow(e.label||'非公開資料',e.copyrightNotice||'著作権の都合により非公開です。'));return}
       const sol=driveId(e.url)&&solutionFor(driveId(e.url));
       body.push(row(uri('開く',openUrl(e)),[t(`${e.year??'年度不明'}${e.teacher?`　${e.teacher}`:''}${verified.has(e)?'　✓':''}`,{weight:'bold',size:'xs'}),t(e.label||e.url,{size:'xxs',color:C.muted,maxLines:1})]));
       if(sol)body.push({type:'text',text:`AI解答と解説　${sol.editorial?.headline||''}`,size:'xxs',color:C.accent,weight:'bold',action:msg(`${sol.year||e.year||''}年 ${sol.teacher||''} の解説`.replace(/\s+/g,' ')),margin:'xs'});
     });
     if(listed.length>3)body.push({type:'box',layout:'horizontal',margin:'sm',contents:[pill(`ほか${listed.length-3}件も見る（マップ）`,'過去問ある？')]});
   }
   if(c.practice?.length){
     const sets=[...c.practice].sort((a,b)=>(b.year||0)-(a.year||0));
     body.push(sep(),t(`公開問題あり　${sets.length}回分`,{size:'xs',color:C.accent,weight:'bold',margin:'sm'}));
     sets.slice(0,2).forEach(s=>body.push(practiceRow(s)));
     if(sets.length>2)body.push({type:'box',layout:'horizontal',margin:'xs',contents:[pill(`ほか${sets.length-2}回分も見る`,`${c.base}の演習問題`)]});
   }
   body.push(sep(),{type:'box',layout:'horizontal',spacing:'sm',margin:'sm',contents:[fullRedBtn('過去問を追加する',submitExamUrl),fullNormBtn('削除申請を出す',removalUrl)]});
   sections.push(body)}
  // 4 資料カード（資料が1件以上ある科目すべてに表示：過去問カードと同じ構成＋下部に赤「資料を追加する」＆通常「削除申請を出す」）
  {const ml=r.materialLinks||{};
   const matItems=[...(ml.courseMaterials||[]),...(ml.languageItems||[])];
   if(matItems.length){
     const wikiBase=PAGE_BASE.replace(/c\/$/,'wiki/');
     const addReqUrl=`${wikiBase}add-request`;
     const removalUrl=`${wikiBase}removal`;
     const fullRedBtn=(label,u)=>({type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',paddingStart:'xs',paddingEnd:'xs',cornerRadius:'md',backgroundColor:'#7F1D1D',borderWidth:'1px',borderColor:'#EF4444',alignItems:'center',justifyContent:'center',action:uri(label,u),contents:[t(label,{size:'xs',weight:'bold',color:'#FFFFFF',align:'center',wrap:true})]});
     const fullNormBtn=(label,u)=>({type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',paddingStart:'xs',paddingEnd:'xs',cornerRadius:'md',backgroundColor:'#22406A',borderWidth:'1px',borderColor:C.chev,alignItems:'center',justifyContent:'center',action:uri(label,u),contents:[t(label,{size:'xs',weight:'bold',color:'#FFFFFF',align:'center',wrap:true})]});
     const body=[...head(`資料 ${matItems.length}件`)];
     matItems.slice(0,4).forEach(x=>{
       body.push(sep());
       if(/著作権の都合により非公開/.test(String(x.summary||''))){
         body.push(lockedRow(x.title||x.label||'非公開資料',x.summary));
       }else if(x.url){
         body.push(row(uri('開く',x.url),[t(x.title||x.label||'資料',{weight:'bold',size:'xs'}),...(x.summary?[t(cut(x.summary,60),{size:'xxs',color:C.muted,maxLines:1})]:[])]));
       }else if(x.command){
         body.push(row(pb(cut(x.title||x.label||'資料',20),x.command,x.title||x.label||'資料'),[t(x.title||x.label||'資料',{weight:'bold',size:'xs'}),...(x.summary?[t(cut(x.summary,60),{size:'xxs',color:C.muted,maxLines:1})]:[])]));
       }else{
         body.push(t(x.title||x.label||'資料',{weight:'bold',size:'xs'}));
       }
     });
     if(matItems.length>4&&ml.shelfPath){
       body.push({type:'box',layout:'horizontal',margin:'sm',contents:[pillAction(`ほか${matItems.length-4}件も見る`,pb(`資料を見る`,ml.shelfPath,'資料を見る'))]});
     }
     body.push(sep(),{type:'box',layout:'horizontal',spacing:'sm',margin:'sm',contents:[fullRedBtn('資料を追加する',addReqUrl),fullNormBtn('削除申請を出す',removalUrl)]});
     sections.push(body);
   }}
  // 4 同名の他クラス
  if(r.sectionsList?.length){
    const body=[...head(`同名の他クラス ${r.siblings}`)];
    r.sectionsList.slice(0,8).forEach(x=>{const nm=displayTeacherNames(x,{full:true})||x.section||x.name;body.push(sep(),row(pb(nm,key(x),`${c.base||c.name}（${displayTeacherNames(x)||nm}${x.schedule?'・'+x.schedule:''}）`),[t(nm,{size:'sm'}),t([x.schedule,x.section].filter(Boolean).join('　'),{size:'xxs',color:C.muted})]))});
    sections.push(body);
  }
  sections.forEach((body,i)=>bubbles.push(card({label:'講義',right:`${i+1}/${sections.length}`,body})));
  return flex(r,{type:'carousel',contents:bubbles.slice(0,12)},[]);
}
// A solved paper inside LINE: one carousel (総評, then a bubble per problem with the statement, the answer and the approach),
// followed by the full worked solutions as text messages. Formulas are flattened to plain text; the web page keeps the typeset version.
const mathBlocks=(src,{size='sm'}={})=>plainMathBlocks(src).map(b=>b.type==='math'?t(b.text,{size:'md',align:'center',color:'#FFFFFF',margin:'md'}):t(b.text,{size,margin:'sm'}));
const answerBox=(finals)=>({type:'box',layout:'vertical',margin:'md',paddingAll:'md',cornerRadius:'md',backgroundColor:'#182640',spacing:'sm',contents:[t('答え',{size:'xs',color:C.accent,weight:'bold'}),...finals.map(([k,v])=>({type:'box',layout:'horizontal',spacing:'md',contents:[t(k,{size:'sm',color:C.accent,flex:0}),t(cut(plainTex(v),220),{size:'md',weight:'bold',color:'#FFFFFF',flex:1})]}))]});
// The hint step of a study aid: the problem again, then the approach (the editorial's, else the 方針 lines of the
// solution), nothing of the answer. The answer is one tap on.
const hintLines=hintOf;
const REFERENCE_NOTE='参考程度　AIが作った学習補助。誤りがあり得る。';
export function hintMessages(r){
  const c=r.course,sol=r.sol,p=r.problem;const title=`${r.title||c?.base||''}　${sol.year||''}年${sol.teacher?'　'+sol.teacher:''}`;
  const all=hintLines(sol,p);
  // ヒント = the first sentence of each approach line; 方針 = the whole approach.
  const plan=r.stage==='plan';
  const lines=plan?all:all.map(l=>String(l).split(/(?<=。)/)[0]);
  const body=[t(title,{size:'xs',color:C.muted}),t(`${problemLabel(p.id)}の${plan?'方針':'ヒント'}`,{size:'md',weight:'bold',margin:'sm',color:C.accent}),...(r.note?[t(r.note,{size:'xs',color:C.muted,margin:'xs'})]:[])];
  body.push(...mathBlocks(p.statement||''));
  for(const part of (p.parts||[]).slice(0,8))body.push({type:'box',layout:'horizontal',spacing:'sm',margin:'sm',contents:[t(part.label||'',{size:'sm',weight:'bold',flex:0}),{type:'box',layout:'vertical',flex:1,contents:mathBlocks(part.statement||'',{size:'sm'}).map(x=>({...x,margin:'none'}))}]});
  body.push({type:'box',layout:'vertical',margin:'md',paddingAll:'md',cornerRadius:'md',backgroundColor:'#182640',spacing:'sm',contents:[t(plan?'方針':'ヒント',{size:'xs',color:C.accent,weight:'bold'}),...(lines.length?lines.map(l=>t(cut(plainTex(l),300),{size:'sm'})):[t('この問題には、ヒントとして出せる方針がない。',{size:'sm',color:C.muted})])]});
  body.push(t(REFERENCE_NOTE,{size:'xxs',color:C.muted,margin:'sm'}));
  body.push(sep(),...examples('',[...(plan?[]:[`${problemLabel(p.id)}の方針`]),`${problemLabel(p.id)}の答え`,'原本',{label:'サイトで見る ↗',uri:examPageOf(sol,p.id)}]));
  return [flex(r,card({label:plan?'方針':'ヒント',right:problemLabel(p.id),body}),[])];
}
// One bubble per problem: statement, parts, answers (raised box), approach, status. Same navy card as everything else.
function problemBubble(sol,p,title,i,n,{withAnswers=true}={}){
  const ed=(sol.editorial?.problems||[]).find(x=>String(x.id)===String(p.id))||{};
  const stars=(k)=>'★'.repeat(Math.max(1,Math.min(3,k||1)))+'☆'.repeat(3-Math.max(1,Math.min(3,k||1)));
  const body=[t(title,{size:'xs',color:C.muted}),t(`${problemLabel(p.id)}　${stars(ed.stars)}${ed.minutes?`　目安${ed.minutes}分`:''}`,{size:'md',weight:'bold',margin:'sm',color:C.accent})];
  body.push(...mathBlocks(p.statement||''));
  for(const part of (p.parts||[]).slice(0,8)){body.push({type:'box',layout:'horizontal',spacing:'sm',margin:'sm',contents:[t(part.label||'',{size:'sm',weight:'bold',flex:0}),{type:'box',layout:'vertical',flex:1,contents:mathBlocks(part.statement||'',{size:'sm'}).map(x=>({...x,margin:'none'}))}]})}
  const finals=Object.entries(p.final||{});
  if(withAnswers&&finals.length)body.push(answerBox(finals.slice(0,8)));
  if(withAnswers&&ed.approach)body.push(t('方針　'+ed.approach,{size:'xs',margin:'md'}));
  if(withAnswers&&ed.comment)body.push(t(ed.comment,{size:'xs',color:C.muted,margin:'xs'}));
  if(withAnswers)body.push(t(`状態：${p.status||'未査読'}　${REFERENCE_NOTE}`,{size:'xxs',color:C.muted,margin:'sm'}));
  body.push(sep(),...examples('',[withAnswers?`${problemLabel(p.id)}の解説`:`${problemLabel(p.id)}のヒント`,'原本',{label:'サイトで見る ↗',uri:examPageOf(sol,p.id)}]));
  return card({label:withAnswers?'解答と解説':'問題',right:`${i+1}/${n}`,body});
}
export function solutionMessages(r){
  const c=r.course,sol=r.sol,ed=sol.editorial||{problems:[]};
  const title=`${r.title||c.base}　${sol.year||''}年${sol.teacher?'　'+sol.teacher:''}`;
  const statuses=sol.problems.map(p=>p.status||'未査読');const unreviewed=statuses.filter(x=>/未査読|要確認/.test(x)).length;
  const stars=n=>'★'.repeat(Math.max(1,Math.min(3,n||1)))+'☆'.repeat(3-Math.max(1,Math.min(3,n||1)));
  const bubbles=[];
  {const body=[t(title,{size:'xs',color:C.muted}),t(engineLabel(sol),{size:'xxs',color:engineOf(sol)==='alt'?'#C9A227':C.accent,margin:'xs'}),t(ed.headline||'AI解答と解説',{size:'md',weight:'bold',margin:'sm'})];
   if(ed.overall)body.push(t(cut(ed.overall,320),{size:'sm',margin:'md'}));
   const allSameUnrev=sol.problems.length>1&&unreviewed===sol.problems.length;
   const per=sol.problems.map(p=>{const e=(ed.problems||[]).find(x=>String(x.id)===String(p.id))||{};return `${problemLabel(p.id)}　${stars(e.stars)}${e.minutes?`　${e.minutes}分`:''}${allSameUnrev?'':`　${p.status||'未査読'}`}`});
   if(per.length)body.push(sep(),...per.map(x=>t(x,{size:'xs',margin:'sm'})));
   body.push(t(unreviewed?`${unreviewed}問はダブルチェック未了。`:'全問ダブルチェック済み。',{size:'xxs',color:C.muted,margin:'md'}));
   // Other papers of the same year (another teacher's class): one tap away, without asking first.
   if(r.sameYear?.length)body.push(sep(),...examples(`${sol.year}年の別の紙：`,r.sameYear.slice(0,6).map(x=>`${x.year}年 ${x.teacher||''} の解説`.replace(/\s+/g,' '))));
   const hasAlt=sol.variant!=='alt'&&alternateFor(sol.sourceId);
   body.push(t('AIが前もって作った学習補助（参考程度）。問題→ヒント→答えの順で開く。',{size:'xxs',color:C.muted,margin:'sm'}));
   // 画面で解く: the paper over the chat, 問題 → ヒント → 答え in place (LIFF, features/exams/liffexam.mjs).
   body.push({type:'box',layout:'horizontal',spacing:'sm',margin:'md',contents:[pillUri('画面で解く ↗',liffUrl(`exam/${encodeURIComponent(sol.sourceId)}`))]});
   body.push(sep(),...examples('',[`${problemLabel(sol.problems[0]?.id)}のヒント`,...(hasAlt?['別回答を見る']:[]),...(sol.variant==='alt'?['標準の解答']:[])]));
   // The three ways on from a paper: the typeset page, the original sheet, and the papers around it.
   bubbles.push(card({label:'解答と解説',right:`1/${sol.problems.length+1}`,body,footer:buttons([{label:'専用サイトで見る',uri:examPageOf(sol)},{label:'原本'},{label:'関連する別の過去問を表示'}])}))}
  sol.problems.forEach((p,i)=>bubbles.push(problemBubble(sol,p,title,i+1,sol.problems.length+1,{withAnswers:false})));
  const out=[flex(r,{type:'carousel',contents:bubbles.slice(0,12)},[])];
  // Typeset images are optional (LINE_RENDER_IMAGES=1): they need the image proxy to be reachable by LINE's servers.
  if(process.env.LINE_RENDER_IMAGES==='1'){const imgBase=(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/').replace(/c\/$/,'img/');out.unshift(...sol.problems.slice(0,4).map(p=>({type:'image',originalContentUrl:imgBase+renderId(sol.sourceId,p.id),previewImageUrl:imgBase+renderId(sol.sourceId,p.id)})))}
  return out;
}
// 「答えだけ」「問2の答え」: the final answers, one block per problem, nothing else.
export function answersMessages(r){
  const c=r.course,sol=r.sol;const title=`${r.title||c?.base||''}　${sol.year||''}年${sol.teacher?'　'+sol.teacher:''}`;
  const body=[t(title,{size:'xs',color:C.muted}),t(r.problems.length===1?`${problemLabel(r.problems[0].id)}の答え`:'答え',{size:'md',weight:'bold',margin:'sm'}),t(REFERENCE_NOTE,{size:'xs',weight:'bold',color:'#FFFFFF',margin:'xs'}),...(r.note?[t(r.note,{size:'xs',color:C.muted,margin:'xs'})]:[])];
  for(const p of r.problems.slice(0,10)){
    const finals=Object.entries(p.final||{}).filter(([,v])=>String(v||'').trim());
    if(r.problems.length>1)body.push(t(problemLabel(p.id),{size:'sm',weight:'bold',color:C.accent,margin:'md'}));
    if(finals.length)body.push(answerBox(finals.slice(0,8)));else body.push(t('記述・証明の問題。答えは解説の中にある。',{size:'xs',color:C.muted,margin:'sm'}));
    if(r.problems.length===1)body.push(t(`状態：${p.status||'未査読'}（AIが作った解答。ダブルチェックは${/検算済み|査読済み/.test(p.status||'')?'済み':'まだ'}）`,{size:'xxs',color:C.muted,margin:'sm'}));
  }
  body.push(sep(),...examples('',r.problems.length===1?[`${problemLabel(r.problems[0].id)}の解説`,'次の問題','原本']:[...r.problems.slice(0,4).map(p=>`${problemLabel(p.id)}の解説`),'原本']));
  return [flex(r,card({label:'答え',right:r.problems.length===1?problemLabel(r.problems[0].id):`${r.problems.length}問`,body}),[])];
}
// 「関連する別の過去問を表示」: the course's other years, then the same teacher's other courses, then courses with the same stem.
export function relatedMessages(r){
  const x=r.related,title=r.sol?`${r.title||r.course?.base||''}　${r.sol.year||''}年${r.sol.teacher?'　'+r.sol.teacher:''}`:(r.title||r.course?.base||'');
  const line=(y,label)=>row(msg(label),[t(`${y.year||'年度不明'}　${y.teacher||''}`,{size:'sm',weight:'bold'}),...(y.editorial?.headline?[t(y.editorial.headline,{size:'xxs',color:C.muted,maxLines:1})]:[])]);
  const sections=[];
  if(x.sameCourse.length)sections.push({head:r.sol?`同じ講義のほかの年度　${x.sameCourseTotal}件`:`AI解答がある年度　${x.sameCourseTotal}件`,rows:x.sameCourse.slice(0,8).map(y=>line(y,`${y.year||''}年 ${y.teacher||''} の解説`.replace(/\s+/g,' ')))});
  if(x.sameTeacher.length)sections.push({head:`${teacherLabel(x.teacher)||'この先生'}の別の講義`,rows:x.sameTeacher.slice(0,6).map(y=>row(msg(`${x.titleOf(y)} ${y.year||''}年 ${y.teacher||''} の解説`.replace(/\s+/g,' ').slice(0,60)),[t(x.titleOf(y),{size:'sm',weight:'bold',maxLines:1}),t(`${y.year||'年度不明'}　${y.teacher||''}`,{size:'xxs',color:C.muted})]))});
  if(x.related.length)sections.push({head:'関連する講義',rows:x.related.slice(0,6).map(y=>row(msg(`${x.titleOf(y)} ${y.year||''}年 ${y.teacher||''} の解説`.replace(/\s+/g,' ').slice(0,60)),[t(x.titleOf(y),{size:'sm',weight:'bold',maxLines:1}),t(`${y.year||'年度不明'}　${y.teacher||''}`,{size:'xxs',color:C.muted})]))});
  if(x.unsolved.length)sections.push({head:`解答はまだ・原本のみ　${x.unsolvedTotal}件`,rows:x.unsolved.slice(0,6).map(e=>row(uri('原本',openUrl(e)),[t(`${e.year||'年度不明'}　${e.teacher||''}`,{size:'sm'}),t(e.label||'',{size:'xxs',color:C.muted,maxLines:1})]))});
  if(!sections.length)return [chatBubble(`${title?title+'\n\n':''}この紙のほかに、関連する過去問はまだない。`,[msg('原本','原本'),msg('答えだけ','答えだけ')])];
  const bubbles=sections.map((sec,i)=>card({label:r.sol?'関連する過去問':'AI解答がある過去問',right:`${i+1}/${sections.length}`,body:[t(title,{size:'xs',color:C.muted}),t(sec.head,{size:'md',weight:'bold',margin:'sm',color:C.accent}),...sec.rows.flatMap((rw,j)=>j?[sep(),rw]:[rw])],footer:i===0&&r.sol?buttons([{label:'専用サイトで見る',uri:examPageOf(r.sol)+'#related'}]):null}));
  return [flex(r,bubbles.length===1?bubbles[0]:{type:'carousel',contents:bubbles},[])];
}
export function problemsMessages(r){
  const c=r.course,sol=r.sol;const title=`${r.title||c?.base||''}　${sol.year||''}年${sol.teacher?'　'+sol.teacher:''}`;
  const bubbles=r.problems.map((p,i)=>problemBubble(sol,p,title,i,r.problems.length,{withAnswers:r.withAnswers!==false}));
  return [flex(r,bubbles.length===1?bubbles[0]:{type:'carousel',contents:bubbles.slice(0,12)},[])];
}
// The worked solution of one problem as plain text (formulas flattened); a second message carries the rest when it is long.
export function solutionTextMessages(r){
  const p=r.problem;let body=plainMath(p.solution||'');const head=`【${problemLabel(p.id)} 解説】\n`;
  const out=[];while(body.length){out.push({type:'text',text:head+body.slice(0,4900)});body=body.slice(4900);if(out.length>=4)break}
  if(!out.length)out.push({type:'text',text:head+'解説の本文がない。'});
  return out;
}
const leadWithSubject=(verdict,subject)=>{
  const v=String(verdict||'').trim(),s=String(subject||'').trim();
  if(!v||!s)return v;
  const norm=x=>x.normalize('NFKC').replace(/[\s　]+/g,'');
  return norm(v.slice(0,Math.max(s.length+8,20))).includes(norm(s))?v:`${s}は、${v}`;
};
const sourceBadge=(label,{bg='#1D3252',color='#CFE4FF'}={})=>({type:'box',layout:'vertical',flex:0,paddingTop:'xs',paddingBottom:'xs',paddingStart:'sm',paddingEnd:'sm',cornerRadius:'sm',backgroundColor:bg,contents:[{type:'text',text:txt(label),size:'xxs',weight:'bold',color}]});
export function courseDbCard(r){
  const c=r.course;
  const teacherTag=!r.groupOverview&&r.siblings>0&&displayTeacherNames(c,{full:true})?`（${displayTeacherNames(c,{full:true})}）`:'';
  const subject=r.groupOverview?(r.title||c.base||c.name):`${c.base||c.name}${teacherTag}`;
  const exams=r.courseCardCounts?Number(r.courseCardCounts.exams)||0:(c.exams||[]).filter(e=>!e.restricted).length;
  const reviews=r.courseCardCounts?Number(r.courseCardCounts.reviews)||0:(c.reports||[]).length;
  const u=c.unitRate2025?.registered>=5?c.unitRate2025:(c.unitRate?.registered>=5?c.unitRate:null);
  const a=c.assessmentInfo||{};
  const att=a.attendance==='none'?'出席は点にならない':a.attendanceWeight!=null?`出席・平常点${a.attendanceWeight}%`:a.attendance==='heavy'?'出席重視':a.attendance==='light'?'出席は軽め':a.attendance==='some'?'出席・平常点あり':'';
  const rawEval=flagText(c.flags)||[a.exam&&'試験',a.report&&'レポート',a.quiz&&'小テスト',a.presentation&&'発表'].filter(Boolean).join('・');
  const evalParts=rawEval.split('・').filter(x=>x&&x!=='出席');
  const formatLine=a.exam===false?`期末テストなし・${a.report?'レポート中心':'平常評価'}${att?`（${att}）`:''}`:(evalParts.length?`${evalParts.join('＋')}${att?`（${att}）`:''}`:att);
  const body=[
    {type:'box',layout:'vertical',height:'3px',backgroundColor:'#3EB489',cornerRadius:'2px',margin:'none',contents:[]},
  ];
  if(u){
    const pct=Math.round(u.rate*1000)/10;
    const barW=`${Math.max(4,Math.min(100,Math.round(u.rate*100)))}%`;
    body.push(
      {type:'box',layout:'horizontal',margin:'md',alignItems:'flex-end',spacing:'sm',contents:[
        t(`${pct}%`,{size:'xxl',weight:'bold',color:'#FFFFFF',flex:0}),
        t(`単位修得率 ${u.year}`,{size:'xs',color:C.muted,flex:1})
      ]},
      {type:'box',layout:'horizontal',height:'8px',backgroundColor:'#1B2E4B',cornerRadius:'4px',margin:'sm',contents:[
        {type:'box',layout:'vertical',width:barW,height:'8px',backgroundColor:'#63B3FF',cornerRadius:'4px',contents:[]}
      ]},
      {type:'box',layout:'horizontal',margin:'sm',spacing:'xs',contents:[sourceBadge(`学務統計 ${u.earned}/${u.registered}`)]},
      t(`登録した${u.registered}人のうち${u.earned}人が単位を取得`,{size:'xxs',color:C.muted,margin:'xs'})
    );
  }
  const matLinks=Array.isArray(r.materialLinks)?r.materialLinks:[];
  const matCount=matLinks.reduce((sum,x)=>sum+(Number(x?.count)||1),0);
  const matAct=materialAction(r);
  const wm=r.wikiMeta||null;
  const totalVoices=reviews+(wm?.body?1:0);
  const wikiBase=PAGE_BASE.replace(/c\/$/,'wiki/');
  const voicesUrl=`${wikiBase}${encodeURIComponent(c.baseKey||c.id)}/${encodeURIComponent('みんなの声')}`;
  const voicesEditUrl=`${voicesUrl}?edit=1#edit`;
  const pendingUrl=`${voicesUrl}#pending`;
  const countPill=(label,count,action,{dim=false,sub=''}={})=>({
    type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',paddingStart:'xs',paddingEnd:'xs',cornerRadius:'md',
    backgroundColor:dim?'#152338':'#22406A',
    justifyContent:'center',
    action,
    contents:[
      {type:'text',text:txt(label),size:'xs',weight:'bold',color:dim?C.muted:'#FFFFFF',align:'center',wrap:false},
      ...(sub?[{type:'text',text:txt(sub),size:'xxs',color:C.accent,align:'center',wrap:false}]:[])
    ]
  });
  const examBtn=exams>0
    ?countPill(`過去問 ${exams}`,exams,msg(`過去問 ${exams}`,'過去問ある？'))
    :(r.hasReferenceExams
      ?countPill('関連過去問',1,msg('関連過去問','過去問ある？'))
      :countPill('過去問 0',0,uri('過去問を持ち込む',pendingUrl),{dim:true}));
  const matBtn=matCount>0&&matAct
    ?countPill(`資料 ${matCount}`,matCount,matAct)
    :countPill('資料 0',0,uri('資料を持ち込む',pendingUrl),{dim:true});
  const voiceBtn=totalVoices>0
    ?countPill(`みんなの声 ${totalVoices}`,totalVoices,msg(`みんなの声 ${totalVoices}`,'評判は？'))
    :countPill('みんなの声 0',0,uri('みんなの声 0・書き足す',voicesEditUrl),{dim:true,sub:'書き足す ↗'});
  const subPills=[];
  if(r.kind!=='full'&&!r.groupLevel)subPills.push(pill('すべての情報を見る','すべての情報を見る'));
  if(r.siblings>0&&r.kind!=='sections')subPills.push(pill('他のクラス','他のクラス'));
  body.push(
    sep(),
    ...(formatLine?[{type:'box',layout:'horizontal',margin:'md',spacing:'sm',alignItems:'center',contents:[
      sourceBadge('シラバス',{bg:'#1B2E4B',color:'#A8C7FA'}),
      t(formatLine,{size:'sm',weight:'bold',color:C.text,flex:1,wrap:true})
    ]}]:[]),
    {type:'box',layout:'horizontal',spacing:'xs',margin:'md',contents:[examBtn,matBtn,voiceBtn]},
    ...(subPills.length?[{type:'box',layout:'horizontal',spacing:'sm',margin:'sm',contents:subPills}]:[])
  );
  // Official Layer (university stats & syllabus): show official provenance, never an edit button.
  body.push(
    sep(),
    {type:'box',layout:'horizontal',margin:'sm',spacing:'sm',contents:[
      t('出典：学務統計・公式シラバス',{size:'xxs',color:C.muted,flex:1}),
      ...(c.officialUrl?[t('公式シラバス ↗',{size:'xxs',color:C.accent,flex:0,action:uri('公式シラバス',c.officialUrl)})]:[])
    ]}
  );
  return {type:'flex',altText:`データベース / ${subject}`,contents:card({label:`データベース / ${cut(subject,22)}`,right:'',body})};
}
export function detailCard(r){
  const c=r.course;
  const teacherTag=!r.groupOverview&&r.siblings>0&&displayTeacherNames(c,{full:true})?`（${displayTeacherNames(c,{full:true})}）`:'';
  const subject=r.groupOverview?(r.title||c.base||c.name):`${c.base||c.name}${teacherTag}`;
  const rawVerdict=r.verdict||buildDeterministicVerdict(c,r.courseCardCounts,{hasReferenceExams:Boolean(r.hasReferenceExams),reviewMedia:r.reviewMedia||reviewMediaLabel(c.reports),groupTitle:subject});
  const actions=dynamicCourseQuickActions(r,{max:5});
  const oneLine=r.replyLead||`${subject}のデータをデータベースから持ってきたよ。`;
  const lines=[...(r.prefAck?[r.prefAck]:[]),oneLine].filter(Boolean);
  return chatBubble(lines.join('\n'),actions);
}
export function assessmentCard(r){
  const c=r.course;
  const body=`${c.base||c.name} の評価方法（公式シラバス）\n\n${c.assessment||'評価方法の本文は未収録。'}`;
  return chatBubble(body,dynamicCourseQuickActions(r,{max:4}));
}
// A short note under a file whose link to this course is not the plain same title: 旧科目名, 文系版, provided folder.
const fileNote=(e,r)=>e.restricted?'':e.relationship==='provided_note'?['提供された出題情報',e.attributionNote].filter(Boolean).join('・'):e.relationship==='provided'?['提供資料（出所不明）',termNote(e,r.course)].filter(Boolean).join('・'):e.relationship==='web_teacher_page'?`${teacherLabel(e.teacher)||'先生'}の公開ページ${e.kind==='answer'?'・解答例':''}`:e.relationship==='archive_renamed'?`旧科目名「${e.archiveCourseName}」（推定）`:e.confidence==='low'?`別科目の可能性（「${e.archiveCourseName}」）`:e.archiveCourseName&&r.course&&!String(r.course.base||'').normalize('NFKC').replace(/\s/g,'').includes(String(e.archiveCourseName).normalize('NFKC').replace(/\s/g,''))&&e.relationship!=='archive_same_title'?`科目名「${e.archiveCourseName}」として収録`:'';
// Practice sets: one row per session, the problem sheet and its worked answers a tap away; always labelled as practice, not exams.
// One practice session: who and when, then its problem sheet and worked answers as links.
function practiceRow(s){
  const first=kinds=>s.files.find(f=>kinds.includes(f.kind));const pr=first(['problem','homework']),so=first(['problem_solution','solution','homework_solution']);
  return {type:'box',layout:'vertical',margin:'sm',spacing:'xs',contents:[t(`${s.year}　${teacherLabel(s.teacher)}　${s.session}${s.classGroup?`（${s.classGroup}）`:''}`,{size:'sm',weight:'bold'}),{type:'box',layout:'horizontal',spacing:'lg',contents:[...(pr?[t('問題 ›',{size:'xs',color:C.accent,flex:0,action:uri('問題',pr.url)})]:[]),...(so?[t('解答例 ›',{size:'xs',color:C.accent,flex:0,action:uri('解答例',so.url)})]:[])]}]};
}
export function practiceCard(r){
  const c=r.course;const body=[t(r.title||c.name,{size:'xs',color:C.muted}),t('演習問題と解答例',{size:'lg',weight:'bold',margin:'sm'}),t(`先生が公開している演義の問題・宿題と解答例（${r.sets.length}回分）。過去問ではなく練習用。`,{size:'xxs',color:C.muted,wrap:true})];
  const first=(s,kinds)=>s.files.find(f=>kinds.includes(f.kind));
  for(const s of r.sets.slice(0,10)){
    const pr=first(s,['problem','homework']),so=first(s,['problem_solution','solution','homework_solution']);
    body.push(sep());
    body.push({type:'box',layout:'vertical',margin:'sm',spacing:'xs',contents:[t(`${s.year}　${teacherLabel(s.teacher)}　${s.session}${s.classGroup?`（${s.classGroup}）`:''}`,{size:'sm',weight:'bold'}),{type:'box',layout:'horizontal',spacing:'lg',contents:[...(pr?[t('問題 ›',{size:'xs',color:C.accent,flex:0,action:uri('問題',pr.url)})]:[]),...(so?[t('解答例 ›',{size:'xs',color:C.accent,flex:0,action:uri('解答例',so.url)})]:[])]}]});
  }
  const page=r.sets[0]?.page;
  body.push(sep(),...(page?[t('出典：先生の公開ページ ›',{size:'xxs',color:C.accent,margin:'sm',action:uri('出典',page)})]:[]),...pills(r));
  return flex(r,card({label:'講義',body}),[]);
}
function examMatrixCard(r){
  const c=r.course,m=r.matrix,total=Number(r.examTotal)||(r.listed||[]).length;
  // Transposed orientation: rows = teachers (including 不明 so sum === total), cols = years (fixed 5-6 cols fit in 1 vertical card!).
  const teacherCol=label=>({type:'box',layout:'vertical',flex:0,width:'46px',justifyContent:'center',contents:[{type:'text',text:cut(label,4)||label,size:'xxs',weight:'bold',color:label==='不明'?C.muted:C.text,wrap:false}]});
  const headerCells=m.cols.map(col=>({type:'text',text:col.label,size:'xxs',weight:'bold',color:C.muted,flex:1,align:'center',wrap:false}));
  const headerRow={type:'box',layout:'horizontal',spacing:'xs',margin:'md',contents:[teacherCol('先生'),...headerCells]};
  const buildRow=row=>{
    const cells=row.cells.map(cell=>{
      if(!cell||!cell.count){
        return {type:'box',layout:'vertical',flex:1,height:'24px',backgroundColor:'#152338',cornerRadius:'4px',contents:[]};
      }
      const solved=cell.solved>0;
      const bg=solved?'#2558B0':'#7CB3FA';
      const fg=solved?'#FFFFFF':'#0E1A2B';
      return {
        type:'box',layout:'vertical',flex:1,height:'24px',backgroundColor:bg,cornerRadius:'4px',justifyContent:'center',alignItems:'center',
        action:{type:'postback',label:cut(`${row.teacher} ${cell.colLabel}`,20),data:`q:examcell:${c.id}:${cell.colKey}:${row.teacher}`},
        contents:[{type:'text',text:String(cell.count),size:'xs',weight:'bold',color:fg,align:'center'}]
      };
    });
    return {type:'box',layout:'horizontal',spacing:'xs',margin:'xs',alignItems:'center',contents:[teacherCol(row.teacher),...cells]};
  };
  // Pack teachers into 1 vertical bubble when <=14 rows (stays well under 25KB); split into 2 bubbles only for huge 15+ teacher courses.
  const rowsPerBubble=m.rows.length<=14?m.rows.length:12;
  const rowChunks=[];
  for(let i=0;i<m.rows.length;i+=rowsPerBubble)rowChunks.push(m.rows.slice(i,i+rowsPerBubble));
  const bubbles=rowChunks.slice(0,3).map((rSlice,chunkIdx)=>{
    const solvedToggle=r.solvedOnly
      ?pillAction('全件マップに戻す',pb('全件マップに戻す','過去問ある？','過去問ある？'))
      :null;
    const firstMat=Array.isArray(r.materialLinks)&&r.materialLinks[0]?r.materialLinks[0]:null;
    const matCount=Array.isArray(r.materialLinks)?r.materialLinks.length:(r.courseCardCounts?.materials||0);
    const revCount=r.voices?.count??r.courseCardCounts?.reviews??0;
    const ratePct=r.latestUnitRate?.ratePct??(Number.isFinite(c?.unitRate2025?.rate)?Math.round(c.unitRate2025.rate*1000)/10:Number.isFinite(c?.unitRate?.rate)?Math.round(c.unitRate.rate*1000)/10:null);
    // Hide 0-count read buttons so users never tap into an empty room; link 評価・詳細 directly to the 1/4 full card!
    const countPills=[
      pillAction(`過去問 ${total}`,{type:'postback',label:cut(`過去問を一覧で見る`,20),data:`q:examsall:${c.id}`}),
      ...(matCount>0&&firstMat?[pillAction(`資料 ${matCount}`,pb(cut(`資料 ${matCount}`,20),`${firstMat.command||firstMat.path||'hub/資料'}`,firstMat.label||'資料'))]:[]),
      ...(revCount>0?[pillAction(`声 ${revCount}`,msg('評判は？'))]:[]),
    ];
    const extraPills=[
      pillAction('評価・詳細を見る',msg('すべての情報を見る'),'#FF6B6B'),
    ];
    const metaParts=[
      m.totalSolved?`AI解説 ${m.totalSolved}件`:'',
      m.oldestYear&&m.newestYear?(m.oldestYear===m.newestYear?`${m.newestYear}年`:`${m.oldestYear}〜${m.newestYear}年`):'',
      ratePct!=null?`修得率 ${ratePct}%`:'',
    ].filter(Boolean);
    const body=[
      t(r.title||c.name,{size:'xs',color:C.muted}),
      t(`過去問 ${total}件`,{size:'lg',weight:'bold',margin:'xs'}),
      ...(metaParts.length?[t(metaParts.join('・'),{size:'xs',color:C.muted,margin:'xs',wrap:true})]:[]),
      headerRow,
      ...rSlice.map(buildRow),
      t('水色＝過去問　濃青＝AI解説つき　数字＝件数',{size:'xxs',color:C.muted,margin:'md',wrap:true}),
      ...(m.totalSolved&&chunkIdx===0?[sep(),row(msg('解説して'),[t('AIの解答・解説を見る',{size:'xs',weight:'bold',color:C.accent})])]:[]),
      ...(solvedToggle&&chunkIdx===0?[{type:'box',layout:'horizontal',spacing:'sm',margin:'sm',contents:[solvedToggle]}]:[]),
      ...(chunkIdx===0?[{type:'box',layout:'horizontal',spacing:'sm',margin:'sm',contents:countPills}]:[]),
      ...(chunkIdx===0&&extraPills.length?[{type:'box',layout:'horizontal',spacing:'sm',margin:'sm',contents:extraPills}]:[]),
    ];
    return card({label:'過去問マップ',right:rowChunks.length>1?`${chunkIdx+1}/${Math.min(3,rowChunks.length)}`:'',body});
  });
  while(bubbles.length>1&&Buffer.byteLength(JSON.stringify(bubbles),'utf8')>44_000)bubbles.pop();
  return [{type:'flex',altText:`${r.title||c.name} 過去問 ${total}件（先生×年度）`,contents:bubbles.length===1?bubbles[0]:{type:'carousel',contents:bubbles}}];
}
function voicesBubble(r){
  const v=r.voices||{count:0,snippets:[],key:r.course?.baseKey,title:r.title};
  const wikiBase=PAGE_BASE.replace(/c\/$/,'wiki/');
  const url=`${wikiBase}${encodeURIComponent(v.key||r.course?.baseKey||'')}/${encodeURIComponent('みんなの声')}?edit=1#edit`;
  const body=[t(v.title||r.title,{size:'xs',color:C.muted}),t(`みんなの声 ${v.count}件`,{size:'lg',weight:'bold',margin:'xs'})];
  if(v.snippets.length)for(const s of v.snippets)body.push(sep(),t(cut(s,110),{size:'sm',margin:'sm',wrap:true}));
  else body.push(t('まだ書き込みはない。授業の雰囲気や対策を書き足せる。',{size:'sm',color:C.muted,margin:'md',wrap:true}));
  body.push(sep(),{type:'box',layout:'horizontal',spacing:'sm',margin:'md',contents:[
    ...(v.count?[pillAction('みんなの声を読む',pb('みんなの声を読む','評判は？','評判は？'))]:[]),
    pillUri('一言残す ↗',url)]});
  return card({label:'みんなの声',body});
}
export const MAP_INVITE='この講義のこと、そのまま聞いて（例：去年と傾向変わった？　この先生どう？）。';
function courseInfoSummaryBubble(r){
  const c=r.course;
  if(!c)return null;
  const rates=(c.unitRates?.length?c.unitRates:[c.unitRate2025,c.unitRate].filter(Boolean))
    .filter(x=>Number.isFinite(x?.rate)&&(x.registered==null||x.registered>=5))
    .sort((a,b)=>Number(b.year||0)-Number(a.year||0));
  const u=rates[0]||null;
  const assess=String(c.assessment||'').replace(/\s+/g,' ').trim();
  if(!u&&!assess)return null;
  const body=[
    t(r.title||c.base||c.name,{size:'xs',color:C.muted}),
    t('評価方法・単位修得率',{size:'lg',weight:'bold',margin:'xs'}),
    ...(u?[sep(),t(`${u.year}年度 単位修得率：${Math.round(u.rate*1000)/10}%（${u.registered}人中${u.earned??u.acquired??u.passed??Math.round(u.registered*u.rate)}人）`,{size:'sm',weight:'bold',color:C.accent,margin:'sm',wrap:true})]:[]),
    ...(assess?[sep(),t('評価方法（公式シラバス）',{size:'xxs',color:C.muted,margin:'sm'}),t(cut(assess,240),{size:'sm',margin:'xs',wrap:true})]:[]),
    sep(),
    {type:'box',layout:'horizontal',spacing:'sm',margin:'sm',contents:[
      pillAction('評価・詳細を見る',msg('すべての情報を見る'),'#FF6B6B'),
      ...(c.officialUrl?[pillUri('シラバス ↗',c.officialUrl)]:[])
    ]}
  ];
  return card({label:'講義情報',body});
}
function courseMapMessages(r){
  // Related titles move to quick-reply chips (never a tall empty tombstone bubble in the carousel!).
  const relActions=(r.relatedTitles||[]).slice(0,2).map(x=>pb(cut(x.title,20),`coursemap:${x.key}`,x.title));
  const actions=[msg('評価方法は？'),msg('単位取得率は？'),msg('評判は？'),...relActions,msg('すべての情報を見る')];
  const bubbles=[];
  if(r.matrix?.rows?.length&&r.matrix?.cols?.length){
    const mapR={...r,course:r.mapCourse||r.course,title:r.altTitle||r.title,matrixView:true,examTotal:r.examTotal};
    const out=examMatrixCard(mapR)[0]?.contents;
    if(out)bubbles.push(...(out.type==='carousel'?out.contents:[out]));
  }else{
    // 0-exam landing: immediately surface official syllabus assessment & unit pass rate instead of an empty room!
    const infoCard=courseInfoSummaryBubble(r);
    if(infoCard)bubbles.push(infoCard);
  }
  bubbles.push(voicesBubble(r));
  while(bubbles.length>2&&Buffer.byteLength(JSON.stringify(bubbles),'utf8')>46_000)bubbles.splice(bubbles.length-2,1);
  const altText=cut(r.anomalyLead||r.message||`${r.title} 過去問マップ`,380);
  // Only show crowd footprint when there is genuine social proof (>=20 total opens or >=10 recent people).
  // Single-digit counters ("3人・のべ7回") hurt trust and break the Silence Gate on repeat lookups.
  const fpOk=!r.silentRepeat&&r.footprint&&(r.footprint.total>=20||r.footprint.people>=10);
  const fpLine=fpOk?footprintLine(r.footprint):'';
  const flexMsg={type:'flex',altText,contents:bubbles.length===1?bubbles[0]:{type:'carousel',contents:bubbles.slice(0,12)}};
  // Silence Gate:
  // - On normal course_map: NEVER repeat raw specs already inside the card; speak ONLY when a deterministic anomaly or strong footprint/nearLead exists!
  // - On repeat visits (silentRepeat) or when nothing anomalous exists, return the Flex card silently with quickReply attached directly.
  if(r.route==='course_map'){
    const leadText=r.silentRepeat?'':[r.nearLead||'',r.anomalyLead||'',fpLine].filter(Boolean).join('\n');
    if(!leadText){
      flexMsg.quickReply={items:actions.slice(0,13).map(a=>({type:'action',action:a}))};
      return [flexMsg];
    }
    return [chatBubble(leadText,actions),flexMsg];
  }
  if(r.silentRepeat){
    flexMsg.quickReply={items:actions.slice(0,13).map(a=>({type:'action',action:a}))};
    return [flexMsg];
  }
  const altNote=r.altTitle?`※下のマップは関連講義「${r.altTitle}」の過去問`:'';
  const altLead=r.anomalyLead?[r.anomalyLead,altNote,fpLine].filter(Boolean).join('\n'):[r.message,fpLine].filter(Boolean).join('\n');
  return [chatBubble(altLead,actions),flexMsg];
}
function courseMapsMessages(r){
  const bubbles=r.items.slice(0,10).map(x=>{
    const years=x.from&&x.to?(x.from===x.to?`${x.to}年`:`${x.from}〜${x.to}年`):'';
    const body=[t(x.title,{size:'md',weight:'bold',wrap:true}),
      t(`過去問 ${x.exams}件`,{size:'xl',weight:'bold',margin:'md',color:x.exams?C.text:C.muted}),
      t([x.solved?`AI解説 ${x.solved}件`:'',years,`みんなの声 ${x.reviews}件`,x.classes>1?`${x.classes}クラス`:''].filter(Boolean).join('・'),{size:'xs',color:C.muted,margin:'xs',wrap:true})];
    const btnLabel=x.exams?'マップを開く':'評価方法・修得率を見る';
    return {...card({label:'講義',body,footer:[{type:'button',style:'primary',height:'sm',color:C.button,action:pb(btnLabel,`coursemap:${x.key}`,x.title)}]})};
  });
  return [chatBubble(r.message),{type:'flex',altText:cut(r.message,380),contents:bubbles.length===1?bubbles[0]:{type:'carousel',contents:bubbles}}];
}
function examLeadLine(r){
  if(r.replyLead)return r.replyLead;
  const title=r.title||r.course?.base||r.course?.name||'この講義';
  const total=Number(r.examTotal)||(r.listed||[]).length;
  const m=r.matrix;
  if(m){
    const cands=[];
    if(m.totalSolved>0&&m.totalSolved>=Math.ceil(total*0.5))cands.push({k:'solved',text:`${title}、${total}件。うち${m.totalSolved}件にAI解説がついてる。`});
    if(m.gapYear)cands.push({k:'gap',text:`${title}、${total}件。${m.gapYear}年の分はどの先生のも見つかってない。`});
    if(m.newestYear)cands.push({k:'newest',text:`${title}、${total}件。いちばん新しいのは${m.newestYear}年${m.newestTeacher&&m.newestTeacher!=='不明'?`の${m.newestTeacher}先生の分`:''}だよ。`});
    const pick=cands.find(x=>x.k!==r.prevLeadKind)||cands[0];
    if(pick){r.examLeadKind=pick.k;return pick.text}
  }
  r.examLeadKind='count';
  return `${title}の過去問、${total}件あったよ。`;
}
export function examsCard(r){
  if(r.matrixView&&r.matrix?.rows?.length&&r.matrix?.cols?.length)return examMatrixCard(r);
  const c=r.course,listed=r.listed||[],verified=new Set(r.verified),restricted=r.restrictedNotices||[];
  const cleanPaperTitle=s=>String(s||'').replace(/[（(]\s*[）)]/g,'').replace(/\s+/g,' ').trim();
  // Slim single-cell drilldown card (when user tapped a cell on the matrix: zero redundant counters, zero internal IDs, no extra back button).
  if(r.matrixCell&&listed.length){
    const body=[
      t(r.title||c.name,{size:'xs',color:C.muted}),
      t(r.cellHeading||`${listed.length}件`,{size:'md',weight:'bold',margin:'xs'}),
    ];
    // Group consecutive photo files (IMG_xxxx / timestamp photos) visually while preserving direct links.
    const isPhoto=e=>/\.(?:jpe?g|png)$/i.test(String(e.label||''))||/^IMG_\d+/i.test(String(e.label||'').split(/[\\/]/).at(-1));
    const photoCount=listed.filter(isPhoto).length;
    if(photoCount>=2&&photoCount===listed.length)body.push(t(`写真 ${photoCount}枚`,{size:'xs',color:C.accent,margin:'xs'}));
    for(const e of listed.slice(0,6)){
      const sol=e.restricted?null:solutionFor(sourceIdOf(e));
      const ai=EXAM_META_AI[sourceIdOf(e)||e?.sourceId||e?.id||'']||null;
      let rawName=cleanPaperTitle(String(e.label||'過去問').split(/[\\/]/).at(-1).replace(/\.(?:pdf|jpe?g|png|txt)$/i,''));
      for(const name of [c.base,c.name,r.title].filter(Boolean).sort((a,b)=>b.length-a.length))if(rawName.startsWith(name))rawName=cleanPaperTitle(rawName.slice(name.length).replace(/^[\s_\-–—　]+/,''));
      const kindTag=ai?.k||(/中間/.test(rawName)?'中間試験':/期末/.test(rawName)?'期末試験':/解答/.test(rawName)?'解答':/レポート/.test(rawName)?'レポート':isPhoto(e)?'写真':'問題');
      const dispYear=e.year||ai?.y||'年度不明';
      const dispTeacher=e.teacher||ai?.t||'';
      const btnLabel=cleanPaperTitle(`${dispYear} ${dispTeacher} ${kindTag}`).slice(0,40)||'問題を見る';
      const aiNote=ai&&((!e.year&&ai.y)||(!e.teacher&&ai.t)||ai.k)?`AI読取（${[ai.y&&`${ai.y}年`,ai.t&&`${ai.t}先生`,ai.k].filter(Boolean).join('・')}）`:'';
      body.push(sep());
      if(sol){
        body.push({type:'box',layout:'horizontal',spacing:'xs',margin:'sm',contents:[
          {type:'button',height:'sm',style:'primary',color:C.button,flex:1,action:msg('解説を開く',`${sol.year||e.year||''}年 ${sol.teacher||''} の解説`.replace(/\s+/g,' '))},
          {type:'button',height:'sm',style:'secondary',flex:1,action:uri('問題を見る',openUrl(e))}
        ]});
        if(sol.editorial?.headline)body.push(t(sol.editorial.headline,{size:'xs',color:C.text,margin:'xs',wrap:true}));
      }else{
        body.push({type:'button',height:'sm',style:'secondary',margin:'sm',action:uri(btnLabel,openUrl(e))});
      }
      if(aiNote)body.push(t(aiNote,{size:'xxs',color:C.accent,margin:'xs'}));
      if(rawName)body.push(t(cut(rawName,48),{size:'xxs',color:C.muted,margin:'xs',wrap:true}));
    }
    const bubble=card({label:'過去問',right:'',body});
    return [{type:'flex',altText:`${r.title||c.name} ${r.cellHeading||''}`,contents:bubble}];
  }
  const noticeBlocks=()=>restricted.flatMap(e=>[sep(),lockedRow(e.label||e.recordKind||'非公開資料',e.copyrightNotice||'著作権の都合により非公開です。')]);
  if(!listed.length){
    const title=r.title||c.name;
    const noExamHint=c?.assessmentInfo?.exam===false?'そもそも期末テストがない形式だよ。':'';
    const lines=[`${title} の過去問はまだ収録されていない。${noExamHint}`];
    if(restricted.length){
      lines.push('');
      for(const e of restricted)lines.push(`・${e.label||e.recordKind||'非公開資料'}：${e.copyrightNotice||'本文は非公開です。'}`);
    }
    return chatBubble(lines.join('\n'),dynamicCourseQuickActions(r,{max:4}));
  }
  const span=r.years?.length?(r.years[0]===r.years[r.years.length-1]?`${r.years[0]}年`:`${r.years[0]}〜${r.years[r.years.length-1]}年`):'';
  const total=Number(r.examTotal)||listed.length,offset=Math.min(listed.length,Math.max(0,Number(r.examOffset)||0)),page=listed.slice(offset);
  if(!page.length)return flex(r,card({label:'講義',body:[t(r.title||c.name,{size:'xs',color:C.muted}),t('過去問一覧はここまでです。',{margin:'md'})]}),[]);
  // Keep medium lists compact vertically by spreading <=60 papers across horizontal swipe cards (5 per bubble);
  // giant >60 archives use tight rows so the full catalog stays within LINE's 12-bubble carousel budget.
  const compact=listed.length>60,ultraCompact=listed.length>180;
  let compactSolutionAdded=false;
  const paperRow=(e,rowNo)=>{const sol=e.restricted?null:solutionFor(sourceIdOf(e));let shortLabel=cleanPaperTitle(String(e.label||'過去問').split(/[\\/]/).at(-1).replace(/\.(?:pdf|jpe?g|png|txt)$/i,''));for(const name of [c.base,c.name,r.title].filter(Boolean).sort((a,b)=>b.length-a.length))if(shortLabel.startsWith(name))shortLabel=cleanPaperTitle(shortLabel.slice(name.length).replace(/^[\s_\-–—　]+/,''));if(compact){for(const repeated of [e.teacher,String(e.year||'')].filter(Boolean))shortLabel=cleanPaperTitle(shortLabel.replace(repeated,''));shortLabel=shortLabel.slice(-10)}else shortLabel=shortLabel.slice(0,48);const teacher=ultraCompact?String(e.teacher||'').slice(0,2):e.teacher;const label=ultraCompact?`${e.year??'?' }${teacher?`　${teacher}`:''} ${rowNo}`:`${e.year??(e.restricted?'非公開資料':'年度不明')}${teacher?`　${teacher}`:''}${!compact&&verified.has(e)?'　✓':''}${shortLabel?`　${shortLabel}`:''}`;const openButton={type:'button',height:'sm',style:'secondary',...(!compact?{margin:'xs'}:{}),action:{type:'uri',label:label.slice(0,40)||'過去問を開く',uri:safeUri(openUrl(e))}};if(compact&&!e.restricted){const out=[openButton];if(sol&&!compactSolutionAdded){compactSolutionAdded=true;out.push(t('AI解答と解説',{size:'xxs',color:C.accent,weight:'bold',action:msg(`${sol.year||e.year||''}年 ${sol.teacher||''} の解説`.replace(/\s+/g,' '))}))}return out}const out=[e.restricted?{type:'box',layout:'vertical',spacing:'sm',margin:'sm',contents:[t(label,{size:'xs',weight:'bold',wrap:true}),t(e.copyrightNotice||'非公開',{size:'xs',wrap:true})]}:openButton,...(fileNote(e,r)?[t(fileNote(e,r),{size:'xxs',color:C.chev,maxLines:2,wrap:true})]:[])];if(sol)out.push(t(`AI解答と解説　${sol.editorial?.headline||''}`,{size:'xxs',color:C.accent,weight:'bold',action:msg(`${sol.year||e.year||''}年 ${sol.teacher||''} の解説`.replace(/\s+/g,' ')),margin:'xs',wrap:false}));return out};
  const pageRows=page.map((e,i)=>paperRow(e,offset+i+1));
  const packed=paginateExamEntries(pageRows,{maxMessages:1,maxEntriesPerBubble:compact?Math.max(12,Math.ceil(pageRows.length/12)):5,maxCarouselBytes:compact?49_000:46_000,buildBubble:(items,a,b)=>{
    const content=compact&&a>0?[]:[t(r.title||c.name,{size:'xs',color:C.muted})];
    if(a===0){content.push(t(`過去問 全${total}件`,{size:'lg',weight:'bold',margin:'sm'}),t(`${offset+a+1}〜${offset+b}件目`,{size:'md',weight:'bold',margin:'sm'}));if(!compact&&r.note)content.push(t(r.note,{size:'xs',color:C.accent,margin:'sm',wrap:true}));if(!compact)content.push(t([span,verified.size?`本文確認済み ${verified.size}件`:null].filter(Boolean).join('　')||' ',{size:'xs',color:C.muted}));content.push(...noticeBlocks())}
    else content.push(t(`${offset+a+1}〜${offset+b}件目`,{size:'md',weight:'bold',margin:'sm'}));
    items.forEach(nodes=>content.push(...nodes));
    if(a===0&&!compact&&total<=5)content.push(...pills(r));
    if(a===0&&!compact&&total<=5)content.push(sep(),...examples('',['過去問の傾向は変わった？','解説して','問題を見せて',...((r.course?.practice||[]).length?['演習問題']:[])]));
    const bubble=card({label:'講義',right:'',body:content});if(compact)bubble.body.spacing='xs';return bubble;
  }});
  if(packed.hasMore){const lastPage=packed.pages[packed.pages.length-1],last=lastPage[lastPage.length-1];last.footer={type:'box',layout:'vertical',spacing:'sm',paddingAll:'lg',contents:buttons([{label:'続きの過去問',text:`続きの過去問 ${r.examCourseId||c.id} ${offset+packed.nextOffset}`}])}}
  const extraQuick=r.teacherFilter&&r.groupExamTotal>total?[msg(`科目全体の過去問(${r.groupExamTotal})`,'過去問ある？')]:[];
  return packed.pages.map((contents,idx)=>{const m=flex(r,contents.length===1?contents[0]:{type:'carousel',contents},[]);return idx===packed.pages.length-1&&extraQuick.length?{...m,quickReply:qr(extraQuick)}:m});
}
export function reviewsCard(r){
  const c=r.course||{name:r.title||'学生の記録'};
  const sourceUrl=studentSourceUrl,verifiedSummary=verifiedStudentSummary;
  const label=x=>x.campus?'外部レビュー':x.kindLabel||x.sourceLabel||sourceType(sourceUrl(x));
  const summaryHeading=x=>isOperatorApprovedSourceUnknownSummary(x)?'ユーザー評価の要約':'学生投稿の要約（AI）';
  const metadata=studentRecordMetadata;
  if(r.reviewList){
    const page=Math.max(0,Number(r.reviewListPage)||0),size=12,start=page*size,items=(r.reports||[]).slice(start,start+size),more=start+items.length<(r.reports||[]).length;
    const bubbles=items.map((x,i)=>{
      const summary=verifiedSummary(x),original=isCampusStudentRecord(x)?'':verifiedSourceText(x),title=x.fullHeading||x.sourceTitle||x.title||`${label(x)}の記録`;
      const body=[t(summary?summaryHeading(x):title,{size:'md',weight:'bold',wrap:true}),t(metadata(x),{size:'xxs',color:C.muted,margin:'sm',wrap:true})];
      if(summary)body.push(sep(),t(summary,{size:'sm',margin:'md',wrap:true}));
      else if(original)body.push(sep(),t(original,{size:'sm',margin:'md',wrap:true}));
      const href=sourceUrl(x),footer=[];if(href)footer.push({label:'出典を開く',uri:href});
      if(more&&i===items.length-1)footer.push({label:'続きの一覧',text:'続きの一覧'});
      return card({label:'学生の記録',right:`${start+i+1}/${r.reports.length}`,body,footer:buttons(footer)});
    });
    if(!bubbles.length)return flex(r,card({label:'学生の記録',body:[t('公開されている学生の記録はありません。')]}),[]);
    return flex(r,{type:'carousel',contents:bubbles},[]);
  }
  const wikiBase=PAGE_BASE.replace(/c\/$/,'wiki/');
  const voicesUrl=`${wikiBase}${encodeURIComponent(c.baseKey||c.id)}/${encodeURIComponent('みんなの声')}?edit=1#edit`;
  const cleanT=s=>{const x=String(s||'').replace(/[\s　]+/g,' ').replace(/(?:先生|教授)+$/,'').trim();return x?`${x}先生`:''};
  const title=r.title||c.name;
  const wm=r.wikiMeta||null;
  if(!r.reports.length&&!wm?.body){
    return [chatBubble(`${title} のみんなの声はまだありません。`,dynamicCourseQuickActions(r,{max:3})),{type:'flex',altText:`${title} みんなの声`,contents:card({label:'みんなの声',body:[t(title,{size:'xs',color:C.muted}),t('まだ書き込みはありません。授業の雰囲気や対策を書き足せます。',{size:'sm',margin:'sm',wrap:true}),sep(),{type:'box',layout:'vertical',margin:'sm',paddingTop:'sm',paddingBottom:'sm',cornerRadius:'md',borderWidth:'1px',borderColor:C.chev,alignItems:'center',action:uri('みんなの声に書き足す',voicesUrl),contents:[t('みんなの声に書き足す ↗',{size:'xs',weight:'bold',color:C.text,align:'center'})]}]})}];
  }
  const shown=(r.displayReports||r.reports.slice(0,5)).slice(0,5);
  const reviewBubbles=[];
  if(wm?.body){
    reviewBubbles.push(card({label:'みんなの声',right:`1/${shown.length+1}`,body:[
      t(title,{size:'xs',color:C.muted}),
      t(`wiki（${wm.lastHandle||'名無しの学生'}・${wm.coarseTime||'今日'}）`,{size:'md',weight:'bold',margin:'xs'}),
      sep(),
      t(cut(wm.body,320),{size:'sm',margin:'sm',wrap:true}),
      sep(),
      {type:'box',layout:'vertical',margin:'sm',paddingTop:'sm',paddingBottom:'sm',cornerRadius:'md',borderWidth:'1px',borderColor:C.chev,alignItems:'center',action:uri('みんなの声に書き足す',voicesUrl),contents:[t('みんなの声に書き足す ↗',{size:'xs',weight:'bold',color:C.text,align:'center'})]}
    ]}));
  }
  shown.forEach((x,i)=>{
    const summary=verifiedSummary(x),original=isCampusStudentRecord(x)?'':verifiedSourceText(x),href=sourceUrl(x),meta=metadata(x);
    const srcLabel=isCampusStudentRecord(x)?'外部レビュー':/#line-review$/i.test(href)?'wiki':/blog|hatena|note/i.test(href)?'ブログ':'学生記録';
    const recT=cleanT(x.teacher);
    const clip=original?String(original).replace(/\s+/g,' ').trim():'';
    const bodyText=summary?summary:(clip?(clip.length>180?clip.slice(0,180)+'…':clip):'（本文抜粋は非表示）');
    const isSelfLineReview=/#line-review$/i.test(href);
    const relNote=x.relationshipNote?t(x.relationshipNote,{size:'xxs',color:C.accent,margin:'xs',wrap:true}):null;
    const bBody=[
      t(title,{size:'xs',color:C.muted}),
      t(`${srcLabel}${recT?`（${recT}のクラス）`:''}`,{size:'md',weight:'bold',margin:'xs'}),
      ...(meta?[t(meta,{size:'xxs',color:C.muted,margin:'xs',wrap:true})]:[]),
      ...(relNote?[relNote]:[]),
      sep(),
      t(bodyText,{size:'sm',margin:'sm',wrap:true}),
      ...(href&&!isSelfLineReview?[sep(),row(uri('出典を見る',href),[t('出典を見る ↗',{size:'xs',weight:'bold',color:C.accent})])]:[]),
      ...(i===0&&!wm?.body?[sep(),{type:'box',layout:'vertical',margin:'sm',paddingTop:'sm',paddingBottom:'sm',cornerRadius:'md',borderWidth:'1px',borderColor:C.chev,alignItems:'center',action:uri('みんなの声に書き足す',voicesUrl),contents:[t('みんなの声に書き足す ↗',{size:'xs',weight:'bold',color:C.text,align:'center'})]}]:[])
    ];
    reviewBubbles.push(card({label:'みんなの声',right:`${reviewBubbles.length+1}/${shown.length+(wm?.body?1:0)}`,body:bBody}));
  });
  const totalCount=r.reports.length+(wm?.body?1:0);
  const shownTeachers=[...new Set(shown.map(x=>cleanT(x.teacher)).filter(Boolean))].slice(0,3);
  const lead=`みんなの声 ${totalCount}件${shownTeachers.length?`（${shownTeachers.join('・')}のクラス）`:''}`;
  const actions=[...(r.reports.length?[pb('一覧を見る','一覧','一覧')]:[]),...dynamicCourseQuickActions(r,{max:3})];
  return [chatBubble(lead,actions),{type:'flex',altText:`${title} みんなの声 ${totalCount}件`,contents:reviewBubbles.length===1?reviewBubbles[0]:{type:'carousel',contents:reviewBubbles}}];
}
// Answers are cards too: the text, tappable source lines, then the same tappable examples as every other card.
export function evidenceCard(r){
  const c=r.course;
  const blocks=[`${c.base||c.name} の情報源・根拠`];
  if(r.method)blocks.push(r.method);
  for(const src of r.lastSources||[])if(src?.url)blocks.push(`直前の出典（${src.title||'出典'}）: ${safeUri(src.url)}`);
  for(const it of r.items||[]){
    const ls=[`【${it.head}】`,...(it.lines||[])];
    if(it.url)ls.push(`${it.label||'出典'}: ${safeUri(it.url)}`);
    blocks.push(ls.join('\n'));
  }
  return chatBubble(blocks.join('\n\n'),dynamicCourseQuickActions(r,{max:4}));
}
export function answerMessage(r){
  const c=r.course;
  const structuredRate=Array.isArray(r.rates);
  if(structuredRate){
    if(!r.rates.length)return chatBubble(`${r.title||c?.base||c?.name||''} は公開統計に同名科目がない。`.trim(),dynamicCourseQuickActions(r,{max:4}));
    const rates=[...r.rates].sort((a,b)=>(Number(b.year)||0)-(Number(a.year)||0));
    const groups=[rates];
    const sourceUrl=c?pageUrl(c)+'#unit-rate':(r.sources||[])[0]?.url||rates.find(x=>x.sourceUrl||x.source?.url)?.sourceUrl||rates.find(x=>x.source?.url)?.source?.url;
    const bubbles=groups.map((group,i)=>{
      const body=[t(r.title||c?.name||'',{size:'xs',color:C.muted}),...(groups.length>1?[t(`${group.at(-1)?.year??''}〜${group[0]?.year??''}年度`,{size:'xxs',color:C.muted,margin:'xs'})]:[]),...rateTableFlex(group,{text:t,link:uri,summary:i===0,source:i===0&&sourceUrl?{label:'年度別出典',url:sourceUrl}:null})];
      if(i===groups.length-1){const ask=askBlock(r);if(ask.length)body.push(sep(),...ask)}
      return card({label:'講義',right:groups.length>1?`${i+1}/${groups.length}`:'',body});
    });
    return flex(r,groups.length>1?{type:'carousel',contents:bubbles}:bubbles[0],[]);
  }
  const srcs=(r.sources||[]).filter(s=>s?.url);
  // Link-heavy responses (such as 原本 with PDF + archive + exam page) render as a clean Flex link card to avoid ugly raw URLs / OGP spam.
  if(r.route==='rule_paper_source'||r.route==='rule_exam_teacher'||srcs.length>=2){
    const body=[...(r.title?[t(r.title,{size:'xs',color:C.muted})]:[]),t(r.text,{size:'sm',margin:r.title?'sm':'none'})];
    for(const src of srcs.slice(0,8)){
      body.push(sep(),row(uri(cut(src.title||'開く',40),src.url),[t(src.title||'開く',{size:'sm',weight:'bold',color:C.accent})]));
    }
    const qActions=r.course&&!/^faq/.test(r.route||'')?dynamicCourseQuickActions(r,{max:4}):[];
    return flex(r,card({label:r.route==='rule_paper_source'?'原本':'リンク',body}),qActions);
  }
  const lines=[r.text];
  for(const src of srcs)lines.push(`${src.title||'出典'}: ${safeUri(src.url)}`);
  const qActions=r.course&&!/^faq/.test(r.route||'')?dynamicCourseQuickActions(r,{max:4}):[];
  return chatBubble(lines.join('\n\n'),qActions);
}
// 「想定していた返答と違う」: a small separate button under every reply (LINE's quick reply, with a red ✖ icon), not inside
// the card. Tapping it sends FEEDBACK_TEXT; the router records the exchange before it for learning (see route() and the adapter).
export const FEEDBACK_TEXT='✖ 想定していた返答と違う';
// Feedback text is handled in line-adapter.mjs. Sending FEEDBACK_TEXT still works.
// An English question answered from rules gets one English line on top (features/study/english.mjs); LINE allows 5 messages.
export function flexMessages(r){const m=buildMessages(r);return r?.englishLead&&Array.isArray(m)&&m.length<5?[{type:'text',text:r.englishLead},...m]:m}
// 「過去問の傾向は変わった？」 with an analysis: what the exam is like, what stays, what changed, by teacher, what to solve.
function trendMessages(r){
  const x=r.trend,title=r.title||r.course?.base||'';const conf={high:'確度 高',medium:'確度 中',low:'確度 低'}[x.confidence]||'';
  const head=[t(title,{size:'xs',color:C.muted}),t('過去問の傾向',{size:'lg',weight:'bold',margin:'sm'}),t([x.basis,conf].filter(Boolean).join('　'),{size:'xxs',color:C.muted,margin:'xs'})];
  const b1=[...head,t(x.summary,{size:'sm',margin:'md'}),sep(),t('形式',{size:'xs',color:C.accent,weight:'bold',margin:'md'}),t(x.format,{size:'xs',margin:'xs'}),t('難しさ',{size:'xs',color:C.accent,weight:'bold',margin:'md'}),t(x.difficulty,{size:'xs',margin:'xs'})];
  const b2=[t(title,{size:'xs',color:C.muted}),t('毎年出るもの',{size:'md',weight:'bold',margin:'sm',color:C.accent}),...(x.stable||[]).slice(0,6).flatMap(s=>[t('・'+s.topic,{size:'sm',margin:'sm'}),t(s.years,{size:'xxs',color:C.muted})])];
  if((x.changes||[]).length)b2.push(sep(),t('変わったこと',{size:'md',weight:'bold',margin:'md',color:C.accent}),...x.changes.slice(0,5).flatMap(c=>[t(c.when,{size:'xs',weight:'bold',margin:'sm'}),t(c.what,{size:'xs'})]));
  else b2.push(sep(),t('目立った変化は見えない。',{size:'xs',margin:'md'}));
  const b3=[t(title,{size:'xs',color:C.muted}),t('先生ごと',{size:'md',weight:'bold',margin:'sm',color:C.accent}),...(x.eras||[]).slice(0,6).flatMap(e=>[t(`${e.teacher}　${e.years}`,{size:'xs',weight:'bold',margin:'sm'}),t(e.style,{size:'xs'})]),sep(),t('今年度の担当なら',{size:'xs',color:C.accent,weight:'bold',margin:'md'}),t(x.forCurrent,{size:'xs',margin:'xs'})];
  const practice=(x.practice||[]).slice(0,5);
  if(practice.length)b3.push(sep(),...examples('解くならこの紙：',practice.map(p=>{const m=String(p.paper).match(/(\d{4})\D*(.*)/);return m?`${m[1]}年 ${m[2].trim()} の解説`.replace(/\s+/g,' '):String(p.paper)})));
  b3.push(t(`分析：${x.model||'AI'}が問題文から作成。年度の取り違えがあり得る。`,{size:'xxs',color:C.muted,margin:'md'}));
  const bubbles=[b1,b2,b3].map((body,i)=>card({label:'過去問の傾向',right:`${i+1}/3`,body}));
  return [flex(r,{type:'carousel',contents:bubbles},[])];
}
// Study materials (features/study/study.mjs). Each card is labelled with its path; details open via 「ⓘ」 (<path>/説明).
const ABOUT={
  root:'小テストや課題のサンプルデータ。配布は規約に沿って対応する。',
  books:'音声は合成音声。問題文の整理や訳・答えは AI が生成しており、誤りがあり得る。',
  en:'単語の番号と見出し語は単語帳データに基づく。意味と例文は AI が生成したもので、本の訳や例文ではない。',
  soudan:'よくある質問をまとめた参考回答。出典は下のリンクを参照。',
};
const aboutOf=part=>ABOUT[part]||(/^en_/.test(part)?ABOUT.en:/^soudan/.test(part)?ABOUT.soudan:/^(?:subject|quiz|aid)$/.test(part)?ABOUT.root:ABOUT.books);
const chunk=(a,n)=>{const out=[];for(let i=0;i<a.length;i+=n)out.push(a.slice(i,i+n));return out};
const audioMsg=(rel,ms)=>({type:'audio',originalContentUrl:audioUrl(rel),duration:Math.max(1000,Number(ms)||1000)});
// Listening audio recordings (assets/study/...).
const EN_AUDIO=(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/').replace(/c\/$/,'assets/study/');
const md=d=>{const x=new Date(d+'T00:00:00Z');return `${x.getUTCMonth()+1}月${x.getUTCDate()}日(${'日月火水木金土'[x.getUTCDay()]})`};
const enAudioMsg=a=>({type:'audio',originalContentUrl:EN_AUDIO+String(a.file).split('/').map(encodeURIComponent).join('/')+'?v=1',duration:Math.max(1000,Number(a.ms)||1000)});
// A slide video with narration for long exercises or dialogues, playable inline in LINE.
const videoMsg=(rel,poster)=>({type:'video',originalContentUrl:audioUrl(rel),previewImageUrl:audioUrl(poster)});
const chipRow=items=>items.length?examples('',items):[];
const go=(label,path)=>({label,action:pb(label,path,label)});
const info=path=>go('ⓘ',`${path}/説明`);
const studyActionBar=()=>{
  const wikiBase=PAGE_BASE.replace(/c\/$/,'wiki/');
  const redBtn=(label,u)=>({type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',paddingStart:'xs',paddingEnd:'xs',cornerRadius:'md',backgroundColor:'#7F1D1D',borderWidth:'1px',borderColor:'#EF4444',alignItems:'center',justifyContent:'center',action:uri(label,u),contents:[t(label,{size:'xs',weight:'bold',color:'#FFFFFF',align:'center',wrap:true})]});
  const normBtn=(label,u)=>({type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',paddingStart:'xs',paddingEnd:'xs',cornerRadius:'md',backgroundColor:'#22406A',borderWidth:'1px',borderColor:C.chev,alignItems:'center',justifyContent:'center',action:uri(label,u),contents:[t(label,{size:'xs',weight:'bold',color:'#FFFFFF',align:'center',wrap:true})]});
  return [sep(),{type:'box',layout:'horizontal',spacing:'sm',margin:'sm',contents:[redBtn('資料を追加する',`${wikiBase}add-request`),normBtn('削除申請を出す',`${wikiBase}removal`)]}];
};
const many=(label,bodies)=>{const n=bodies.length;const bs=bodies.map((b,i)=>card({label:displayStudyPath(label),right:n>1?`${i+1}/${n}`:null,body:(n<=2||i===n-1)?[...b,...studyActionBar()]:b}));return n===1?bs[0]:{type:'carousel',contents:bs.slice(0,12)}};
const pick=(label,path,sub)=>row(pb(label,path,label),[t(label,{size:'md',weight:'bold'}),...(sub?[t(sub,{size:'xxs',color:C.muted})]:[])]);
// Dimmed, flat, non-clickable button box (darker than active #22406A buttons, zero action) so restricted items are unmistakably unclickable.
const lockedRow=(label,sub)=>({
  type:'box',layout:'vertical',margin:'xs',paddingAll:'sm',cornerRadius:'md',
  backgroundColor:'#0B1220',borderWidth:'1px',borderColor:'#1E2A3D',
  contents:[
    t(label,{size:'sm',weight:'bold',color:'#64748B'}),
    t(sub||'著作権の都合により非公開です。',{size:'xxs',color:'#94A3B8',wrap:true,margin:'xs'})
  ]
});
const rowsOf=items=>items.flatMap((x,i)=>i?[sep(),x]:[x]);
// A listening unit rendered as one list: 問題・ヒント・答え tabs on top of each page, packed into at most five messages.
function listenList(r){
  const UP=lunitPath(r.lb,r.unit),V=['problem','hint','answer'],NAMES=['問題','ヒント','答え'],at=V.indexOf(r.view);
  const tabs={type:'box',layout:'horizontal',spacing:'xs',margin:'sm',contents:NAMES.map((s,k)=>({type:'box',layout:'vertical',flex:1,paddingAll:'sm',
    backgroundColor:k===at?C.button:C.dim,action:pb(s,`${UP}/${s}`,s),contents:[t(s,{size:'sm',align:'center',weight:k===at?'bold':'regular',color:k===at?'#FFFFFF':C.muted})]}))};
  const now=t(`いまは「${NAMES[at]}」${at<2?`。${NAMES[at+1]}は上の「${NAMES[at+1]}」から`:''}`,{size:'xxs',color:C.muted,margin:'sm'});
  const top=[tabs,now,...(r.note?[t(r.note,{size:'xs',color:C.accent,margin:'sm'})]:[])];
  const block=it=>[t(`${it.section}　${it.n}/${it.of}`,{size:'xxs',color:C.accent,margin:'md'}),t(it.q,{size:'sm',weight:'bold',margin:'xs'}),
    ...it.choices.map((c,k)=>t(`${String.fromCharCode(65+k)}　${c}`,{size:'xs',margin:'xs'})),
    ...(r.view==='hint'?[t(`ヒント：${it.hint}`,{size:'xs',color:C.muted,margin:'sm'})]:[])];
  // 答え: only the answers, section by section (the questions are on 問題).
  const secs=[];for(const it of r.items){const last=secs[secs.length-1];if(last?.name===it.section)last.items.push(it);else secs.push({name:it.section,items:[it]})}
  const blocks=r.view==='answer'?secs.map(sc=>[t(sc.name,{size:'xs',color:C.accent,weight:'bold',margin:'md'}),
    ...sc.items.map(it=>({type:'box',layout:'horizontal',margin:'sm',spacing:'md',contents:[t(String(it.n),{size:'sm',color:C.muted,flex:0}),t(it.answer,{size:'sm',weight:'bold',color:'#FFFFFF'})]}))]):r.items.map(block);
  const pages=[];let cur=[],bytes=0;
  for(const b of blocks){const n=Buffer.byteLength(JSON.stringify(b));if(cur.length&&bytes+n>7000){pages.push(cur);cur=[];bytes=0}cur.push(...(cur.length?[sep()]:[]),...b);bytes+=n}
  if(cur.length)pages.push(cur);
  const head=[t(`${r.unitName}　${r.title}`,{size:'md',weight:'bold'}),t(`${r.items.length}問`,{size:'xxs',color:C.muted})];
  const foot=[sep(),...(r.view==='answer'?[t(r.listenNote||'参考程度。',{size:'xxs',color:C.muted,margin:'md'})]:[]),...chipRow([r.audio?.length&&go('音声',`${UP}/音声`),go('スクリプト',`${UP}/スクリプト`),go('一覧',lbookPath(r.lb))].filter(Boolean))];
  const label=displayStudyPath(r.path),n=pages.length;
  const bubbles=pages.map((pg,k)=>card({label,right:n>1?`${k+1}/${n}`:null,body:[...(k===0?head:[]),...top,sep(),...pg,...(k===n-1?foot:[])]}));
  // One carousel per message (up to 12 pages and about 45KB each), at most five messages.
  const msgs=[];let group=[],gb=0;
  for(const b of bubbles){const n=Buffer.byteLength(JSON.stringify(b));if(group.length&&(group.length===12||gb+n>45000)){msgs.push(group);group=[];gb=0}group.push(b);gb+=n}
  if(group.length)msgs.push(group);
  return msgs.slice(0,5).map(g=>flex(r,g.length===1?g[0]:{type:'carousel',contents:g},[]));
}
function materialListCards(r){
  const directory=['directory','category','family'].includes(r.part);
  const build=(size,compact=false)=>{const bubbles=[];
  for(let offset=0;offset<r.items.length;offset+=size){
    const items=r.items.slice(offset,offset+size);
    const body=[t(directory?'全科目一覧':r.title,{size:'lg',weight:'bold'}),t(directory?`${offset+1}〜${offset+items.length} / 全${r.total}科目`:`${offset+1}〜${offset+items.length} / ${r.total}件`,{size:'xs',color:C.muted}),...(compact?(xs=>xs):rowsOf)(items.map(x=>{
      const label=directory?(compact&&x.count!=null?`${x.name}（${x.countLabel||`${x.count}ファイル`}）`:x.name):(x.title||x.label||'資料');
      const action=directory?pb(x.name,x.command,x.name):x.url?uri(label,x.url):pb(label,x.command,label);
      if(compact){
        // A single tappable line keeps the complete list within one carousel without exposing internal paths.
        const shortCmd=String(x.command).replace(/^hub\//,'').replace(/\/course-(\d+-\d+)(?=\/|$)/,'/$1');
        const compactAction=x.url&&!directory?{type:'uri',uri:safeUri(x.url)}:{type:'postback',data:'q:'+cut(shortCmd,298)};
        return t(label,{size:'sm',margin:'md',action:compactAction});
      }
      return row(action,[t(label,{size:'sm',weight:'bold'}),...(directory&&x.count?[t(x.countLabel||`${x.count}ファイル`,{size:'xs',color:C.muted})]:[]),...(!directory&&x.sourceLabel?[t(x.sourceLabel,{size:'xxs',color:C.muted})]:[])]);
    })),...(!compact||offset+size>=r.items.length?studyActionBar():[])];
    bubbles.push(card({label:'教材・資料',right:`${bubbles.length+1}/${Math.ceil(r.items.length/size)}`,body}));
  }
  return bubbles;};
  let bubbles=build(8);
  const fits=bs=>bs.length<=12&&Buffer.byteLength(JSON.stringify(flex(r,bs.length===1?bs[0]:{type:'carousel',contents:bs},[])))<=49000;
  if(bubbles.length&&!fits(bubbles)){
    // More rows per card, rather than more vertically stacked messages.
    for(let size=Math.max(8,Math.ceil(r.items.length/12));size<=r.items.length;size++){
      const compact=build(size,true);if(fits(compact)){bubbles=compact;break;}
    }
  }
  if(!bubbles.length)bubbles.push(card({label:'教材・資料',body:[t('資料はありません。')]}));
  if(fits(bubbles))return [flex(r,bubbles.length===1?bubbles[0]:{type:'carousel',contents:bubbles},[])];
  const groups=[];let group=[],bytes=0;
  for(const b of bubbles){const n=Buffer.byteLength(JSON.stringify(b));if(group.length&&(group.length===12||bytes+n>44000)){groups.push(group);group=[];bytes=0}group.push(b);bytes+=n}
  if(group.length)groups.push(group);
  return groups.map(g=>flex(r,g.length===1?g[0]:{type:'carousel',contents:g},[]));
}
function studyMessages(r){
  const P=r.path,L=r.lesson,LP=L?lessonPath(r.book,L.n):'';
  const labelP=displayStudyPath(P);
  const one=body=>[flex(r,card({label:labelP,body:[...body,...studyActionBar()]}),[])];
  if(r.about){
    const E=r.exercise;
    // A 相談's sources: the articles it was written from, each a link.
    if(r.part==='soudan_item')return one([t(ABOUT.soudan,{size:'xs',color:C.muted}),...(r.faq?.sources||[]).filter(s=>s.url).map(s=>t(`${/^運営/.test(s.author||'')?'運営':s.author}「${s.title}」 ›`,{size:'xs',color:C.accent,margin:'md',action:uri(s.title,s.url)}))]);
    const text=r.part==='exercise'?`${E.task}`:aboutOf(r.part);
    return one([t(text,{size:'sm'})]);
  }
  if(['lang','language_records'].includes(r.part)&&Array.isArray(r.items)){
    const typeLabel=x=>x.kind==='student_experience'?'学生の体験談':x.kind==='official_syllabus'?'公式シラバス':({overview:'教材概要',lesson:'課ページ',exercise:'練習問題',reference:'辞書・参照資料'}[x.subtype]||'教材');
    const body=[t(r.lang,{size:'lg',weight:'bold'}),t(`${r.offset+1}〜${Math.min(r.offset+r.items.length,r.total)}件 / 全${r.total}件`,{size:'xs',color:C.muted,margin:'sm'})];
    for(const x of r.items){const source=x.url||x.sourceUrl;body.push(sep(),row(source?uri(x.title||'出典を開く',source):msg(x.title||'資料',x.command||`${ROOT}/${QUIZ}/${r.lang}`),[t([typeLabel(x),x.year&&`${x.year}年度`,x.teacher,x.scope,x.lesson&&`第${x.lesson}課`,x.sourceType].filter(Boolean).join('　'),{size:'xxs',color:C.muted}),t(x.title||'資料',{size:'sm',weight:'bold'}),...(x.summary?[t(x.summary,{size:'xxs',color:C.muted,maxLines:2})]:[]),...(x.access||x.accessStatus||x.caveat||x.note?[t(x.access||x.accessStatus||x.caveat||x.note,{size:'xxs',color:C.muted,maxLines:2})]:[])]))}
    const base=`${PAGE_BASE}materials/${encodeURIComponent(r.lang)}`;
    const footer=buttons([...(r.prevText?[{label:'前の資料',text:r.prevText}]:[]),...(r.nextText?[{label:'次の資料',text:r.nextText}]:[]),{label:'全件をWebで見る',uri:base}]);
    body.push(...studyActionBar());
    return [flex(r,card({label:'資料',right:`${r.page}/${Math.ceil(r.total/8)}`,body,footer}),[])];
  }
  if(r.part==='language_record'&&r.item){const x=r.item,source=x.url||x.sourceUrl;const body=[t(r.lang,{size:'xs',color:C.muted}),t(x.title||'教材情報',{size:'lg',weight:'bold',margin:'sm'}),t([x.kind==='official_material'?'公式教材':x.kind==='official_syllabus'?'公式シラバス':'授業情報',x.subtype,x.year&&`${x.year}年度`,x.teacher,x.scope,x.lesson&&`第${x.lesson}課`,x.sourceType].filter(Boolean).join('　'),{size:'xxs',color:C.muted,margin:'sm'}),...(x.summary?[t(x.summary,{size:'sm',margin:'md'})]:[]),...(x.access||x.accessStatus||x.caveat||x.note?[t(x.access||x.accessStatus||x.caveat||x.note,{size:'xxs',color:C.muted,margin:'sm'})]:[]),...(source?[t('原典を開く ↗',{size:'sm',color:C.accent,margin:'md',action:uri('原典を開く',source)})]:[]),...studyActionBar()];return [flex(r,card({label:'資料',body,footer:buttons([{label:'資料一覧へ',text:`${ROOT}/${QUIZ}/${r.lang}`}])}),[])];}
  if(r.part==='language_none')return [chatBubble(r.message||`${r.lang}の公開資料はまだ収録されていない。`,[pb('ほかの科目',`${ROOT}/${QUIZ}`,'教材・資料の一覧')])];
  switch(r.part){
    // hub/資料: top-level study material directory.
    case 'root':{
      const subs=r.subjects||[];
      const tileColor=name=>{
        if(/微分積分|線形代数|数学|解析|代数|幾何|確率|統計/.test(name))return '#23325C';
        if(/英語|中国語|ドイツ語|フランス語|スペイン語|語学/.test(name))return '#173A42';
        return '#33282A';
      };
      const tile=(s,flexVal,heightPx)=>({
        type:'box',layout:'vertical',flex:flexVal,height:heightPx,paddingAll:'sm',cornerRadius:'md',backgroundColor:tileColor(s.name),justifyContent:'space-between',
        action:pb(s.name,s.command||`${ROOT}/${QUIZ}/${s.name}`,s.name),
        contents:[
          t(cut(s.name,14),{size:'xs',weight:'bold',color:'#FFFFFF',maxLines:2}),
          t(s.countLabel||(s.count?`${s.count}件`:'開く'),{size:'xxs',color:C.accent})
        ]
      });
      // Arrange top subjects into an area-proportional Flex treemap (weight = file/unit count).
      const byWeight=[...subs].sort((a,b)=>(Number(b.count)||1)-(Number(a.count)||1));
      const row1=byWeight.slice(0,2);
      const row2=byWeight.slice(2,5);
      const row3=byWeight.slice(5,8);
      const flexOf=s=>Math.max(2,Math.min(7,Math.round(Math.sqrt(Number(s.count)||4))));
      const mapRows=[];
      if(row1.length)mapRows.push({type:'box',layout:'horizontal',spacing:'xs',margin:'md',contents:row1.map(s=>tile(s,flexOf(s),'74px'))});
      if(row2.length)mapRows.push({type:'box',layout:'horizontal',spacing:'xs',margin:'xs',contents:row2.map(s=>tile(s,flexOf(s),'64px'))});
      if(row3.length)mapRows.push({type:'box',layout:'horizontal',spacing:'xs',margin:'xs',contents:row3.map(s=>tile(s,flexOf(s),'56px'))});
      const catPills=['数学','語学','情報・理工','人社・他'].map(cat=>pillAction(cat,pb(cat,`${ROOT}/分野/${cat}`,`${cat}の資料`)));
      const rootCard=flex(r,card({label:'教材・資料',right:`全${r.directoryCount}科目`,body:[
        t(`全${r.directoryCount}科目`,{size:'lg',weight:'bold'}),
        ...mapRows,
        {type:'box',layout:'vertical',margin:'sm',paddingAll:'sm',cornerRadius:'md',backgroundColor:'#18263D',action:pb('すべての科目を見る',`${ROOT}/一覧`,'資料の全科目一覧'),contents:[
          t(`すべての科目を見る（全${r.directoryCount}科目） →`,{size:'xs',weight:'bold',color:C.accent,align:'center'})
        ]},
        {type:'box',layout:'horizontal',spacing:'xs',margin:'sm',contents:catPills.slice(0,2)},
        {type:'box',layout:'horizontal',spacing:'xs',margin:'xs',contents:catPills.slice(2,4)},
        t('青＝数学　緑＝語学　茶＝専門・情報　面積＝件数',{size:'xxs',color:C.muted,margin:'sm'}),
        ...studyActionBar()
      ]}),[]);
      return r.showFirstTimeNote?[{type:'text',text:'資料データベースだよ。過去問ではなく授業資料や小テストを置いている。'},rootCard]:[rootCard];
    }
    case 'course_materials':case 'course_assessments':case 'directory':case 'category':case 'family':return materialListCards(r);
    case 'quiz':case 'aid':return one([...rowsOf(r.subjects.map(s=>pick(s.name,`${P}/${s.name}`,s.countLabel||s.wip))),...chipRow([info(P)])]);
    // Placeholder when a subject has no published materials yet.
    case 'wip':return [chatBubble(`${r.item?`${r.subject} ${r.item}`:r.subject}：${r.note||'まだ収録がない。'}`,[r.item?pb(cut(r.subject,20),`${ROOT}/${QUIZ}/${r.subject}`,r.subject):pb('ほかの科目',`${ROOT}/${QUIZ}`,'ほかの科目')])];
    // Language study fallback when no material is published yet.
    case 'lang':return [chatBubble(`${r.lang}\n${r.message}`,[msg('情報を送る','要望・不具合'),pb('ほかの科目',`${ROOT}/${QUIZ}`,'ほかの科目')])];
    // スケジュール: the official calendar's picture, then today and the nearest dates; …/一覧 is every date by month.
    case 'sched':{
      const img={type:'image',originalContentUrl:EN_AUDIO+r.image+'?v=1',previewImageUrl:EN_AUDIO+r.preview+'?v=1'};
      const when=e=>e.end&&e.end!==e.start?`${md(e.start)}〜${md(e.end)}`:md(e.start);
      const body=[t(`今日　${md(r.today)}`,{size:'xs',color:C.muted}),
        ...r.todayItems.map(e=>t(`今日：${e.title}${e.lastDay?'（最終日）':e.daysLeft>0?`（${md(e.end)}まで）`:''}`,{size:'lg',weight:'bold',color:'#FFFFFF',wrap:true,margin:'sm'})),
        ...(r.next[0]?[t(r.todayItems.length?'次の予定':'いちばん近い予定',{size:'xxs',color:C.accent,weight:'bold',margin:'md'}),t(`${when(r.next[0])}　${r.next[0].title}`,{size:r.todayItems.length?'md':'lg',weight:'bold',wrap:true}),t(`あと${r.next[0].inDays}日`,{size:'xs',color:C.accent})]:[]),
        ...(r.next.length>1?[sep(),...r.next.slice(1).map(e=>t(`${when(e)}　${e.title}（あと${e.inDays}日）`,{size:'xs',wrap:true,margin:'sm'}))]:[]),
        ...r.terms.map(e=>t(`いま：${e.title}（${md(e.end)}まで）`,{size:'xxs',color:C.muted,margin:'md'})),
        t(r.note,{size:'xxs',color:C.muted,wrap:true,margin:'sm'}),sep(),
        row(uri('公式の学年暦',r.page),[t('公式の学年暦 ›',{size:'xs',color:C.accent})]),...chipRow([go('全部の予定',`${P}/一覧`)])];
      return [img,flex(r,card({label:P,body}),[])];
    }
    case 'sched_all':{
      const byMonth=[];for(const e of r.events){const m=e.start.slice(0,7);let g=byMonth.find(x=>x.m===m);if(!g)byMonth.push(g={m,items:[]});g.items.push(e)}
      const bodies=chunk(byMonth,3).map(gs=>gs.flatMap(g=>[t(`${Number(g.m.slice(5))}月`,{size:'sm',weight:'bold',color:C.accent,margin:'md'}),...g.items.map(e=>t(`${md(e.start)}${e.end?`〜${md(e.end)}`:''}　${e.title}`,{size:'xs',wrap:true,margin:'xs'}))]));
      bodies[bodies.length-1].push(sep(),t(r.periods.join('　'),{size:'xxs',color:C.muted,wrap:true}),row(uri('公式PDF',r.source),[t('公式PDF ›',{size:'xs',color:C.accent})]));
      return [flex(r,many(P,bodies),[])];
    }
    case 'phys':return one([t(r.subject,{size:'md',weight:'bold'}),sep(),...rowsOf(r.parts.map(x=>lockedRow(x,'著作権の都合により非公開です。'))),...chipRow([go('ほかの科目',`${ROOT}/${QUIZ}`)])]);
    case 'copyright_blocked':return one([t(r.item?`${r.subject}　${r.item}`:r.subject,{size:'md',weight:'bold'}),sep(),t(r.note||'著作権の都合により非公開です。',{size:'sm',color:'#F87171',wrap:true,margin:'sm'}),...chipRow([go('リスニング',lbookPath('default')),go('ほかの科目',`${ROOT}/${QUIZ}`)])]);
    case 'en_words_blocked':return one([t(r.subject||'英語 単語',{size:'md',weight:'bold'}),sep(),t(r.note||'著作権の都合により非公開です。',{size:'sm',color:'#F87171',wrap:true,margin:'sm'}),...chipRow([go('リスニング',`${EN_PATH}/リスニング`)])]);
    // 線形代数・微分積分: the teachers' published problems and the past papers.
    case 'math':return one([t(r.subject,{size:'md',weight:'bold'}),sep(),...rowsOf([pick('公開問題',`${P}/公開問題`,'先生が公開している演習問題'),pick('過去問',`${P}/過去問`,'過去の試験と解答')]),...chipRow([go('ほかの科目',`${ROOT}/${QUIZ}`)])]);
    case 'math_pick':return one([t(`${r.subject}　${r.sect}`,{size:'md',weight:'bold'}),sep(),...rowsOf(r.courses.map(c=>pick(c,`${P}/${c}`))),...chipRow([go(r.subject,`${ROOT}/${QUIZ}/${r.subject}`)])]);
    case 'soudan':return one([...rowsOf(r.cats.map(c=>pick(c.name,`${P}/${c.name}`))),...chipRow([info(P)])]);
    case 'soudan_cat':return [flex(r,many(P,chunk(r.items,10).map(ts=>rowsOf(ts.map(x=>row(msg(x,`${P}/${x}`),[t(x,{size:'sm',weight:'bold'})]))))),[])];
    case 'soudan_item':return [chatBubble(`${r.title}\n\n${r.faq?.answer||''}`,[pb('出典を見る',`${P}/説明`,'出典を見る'),pb(cut(r.cat||'相談一覧',20),`${ROOT}/${SOUDAN}/${r.cat}`,r.cat||'相談一覧')])];
    // 英語: vocabulary sets and listening drills.
    case 'en_menu':return one([...rowsOf([
      lockedRow('単語','著作権の都合により非公開です。'),
      pick('リスニング',`${EN_PATH}/リスニング`,'リスニング教材'),
    ]),...chipRow([info(P)])]);
    case 'en_lterms':return one([...rowsOf(r.terms.map(x=>x.restricted
      ?lockedRow(x.term,'著作権の都合により非公開です。')
      :pick(x.term,`${EN_PATH}/リスニング/${x.term}`,'リスニング教材'))),...chipRow([info(P)])]);
    case 'en_listen':{
      const missing=r.missingUnit?[t(`${r.lb==='default'?`Unit ${r.missingUnit}`:`第${r.missingUnit}回`}はまだ入っていない（いまは${r.units.map(u=>u.name).slice(-1)[0]||''}まで）。`,{size:'sm',weight:'bold',color:C.accent})]:[];
      const head=[...missing,t(`${r.term}　${r.label}`,{size:'md',weight:'bold'}),...(r.status?[t(r.status,{size:'xs',color:C.accent})]:[]),...(r.source?[t(r.source+(r.bookAbout?`。${r.bookAbout.replace(/出典不明の資料。?/,'')}`:''),{size:'xs',color:C.muted})]:[])];
      const rows=r.units.map(u=>u.restricted
        ?lockedRow(u.name,'著作権の都合により非公開です。')
        :pick(u.name,lunitPath(r.lb,u.no),[u.title,`${u.count}問`,u.audio?'音声あり':''].filter(Boolean).join('・')));
      const pats=(r.patterns||[]).map(b=>pick(b.label,lbookPath(b.id),`${b.count}回分`));
      const all=[...rows,...pats];
      return [flex(r,many(P,chunk(all,8).map((rs,k,a)=>[...(k===0?head:[]),...rowsOf(rs),...(k===a.length-1?[sep(),...chipRow([go('後期一覧',`${EN_PATH}/リスニング/後期`)])]:[])])),[])];
    }
    case 'en_lterm':return one([t(r.term,{size:'md',weight:'bold'}),sep(),...rowsOf(r.books.map(b=>b.restricted
      ?lockedRow(b.label,'著作権の都合により非公開です。')
      :pick(b.label,lbookPath(b.id),[b.status,b.source,`${b.count}回分`].filter(Boolean).join('・')))),...chipRow([go('英語へ戻る',EN_PATH)])]);
    case 'en_laudio':return [...r.audio.slice(0,4).map(enAudioMsg),flex(r,card({label:P,body:[t(`${r.unitName}　${r.title}`,{size:'md',weight:'bold'}),...r.audio.slice(0,4).map((a,k)=>t(`${k+1}. ${a.name}`,{size:'sm',margin:'sm'})),sep(),...chipRow([go('問題',lunitPath(r.lb,r.unit)),go('スクリプト',`${lunitPath(r.lb,r.unit)}/スクリプト`)])]}),[])];
    case 'en_lmenu':{
      const UP=lunitPath(r.lb,r.unit);
      return one([t(`${r.unitName}　${r.title}`,{size:'md',weight:'bold'}),...(r.source?[t(r.source,{size:'xxs',color:C.muted})]:[]),...(footprintLine(r.footprint)?[t(footprintLine(r.footprint),{size:'xxs',color:C.accent,margin:'xs'})]:[]),sep(),
        ...rowsOf([pick('問題',`${UP}/問題`,`${r.count}問`),pick('ヒント',`${UP}/ヒント`,'どこを聞くか'),pick('答え',`${UP}/答え`,'答えと理由'),
          ...(r.hasScript?[pick('スクリプト',`${UP}/スクリプト`,'講演の英文と訳')]:[]),...(r.audio?.length?[pick('音声',`${UP}/音声`)]:[])]),
        ...chipRow([go('一覧',lbookPath(r.lb))])]);
    }
    case 'en_lunit':if(r.listMode)return listenList(r);{
      const UP=lunitPath(r.lb,r.unit);
      const rows=r.items.map((it,j)=>row(msg(`${it.section} ${it.n}`,`${UP}/${j+1}`),[t(`${it.section}　${it.n}/${it.of}`,{size:'xs',color:C.accent}),t(it.q,{size:'sm',maxLines:2})]));
      return [flex(r,many(P,chunk(rows,7).map((rs,k,all)=>[...(k===0?[t(`${r.unitName}　${r.title}`,{size:'md',weight:'bold'}),...(r.source?[t(r.source,{size:'xxs',color:C.muted})]:[]),...(r.done?[t('最後の問題まで終わった。',{size:'xs',color:C.muted})]:[])]:[]),...rowsOf(rs),...(k===all.length-1?[sep(),...chipRow([r.audio?.length&&go('音声',`${UP}/音声`),go('スクリプト',`${UP}/スクリプト`),go('一覧',lbookPath(r.lb))].filter(Boolean))]:[])])),[])];
    }
    // The lecture, one scene per bubble: English, then 日本語訳.
    case 'en_lscript':if(!r.script.length)return one([t(`${r.unitName}　${r.title}`,{size:'md',weight:'bold'}),t('この回のスクリプトは無い。',{size:'sm',color:C.muted,margin:'md'}),sep(),...chipRow([go('問題',lunitPath(r.lb,r.unit))])]);
      return [flex(r,many(P,r.script.map(sc=>[t(sc.title,{size:'sm',weight:'bold',color:C.accent}),...sc.en.map(x=>t(x,{size:'sm',margin:'sm'})),...(sc.ja?.length?[sep(),t('日本語訳',{size:'xxs',color:C.accent,weight:'bold',margin:'md'}),...sc.ja.map(x=>t(x,{size:'xs',color:C.muted,margin:'xs'}))]:[]),...(sc.note?[t(sc.note,{size:'xxs',color:C.muted,margin:'sm'})]:[])])),[])];
    case 'en_litem':{
      const it=r.item,v=r.view,UP=lunitPath(r.lb,r.unit),IP=`${UP}/${r.i}`;
      const steps={type:'box',layout:'horizontal',spacing:'sm',contents:['問題','ヒント','答え'].map((s,k)=>t(s,{size:'xs',flex:0,weight:k===['problem','hint','answer'].indexOf(v)?'bold':'regular',color:k===['problem','hint','answer'].indexOf(v)?'#FFFFFF':C.muted}))};
      const body=[t(`${r.unitName}　${it.section}　${it.n}/${it.of}`,{size:'xs',color:C.accent}),steps,...(r.note?[t(r.note,{size:'xs',color:C.muted})]:[]),t(it.q,{size:'md',weight:'bold',margin:'md'}),
        ...it.choices.map((c,k)=>t(`${String.fromCharCode(65+k)}　${c}`,{size:'sm',margin:'sm',...(v==='answer'&&c===it.answer?{weight:'bold',color:'#FFFFFF'}:{})}))];
      if(v!=='problem')body.push({type:'box',layout:'vertical',margin:'md',paddingAll:'md',cornerRadius:'md',backgroundColor:'#182640',contents:[t('ヒント（どこを聞くか）',{size:'xxs',color:C.accent,weight:'bold'}),t(it.hint,{size:'sm'})]});
      if(v==='answer')body.push({type:'box',layout:'vertical',margin:'md',paddingAll:'md',cornerRadius:'md',backgroundColor:'#182640',contents:[t('答え',{size:'xxs',color:C.accent,weight:'bold'}),t(it.answer,{size:'md',weight:'bold',color:'#FFFFFF'}),t(it.why,{size:'xs',color:C.muted,margin:'sm'})]},t(r.listenNote||'参考程度。',{size:'xxs',color:C.muted,margin:'md'}));
      const next=r.i<r.total?go('次の問題',`${UP}/${r.i+1}`):go('一覧',UP);
      body.push(sep(),...chipRow((v==='problem'?[go('ヒント',`${IP}/ヒント`),go('一覧',UP)]:v==='hint'?[go('答え',`${IP}/答え`),go('一覧',UP)]:[next,go('スクリプト',`${UP}/スクリプト`),r.i>1&&go('前の問題',`${UP}/${r.i-1}`),go('一覧',UP)]).filter(Boolean)));
      return one(body);
    }
    case 'en_sets':return one([...(EN_WORDS_NOTE?[t(EN_WORDS_NOTE,{size:'xs',color:C.muted})]:[]),sep(),...rowsOf(r.sets.map(k=>pick(k.replace('-','–'),`${ENP}/${k}`))),...chipRow([info(P)])]);
    case 'en_set':{
      const SP=`${ENP}/${r.set}`;
      return one([t(r.set.replace('-','–'),{size:'lg',weight:'bold'}),sep(),...rowsOf([pick('日→英',`${SP}/日英/1`),pick('英→日',`${SP}/英日/1`),pick('穴埋め',`${SP}/穴埋め/1`),pick('一覧',`${SP}/一覧`)]),
        ...chipRow([r.prevSet&&go('前の範囲',`${ENP}/${r.prevSet}`),r.nextSet&&go('次の範囲',`${ENP}/${r.nextSet}`)].filter(Boolean))]);
    }
    case 'en_list':{
      const line=w=>({type:'box',layout:'horizontal',spacing:'md',paddingTop:'xs',paddingBottom:'xs',contents:[t(String(w.no),{size:'xxs',color:C.muted,flex:0,gravity:'center'}),t(w.word,{size:'sm',weight:'bold',flex:4}),t(w.ja,{size:'xs',color:C.muted,flex:6})]});
      return [flex(r,many(P,chunk(r.words,25).map(ws=>ws.map(line))),[])];
    }
    case 'en_q':case 'en_a':{
      const w=r.word,QP=`${ENP}/${r.set}/${EN_MODE_SEG[r.mode]}`;
      const q=r.mode==='je'?t(w.ja,{size:'lg',weight:'bold'}):r.mode==='ej'?t(w.word,{size:'xxl',weight:'bold'}):t(w.blank,{size:'md'});
      const head=t(`${r.i}/${r.total}`,{size:'xs',color:C.muted});
      if(r.part==='en_q')return one([head,{...q,margin:'md'},sep(),...chipRow([go('答え',`${QP}/${r.i}/答え`),go('次',`${QP}/${r.i+1}`)])]);
      const sentence=w.example&&w.answer?{type:'text',text:w.example,wrap:true,size:'sm',color:C.text,margin:'md',contents:w.example.split(new RegExp(`(?<![A-Za-z])(${w.answer.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')})(?![A-Za-z])`)).filter(Boolean).map(x=>({type:'span',text:x,...(x===w.answer?{weight:'bold',color:'#FFFFFF'}:{})}))}:null;
      const ans=r.mode==='je'?t(w.word,{size:'xxl',weight:'bold',color:'#FFFFFF'}):r.mode==='ej'?t(w.ja,{size:'lg',weight:'bold',color:'#FFFFFF'}):t(w.answer||w.word,{size:'xl',weight:'bold',color:'#FFFFFF'});
      // The cloze answer shows the whole sentence with the word in bold instead of repeating the blanked one.
      return one([head,...(r.mode==='cloze'?[]:[{...q,size:'xs',color:C.muted,weight:'regular',margin:'md'}]),{...ans,margin:'sm'},...(r.mode==='cloze'&&sentence?[sentence]:[]),
        ...(r.attempt?[t(`あなた：${r.attempt}`,{size:'xs',color:C.muted,margin:'md'})]:[]),sep(),
        ...chipRow([go('次',`${QP}/${r.i+1}`),r.i>1&&go('前',`${QP}/${r.i-1}`)].filter(Boolean))]);
    }
    case 'en_end':{
      const QP=`${ENP}/${r.set}/${EN_MODE_SEG[r.mode]}`;
      return one([t(`${r.set.replace('-','–')}　${EN_MODE_SEG[r.mode]}はここまで（${r.total}問）。`,{size:'sm'}),sep(),
        ...chipRow([go('もう一周',`${QP}/1`),r.nextSet&&go('次の範囲',`${ENP}/${r.nextSet}/${EN_MODE_SEG[r.mode]}/1`),go('範囲の一覧',ENP)].filter(Boolean))]);
    }
    case 'books':return one([...rowsOf((r.books||[]).map(b=>pick(b.label,`${P}/${b.label}`))),...chipRow([info(P)])]);
    case 'subject':{
      const s=r.subjectInfo||{practice:[]};
      const rows=s.practice.map(c=>pick(s.practice.length>1?`演習　${c}`:'演習',`${P}/演習${s.practice.length>1?'/'+c:''}`));
      return one([t(r.subject,{size:'md',weight:'bold'}),sep(),...rowsOf(rows),...chipRow([go('資料',ROOT)])]);
    }
    case 'lessons':{
      // 5-column digital keypad in a single bubble; highlights the lesson opened previously.
      const rows=chunk(r.lessons,5).map(group=>{
        const cells=group.map(x=>{
          const active=Number(r.lastLessonN)===Number(x.n);
          return {
            type:'box',layout:'vertical',flex:1,height:'34px',cornerRadius:'6px',justifyContent:'center',alignItems:'center',
            backgroundColor:active?'#3B66D9':'#182740',
            action:pb(`第${x.n}課`,`${P}/${x.n}`,`${r.bookLabel||'第1巻'} 第${x.n}課`),
            contents:[{type:'text',text:String(x.n),size:'sm',weight:'bold',color:'#FFFFFF',align:'center'}]
          };
        });
        while(cells.length<5)cells.push({type:'box',layout:'vertical',flex:1,height:'34px',contents:[]});
        return {type:'box',layout:'horizontal',spacing:'xs',margin:'xs',contents:cells};
      });
      return one([
        t(`${r.bookLabel||'第1巻'}（全${r.lessons.length}課）`,{size:'md',weight:'bold'}),
        ...rows,
        t(r.lastLessonN?`青塗り＝前回開いた課（第${r.lastLessonN}課）`:'数字を押すとその課が開く。',{size:'xxs',color:C.muted,margin:'md'})
      ]);
    }
    case 'lesson':{
      const nav=[L.n>r.firstN&&go('前の課',lessonPath(r.book,L.n-1)),L.n<r.lastN&&go('次の課',lessonPath(r.book,L.n+1))].filter(Boolean);
      const stageBtn=(label,path,bg)=>({
        type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',cornerRadius:'md',backgroundColor:bg,alignItems:'center',
        action:pb(label,path,`第${L.n}課 ${label}`),
        contents:[t(label,{size:'xs',weight:'bold',color:'#FFFFFF',align:'center'})]
      });
      const stageBar={type:'box',layout:'horizontal',spacing:'xs',margin:'md',alignItems:'center',contents:[
        stageBtn('宿題',`${LP}/宿題`,'#2F6FED'),
        t('›',{size:'xs',color:C.muted,flex:0}),
        stageBtn('ヒント',`${LP}/宿題/ヒント`,'#1D3354'),
        t('›',{size:'xs',color:C.muted,flex:0}),
        stageBtn('答え',`${LP}/宿題/答え`,'#16243A')
      ]};
      return one([
        t(`第${L.n}課`,{size:'lg',weight:'bold'}),
        ...(footprintLine(r.footprint)?[t(footprintLine(r.footprint),{size:'xxs',color:C.accent,margin:'xs'})]:[]),
        stageBar,
        t('左から順に、一段ずつ開く。',{size:'xxs',color:C.muted,margin:'xs'}),
        sep(),
        ...rowsOf([pick('単語',`${LP}/単語`),pick('リスニング',`${LP}/リスニング`),pick('本文',`${LP}/本文`)]),
        ...chipRow(nav)
      ]);
    }
    case 'words':{
      const wordRow=w=>({type:'box',layout:'horizontal',spacing:'md',paddingTop:'sm',paddingBottom:'sm',...(w.audio?{action:uri(w.hanzi,audioUrl(w.audio))}:{}),contents:[t(w.hanzi,{size:'md',weight:'bold',flex:3,gravity:'center'}),{type:'box',layout:'vertical',flex:5,contents:[t(w.pinyin,{size:'xs',color:C.accent}),t(w.ja,{size:'xs',color:C.muted})]},...(w.audio?[t('▶',{size:'xs',color:C.chev,flex:0,gravity:'center'})]:[])]});
      const bodies=chunk(L.words,12).map((ws,i)=>[...rowsOf(ws.map(wordRow)),...(i===0?chipRow([go('リスニング',`${LP}/リスニング`),go('宿題',`${LP}/宿題`)]):[])]);
      return [flex(r,many(P,bodies),[])];
    }
    case 'listen':{
      const x=r.listen;
      return [audioMsg(x.audio,x.ms),flex(r,card({label:P,body:[t('リスニング',{size:'md',weight:'bold'}),...chipRow([go('答え',`${LP}/リスニング/順番${x.k}/答え`),go('別の順番',`${LP}/リスニング`),go('単語',`${LP}/単語`)])]}),[])];
    }
    case 'listen_answer':{
      const x=r.listen,by=new Map(L.words.map(w=>[w.hanzi,w]));
      const line=(h,i)=>{const w=by.get(h)||{};return {type:'box',layout:'horizontal',spacing:'md',paddingTop:'xs',paddingBottom:'xs',contents:[t(String(i+1),{size:'xs',color:C.muted,flex:0,gravity:'center'}),t(h,{size:'md',weight:'bold',flex:3,gravity:'center'}),{type:'box',layout:'vertical',flex:5,contents:[t(w.pinyin||h,{size:'xs',color:C.accent}),t(w.ja||h,{size:'xs',color:C.muted})]}]}};
      const bodies=chunk(x.order,12).map((os,i)=>[...os.map((h,j)=>line(h,i*12+j)),...(i===0?chipRow([go('別の順番',`${LP}/リスニング`),go('単語',`${LP}/単語`)]):[])]);
      return [flex(r,many(P,bodies),[])];
    }
    case 'homework':return one(rowsOf(L.exercises.map(e=>pick(`練習問題${e.no}`,`${LP}/宿題/${e.no}`))));
    case 'homework_all':return L.exercises.slice(0,4).flatMap(E=>studyMessages({...r,part:'exercise',exercise:E,ex:E.no,note:null}));
    case 'exercise':{
      // 問題 → ヒント（訳） → 答え (see features/study/study.mjs). Q&A exercises show their questions from the start.
      const E=r.exercise,v=r.view,qa=E.items.some(x=>x.answer),EP=`${LP}/宿題/${E.no}`;
      const audio=E.items.some(x=>x.audio)&&go('音声',`${EP}/音声`),others=L.exercises.filter(x=>x.no!==E.no).map(x=>go(`練習問題${x.no}`,`${LP}/宿題/${x.no}`));
      const chips=(v==='problem'?[audio,go('ヒント',`${EP}/ヒント`),info(EP)]:v==='hint'?[go('答え',`${EP}/答え`),audio,go('問題',EP)]:[E.video&&go('動画',`${EP}/動画`),audio,go('問題',EP),...others]).filter(Boolean);
      const head=[t(`練習問題${E.no}`,{size:'md',weight:'bold'}),t({problem:'問題',hint:'ヒント',answer:'答え'}[v]||'問題',{size:'xs',color:C.accent,weight:'bold'}),...(r.note?[t(r.note,{size:'xs',color:C.muted})]:[])];
      if(!E.items.length||(v==='problem'&&!qa))return one([...head,...(E.items.length?[t(`${E.items.length}問。音声を聞いて書き取る。`,{size:'sm',margin:'md'})]:[t(E.task,{size:'xs',margin:'md'})]),sep(),...chipRow(chips)]);
      const item=(x,i)=>{
        if(v==='problem')return [t(`(${i+1}) ${x.hanzi}`,{size:'sm',margin:'md'})];
        if(v==='hint')return qa?[t(`(${i+1}) ${x.hanzi}`,{size:'sm',margin:'md'}),t(x.ja,{size:'xs',color:C.muted})]:[t(`(${i+1}) ${x.ja}`,{size:'sm',margin:'md'})];
        const out=[t(`(${i+1}) ${x.hanzi}`,{size:'sm',margin:i?'lg':'md'}),t(x.pinyin,{size:'xs',color:C.accent}),t(x.ja,{size:'xs',color:C.muted})];
        if(x.answer)out.push({type:'box',layout:'vertical',margin:'sm',paddingAll:'sm',cornerRadius:'md',backgroundColor:'#182640',contents:[t('答え（AI）',{size:'xxs',color:C.accent,weight:'bold'}),t(x.answer,{size:'sm',weight:'bold',color:'#FFFFFF'}),t(x.answerPinyin,{size:'xs',color:C.accent}),t(x.answerJa,{size:'xs',color:C.muted})]});
        return out;
      };
      const tail=v==='answer'?[t('参考程度　文字起こしは音声認識、拼音・訳・答えはAI。誤りがあり得る。',{size:'xxs',color:C.muted,margin:'md'})]:[];
      const bodies=chunk(E.items,8).map((xs,i)=>[...(i===0?head:[]),...xs.flatMap((x,j)=>item(x,i*8+j)),...(i===0?[...tail,sep(),...chipRow(chips)]:[])]);
      return [flex(r,many(P,bodies),[])];
    }
    case 'exercise_video':{const E=r.exercise,EP=`${LP}/宿題/${E.no}`;return [videoMsg(E.video,E.poster),flex(r,card({label:P,body:[t(`練習問題${E.no}`,{size:'md',weight:'bold'}),...chipRow([go('問題',EP),go('音声',`${EP}/音声`)])]}),[])]}
    case 'text_video':return [videoMsg(L.textVideo,L.textPoster),flex(r,card({label:P,body:[t('本文',{size:'md',weight:'bold'}),...chipRow([go('本文',`${LP}/本文`),go('単語',`${LP}/単語`),go('宿題',`${LP}/宿題`)])]}),[])];
    case 'exercise_audio':{
      const E=r.exercise,EP=`${LP}/宿題/${E.no}`,its=r.items;
      if(!its.length)return one([t(`練習問題${E.no}`,{size:'md',weight:'bold'}),...chipRow([go('問題',EP)])]);
      const range=its.length>1?`(${its[0].i})〜(${its[its.length-1].i})`:`(${its[0].i})`;
      const chips=[r.more&&go('続き',`${EP}/音声/${r.from+AUDIO_PAGE}`),go('ヒント',`${EP}/ヒント`),go('問題',EP)].filter(Boolean);
      return [...its.map(x=>audioMsg(x.audio,x.ms)),flex(r,card({label:P,body:[t(`練習問題${E.no}　${range}`,{size:'md',weight:'bold'}),...chipRow(chips)]}),[])];
    }
    case 'text':{
      const line=(x,i)=>[...(x.speaker?[t(x.speaker,{size:'xxs',color:C.accent,margin:i?'lg':'md'})]:[]),t(x.hanzi,{size:'sm',...(x.speaker?{}:{margin:i?'lg':'md'})}),t(x.pinyin,{size:'xs',color:C.accent}),t(x.ja,{size:'xs',color:C.muted})];
      const bodies=chunk(L.text,8).map((xs,i)=>[...xs.flatMap(line),...(i===0?[sep(),...chipRow([...(L.textVideo?[go('動画',`${LP}/本文/動画`)]:[]),go('単語',`${LP}/単語`),go('宿題',`${LP}/宿題`)])]:[])]);
      return [flex(r,many(P,bodies),[])];
    }
    default:return [chatBubble(humanOr(r.message,'見つからなかった。'),[pb('教材・資料',ROOT,'教材・資料')])];
  }
}
const starterQuick=()=>[
  msg('講義を探す','講義を探す'),
  msg('過去問がある講義','過去問がある講義'),
  pb('資料を探索する','hub/資料','教材・資料'),
  msg('履修登録の相談','履修登録で迷っていることを相談する'),
  msg('出席が軽い講義','出席が軽い講義'),
  msg('サンプル相談','サンプル相談'),
];
function buildMessages(r){
  switch(r.kind){
    case 'capabilities':return [chatBubble('登録されている講義・過去問・単位修得率・評判・資料のデータベースと連携している。講義名や条件をそのまま送ればすぐ引ける。迷ったら下の選択ボタンから選んで。',starterQuick())];
    case 'write_menu':{
      const rakugakiUrl=PAGE_BASE.replace(/c\/$/,'wiki/rakugaki');
      const addReqUrl=PAGE_BASE.replace(/c\/$/,'wiki/add-request');
      const removalUrl=PAGE_BASE.replace(/c\/$/,'wiki/removal');
      const contribUrl=PAGE_BASE.replace(/c\/$/,'wiki/contributors');
      const names=Array.isArray(r.contributors)?r.contributors:[];
      const boardText=String(r.rakugakiBody??'').trim().slice(0,3000)||'（まだ何も書かれていません）';
      const editCard=card({
        label:'自由記述と協力者',
        body:[
          t('落書き板の編集（3000字以内・名前なし）や、資料の追加・削除申請はこちら。',{size:'xs',color:C.muted,wrap:true}),
          {type:'box',layout:'vertical',margin:'sm',paddingTop:'sm',paddingBottom:'sm',cornerRadius:'md',backgroundColor:'#22406A',alignItems:'center',action:uri('板を編集する',rakugakiUrl),contents:[t('板を編集する ↗',{size:'xs',weight:'bold',color:'#FFFFFF',align:'center'})]},
          {type:'box',layout:'horizontal',margin:'sm',spacing:'sm',contents:[
            {type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',cornerRadius:'md',borderWidth:'1px',borderColor:C.line,alignItems:'center',action:uri('資料追加申請',addReqUrl),contents:[t('資料追加申請 ↗',{size:'xs',weight:'bold',color:C.text,align:'center'})]},
            {type:'box',layout:'vertical',flex:1,paddingTop:'sm',paddingBottom:'sm',cornerRadius:'md',borderWidth:'1px',borderColor:C.line,alignItems:'center',action:uri('削除申請',removalUrl),contents:[t('削除申請 ↗',{size:'xs',weight:'bold',color:C.text,align:'center'})]}
          ]},
          sep(),
          t('協力者',{size:'xxs',weight:'bold',color:C.muted,margin:'md'}),
          t(names.length?names.join('・'):'まだ名前はありません。',{size:'xxs',color:C.muted,wrap:true,margin:'xs',maxLines:4}),
          {type:'box',layout:'vertical',margin:'xs',action:uri('協力者の欄',contribUrl),contents:[t('ファイルの投稿やレビューをした人は、ここに好きな名前を書ける ↗',{size:'xxs',color:C.accent,wrap:true})]}
        ]
      });
      const qActions=[pb('要望・不具合','/機能の要望','要望・不具合'),pb('削除申請（チャット）','/削除申請','削除申請')];
      return [
        {type:'text',text:boardText},
        {type:'flex',altText:'自由記述と協力者',contents:editCard,quickReply:{items:qActions.map(action=>({type:'action',action}))}}
      ];
    }
    case 'welcome':return [chatBubble(r.message||(r.totals?.exams?`過去問 ${r.totals.exams.toLocaleString('en-US')}件（${r.totals.courses.toLocaleString('en-US')}講義）${r.totals.solved?`・AI解説 ${r.totals.solved.toLocaleString('en-US')}件`:''}\n\n`:'')+'大学の講義・過去問・評判・小テスト資料をすぐ引けます。科目名をそのまま送ってください。\n\n各講義ページは誰でも書き直せます。本名は残らず、ハンドル名だけが表示されます。\nAIチャット連携用URL：https://bot.example.com/ai',starterQuick())];
    case 'groups':{const m=groupsCard(r);return m.type==='flex'?[{type:'text',text:r.replyLead||'わかった、候補をデータベースからまとめてひっぱってきたよ。'},m]:[m]}
    case 'conditions':return conditionsMessages(r);
    // The interview's end: conversational white bubble listing the few surviving candidates + quick replies.
    case 'recommend':{
      const lines=[r.message,...(r.note?[r.note]:[]),''];
      for(const g of r.groups){
        const why=r.criteria?criteriaSnippet(g.courses[0],r.criteria):'';
        const who=g.courses.length>1?`${g.courses.length}クラス`:displayTeacherNames(g.courses[0]);
        lines.push(`・${g.title}${[who,why].filter(Boolean).length?`（${[who,why].filter(Boolean).join('・')}）`:''}`);
      }
      const actions=[...r.groups.slice(0,5).map(g=>msg(cut(g.title,20),g.title)),msg('評判は？','評判は？'),msg('過去問ある？','過去問ある？'),msg('単位取得率は？','単位取得率は？')];
      return [chatBubble(lines.join('\n'),actions)];
    }
    case 'compare':{
      const lines=r.items.map(x=>`・${x.title}\n　${x.line}`);
      const next=['出席は？','評価方法は？','過去問ある？','単位取得率は？','評判は？'].filter(x=>!x.startsWith(r.intent==='assessment'?'評価':r.intent==='exams'?'過去問':r.intent==='rate'?'単位':'評判'));
      const actions=[...r.items.slice(0,4).map(x=>msg(cut(x.title,20),x.title)),...next.slice(0,3).map(x=>msg(x,x))];
      return [chatBubble(lines.join('\n\n')+'\n\n一応、下のボタンからそのまま開けるよ。',actions)];
    }
    case 'sections':{const s=sectionsCard(r);return Array.isArray(s)?s:[s]}
    case 'detail':return [detailCard(r),courseDbCard(r)];
    case 'assessment':return [assessmentCard(r)];
    case 'coursemap':return courseMapMessages(r);
    case 'coursemaps':return courseMapsMessages(r);
    case 'exams':{const out=examsCard(r);const arr=Array.isArray(out)?out:[out];return !r.silentCard&&arr.length<5&&arr[0]?.type==='flex'?[{type:'text',text:examLeadLine(r)},...arr]:arr}
    case 'reference_list':{
      const body=[t(r.warning,{size:'md',weight:'bold'}),t(`${r.title}の参考資料`,{size:'sm',margin:'md'})];
      for(const x of r.items){body.push(sep(),t(x.course.base||x.course.name,{size:'sm',weight:'bold',margin:'md'}),row(uri('原本を開く',openUrl(x.paper)),[t(`${x.kind}　${x.paper.year||'年度不明'}　${x.paper.teacher||''}`,{size:'xs'}),t(x.paper.label||'原本',{size:'xs',color:C.muted})]));}
      if(!r.items.length)body.push(t('現在表示できる参考資料はありません。',{margin:'md'}));
      const footer=buttons([...(r.prevText?[{label:'前の参考資料',text:r.prevText}]:[]),...(r.nextText?[{label:'次の参考資料',text:r.nextText}]:[]),{label:'参考資料を閉じる',text:'参考資料を閉じる'}]);
      return [{type:'text',text:r.replyLead||'わかった、関連する参考資料をデータベースからひっぱってきたよ。'},flex(r,card({label:'参考資料',right:`${r.total?`${r.offset+1}〜${r.offset+r.items.length}／`:''}${r.total}件`,body,footer}),[])];
    }
    case 'practice':return [{type:'text',text:r.replyLead||'わかった、先生が公開している演習問題をひっぱってきたよ。'},practiceCard(r)];
    case 'reviews':{const m=reviewsCard(r);return Array.isArray(m)?m:(r.reviewList&&m.type==='flex'?[{type:'text',text:r.replyLead||'わかった、受講者の評価をカードでまとめたよ。横にスワイプして見られる。'},m]:[m])}
    case 'answer':case 'rate':{const m=answerMessage(r);return Array.isArray(r.rates)&&r.rates.length&&m.type==='flex'?[{type:'text',text:r.replyLead||'わかった、公式統計のデータをひっぱってきたよ。'},m]:[m]}
    case 'photos':{
      // Up to four LINE image messages (served through our own proxy), then one card naming them.
      const base=(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/').replace(/c\/$/,'img/');
      const imgs=r.photos.map(ph=>({type:'image',originalContentUrl:base+ph.id,previewImageUrl:base+ph.id}));
      const body=[t(r.title||r.course.name,{size:'xs',color:C.muted}),t(`問題用紙の写真 ${r.photos.length}枚`,{size:'lg',weight:'bold',margin:'sm'}),...r.photos.map(ph=>t(`${ph.year??'年度不明'}${ph.teacher?'　'+ph.teacher:''}　${ph.label}`,{size:'xs',color:C.muted})),...(r.rest>0?[t(`ほかにPDFなど${r.rest}件。「過去問ある？」で一覧。`,{size:'xxs',color:C.muted,margin:'sm'})]:[]),sep(),...askBlock(r)];
      return [...imgs,flex(r,card({label:'講義',right:r.course.lectureNo?`No. ${r.course.lectureNo}`:'',body}),[])];
    }
    case 'evidence':return [evidenceCard(r)];
    case 'full':return r.replyLead?[{type:'text',text:r.replyLead},fullCards(r)]:[fullCards(r)];
    // The akinator's end: conversational white bubble with each surviving title and quote.
    case 'quotes':{
      const blocks=[r.message];
      for(const x of r.items){
        blocks.push(`・${x.title}${x.quote?`\n　${x.quote.where}「${x.quote.text}…」${x.quote.year?`（${x.quote.year}年度）`:''}`:''}`);
      }
      const actions=[...r.items.slice(0,4).map(x=>msg(cut(x.title,20),x.title)),msg('評判は？','評判は？'),msg('過去問ある？','過去問ある？'),msg('最初から','最初から')];
      return [chatBubble(blocks.join('\n\n'),actions)];
    }
    case 'solution':return solutionMessages(r);
    case 'solution_text':return solutionTextMessages(r);
    case 'solution_images':return problemsMessages(r);
    case 'solution_answers':return answersMessages(r);
    case 'solution_hint':return hintMessages(r);
    case 'answer_gate':return [chatBubble(r.message,(r.actions||[]).map(a=>msg(a==='答えを見る'?'答えを見る':(/ヒント$/.test(a)?'ヒントを見る':cut(a,20)),a)))];
    // External link card with optional banner notice.
    case 'service_link':{
      const banner=r.notice?{type:'box',layout:'vertical',paddingBottom:'lg',contents:[t(r.notice,{size:'xl',weight:'bold',color:'#FF4D4F'})]}:null;
      return [flex(r,card({label:r.label,banner,body:[...(r.title?[t(r.title,{size:'xs',color:C.muted})]:[]),t(r.sub,{size:'lg',weight:'bold',margin:r.title?'sm':'none',wrap:true})],footer:buttons([{label:r.button+' ↗',uri:r.url}])}),[])];
    }
    case 'trend':return trendMessages(r);
    case 'related_exams':return relatedMessages(r);
    case 'study':{
      const sm=studyMessages(r);
      const fb=r.fallbackStudy?studyMessages(r.fallbackStudy):[];
      // Never silently truncate the fallback normal menu card when LINE's 5-message cap is reached.
      const leadArr=r.replyLead?[{type:'text',text:r.replyLead}]:[];
      const maxPrimary=fb.length?Math.max(1,5-leadArr.length-Math.min(fb.length,2)):5-leadArr.length;
      const out=[...leadArr,...sm.slice(0,maxPrimary),...fb].slice(0,5);
      if(Array.isArray(r.predChips)&&r.predChips.length&&out.length){
        const last=out[out.length-1];
        const items=r.predChips.map(c=>({type:'action',action:pb(cut(c.label,20),c.data,c.displayText||c.label)}));
        out[out.length-1]={...last,quickReply:{items:[...items,...(last.quickReply?.items||[])].slice(0,13)}};
      }
      return out;
    }
    case 'solution_image':return problemsMessages({...r,problems:[r.problem]});
    case 'suggest':{
      const lines=[r.message,'',...r.titles.map(x=>`・${x}`)];
      return [chatBubble(lines.join('\n'),r.titles.slice(0,8).map(x=>msg(cut(x,20),x)))];
    }
    case 'narrow_prompt':return [text(r,r.message,[])];
    // Term prompt, search starters, and conversational prompts use ordinary white chat bubbles + quick replies.
    case 'howto':{
      if(r.route==='capabilities')return [chatBubble('登録されている講義・過去問・単位修得率・評判・資料のデータベースと連携している。講義名や条件をそのまま送ればすぐ引ける。迷ったら下の選択ボタンから選んで。',starterQuick())];
      if(r.items?.length){
        const acts=r.items.slice(0,11).map(x=>typeof x==='string'?msg(cut(x,20),x):x.uri?uri(cut(x.label,20),x.uri):x.action?x.action:msg(cut(x.label,20),x.text||x.label));
        return [chatBubble(r.message||r.label||'どれにする？',acts)];
      }
      return [chatBubble(r.message||'大学の講義・過去問・評判・資料のデータベースから調べられるよ。迷ったら下の選択ボタンから選んでみてね。',starterQuick())];
    }
    case 'clarify':case 'empty':
      if(r.route==='ai_link'){
        const aiUrl='https://bot.example.com/ai';
        return [{type:'flex',altText:`AIチャット連携 ${aiUrl}`,contents:card({label:'AIチャット連携',body:[
          t('普段使っているAIチャットと連携',{size:'md',weight:'bold'}),
          t('ChatGPT・Claude・Gemini に下のURLを貼ると、このCourseBotをそのまま参照して答えてくれる。',{size:'xs',color:C.muted,margin:'sm',wrap:true}),
          t(aiUrl,{size:'xs',color:C.accent,margin:'md',wrap:true})
        ],footer:buttons([{label:'URLをコピー',copy:aiUrl},{label:'開く ↗',uri:aiUrl}])})}];
      }
      if(r.chips?.length)return [chatBubble(formatResult(r),r.chips.slice(0,10).map(x=>typeof x==='string'?msg(cut(x,20),x):x.action||msg(cut(x.label,20),x.text||x.label)))];
    if(r.starterQuick)return [chatBubble(formatResult(r),starterQuick())];
    default:{const tail=r.chips?(r.chips.length?`例：${r.chips.join('　')}`:''):r.course?askLine(r):EXAMPLES;return [text(r,tail?`${formatResult(r)}\n${tail}`:formatResult(r),[])]}
  }
}
