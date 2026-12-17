import {readFileSync} from 'node:fs';
// Model use can be switched off for compute or quota reasons: BOT_LLM=off, or the first word of LLM_MODE_FILE.
// Also goes rules-only for ten minutes after five consecutive model failures so an outage never stalls every reply.
let modeCache={at:0,value:'on'};let failStreak=0,breakerUntil=0;
// Why the mode is off: 'explicit' (env or file says off) or 'breaker' (cloud failing). The local classifier stands in only for the latter.
export function llmOffReason(){llmMode();if(modeCache.value==='off')return 'explicit';if(modeCache.value==='auto'&&breakerUntil>Date.now())return 'breaker';return null}
export function llmMode(){
  if(Date.now()-modeCache.at>=30000){let v=String(process.env.BOT_LLM||'auto').toLowerCase();const f=process.env.LLM_MODE_FILE;if(f){try{const w=readFileSync(f,'utf8').trim().split(/\s+/)[0].toLowerCase();if(w)v=w}catch{}}modeCache={at:Date.now(),value:['off','on','auto'].includes(v)?v:'auto'}}
  if(modeCache.value==='off')return 'off';
  if(modeCache.value==='auto'&&breakerUntil>Date.now())return 'off';
  return 'on';
}
export const resetLlmMode=()=>{modeCache={at:0,value:'on'};failStreak=0;breakerUntil=0};
// A 429 (quota) means the service is reachable but a model's quota is spent, so it never opens the circuit breaker.
export const noteOutcome=(ok,reason)=>{if(ok){failStreak=0;return}if(reason==='http_429'||reason==='quota')return;if(++failStreak>=5){breakerUntil=Date.now()+600000;failStreak=0;console.error('llm_breaker_open','10min')}};
