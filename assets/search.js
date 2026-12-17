// 講義を探す（点で絞り込む）: the page's behaviour. Data comes from the JSON block (features/courses/searchpage.mjs): course titles,
// colour groups, and one bitset per condition. Tapping chips or typing fades the dots that drop out; at LIST_AT or fewer
// the rest are listed, each a tap from the LINE chat.
(function () {
  var KIND_COLORS = ['#5DCAA5', '#AFA9EC', '#F0997B', '#B4B2A9'];
  var DOT = 3, GAP = 1, FADED = 0.08, MS = 450, LIST_AT = 40;
  var D = JSON.parse(document.getElementById('data').textContent);
  var items = D.items, n = items.length;
  var bits = D.bits.map(function (b) { var s = atob(b), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; });
  var has = function (c, i) { return (bits[c][i >> 3] >> (i & 7)) & 1; };
  var on = [], query = '';
  var norm = function (s) { return String(s || '').normalize('NFKC').toLowerCase().replace(/[\s・（）()　]/g, ''); };
  var keys = items.map(function (it) { return norm(it[0]); });

  // ---- the dots ----
  var cv = document.getElementById('field'), ctx = cv.getContext('2d');
  var alpha = new Float32Array(n).fill(1), target = new Float32Array(n).fill(1), start = new Float32Array(n).fill(1);
  var cols = 1, t0 = 0, anim = false, few = false;   // few: LIST_AT or fewer left, so the survivors are drawn larger
  function layout() {
    var w = cv.clientWidth, dpr = window.devicePixelRatio || 1;
    cols = Math.max(20, Math.floor((w + GAP) / (DOT + GAP)));
    var rows = Math.ceil(n / cols), h = rows * (DOT + GAP);
    cv.style.height = h + 'px'; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
  }
  function draw() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (var i = 0; i < n; i++) {
      ctx.globalAlpha = alpha[i]; ctx.fillStyle = KIND_COLORS[items[i][1]];
      var x = (i % cols) * (DOT + GAP), y = Math.floor(i / cols) * (DOT + GAP);
      var r = few && target[i] === 1 ? DOT / 2 + 2.5 * alpha[i] : DOT / 2;
      ctx.beginPath(); ctx.arc(x + DOT / 2, y + DOT / 2, r, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function frame(t) {
    var k = Math.min(1, (t - t0) / MS), e = 1 - Math.pow(1 - k, 3);
    for (var i = 0; i < n; i++) alpha[i] = start[i] + (target[i] - start[i]) * e;
    draw(); if (k < 1) requestAnimationFrame(frame); else anim = false;
  }
  function fadeTo(keep) {
    for (var i = 0; i < n; i++) { start[i] = alpha[i]; target[i] = keep[i] ? 1 : FADED; }
    t0 = performance.now(); if (!anim) { anim = true; requestAnimationFrame(frame); }
  }

  // ---- narrowing ----
  function passes(i) {
    for (var j = 0; j < on.length; j++) if (!has(on[j], i)) return false;
    return !query || keys[i].indexOf(query) >= 0;
  }
  function update() {
    var keep = new Uint8Array(n), left = [];
    for (var i = 0; i < n; i++) if (passes(i)) { keep[i] = 1; left.push(i); }
    document.getElementById('n').textContent = left.length.toLocaleString();
    few = left.length <= LIST_AT && (on.length > 0 || !!query);
    fadeTo(keep); list(left); chips();
  }
  // How many would be left if this condition were added (shown faint when it would leave none).
  function countWith(c) { var k = 0; for (var i = 0; i < n; i++) if (has(c, i) && passes(i)) k++; return k; }

  // ---- chips ----
  var byLabel = {}; D.conds.forEach(function (c, i) { byLabel[c.label] = i; });
  function chip(i) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = D.conds[i].label; b.dataset.c = i;
    b.onclick = function () { var p = on.indexOf(i); if (p >= 0) on.splice(p, 1); else on.push(i); update(); };
    return b;
  }
  var chipBox = document.getElementById('chips'), moreBox = document.getElementById('moreBox');
  D.common.forEach(function (l) { if (byLabel[l] != null) chipBox.appendChild(chip(byLabel[l])); });
  var groups = {}; D.conds.forEach(function (c, i) { if (D.common.indexOf(c.label) < 0) (groups[c.group] = groups[c.group] || []).push(i); });
  Object.keys(groups).forEach(function (g) {
    var h = document.createElement('h3'); h.textContent = g; moreBox.appendChild(h);
    var box = document.createElement('div'); box.className = 'grp'; groups[g].forEach(function (i) { box.appendChild(chip(i)); }); moreBox.appendChild(box);
  });
  function chips() {
    Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (b) {
      var c = +b.dataset.c, isOn = on.indexOf(c) >= 0; b.classList.toggle('on', isOn);
      b.classList.toggle('zero', !isOn && countWith(c) === 0);
    });
  }
  document.getElementById('more').onclick = function () { moreBox.hidden = !moreBox.hidden; this.textContent = moreBox.hidden ? '条件をもっと' : '条件をしまう'; };
  document.getElementById('clear').onclick = function () { on = []; query = ''; document.getElementById('q').value = ''; update(); };
  var timer = null;
  document.getElementById('q').addEventListener('input', function () { var v = this.value; clearTimeout(timer); timer = setTimeout(function () { query = norm(v); update(); }, 150); });

  // ---- the few that are left ----
  var listBox = document.getElementById('list');
  function list(left) {
    listBox.textContent = '';
    if (!left.length) { var p = document.createElement('h3'); p.textContent = '当てはまる講義がない。条件を一つ外してみて。'; listBox.appendChild(p); return; }
    if (left.length > LIST_AT || (!on.length && !query)) return;
    var h = document.createElement('h3'); h.textContent = '残った講義（タップでLINEに送る）'; listBox.appendChild(h);
    left.forEach(function (i) {
      var it = items[i], card = document.createElement('div'); card.className = 'card';
      var dot = document.createElement('span'); dot.className = 'dot k' + it[1];
      var t = document.createElement('div'); t.className = 't';
      var b = document.createElement('b'); b.textContent = it[0];
      var s = document.createElement('small'); s.textContent = D.kinds[it[1]] + (it[3] > 1 ? '・' + it[3] + 'クラス' : '');
      t.appendChild(b); t.appendChild(s);
      var a = document.createElement('a'); a.textContent = 'LINEで聞く'; a.dataset.title = it[0];
      a.href = 'https://line.me/R/oaMessage/' + encodeURIComponent(D.bot) + '/?' + encodeURIComponent(it[0]);
      card.appendChild(dot); card.appendChild(t); card.appendChild(a); listBox.appendChild(card);
    });
  }

  // ---- LIFF (opened over the chat): 「LINEで聞く」 sends the title to the chat and closes the page ----
  var inLiff = false;
  if (D.liff && window.liff) window.liff.init({ liffId: D.liff }).then(function () { inLiff = window.liff.isInClient(); }).catch(function () {});
  listBox.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.card a'); if (!a || !inLiff) return;
    e.preventDefault();
    window.liff.sendMessages([{ type: 'text', text: a.dataset.title }]).then(function () { window.liff.closeWindow(); }).catch(function () { location.href = a.href; });
  });

  // ---- start ----
  document.getElementById('legend').innerHTML = D.kinds.map(function (k, i) { return '<span><i class="k' + i + '"></i>' + k + '</span>'; }).join('');
  window.addEventListener('resize', function () { clearTimeout(timer); timer = setTimeout(layout, 120); });
  layout(); chips();
})();
