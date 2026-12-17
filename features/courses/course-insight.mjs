// On-demand, hash-cached course insights ("AIに考察させる？" -> "AIの考察を見る").
// Uses a fixed, user-independent per-course dossier built from verified DB records
// (syllabus, unit pass rates, exam year x teacher history, student reviews, and shared facts).
import { createHash } from 'node:crypto';
import { examCollection } from '../exams/exam-collection.mjs';
import { groupReports, externalReviewRecords, reviewRows } from './review-collection.mjs';
import { trendFor } from '../exams/trends.mjs';
import { solutionsForCourse } from '../exams/exampage.mjs';
import { cleanTeachers, surname } from './verdict.mjs';
import { geminiToolTurn, MODEL_LEAK_RE, llmMode } from '../chat/semantic.mjs';

// Strictly non-JIS Simplified-Chinese-only characters (verified zero overlap with cp932 Japanese kanji)
export const SIMPLIFIED_ZH_RE = /[现乐单说这为对给让还经过进时实际问题请们发处产应开关动场业长门东车书见贝马鸟鱼龙风飞电脑页级线组织统计论证评试验课]/;
const FORBIDDEN_INSIGHT_RE = /お前|貴様|地雷教員|ハズレ教員/i;

// Sample insight prompt (replace with your own analysis structure).
const INSIGHT_SYSTEM = `与えられた講義データ（シラバス・単位修得率・過去問履歴・レビュー）をもとに、事実と仮説を分けて簡潔に要約してください。
- 与えられたデータにない数値や事実は捏造しない。
- 特定の個人への呼びかけや誹謗中傷、内部モデル名の言及はしない。
- Markdown記号・絵文字・生URLは使わない。`;

