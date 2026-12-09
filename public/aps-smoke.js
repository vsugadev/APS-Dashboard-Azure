/*
 * Go-live smoke test button (v0.47.0, Azure page only). Admin / Super Admin only (smokeTestStatus decides). One press: the server opens
 * the main screens as each test account in SMOKE_TEST_ACCOUNTS and answers PASS / FAIL / time per screen — shown as text only.
 */
(function () {
  'use strict';
  if (window.__apsSmokeLoaded) return; window.__apsSmokeLoaded = true;
  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined) e.textContent = text; return e; }
  var COLOR = { PASS: '#1e7d32', FAIL: '#c62828', SKIPPED: '#8a6d00' };
  function open() {
    var bg = el('div', 'position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:9500;display:flex;align-items:center;justify-content:center;');
    var box = el('div', 'background:#fff;border-radius:10px;max-width:960px;width:calc(100% - 24px);max-height:86vh;overflow:auto;padding:14px 16px;font:13px Arial,sans-serif;');
    var head = el('div', 'display:flex;align-items:center;gap:8px;margin-bottom:8px;'); head.appendChild(el('b', 'flex:1;font-size:15px;', 'Go-live smoke test'));
    var x = el('button', 'border:0;background:none;font-size:20px;cursor:pointer;', '×'); x.onclick = function () { bg.remove(); }; head.appendChild(x);
    var msg = el('div', 'margin:6px 0;', 'Opening the main screens as each test account… (about 1–3 minutes)');
    box.appendChild(head); box.appendChild(msg); bg.appendChild(box); document.body.appendChild(bg);
    window.apsSmoke.run(function (r) {
      msg.textContent = r.summary; msg.style.fontWeight = '700'; msg.style.color = /, 0 failed/.test(r.summary) ? COLOR.PASS : COLOR.FAIL;
      var wrap = el('div', 'overflow-x:auto;'), tb = el('table', 'border-collapse:collapse;width:100%;');
      var hr = el('tr'); ['Account', 'Role', 'Screen', 'Expected', 'Result', 'Time', 'Note'].forEach(function (h) { hr.appendChild(el('th', 'text-align:left;padding:4px 8px;border-bottom:1px solid #ddd;', h)); }); tb.appendChild(hr);
      r.rows.sort(function (a, b) { return (a.result === 'FAIL' ? 0 : 1) - (b.result === 'FAIL' ? 0 : 1); }).forEach(function (w) {
        var tr = el('tr');
        [w.account, w.role, w.screen, w.expect === 'work' ? 'opens' : 'refused', w.result, (w.ms / 1000).toFixed(1) + ' s', w.note].forEach(function (v, i) { tr.appendChild(el('td', 'padding:3px 8px;border-bottom:1px solid #f0f0f0;' + (i === 4 ? 'font-weight:700;color:' + (COLOR[w.result] || '#333') + ';' : ''), String(v || ''))); });
        tb.appendChild(tr);
      });
      wrap.appendChild(tb); box.appendChild(wrap);
    }, function (e) { msg.textContent = (e && e.message) || 'The smoke test could not run.'; msg.style.color = COLOR.FAIL; });
  }
  var tries = 0, t = setInterval(function () {
    if (++tries > 300 || !window.apsSmoke) { if (tries > 300) clearInterval(t); return; }
    window.apsSmoke.status(function (s) {
      clearInterval(t); if (!s || !s.allowed || !s.accounts) return;
      var b = el('button', 'position:fixed;left:12px;bottom:56px;z-index:8999;padding:7px 12px;border-radius:18px;border:1px solid #7a0019;background:#fff;color:#7a0019;font:700 12.5px Arial,sans-serif;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.15);', '🧪 Go-live smoke test');
      b.id = 'apsSmokeBtn'; b.type = 'button'; b.onclick = open; document.body.appendChild(b);
    }, function () { /* not signed in yet */ });
  }, 2000);
})();
