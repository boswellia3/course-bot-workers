import {isAnswerReadyMaterial,materialLinksForCourse} from '../study/study.mjs';
import {dedupeExactSources} from '../exams/exact-duplicates.mjs';
import {examCollection} from '../exams/exam-collection.mjs';
import {TOPICS,topicById} from '../chat/topics.mjs';
const MAX_LIMIT = 10;
const MAX_EXCERPT = 600;

export function currentAcademicTerm(now = Date.now()) {
  const m = new Date(now + 9 * 3600000).getUTCMonth() + 1;
  return m >= 4 && m <= 9 ? '前期' : '後期';
}

const normalize = value => String(value ?? '')
  .normalize('NFKC').toLowerCase()
  .replace(/\biv\b/g, '4').replace(/\biii\b/g, '3').replace(/\bii\b/g, '2').replace(/\bi\b/g, '1')
  .replace(/[‐‑‒–—―ー]/g, '-')
  .replace(/[\s　・,，、。.!！?？:：()（）［］【】「」『』]/g, '');
const clampLimit = value => Math.max(1, Math.min(MAX_LIMIT, Number.isFinite(Number(value)) ? Math.floor(Number(value)) : 5));
const boundedText = value => value == null ? null : String(value).replace(/\s+/g, ' ').slice(0, MAX_EXCERPT);
const strings = xs => Array.isArray(xs) ? xs.filter(x => typeof x === 'string') : [];
const score = (haystack, query) => {
  const h = normalize(haystack), q = normalize(query);
  if (!q || !h) return 0;
  if (h === q) return 100;
  if (h.startsWith(q)) return 60;
  if (h.includes(q)) return 30;
  // Lightweight aliases for common course-title notation; this deliberately avoids asserting identity.
  const aliasQ = q.replace(/(?:第)?([1-4])回/g, '$1').replace(/([1-4])(?:講|回)/g, '$1');
  const aliasH = h.replace(/(?:第)?([1-4])回/g, '$1').replace(/([1-4])(?:講|回)/g, '$1');
  return aliasQ && aliasH.includes(aliasQ) ? 10 : 0;
};
const limitRows = (rows, limit) => rows.slice(0, clampLimit(limit));

function courseSummary(c, store = null) {
  if (!c) return null;
  const g = store?.groups?.get?.(c.baseKey);
  const groupExams = g ? new Set(g.courses.flatMap(x => (x.exams || []).filter(e => !e.restricted).map(e => e.sourceId || e.url || e.label))).size : (c.exams || []).filter(e => !e.restricted).length;
  const groupReviews = g ? new Set(g.courses.flatMap(x => (x.reports || []).map(r => r.url || r.summary || r.excerpt || r.id))).size : (c.reports || []).length;
  const mat = store ? materialLinksForCourse(store, c) : null;
  return {
    id: c.id ?? null, name: c.name ?? null, base: c.base ?? null,
    department: c.department ?? null, level: c.level ?? null, term: c.term ?? null,
    schedule: c.schedule ?? null, teachers: strings(c.teachers),
    officialUrl: c.officialUrl ?? null,
    assessment: boundedText(c.assessment),
    examsCount: (c.exams || []).filter(e => !e.restricted).length,
    groupExamsCount: groupExams,
    reviewsCount: (c.reports || []).length,
    groupReviewsCount: groupReviews,
    practiceCount: (c.practice || []).length,
    hasMaterials: Boolean(mat?.hasMaterials),
    unitRates: (Array.isArray(c.unitRates) ? c.unitRates : [c.unitRate2025, c.unitRate].filter(Boolean))
      .map(r => {
        const hasCount = r.registered != null && r.registered !== '' && Number.isFinite(Number(r.registered));
        const few = hasCount && Number(r.registered) < 5;
        return {
        year: r.year ?? null, status: few ? 'few' : 'available',
        registered: few ? null : (r.registered ?? null), earned: few ? null : (r.earned ?? null),
        rate: few ? null : (r.rate ?? null), classes: few ? null : (r.classes ?? null),
        source: r.source ? { title: r.source.title ?? null, url: r.source.url ?? null } : null,
        sourceUrl: r.sourceUrl ?? null,
      };}),
  };
}
function recordSummary(r, kind) {
  const restricted = Boolean(r.restricted);
  return {
    id: r.id ?? r.sourceId ?? null, kind,
    year: r.year ?? r.academicYear ?? null,
    teacher: r.teacher ?? r.instructor ?? r.instructorName ?? null,
    title: r.sourceTitle ?? r.title ?? r.label ?? null,
    excerpt: restricted ? null : boundedText(r.excerpt ?? r.summary ?? r.fullText ?? r.text),
    sourceTitle: r.sourceTitle ?? r.sourceLabel ?? r.source ?? null,
    source: r.source ?? null, url: restricted ? null : (r.url ?? null),
    relationship: r.relationship ?? null, confidence: r.confidence ?? null,
    relationReason: boundedText(r.relationReason),
    archiveCourseName: r.archiveCourseName ?? r.reportedCourseName ?? null,
    restricted, copyrightNotice: restricted ? boundedText(r.copyrightNotice) : null,
  };
}
function archiveSummary(a, includeItems = false) {
  const items = dedupeExactSources(a.items ?? []);
  return {
    id: a.id ?? null, source: a.source ?? null, sourceLabel: a.sourceLabel ?? null,
    name: a.name ?? null, page: a.page ?? null, files: Array.isArray(a.items) ? items.length : (a.files ?? null),
    lastYear: a.lastYear ?? null,
    items: includeItems ? limitRows(items, 10).map(i => ({
      sourceId: i.sourceId ?? null, label: i.label ?? null, year: i.year ?? null,
      teacher: i.teacher ?? null, url: i.restricted ? null : (i.url ?? null), formatHint: i.formatHint ?? null,
      restricted: Boolean(i.restricted), copyrightNotice: i.restricted ? boundedText(i.copyrightNotice) : null,
    })) : undefined,
  };
}
const LANGUAGE_LABELS = { German: 'ドイツ語', French: 'フランス語', Spanish: 'スペイン語', Chinese: '中国語', English: '英語', Korean: '朝鮮語', Russian: 'ロシア語', Italian: 'イタリア語', Arabic: 'アラビア語' };
function courseLanguage(c) {
  const name = normalize([c?.name, c?.base].join(' '));
  for (const [code,label] of Object.entries(LANGUAGE_LABELS)) if (name.includes(normalize(label)) || name.includes(normalize(code))) return code;
  return null;
}
function languageRecordSummary(r) {
  return {
    id: r.id ?? null, kind: 'official_material', language: r.language ?? null,
    languageLabel: LANGUAGE_LABELS[r.language] ?? r.language ?? null,
    subtype: r.subtype ?? null, lesson: r.lesson ?? null, lessons: r.lessons ?? null,
    title: r.title ?? null, summary: boundedText(r.summary), scope: boundedText(r.scope),
    url: r.url ?? null, sourceUrl: r.sourceUrl ?? null,
    sourceType: r.sourceType ?? null, access: boundedText(r.access),
  };
}

