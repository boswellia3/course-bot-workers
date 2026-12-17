// Feature modules write JSON lines to /d1/<stream name> (worker/vfs.mjs collects them); this file decides the D1 table:
//   turns            one row per exchange: the route line + the conversation line (+ the wait time) of the same turn.
//                    channel line | ai.
//   consents         agree / revoke (bot-consent.jsonl)
//   removal_requests a LINE /削除申請 (its text starts with 【削除申請】), next to the web form's, source='line'
//   ops_events       timing / delivery_error / moderation: how the service itself ran
// The old logs table stays as it is (read only); migrations/0001-split-logs.sql copies its history into the new tables.
// Every table keeps the whole JSON line in data, so nothing that was logged before is lost.

const FILES={
  'bot-routes.jsonl':{turn:'route',channel:'line'},
  'bot-conversations.jsonl':{turn:'talk',channel:'line'},
  'bot-ai-routes.jsonl':{turn:'route',channel:'ai'},
  'bot-ai-conversations.jsonl':{turn:'talk',channel:'ai'},
  'bot-timing.jsonl':{timing:true},
  'bot-consent.jsonl':{table:'consents'},
  'bot-requests.jsonl':{submission:'request'},
  'bot-feedback.jsonl':{submission:'feedback'},
  'bot-reviews.jsonl':{submission:'review'},
  'bot-delivery-errors.jsonl':{ops:'delivery_error'},
  'bot-moderation.jsonl':{ops:'moderation'},
  'bot-ai-opens.jsonl':{drop:true},
};
export const TAKEDOWN_MARK='【削除申請】';
const DAY=86400000;

const parse=line=>{try{return JSON.parse(line)}catch{return null}};

