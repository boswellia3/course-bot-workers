export const SARASHINA_URL='https://api.sarashina.ai/v1/chat/completions';
export const PLAMO_URL='https://api.platform.preferredai.jp/v1/chat/completions';
export const chatCompletions=({fetchImpl=fetch,url,key,body,signal})=>
  fetchImpl(url,{method:'POST',signal,headers:{'content-type':'application/json',authorization:`Bearer ${key}`},body:JSON.stringify(body)});
