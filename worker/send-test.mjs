// Send LINE-shaped, signed webhook events to a Worker (local `wrangler dev` or a test deploy) to check the flow.
// usage: node worker/send-test.mjs <base url> <channel secret> <user id> "text" ["text" ...]
// The reply itself goes to LINE with the Worker's token; with a fake token it fails there, and the conversation log shows the reply.
import {createHmac,randomUUID} from 'node:crypto';
const [base,secret,user,...texts]=process.argv.slice(2);
for(const text of texts){
  const event=text==='@search'
    ?{type:'postback',postback:{data:'open-keyboard'}}
    :{type:'message',message:{type:'text',id:String(Date.now()),text}};
  const body=JSON.stringify({destination:'test',events:[{...event,webhookEventId:randomUUID(),timestamp:Date.now(),replyToken:randomUUID(),source:{type:'user',userId:user},mode:'active'}]});
  const sig=createHmac('sha256',secret).update(body).digest('base64');
  const t=Date.now();
  const r=await fetch(base.replace(/\/$/,'')+'/webhook/line',{method:'POST',headers:{'content-type':'application/json','x-line-signature':sig},body});
  console.log(text,'→',r.status,await r.text(),`${Date.now()-t}ms`);
  await new Promise(r=>setTimeout(r,2500));
}
