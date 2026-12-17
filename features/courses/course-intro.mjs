// Generates concise per-course introductions cached in D1 ai_briefs per (course, facts hash).
// Curated introductions (curated-briefs.mjs) take precedence when present; when the model is unavailable,
// the router falls back to deterministic extractCourseAnomalies().
import { geminiKeys } from '../../platform/llm/keys.mjs';
import { generateContent, replyText } from '../../platform/llm/gemini.mjs';
import { MODEL_LEAK_RE, llmMode } from '../chat/semantic.mjs';
import { SIMPLIFIED_ZH_RE } from './course-insight.mjs';

// Sample course intro prompt (replace with your own analysis prompt).
export const INTRO_PROMPT = "与えられた講義データJSONから、科目ごとの短い紹介文（シラバス評価・単位修得率・過去問件数・学生の声の要点）を日本語テキストで生成してください。データに無い情報は捏造せず、見出し「## 科目名」と本文だけを出力してください。";
export const INTRO_MODEL = () => process.env.LLM_INTRO_MODEL || process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite';
export const AI_NOTE = '[ AI 生成の文章であり、間違えることがあります。]';

// Serializes the course dossier fields for introduction generation.
export function introInput(factsObj) {
  const d = factsObj?.dossier;
  if (!d) return null;
  return {
    course_key: factsObj.courseKey,
    facts_hash: factsObj.factsHash,
    course_name: d.title,
    class_count: d.classCount,
    teachers: d.teachers,
    terms: d.terms,
    departments: d.departments,
    exam_total: d.exams.total,
    exam_solved: d.exams.solvedCount,
    exam_years: d.exams.yearRange,
    exam_by_teacher: d.exams.byTeacher,
    teacher_handoff: d.exams.teacherHandoff,
    exam_trend: d.exams.trendSummary ? { summary: d.exams.trendSummary } : null,
    pass_rates: d.unitRates.map(r => ({ year: r.year, registered: r.registered, rate_pct: r.ratePct })),
    syllabus_eval: d.assessmentDiscrepancy || (d.assessment ? [d.assessment] : []),
    deduped_voices: d.reviews,
  };
}

// "## 科目名" heading and "---" separators are dropped; the body paragraphs are kept as they are.
export function cleanIntro(raw) {
  const s = String(raw || '').replace(/\r/g, '')
    .split('\n').filter(l => !/^\s*#{1,6}\s/.test(l) && !/^\s*-{3,}\s*$/.test(l)).join('\n')
    .replace(/[*`]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length < 80 || s.length > 1200) return null;
  if (SIMPLIFIED_ZH_RE.test(s) || MODEL_LEAK_RE.test(s)) return null;
  if (/[A-Za-z]+_[A-Za-z0-9_]+/.test(s)) return null; // a raw input field name (exam_total etc.) leaked into the text
  return s;
}

export async function generateCourseIntro(factsObj, { fetchImpl = fetch, timeoutMs = 12000, deadline = null } = {}) {
  if (llmMode() === 'off') return { status: 'unavailable', reason: 'llm_off' };
  const input = introInput(factsObj);
  if (!input) return { status: 'unavailable', reason: 'no_facts' };
  const keys = geminiKeys();
  if (!keys.length) return { status: 'unavailable', reason: 'no_key' };
  const model = INTRO_MODEL();
  const user = `${INTRO_PROMPT}\n${JSON.stringify([input], null, 1)}\n\nツールは使わず、与えられたJSONの内容だけに基づいて日本語で書いてください。JSONのキー名はそのまま書かないでください。`;
  const started = Date.now();
  for (const key of keys) {
    const left = deadline ? deadline.slice(timeoutMs, 1500) : timeoutMs - (Date.now() - started);
    if (left < 1500) return { status: 'unavailable', reason: 'timeout' };
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), left);
    try {
      const r = await generateContent({ fetchImpl, model, key, signal: ctl.signal,
        body: { contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { temperature: 0.6, maxOutputTokens: 1500 } },
      });
      if (r.status === 429) continue;
      if (!r.ok) return { status: 'unavailable', reason: `http_${r.status}` };
      const j = await r.json();
      const text = cleanIntro(replyText(j));
      if (!text) return { status: 'unavailable', reason: 'shape' };
      return { status: 'ok', text, model, ms: Date.now() - started };
    } catch (e) {
      return { status: 'unavailable', reason: e.name === 'AbortError' ? 'timeout' : 'error' };
    } finally { clearTimeout(timer); }
  }
  return { status: 'unavailable', reason: 'http_429' };
}
