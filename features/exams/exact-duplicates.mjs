import {dataUrl} from '../../shared/paths.mjs';
import {existsSync,readFileSync} from 'node:fs';

const catalogPath=dataUrl('exams/exact-duplicates-v1.json');
const catalog=existsSync(catalogPath)?JSON.parse(readFileSync(catalogPath,'utf8')):{groups:[]};
const bySourceId=new Map();
const byFile=new Map();
const byUrl=new Map();
for(const group of catalog.groups||[]){
  for(const member of group.members||[]){
    byFile.set(member.file,group);
    byFile.set(member.file.replace(/\.[^.]+$/,''),group);
    for(const id of member.sourceIds||[member.sourceId])if(id)bySourceId.set(String(id),group);
    for(const ref of member.references||[])if(ref.url)byUrl.set(String(ref.url),group);
  }
}
function groupFor(value){
  if(value==null)return null;
  const key=String(value);
  return bySourceId.get(key)||byFile.get(key)||byUrl.get(key)||bySourceId.get(key.match(/\/file\/d\/([\w-]+)/)?.[1])||null;
}

/** Return the full byte/pixel-verified duplicate group for a hosted ID, URL, or cache filename. */
export function exactDuplicateGroup(value){return groupFor(value)}

/** Return the deterministic representative source ID; unknown IDs pass through unchanged. */
export function canonicalSourceId(value){
  const group=groupFor(value);
  return group?.canonicalSourceId??value;
}

/** Return the representative local cache filename for any duplicate member ID or filename. */
export function canonicalFile(value){
  const group=groupFor(value);
  if(group)return group.canonicalFile;
  const key=String(value??'');
  return key.includes('/')||key.includes('\\')?key.split(/[\\/]/).pop():key;
}

/**
 * Rewrite an existing hosted sourceId->path map so all exact duplicate aliases serve one path.
 * Returns a new plain object and leaves the input map untouched.
 */
export function applyHostedExactDuplicates(input){
  const output={...input};
  for(const group of catalog.groups||[]){
    const ids=[...new Set((group.members||[]).flatMap(m=>m.sourceIds||[m.sourceId]).filter(Boolean).map(String))];
    const canonicalPath=output[group.canonicalSourceId]||ids.map(id=>output[id]).find(Boolean);
    if(!canonicalPath)continue;
    for(const id of ids)output[id]=canonicalPath;
  }
  // Older archives also use their raw URL as the map key. Resolve those aliases
  // through the verified file identity so they cannot keep a second served copy.
  for(const key of Object.keys(output)){
    const file=String(output[key]).match(/^media\/src\/([\w-]+\.[a-z0-9]+)$/i)?.[1];
    const group=groupFor(key)||(file?groupFor(file):null);
    if(!group)continue;
    const ids=(group.members||[]).flatMap(m=>m.sourceIds||[m.sourceId]).filter(Boolean);
    output[key]=output[group.canonicalSourceId]||ids.map(id=>output[id]).find(Boolean)||output[key];
  }
  return output;
}

/** Collapse duplicate source rows while retaining every original row in `sources`. */
export function dedupeExactSources(entries){
  const rows=[];const seen=new Map();
  for(const entry of entries||[]){
    const id=entry?.sourceId??entry?.url??entry?.id;
    const canonical=canonicalSourceId(id);
    const key=String(canonical??entry?.url??'');
    if(!seen.has(key)){
      const row={...entry};
      const group=groupFor(id);
      if(group)row.exactDuplicateGroup=group;
      row.sources=[...(entry?.sources||[]),entry];
      seen.set(key,row);rows.push(row);
    }else{
      const row=seen.get(key);
      row.sources.push(...(entry?.sources||[]),entry);
      const group=groupFor(id);
      if(group&&!row.exactDuplicateGroup)row.exactDuplicateGroup=group;
    }
  }
  return rows;
}

export const exactDuplicateStats=Object.freeze({groups:catalog.groups?.length||0,files:(catalog.groups||[]).reduce((n,g)=>n+(g.members?.length||0),0)});
