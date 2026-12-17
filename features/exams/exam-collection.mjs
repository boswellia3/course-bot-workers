import {dedupeExactSources} from './exact-duplicates.mjs';
import {readFileSync} from 'node:fs';

const clean=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[\s　,、・･]/g,'');
const externalBucketCache=new WeakMap();
export const examKindRank=e=>!e?.restricted&&(['assignment_prompt','report_prompt','exam_prompt','exam_scope_note'].includes(e?.recordKind)||/小テスト|抜き打ち|課題|レポート/.test(e?.label||''))?0:1;

/** Read the on-demand bucket module used by the Worker build. */
function loadExamBucketIndex(store,key,reader=readFileSync){
  const inline=store?.examBuckets?.get(key);
  if(inline)return {buckets:inline,teacherNames:store.examBucketTeacherNames?.get(key)||[]};
  const path=store?.examBucketFiles?.get(key);if(!path)return null;
  let cache=externalBucketCache.get(store);if(!cache){cache=new Map();externalBucketCache.set(store,cache)}
  if(!cache.has(key)){
    const payload=JSON.parse(reader(path,'utf8'));
    cache.set(key,{buckets:new Map(payload.buckets),teacherNames:payload.teacherNames||[]});
  }
  return cache.get(key);
}

/** Identity used only for sharing the exam collection across current course records. */
export function examIdentityKey(course){
  if(!course)return '';
  // store.baseKey already strips section/cohort suffixes while preserving meaningful title distinctions.
  return clean(course.baseKey||course.base||course.name);
}

/**
 * All exam sources linked to the same normalized current course title.
 * Parallel cohort codes and teacher differences do not split the collection.
 * Only restricted notices stay scoped to their explicitly listed course IDs.
 */
export function examCollection(store,selectedCourse,{now=Date.now(),includeSources=true,readBucketFile=readFileSync}={}){
  if(!selectedCourse)return {courses:[],items:[],key:'',total:0};
  const key=examIdentityKey(selectedCourse);
  const storedCourses=store?.examGroups?.get(key),courses=storedCourses?[...storedCourses]:(store?.searchableCourses||store?.courses||[]).filter(c=>examIdentityKey(c)===key);
  const selectedWasIndexed=courses.some(c=>c.id===selectedCourse.id);
  if(!selectedWasIndexed)courses.push(selectedCourse);

  const bucketIndex=selectedWasIndexed?loadExamBucketIndex(store,key,readBucketFile):null,indexedBuckets=bucketIndex?.buckets,useBuckets=Boolean(indexedBuckets);
  const indexedTeacherNames=bucketIndex?.teacherNames||[];
  const rows=[];
  if(!useBuckets)for(const c of courses){
    for(const entry of c.exams||[]){
      if(entry.restricted&&(Array.isArray(entry.courseIds)?!entry.courseIds.includes(selectedCourse.id):c.id!==selectedCourse.id))continue;
      // Public provided records join the shared collection; restricted notices
      // remain attached only to the explicit course IDs in their metadata.
      rows.push({...entry,examCourseIds:[c.id],examCourseName:c.name,examCourseSection:c.section||null});
    }
  }
  const ownFull=new Set((selectedCourse.teachers||[]).map(clean).filter(Boolean));
  const ownSurname=new Set((selectedCourse.teachers||[]).map(t=>clean(String(t).split(/[\s　]+/)[0])).filter(Boolean));
  const surnames=[...ownSurname];
  const rankNames=names=>{
    if(names.some(name=>ownFull.has(name)||surnames.some(surname=>name===surname||name.startsWith(surname))))return 0;
    return names.length?1:2;
  };
  const teacherRank=e=>{
    const names=[e?.teacher,e?.instructor,...(e?.sources||[]).flatMap(x=>[x?.teacher,x?.instructor])].map(clean).filter(Boolean);
    return rankNames(names);
  };
  // Representative choice among exact copies prefers named teachers first, then newer years.
  const copyOrder=(a,b,rank=teacherRank)=>examKindRank(a)-examKindRank(b)||Number(Boolean(b.restricted))-Number(Boolean(a.restricted))||rank(a)-rank(b)||(Number(b.year)||0)-(Number(a.year)||0)||String(a.label||'').localeCompare(String(b.label||''),'ja');
  const order=(a,b,rank=teacherRank)=>examKindRank(a)-examKindRank(b)||Number(Boolean(b.restricted))-Number(Boolean(a.restricted))||rank(a)-rank(b)||(Number(b.year)||0)-(Number(a.year)||0)||String(a.label||'').localeCompare(String(b.label||''),'ja');
  // Pick the selected teacher's metadata as the visible representative when exact
  // copies were catalogued under multiple titles/teachers, while `sources` keeps all rows.
  let unique;
  if(useBuckets){
    unique=[];const outputRank=new WeakMap(),outputOrdinal=new WeakMap();
    for(const variants of indexedBuckets.values()){
      const variantCourse=variant=>courses[variant[0]],variantEntry=variant=>variantCourse(variant)?.exams?.[variant[1]],
        allowed=variant=>{const entry=variantEntry(variant),course=variantCourse(variant);return !entry?.restricted||(Array.isArray(entry.courseIds)?entry.courseIds.includes(selectedCourse.id):course?.id===selectedCourse.id)};
      const partitions=includeSources?Array.from({length:12},()=>[]):null,best=includeSources?null:new Array(12).fill(null);
      for(const variant of variants){
        if(!allowed(variant))continue;
        const entry=variantEntry(variant),category=examKindRank(entry)*6+(entry.restricted?0:3)+rankNames(indexedTeacherNames[variant[2]]||[]);
        if(includeSources)partitions[category].push(variant);
        else if(!best[category])best[category]=variant;
      }
      const eligible=includeSources?partitions.flat():best.filter(Boolean);
      if(!eligible.length)continue;
      const chosen=eligible[0];
      const rowOf=variant=>{const course=variantCourse(variant),entry=variantEntry(variant);return {...entry,examCourseIds:[course.id],examCourseName:course.name,examCourseSection:course.section||null}};
      const item=includeSources?dedupeExactSources(eligible.map(rowOf))[0]:rowOf(chosen);
      if(item){if(!includeSources)delete item.sources;outputRank.set(item,rankNames(indexedTeacherNames[chosen[2]]||[]));outputOrdinal.set(item,chosen[3]);unique.push(item)}
    }
    unique.sort((a,b)=>order(a,b,item=>outputRank.get(item)??teacherRank(item))||outputOrdinal.get(a)-outputOrdinal.get(b));
  }else unique=dedupeExactSources(rows.sort(copyOrder));
  if(!useBuckets)unique.sort(order);
  return {courses,items:unique,key,total:unique.length};
}
