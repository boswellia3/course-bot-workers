// Per-turn deadline budget manager so chained LLM / DB / search calls never breach LINE's 30s reply window.

export function createDeadline(totalMs = 24000, startedAt = Date.now()) {
  const start = Number(startedAt) || Date.now();
  const limit = Math.max(2000, Number(totalMs) || 24000);
  const end = start + limit;
  return {
    startedAt: start,
    totalMs: limit,
    endAt: end,
    elapsed() {
      return Math.max(0, Date.now() - start);
    },
    left() {
      return Math.max(0, end - Date.now());
    },
    expired(bufferMs = 0) {
      return this.left() <= Math.max(0, Number(bufferMs) || 0);
    },
    has(minMs = 1500) {
      return this.left() >= Math.max(0, Number(minMs) || 0);
    },
    slice(maxMs, reserveMs = 0) {
      const avail = Math.max(0, this.left() - Math.max(0, Number(reserveMs) || 0));
      return Math.max(0, Math.min(Number(maxMs) || avail, avail));
    },
  };
}

export function deadlineTimeout(deadline, fallbackMs, reserveMs = 0, minMs = 1200) {
  if (!deadline || typeof deadline.slice !== 'function') return fallbackMs;
  const s = deadline.slice(fallbackMs, reserveMs);
  return s >= minMs ? s : 0;
}
