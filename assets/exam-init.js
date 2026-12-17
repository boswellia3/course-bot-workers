// Exam page behaviour, as an external file (the host CSP forbids inline scripts):
// typesets $...$ with KaTeX, and switches the three ways to work through a paper —
//   one  (1問ずつ): one problem per screen, a pager at the bottom, tabs jump between screens;
//   exam (本番):    every problem, answers hidden until 「答え合わせ」, a clock against the 目安 time;
//   list (一覧):    everything on one page, the 「答えをすべて開く」 toolbar.
// The choice is remembered on this device (localStorage, best effort); ?mode=one|exam|list overrides it.
document.addEventListener('DOMContentLoaded', function () {
  if (typeof renderMathInElement === 'function') {
    renderMathInElement(document.body, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false },
        { left: '\\[', right: '\\]', display: true }
      ],
      throwOnError: false
    });
  }
  var body = document.body;
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var KEY = 'bot-exam-mode';
  var store = {
    get: function () { try { return localStorage.getItem(KEY); } catch (e) { return null; } },
    set: function (v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  };
  var pages = $$('.page');
  var problems = $$('.page.problem');
  var modesEl = $('.modes'), toolbar = $('.toolbar'), exambar = $('.exambar'), checkall = $('.checkall'), pager = $('.pager');
  var mode = null, cur = null;
  var links = $$('.tabs a[data-target]');

  // ---- 1問ずつ: which screen is showing ----
  var pageOf = function (id) {
    var el = id && document.getElementById(id);
    while (el && !(el.classList && el.classList.contains('page'))) el = el.parentNode;
    return el || null;
  };
  function show(page, opts) {
    if (!page) page = problems[0] || pages[0];
    cur = page;
    pages.forEach(function (p) { p.classList.toggle('cur', p === page); });
    var i = pages.indexOf(page);
    var label = page.getAttribute('data-label') || '';
    var n = problems.indexOf(page);
    pager.querySelector('.pos').textContent = n >= 0 ? label + '　' + (n + 1) + ' / ' + problems.length : label;
    pager.querySelector('[data-act=prev]').disabled = i <= 0;
    pager.querySelector('[data-act=next]').disabled = i >= pages.length - 1;
    markTab(page.id);
    if (!opts || !opts.keepScroll) window.scrollTo(0, 0);
    if (history.replaceState && page.id) history.replaceState(null, '', '#' + (opts && opts.hash || page.id));
  }

  // ---- 本番: clock and 答え合わせ ----
  var started = 0, elapsed = 0, tick = null;
  var clock = exambar && exambar.querySelector('.clock');
  var fmt = function (ms) { var s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };
  function timer(run) {
    var btn = exambar.querySelector('[data-act=timer]');
    if (run && !tick) { started = Date.now(); tick = setInterval(function () { clock.textContent = fmt(elapsed + Date.now() - started); }, 1000); btn.textContent = '一時停止'; }
    else if (!run && tick) { clearInterval(tick); tick = null; elapsed += Date.now() - started; btn.textContent = '再開'; }
  }
  var problemOf = function (el) { while (el && !(el.classList && el.classList.contains('problem'))) el = el.parentNode; return el; };
  var checkStep = 0;
  function check() {
    // One press opens every answer (hints and solutions stay where they are, each can be opened on its own).
    // 本番 is solved without hints, so its 答え合わせ asks the same confirmation once for the whole paper (not per problem).
    if (!window.confirm('この解答は学習の補助として置いています。自分で解き終えましたか？\n（OK で答え合わせ）')) return;
    timer(false);
    problems.forEach(function (pr) { pr.setAttribute('data-answer-ok', '1'); });
    checkStep = 1; body.classList.add('checked');
    $$('details.r-ans').forEach(function (d) { d.open = true; });
    var first = problems[0];
    if (first) first.scrollIntoView({ block: 'start' });
  }

  // ---- switching ----
  function setMode(m, opts) {
    if (['one', 'exam', 'list'].indexOf(m) < 0) m = 'one';
    mode = m;
    body.classList.remove('mode-one', 'mode-exam', 'mode-list');
    body.classList.add('mode-' + m);
    $$('.modes button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mode') === m); b.setAttribute('aria-pressed', b.getAttribute('data-mode') === m); });
    if (toolbar) toolbar.hidden = m !== 'list';
    if (exambar) exambar.hidden = m !== 'exam';
    if (checkall) checkall.hidden = m !== 'exam';
    pager.hidden = m !== 'one';
    if (m === 'exam') { body.classList.remove('checked', 'hinting'); checkStep = 0; $$('[data-act=check]').forEach(function (b) { b.textContent = b.closest('.checkall') ? '答え合わせをする' : '答え合わせ'; }); $$('main details').forEach(function (d) { d.open = false; }); }
    else timer(false);
    if (m === 'one') {
      var h = (location.hash || '').slice(1);
      show(pageOf(h) || problems[0], { keepScroll: true, hash: h && pageOf(h) ? h : null });
      if (h && document.getElementById(h) && pageOf(h) !== document.getElementById(h)) document.getElementById(h).scrollIntoView({ block: 'start' });
    } else {
      pages.forEach(function (p) { p.classList.remove('cur'); });
    }
    if (!opts || !opts.initial) store.set(m);
  }

  if (modesEl) {
    modesEl.hidden = false;
    modesEl.addEventListener('click', function (e) {
      var m = e.target && e.target.getAttribute('data-mode');
      if (m && m !== mode) { setMode(m); if (m !== 'one') window.scrollTo(0, 0); }
    });
  }
  document.addEventListener('click', function (e) {
    var t = e.target;
    var act = t && t.getAttribute && t.getAttribute('data-act');
    if (act === 'hints' || act === 'answers' || act === 'close') {
      var sel = act === 'hints' ? 'details.hint' : act === 'answers' ? 'details.r-ans' : 'main details';
      $$(sel).forEach(function (d) { d.open = act !== 'close'; });
      return;
    }
    if (act === 'timer') { timer(!tick); return; }
    if (act === 'check') { check(); return; }
    if (act === 'prev' || act === 'next') { var i = pages.indexOf(cur) + (act === 'next' ? 1 : -1); if (pages[i]) show(pages[i]); return; }
    // In 1問ずつ, an in-page link (tabs, ← 問1 / 問2 →) turns to the screen holding its target.
    if (mode === 'one') {
      var a = t && t.closest && t.closest('a[href^="#"]');
      if (a) {
        var id = a.getAttribute('href').slice(1), pg = pageOf(id);
        if (pg) { e.preventDefault(); show(pg, { hash: id }); if (pg.id !== id) document.getElementById(id).scrollIntoView({ block: 'start' }); }
      }
    }
  });
  document.addEventListener('keydown', function (e) {
    if (mode !== 'one' || e.target.closest('input, textarea, button, summary')) return;
    if (e.key === 'ArrowRight') { var i = pages.indexOf(cur) + 1; if (pages[i]) show(pages[i]); }
    if (e.key === 'ArrowLeft') { var j = pages.indexOf(cur) - 1; if (pages[j]) show(pages[j]); }
  });

  var asked = (location.search.match(/[?&]mode=(one|exam|list)/) || [])[1];
  setMode(asked || store.get() || 'one', { initial: !asked });

  // ---- tab highlight: the screen in 1問ずつ, the section in view otherwise ----
  function markTab(id) {
    var best = null;
    links.forEach(function (a) { var on = a.getAttribute('data-target') === id || (pageOf(a.getAttribute('data-target')) && pageOf(a.getAttribute('data-target')).id === id); a.classList.toggle('on', on); if (on && !best) best = a; });
    var bar = best && best.parentNode.parentNode;
    if (bar && bar.scrollTo) bar.scrollTo({ left: best.offsetLeft - 40, behavior: 'smooth' });
  }
  if (!links.length || !('IntersectionObserver' in window)) return;
  var visible = {};
  var io = new IntersectionObserver(function (entries) {
    if (mode === 'one') return;
    entries.forEach(function (en) { visible[en.target.id] = en.isIntersecting; });
    var first = null;
    links.forEach(function (a) { var id = a.getAttribute('data-target'); if (visible[id] && !first) first = id; });
    if (first) markTab(first);
  }, { rootMargin: '-100px 0px -55% 0px' });
  links.forEach(function (a) { var el = document.getElementById(a.getAttribute('data-target')); if (el) io.observe(el); });
  var CONFIRM = 'この解答は学習の補助として置いています。ヒントと方針で考えましたか？\n（OK で答えを見る）';
  var hintOpened = function (pr) { var h = pr && pr.querySelector('details.hint'); return !h || h.open || (pr.getAttribute('data-hint-seen') === '1'); };
  $$('details.hint').forEach(function (h) { h.addEventListener('toggle', function () { if (h.open) { var pr = problemOf(h); if (pr) pr.setAttribute('data-hint-seen', '1'); } }); });
  $$('details.r-ans, details.r-sol').forEach(function (d) {
    d.addEventListener('toggle', function () {
      if (!d.open) return;
      var pr = problemOf(d);
      if (!pr || pr.getAttribute('data-answer-ok') === '1') return;
      if (!hintOpened(pr)) { d.open = false; var h = pr.querySelector('details.hint'); if (h) { h.open = true; h.scrollIntoView({ block: 'nearest' }); } return; }
      if (window.confirm(CONFIRM)) { pr.setAttribute('data-answer-ok', '1'); } else { d.open = false; }
    });
  });
});
