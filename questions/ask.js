/**
 * SPM 261 — shared "Question?" button for decks that don't have one built in.
 * Load after config.js:  <script src="../questions/ask.js"></script>
 * Reads the current slide from the DOM (#deck .slide.active), so it works on
 * every deck template. Posts the same payload as the built-in ask buttons:
 * {deck, slideIndex, slideTitle, question, name} to window.QUESTIONS_API.
 * Does nothing if the deck already has its own #askBtn.
 */
(function(){
  if (document.getElementById('askBtn')) return;
  var deckEl = document.getElementById('deck');
  if (!deckEl) return;
  var DECK = document.title || location.pathname;

  var css = document.createElement('style');
  css.textContent =
    '.sa-btn{position:fixed;right:clamp(20px,4vw,48px);top:54px;z-index:21;height:34px;padding:0 16px;border-radius:20px;border:1px solid rgba(255,255,255,.3);background:rgba(12,13,18,.65);color:#fff;font:600 13px system-ui,-apple-system,sans-serif;cursor:pointer;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);transition:transform .15s ease,border-color .15s ease;}' +
    '.sa-btn:hover{transform:translateY(-2px);border-color:#e3a72f;}' +
    '.sa-backdrop{position:fixed;inset:0;z-index:40;background:rgba(10,12,20,.45);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:20px;opacity:0;pointer-events:none;transition:opacity .25s ease;}' +
    '.sa-backdrop.open{opacity:1;pointer-events:auto;}' +
    '.sa-panel{width:min(480px,100%);background:#fff;color:#1b1d24;border-radius:14px;padding:26px 26px 22px;box-shadow:0 40px 90px -30px rgba(0,0,0,.5);font:14px/1.45 system-ui,-apple-system,sans-serif;}' +
    '.sa-title{font-weight:700;font-size:19px;margin:0 0 4px;}' +
    '.sa-context{font:11px ui-monospace,Menlo,monospace;letter-spacing:.04em;color:#b3261e;margin:0 0 16px;}' +
    '.sa-panel textarea,.sa-panel input{width:100%;box-sizing:border-box;background:#f6f6f8;color:#1b1d24;border:1px solid #d8d9de;border-radius:8px;padding:11px 12px;font:14px system-ui,-apple-system,sans-serif;outline:none;}' +
    '.sa-panel textarea{min-height:96px;resize:vertical;} .sa-panel input{margin-top:10px;}' +
    '.sa-panel textarea:focus,.sa-panel input:focus{border-color:#b3261e;}' +
    '.sa-row{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:16px;}' +
    '.sa-hint{font:10.5px ui-monospace,Menlo,monospace;color:#6b6e78;}' +
    '.sa-actions{display:flex;gap:10px;}' +
    '.sa-cancel,.sa-send{font:600 13px system-ui,-apple-system,sans-serif;border-radius:7px;padding:9px 16px;cursor:pointer;border:1px solid #d8d9de;background:transparent;color:#1b1d24;}' +
    '.sa-send{background:#b3261e;border-color:#b3261e;color:#fff;} .sa-send:disabled{opacity:.5;}' +
    '.sa-status{font:12px ui-monospace,Menlo,monospace;margin-top:12px;min-height:16px;}' +
    '.sa-status.err{color:#b3261e;} .sa-status.ok{color:#1e7d3a;}' +
    '@media print{.sa-btn,.sa-backdrop{display:none!important;}}';
  document.head.appendChild(css);

  var btn = document.createElement('button');
  btn.className = 'sa-btn'; btn.id = 'askBtn'; btn.type = 'button';
  btn.title = 'Ask a question about this slide';
  btn.setAttribute('aria-label', 'Ask a question about this slide');
  btn.textContent = 'Question?';

  var bd = document.createElement('div');
  bd.className = 'sa-backdrop'; bd.id = 'askBackdrop';
  bd.innerHTML =
    '<div class="sa-panel" role="dialog" aria-modal="true" aria-label="Ask a question">' +
      '<p class="sa-title">Ask a question or leave a comment</p>' +
      '<p class="sa-context"></p>' +
      '<textarea placeholder="What\'s on your mind about this slide?" maxlength="4000"></textarea>' +
      '<input type="text" placeholder="Your name" maxlength="120">' +
      '<div class="sa-row"><span class="sa-hint">Goes straight to Dr. Kim.</span>' +
      '<div class="sa-actions"><button type="button" class="sa-cancel">Cancel</button><button type="button" class="sa-send">Send</button></div></div>' +
      '<div class="sa-status"></div>' +
    '</div>';
  document.body.appendChild(btn);
  document.body.appendChild(bd);

  var ctx = bd.querySelector('.sa-context'), textEl = bd.querySelector('textarea'),
      nameEl = bd.querySelector('input'), sendBtn = bd.querySelector('.sa-send'),
      cancelBtn = bd.querySelector('.sa-cancel'), statusEl = bd.querySelector('.sa-status');

  // Keep the deck's own arrow-key / click navigation from firing while the form is open.
  ['keydown','keyup','keypress','wheel','touchstart','touchend','mousedown','mouseup','click'].forEach(function(t){
    bd.addEventListener(t, function(e){ e.stopPropagation(); });
  });
  btn.addEventListener('mousedown', function(e){ e.stopPropagation(); });

  function slides(){
    var list = Array.prototype.slice.call(deckEl.querySelectorAll('.slide'));
    return list.length ? list : Array.prototype.slice.call(deckEl.children);
  }
  function current(){
    var list = slides(), i = -1;
    for (var k = 0; k < list.length; k++){ if (list[k].classList.contains('active')) { i = k; break; } }
    var el = list[i] || null, title = '';
    if (el){ var h = el.querySelector('h1,h2,h3'); title = (h ? h.textContent : '').replace(/\s+/g,' ').trim().slice(0,200); }
    return { index: i + 1, total: list.length, title: title };
  }
  function open(){
    var c = current();
    ctx.textContent = 'Slide ' + (c.index > 0 ? c.index : '?') + ' of ' + c.total + ' — ' + (c.title || '(untitled)');
    statusEl.textContent = ''; statusEl.className = 'sa-status';
    sendBtn.disabled = false; sendBtn.textContent = 'Send';
    bd.classList.add('open'); setTimeout(function(){ textEl.focus(); }, 50);
  }
  function close(){ bd.classList.remove('open'); textEl.value = ''; nameEl.value = ''; }
  function send(){
    var question = textEl.value.trim(), name = nameEl.value.trim();
    if (!name){ statusEl.textContent = 'Please enter your name.'; statusEl.className = 'sa-status err'; nameEl.focus(); return; }
    if (!question){ statusEl.textContent = 'Please enter a question or comment.'; statusEl.className = 'sa-status err'; textEl.focus(); return; }
    if (!window.QUESTIONS_API){ statusEl.textContent = "This form isn't connected yet — let your professor know."; statusEl.className = 'sa-status err'; return; }
    sendBtn.disabled = true; sendBtn.textContent = 'Sending…';
    var c = current();
    fetch(window.QUESTIONS_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ deck: DECK, slideIndex: c.index, slideTitle: c.title, question: question, name: name }) })
      .then(function(){ statusEl.textContent = 'Sent — thanks!'; statusEl.className = 'sa-status ok'; setTimeout(close, 1100); })
      .catch(function(){ statusEl.textContent = "Couldn't send — check your connection and try again."; statusEl.className = 'sa-status err'; sendBtn.disabled = false; sendBtn.textContent = 'Send'; });
  }
  btn.addEventListener('click', function(e){ e.stopPropagation(); open(); });
  cancelBtn.addEventListener('click', close);
  sendBtn.addEventListener('click', send);
  bd.addEventListener('click', function(e){ if (e.target === bd) close(); });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape' && bd.classList.contains('open')) close(); }, true);
})();