export const searchToolDeclarations = [{ functionDeclarations: [
  { name: 'search_courses', description: 'Search the read-only course catalog by title, teacher, department, or course ID. Optional filters: term (前期/後期/通年), department, hasExams, hasReviews.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, term: { type: 'STRING' }, department: { type: 'STRING' }, hasExams: { type: 'BOOLEAN' }, hasReviews: { type: 'BOOLEAN' }, limit: { type: 'INTEGER' } }, required: ['query'] } },
  { name: 'get_course', description: 'Get bounded details (syllabus assessment, unit pass rates, exam/review counts, materials availability) for one known course ID.', parameters: { type: 'OBJECT', properties: { courseId: { type: 'STRING' } }, required: ['courseId'] } },
  { name: 'search_archives', description: 'Search historical archive entries whose match to a current course may be unverified.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, limit: { type: 'INTEGER' } }, required: ['query'] } },
  { name: 'get_archive', description: 'Get one archive entry and at most ten file metadata rows by archive ID.', parameters: { type: 'OBJECT', properties: { id: { type: 'STRING' } }, required: ['id'] } },
  { name: 'search_records', description: 'Search bounded course reports, exam/archive records, and facts. A teacher/year association may be unverified.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' }, courseId: { type: 'STRING' }, limit: { type: 'INTEGER' } } } },
  { name: 'list_topics', description: 'List curated campus discussion topics.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'get_topic', description: 'Get the curated perspective brief for a topic ID.', parameters: { type: 'OBJECT', properties: { topicId: { type: 'STRING' } }, required: ['topicId'] } },
] }];

