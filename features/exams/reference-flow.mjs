import {referenceExamOptions} from './reference-exams.mjs';

export const REFERENCE_WARNING='「参考になるもの」を掲載します';
const PAGE=12;
const title=c=>c.base||c.name;
const pick=(store,ids)=>ids.map(id=>store.byId.get(id)).filter(Boolean);

function optionsFor(store,targets,familyIds=[]){
  const sameTeacher=referenceExamOptions(store,targets);
  if(sameTeacher.length)return {options:sameTeacher,basis:'同じ先生が担当する別科目（科目名・所属が近い順）'};
  // Keep the existing series fallback and label the list as reference material.
  const seen=new Set();
  const options=pick(store,familyIds).filter(c=>c.exams?.length).map(course=>{
    const items=course.exams.filter(e=>e.url&&!seen.has(e.url)&&(seen.add(e.url),true));
    return {course,exams:items.filter(e=>!/レポート|report/i.test(e.label||'')),reports:items.filter(e=>/レポート|report/i.test(e.label||'')),sharedTeachers:[],similarity:0};
  }).filter(x=>x.exams.length||x.reports.length).slice(0,5);
  return {options,basis:'同じ系列の別科目（担当教員が異なる場合があります）'};
}

export function offerReference(store,targets,{base,now,remember,groupLevel=false,familyCourses=[]}){
  const {options}=optionsFor(store,targets,familyCourses.map(c=>c.id));
  if(!options.length)return null;
  const course=targets[0],pending={courseIds:targets.map(c=>c.id),familyIds:familyCourses.map(c=>c.id),key:course.id,at:now};
  remember({courseId:course.id,groupKey:course.baseKey,intent:null,lastSolution:null,lastProblem:null,referencePending:null,referenceApproved:null});
  return {...listResult(store,pending,{base,now,remember}),groupLevel};
}

function listResult(store,state,{base,now,remember,offset=0}){
  const targets=pick(store,state.courseIds),course=targets[0];
  if(!course)return null;
  const {options,basis}=optionsFor(store,targets,state.familyIds);
  const seen=new Set(),items=[];
  for(const option of options){
    for(const [kind,files] of [['過去問',option.exams],['レポート課題',option.reports]]){
      for(const paper of [...files].sort((a,b)=>(b.year||0)-(a.year||0))){
        if(seen.has(paper.url))continue;seen.add(paper.url);
        items.push({course:option.course,paper,kind,sharedTeachers:option.sharedTeachers});
      }
    }
  }
  const start=Math.max(0,Math.min(offset,Math.max(0,Math.floor((items.length-1)/PAGE)*PAGE)));
  remember({referencePending:null,referenceApproved:null,referencePage:{...state,offset:start},lastSolution:null,lastProblem:null});
  return {...base,kind:'reference_list',route:'rule_exams_reference_list',course,courses:targets,title:title(course),basis,warning:REFERENCE_WARNING,
    items:items.slice(start,start+PAGE),total:items.length,offset:start,
    prevText:start?`参考資料の前 ${state.key}`:null,nextText:start+PAGE<items.length?`参考資料の次 ${state.key}`:null};
}

export function referenceStep(store,query,{ctx,base,now,remember}){
  if(query==='参考資料を閉じる'){
    remember({referencePending:null,referenceApproved:null,referencePage:null});
    return {...base,kind:'clarify',route:'rule_exams_reference_cancel',message:'参考資料の案内を閉じました。',chips:['過去問ある？','講義を探す'],courses:[]};
  }
  const command=query.match(/^(参考資料を承知して表示|参考資料の次|参考資料の前) (\S+)$/);
  if(!command)return null;
  const confirm=command[1]==='参考資料を承知して表示';
  // Older cards may still contain an acknowledgement action. It just opens the same reference list now.
  const state=confirm?(ctx?.referencePage||ctx?.referencePending):ctx?.referencePage;
  if(!state||state.key!==command[2]||(!confirm&&ctx?.lastView!=='reference_list')){
    remember({referencePending:null,referenceApproved:null,referencePage:null});
    return {...base,kind:'clarify',route:'rule_exams_reference_expired',message:'いま表示している参考資料の一覧はありません。「過去問ある？」から開いてください。',chips:['過去問ある？'],courses:[]};
  }
  return listResult(store,state,{base,now,remember,offset:confirm?0:(state.offset||0)+(command[1]==='参考資料の次'?PAGE:-PAGE)});
}
