// 過去問 over the chat (LIFF): the behaviour of features/exams/liffexam.mjs's pages. Data comes from the JSON block.
//   exams: count up, the year cards fan out; a solved year lifts and opens its paper
//   exam:  problem tabs; each problem opens 問題 → ヒント → 答え in place (the answer only after the hint)
(function () {
  var D = JSON.parse(document.getElementById('data').textContent);
  var app = document.getElementById('app');
  var BASE = '/bot/c/search/';
  if (D.liff && window.liff) window.liff.init({ liffId: D.liff }).catch(function () {});
  if (D.view === 'shell') return;   // the SDK moves on to the page named in liff.state

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function later(ms, f) { return setTimeout(f, ms); }
  function rise(e, ms) { e.classList.add('rise'); later(ms || 30, function () { e.classList.add('in'); }); return e; }
  function math(node) {
    if (window.renderMathInElement) window.renderMathInElement(node, { delimiters: [
      { left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false },
      { left: '\\(', right: '\\)', display: false }, { left: '\\[', right: '\\]', display: true }], throwOnError: false });
  }
  function countUp(node, to, ms) {
    var t0 = performance.now();
    (function f(t) { var k = Math.min(1, (t - t0) / ms); node.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); })(t0);
  }

  // ---- exams: the year fan ----
  if (D.view === 'exams') {
    var solved = D.papers.filter(function (p) { return p.solved; }).length;
    app.appendChild(rise(el('div', 'lbl', '過去問'), 0));
    app.appendChild(rise(el('h1', '', D.title), 80));
    var cnt = el('div', 'count'); var b = el('b', '', '0'); cnt.appendChild(b); cnt.appendChild(el('span', 'sub', '件・AI解答あり ' + solved + '件'));
    app.appendChild(rise(cnt, 160)); countUp(b, D.papers.length, 900);
    var fan = el('div', 'fan'); app.appendChild(fan);
    var shown = D.papers.filter(function (p) { return p.solved; }).slice(0, 8), n = shown.length;   // the fan: up to 8 solved papers
    shown.forEach(function (p, i) {
      var c = el('div', 'yc' + (p.solved ? '' : ' unsolved'));
      c.appendChild(el('b', '', p.year || '—')); if (p.teacher) c.appendChild(el('small', '', p.teacher)); c.appendChild(el('i', '', p.solved ? 'AI解答' : '原本のみ'));
      c.style.setProperty('--a', ((i - (n - 1) / 2) * Math.min(10, 56 / Math.max(1, n - 1))).toFixed(1) + 'deg');
      c.style.transitionDelay = (0.25 + i * 0.05) + 's';
      c.onclick = function () { open(p, c); };
      fan.appendChild(c); later(60, function () { c.classList.add('open'); });
    });
    var rows = el('div', 'rows'); app.appendChild(rise(rows, 900));
    D.papers.forEach(function (p) {
      var r = el(p.restricted ? 'div' : 'a', 'row' + (p.solved || p.providedNote && !p.restricted ? '' : ' unsolved'));
      if (!p.restricted) { r.href = p.solved ? BASE + p.href : p.url; if (!p.solved) { r.target = '_blank'; r.rel = 'noopener'; } }
      r.appendChild(el('b', '', p.year || '—')); r.appendChild(el('span', '', p.label));
      var kind = p.providedNote ? (p.recordKind === 'exam_scope_note' ? '出題範囲メモ' : '提供された出題情報') : p.solved ? '問題→ヒント→答え' : '原本';
      r.appendChild(el('em', '', p.restricted ? '資料なし' : p.providedNote ? '提供メモを開く' : kind));
      rows.appendChild(r);
      if (p.providedNote) rows.appendChild(el('p', 'note', p.restricted ? p.copyrightNotice : kind + '。' + (p.attributionNote || '')));
    });
    app.appendChild(el('p', 'note', 'AI解答は参考程度。ヒントも答えも、どちらからでも開ける。'));
    function open(p, c) {
      if (!p.solved) { if (p.url) window.open(p.url, '_blank'); return; }
      c.style.transitionDelay = '0s'; fan.classList.add('picking'); c.classList.add('pick');
      later(450, function () { location.href = BASE + p.href; });
    }
    return;
  }

  // ---- exam: 問題 → ヒント → 答え ----
  var state = {};   // problem id → 0 問題, 1 ヒント, 2 答え
  app.appendChild(rise(el('div', 'lbl', (D.year ? D.year + '年' : '') + (D.teacher ? '　' + D.teacher : '')), 0));
  app.appendChild(rise(el('h1', '', D.title || '過去問'), 60));
  var tabs = el('div', 'tabs'); app.appendChild(rise(tabs, 120));
  var holder = el('div'); app.appendChild(holder);
  app.appendChild(el('p', 'note', D.note));
  D.problems.forEach(function (p, i) {
    var t = el('button', 'tab', p.label); t.type = 'button'; t.dataset.id = p.id;
    t.onclick = function () { show(i); }; tabs.appendChild(t);
  });
  function show(i) {
    var p = D.problems[i], s = state[p.id] || 0;
    Array.prototype.forEach.call(tabs.children, function (t, j) { t.classList.toggle('on', j === i); t.classList.toggle('done', (state[D.problems[j].id] || 0) >= 2); });
    holder.textContent = '';
    var card = rise(el('section', 'card'), 20); holder.appendChild(card);
    var steps = el('div', 'steps'); var names = ['問題', 'ヒント', '答え'];
    names.forEach(function (n, k) { if (k) steps.appendChild(el('i', '', '→')); steps.appendChild(el('span', k === s ? 'on' : '', n)); });
    card.appendChild(steps);
    var meta = [p.stars ? '★'.repeat(p.stars) + '☆'.repeat(Math.max(0, 3 - p.stars)) : '', p.minutes ? '目安' + p.minutes + '分' : ''].filter(Boolean).join('　');
    if (meta) card.appendChild(el('div', 'meta', meta));
    var stmt = el('div', 'stmt'); stmt.appendChild(el('div', '', p.statement));
    p.parts.forEach(function (x) { var r = el('div', 'part'); r.appendChild(el('b', '', x.label)); r.appendChild(el('div', '', x.statement)); stmt.appendChild(r); });
    card.appendChild(stmt);
    var hint = el('div', 'panel'), ans = el('div', 'panel');
    var hb = el('div', 'hint'); hb.appendChild(el('div', 'k', 'ヒント（方針）'));
    (p.hint.length ? p.hint : ['この問題には、ヒントとして出せる方針がない。']).forEach(function (l) { hb.appendChild(el('div', '', l)); });
    hint.appendChild(hb);
    var ab = el('div', 'ans'); ab.appendChild(el('div', 'k', '答え'));
    if (p.final.length) p.final.forEach(function (kv) { var r = el('div', 'r'); r.appendChild(el('span', '', kv[0])); r.appendChild(el('b', '', kv[1])); ab.appendChild(r); });
    else ab.appendChild(el('div', '', '記述・証明の問題。答えは解説の中にある。'));
    ans.appendChild(ab);
    card.appendChild(hint); card.appendChild(ans);
    var btns = el('div', 'btns'); card.appendChild(btns);
    function step(to) {
      state[p.id] = Math.max(state[p.id] || 0, to);
      Array.prototype.forEach.call(steps.querySelectorAll('span'), function (x, k) { x.classList.toggle('on', k === to); });
      if (to >= 1) hint.classList.add('in');
      if (to >= 2) { ans.classList.add('in'); tabs.children[i].classList.add('done'); }
      buttons(to);
    }
    function buttons(to) {
      btns.textContent = '';
      if (to === 0) { var h = el('button', 'btn', 'ヒント'); h.type = 'button'; h.onclick = function () { step(1); }; btns.appendChild(h); var a0 = el('button', 'btn', '答え'); a0.type = 'button'; a0.onclick = function () { step(2); }; btns.appendChild(a0); }
      if (to === 1) { var a = el('button', 'btn', '答え'); a.type = 'button'; a.onclick = function () { step(2); }; btns.appendChild(a); }
      if (to === 2) {
        var f = el('a', 'btn ghost', '解説を全文で見る ↗'); f.href = p.full; btns.appendChild(f);
        if (i + 1 < D.problems.length) { var nx = el('button', 'btn', '次の問題'); nx.type = 'button'; nx.onclick = function () { show(i + 1); window.scrollTo(0, 0); }; btns.appendChild(nx); }
      }
    }
    math(card);
    if (s) step(s); else buttons(0);
  }
  var want = (location.hash.match(/^#p(.+)$/) || [])[1];
  var start = Math.max(0, D.problems.findIndex(function (p) { return p.id === decodeURIComponent(want || ''); }));
  show(start);
})();
