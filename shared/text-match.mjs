// Pure Japanese bigram/keyword overlap scorer + ISO week key & median helpers
// shared by worker/index.mjs and platform/d1/* (sharedDbSearch, deepCacheLookup, pace_obs).

const STOP_RE = /[\s　、。,.!?！？「」『』（）()［］\[\]{}:：/／・･\-ー‐–—~〜]+/g;
const PARTICLE_RE = /^(?:の|は|が|を|に|へ|で|と|も|や|か|って|て|た|だ|です|ます|する|した|ある|ない|いる|いつ|どこ|なに|何|どう|これ|それ|あれ|この|その|あの)$/;

function normText(s) {
  return String(s || '').normalize('NFKC').toLocaleLowerCase();
}

export function extractBigrams(text) {
  const cleaned = normText(text).replace(STOP_RE, '');
  const set = new Set();
  for (let i = 0; i < cleaned.length - 1; i++) {
    set.add(cleaned.slice(i, i + 2));
  }
  return set;
}

export function extractKeywords(text) {
  const s = normText(text);
  // Split on punctuation/spaces AND extract Japanese/alphanumeric chunks >= 2 chars
  const raw = s.split(STOP_RE).filter(Boolean);
  const out = new Set();
  for (const tok of raw) {
    if (tok.length >= 2 && !PARTICLE_RE.test(tok)) out.add(tok);
    // Also extract kanji/katakana/latin sub-tokens from full Japanese sentences
    const subs = tok.match(/[一-龥々]{2,}|[ァ-ヴー]{2,}|[a-z0-9]{2,}/g) || [];
    for (const sub of subs) {
      if (sub.length >= 2 && !PARTICLE_RE.test(sub)) out.add(sub);
    }
  }
  return [...out];
}

export function scoreJapaneseOverlap(query, candidateText) {
  const qNorm = normText(query).trim();
  const cNorm = normText(candidateText).trim();
  if (!qNorm || !cNorm) return 0;
  let score = 0;
  if (cNorm.includes(qNorm)) score += 10;
  const kws = extractKeywords(qNorm);
  for (const kw of kws) {
    if (cNorm.includes(kw)) score += 3 + Math.min(kw.length, 8) * 0.25;
  }
  const qBi = extractBigrams(qNorm);
  if (qBi.size > 0) {
    const cBi = extractBigrams(cNorm);
    let hit = 0;
    for (const b of qBi) if (cBi.has(b)) hit++;
    const ratio = hit / Math.min(qBi.size, 24);
    if (hit >= 2) score += ratio * 6;
  }
  return Number(score.toFixed(3));
}

export function isoWeekKey(ts = Date.now()) {
  const d = new Date(Number(ts) + 9 * 3600000);
  const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((tmp - yearStart) / 86400000) + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function recentWeekKeys(ts = Date.now(), spanWeeks = 2) {
  const out = new Set();
  for (let i = 0; i < spanWeeks; i++) out.add(isoWeekKey(ts - i * 7 * 86400000));
  return [...out];
}

export function lastYearWindowWeekKeys(ts = Date.now(), radiusWeeks = 2) {
  const ly = ts - 365 * 86400000;
  const out = new Set();
  for (let d = -radiusWeeks; d <= radiusWeeks; d++) out.add(isoWeekKey(ly + d * 7 * 86400000));
  return [...out];
}

export function medianOf(nums) {
  const arr = (nums || []).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (!arr.length) return null;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : Math.round((arr[mid - 1] + arr[mid]) / 2);
}
