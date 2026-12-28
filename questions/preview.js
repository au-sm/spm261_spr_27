/**
 * SPM 261 — Preview mode: gated slides + engagement tracking
 * ----------------------------------------------------------
 * Load after config.js:   <script src="../questions/preview.js"></script>
 * Optional per-deck checks, defined BEFORE this script (1-based slide numbers):
 *   window.PREVIEW_CHECKS = {
 *     4:  { kind:'mc', q:'What is Fancam?', options:['A','B','C'], answer:0, why:'...' },
 *     6:  { kind:'text', q:'Your answer…', min:20 },
 *     7:  { kind:'rating' },
 *     1:  { kind:'none' }
 *   };
 * Slides without an entry get a clarity rating (or nothing, on title/section slides).
 *
 * Rules: the Next button / arrow keys / clicking the slide stay locked until
 *  (1) the student has spent a minimum VISIBLE time on the slide (hidden tabs don't count) and
 *  (2) the slide's check is done. Going back is always allowed.
 * Each completed slide is logged to the course Sheet ("PreviewLog"), and finishing
 * the deck logs one summary row ("PreviewSummary") that the backend scores
 * (rule-based now, AI-assisted when scorePreviewsWithAI runs).
 * Add ?present=1 to the URL to turn the gate off for in-class presenting.
 */
