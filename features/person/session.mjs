// Per-user conversation context: the course and list the person is currently looking at. Expires; optionally persisted to a JSON file.
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
const TTL=12*3600000;
export function createSessions({ttl=TTL,now=Date.now,file=null}={}){
  const map=new Map();
  if(file&&existsSync(file))try{for(const [k,v] of Object.entries(JSON.parse(readFileSync(file,'utf8'))))if(now()-v.at<=ttl)map.set(k,v)}catch{console.error('sessions_file_unreadable')}
  let timer=null;
  const flush=()=>{timer=null;if(!file)return;try{const tmp=file+'.tmp';writeFileSync(tmp,JSON.stringify(Object.fromEntries(map)));renameSync(tmp,file)}catch{console.error('sessions_file_unwritable')}};
  const schedule=()=>{if(file&&!timer)timer=setTimeout(flush,1500)};
  return {
    get(userId){if(!userId)return null;const s=map.get(userId);if(!s)return null;if(now()-s.at>ttl){map.delete(userId);return null}return s},
    set(userId,patch){if(!userId)return null;const prev=this.get(userId)||{};const next={...prev,...patch,at:now()};map.set(userId,next);if(map.size>5000)for(const [k,v] of map){if(now()-v.at>ttl)map.delete(k);if(map.size<=4000)break}schedule();return next},
    clear(userId){map.delete(userId);schedule()},
    // Load a stored context as it was (keeps its time); the Cloudflare Worker keeps contexts in D1, not in a file.
    put(userId,value){if(userId&&value)map.set(userId,value)},
    size(){return map.size},
    flush
  };
}
