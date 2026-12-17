// Maps legacy logical JSONL stream names to their split D1 tables (platform/d1/logs.mjs, migrations/0001-split-logs.sql).
// Columns returned: at, line (the original JSON line).
// A turn's line holds route and conversation fields together (and timing under "timing").
const FROM={
  'bot-conversations.jsonl':"turns WHERE channel='line'",
  'bot-routes.jsonl':"turns WHERE channel='line'",
  'bot-ai-conversations.jsonl':"turns WHERE channel='ai'",
  'bot-ai-routes.jsonl':"turns WHERE channel='ai'",
  'bot-consent.jsonl':'consents WHERE 1',
  'bot-requests.jsonl':"user_submissions WHERE kind='request'",
  'bot-feedback.jsonl':"user_submissions WHERE kind='feedback'",
  'bot-reviews.jsonl':"user_submissions WHERE kind='review'",
  'bot-delivery-errors.jsonl':"ops_events WHERE kind='delivery_error'",
  'bot-moderation.jsonl':"ops_events WHERE kind='moderation'",
};
const quote=s=>"'"+String(s).replace(/'/g,"''")+"'";
// where: extra SQL on the line (use `line` for the JSON), e.g. "json_extract(line,'$.user')='abc'".
export function linesSql(file,{since='',where='',order='id',limit=0}={}){
  const f=FROM[file];
  const base=f?`SELECT id, at, data AS line FROM ${f}`:`SELECT id, at, line FROM logs WHERE file=${quote(file)}`;
  const conds=[since?`at>=${quote(since)}`:'',where].filter(Boolean);
  return `SELECT at, line FROM (${base})${conds.length?' WHERE '+conds.join(' AND '):''} ORDER BY ${order}${limit?` LIMIT ${Number(limit)}`:''}`;
}
