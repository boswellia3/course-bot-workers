// LINE_DISCORD_WEBHOOK holds the webhook URL; unset means no notice. Fire and forget: a slow or failed
// Discord never holds the LINE reply, and the jsonl logs stay the record.
const clip=(s,n)=>{s=String(s??'').trim();return s.length>n?s.slice(0,n-1)+'…':s};
const jst=at=>new Date(at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const quote=s=>clip(s,700).split('\n').map(l=>'> '+l).join('\n');

export function noticeText(kind,data){
  const foot=`-# ${jst(data.at)} · user ${data.user||'?'}`;
  if(kind==='request')return `📮 **要望・不具合**\n${quote(data.text)}\n${foot}`;
  if(kind==='bad')return `✖ **想定と違う返答**\n送った言葉\n${quote(data.query)}\nbotの返答\n${quote(clip(data.reply,300))}\n${foot}`;
  if(kind==='wish')return `✖ **本当はこうしてほしい**（「${clip(data.query,60)}」への✖の続き）\n${quote(data.wish)}\n${foot}`;
  return null;
}

export function notifyDiscord(kind,data,url=process.env.LINE_DISCORD_WEBHOOK){
  const content=url&&noticeText(kind,data);
  if(!content)return;
  // allowed_mentions: nothing a user writes (@everyone, <@id>) pings anyone.
  fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(8000),
    body:JSON.stringify({username:'CourseBot',content:clip(content,1990),allowed_mentions:{parse:[]}})})
    .then(r=>{if(!r.ok)console.error('discord_notify_failed',r.status)})
    .catch(e=>console.error('discord_notify_failed',e?.message));
}
