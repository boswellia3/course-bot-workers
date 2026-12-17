// Gemini REST API client (generateContent + reply text extraction).
const BASE='https://generativelanguage.googleapis.com/v1beta';
const post=(fetchImpl,url,key,body,signal)=>fetchImpl(`${url}?key=${encodeURIComponent(key)}`,{
  method:'POST',signal,headers:{'content-type':'application/json'},body:JSON.stringify(body),
});
export const generateContent=({fetchImpl=fetch,model,key,body,signal})=>post(fetchImpl,`${BASE}/models/${model}:generateContent`,key,body,signal);
// Optional classification endpoint wrapper (override via custom provider if desired).
export const decisions=async()=>({ok:false,status:501,json:async()=>({})});
export const replyText=data=>(data?.candidates?.[0]?.content?.parts||[]).filter(p=>p.thought!==true&&typeof p.text==='string').map(p=>p.text).join('').trim();
