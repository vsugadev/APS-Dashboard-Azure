/*
 * google.script.run shim for the APS Dashboard on Azure.
 * Dashboard.html was written for Apps Script and calls google.script.run.withSuccessHandler(..).fn(args) — this file
 * provides the same object, sending each call to the Azure API (POST /api/run/<fn>) instead. Nothing in
 * Dashboard.html changes. Errors arrive as Error objects with the server's message, so SESSION_EXPIRED handling and
 * every failure handler behave as before. Loaded first in <head>.
 */
(function () {
  'use strict';
  var lastToken = null; // v0.21.0: the session token the page sends first in every call (used by "Report a difference")
  function call(name, args, onOk, onErr, userObject, hasUser) {
    var done = false;
    if (args && typeof args[0] === 'string' && args[0].length >= 20 && name !== 'azureReportDifference') lastToken = args[0];
    // v0.50.0 Global Processing Service (public/aps-processing.js, only with GLOBAL_PROCESSING=on): one operation per call a person
    // started; it is ended BEFORE the page's own handler runs, on every path, so the overlay can never stay on.
    var op = null;
    try { if (window.APSProcessing && typeof window.APSProcessing.fromCall === 'function') op = window.APSProcessing.fromCall(name); } catch (e) { op = null; }
    function finish(status) { if (op === null) return; var id = op; op = null; try { window.APSProcessing.endOperation(id, status); } catch (e) { /* never breaks the call */ } }
    var httpStatus = 0;
    function fail(msg) {
      finish('failed'); if (done) return; done = true;
      // v0.51.0 GlobalErrorHandler (public/aps-errors.js, only with ERROR_NOTICES=on): a notice + reference ID for no connection / server errors
      try { if (window.APSErrors && typeof window.APSErrors.callFailed === 'function') window.APSErrors.callFailed(name, msg, httpStatus); } catch (e) { /* never breaks the call */ }
      if (typeof onErr === 'function') onErr(new Error(msg), hasUser ? userObject : undefined);
    }
    var body;
    try { body = JSON.stringify({ args: args }); } catch (e) { finish('failed'); throw e; }
    fetch('/api/run/' + encodeURIComponent(name), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-APS-Client': 'dashboard' },
      body: body
    }).then(function (res) {
      httpStatus = res.status;
      return res.json().catch(function () { return { err: 'Server error (' + res.status + ').' }; });
    }).then(function (r) {
      if (done) return;
      if (r && Object.prototype.hasOwnProperty.call(r, 'err')) { fail(String(r.err)); return; }
      done = true; finish('done');
      if (typeof onOk === 'function') onOk(r ? r.ok : null, hasUser ? userObject : undefined);
    }).catch(function () { if (!done) httpStatus = 0; fail('Network error — please check your connection and try again.'); });
  }
  // v0.65.1 central polling (browser side): READ calls (get…) are
  //  - shared: the same read (same name + same arguments) already on its way is not sent again — every caller gets that one answer;
  //  - held while this tab is hidden (another tab / minimized window): sent once when the tab is shown again, so a tab nobody looks
  //    at adds no load. Changes (saves) are never held or shared. The server answers live Google Meet status from ONE central check.
  var readsInFlight = {}, heldReads = [];
  function isRead(name) { return /^get[A-Z]/.test(String(name)); }
  function callShared(name, args, onOk, onErr, userObject, hasUser) {
    if (!isRead(name)) { call(name, args, onOk, onErr, userObject, hasUser); return; }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { heldReads.push([name, args, onOk, onErr, userObject, hasUser]); return; }
    var key; try { key = name + '|' + JSON.stringify(args); } catch (e) { call(name, args, onOk, onErr, userObject, hasUser); return; }
    var waiting = readsInFlight[key];
    if (waiting) { waiting.push([onOk, onErr, userObject, hasUser]); return; }
    waiting = readsInFlight[key] = [[onOk, onErr, userObject, hasUser]];
    call(name, args, function (v) {
      delete readsInFlight[key];
      waiting.forEach(function (w) { if (typeof w[0] === 'function') { try { w[0](v, w[3] ? w[2] : undefined); } catch (e) { setTimeout(function () { throw e; }); } } });
    }, function (err) {
      delete readsInFlight[key];
      waiting.forEach(function (w) { if (typeof w[1] === 'function') { try { w[1](err, w[3] ? w[2] : undefined); } catch (e) { setTimeout(function () { throw e; }); } } });
    }, undefined, false);
  }
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' || !heldReads.length) return;
    var list = heldReads; heldReads = [];
    list.forEach(function (x) { callShared(x[0], x[1], x[2], x[3], x[4], x[5]); });
  });
  function runner(onOk, onErr, userObject, hasUser) {
    return new Proxy({}, {
      get: function (_t, prop) {
        if (prop === 'withSuccessHandler') return function (h) { return runner(h, onErr, userObject, hasUser); };
        if (prop === 'withFailureHandler') return function (h) { return runner(onOk, h, userObject, hasUser); };
        if (prop === 'withUserObject') return function (u) { return runner(onOk, onErr, u, true); };
        if (typeof prop !== 'string' || prop === 'then') return undefined;
        return function () { callShared(prop, Array.prototype.slice.call(arguments), onOk, onErr, userObject, hasUser); };
      }
    });
  }
  function params() {
    var p = {}, ps = {};
    new URLSearchParams(window.location.search).forEach(function (v, k) { if (!(k in p)) p[k] = v; (ps[k] = ps[k] || []).push(v); });
    return { parameter: p, parameters: ps };
  }
  // After the Google sign-in callback the address bar holds ?code=…&state=… (single-use, already handled by the server
  // when this page was built). Remove them so a reload does not re-send a used code ("sign-in expired") and the code
  // does not stay in browser history or bookmarks. A ?ticket= deep link is kept. The page never reads these values.
  try {
    var q0 = new URLSearchParams(window.location.search);
    var oauthKeys = ['code', 'state', 'scope', 'authuser', 'hd', 'prompt', 'iss', 'error', 'error_description'];
    if (q0.has('code') || q0.has('state') || q0.has('error')) {
      oauthKeys.forEach(function (k) { q0.delete(k); });
      var rest = q0.toString();
      history.replaceState(history.state, '', window.location.pathname + (rest ? '?' + rest : '') + window.location.hash);
    }
  } catch (e) { /* older browser: leave the address as it is */ }
  /** v0.21.0 parallel run: public/aps-parallel.js reports a difference with the page's own session. */
  window.apsAzureReport = function (payload, onOk, onErr) {
    if (!lastToken) { onErr(new Error('Please sign in first, then report the difference.')); return; }
    call('azureReportDifference', [lastToken, payload], onOk, onErr, undefined, false);
  };
  /** v0.40.0 Attendance in Azure SQL panel (public/aps-att-sql.js): Admin / Super Admin only — the server checks the role. */
  window.apsAttSql = {
    status: function (onOk, onErr) { if (!lastToken) { onErr(new Error('not signed in')); return; } call('attendanceSqlStatus', [lastToken], onOk, onErr, undefined, false); },
    checkNow: function (onOk, onErr) { if (!lastToken) { onErr(new Error('not signed in')); return; } call('attendanceSqlCheckNow', [lastToken], onOk, onErr, undefined, false); }
  };
  /** v0.47.0 go-live smoke test (public/aps-smoke.js): Admin / Super Admin — the server checks the role. */
  window.apsSmoke = {
    status: function (onOk, onErr) { if (!lastToken) { onErr(new Error('not signed in')); return; } call('smokeTestStatus', [lastToken], onOk, onErr, undefined, false); },
    run: function (onOk, onErr) { if (!lastToken) { onErr(new Error('not signed in')); return; } call('smokeTestRun', [lastToken], onOk, onErr, undefined, false); }
  };
  /** v0.46.0 Student Transcript tab (public/aps-transcript.js): only the transcript* calls, with the page's own session. */
  window.apsTranscript = {
    call: function (fn, args, onOk, onErr) { if (!/^transcript[A-Za-z]+$/.test(String(fn))) { onErr(new Error('not allowed')); return; } if (!lastToken) { onErr(new Error('Please sign in first.')); return; } call(fn, [lastToken].concat(args || []), onOk, onErr, undefined, false); }
  };
  /** v0.58.0 Google Workspace User Management (public/aps-workspace.js): only the workspace* calls; the server checks the role on every call. */
  /** v0.59.0 Weekly Availability (public/aps-weekly-confirm.js): only the weeklyConfirm* calls; the server checks the role and scope on every call. */
  window.apsWeeklyConfirm = {
    call: function (fn, args, onOk, onErr) { if (!/^weeklyConfirm[A-Za-z]+$/.test(String(fn))) { onErr(new Error('not allowed')); return; } if (!lastToken) { onErr(new Error('Please sign in first.')); return; } call(fn, [lastToken].concat(args || []), onOk, onErr, undefined, false); }
  };
  /** v0.65.0 Contact & Emergency Information (public/aps-contact.js): only the contact* calls; the server uses the session e-mail, never one from the page. */
  window.apsAttExport = { // v0.67.3 Weekly Attendance export: only attExport* calls
    call: function (fn, args, onOk, onErr) { if (!/^attExport[A-Za-z]+$/.test(String(fn))) { onErr(new Error('not allowed')); return; } if (!lastToken) { onErr(new Error('Please sign in first.')); return; } call(fn, [lastToken].concat(args || []), onOk, onErr, undefined, false); }
  };
  window.apsLiveBoard = { // v0.67.0 Live Class Board: only liveBoard* calls (the server checks role and Nilai on every call)
    call: function (fn, args, onOk, onErr) { if (!/^liveBoard[A-Za-z]+$/.test(String(fn))) { onErr(new Error('not allowed')); return; } if (!lastToken) { onErr(new Error('Please sign in first.')); return; } call(fn, [lastToken].concat(args || []), onOk, onErr, undefined, false); }
  };
  window.apsContact = {
    call: function (fn, args, onOk, onErr) { if (!/^contact[A-Za-z]+$/.test(String(fn))) { onErr(new Error('not allowed')); return; } if (!lastToken) { onErr(new Error('Please sign in first.')); return; } call(fn, [lastToken].concat(args || []), onOk, onErr, undefined, false); }
  };
  window.apsWorkspace = {
    call: function (fn, args, onOk, onErr) { if (!/^workspace[A-Za-z]+$/.test(String(fn))) { onErr(new Error('not allowed')); return; } if (!lastToken) { onErr(new Error('Please sign in first.')); return; } call(fn, [lastToken].concat(args || []), onOk, onErr, undefined, false); }
  };
  /** v0.54.0 merged header + online-now badge (public/aps-header.js): only getOnlineNow; the server answers { allowed: false } to everyone but Admin / Super Admin. */
  window.apsHeader = {
    ready: function () { return !!lastToken; },
    online: function (onOk, onErr) { if (!lastToken) { onErr(new Error('not signed in')); return; } call('getOnlineNow', [lastToken], onOk, onErr, undefined, false); }
  };
  /** v0.49.0 Community & Culture card (public/aps-community.js): only the community* calls, with the page's own session. */
  window.apsCommunity = {
    ready: function () { return !!lastToken; },
    call: function (fn, args, onOk, onErr) { if (!/^community[A-Za-z]+$/.test(String(fn))) { onErr(new Error('not allowed')); return; } if (!lastToken) { onErr(new Error('Please sign in first.')); return; } call(fn, [lastToken].concat(args || []), onOk, onErr, undefined, false); }
  };
  /** v0.38.0 Agent Suga chat panel (public/aps-suga.js): the same session as the page's own calls; nothing before sign-in. */
  window.apsSuga = {
    ready: function () { return !!lastToken; },
    status: function (onOk, onErr) { if (!lastToken) { onErr(new Error('not signed in')); return; } call('sugaChatStatus', [lastToken], onOk, onErr, undefined, false); },
    ask: function (question, history, onOk, onErr, opts) { if (!lastToken) { onErr(new Error('Please sign in first.')); return; } call('sugaChat', [lastToken, question, history || [], opts || {}], onOk, onErr, undefined, false); }
  };
  window.google = window.google || {};
  window.google.script = {
    run: runner(null, null, undefined, false),
    url: { getLocation: function (cb) { var q = params(); cb({ hash: window.location.hash.replace(/^#/, ''), parameter: q.parameter, parameters: q.parameters }); } },
    history: {
      push: function (state, query, hash) { try { history.pushState(state || null, '', (query ? '?' + new URLSearchParams(query) : window.location.search) + (hash ? '#' + hash : '')); } catch (e) {} },
      replace: function (state, query, hash) { try { history.replaceState(state || null, '', (query ? '?' + new URLSearchParams(query) : window.location.search) + (hash ? '#' + hash : '')); } catch (e) {} },
      setChangeHandler: function (fn) { window.addEventListener('popstate', function (e) { var q = params(); fn({ state: e.state, location: { parameter: q.parameter, parameters: q.parameters, hash: window.location.hash.replace(/^#/, '') } }); }); }
    },
    host: { close: function () {}, setHeight: function () {}, setWidth: function () {}, editor: { focus: function () {} } }
  };
})();
