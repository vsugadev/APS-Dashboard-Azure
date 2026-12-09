/*
 * Agent Suga chat panel for the APS Dashboard on Azure (v0.38.0). Added by the Azure page only (render.ts, when AGENT_SUGA_URL is
 * set); the Apps Script dashboard is unchanged. Shows for staff (Admin, Super Admin, Head Master / VP, teacher) after sign-in:
 * the server's sugaChatStatus decides. Questions go through the page's own session (window.apsSuga in aps-gas-shim.js).
 * Answers are shown as plain text (never as HTML). The conversation lives only in this page (last 6 turns are sent as context).
 * v0.39.0 "Ask Suga": the name and greeting come from Agent Suga's settings (never hard-coded); each chat starts with
 * English / தமிழ், and the chosen language is sent with every question.
 * v0.45.0 (Agent Suga v0.5.0): the Google review step (status REVIEW_REQUIRED: the review link + the buttons Agent Suga sends) and buttons that send
 *   a fixed text (review / role check); only English / தமிழ் buttons change the answer language. The server enforces both steps.
 * v0.39.2: new look (saffron/gold pill + Sugadev's animated avatar, public/aps-suga-avatar.gif) placed beside the Dashboard chat bubble, never over it; students see it too.
 */
(function () {
  'use strict';
  if (window.__apsSugaLoaded) return; window.__apsSugaLoaded = true;
  var history = [], busy = false, els = {}, name = 'Ask Suga', answerLang = null, greeted = false, answered = 0, reviewShown = false;
  // v0.39.2 look: a saffron/gold "Ask Suga" pill with an animated avatar, beside the Dashboard chat bubble (never on top of it). When
  // the Dashboard chat panel opens (#chatPanel.open), the pill and the Ask Suga panel move left of it; on a phone the pill sits above
  // the chat bubble and hides while the (full-width) chat panel is open. Animations stop for people who ask for reduced motion.
  var CSS = [
    '.aps-suga-btn{position:fixed;right:84px;bottom:23px;z-index:9000;display:flex;align-items:center;gap:9px;height:48px;padding:0 18px 0 5px;border:2px solid #fff;border-radius:26px;background:linear-gradient(135deg,#ff8f00 0%,#ffb300 55%,#ffd54f 100%);color:#4a0000;font:800 15px/1 "Segoe UI",Arial,sans-serif;letter-spacing:.2px;box-shadow:0 6px 18px rgba(122,0,25,.35),0 0 0 1px rgba(122,0,25,.25);cursor:pointer;transition:right .25s ease,transform .15s ease,box-shadow .15s ease}',
    '.aps-suga-btn:hover{transform:translateY(-2px);box-shadow:0 10px 22px rgba(122,0,25,.42),0 0 0 1px rgba(122,0,25,.3)}',
    '.aps-suga-btn::after{content:"";position:absolute;inset:-2px;border-radius:28px;box-shadow:0 0 0 0 rgba(255,143,0,.55);animation:apsSugaRing 3.2s ease-out infinite;pointer-events:none}',
    '.aps-suga-btn.seen::after{animation:none}',
    '.aps-suga-ava{display:block;width:40px;height:40px;flex:none;border-radius:50%;overflow:hidden;border:2px solid #7a0019;background:#fff;box-shadow:0 0 0 2px #fff;animation:apsSugaBob 2.6s ease-in-out infinite}',
    '.aps-suga-ava img{display:block;width:100%;height:100%;object-fit:cover}',
    '@keyframes apsSugaBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}',
    '@keyframes apsSugaRing{0%{box-shadow:0 0 0 0 rgba(255,143,0,.55)}70%{box-shadow:0 0 0 14px rgba(255,143,0,0)}100%{box-shadow:0 0 0 0 rgba(255,143,0,0)}}',
    'body.aps-chat-open .aps-suga-btn{right:340px}',
    '.aps-suga-btn:focus-visible,.aps-suga-panel button:focus-visible,.aps-suga-panel textarea:focus-visible,.aps-suga-panel a:focus-visible{outline:3px solid #1a73e8;outline-offset:2px}',
    '.aps-suga-panel{position:fixed;right:20px;bottom:84px;z-index:9001;width:380px;max-width:calc(100vw - 24px);height:min(580px,calc(100vh - 110px));display:none;flex-direction:column;background:#fff;border:1px solid #e5d6c8;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.28);font:14px/1.5 Arial,sans-serif;color:#202124;overflow:hidden;transition:right .25s ease}',
    'body.aps-chat-open .aps-suga-panel{right:340px}',
    '.aps-suga-panel.open{display:flex}',
    '.aps-suga-head{display:flex;align-items:center;gap:10px;padding:9px 12px;background:linear-gradient(135deg,#5c0011,#8b0d1f);color:#fff}',
    '.aps-suga-head .aps-suga-ava{width:38px;height:38px;border-color:#ffd54f;box-shadow:none}',
    '.aps-suga-title{flex:1;min-width:0}.aps-suga-head b{font-size:15px}.aps-suga-head small{display:block;opacity:.85;font-size:12px}',
    '.aps-suga-x{background:transparent;border:0;color:#fff;font-size:22px;line-height:1;cursor:pointer;padding:2px 6px}',
    '.aps-suga-log{flex:1;overflow-y:auto;padding:12px;background:#fdf8f2}',
    '.aps-suga-msg{max-width:88%;margin:0 0 10px;padding:8px 11px;border-radius:10px;white-space:pre-wrap;word-wrap:break-word}',
    '.aps-suga-me{margin-left:auto;background:#7a0019;color:#fff;border-bottom-right-radius:3px}',
    '.aps-suga-bot{background:#fff;border:1px solid #eadfd3;border-bottom-left-radius:3px}',
    '.aps-suga-wait{color:#5f6368;font-style:italic}',
    '.aps-suga-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}',
    '.aps-suga-chip{border:1px solid #f0c27a;background:#fff3dc;color:#5c2e00;border-radius:14px;padding:5px 12px;font-size:13px;font-weight:600;cursor:pointer}',
    '.aps-suga-form{display:flex;gap:8px;padding:10px;border-top:1px solid #eadfd3;background:#fff}',
    '.aps-suga-form textarea{flex:1;resize:none;height:42px;max-height:120px;padding:9px 10px;border:1px solid #dadce0;border-radius:8px;font:14px/1.4 Arial,sans-serif}',
    '.aps-suga-send{border:0;border-radius:8px;padding:0 14px;background:#7a0019;color:#fff;font-weight:600;cursor:pointer}',
    '.aps-suga-send[disabled]{opacity:.55;cursor:default}',
    '.aps-suga-review{background:#fff3dc;border-color:#f0c27a}.aps-suga-review a{display:inline-block;margin-top:8px;padding:6px 12px;border-radius:16px;background:#7a0019;color:#fff;font-weight:600;text-decoration:none}',
    '.aps-suga-foot{padding:4px 12px 8px;background:#fff;color:#5f6368;font-size:11.5px}',
    '@media (max-width:600px){.aps-suga-btn{right:14px;bottom:84px;height:44px;font-size:14px;padding:0 15px 0 4px}.aps-suga-ava{width:36px;height:36px}body.aps-chat-open .aps-suga-btn{display:none}.aps-suga-panel,body.aps-chat-open .aps-suga-panel{right:0;left:0;bottom:0;width:100%;max-width:100%;height:86vh;border-radius:14px 14px 0 0}}',
    /* v0.55.3: while any dialog is open (Override Attendance, tickets, leave, notices…), the floating buttons step aside so every button in
       the dialog (Save, Cancel…) can be tapped — Ask Suga, the chat bubble, "Found a problem?" and the smoke-test button come back when it closes.
       On phones the page also gets room at the bottom, so nothing on the page itself is ever hidden behind them. */
    'body:has(.modal-overlay.open) .aps-suga-btn,body:has(.tk-modal-ov.open) .aps-suga-btn,body:has(.aps-notice-overlay[style*="flex"]) .aps-suga-btn,body:has(.apsc-modal) .aps-suga-btn,body:has(#apsParallelDlg) .aps-suga-btn,body:has(#apsProcessingOverlay.on) .aps-suga-btn{display:none!important}',
    'body:has(.modal-overlay.open) .chat-toggle-btn,body:has(.tk-modal-ov.open) .chat-toggle-btn,body:has(.aps-notice-overlay[style*="flex"]) .chat-toggle-btn,body:has(.apsc-modal) .chat-toggle-btn{display:none!important}',
    'body:has(.modal-overlay.open) #apsParallelBar,body:has(.tk-modal-ov.open) #apsParallelBar,body:has(.aps-notice-overlay[style*="flex"]) #apsParallelBar,body:has(.apsc-modal) #apsParallelBar{display:none!important}',
    'body:has(.modal-overlay.open) #apsSmokeBtn,body:has(.tk-modal-ov.open) #apsSmokeBtn{display:none!important}',
    '@media (max-width:600px){body::after{content:"";display:block;height:150px}}',
    '@media (prefers-reduced-motion:reduce){.aps-suga-btn::after,.aps-suga-ava{animation:none!important}.aps-suga-btn,.aps-suga-panel{transition:none}}'
  ].join('\n');
  // the avatar: Sugadev's animated GIF (vanakkam, thumbs-up), cropped round; a still picture for people who ask for reduced motion
  var AVATAR = '<span class="aps-suga-ava"><picture><source srcset="/aps-suga-avatar.png" media="(prefers-reduced-motion: reduce)">' +
    '<img src="/aps-suga-avatar.gif" alt="" width="40" height="40" decoding="async"></picture></span>';

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function scroll() { els.log.scrollTop = els.log.scrollHeight; }
  // https links in an answer become real links (built as elements — never HTML from the server)
  function linkify(m, text) { m.textContent = ''; String(text || '').split(/(https:\/\/[^\s<>"')\]]+)/).forEach(function (part, i) { if (i % 2) { var a = document.createElement('a'); a.href = part; a.textContent = part; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.style.wordBreak = 'break-all'; m.appendChild(a); } else if (part) m.appendChild(document.createTextNode(part)); }); }
  function add(who, text) { var m = el('div', 'aps-suga-msg ' + (who === 'me' ? 'aps-suga-me' : 'aps-suga-bot'), text); if (who !== 'me') linkify(m, text); els.log.appendChild(m); scroll(); return m; }

  function build() {
    var st = el('style'); st.textContent = CSS; document.head.appendChild(st);
    var btn = el('button', 'aps-suga-btn'); btn.type = 'button'; btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = AVATAR; // a fixed drawing, no data
    var label = el('span', '', name); btn.appendChild(label);
    var panel = el('div', 'aps-suga-panel'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', name);
    var head = el('div', 'aps-suga-head'), ava = el('span'), title = el('div', 'aps-suga-title'), tname = el('b', '', name);
    ava.innerHTML = AVATAR;
    title.appendChild(tname); title.appendChild(el('small', '', 'APS assistant · English / தமிழ்'));
    var x = el('button', 'aps-suga-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
    head.appendChild(ava); head.appendChild(title); head.appendChild(x);
    var log = el('div', 'aps-suga-log'); log.setAttribute('aria-live', 'polite');
    var form = el('form', 'aps-suga-form'), ta = el('textarea'); ta.setAttribute('aria-label', 'Your question'); ta.placeholder = 'Type your question…'; ta.maxLength = 1000;
    var send = el('button', 'aps-suga-send', 'Send'); send.type = 'submit';
    form.appendChild(ta); form.appendChild(send);
    var foot = el('div', 'aps-suga-foot', 'Answers come from APS’s approved information. Check important answers on the Dashboard.');
    panel.appendChild(head); panel.appendChild(log); panel.appendChild(form); panel.appendChild(foot);
    document.body.appendChild(btn); document.body.appendChild(panel);
    els = { btn: btn, panel: panel, log: log, ta: ta, send: send, foot: foot, label: label, tname: tname };
    btn.onclick = function () { toggle(!panel.classList.contains('open')); };
    x.onclick = function () { toggle(false); };
    panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') toggle(false); });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit')); } });
    form.addEventListener('submit', function (e) { e.preventDefault(); var q = ta.value.trim(); if (q) { ta.value = ''; ask(q); } });
  }
  function rename(n) { if (!n) return; name = n; els.label.textContent = n; els.tname.textContent = n; els.panel.setAttribute('aria-label', n); }
  function review(r) {
    if (reviewShown || !r || !/^https:\/\//i.test(String(r.url || ''))) return;
    reviewShown = true;
    var box = el('div', 'aps-suga-msg aps-suga-bot aps-suga-review'); box.appendChild(el('div', '', String(r.text || '')));
    var a = el('a', '', String(r.button || 'Google review')); a.href = r.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    box.appendChild(a); els.log.appendChild(box); scroll();
  }
  function gate(g) { // v0.45.0: the review link, shown with every review request (it opens Google in a new tab)
    if (!g || !/^https:\/\//i.test(String(g.url || ''))) return;
    var box = el('div', 'aps-suga-msg aps-suga-bot aps-suga-review');
    var a = el('a', '', String(g.button || 'Write a Google Review')); a.href = g.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    // v0.46.0: opening the review counts as submitting it — the chat continues (Agent Suga records it on the server)
    a.addEventListener('click', function () { if (g.send && !box.dataset.done) { box.dataset.done = '1'; setTimeout(function () { ask(g.send, '⭐ Google Review opened'); }, 600); } });
    box.appendChild(a); els.log.appendChild(box); scroll();
  }
  function choices(list) {
    var box = el('div', 'aps-suga-chips');
    (list || [{ id: 'en', label: 'English' }, { id: 'ta', label: 'தமிழ்' }]).forEach(function (c) {
      var b = el('button', 'aps-suga-chip', c.label); b.type = 'button';
      b.onclick = function () { box.remove(); if (c.id === 'en' || c.id === 'ta') answerLang = c.id; ask(c.send || c.label, c.label); }; box.appendChild(b);
    });
    els.log.appendChild(box); scroll();
  }
  function hello() {
    if (greeted) return; greeted = true;
    var wait = add('bot', '…'); wait.classList.add('aps-suga-wait');
    window.apsSuga.ask('', [], function (r) {
      wait.remove(); rename(r && r.agentName); add('bot', (r && r.answer) || '');
      if (r && r.language) answerLang = r.language; else choices(r && r.choices);
    }, function (err) { wait.remove(); greeted = false; add('bot', (err && err.message) || 'The assistant could not answer right now.'); }, { hello: true });
  }
  // keep clear of the Dashboard's own chat panel: body.aps-chat-open while #chatPanel has the class "open"
  function followChatPanel() {
    var cp = document.getElementById('chatPanel');
    if (!cp || !window.MutationObserver) return;
    var sync = function () { document.body.classList.toggle('aps-chat-open', cp.classList.contains('open')); };
    new MutationObserver(sync).observe(cp, { attributes: true, attributeFilter: ['class'] }); sync();
  }
  function toggle(open) { if (open) els.btn.classList.add('seen'); els.panel.classList.toggle('open', open); els.btn.setAttribute('aria-expanded', open ? 'true' : 'false'); if (open) { hello(); setTimeout(function () { els.ta.focus(); }, 30); } else els.btn.focus(); }
  function ask(q, shown) {
    if (busy) return; busy = true; els.send.disabled = true;
    add('me', shown || (/^\d{6}$/.test(q) ? '••••••' : q));
    var wait = add('bot', name + ' is thinking…'); wait.classList.add('aps-suga-wait');
    window.apsSuga.ask(q, history.slice(-6), function (r) {
      wait.remove(); var a = (r && r.answer) || 'No answer.'; rename(r && r.agentName); add('bot', a);
      if (r && r.language) answerLang = r.language;
      if (r && r.gate) gate(r.gate);
      if (r && r.choices && r.choices.length) choices(r.choices);
      if (r && (r.status === 'ANSWERED' || r.status === 'NO_INFO')) { answered++; if (r.review && answered >= (r.review.afterAnswers || 2)) review(r.review); }
      history.push({ role: 'user', text: /^\d{6}$/.test(q) ? '(code)' : q }, { role: 'assistant', text: a }); // a one-time code is never resent history = history.slice(-12);
      if (r && typeof r.remaining === 'number' && r.remaining >= 0) els.foot.textContent = 'Questions left today: ' + r.remaining + '.';
      busy = false; els.send.disabled = false; els.ta.focus();
    }, function (err) {
      wait.remove(); add('bot', (err && err.message) || 'The assistant could not answer right now.');
      busy = false; els.send.disabled = false;
    }, { language: answerLang || undefined });
  }
  // after sign-in the page's first call gives the shim its session; then the server says whether this person may use the chat
  var tries = 0;
  var t = setInterval(function () {
    if (++tries > 600) { clearInterval(t); return; }
    if (!window.apsSuga || !window.apsSuga.ready()) return;
    clearInterval(t);
    window.apsSuga.status(function (s) { if (s && s.enabled) { build(); followChatPanel(); } }, function () { /* not available — no button */ });
  }, 1500);
})();
