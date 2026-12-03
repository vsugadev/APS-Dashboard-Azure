/*
 * Agent Suga chat panel for the APS Dashboard on Azure (v0.38.0). Added by the Azure page only (render.ts, when AGENT_SUGA_URL is
 * set); the Apps Script dashboard is unchanged. Shows for staff (Admin, Super Admin, Head Master / VP, teacher) after sign-in:
 * the server's sugaChatStatus decides. Questions go through the page's own session (window.apsSuga in aps-gas-shim.js).
 * Answers are shown as plain text (never as HTML). The conversation lives only in this page (last 6 turns are sent as context).
 */
(function () {
  'use strict';
  if (window.__apsSugaLoaded) return; window.__apsSugaLoaded = true;
  var history = [], busy = false, els = {};
  var CSS = [
    '.aps-suga-btn{position:fixed;right:20px;bottom:84px;z-index:9000;display:flex;align-items:center;gap:8px;padding:10px 16px;border:0;border-radius:24px;background:var(--aps-primary,#1a73e8);color:#fff;font:600 14px/1.2 Arial,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.25);cursor:pointer}',
    '.aps-suga-btn:hover{background:var(--aps-primary-hover,#1967d2)}',
    '.aps-suga-btn:focus-visible,.aps-suga-panel button:focus-visible,.aps-suga-panel textarea:focus-visible{outline:3px solid #fbbc04;outline-offset:2px}',
    '.aps-suga-panel{position:fixed;right:20px;bottom:140px;z-index:9001;width:380px;max-width:calc(100vw - 24px);height:min(560px,calc(100vh - 170px));display:none;flex-direction:column;background:#fff;border:1px solid #dadce0;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.28);font:14px/1.5 Arial,sans-serif;color:#202124;overflow:hidden}',
    '.aps-suga-panel.open{display:flex}',
    '.aps-suga-head{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:var(--aps-primary,#1a73e8);color:#fff}',
    '.aps-suga-head b{font-size:15px}.aps-suga-head small{display:block;opacity:.85;font-size:12px}',
    '.aps-suga-x{background:transparent;border:0;color:#fff;font-size:22px;line-height:1;cursor:pointer;padding:2px 6px}',
    '.aps-suga-log{flex:1;overflow-y:auto;padding:12px;background:#f8f9fa}',
    '.aps-suga-msg{max-width:88%;margin:0 0 10px;padding:8px 11px;border-radius:10px;white-space:pre-wrap;word-wrap:break-word}',
    '.aps-suga-me{margin-left:auto;background:var(--aps-primary,#1a73e8);color:#fff;border-bottom-right-radius:3px}',
    '.aps-suga-bot{background:#fff;border:1px solid #e0e0e0;border-bottom-left-radius:3px}',
    '.aps-suga-wait{color:#5f6368;font-style:italic}',
    '.aps-suga-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}',
    '.aps-suga-chip{border:1px solid #c6dafc;background:#e8f0fe;color:#174ea6;border-radius:14px;padding:4px 10px;font-size:13px;cursor:pointer}',
    '.aps-suga-form{display:flex;gap:8px;padding:10px;border-top:1px solid #e0e0e0;background:#fff}',
    '.aps-suga-form textarea{flex:1;resize:none;height:42px;max-height:120px;padding:9px 10px;border:1px solid #dadce0;border-radius:8px;font:14px/1.4 Arial,sans-serif}',
    '.aps-suga-send{border:0;border-radius:8px;padding:0 14px;background:var(--aps-primary,#1a73e8);color:#fff;font-weight:600;cursor:pointer}',
    '.aps-suga-send[disabled]{opacity:.55;cursor:default}',
    '.aps-suga-foot{padding:4px 12px 8px;background:#fff;color:#5f6368;font-size:11.5px}',
    '@media (max-width:600px){.aps-suga-panel{right:0;left:0;bottom:0;width:100%;max-width:100%;height:85vh;border-radius:12px 12px 0 0}.aps-suga-btn{bottom:80px;right:12px}}'
  ].join('\n');
  var START = ['What do I need to do today?', 'Which of my classes are live now?', 'Any open tickets?', 'How do I assign a Temp Teacher?'];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function scroll() { els.log.scrollTop = els.log.scrollHeight; }
  function add(who, text) { var m = el('div', 'aps-suga-msg ' + (who === 'me' ? 'aps-suga-me' : 'aps-suga-bot'), text); els.log.appendChild(m); scroll(); return m; }

  function build() {
    var st = el('style'); st.textContent = CSS; document.head.appendChild(st);
    var btn = el('button', 'aps-suga-btn'); btn.type = 'button'; btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
    btn.appendChild(el('span', '', 'Ask Agent Suga'));
    var panel = el('div', 'aps-suga-panel'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Agent Suga chat');
    var head = el('div', 'aps-suga-head'), title = el('div');
    title.appendChild(el('b', '', 'Agent Suga')); title.appendChild(el('small', '', 'APS assistant · Tamil or English'));
    var x = el('button', 'aps-suga-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close Agent Suga');
    head.appendChild(title); head.appendChild(x);
    var log = el('div', 'aps-suga-log'); log.setAttribute('aria-live', 'polite');
    var form = el('form', 'aps-suga-form'), ta = el('textarea'); ta.setAttribute('aria-label', 'Your question'); ta.placeholder = 'Type your question…'; ta.maxLength = 1000;
    var send = el('button', 'aps-suga-send', 'Send'); send.type = 'submit';
    form.appendChild(ta); form.appendChild(send);
    var foot = el('div', 'aps-suga-foot', 'Agent Suga reads the Dashboard as you and cannot change anything. Check important answers on the Dashboard.');
    panel.appendChild(head); panel.appendChild(log); panel.appendChild(form); panel.appendChild(foot);
    document.body.appendChild(btn); document.body.appendChild(panel);
    els = { btn: btn, panel: panel, log: log, ta: ta, send: send, foot: foot };
    add('bot', 'வணக்கம்! I am Agent Suga. Ask me about your classes, live status, attendance, homework and grades, tickets, leave, or how to do something in the Dashboard.');
    var chips = el('div', 'aps-suga-chips');
    START.forEach(function (q) { var c = el('button', 'aps-suga-chip', q); c.type = 'button'; c.onclick = function () { chips.remove(); ask(q); }; chips.appendChild(c); });
    log.appendChild(chips);
    btn.onclick = function () { toggle(!panel.classList.contains('open')); };
    x.onclick = function () { toggle(false); };
    panel.addEventListener('keydown', function (e) { if (e.key === 'Escape') toggle(false); });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit')); } });
    form.addEventListener('submit', function (e) { e.preventDefault(); var q = ta.value.trim(); if (q) { ta.value = ''; ask(q); } });
  }
  function toggle(open) { els.panel.classList.toggle('open', open); els.btn.setAttribute('aria-expanded', open ? 'true' : 'false'); if (open) setTimeout(function () { els.ta.focus(); }, 30); else els.btn.focus(); }
  function ask(q) {
    if (busy) return; busy = true; els.send.disabled = true;
    add('me', q);
    var wait = add('bot', 'Agent Suga is thinking…'); wait.classList.add('aps-suga-wait');
    window.apsSuga.ask(q, history.slice(-6), function (r) {
      wait.remove(); var a = (r && r.answer) || 'No answer.'; add('bot', a);
      history.push({ role: 'user', text: q }, { role: 'assistant', text: a }); history = history.slice(-12);
      if (r && typeof r.remaining === 'number' && r.remaining >= 0) els.foot.textContent = 'Questions left today: ' + r.remaining + '. Agent Suga reads the Dashboard as you and cannot change anything.';
      busy = false; els.send.disabled = false; els.ta.focus();
    }, function (err) {
      wait.remove(); add('bot', (err && err.message) || 'Agent Suga could not answer right now.');
      busy = false; els.send.disabled = false;
    });
  }
  // after sign-in the page's first call gives the shim its session; then the server says whether this person may use the chat
  var tries = 0;
  var t = setInterval(function () {
    if (++tries > 600) { clearInterval(t); return; }
    if (!window.apsSuga || !window.apsSuga.ready()) return;
    clearInterval(t);
    window.apsSuga.status(function (s) { if (s && s.enabled) build(); }, function () { /* not available — no button */ });
  }, 1500);
})();
