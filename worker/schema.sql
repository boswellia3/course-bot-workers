-- D1 schema for the Worker (sessions, logs, blobs, memory, caches, and wiki metadata).
-- logs.file holds the logical stream name (bot-consent.jsonl, -conversations, -routes, -feedback, -requests, -reviews, intent-index.jsonl).
-- New tables are populated by platform/d1/logs.mjs (see migrations/0001-split-logs.sql).
CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY AUTOINCREMENT, file TEXT NOT NULL, at TEXT NOT NULL, line TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS logs_file ON logs(file, id);
CREATE TABLE IF NOT EXISTS sessions(user TEXT PRIMARY KEY, data TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS seen(id TEXT PRIMARY KEY, at INTEGER NOT NULL);
-- Large files read on demand (worker/upload-blobs.mjs): "sol:<sourceId>[#alt]" = an AI solution's JSON,
-- "fig:<sourceId>/<name>.svg" = a figure. A file is split into parts (a D1 statement is at most 100 KB).
CREATE TABLE IF NOT EXISTS blobs(key TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(key, part));
CREATE TABLE IF NOT EXISTS usage(user TEXT PRIMARY KEY, data TEXT NOT NULL, at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS file_guard(k TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS inbox(id TEXT PRIMARY KEY, at TEXT NOT NULL, user TEXT, chat TEXT, type TEXT NOT NULL, text TEXT, file_name TEXT, size INTEGER, mime TEXT, stored INTEGER NOT NULL DEFAULT 0, note TEXT);

CREATE TABLE IF NOT EXISTS user_memory(user TEXT PRIMARY KEY, data TEXT NOT NULL, at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS verdict_cache(k TEXT PRIMARY KEY, text TEXT NOT NULL, at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS shared_memory(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,
  category TEXT NOT NULL,
  fact TEXT NOT NULL,
  day_hint TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  source TEXT
);
CREATE INDEX IF NOT EXISTS shared_memory_scope ON shared_memory(scope, created_at);

-- Legacy aggregate pace table (kept for backward compatibility during transition).
CREATE TABLE IF NOT EXISTS shared_pace(
  scope TEXT NOT NULL,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(scope, kind, value)
);

CREATE TABLE IF NOT EXISTS pace_obs(
  week_key TEXT NOT NULL,
  scope TEXT NOT NULL,
  kind TEXT NOT NULL,
  book TEXT NOT NULL,
  user_hash TEXT NOT NULL,
  max_value INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(week_key, scope, kind, book, user_hash)
);
CREATE INDEX IF NOT EXISTS pace_obs_lookup ON pace_obs(kind, book, scope, week_key);

CREATE TABLE IF NOT EXISTS deep_cache(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL,
  query TEXT NOT NULL,
  answer TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS deep_cache_topic ON deep_cache(topic, created_at);

CREATE TABLE IF NOT EXISTS prediction_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  predicted TEXT NOT NULL,
  actual TEXT,
  hit INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS prediction_log_at ON prediction_log(at);

CREATE TABLE IF NOT EXISTS removal_requests(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_type TEXT NOT NULL,
  target TEXT NOT NULL,
  reason TEXT NOT NULL,
  contact TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  result TEXT,
  note TEXT,
  created_at INTEGER NOT NULL,
  due_at INTEGER NOT NULL,
  decided_at INTEGER,
  author_uuid TEXT,                 -- the writer's wiki uuid (web form, or looked up from a LINE /削除申請)
  source TEXT                       -- web | line
);
CREATE TABLE IF NOT EXISTS material_add_requests(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_name TEXT NOT NULL,
  category TEXT,
  detail TEXT NOT NULL,
  contact TEXT,
  status TEXT NOT NULL DEFAULT '受付済',
  result TEXT,
  created_at INTEGER NOT NULL,
  due_at INTEGER NOT NULL,
  decided_at INTEGER,
  author_uuid TEXT
);

CREATE TABLE IF NOT EXISTS ai_insights(
  course_key TEXT PRIMARY KEY,
  facts_hash TEXT NOT NULL,
  hook_line TEXT NOT NULL,
  text TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ready',
  started_at INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS footprints(day TEXT NOT NULL, key TEXT NOT NULL, user TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 1, last_at INTEGER, PRIMARY KEY(day,key,user));
CREATE INDEX IF NOT EXISTS footprints_key ON footprints(key, day);


CREATE TABLE IF NOT EXISTS ai_briefs(k TEXT PRIMARY KEY, text TEXT NOT NULL, model TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS wiki_pages(course_key TEXT PRIMARY KEY, course_title TEXT, body TEXT, updated_at INTEGER, editor_count INTEGER, last_handle TEXT, revision_id INTEGER);
CREATE TABLE IF NOT EXISTS wiki_revisions(id INTEGER PRIMARY KEY AUTOINCREMENT, course_key TEXT, course_title TEXT, body TEXT, handle TEXT, is_anon INTEGER, created_at INTEGER, reverted_from INTEGER, author_uuid TEXT);
CREATE TABLE IF NOT EXISTS wiki_ratings(course_key TEXT, voter_hash TEXT, stars INTEGER, updated_at INTEGER, PRIMARY KEY(course_key, voter_hash));
CREATE TABLE IF NOT EXISTS wiki_submissions(id INTEGER PRIMARY KEY AUTOINCREMENT, course_key TEXT, course_title TEXT, kind TEXT, label TEXT, url TEXT, note TEXT, handle TEXT, status TEXT DEFAULT 'pending', created_at INTEGER);
CREATE TABLE IF NOT EXISTS wiki_rakugaki(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT, author_uuid TEXT, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS wiki_rakugaki_log(id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT, author_uuid TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS wiki_link_tokens(token TEXT PRIMARY KEY, user_id TEXT, expires_at INTEGER);
CREATE TABLE IF NOT EXISTS wiki_contributors(uuid TEXT PRIMARY KEY, name TEXT, updated_at INTEGER, hidden INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS wiki_contributors_log(id INTEGER PRIMARY KEY AUTOINCREMENT, uuid TEXT, name TEXT, created_at INTEGER);

-- wiki_users maps authenticated user IDs to pseudonymous member numbers and hashes;
-- access_daily counts per-day activity by IP hash, network (ASN), and kind.
CREATE TABLE IF NOT EXISTS wiki_users(user_id TEXT PRIMARY KEY, member_no INTEGER UNIQUE, display_name TEXT, is_admin INTEGER DEFAULT 0, created_at INTEGER, uuid TEXT, banned INTEGER DEFAULT 0, code TEXT, hash16 TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS wiki_users_code ON wiki_users(code);
CREATE INDEX IF NOT EXISTS wiki_users_hash16 ON wiki_users(hash16);
CREATE TABLE IF NOT EXISTS access_daily(day TEXT NOT NULL, who TEXT NOT NULL, ip TEXT NOT NULL, asn INTEGER NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL, org TEXT, alt TEXT, ua TEXT, first_at INTEGER, last_at INTEGER, PRIMARY KEY(day,who,ip,asn,kind));
CREATE INDEX IF NOT EXISTS access_daily_ip ON access_daily(ip);
CREATE INDEX IF NOT EXISTS access_daily_asn ON access_daily(day,asn);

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

