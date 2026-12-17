// Shared, display-only shape for the official unit-rate table.
// `rate` remains the source ratio (0..1); no rate is recalculated here.
export function rateRows(input=[]){
  return [...(Array.isArray(input)?input:[])].filter(Boolean).map(x=>({
    year:x.year??null,
    registered:Number.isFinite(x.registered)?x.registered:null,
    earned:Number.isFinite(x.earned)?x.earned:null,
    rate:Number.isFinite(x.rate)?x.rate:null,
    sourceUrl:x.sourceUrl||x.source?.url||null,
    sourceTitle:x.sourceTitle||x.source?.title||'公式統計',
    status:x.status||((Number.isFinite(x.registered)&&x.registered<5)?'few':null),
    classes:Number.isFinite(x.classes)?x.classes:null,
  })).sort((a,b)=>(Number(b.year)||0)-(Number(a.year)||0));
}

export const ratePercent=x=>Number.isFinite(x)?`${Math.round(x*1000)/10}%`:'—';
const hiddenRow=r=>r.status==='few'||(r.registered!=null&&r.registered<5);
const hasHiddenOrUnknown=rows=>rows.some(r=>hiddenRow(r)||r.status==='missing'||r.status==='unknown'||r.rate==null);
const hasManyClasses=rows=>rows.some(r=>r.classes>1);
const safeSourceRows=rows=>rows.filter(r=>r.sourceUrl);

export function rateTableHtml(input=[]){
  const rows=rateRows(input);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const cell=v=>v==null?'—':esc(v);
  const sources=safeSourceRows(rows);
  const legend=hasHiddenOrUnknown(rows)?'<p class="rate-legend">— は履修者5人未満または未収録</p>':'';
  const aggregate=hasManyClasses(rows)?'<p class="rate-scope">同名科目・全クラス合計</p>':'';
  return `<div class="rate-history" id="unit-rate" role="region" aria-label="年度別単位修得率">${aggregate}${legend}<div class="rate-table-wrap"><table class="rate-table"><thead><tr><th scope="col">年度</th><th scope="col">履修登録</th><th scope="col">単位修得</th><th scope="col">修得率</th></tr></thead><tbody>${rows.map(r=>{
    const hidden=hiddenRow(r);
    return `<tr><th scope="row">${cell(r.year)}年度</th><td>${hidden?'—':cell(r.registered)}</td><td>${hidden?'—':cell(r.earned)}</td><td class="rate-value">${hidden?'—':ratePercent(r.rate)}</td></tr>`;
  }).join('')}</tbody></table></div>${sources.length?`<details class="rate-sources"><summary>年度別の出典</summary><ul>${sources.map(r=>`<li><a href="${esc(r.sourceUrl)}" rel="noopener noreferrer" target="_blank">${cell(r.year)}年度　${esc(r.sourceTitle)} ↗</a></li>`).join('')}</ul></details>`:''}</div>`;
}

// Four aligned columns keep year-to-year comparison easy in LINE. Use a bigger
// size only for the rate, where the main comparison belongs.
export function rateTableFlex(input,{text,link,source=null,summary=true}={}){
  const rows=rateRows(input);
  const line=(s,opts={})=>text(s,opts);
  const out=[];
  if(summary&&hasManyClasses(rows))out.push(line('同名科目・全クラス合計',{size:'xxs',color:'#7E92B0',margin:'xs'}));
  if(summary&&hasHiddenOrUnknown(rows))out.push(line('— は履修者5人未満または未収録',{size:'xxs',color:'#7E92B0',margin:'xs'}));
  out.push({type:'box',layout:'horizontal',spacing:'xs',contents:[
    line('年度',{size:'xxs',weight:'bold',flex:2}),
    line('履修数',{size:'xxs',weight:'bold',align:'end',flex:2}),
    line('修得数',{size:'xxs',weight:'bold',align:'end',flex:2}),
    line('修得率',{size:'xxs',weight:'bold',align:'end',flex:3}),
  ]});
  for(const r of rows){
    const hidden=hiddenRow(r);
    out.push({type:'box',layout:'horizontal',spacing:'xs',paddingTop:'sm',paddingBottom:'sm',alignItems:'center',contents:[
      line(`${r.year??'—'}`,{size:'sm',flex:2}),
      line(hidden?'—':r.registered??'—',{size:'md',align:'end',flex:2}),
      line(hidden?'—':r.earned??'—',{size:'md',align:'end',flex:2}),
      line(hidden?'—':ratePercent(r.rate),{size:'xl',weight:'bold',align:'end',flex:3}),
    ]});
  }
  if(source?.url&&link)out.push(line(`${source.label||'出典'} ↗`,{size:'xxs',color:'#63B3FF',margin:'sm',action:link(source.label||'出典',source.url)}));
  return out;
}