(function(){
  var deckEl = document.getElementById('deck');
  if (!deckEl) return;
  if (/[?&]present=1\b/.test(location.search)) return;

  var CHECKS = window.PREVIEW_CHECKS || {};
  var DECK = document.title || location.pathname;
  var DECK_ID = location.pathname.replace(/\/index\.html$/, '/').replace(/\/+$/, '').split('/').pop() || 'deck';
  var USER_KEY = 'spm261_preview_user';
  var STORE_KEY = 'spm261_preview_' + DECK_ID;

  function slides(){ return Array.prototype.slice.call(deckEl.querySelectorAll('.slide')); }
  function currentIdx(){ var s = slides(); for (var i = 0; i < s.length; i++) if (s[i].classList.contains('active')) return i; return -1; }
  function slideTitle(el){ var h = el && el.querySelector('h1,h2,h3'); return h ? h.textContent.replace(/\s+/g,' ').trim().slice(0,160) : ''; }
  function wordCount(el){ return el ? (el.innerText || el.textContent || '').split(/\s+/).filter(Boolean).length : 0; }
  function esc(s){ return String(s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function load(k, d){ try { return JSON.parse(localStorage.getItem(k)) || d; } catch(e){ return d; } }
  function save(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }

  var user = load(USER_KEY, null);
  var state = load(STORE_KEY, null);
  function freshState(){ return { session: Date.now().toString(36) + Math.random().toString(36).slice(2,6), maxDone: -1, rec: {}, started: new Date().toISOString(), done: false }; }
  if (!state || !state.rec) state = freshState();

  /* ---------- slides PDF unlocks only after every slide is reviewed ---------- */
  var pdfHref = null;
  function pdfLinks(){ return [].slice.call(document.querySelectorAll('a[href$=".pdf"],a[href*=".pdf?"],a[data-pv-href]')).filter(function(a){ return !a.classList.contains('pv-pdf'); }); }
  function syncPdf(){
    pdfLinks().forEach(function(a){
      if (!a.hasAttribute('data-pv-href')) a.setAttribute('data-pv-href', a.getAttribute('href'));
      if (!pdfHref) pdfHref = a.getAttribute('data-pv-href');
      if (state.done){ a.setAttribute('href', a.getAttribute('data-pv-href')); a.classList.remove('pv-pdf-locked'); a.removeAttribute('aria-disabled'); a.title = 'Download this deck as a PDF'; }
      else { a.removeAttribute('href'); a.classList.add('pv-pdf-locked'); a.setAttribute('aria-disabled', 'true'); a.title = 'Review every slide to unlock the PDF'; }
    });
  }
  document.addEventListener('click', function(e){
    var a = e.target.closest && e.target.closest('.pv-pdf-locked');
    if (!a) return;
    e.preventDefault(); e.stopImmediatePropagation();
    showToast('Review every slide to unlock the PDF');
  }, true);
  syncPdf();

  function checkFor(i){
    var c = CHECKS[i+1];
    if (c) return c;
    var el = slides()[i], n = slides().length;
    // Slides without their own check only need the viewing time (no three-dot tap).
    return { kind: 'none' };
  }
  function minSeconds(i){
    var c = checkFor(i);
    if (c.min_seconds) return c.min_seconds;
    if (c.kind === 'none') return 3;
    return Math.max(6, Math.min(20, Math.round(wordCount(slides()[i]) * 0.25)));
  }

  /* ---------- styles ---------- */
  var css = document.createElement('style');
  css.textContent =
    '.pv-panel{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:25;width:min(600px,92vw);background:rgba(13,15,22,.92);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.16);border-radius:14px;padding:12px 16px 14px;color:#f2f3f5;font:14px/1.4 system-ui,-apple-system,sans-serif;box-shadow:0 14px 36px rgba(0,0,0,.45);}' +
    '.pv-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;padding-right:22px;font:600 10.5px/1 ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#e3a72f;}' +
    '.pv-top .pv-prog{color:rgba(255,255,255,.55);}' +
    '.pv-q{font-weight:600;margin:0 0 8px;}' +
    '.pv-opts{display:grid;gap:6px;}' +
    '@media (min-width:900px){.pv-panel{width:min(760px,92vw);}.pv-opts{grid-template-columns:1fr 1fr;}}' +
    '.pv-opt{text-align:left;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.18);color:#f2f3f5;border-radius:8px;padding:8px 11px;font:14px system-ui,-apple-system,sans-serif;cursor:pointer;}' +
    '.pv-opt:hover:not(:disabled){border-color:#e3a72f;}' +
    '.pv-opt.right{background:rgba(46,160,67,.25);border-color:#2ea043;} .pv-opt.wrong{background:rgba(218,54,51,.25);border-color:#da3633;}' +
    '.pv-opt:disabled{cursor:default;}' +
    '.pv-why{margin-top:8px;font-size:13px;color:rgba(255,255,255,.75);}' +
    '.pv-quiz{max-height:min(52vh,460px);overflow:auto;padding-right:4px;}' +
    '.pv-qi{margin:0 0 12px;} .pv-qi .pv-q{margin-bottom:6px;} .pv-qi.miss .pv-q{color:#ff8a80;}' +
    '.pv-opt.pick{border-color:#e3a72f;background:rgba(227,167,47,.2);}' +
    '.pv-score{font-weight:700;margin:4px 0 0;} .pv-score.fail{color:#ff8a80;} .pv-score.pass{color:#56d364;}' +
    '@keyframes pvGlow{0%,100%{box-shadow:0 0 0 0 rgba(227,167,47,0)}50%{box-shadow:0 0 0 6px rgba(227,167,47,.55)}}' +
    '.pv-want .pulse-btn:not(:disabled){animation:pvGlow 1.4s ease-in-out infinite;}' +
    '.pv-panel textarea{width:100%;box-sizing:border-box;min-height:62px;resize:vertical;background:rgba(255,255,255,.07);color:#f2f3f5;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:8px 10px;font:14px system-ui,-apple-system,sans-serif;outline:none;}' +
    '.pv-panel textarea:focus{border-color:#e3a72f;}' +
    '.pv-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px;}' +
    '.pv-btn{background:#e3a72f;color:#1b1406;border:0;border-radius:8px;padding:8px 14px;font:700 13px system-ui,-apple-system,sans-serif;cursor:pointer;}' +
    '.pv-btn:disabled{opacity:.45;cursor:default;}' +
    '.pv-rate{display:flex;gap:8px;}' +
    '.pv-rate button{flex:1;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.18);color:#f2f3f5;border-radius:8px;padding:8px 6px;font:13px system-ui,-apple-system,sans-serif;cursor:pointer;}' +
    '.pv-rate button.on{border-color:#e3a72f;background:rgba(227,167,47,.2);}' +
    '.pv-status{font:12px ui-monospace,Menlo,monospace;color:rgba(255,255,255,.65);}' +
    '.pv-status.ok{color:#56d364;}' +
    '.pv-toast{position:fixed;left:50%;top:104px;transform:translateX(-50%);z-index:26;background:#da3633;color:#fff;padding:8px 14px;border-radius:999px;font:600 13px system-ui,-apple-system,sans-serif;opacity:0;transition:opacity .2s;pointer-events:none;}' +
    '.pv-toast.show{opacity:1;}' +
    '.pv-top{cursor:move;touch-action:none;user-select:none;-webkit-user-select:none;padding-right:28px;}.pv-grip{opacity:.55;margin-right:6px;letter-spacing:-1px;}.pv-panel.dragging{opacity:.85;transition:none;}' +
    '.pv-min{position:absolute;right:10px;top:8px;background:none;border:0;color:rgba(255,255,255,.55);font-size:16px;cursor:pointer;}' +
    '.pv-panel.collapsed .pv-body{display:none;} .pv-panel.collapsed .pv-top{margin-bottom:0;}' +
    '.pv-gate{position:fixed;inset:0;z-index:60;background:rgba(8,10,16,.82);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:20px;}' +
    '.pv-card{width:min(460px,100%);background:#fff;color:#1b1d24;border-radius:14px;padding:26px;font:14px/1.5 system-ui,-apple-system,sans-serif;box-shadow:0 30px 80px rgba(0,0,0,.5);}' +
    '.pv-card h2{margin:0 0 6px;font-size:20px;} .pv-card p{margin:0 0 14px;color:#4a4d57;}' +
    '.pv-card input{width:100%;box-sizing:border-box;margin-bottom:10px;padding:10px 12px;border:1px solid #d8d9de;border-radius:8px;font:14px system-ui,-apple-system,sans-serif;}' +
    '.pv-card .pv-btn{width:100%;padding:11px;background:#b3261e;color:#fff;}' +
    '.pv-card .pv-err{color:#b3261e;font-size:12.5px;min-height:16px;margin:0 0 8px;}' +
    '.pv-pdf-locked{opacity:.5;cursor:not-allowed!important;}.pv-pdf-locked::before{content:"\\1F512  ";}' +
    'a.pv-btn.pv-pdf{display:inline-block;text-decoration:none;background:#e3a72f;color:#14161c;}' +
    '@media print{.pv-panel,.pv-toast,.pv-gate{display:none!important;}}';
  document.head.appendChild(css);

  /* ---------- sending ---------- */
  function send(payload){
    if (!window.QUESTIONS_API) return;
    payload.type = 'preview';
    try {
      fetch(window.QUESTIONS_API, { method:'POST', mode:'no-cors', keepalive:true,
        headers:{ 'Content-Type':'text/plain;charset=utf-8' }, body: JSON.stringify(payload) }).catch(function(){});
    } catch(e){}
  }
  function base(){ return { deck: DECK, deckId: DECK_ID, username: user ? user.username : '', name: user ? user.name : '', session: state.session }; }

  /* ---------- sign-in card ---------- */
  function signIn(then){
    var g = document.createElement('div'); g.className = 'pv-gate';
    g.innerHTML = '<div class="pv-card" role="dialog" aria-modal="true" aria-label="Start preview">' +
      '<h2>Lecture preview</h2>' +
      '<p>Work through each slide before class. Every slide has a short check, and the next slide opens once you finish it. Your progress counts toward your preview points.</p>' +
      '<input id="pvName" placeholder="Your full name" maxlength="120" autocomplete="name">' +
      '<input id="pvUser" placeholder="Arcadia username (e.g. jsmith)" maxlength="60" autocomplete="username">' +
      '<p class="pv-err" id="pvErr"></p><button class="pv-btn" id="pvGo" type="button">Start preview</button></div>';
    document.body.appendChild(g);
    ['keydown','keyup','click','mousedown','wheel','touchstart'].forEach(function(t){ g.addEventListener(t, function(e){ e.stopPropagation(); }); });
    var n = g.querySelector('#pvName'), u = g.querySelector('#pvUser'), err = g.querySelector('#pvErr');
    if (user){ n.value = user.name; u.value = user.username; }
    function go(){
      var name = n.value.trim(), un = u.value.trim().toLowerCase().replace(/@.*$/, '');
      if (name.length < 3){ err.textContent = 'Please enter your full name.'; n.focus(); return; }
      if (!/^[a-z0-9._-]{2,40}$/.test(un)){ err.textContent = 'Please enter your Arcadia username (letters and numbers only).'; u.focus(); return; }
      user = { name: name, username: un }; save(USER_KEY, user);
      g.remove(); then();
    }
    g.querySelector('#pvGo').addEventListener('click', go);
    u.addEventListener('keydown', function(e){ if (e.key === 'Enter') go(); });
    setTimeout(function(){ (user ? g.querySelector('#pvGo') : n).focus(); }, 50);
  }

  /* ---------- panel ---------- */
  var panel = document.createElement('div'); panel.className = 'pv-panel';
  var toast = document.createElement('div'); toast.className = 'pv-toast';
  ['keydown','keyup','keypress','click','mousedown','mouseup','wheel','touchstart','touchend'].forEach(function(t){
    panel.addEventListener(t, function(e){ e.stopPropagation(); });
  });

  /* ---------- drag the panel by its top bar (position kept across slides and decks) ---------- */
  var POS_KEY = 'spm261_preview_pos';
  function clampPos(x, y){
    var w = panel.offsetWidth, h = panel.offsetHeight;
    return { x: Math.min(Math.max(0, x), Math.max(0, innerWidth - w)), y: Math.min(Math.max(0, y), Math.max(0, innerHeight - Math.min(h, 60))) };
  }
  function placePanel(x, y){
    var c = clampPos(x, y);
    panel.style.left = c.x + 'px'; panel.style.top = c.y + 'px'; panel.style.bottom = 'auto'; panel.style.transform = 'none';
    return c;
  }
  function resetPanel(){ panel.style.left = panel.style.top = panel.style.bottom = panel.style.transform = ''; try { localStorage.removeItem(POS_KEY); } catch(e){} }
  function restorePanel(){
    try { var p = JSON.parse(localStorage.getItem(POS_KEY) || 'null'); if (p && isFinite(p.x) && isFinite(p.y)) placePanel(p.x, p.y); } catch(e){}
  }
  (function(){
    var drag = null;
    panel.addEventListener('pointerdown', function(e){
      var top = e.target.closest && e.target.closest('.pv-top');
      if (!top || e.button > 0) return;
      var r = panel.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId };
      placePanel(r.left, r.top); panel.classList.add('dragging');
      try { panel.setPointerCapture(e.pointerId); } catch(err){}
      e.preventDefault();
    });
    panel.addEventListener('pointermove', function(e){ if (drag && e.pointerId === drag.id) placePanel(e.clientX - drag.dx, e.clientY - drag.dy); });
    function end(e){
      if (!drag || e.pointerId !== drag.id) return;
      drag = null; panel.classList.remove('dragging');
      var r = panel.getBoundingClientRect();
      try { localStorage.setItem(POS_KEY, JSON.stringify({ x: r.left, y: r.top })); } catch(err){}
    }
    panel.addEventListener('pointerup', end); panel.addEventListener('pointercancel', end);
    panel.addEventListener('dblclick', function(e){ if (e.target.closest && e.target.closest('.pv-top')) resetPanel(); });
    window.addEventListener('resize', function(){ if (panel.style.top) { var r = panel.getBoundingClientRect(); placePanel(r.left, r.top); } });
  })();

  var cur = -1, visibleMs = 0, lastTick = 0, pending = null, timer = null;
  function isDone(i){ return !!state.rec[i] || i <= state.maxDone; }
  function unlockedThrough(){ return state.maxDone + 1; }  // highest slide index a student may view

  function showToast(msg){ toast.textContent = msg; toast.classList.add('show'); clearTimeout(showToast._t); showToast._t = setTimeout(function(){ toast.classList.remove('show'); }, 1800); }

  function secondsLeft(){ return Math.max(0, Math.ceil(minSeconds(cur) - visibleMs/1000)); }
  function ready(){ return isDone(cur) || (pending && pending.answered && secondsLeft() === 0); }
  // Lines that appear one click at a time (.step without .on). Clicks that reveal them always go through,
  // and the slide's check stays hidden until every line is showing.
  function hiddenSteps(){ var el = slides()[cur]; return el ? el.querySelectorAll('.step:not(.on)').length : 0; }
  var lastHidden = -1;

  function render(){
    var n = slides().length, c = checkFor(cur);
    var doneCount = Object.keys(state.rec).length;
    var head = '<div class="pv-top" title="Drag to move · double-click to reset"><span><span class="pv-grip">⠿</span>Preview check · slide ' + (cur+1) + ' of ' + n + '</span><span class="pv-prog">' + doneCount + ' / ' + n + ' done</span></div><button class="pv-min" type="button" aria-label="Minimize">–</button>';
    var body = '';
    var r = state.rec[cur];
    lastHidden = hiddenSteps();
    if (!r && lastHidden > 0 && c.kind !== 'none'){
      body += '<p class="pv-q" style="font-weight:500">Click through the whole slide first (Next or →). The question appears after the last point.</p>';
    } else if (c.kind === 'mc'){
      body += '<p class="pv-q">' + esc(c.q) + '</p><div class="pv-opts">';
      c.options.forEach(function(o, k){
        var cls = '';
        if (r && r.choice != null){ if (k === c.answer) cls = ' right'; else if (k === r.choice) cls = ' wrong'; }
        else if (pending && pending.choice != null){ if (k === c.answer) cls = ' right'; else if (k === pending.choice) cls = ' wrong'; }
        var dis = (r || (pending && pending.choice != null)) ? ' disabled' : '';
        body += '<button type="button" class="pv-opt' + cls + '" data-k="' + k + '"' + dis + '>' + esc(o) + '</button>';
      });
      body += '</div>';
      var chosen = r ? r.choice : (pending ? pending.choice : null);
      if (chosen != null && c.why) body += '<div class="pv-why">' + (chosen === c.answer ? '✓ Correct. ' : '✗ Not quite. ') + esc(c.why) + '</div>';
    } else if (c.kind === 'text'){
      var val = r ? r.answer : (pending && pending.text) || '';
      body += '<p class="pv-q">' + esc(c.q) + '</p><textarea maxlength="1500" placeholder="Type your answer…"' + (r ? ' disabled' : '') + '>' + esc(val) + '</textarea>';
    } else if (c.kind === 'rating'){
      var rv = r ? r.rating : (pending && pending.rating);
      var lab = { green: '🟢 Clear', yellow: '🟡 A little fuzzy', red: '🔴 Lost' };
      body += '<p class="pv-q">' + (rv ? ('You tapped ' + (lab[rv] || rv) + '.') : '↑ Tap one of the three dots at the top (Clear?) to go on.') + '</p>';
    } else if (c.kind === 'quiz'){
      var qz = r ? { picks: r.picks, graded: true, passed: true, score: r.score } : (pending ? pending.quiz : { picks: [], graded: false });
      var need = Math.ceil((c.pass || 0.8) * c.questions.length);
      body += '<p class="pv-q">' + esc(c.title || 'Reading check') + ' — get at least ' + need + ' of ' + c.questions.length + ' right to go on.</p><div class="pv-quiz">';
      c.questions.forEach(function(qq, qi){
        var pick = qz.picks[qi], miss = qz.graded && !qz.passed && pick !== qq.answer;
        body += '<div class="pv-qi' + (miss ? ' miss' : '') + '"><p class="pv-q">' + (qi+1) + '. ' + esc(qq.q) + '</p><div class="pv-opts">';
        qq.options.forEach(function(o, k){
          var cls = '';
          if (qz.graded && qz.passed){ if (k === qq.answer) cls = ' right'; else if (k === pick) cls = ' wrong'; }
          else if (k === pick) cls = ' pick';
          body += '<button type="button" class="pv-opt pv-qo' + cls + '" data-q="' + qi + '" data-k="' + k + '"' + ((r || (qz.graded && qz.passed)) ? ' disabled' : '') + '>' + esc(o) + '</button>';
        });
        body += '</div>' + (qz.graded && qz.passed && qq.why ? '<div class="pv-why">' + esc(qq.why) + '</div>' : '') + '</div>';
      });
      body += '</div>';
      if (qz.graded){
        var right = qz.score;
        body += qz.passed ? '<p class="pv-score pass">✓ ' + right + ' of ' + c.questions.length + ' correct — passed.</p>'
                          : '<p class="pv-score fail">' + right + ' of ' + c.questions.length + ' correct. You need ' + need + '. The questions marked in red are wrong — review the reading, change your answers and submit again.</p>';
      }
    } else {
      body += '<p class="pv-q" style="font-weight:500">Take a moment with this slide.</p>';
    }
    body += '<div class="pv-row"><span class="pv-status"></span>' +
      (c.kind === 'text' && !r ? '<button type="button" class="pv-btn pv-save">Save answer</button>' : '') +
      (c.kind === 'quiz' && !r && !(pending && pending.quiz.passed) ? '<button type="button" class="pv-btn pv-submit">Submit answers</button>' : '') + '</div>';
    if (state.done && cur === n-1){
      var href = pdfHref || ('SPM261_' + DECK_ID.replace(/^w/, 'W') + '_Slides.pdf');
      body += '<div class="pv-row"><span class="pv-status ok">The slides PDF is unlocked.</span><a class="pv-btn pv-pdf" href="' + esc(href) + '" download>Download PDF</a></div>';
    }
    var collapsed = panel.classList.contains('collapsed');
    panel.innerHTML = head + '<div class="pv-body">' + body + '</div>';
    if (collapsed){ panel.classList.add('collapsed'); panel.querySelector('.pv-min').textContent = '+'; }
    wire(c);
    tickStatus();
    if (panel.style.top && panel.isConnected){ var pr = panel.getBoundingClientRect(); placePanel(pr.left, Math.min(pr.top, innerHeight - pr.height - 8)); }
  }

  function wire(c){
    panel.querySelector('.pv-min').addEventListener('click', function(){ panel.classList.toggle('collapsed'); this.textContent = panel.classList.contains('collapsed') ? '+' : '–'; });
    if (c.kind === 'mc') panel.querySelectorAll('.pv-opt').forEach(function(b){
      b.addEventListener('click', function(){
        if (!pending || pending.choice != null) return;
        pending.choice = +b.getAttribute('data-k'); pending.answered = true; pending.attempts = 1;
        render(); maybeComplete();
      });
    });
    document.body.classList.toggle('pv-want', c.kind === 'rating' && !!pending && !pending.answered);
    if (c.kind === 'quiz' && pending){
      panel.querySelectorAll('.pv-qo').forEach(function(b){
        b.addEventListener('click', function(){
          var qi = +b.getAttribute('data-q'); pending.quiz.picks[qi] = +b.getAttribute('data-k');
          if (pending.quiz.graded && !pending.quiz.passed) pending.quiz.graded = false;
          render();
        });
      });
      var sb = panel.querySelector('.pv-submit');
      if (sb) sb.addEventListener('click', function(){
        var qz = pending.quiz, n = c.questions.length;
        for (var i = 0; i < n; i++) if (qz.picks[i] == null){ showToast('Answer all ' + n + ' questions first.'); return; }
        var right = c.questions.filter(function(qq, i){ return qz.picks[i] === qq.answer; }).length;
        qz.attempts = (qz.attempts || 0) + 1; qz.graded = true; qz.score = right;
        if (qz.firstScore == null) qz.firstScore = right;
        qz.passed = right >= Math.ceil((c.pass || 0.8) * n);
        if (qz.passed) pending.answered = true;
        render(); maybeComplete();
        var sc = panel.querySelector('.pv-score'); if (sc) sc.scrollIntoView({ block: 'nearest' });
      });
    }
    if (c.kind === 'text'){
      var ta = panel.querySelector('textarea'), sv = panel.querySelector('.pv-save');
      if (ta && pending) ta.addEventListener('input', function(){ pending.text = ta.value; });
      if (sv) sv.addEventListener('click', function(){
        var v = (ta.value || '').trim(), min = c.min || 15;
        if (v.length < min){ showToast('Please write at least ' + min + ' characters.'); ta.focus(); return; }
        pending.text = v; pending.answered = true; ta.disabled = true; sv.disabled = true; sv.textContent = 'Saved';
        maybeComplete(); tickStatus();
      });
    }
  }

  function tickStatus(){
    var st = panel.querySelector('.pv-status'); if (!st) return;
    var n = slides().length;
    if (isDone(cur)){ st.textContent = cur === n-1 ? (state.done ? '✓ Preview complete — nice work!' : '✓ Done') : '✓ Done — go to the next slide →'; st.className = 'pv-status ok'; return; }
    var left = secondsLeft(), c = checkFor(cur);
    if (hiddenSteps() > 0 && c.kind !== 'none'){ st.className = 'pv-status'; st.textContent = 'Reveal every point on the slide first'; return; }
    var need = (c.kind === 'none' || (pending && pending.answered)) ? '' : (c.kind === 'mc' ? 'Choose an answer' : c.kind === 'text' ? 'Write and save your answer' : c.kind === 'quiz' ? ('Pass the reading check (' + Math.round((c.pass || 0.8) * 100) + '%)') : 'Tap one of the three dots');
    st.className = 'pv-status';
    st.textContent = [need, left > 0 ? ('Next opens in ' + left + 's') : ''].filter(Boolean).join(' · ') || 'Ready';
  }

  function maybeComplete(){
    if (isDone(cur) || !pending) return;
    var c = checkFor(cur);
    if (c.kind === 'none') pending.answered = true;
    if (!pending.answered || secondsLeft() > 0) return;
    var rec = { slide: cur+1, title: slideTitle(slides()[cur]), kind: c.kind, seconds: Math.round(visibleMs/1000) };
    if (c.kind === 'mc'){ rec.choice = pending.choice; rec.correct = pending.choice === c.answer; rec.question = c.q; rec.answer = c.options[pending.choice]; }
    if (c.kind === 'text'){ rec.question = c.q; rec.answer = pending.text; }
    if (c.kind === 'rating'){ rec.rating = pending.rating; }
    if (c.kind === 'quiz'){ rec.picks = pending.quiz.picks.slice(); rec.score = pending.quiz.score; rec.firstScore = pending.quiz.firstScore; rec.attempts = pending.quiz.attempts; rec.outOf = c.questions.length; rec.question = c.title || 'Reading check'; rec.answer = pending.quiz.firstScore + '/' + c.questions.length + ' first try, passed on try ' + pending.quiz.attempts; }
    state.rec[cur] = rec;
    if (cur > state.maxDone) state.maxDone = cur;
    save(STORE_KEY, state);
    var p = base(); p.event = 'slide'; for (var k in rec) p[k] = rec[k]; send(p);
    if (cur === slides().length - 1 && !state.done) finish();
    render();
  }

  function finish(){
    state.done = true; state.completedAt = new Date().toISOString(); save(STORE_KEY, state);
    syncPdf();
    var recs = Object.keys(state.rec).map(function(k){ return state.rec[k]; }).sort(function(a,b){ return a.slide - b.slide; });
    var p = base(); p.event = 'complete'; p.totalSlides = slides().length; p.started = state.started; p.completedAt = state.completedAt;
    p.totalSeconds = recs.reduce(function(s, r){ return s + (r.seconds || 0); }, 0);
    p.records = recs;
    send(p);
  }

  function onSlide(){
    var i = currentIdx(); if (i < 0) return;
    if (i === cur){ if (hiddenSteps() !== lastHidden) render(); return; }
    // Jumping ahead (hash, End key, dots) past the unlocked range bounces back.
    if (i > unlockedThrough()){
      location.replace(location.pathname + location.search + '#s' + (unlockedThrough()+1));
      location.reload(); return;
    }
    cur = i; visibleMs = 0; lastTick = Date.now();
    pending = isDone(i) ? null : { answered: false, choice: null, text: '', rating: null, attempts: 0, quiz: { picks: [], graded: false } };
    if (pending && checkFor(i).kind === 'rating'){
      var prior = null; try { prior = localStorage.getItem('spm261_pulse_reacted_' + location.pathname + '_s' + i); } catch(e){}
      if (prior){ pending.rating = prior; pending.answered = true; }
    }
    // A minimized box opens again on any slide that has a question to answer.
    if (pending && /^(mc|text|quiz)$/.test(checkFor(i).kind)) panel.classList.remove('collapsed');
    render(); maybeComplete();
  }

  /* ---------- navigation lock (capture phase, before the deck's own handlers) ---------- */
  function blocked(){ return cur >= 0 && hiddenSteps() === 0 && !ready(); }
  function nudge(){
    var c = checkFor(cur), left = secondsLeft();
    showToast(pending && !pending.answered && c.kind !== 'none' ? 'Finish the preview check first' : ('Next slide opens in ' + left + 's'));
    panel.classList.remove('collapsed');
  }
  window.addEventListener('keydown', function(e){
    if (e.target && /^(TEXTAREA|INPUT)$/.test(e.target.tagName)) return;
    var fwd = ['ArrowRight','ArrowDown','PageDown',' ','Spacebar','End'].indexOf(e.key) !== -1;
    if (fwd && blocked()){ e.preventDefault(); e.stopImmediatePropagation(); nudge(); }
  }, true);
  document.addEventListener('click', function(e){
    if (!blocked()) return;
    var t = e.target;
    if (t.closest('.pv-panel,.pv-gate,#askBtn,#askBackdrop,.ask-backdrop,.pulse-wrap,.poll-card,a,#btnPrev,#prevBtn,.navbtn.prev,[data-dir="prev"]')) return;
    var isNext = t.closest('#btnNext,#nextBtn,.navbtn.next,[data-dir="next"],.click-zone.right,#zoneRight,.dots button,.dots span,.dot');
    if (isNext){ e.preventDefault(); e.stopImmediatePropagation(); nudge(); return; }
    // In-slide controls (videos, embeds, reveal buttons, zoom) keep working; only a plain click on the slide is blocked.
    if (t.closest('button,input,select,textarea,label,summary,details,video,audio,iframe,[role="button"],[onclick],[data-reveal],.zoom-controls,#zoomInBtn,#zoomOutBtn,#zoomResetBtn')) return;
    if (t.closest('#deck')){ e.preventDefault(); e.stopImmediatePropagation(); nudge(); }
  }, true);
  // Forward swipe and wheel-down are blocked too while the slide is locked.
  var pvTouchX = null;
  window.addEventListener('touchstart', function(e){ pvTouchX = e.touches && e.touches[0] ? e.touches[0].clientX : null; }, {capture:true, passive:true});
  window.addEventListener('touchend', function(e){
    if (pvTouchX === null || !blocked()) return;
    if (e.target.closest && e.target.closest('.pv-panel,.pv-gate,#askBackdrop,.ask-backdrop')) return;
    var dx = e.changedTouches[0].clientX - pvTouchX;
    if (dx < -50){ e.stopImmediatePropagation(); nudge(); }
  }, {capture:true, passive:true});
  window.addEventListener('wheel', function(e){
    if (!blocked() || e.deltaY <= 0) return;
    if (e.target.closest && e.target.closest('.pv-panel,.pv-gate,#askBackdrop,.ask-backdrop,.notes-panel')) return;
    e.stopImmediatePropagation();
  }, {capture:true, passive:true});

  /* ---------- three dots count as the interaction on 'rating' slides ---------- */
  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('.pulse-btn');
    if (!b || b.disabled || !pending || pending.answered || checkFor(cur).kind !== 'rating') return;
    pending.rating = b.getAttribute('data-reaction'); pending.answered = true;
    setTimeout(function(){ try { b.blur(); } catch(e){} }, 0);  // so arrow keys keep working after the tap
    render(); maybeComplete();
  }, true);

  /* ---------- timing (visible time only) ---------- */
  function tick(){
    var now = Date.now();
    if (!document.hidden && cur >= 0) visibleMs += Math.min(now - lastTick, 2000);
    lastTick = now;
    if (pending){ tickStatus(); maybeComplete(); }
  }

  function start(){
    document.body.appendChild(panel); document.body.appendChild(toast);
    new MutationObserver(onSlide).observe(deckEl, { subtree: true, attributes: true, attributeFilter: ['class'] });
    lastTick = Date.now(); timer = setInterval(tick, 500);
    document.addEventListener('visibilitychange', function(){ lastTick = Date.now(); });
    onSlide(); restorePanel();
  }
  if (user) start(); else signIn(start);
})();
