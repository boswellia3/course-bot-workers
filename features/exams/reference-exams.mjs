import {normalize,baseTitle} from '../courses/store.mjs';

const unique=(xs)=>[...new Set(xs)];
const fullName=name=>normalize(String(name??'').trim().replace(/[\s\u3000]+/g,''));
const studentRecordLabel=item=>/(?:\u611f\u60f3|\u53e3\u30b3\u30df|\u8a55\u4fa1|\u8a18\u9332|review|reflection)/i.test(String(item?.label||item?.title||item?.kind||''));
const reportLabel=item=>/(?:\u30ec\u30dd\u30fc\u30c8(?:\u8ab2\u984c|\u63d0\u51fa|\u4f5c\u6210)?|report)/i.test(String(item?.label||item?.title||item?.kind||''));

// A document attribution is accepted only when its full/abbreviated teacher
// name maps to exactly one instructor on that course and that instructor is
// also listed on the target course. This prevents surname-only collisions.
function attributedTeacher(item,course,targetNames){
  const byline=fullName(item?.teacher??item?.instructor);
  if(!byline)return null;
  const instructors=[...new Map((course.teachers||[]).map(name=>[fullName(name),name]).filter(([key])=>key)).entries()];
  const matches=instructors.filter(([key])=>key===byline || (byline.length>=2&&key.startsWith(byline)));
  if(matches.length!==1)return null;
  const [key,name]=matches[0];
  return targetNames.has(key)?name:null;
}

function titleTokens(course){
  return new Set(String(course.base||baseTitle(course.name)||'').normalize('NFKC').toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter(token=>token.length>=2));
}

function titleSimilarity(a,b){
  const aTokens=titleTokens(a),bTokens=titleTokens(b);
  const tokenUnion=new Set([...aTokens,...bTokens]).size;
  const tokenScore=tokenUnion?[...aTokens].filter(token=>bTokens.has(token)).length/tokenUnion:0;
  const chars=course=>[...normalize(course.base||baseTitle(course.name)||'')];
  const bigrams=course=>{const xs=chars(course);return new Set(xs.slice(0,-1).map((x,i)=>x+xs[i+1]))};
  const aa=bigrams(a),bb=bigrams(b),union=new Set([...aa,...bb]).size;
  const bigramScore=union?[...aa].filter(x=>bb.has(x)).length/union:0;
  return Math.max(tokenScore,bigramScore);
}
function similarity(targetCourses,candidate){
  let best=0;
  for(const target of targetCourses){
    const titleScore=titleSimilarity(target,candidate);
    const targetDepartment=normalize(target.department),candidateDepartment=normalize(candidate.department);
    const sameDepartment=Boolean(targetDepartment&&candidateDepartment&&targetDepartment===candidateDepartment);
    // Department is only supporting evidence: it must not make a zero-overlap
    // title look related. Require a small title signal even within one faculty.
    if(sameDepartment&&titleScore>=0.1)best=Math.max(best,0.45+0.55*titleScore);
    else if(!sameDepartment&&titleScore>=0.25)best=Math.max(best,0.55*titleScore);
  }
  return Number(best.toFixed(3));
}

/**
 * Find other current courses taught by the same catalog-identified teacher,
 * with source documents whose byline can be tied to that teacher.
 * `targetCourses` is the full set of parallel classes of the requested title.
 */
export function referenceExamOptions(store,targetCourses){
  const targets=(targetCourses||[]).filter(Boolean);
  if(!targets.length)return [];
  const targetIds=new Set(targets.map(c=>c.id));
  const targetNames=new Set(targets.flatMap(c=>c.teachers||[]).map(fullName).filter(Boolean));
  if(!targetNames.size)return [];
  const pool=store.searchableCourses||store.courses||[];
  const byTitle=new Map();
  for(const course of pool){
    if(targetIds.has(course.id)||targets.some(t=>t.baseKey&&t.baseKey===course.baseKey))continue;
    const sharedTeachers=unique((course.teachers||[]).filter(name=>targetNames.has(fullName(name))));
    if(!sharedTeachers.length)continue;
    const exams=[],reports=[];
    const urls=new Set();
    for(const item of course.exams||[]){
      const url=String(item?.url||'');
      if(!url||urls.has(url)||studentRecordLabel(item))continue;
      const teacher=attributedTeacher(item,course,targetNames);
      if(!teacher)continue;
      urls.add(url);
      const source={...item,teacher};
      (reportLabel(item)?reports:exams).push(source);
    }
    if(!exams.length&&!reports.length)continue;
    const score=similarity(targets,course);
    if(score<=0)continue;
    const key=course.baseKey||course.id;
    let group=byTitle.get(key);
    if(!group){group={course,exams:[],reports:[],sharedTeachers:[],similarity:score,urls:new Set()};byTitle.set(key,group)}
    group.similarity=Math.max(group.similarity,score);
    group.sharedTeachers.push(...sharedTeachers);
    for(const [bucket,items] of [[group.exams,exams],[group.reports,reports]])for(const item of items){
      if(group.urls.has(item.url))continue;
      group.urls.add(item.url);bucket.push(item);
    }
  }
  const results=[...byTitle.values()].map(({urls,...group})=>({...group,sharedTeachers:unique(group.sharedTeachers)}));
  return results.sort((a,b)=>b.similarity-a.similarity||
    ((b.exams.length+b.reports.length)-(a.exams.length+a.reports.length))||
    String(a.course.base||a.course.name).localeCompare(String(b.course.base||b.course.name),'ja'))
    .slice(0,5);
}