export function dispatchSearchTool(store, name, args = {}) {
  if (!store || typeof store !== 'object') throw new TypeError('store is required');
  const query = String(args.query ?? '').trim();
  const limit = clampLimit(args.limit);
  if (name === 'list_topics') {
    return { items: TOPICS.map(t => ({ id: t.id, label: t.label, prompt: t.prompt })), total: TOPICS.length };
  }
  if (name === 'get_topic') {
    const t = topicById(String(args.topicId ?? ''));
    return { item: t ? { id: t.id, label: t.label, brief: t.thesis?.join('\n') ?? t.brief ?? null, followUp: t.followUps?.[0] ?? t.followUp ?? null } : null };
  }
  if (name === 'search_courses') {
    const termFilter = String(args.term ?? '').trim();
    const deptFilter = String(args.department ?? '').trim();
    const curTerm = currentAcademicTerm();
    const found = (store.searchableCourses ?? store.courses ?? [])
      .filter(c => (!termFilter || String(c.term || '').includes(termFilter))
        && (!deptFilter || String(c.department || '').includes(deptFilter))
        && (!args.hasExams || (c.exams || []).some(e => !e.restricted))
        && (!args.hasReviews || (c.reports || []).length > 0))
      .map(c => {
        const s = query ? score([c.id, c.name, c.base, c.department, ...(c.teachers ?? [])].join(' '), query) : 10;
        const termBonus = String(c.term || '').includes(curTerm) ? 1 : 0;
        return { c, score: s, termBonus };
      })
      .filter(x => x.score > 0)
      .sort((a,b) => b.score - a.score || b.termBonus - a.termBonus || String(a.c.name).localeCompare(String(b.c.name), 'ja'));
    return { items: limitRows(found, limit).map(x => courseSummary(x.c, store)), total: found.length, limit, currentTerm: curTerm };
  }
  if (name === 'get_course') return { item: courseSummary(store.byId?.get?.(String(args.courseId ?? '')) ?? (store.courses ?? []).find(c => c.id === String(args.courseId ?? '')), store) };
  if (name === 'search_archives') {
    const found = (store.archiveIndex ?? []).map(a => ({ a, score: score(a.name, query) }))
      .filter(x => x.score > 0).sort((a,b) => b.score - a.score || String(a.a.name).localeCompare(String(b.a.name), 'ja'));
    return { items: limitRows(found, limit).map(x => archiveSummary(x.a)), total: found.length, limit };
  }
  if (name === 'get_archive') {
    const a = (store.archiveIndex ?? []).find(x => x.id === String(args.id ?? ''));
    return { item: a ? archiveSummary(a, true) : null };
  }
  if (name === 'search_records') {
    const courses = args.courseId
      ? [store.byId?.get?.(String(args.courseId)) ?? (store.courses ?? []).find(c => c.id === String(args.courseId))].filter(Boolean)
      : (store.searchableCourses ?? store.courses ?? []);
    const found = new Map();
    for (const c of courses) for (const [field, kind] of [['reports','report'], ['exams','exam/archive'], ['facts','fact']]) {
      const records=field==='exams'&&args.courseId?examCollection(store,c).items:c[field]??[];
      for (const r of records) {
        const hay = [c.id,c.name,r.year,r.teacher,r.instructor,r.sourceTitle,r.title,r.label,r.excerpt,r.summary,r.fullText,r.text,r.archiveCourseName].join(' ');
        const relevance = query ? score(hay, query) : args.courseId ? 1 : 0;
        if (relevance) {
          const sourceCourses=[...new Set((r.sources||[r]).flatMap(x=>x.examCourseIds||[]))];
          const item = { courseId: c.id, courseName: c.name, ...(sourceCourses.length?{relatedCourseIds:sourceCourses}:{}), ...recordSummary(r, kind) };
          const excerptKey = String(r.excerpt ?? r.summary ?? r.fullText ?? r.text ?? '');
          const key = `${kind}|${r.url ?? ''}|${excerptKey}`;
          const prev = found.get(key);
          if (!prev) found.set(key, { item: { ...item, courseIds: [c.id], courseNames: [c.name] }, relevance });
          else {
            if (!prev.item.courseIds.includes(c.id)) prev.item.courseIds.push(c.id);
            if (!prev.item.courseNames.includes(c.name)) prev.item.courseNames.push(c.name);
            prev.relevance = Math.max(prev.relevance, relevance);
          }
        }
      }
    }
    const languages = args.courseId ? new Set(courses.map(courseLanguage).filter(Boolean)) : null;
    for (const r of store.languageRecords ?? []) {
      if (r.kind !== 'official_material' || !isAnswerReadyMaterial(r) || (languages && !languages.has(r.language))) continue;
      const hay = [r.language, LANGUAGE_LABELS[r.language], r.subtype, r.lesson, ...(r.lessons ?? []), r.title, r.summary, r.scope, r.sourceType].join(' ');
      const relevance = query ? score(hay, query) : args.courseId ? 1 : 0;
      if (!relevance) continue;
      const item = languageRecordSummary(r);
      const key = `language_material|${r.url ?? r.id}`;
      const prev = found.get(key);
      if (!prev) found.set(key, { item, relevance });
      else prev.relevance = Math.max(prev.relevance, relevance);
    }
    const rows = [...found.values()].sort((a,b) => b.relevance-a.relevance || String(a.item.courseName).localeCompare(String(b.item.courseName),'ja'));
    return { items: limitRows(rows, limit).map(x => x.item), total: rows.length, limit };
  }
  throw new RangeError(`Unknown search tool: ${String(name)}`);
}