function cleanText(s) {
  return String(s || '').replace(/[*#`]/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

function trimSentence(text, maxLen = 920) {
  const s = cleanText(text);
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen);
  const pos = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('\n'));
  return pos >= Math.floor(maxLen * 0.55) ? cut.slice(0, pos + 1).trim() : cut.trim() + '…';
}

export function validateInsight(text) {
  const s = cleanText(text);
  if (s.length < 80) return { ok: false, reason: 'too_short' };
  if (SIMPLIFIED_ZH_RE.test(s)) return { ok: false, reason: 'simplified_chinese' };
  if (FORBIDDEN_INSIGHT_RE.test(s)) return { ok: false, reason: 'forbidden_tone' };
  if (MODEL_LEAK_RE.test(s)) return { ok: false, reason: 'model_leak' };
  return { ok: true, text: trimSentence(s, 920) };
}

function normalizeTeacherRowKey(name) {
  const raw = String(name || '').normalize('NFKC').trim();
  if (!raw || /^(?:不明|未定)$/.test(raw)) return '不明';
  const cleaned = surname(raw).replace(/[\s　]+/g, '');
  return cleaned || '不明';
}

/**
 * Build a strictly fixed, user-independent dossier for one course/group.
 * Returns { courseKey, title, courseId, hasEnoughMaterial, factsHash, hookLine, dossier }.
 */
export function buildCourseFacts(store, course, { now = Date.now(), wikiMeta = null, sharedFacts = [] } = {}) {
  if (!course) return null;
  const g = store.groups?.get?.(course.baseKey) || null;
  const courses = g?.courses?.length ? g.courses : [course];
  const title = g?.title || course.base || course.name;
  const courseKey = course.baseKey || course.id;

  // 1. Official basics & assessment texts across classes (detect discrepancies!)
  const teachers = [...new Set(courses.flatMap(c => cleanTeachers(c.teachers)).filter(Boolean))].slice(0, 12);
  const terms = [...new Set(courses.map(c => c.term).filter(Boolean))];
  const schedules = [...new Set(courses.map(c => c.schedule).filter(Boolean))].slice(0, 6);
  const departments = [...new Set(courses.map(c => c.department).filter(Boolean))].slice(0, 4);
  const langMatch = String(title).match(/\b(E[1-3])\b/) || String(course.name || '').match(/\b(E[1-3])\b/);
  const assessments = [...new Set(courses.map(c => String(c.assessment || '').replace(/\s+/g, ' ').trim()).filter(Boolean))];
  const assessmentDiff = assessments.length > 1;

  // 2. Unit pass rates across years
  const rateSource = courses.find(c => c.unitRates?.length) || courses.find(c => c.unitRate2025 || c.unitRate) || course;
  const rawRates = rateSource.unitRates?.length ? rateSource.unitRates : [rateSource.unitRate2025, rateSource.unitRate].filter(Boolean);
  const unitRates = rawRates
    .filter(r => Number.isFinite(r?.rate) && (r.registered == null || r.registered >= 5))
    .sort((a, b) => Number(b.year || 0) - Number(a.year || 0))
    .slice(0, 6)
    .map(r => ({ year: r.year, registered: r.registered, passed: r.earned ?? r.passed, ratePct: Math.round(r.rate * 1000) / 10 }));

  let rateSwing = null;
  if (unitRates.length >= 2) {
    const newest = unitRates[0];
    const oldest = unitRates[unitRates.length - 1];
    const diff = Math.round((newest.ratePct - oldest.ratePct) * 10) / 10;
    if (Math.abs(diff) >= 6) {
      rateSwing = { fromYear: oldest.year, fromPct: oldest.ratePct, toYear: newest.year, toPct: newest.ratePct, diff };
    }
  }

  // 3. Past exam history (year × teacher) + automatic teacher handoff detection
  const col = examCollection(store, course, { now });
  const openExams = col.items.filter(e => !e.restricted);
  const sols = solutionsForCourse(store, course) || [];
  const solvedCount = sols.length;
  const byYear = new Map();
  const byTeacher = new Map();
  for (const e of openExams) {
    const y = Number(e.year) || 0;
    const t = normalizeTeacherRowKey(e.teacher);
    if (y > 1990) {
      if (!byYear.has(y)) byYear.set(y, new Set());
      if (t !== '不明') byYear.get(y).add(t);
    }
    byTeacher.set(t, (byTeacher.get(t) || 0) + 1);
  }
  const sortedYears = [...byYear.keys()].sort((a, b) => b - a);
  // Detect genuine teacher handoff ONLY for single-class courses (classCount === 1) and recent years (>= 2021).
  // For multi-class courses, per-year exam rows mix different sections, so calling it a course-wide handoff is misleading.
  let teacherHandoff = null;
  if (courses.length === 1 && sortedYears.length >= 2) {
    const latestY = sortedYears[0];
    const latestTeachers = [...byYear.get(latestY)];
    if (latestTeachers.length === 1 && latestY >= 2021) {
      const curT = latestTeachers[0];
      // Find the earliest consecutive year of curT, and the teacher immediately before
      let startY = latestY;
      let prevT = null;
      for (const y of sortedYears) {
        const ts = [...byYear.get(y)];
        if (ts.length === 1 && ts[0] === curT) { startY = y; continue; }
        if (ts.length && !ts.includes(curT)) { prevT = ts[0]; break; }
      }
      if (prevT && prevT !== curT && startY >= 2021) {
        // Distinguish complete handoff (e.g. 伊藤->鈴木) from rotation/return (e.g. 高橋 in 2025 AND 2022/2021).
        const olderYearsOfCur = sortedYears.filter(y => y < startY && byYear.get(y).has(curT));
        const isReturn = olderYearsOfCur.length > 0;
        teacherHandoff = {
          sinceYear: startY,
          fromTeacher: prevT,
          toTeacher: curT,
          isReturn,
          olderYearsOfCur,
          newTeacherExamCount: byTeacher.get(curT) || 0,
          oldTeacherExamCount: byTeacher.get(prevT) || 0,
        };
      }
    }
  }
  const tr = trendFor(title);
  const trendSummary = tr ? String(tr.summary || tr.verdict || tr.body || '').replace(/\s+/g, ' ').trim().slice(0, 320) : null;

  // 4. Verified student reviews & live Wiki (excluding placeholder junk)
  const rawReviews = g ? reviewRows([...groupReports(g), ...externalReviewRecords(g.courses)]) : reviewRows([...(course.reports || []), ...externalReviewRecords([course])]);
  const reviews = rawReviews
    .map(r => ({
      year: r.year || r.postedYear || null,
      teacher: r.teacher || null,
      source: r.campus ? '外部レビュー' : (r.sourceLabel || '学生投稿'),
      text: String(r.summary || r.excerpt || r.fullText || '').replace(/\s+/g, ' ').trim().slice(0, 220),
    }))
    .filter(r => r.text.length >= 8 && !/^テスト$/.test(r.text))
    .slice(0, 6);

  if (wikiMeta?.body) {
    const cleanWiki = String(wikiMeta.body)
      .split('\n')
      .map(l => l.trim())
      .filter(l => l && !/^【みんなのメモ】|^・まだ書き込みはありません|^テスト$/.test(l))
      .join(' ')
      .slice(0, 320);
    if (cleanWiki.length >= 8) {
      reviews.unshift({ year: null, teacher: null, source: 'Wikiみんなの声', text: cleanWiki });
    }
  }

  // 5. Relevant shared knowledge facts
  const knowledge = (Array.isArray(sharedFacts) ? sharedFacts : [])
    .map(f => String(f?.fact || '').trim())
    .filter(Boolean)
    .slice(0, 5);

  const dossier = {
    title,
    lectureNo: course.lectureNo || null,
    numbering: course.numbering || null,
    credits: course.credits || null,
    terms,
    schedules,
    departments,
    languageTier: langMatch ? langMatch[1] : null,
    classCount: courses.length,
    teachers,
    assessment: assessments[0]?.slice(0, 360) || null,
    assessmentDiscrepancy: assessmentDiff ? assessments.slice(0, 2).map(a => a.slice(0, 180)) : null,
    unitRates,
    rateSwing,
    exams: {
      total: openExams.length,
      solvedCount,
      yearRange: sortedYears.length ? `${sortedYears[sortedYears.length - 1]}〜${sortedYears[0]}` : null,
      byTeacher: Object.fromEntries([...byTeacher.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)),
      teacherHandoff,
      trendSummary,
    },
    reviewsCount: reviews.length,
    reviews,
    knowledge,
  };

  const hasEnoughMaterial = Boolean(
    openExams.length > 0 || reviews.length > 0 || (dossier.assessment && dossier.assessment.length >= 15) || unitRates.length > 0
  );

  // Hash ONLY the fixed, user-independent course DB material (exclude knowledge so every user gets the exact same cache key!).
  const { knowledge: _k, ...fixedForHash } = dossier;
  const factsHash = createHash('sha256').update(JSON.stringify(fixedForHash)).digest('hex').slice(0, 16);

  // Pick the sharpest 1-line hook for the bubble / button
  let hookLine = '評価・過去問の整理';
  if (teacherHandoff) {
    hookLine = `${teacherHandoff.sinceYear}年に担当交代（${teacherHandoff.fromTeacher}→${teacherHandoff.toTeacher}）：傾向の違い`;
  } else if (rateSwing) {
    hookLine = `修得率が${rateSwing.fromPct}%→${rateSwing.toPct}%へ変化`;
  } else if (trendSummary) {
    hookLine = `過去問${openExams.length}件の出題傾向と対策`;
  } else if (dossier.assessment && /レポート|報告/.test(dossier.assessment) && !/期末試験|筆記試験/.test(dossier.assessment)) {
    hookLine = 'レポート中心の評価構造と構え方';
  } else if (openExams.length > 0) {
    hookLine = `過去問${openExams.length}件・評価の整理`;
  } else if (unitRates.length > 0) {
    hookLine = `修得率${unitRates[0].ratePct}%・評価方法の整理`;
  }

  return { courseKey, title, courseId: course.id, hasEnoughMaterial, factsHash, hookLine, dossier };
}

/**
 * Deterministic 4-pattern anomaly extractor (0ms, zero hallucination, zero single-course hardcoding).
 * Patterns:
 *   A: Official stat vs verified recent student gap
 *   B: High pass rate + no attendance / recent handoff
 *   C: Steep pass-rate drop (-8pt) or low pass rate (<75%)
 *   D: 0-exam course guidance
 * Returns { flags, lead, pendingAction, isHighGap } (lead is '' when no signal triggers).
 */
const VOICE_GAP_RE = /追試|水増し|一発|ゲタ|げた|5割|五割|半分|落単|落と[すし]|採点.*(?:辛|厳)|(?:辛|厳)し[いく]|鬼|持ち込み.*(?:不可|禁止|制限)|過去問.*(?:違|変わ|別物|効か|出な)|テスト.*(?:難|きつ)|試験.*(?:難|きつ)/;
const BOILERPLATE_REVIEW_RE = /投稿では|複数投稿では|されています|回答です|可能性があります|登録$/;

function extractVerifiedVoiceGap(d) {
  const revs = Array.isArray(d.reviews) ? d.reviews : [];
  if (!revs.length) return null;
  const handoffYear = d.exams?.teacherHandoff?.sinceYear || 0;
  // Use only bundled verified student records (excluding live anonymous Wiki edits) from recent years.
  const verified = revs.filter(r => r.source && !/Wikiみんなの声/.test(r.source) && r.text && Number(r.year) >= 2022);
  let best = null;
  let bestScore = -1;
  for (const r of verified) {
    const y = Number(r.year) || 0;
    if (handoffYear && y < handoffYear) continue; // isolate pre-handoff quotes
    const sents = String(r.text)
      .split(/(?<=[。！？])|(?:\s*\/\s*)/)
      .map(s => s.replace(/^[\s・/／\-]+/, '').replace(/^(?:ただし|しかし|ただ|なお|また)[、,\s]*/, '').replace(/[。]+$/, '').replace(/％/g, '%').trim())
      .filter(s => s.length >= 10 && s.length <= 72 && !BOILERPLATE_REVIEW_RE.test(s));
    for (const s of sents) {
      if (!VOICE_GAP_RE.test(s)) continue;
      let sc = 2;
      if (/追試|水増し|一発|ゲタ|げた|5割|五割|半分/.test(s)) sc += 5;
      if (/持ち込み.*(?:不可|禁止|制限)|過去問.*(?:違|変わ|別物|効か|出な)/.test(s)) sc += 3;
      if (y >= 2025) sc += 3;
      else if (y >= 2024) sc += 2;
      if (sc > bestScore) {
        bestScore = sc;
        best = { text: s, year: y };
      }
    }
  }
  return bestScore >= 3 ? best : null;
}

export function extractCourseAnomalies(factsObj) {
  if (!factsObj?.dossier) return { flags: [], lead: '', pendingAction: null, isHighGap: false };
  const d = factsObj.dossier;
  const flags = [];
  const latestRate = d.unitRates?.[0] || null;
  const assess = String(d.assessment || '');
  const isNoAttendance = Boolean(
    assess && (
      /出席.*(?:含まない|入らない|考慮しない|とらない|点にならない)/.test(assess) ||
      (/(?:期末|定期|筆記)?試験/.test(assess) && !/出席|平常|参加|授業内|演習|小テスト|態度|発言|attendance|participation/i.test(assess))
    )
  );
  const isReportOnly = Boolean(assess && /レポート|報告/.test(assess) && !/(?:期末|定期|中間|筆記)?試験|テスト|exam/i.test(assess));
  const isMultiClass = Number(d.classCount || 1) > 1;
  const teacherSurnames = [...new Set((d.teachers || []).map(t => surname(t)).filter(Boolean))];
  const multiClassTrade = d.exams.total > 0
    ? `担当は${d.classCount}クラスに分かれているが、君は誰のクラス？ 苗字だけ打てばその先生の傾向と過去問を抜く。`
    : `担当は${d.classCount}クラスに分かれているが、君は誰のクラス？ 苗字だけ打てばその先生の評価方法と詳細を抜く。`;
  const multiClassPending = { type: 'pick_teacher', courseId: factsObj.courseId, groupKey: factsObj.courseKey, teachers: teacherSurnames };

  const voiceGap = extractVerifiedVoiceGap(d);
  const ho = d.exams?.teacherHandoff || null;

  // Pattern A: Official stat × verified recent student gap (structured, causal-separated, no raw news-bot quotes)
  if (voiceGap && latestRate) {
    const slot1 = `修得率${latestRate.ratePct}%を見て安心するのは早い。`;
    const slot2 = `実際の学生記録では、${voiceGap.text}とされる。`;
    if (isMultiClass) {
      const text = `${slot1}${slot2}${multiClassTrade}`;
      flags.push({ kind: 'pattern_a_voice_gap', text });
      return { flags, lead: text, pendingAction: multiClassPending, isHighGap: true };
    }
    if (ho) {
      const sepNote = ho.isReturn
        ? `別件として${ho.sinceYear}年から${ho.toTeacher}先生に復帰している。まず${ho.toTeacher}先生の過去分（${ho.olderYearsOfCur?.[0] ? `${ho.olderYearsOfCur[0]}年以前含む` : `${ho.newTeacherExamCount}件`}）から潰す？`
        : `別件として${ho.sinceYear}年に${ho.fromTeacher}→${ho.toTeacher}へ担当交代している。まず${ho.toTeacher}先生の${ho.newTeacherExamCount}件から潰す？`;
      const text = `${slot1}${slot2}${sepNote}`;
      flags.push({ kind: 'pattern_a_voice_gap', text });
      return { flags, lead: text, pendingAction: { type: 'filter_exams', courseId: factsObj.courseId, teacher: ho.toTeacher }, isHighGap: true };
    }
    const text = `${slot1}${slot2}評価方法と詳細、先に確認する？`;
    flags.push({ kind: 'pattern_a_voice_gap', text });
    return { flags, lead: text, pendingAction: { type: 'full_view', courseId: factsObj.courseId }, isHighGap: true };
  }

  // Pattern B: High pass rate x no attendance and/or recent teacher handoff
  if (latestRate && latestRate.ratePct >= 80 && isNoAttendance && (ho || d.exams.total > 0)) {
    const failPct = Math.max(1, Math.round(100 - latestRate.ratePct));
    const slot1 = `修得率は${latestRate.ratePct}%だが、出席点がないため試験本番の比重が大きい。`;
    const slot2Base = `残り${failPct}%の落単リスクを本番でカバーする前提になる。`;
    if (ho) {
      const hoClause = ho.isReturn
        ? `また${ho.sinceYear}年から${ho.toTeacher}先生に復帰している。`
        : `また${ho.sinceYear}年に${ho.fromTeacher}→${ho.toTeacher}へ担当交代しており、${ho.sinceYear - 1}年以前の${ho.oldTeacherExamCount}件とは傾向が異なる可能性がある。`;
      const trade = ho.isReturn
        ? `まず${ho.toTeacher}先生の過去分（${ho.olderYearsOfCur?.[0] ? `${ho.olderYearsOfCur[0]}年以前含む` : `${ho.newTeacherExamCount}件`}）から確認する？`
        : `まず${ho.toTeacher}先生の直近${ho.newTeacherExamCount}件から確認する？`;
      const text = `${slot1}${slot2Base}${hoClause}${trade}`;
      flags.push({ kind: 'pattern_b_handoff_trap', text });
      return { flags, lead: text, pendingAction: { type: 'filter_exams', courseId: factsObj.courseId, teacher: ho.toTeacher }, isHighGap: true };
    }
    if (isMultiClass) {
      const text = `${slot1}${slot2Base}${multiClassTrade}`;
      flags.push({ kind: 'pattern_b_no_att_trap', text });
      return { flags, lead: text, pendingAction: multiClassPending, isHighGap: false };
    }
    const text = `${slot1}${slot2Base}まず過去問一覧から確認する？`;
    flags.push({ kind: 'pattern_b_no_att_trap', text });
    return { flags, lead: text, pendingAction: { type: 'exams_list', courseId: factsObj.courseId }, isHighGap: false };
  }

  // Pattern B2: Recent single-class teacher handoff/return
  if (ho) {
    const rateNote = latestRate ? `（修得率${latestRate.ratePct}%）` : '';
    if (ho.isReturn) {
      const olderTag = ho.olderYearsOfCur?.[0] ? `${ho.olderYearsOfCur[0]}年以前含む` : `${ho.newTeacherExamCount}件`;
      const text = `${ho.sinceYear}年から${ho.toTeacher}先生に復帰している${rateNote}。まず${ho.toTeacher}先生の過去分（${olderTag}）から確認する？`;
      flags.push({ kind: 'pattern_b_return', text });
      return { flags, lead: text, pendingAction: { type: 'filter_exams', courseId: factsObj.courseId, teacher: ho.toTeacher }, isHighGap: false };
    }
    const text = `${ho.sinceYear}年に${ho.fromTeacher}→${ho.toTeacher}へ担当交代している${rateNote}。${ho.sinceYear - 1}年以前の${ho.oldTeacherExamCount}件は傾向が違う可能性が高いため、まず${ho.toTeacher}先生の${ho.newTeacherExamCount}件から確認する？`;
    flags.push({ kind: 'pattern_b_handoff', text });
    return { flags, lead: text, pendingAction: { type: 'filter_exams', courseId: factsObj.courseId, teacher: ho.toTeacher }, isHighGap: false };
  }

  // Pattern C: Pass-rate drop (-8pt or more) or low pass rate (<75%)
  if (d.rateSwing && d.rateSwing.diff <= -8) {
    const drop = Math.abs(d.rateSwing.diff);
    const slot1 = isReportOnly
      ? '試験なし・レポート中心だが、修得率の変化には注意が必要。'
      : `修得率は${d.rateSwing.fromYear}年の${d.rateSwing.fromPct}%から${d.rateSwing.toYear}年の${d.rateSwing.toPct}%へ${drop}pt低下している。`;
    const slot2 = isReportOnly
      ? `修得率は${d.rateSwing.fromYear}年の${d.rateSwing.fromPct}%から${d.rateSwing.toYear}年の${d.rateSwing.toPct}%へ${drop}pt下がっている。`
      : '評価基準の変化に注意しておきたい水準。';
    const trade = isMultiClass ? multiClassTrade : '評価基準と詳細、先に確認する？';
    const text = `${slot1}${slot2}${trade}`;
    flags.push({ kind: 'pattern_c_rate_drop', text });
    return { flags, lead: text, pendingAction: isMultiClass ? multiClassPending : { type: 'full_view', courseId: factsObj.courseId }, isHighGap: true };
  }
  if (latestRate && latestRate.ratePct < 75) {
    const text = `公式の修得率が${latestRate.ratePct}%と低め（${latestRate.year}年度）。${isMultiClass ? multiClassTrade : '評価方法と詳細、先に確認する？'}`;
    flags.push({ kind: 'pattern_c_low_rate', text });
    return { flags, lead: text, pendingAction: isMultiClass ? multiClassPending : { type: 'full_view', courseId: factsObj.courseId }, isHighGap: false };
  }

  // Pattern D: 0-exam guidance
  if (d.exams.total === 0 && (assess.length >= 12 || latestRate)) {
    const rateNote = latestRate ? `（修得率${latestRate.ratePct}%）` : '';
    const text = `過去問は未収録${rateNote}。評価方法と公式データだけ先に確認する？`;
    flags.push({ kind: 'pattern_d_zero_exam', text });
    return { flags, lead: text, pendingAction: { type: 'full_view', courseId: factsObj.courseId }, isHighGap: false };
  }

  return { flags: [], lead: '', pendingAction: null, isHighGap: false };
}

/**
 * Generate a structured course insight using configured LLM fallback tiers.
 */
export async function generateCourseInsight(factsObj, { deadline = null, fetchImpl = fetch, turn = null, maxMs = 22000 } = {}) {
  if (!factsObj?.hasEnoughMaterial) return { status: 'insufficient_material' };
  if (llmMode() === 'off' && !turn) return { status: 'unavailable', reason: 'llm_off' };

  const started = Date.now();
  const chain = [
    { model: process.env.LLM_FRONTIER_MODEL || 'gemini-2.5-pro', cap: 11500, think: 128, out: 1800 },
    { model: process.env.LLM_MID_MODEL || 'gemini-2.5-flash', cap: 7000, think: 128, out: 1600 },
    { model: process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite', cap: 4500, think: null, out: 1200 },
  ];

  const payload = `[対象講義] ${factsObj.title}\n\n[データベース情報]\n${JSON.stringify(factsObj.dossier)}\n\n上のデータのみを根拠に、評価方法・修得率・過去問・レビューの要点を簡潔に整理してください。`;
  const trace = [];

  for (const step of chain) {
    const left = Math.min(maxMs - (Date.now() - started), deadline ? deadline.slice(maxMs, 1500) : maxMs);
    if (left < 2000) break;
    const t0 = Date.now();
    const w = await (turn || geminiToolTurn)({
      contents: [{ role: 'user', parts: [{ text: payload }] }],
      system: INSIGHT_SYSTEM,
      timeoutMs: Math.min(step.cap, left),
      fetchImpl,
      maxOutputTokens: step.out,
      thinkingBudget: step.think,
      model: step.model,
    });
    trace.push(`${step.model.replace(/^gemini-/, '')}:${w?.status === 'ok' ? 'ok' : w?.reason || 'x'}:${Date.now() - t0}`);
    if (w?.status !== 'ok' || !Array.isArray(w.candidate?.parts)) continue;
    const raw = w.candidate.parts
      .filter(p => p.thought !== true && !p.functionCall)
      .map(p => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();
    const checked = validateInsight(raw);
    if (checked.ok) {
      return {
        status: 'ok',
        text: checked.text,
        model: w.model || step.model,
        factsHash: factsObj.factsHash,
        hookLine: factsObj.hookLine,
        trace,
      };
    }
    trace.push(`reject:${checked.reason}`);
  }
  return { status: 'unavailable', reason: 'no_top_model', trace };
}
