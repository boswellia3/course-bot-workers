// Adds a brief fair-use notice banner to public HTML pages.
export const NOTICE_JA='大量の一括取得や自動収集はお控えください。サーバー負荷を抑えるため、利用回数に制限を設ける場合があります。';
export const NOTICE_EN='Please avoid automated bulk downloading. Rate limits may apply to keep the service available for everyone.';
export const NOTICE=NOTICE_JA;
export const RULES_MD=`## 利用上の注意\n\n- ${NOTICE_JA}\n- ${NOTICE_EN}`;
const BAR=`<p role="note" class="notice-bar">${NOTICE_JA}</p>`;

export async function withNotice(res){
  if(!res||res.status!==200)return res;
  const ct=res.headers.get('content-type')||'';
  if(!ct.includes('text/html'))return res;
  const html=await res.text();
  if(html.includes('notice-bar'))return new Response(html,{status:res.status,headers:res.headers});
  const out=html.includes('<main>')?html.replace('<main>',`<main>${BAR}`):html.includes('<body>')?html.replace('<body>',`<body>${BAR}`):BAR+html;
  const headers=new Headers(res.headers);headers.delete('content-length');
  return new Response(out,{status:res.status,headers});
}