// items: what worker/vfs.mjs collected, in the order written ({file,mode,data}; data holds one or more lines).
// Returns rows in order: {table, row} (row = column → value). Pure, so it is tested without D1.
export function toRows(items,{now=Date.now()}={}){
  const out=[];const open=new Map();let lastLineTurn=null;
  for(const item of items){
    if(item.mode!=='append')continue;
    const file=String(item.file).replace(/^c\d+\//,'');   // consent is written under a per-event folder
    const kind=FILES[file]||{};
    for(const line of String(item.data).split('\n').filter(Boolean)){
      if(kind.drop)continue;
      const rec=parse(line);
      if(!rec){out.push({table:'logs',row:{file,at:new Date(now).toISOString(),line:line+'\n'}});continue}
      const at=String(rec.at||new Date(now).toISOString());
      if(kind.turn){
        // The route line and the conversation line of one turn share at and user (features/chat/line-adapter.mjs).
        const key=`${kind.channel}|${at}|${rec.user??''}`;
        let t=open.get(key);
        if(!t){t={table:'turns',row:{at,channel:kind.channel,user:rec.user??null,route:null,kind:null,text:null,course_id:null,data:{}}};open.set(key,t);out.push(t)}
        t.row.data={...t.row.data,...rec};
        t.row.route=rec.route??t.row.route;t.row.kind=rec.kind??t.row.kind;
        if(kind.turn==='talk'){t.row.text=rec.text??null;t.row.course_id=rec.courseId??null}
        if(kind.channel==='line')lastLineTurn=t;
        continue;
      }
      if(kind.timing){
        // Pushed by worker/index.mjs right after the reply of the same event: it belongs to the turn just written.
        if(lastLineTurn&&!lastLineTurn.row.data.timing){lastLineTurn.row.data.timing=rec;lastLineTurn=null;continue}
        out.push({table:'ops_events',row:{at,kind:'timing',data:line}});continue;
      }
      if(kind.table==='consents'){out.push({table:'consents',row:{at,user:rec.user??null,version:rec.version??null,action:rec.action??null,data:line}});continue}
      if(kind.submission==='request'&&String(rec.text||'').startsWith(TAKEDOWN_MARK)){
        const text=String(rec.text).slice(TAKEDOWN_MARK.length).trim();
        const created=Date.parse(at)||now;
        out.push({table:'removal_requests',row:{requester_type:'LINE（区分なし）',target:text.slice(0,200),reason:text.slice(0,1500),contact:'',status:'審査中',created_at:created,due_at:created+7*DAY,source:'line',user:rec.user??null}});
        continue;
      }
      if(kind.submission){out.push({table:'user_submissions',row:{at,kind:kind.submission,user:rec.user??null,course_id:rec.courseId??null,data:line}});continue}
      if(kind.ops){out.push({table:'ops_events',row:{at,kind:kind.ops,data:line}});continue}
      out.push({table:'logs',row:{file,at:new Date(now).toISOString(),line:line+'\n'}});
    }
  }
  for(const r of out)if(r.table==='turns')r.row.data=JSON.stringify(r.row.data);
  return out;
}

// One prepared statement per row. removal_requests gets the writer's wiki uuid from the log hash (worker/people.mjs keeps it).
export function statement(db,{table,row}){
  switch(table){
    case 'turns':return db.prepare('INSERT INTO turns(at,channel,user,route,kind,text,course_id,data) VALUES(?,?,?,?,?,?,?,?)').bind(row.at,row.channel,row.user,row.route,row.kind,row.text,row.course_id,row.data);
    case 'consents':return db.prepare('INSERT INTO consents(at,user,version,action,data) VALUES(?,?,?,?,?)').bind(row.at,row.user,row.version,row.action,row.data);
    case 'user_submissions':return db.prepare('INSERT INTO user_submissions(at,kind,user,course_id,data) VALUES(?,?,?,?,?)').bind(row.at,row.kind,row.user,row.course_id,row.data);
    case 'ops_events':return db.prepare('INSERT INTO ops_events(at,kind,data) VALUES(?,?,?)').bind(row.at,row.kind,row.data);
    case 'removal_requests':return db.prepare("INSERT INTO removal_requests(requester_type,target,reason,contact,status,created_at,due_at,author_uuid,source) VALUES(?,?,?,?,?,?,?,COALESCE((SELECT uuid FROM wiki_users WHERE hash16=?),''),?)")
      .bind(row.requester_type,row.target,row.reason,row.contact,row.status,row.created_at,row.due_at,row.user,row.source);
    default:return db.prepare('INSERT INTO logs(file,at,line) VALUES(?,?,?)').bind(row.file,row.at,row.line);
  }
}

// Before migrations/0001 has been run the new tables are missing: then everything goes to logs as before, so a deploy
// ahead of the migration loses nothing (the migration copies those rows over).
const missing=e=>/no such (?:table|column)/i.test(String(e?.message||e));
export async function writeLogs(db,items,{now=Date.now()}={}){
  const rows=toRows(items,{now});if(!rows.length)return;
  try{await db.batch(rows.map(r=>statement(db,r)))}
  catch(e){
    if(!missing(e))throw e;
    const old=items.filter(x=>x.mode==='append'&&!FILES[String(x.file).replace(/^c\d+\//,'')]?.drop).flatMap(x=>String(x.data).split('\n').filter(Boolean)
      .map(line=>db.prepare('INSERT INTO logs(file,at,line) VALUES(?,?,?)').bind(String(x.file).replace(/^c\d+\//,''),new Date(now).toISOString(),line+'\n')));
    if(old.length)await db.batch(old);
  }
}

// Readers. Each falls back to the old logs table while the migration has not been run.
export async function consentLines(db){
  try{const {results}=await db.prepare('SELECT data FROM consents ORDER BY id').all();return results.map(r=>r.data+'\n').join('')}
  catch(e){if(!missing(e))throw e;const {results}=await db.prepare("SELECT line FROM logs WHERE file='bot-consent.jsonl' ORDER BY id").all();return results.map(r=>r.line).join('')}
}
export async function hasReviewed(db,userHash){
  try{return !!await db.prepare("SELECT 1 AS ok FROM user_submissions WHERE kind='review' AND user=? LIMIT 1").bind(userHash).first()}
  catch(e){if(!missing(e))throw e;return !!await db.prepare("SELECT 1 AS ok FROM logs WHERE file='bot-reviews.jsonl' AND json_extract(line,'$.user')=? LIMIT 1").bind(userHash).first()}
}
export async function logOps(db,kind,rec){
  const line=JSON.stringify(rec);
  try{await db.prepare('INSERT INTO ops_events(at,kind,data) VALUES(?,?,?)').bind(String(rec.at||new Date().toISOString()),kind,line).run()}
  catch(e){if(!missing(e))throw e;await db.prepare('INSERT INTO logs(file,at,line) VALUES(?,?,?)').bind(`bot-${kind}.jsonl`,new Date().toISOString(),line+'\n').run()}
}
