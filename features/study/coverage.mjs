// Single source of truth for material series coverage (editions, years, available lessons/units)
// and course coverage metadata. Shared by memory.mjs, material-search.mjs, brain.mjs, and router.mjs.
import { BOOKS, book, listenBooks } from './study.mjs';

let _seriesCache = null;

function buildSeriesMap() {
  if (_seriesCache) return _seriesCache;
  const map = new Map();
  // Chinese textbooks
  for (const [id, meta] of Object.entries(BOOKS)) {
    const data = book(id);
    const nums = (data?.lessons || [])
      .map(l => Number(l.n))
      .filter(n => Number.isFinite(n))
      .sort((a, b) => a - b);
    map.set(`cn:${id}`, {
      kind: 'cn',
      bookId: id,
      label: `中国語 ${meta.label}`,
      year: meta.year || null,
      term: null,
      available: nums,
      min: nums[0] ?? 0,
      max: nums[nums.length - 1] ?? 0,
      count: nums.length,
    });
  }
  // English listening decks
  for (const b of listenBooks()) {
    const nums = (b.units || [])
      .map(u => Number(u.no))
      .filter(n => Number.isFinite(n))
      .sort((a, b) => a - b);
    map.set(`en_listen:${b.id}`, {
      kind: 'en_listen',
      bookId: b.id,
      label: `英語 ${b.term || ''} ${b.label || b.id}`.trim(),
      year: b.year || null,
      term: b.term || null,
      available: nums,
      min: nums[0] ?? 0,
      max: nums[nums.length - 1] ?? 0,
      count: nums.length,
    });
  }
  _seriesCache = map;
  return map;
}

export function seriesCoverage(kind, bookId) {
  const k = kind === 'unit' ? 'en_listen' : kind;
  const b = bookId || (k === 'cn' ? 'vol1' : k === 'en_listen' ? 'default' : '');
  return buildSeriesMap().get(`${k}:${b}`) || null;
}

export function allSeriesCoverage() {
  return [...buildSeriesMap().values()];
}

export function maxUnitFor(kind, bookId) {
  const cov = seriesCoverage(kind, bookId);
  return cov ? cov.max : 0;
}

export function hasUnit(kind, bookId, n) {
  const cov = seriesCoverage(kind, bookId);
  if (!cov) return false;
  return cov.available.includes(Number(n));
}

// Analyze a natural-language material query and return structured coverage facts/hints
// so lightweight models do not guess when a requested unit/lesson is out of coverage.
export function analyzeMaterialCoverage(query) {
  const s = String(query || '').normalize('NFKC');
  const hints = [];
  let requested = null;
  let status = 'ok';
  let coverage = null;

  // Check English listening decks
  if (/(?:英語.*リスニング|リスニング.*unit|listening\s*unit)/i.test(s)) {
    const unitMatch = s.match(/(?:unit|ユニット|第|回)\s*(\d{1,2})|(\d{1,2})\s*(?:回|番)/i) || s.match(/\b(\d{1,2})\b/);
    const reqNum = unitMatch ? Number(unitMatch[1] || unitMatch[2]) : null;
    const isPre = /前期/i.test(s);
    const bookId = isPre ? 'term1' : 'default';
    const cov = seriesCoverage('en_listen', bookId);
    if (cov) {
      coverage = {
        dataset: 'en_listen',
        bookId: cov.bookId,
        edition: cov.label,
        year: cov.year,
        term: cov.term,
        available: cov.available,
        requested: reqNum,
      };
      const rangeStr = cov.available.length ? `Unit ${cov.min}〜${cov.max}（${cov.available.join(',')}）` : '収録なし';
      if (reqNum != null && !cov.available.includes(reqNum)) {
        status = 'out_of_coverage';
        hints.push(`${cov.label}の収録済みは ${rangeStr} のみ。要求された Unit ${reqNum} は未収録。`);
      } else {
        hints.push(`${cov.label}の収録済み範囲: ${rangeStr}。`);
      }
    }
  }

  // Check Chinese textbooks
  if (/(?:中国語|中文|第\s*\d+\s*課)/i.test(s)) {
    const lessonMatch = s.match(/第?\s*(\d{1,2})\s*課/);
    const reqNum = lessonMatch ? Number(lessonMatch[1]) : null;
    const bookId = /第?2巻|vol2/i.test(s) ? 'vol2' : 'vol1';
    const cov = seriesCoverage('cn', bookId);
    if (cov) {
      coverage = {
        dataset: 'cn',
        bookId: cov.bookId,
        edition: cov.label,
        year: cov.year,
        term: cov.term,
        available: cov.available,
        requested: reqNum,
      };
      const rangeStr = cov.available.length ? `第${cov.min}課〜第${cov.max}課` : '収録なし';
      if (reqNum != null && !cov.available.includes(reqNum)) {
        status = 'out_of_coverage';
        hints.push(`${cov.label}の収録済みは ${rangeStr} のみ。第${reqNum}課は未収録。`);
      } else {
        hints.push(`${cov.label}の収録済み範囲: ${rangeStr}。`);
      }
    }
  }

  return { status, coverage, hints, requested };
}
