(function(root){
  'use strict';
  const keys = key => key === 'exam' ? ['exam','quizzes'] : [key];
  function attributeState(attributes, key) {
    const states=keys(key).map(k=>attributes?.[k]?.state || 'not_collected');
    if(states.includes('explicit_presence')) return 'present';
    if(states.every(s=>s==='explicit_absence')) return 'absent';
    return 'unknown';
  }
  function assess(attributes,prefs) {
    let excluded=false, tentative=false, score=0; const reasons=[];
    for(const [key,preference] of Object.entries(prefs)) {
      if(preference==='neutral') continue;
      const s=attributeState(attributes,key);
      if(preference==='strict') {
        if(s==='present') excluded=true;
        if(s==='unknown') tentative=true;
      }
      score+=s==='absent'?2:s==='present'?-2:0;
      reasons.push({key,state:s,preference});
    }
    return {excluded,tentative,score,reasons};
  }
  function normalize(v){return String(v||'').normalize('NFKC').toLocaleLowerCase('ja').replace(/\s+/g,' ').trim()}
  function matchesQuery(text,query){const q=normalize(query);return !q||q.split(' ').every(part=>normalize(text).includes(part))}
  function safeUrl(v){if(typeof v!=='string'||!/^https?:\/\//i.test(v))return '';try{const u=new URL(v);return u.username?'':u.href}catch{return ''}}
  const api={attributeState,assess,normalize,matchesQuery,safeUrl};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.CourseLogic=api;
})(typeof globalThis!=='undefined'?globalThis:this);
