-- Run once against D1:
--   npx wrangler d1 execute <your-d1-database> --remote -c worker/wrangler.toml --file migrations/0001-split-logs.sql
-- Order does not matter for safety: platform/d1/logs.mjs writes to logs while these tables are
-- missing, and this file copies existing rows over. Run it once to avoid duplicate copies.
-- Before running, inspect columns with: PRAGMA table_info(removal_requests);
--   - source must not exist yet (this file adds it).
--   - If author_uuid is missing on an older schema, uncomment the ALTER TABLE line below before running.
-- ALTER TABLE removal_requests ADD COLUMN author_uuid TEXT;
-- The old logs table is kept as it is (read only from now on): nothing here deletes from it.

-- One row per exchange (LINE or /ai). data = the whole route + conversation line (+ timing), as JSON.
CREATE TABLE IF NOT EXISTS turns(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  channel TEXT NOT NULL,            -- line | ai
  user TEXT,                        -- shared/hash.mjs hash16 of the LINE id (/ai: of ai:<conversation>)
  route TEXT,
  kind TEXT,
  text TEXT,                        -- what the person sent (first 300 characters)
  course_id TEXT,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS turns_at ON turns(at);
CREATE INDEX IF NOT EXISTS turns_user_at ON turns(user, at);

-- 利用規約 agree / revoke, per person.
CREATE TABLE IF NOT EXISTS consents(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  user TEXT,
  version INTEGER,
  action TEXT,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_submissions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  user TEXT,
  course_id TEXT,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS user_submissions_kind_user ON user_submissions(kind, user);

-- How the service ran: timing (only when not folded into a turn), delivery_error, moderation.
CREATE TABLE IF NOT EXISTS ops_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_events_kind_at ON ops_events(kind, at);

-- Deletion requests from LINE (/削除申請) join the web form's in one table.
ALTER TABLE removal_requests ADD COLUMN source TEXT;
UPDATE removal_requests SET source='web' WHERE source IS NULL;

-- History. Lines that are not valid JSON stay only in logs.
INSERT INTO consents(at,user,version,action,data)
  SELECT COALESCE(json_extract(line,'$.at'),at), json_extract(line,'$.user'), json_extract(line,'$.version'), json_extract(line,'$.action'), rtrim(line,char(10))
  FROM logs WHERE file='bot-consent.jsonl' AND json_valid(line) ORDER BY id;

-- Past turns come from the conversation lines (they hold the text, route and course). The matching route lines
-- (latency, input hash) and the separate timing lines stay in logs; they are not joined here.
INSERT INTO turns(at,channel,user,route,kind,text,course_id,data)
  SELECT COALESCE(json_extract(line,'$.at'),at), CASE file WHEN 'bot-ai-conversations.jsonl' THEN 'ai' ELSE 'line' END,
         json_extract(line,'$.user'), json_extract(line,'$.route'), json_extract(line,'$.kind'), json_extract(line,'$.text'), json_extract(line,'$.courseId'), rtrim(line,char(10))
  FROM logs WHERE file IN ('bot-conversations.jsonl','bot-ai-conversations.jsonl') AND json_valid(line) ORDER BY id;

INSERT INTO user_submissions(at,kind,user,course_id,data)
  SELECT COALESCE(json_extract(line,'$.at'),at),
         CASE file WHEN 'bot-requests.jsonl' THEN 'request' WHEN 'bot-feedback.jsonl' THEN 'feedback' ELSE 'review' END,
         json_extract(line,'$.user'), json_extract(line,'$.courseId'), rtrim(line,char(10))
  FROM logs WHERE file IN ('bot-requests.jsonl','bot-feedback.jsonl','bot-reviews.jsonl') AND json_valid(line)
    AND NOT (file='bot-requests.jsonl' AND json_extract(line,'$.text') LIKE '【削除申請】%')
  ORDER BY id;

-- Past LINE /削除申請 (they were kept as 要望). Whether each was handled is not recorded, so the status says so.
INSERT INTO removal_requests(requester_type,target,reason,contact,status,created_at,due_at,author_uuid,source)
  SELECT 'LINE（区分なし）', substr(trim(substr(json_extract(line,'$.text'),7)),1,200), substr(trim(substr(json_extract(line,'$.text'),7)),1,1500), '',
         '過去分（LINE・対応状況は記録なし）',
         CAST(strftime('%s',COALESCE(json_extract(line,'$.at'),at)) AS INTEGER)*1000,
         CAST(strftime('%s',COALESCE(json_extract(line,'$.at'),at)) AS INTEGER)*1000+7*86400000,
         COALESCE((SELECT uuid FROM wiki_users WHERE hash16=json_extract(logs.line,'$.user')),''), 'line'
  FROM logs WHERE file='bot-requests.jsonl' AND json_valid(line) AND json_extract(line,'$.text') LIKE '【削除申請】%' ORDER BY id;

INSERT INTO ops_events(at,kind,data)
  SELECT COALESCE(json_extract(line,'$.at'),at),
         CASE file WHEN 'bot-timing.jsonl' THEN 'timing' WHEN 'bot-delivery-errors.jsonl' THEN 'delivery_error' ELSE 'moderation' END,
         rtrim(line,char(10))
  FROM logs WHERE file IN ('bot-timing.jsonl','bot-delivery-errors.jsonl','bot-moderation.jsonl') AND json_valid(line) ORDER BY id;
