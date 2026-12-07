/*
 * APS Dashboard on Azure — v0.51.0 branded error handling in the dashboard (only with app setting ERROR_NOTICES=on).
 *
 *   GlobalErrorHandler       one place for every failure: server calls (from aps-gas-shim.js), uncaught script errors, offline / online
 *   ErrorNotificationService ONE notice area (bottom of the page): Avvaiyarpadasalai-branded notice with the error, the reference ID and
 *                            recovery buttons; an offline banner while the device has no connection
 *   ErrorLoggingService      sends a sanitized report (reference ID, kind, call name, short message — never tokens or data) to
 *                            /api/client-error, where it is written to the Azure log; at most 10 a minute
 *
 * Only failures the page cannot explain itself raise a notice: no connection, server errors (5xx), and unexpected script errors from
 * the dashboard's own files. Ordinary answers such as "not allowed" or "please fill in the reason" are still shown by the page as
 * before (no double messages). The Global Processing overlay is always ended by the shim before this runs.
 */
(function (root) {
  'use strict';
  var TEXT = {
    network: { icon: '📡', title: 'No connection', ta: 'இணைய இணைப்பு இல்லை', text: 'Your request could not reach the APS Dashboard. Check your internet connection and try again.' },
    server: { icon: '🛠️', title: 'Something went wrong', ta: 'ஏதோ தவறு நடந்துவிட்டது', text: 'The server could not finish your request. Your data is safe — please try again.' },
    timeout: { icon: '⌛', title: 'The server took too long', ta: 'சேவை பதில் தாமதம்', text: 'Please try again in a moment.' },
    busy: { icon: '🚦', title: 'Too many requests', ta: 'அதிகமான கோரிக்கைகள்', text: 'Please wait a minute, then try again.' },
    unexpected: { icon: '❗', title: 'Unexpected error', ta: 'எதிர்பாராத பிழை', text: 'Something unexpected happened on this page. Reloading the page usually fixes it.' },
    offline: { icon: '📡', title: 'You are offline', ta: 'இணைய இணைப்பு இல்லை', text: 'The dashboard will work again as soon as your connection is back.' },
    online: { icon: '✅', title: 'Back online', ta: 'இணைப்பு மீண்டும் கிடைத்தது', text: '' }
  };

  function ref() {
    var d = new Date(), b = ''; var a = new Uint8Array(5);
    try { root.crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < 5; i++) a[i] = Math.floor(Math.random() * 256); }
    for (var j = 0; j < 5; j++) b += ('0' + a[j].toString(16)).slice(-2);
    return 'APS-ERR-' + d.toISOString().slice(0, 10).replace(/-/g, '') + '-' + b.toUpperCase().slice(0, 8);
  }
  function clean(s) {
    return String(s == null ? '' : s).replace(/(token|secret|password|key|sig|code)=([^&\s]+)/gi, '$1=[hidden]').replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[hidden]')
      .replace(/([A-Za-z0-9._%+-]{2})[A-Za-z0-9._%+-]*@/g, '$1•••@').slice(0, 200);
  }

  /* ---------------------------------------------------------------- ErrorLoggingService */
  var sent = [];
  function log(r) {
    var t = Date.now(); sent = sent.filter(function (x) { return t - x < 60000; }); if (sent.length >= 10) return; sent.push(t);
    try {
      var body = JSON.stringify({ ref: r.ref, kind: r.kind, status: r.status || 0, fn: r.fn || '', message: clean(r.message), page: String(root.location && root.location.pathname || '').slice(0, 60) });
      if (root.navigator && root.navigator.sendBeacon) { root.navigator.sendBeacon('/api/client-error', new Blob([body], { type: 'application/json' })); return; }
      root.fetch('/api/client-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, credentials: 'same-origin', keepalive: true }).catch(function () {});
    } catch (e) { /* logging never breaks the page */ }
  }

  /* ---------------------------------------------------------------- ErrorNotificationService */
  var box = null, recent = {}, offlineNote = null;
  function css() {
    var s = document.createElement('style'); s.id = 'apsErrorsCss';
    s.textContent = [
      '#apsErrorNotices{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483100;display:flex;flex-direction:column;gap:10px;width:min(520px,calc(100vw - 24px));pointer-events:none}',
      '.apse-n{pointer-events:auto;background:#fff;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.22);border-left:6px solid var(--aps-primary,#400000);padding:12px 14px;display:flex;gap:12px;align-items:flex-start;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;animation:apse-in .25s ease}',
      '@keyframes apse-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}',
      '.apse-logo{width:40px;height:40px;object-fit:contain;flex:none;border-radius:6px}',
      '.apse-b{flex:1;min-width:0}.apse-t{font-weight:700;color:var(--aps-primary,#400000);font-size:15px}.apse-ta{font-size:13px;color:#8a3b12;font-family:"Noto Sans Tamil","Latha","Nirmala UI",sans-serif}',
      '.apse-x{font-size:13px;color:#3c4043;margin:4px 0}.apse-r{font-size:12px;color:#6b5a48;word-break:break-all}.apse-r code{font-weight:700}',
      '.apse-a{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.apse-a button{border:1px solid #d9c3a0;background:#fff;color:var(--aps-primary,#400000);border-radius:999px;padding:5px 12px;font-size:13px;font-weight:600;cursor:pointer}',
      '.apse-a button.p{background:var(--aps-primary,#400000);border-color:var(--aps-primary,#400000);color:#fff}.apse-a button:focus-visible{outline:3px solid #c8962e;outline-offset:2px}',
      '.apse-n.ok{border-left-color:#1e7d32}',
      '@media (prefers-reduced-motion:reduce){.apse-n{animation:none}}'
    ].join('\n');
    document.head.appendChild(s);
  }
  function area() {
    if (box) return box;
    css(); box = document.createElement('div'); box.id = 'apsErrorNotices'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Notifications');
    document.body.appendChild(box); return box;
  }
  function notify(kind, o) {
    o = o || {}; var t = TEXT[kind] || TEXT.unexpected, key = kind + '|' + (o.fn || '');
    var now = Date.now(); if (recent[key] && now - recent[key] < 15000) return null; recent[key] = now;
    var a = area(); while (a.children.length >= 3) a.removeChild(a.firstChild);
    var n = document.createElement('div'); n.className = 'apse-n' + (kind === 'online' ? ' ok' : ''); n.setAttribute('role', kind === 'online' ? 'status' : 'alert');
    var img = document.createElement('img'); img.className = 'apse-logo'; img.src = '/brand/aps-logo'; img.alt = 'Avvaiyarpadasalai'; img.onerror = function () { img.remove(); };
    var b = document.createElement('div'); b.className = 'apse-b';
    function add(cls, text, tag) { var e = document.createElement(tag || 'div'); e.className = cls; e.textContent = text; b.appendChild(e); return e; }
    add('apse-t', t.icon + ' ' + t.title); var ta = add('apse-ta', t.ta); ta.lang = 'ta';
    if (t.text) add('apse-x', t.text);
    if (o.ref) { var r = add('apse-r', 'Reference ID: '); var c = document.createElement('code'); c.textContent = o.ref; r.appendChild(c); r.appendChild(document.createTextNode(' · ' + new Date().toLocaleString())); }
    var act = document.createElement('div'); act.className = 'apse-a';
    function btn(label, primary, fn) { var x = document.createElement('button'); x.type = 'button'; x.textContent = label; if (primary) x.className = 'p'; x.onclick = fn; act.appendChild(x); }
    if (kind === 'unexpected') btn('Reload page', true, function () { root.location.reload(); });
    if (o.ref && root.navigator && root.navigator.clipboard) btn('Copy reference', false, function () { root.navigator.clipboard.writeText(o.ref).catch(function () {}); });
    if (kind !== 'offline') btn('Dismiss', kind !== 'unexpected', function () { n.remove(); });
    if (act.children.length) b.appendChild(act);
    n.appendChild(img); n.appendChild(b); a.appendChild(n);
    if (kind === 'online') setTimeout(function () { n.remove(); }, 4000);
    else if (kind !== 'offline') setTimeout(function () { if (n.parentNode) n.remove(); }, 20000);
    return n;
  }

  /* ---------------------------------------------------------------- GlobalErrorHandler */
  function kindOf(msg, status) {
    if (status === 0 || /^Network error/i.test(msg)) return 'network';
    if (status === 408 || status === 504 || /timed? ?out|TIMEOUT/i.test(msg) && status >= 500) return 'timeout';
    if (status === 429) return 'busy';
    if (status >= 500) return 'server';
    return null; // an ordinary answer — the page shows it
  }
  var handler = {
    /** from aps-gas-shim.js: a server call failed (after its processing operation was ended). status: HTTP status, 0 = no answer. */
    callFailed: function (fn, msg, status) {
      if (fn === 'getOnlineNow') return null; // a 30-s background poll: never a notice
      var k = kindOf(String(msg || ''), Number(status)); if (!k) return null;
      if (k === 'network' && root.navigator && root.navigator.onLine === false) return null; // the offline banner already says it
      var r = ref(); log({ ref: r, kind: k, status: status, fn: fn, message: msg }); notify(k, { ref: r, fn: fn }); return r;
    },
    report: function (err, where) {
      var r = ref(); log({ ref: r, kind: 'unexpected', fn: where || '', message: err && (err.message || err) }); notify('unexpected', { ref: r }); return r;
    },
    notify: notify, ref: ref
  };
  var IGNORE = /ResizeObserver loop|Script error\.?$|ipapi\.co|Failed to fetch|Load failed|NetworkError when attempting|AbortError|cancelled/i;
  function ours(file) { try { return !file || new URL(file, root.location.href).origin === root.location.origin; } catch (e) { return false; } }
  root.addEventListener('error', function (e) {
    if (!e || e.target !== root && e.target && e.target.tagName) return;      // a broken image / script tag is not an app error
    var m = String(e.message || ''); if (IGNORE.test(m) || !ours(e.filename)) return;
    handler.report(e.error || m, 'script');
  });
  root.addEventListener('unhandledrejection', function (e) {
    var m = String(e && e.reason && (e.reason.message || e.reason) || ''); if (!m || IGNORE.test(m)) return;
    var r = ref(); log({ ref: r, kind: 'unexpected', fn: 'promise', message: m });   // logged only: many are harmless (no notice)
  });
  root.addEventListener('offline', function () { if (!offlineNote || !offlineNote.parentNode) offlineNote = notify('offline', {}); });
  root.addEventListener('online', function () { if (offlineNote) { offlineNote.remove(); offlineNote = null; } recent = {}; notify('online', {}); });
  root.APSErrors = handler;
})(window);
