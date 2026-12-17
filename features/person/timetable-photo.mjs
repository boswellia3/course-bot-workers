// Extracts timetable entries from an uploaded image via a vision model,
// then matches them to catalog courses via features/person/timetable.mjs.
// Only text visible in the image is returned; non-timetable images return is_timetable=false.
import {geminiKeys} from '../../platform/llm/keys.mjs';
import {generateContent,replyText} from '../../platform/llm/gemini.mjs';

const SYSTEM=`大学の時間割画像から文字だけを読み取り、JSONで返してください。推測で補わないこと。
時間割でなければ is_timetable を false にする。
各コマについて曜日（月〜土）・時限（数字）・講義名・担当教員名を抽出し、学部・学科名があれば dept_hint に入れる。教室名は返さない。`;

const SCHEMA={type:'OBJECT',properties:{
  is_timetable:{type:'BOOLEAN'},
  dept_hint:{type:'STRING'},
  entries:{type:'ARRAY',items:{type:'OBJECT',properties:{day:{type:'STRING'},period:{type:'STRING'},name:{type:'STRING'},teacher:{type:'STRING'}},required:['name']}},
},required:['is_timetable']};

const MODELS=[process.env.GEMINI_MODEL||'gemini-2.5-flash-lite',process.env.LLM_MID_MODEL||'gemini-2.5-flash'];

const toBase64=buf=>{
  const bytes=buf instanceof Uint8Array?buf:new Uint8Array(buf);
  if(typeof Buffer!=='undefined')return Buffer.from(bytes).toString('base64');
  let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s);
};

// The model's rows to {slot,name,teacher}; drops empty names and rooms read as names.
export function cleanRows(data){
  if(!data||data.is_timetable!==true||!Array.isArray(data.entries))return null;
  const rows=[];
  for(const e of data.entries.slice(0,40)){
    const name=String(e?.name||'').normalize('NFKC').replace(/^(?:全|工|理|文|法|経|医|薬|農|教)\s*[:：]\s*/,'').replace(/\s+/g,' ').trim();
    if(name.length<2||name.length>60)continue;
    const day=String(e?.day||'').normalize('NFKC').replace(/曜.*$/,'').trim(),per=String(e?.period||'').normalize('NFKC').replace(/[^0-9]/g,'');
    const slot=/^[月火水木金土]$/.test(day)&&/^[1-7]$/.test(per)?`${day}${per}`:null;
    const teacher=String(e?.teacher||'').normalize('NFKC').replace(/\s*他$/,'').replace(/\s+/g,'').trim();
    if(rows.some(r=>r.name===name&&r.slot===slot))continue;
    rows.push({slot,name,teacher:teacher.length<=12?teacher:''});
  }
  return rows.length>=3?{rows,deptHint:String(data.dept_hint||'').trim().slice(0,30)}:null;
}

export async function readTimetablePhoto(buf,mime='image/jpeg',{fetchImpl=fetch,timeoutMs=15000}={}){
  const ks=geminiKeys();if(!ks.length||!buf)return null;
  const body=model=>JSON.stringify({
    contents:[{role:'user',parts:[{inline_data:{mime_type:/^image\//.test(mime||'')?mime:'image/jpeg',data:toBase64(buf)}},{text:'この画像の時間割を読んで。'}]}],
    systemInstruction:{parts:[{text:SYSTEM}]},
    generationConfig:{responseMimeType:'application/json',responseSchema:SCHEMA,temperature:0,maxOutputTokens:2048}});
  for(const model of MODELS)for(const key of ks){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
    try{
      const r=await generateContent({fetchImpl,model,key,signal:controller.signal,body:body(model)});
      if(r.status===429||r.status>=500)continue;
      if(!r.ok)return null;
      const j=await r.json();const raw=replyText(j);
      try{return cleanRows(JSON.parse(raw))}catch{return null}
    }catch{continue}finally{clearTimeout(timer)}
  }
  return null;
}

// The class (1A01) the matched sections have in common: named by at least three of them and more than any other.
export function cohortOf(sections){
  const n=new Map();
  for(const c of sections){
    const codes=new Set(String(c?.name||'').normalize('NFKC').match(/(?<![0-9A-Za-z])[1-6][A-Z]\d{1,2}(?![0-9])/g)||[]);
    for(const k of codes)n.set(k,(n.get(k)||0)+1);
  }
  const top=[...n.entries()].sort((a,b)=>b[1]-a[1]);
  if(!top.length||top[0][1]<3||(top[1]&&top[1][1]===top[0][1]))return null;
  return top[0][0];
}
