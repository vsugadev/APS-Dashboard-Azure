/*
 * APS Dashboard on Azure — v0.50.0 Global Processing Service (one for the whole dashboard). Loaded only when app setting
 * GLOBAL_PROCESSING=on (render.ts); without it nothing changes.
 *
 *   ProcessingStateManager   the registry of running operations (unique ids, status, threshold, progress)
 *   GlobalProcessingService  the single source of truth: startOperation / updateProgress / endOperation, display thresholds,
 *                            concurrency, timeouts, clean-up; window.APSProcessing is the ONE instance every tab uses
 *   GlobalProcessingOverlay  the ONE overlay element, added once to <body> (Tamil message, Avvaiyar portrait, progress)
 *   AzureBackgroundJobTracker for an operation that answers "started" and finishes later: polls a status call until a terminal
 *                            state (done / failed / cancelled), with timeout, network and sign-in handling
 *
 * Integration: every server call of the dashboard goes through google.script.run → public/aps-gas-shim.js call(). The shim asks
 * APSProcessing.fromCall(fn) when a call starts and ends that operation before the page's own success / failure handler runs (so
 * the overlay can never be left on). Only calls a person started (a click / key / form change in the last 1.5 s, or a follow-on
 * call while one of those is still running) are tracked; background polls (live status, chat, heartbeats) never show it.
 * Nothing is cancelled on the server: "Continue in background" only hides the overlay — a save that was sent still completes,
 * and its own message is shown by the page as before.
 */
(function (root) {
  'use strict';

  var DEFAULTS = {
    thresholdMs: 5000,          // show the overlay when an eligible operation has run this long
    gestureWindowMs: 1500,      // a call within this time of a click / key / change is "started by the person"
    chainWindowMs: 1500,        // …or within this time after such a call ended (a save followed by a reload)
    maxAgeMs: 10 * 60 * 1000,   // an operation still open after 10 min is closed as "timeout" (the request itself is not touched)
    slowAfterMs: 60 * 1000,     // after a minute the overlay says it is taking longer than usual
    // never tracked: background polls, heartbeats, panels with their own progress (Ask Suga chat), status checks
    exclude: /^(getRealtimeStatusSnapshot|getChatMessages|recordHeartbeat|recordDashboardSignOff|recordDashboardHeartbeat|getPresence\w*|azureReportDifference|sugaChat\w*|community\w*|getOnlineNow|transcriptStatus|smokeTestStatus|attendanceSqlStatus|getMyCountryPreference|ping\w*|keepAlive\w*)$/,
    thresholds: {}              // per-function display threshold in ms, e.g. { generateAppreciationCertificate: 2000 }
  };
  var TERMINAL = { done: 1, failed: 1, cancelled: 1, timeout: 1 };

  /* ------------------------------------------------------------------ ProcessingStateManager */
  function ProcessingStateManager() { this.ops = {}; this.seq = 0; }
  ProcessingStateManager.prototype.add = function (o) {
    var id = 'op-' + (++this.seq) + '-' + Math.random().toString(36).slice(2, 8);
    o.id = id; o.status = 'running'; this.ops[id] = o; return o;
  };
  ProcessingStateManager.prototype.get = function (id) { return this.ops[id] || null; };
  ProcessingStateManager.prototype.remove = function (id) { var o = this.ops[id]; delete this.ops[id]; return o || null; };
  ProcessingStateManager.prototype.list = function () { var a = [], k; for (k in this.ops) if (Object.prototype.hasOwnProperty.call(this.ops, k)) a.push(this.ops[k]); return a; };
  /** Operations the overlay is for now: eligible, past their threshold, not hidden by the person. */
  ProcessingStateManager.prototype.visible = function (now) {
    return this.list().filter(function (o) { return o.overlay && !o.dismissed && now - o.startedAt >= o.thresholdMs; });
  };
  ProcessingStateManager.prototype.size = function () { return this.list().length; };

  /* ------------------------------------------------------------------ GlobalProcessingService */
  function GlobalProcessingService(opts) {
    opts = opts || {};
    this.now = opts.now || function () { return Date.now(); };
    this.setTimer = opts.setTimeout || function (f, ms) { return setTimeout(f, ms); };
    this.clearTimer = opts.clearTimeout || function (h) { clearTimeout(h); };
    this.cfg = {}; var k; for (k in DEFAULTS) this.cfg[k] = DEFAULTS[k];
    this.cfg.thresholds = {};
    this.state = new ProcessingStateManager();
    this.listeners = [];
    this.timer = null; this.timerAt = 0;   // ONE timer: the next moment something changes (a threshold, a timeout, the clock tick)
    this.lastGestureAt = -Infinity; this.lastEligibleEndAt = -Infinity;
    this.shown = false;
  }
  GlobalProcessingService.prototype.configure = function (c) {
    c = c || {};
    if (c.thresholdMs > 0) this.cfg.thresholdMs = c.thresholdMs;
    if (c.maxAgeMs > 0) this.cfg.maxAgeMs = c.maxAgeMs;
    if (c.slowAfterMs > 0) this.cfg.slowAfterMs = c.slowAfterMs;
    if (c.exclude instanceof RegExp) this.cfg.exclude = c.exclude;
    if (c.thresholds && typeof c.thresholds === 'object') for (var f in c.thresholds) if (c.thresholds[f] > 0) this.cfg.thresholds[f] = c.thresholds[f];
    this.schedule();
  };
  GlobalProcessingService.prototype.subscribe = function (fn) { this.listeners.push(fn); var self = this; return function () { self.listeners = self.listeners.filter(function (x) { return x !== fn; }); }; };
  GlobalProcessingService.prototype.noteGesture = function () { this.lastGestureAt = this.now(); };

  /** Start an operation. opts: label, thresholdMs, overlay (default true), key (a duplicate key: a second start with the same key while
   *  one is running returns null — the caller should not start the work twice), kind ('call' | 'job' | 'task'). Returns the id. */
  GlobalProcessingService.prototype.startOperation = function (opts) {
    opts = opts || {};
    if (opts.key && this.isRunning(opts.key)) return null;
    var o = this.state.add({ label: String(opts.label || ''), key: opts.key || '', kind: opts.kind || 'task', overlay: opts.overlay !== false,
      thresholdMs: opts.thresholdMs > 0 ? opts.thresholdMs : this.cfg.thresholdMs, startedAt: this.now(), progress: null, detail: '', dismissed: false });
    this.schedule(); return o.id;
  };
  GlobalProcessingService.prototype.isRunning = function (key) { return this.state.list().some(function (o) { return o.key === key; }); };
  /** progress: 0–100 when the real progress is known, null for "indeterminate". */
  GlobalProcessingService.prototype.updateProgress = function (id, progress, detail) {
    var o = this.state.get(id); if (!o) return;
    o.progress = typeof progress === 'number' && isFinite(progress) ? Math.max(0, Math.min(100, progress)) : null;
    if (detail !== undefined) o.detail = String(detail || '').slice(0, 140);
    this.render();
  };
  /** End an operation: status done | failed | cancelled | timeout. Safe to call twice; ending one never ends another. */
  GlobalProcessingService.prototype.endOperation = function (id, status) {
    var o = this.state.remove(id); if (!o) return false;
    o.status = TERMINAL[status] ? status : 'done';
    if (o.overlay) this.lastEligibleEndAt = this.now();
    this.schedule(); return true;
  };
  /** Run fn (returning a promise) as one operation; the operation always ends (finally), whatever happens. */
  GlobalProcessingService.prototype.run = function (label, fn, opts) {
    var self = this, o = {}; for (var k in (opts || {})) o[k] = opts[k]; o.label = label;
    var id = this.startOperation(o), status = 'failed';
    return Promise.resolve().then(fn).then(function (v) { status = 'done'; return v; })['finally'](function () { if (id) self.endOperation(id, status); });
  };
  /** Called by the shim for every server call: an operation id when this call should be tracked, else null. */
  GlobalProcessingService.prototype.fromCall = function (fn) {
    fn = String(fn || '');
    if (this.cfg.exclude.test(fn)) return null;
    var t = this.now();
    var started = t - this.lastGestureAt <= this.cfg.gestureWindowMs;
    var chained = this.state.list().some(function (o) { return o.overlay && o.kind === 'call'; }) || t - this.lastEligibleEndAt <= this.cfg.chainWindowMs;
    if (!started && !chained) return null;
    return this.startOperation({ label: humanize(fn), kind: 'call', thresholdMs: this.cfg.thresholds[fn] });
  };
  /** "Continue in background": hide the overlay for the operations running now (they keep running; later ones show it again). */
  GlobalProcessingService.prototype.dismissVisible = function () {
    var t = this.now(); this.state.visible(t).forEach(function (o) { o.dismissed = true; }); this.schedule();
  };
  GlobalProcessingService.prototype.snapshot = function () {
    var t = this.now(), vis = this.state.visible(t), oldest = vis.reduce(function (m, o) { return Math.min(m, o.startedAt); }, t);
    var withProgress = vis.filter(function (o) { return o.progress !== null; });
    return { visible: vis.length > 0, count: vis.length, running: this.state.size(), elapsedMs: t - oldest, slow: vis.length > 0 && t - oldest >= this.cfg.slowAfterMs,
      label: vis.length ? vis[vis.length - 1].label : '', detail: vis.length ? vis[vis.length - 1].detail : '',
      progress: withProgress.length === vis.length && vis.length ? Math.round(withProgress.reduce(function (s, o) { return s + o.progress; }, 0) / vis.length) : null };
  };
  /** Close timed-out operations, work out the next moment anything can change, keep exactly one timer for it, and redraw. */
  GlobalProcessingService.prototype.schedule = function () {
    var self = this, t = this.now(), next = Infinity;
    this.state.list().forEach(function (o) {
      if (t - o.startedAt >= self.cfg.maxAgeMs) { self.state.remove(o.id); return; }  // never a permanent overlay
      next = Math.min(next, o.startedAt + self.cfg.maxAgeMs);
      if (o.overlay && !o.dismissed && t - o.startedAt < o.thresholdMs) next = Math.min(next, o.startedAt + o.thresholdMs);
    });
    if (this.state.visible(t).length) next = Math.min(next, t + 1000);                 // the elapsed-seconds clock while shown
    if (this.timer !== null && (next === Infinity || next !== this.timerAt)) { this.clearTimer(this.timer); this.timer = null; }
    if (next !== Infinity && this.timer === null) { this.timerAt = next; this.timer = this.setTimer(function () { self.timer = null; self.schedule(); }, Math.max(0, next - t)); }
    this.render();
  };
  GlobalProcessingService.prototype.render = function () {
    var s = this.snapshot(); this.shown = s.visible;
    this.listeners.forEach(function (fn) { try { fn(s); } catch (e) { /* a listener never breaks the service */ } });
  };

  function humanize(fn) {
    var w = String(fn).replace(/^(get|load|fetch)(?=[A-Z])/, '$1 ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
    return w.charAt(0).toUpperCase() + w.slice(1);
  }

  /* ------------------------------------------------------------------ AzureBackgroundJobTracker */
  /** track({ label, poll: () => Promise<{ state: 'running'|'done'|'failed'|'cancelled', progress?: number, detail?: string }>,
   *          intervalMs = 3000, timeoutMs = 15 min, maxFailures = 5 }) → Promise of the final status object.
   *  The overlay stays until the job reaches a terminal state. A 202 / "started" answer is NOT the end. Network down → waits for
   *  the browser to be online again; "sign in" / SESSION_EXPIRED → stops at once (failed) so the page's sign-in prompt can show. */
  function AzureBackgroundJobTracker(service, env) {
    this.svc = service; env = env || {};
    this.online = env.online || function () { return typeof navigator === 'undefined' || navigator.onLine !== false; };
    this.wait = env.wait || function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  }
  AzureBackgroundJobTracker.prototype.track = function (o) {
    var svc = this.svc, self = this, interval = o.intervalMs > 0 ? o.intervalMs : 3000, timeout = o.timeoutMs > 0 ? o.timeoutMs : 15 * 60 * 1000;
    var maxFail = o.maxFailures > 0 ? o.maxFailures : 5, fails = 0, started = svc.now();
    var id = svc.startOperation({ label: o.label || 'Background job', kind: 'job', thresholdMs: o.thresholdMs, key: o.key });
    if (id === null) return Promise.resolve({ state: 'duplicate' });
    var final = { state: 'failed', error: '' };
    function step() {
      if (svc.now() - started >= timeout) { final = { state: 'timeout', error: 'The job did not finish in time.' }; return null; }
      if (!self.online()) return self.wait(interval).then(step);
      return Promise.resolve().then(o.poll).then(function (r) {
        fails = 0; r = r || {};
        if (typeof r.progress === 'number') svc.updateProgress(id, r.progress, r.detail); else if (r.detail) svc.updateProgress(id, null, r.detail);
        if (TERMINAL[r.state]) { final = r; return null; }
        return self.wait(interval).then(step);
      }, function (e) {
        var m = String((e && e.message) || e || '');
        if (/SESSION_EXPIRED|sign in|signed out|not signed/i.test(m)) { final = { state: 'failed', error: m }; return null; }
        if (++fails >= maxFail) { final = { state: 'failed', error: m || 'The job status could not be read.' }; return null; }
        return self.wait(Math.min(interval * Math.pow(2, fails), 30000)).then(step);
      });
    }
    return Promise.resolve().then(step)['finally'](function () { svc.endOperation(id, final.state === 'done' ? 'done' : final.state === 'cancelled' ? 'cancelled' : final.state === 'timeout' ? 'timeout' : 'failed'); })
      .then(function () { return final; });
  };

  /* ------------------------------------------------------------------ GlobalProcessingOverlay (browser only) */
  var TEXT = {
    title: 'தயவுசெய்து காத்திருக்கவும்!',
    sub: 'உங்கள் கோரிக்கை செயலாக்கப்பட்டு வருகிறது.',
    proverb: 'பொறுத்தார் பூமி ஆள்வார்',
    meaning: 'அவசரப்படாமல் நிதானத்துடனும் பொறுமையுடனும் செயல்படுபவர்களே வாழ்வில் உயர்ந்த நிலையை அடைவார்கள்.',
    patience: 'பொறுமை வெற்றிக்கு வழிவகுக்கும். உங்கள் செயலாக்கம் நிறைவடையும் வரை காத்திருக்கவும்.',
    slow: 'வழக்கத்தை விட அதிக நேரம் ஆகிறது — இன்னும் செயலாக்கப்படுகிறது.'
  };
  function GlobalProcessingOverlay(doc, svc, portrait) { this.doc = doc; this.svc = svc; this.portrait = portrait; this.el = null; this.prevFocus = null; this.announced = ''; }
  GlobalProcessingOverlay.prototype.css = function () {
    var s = this.doc.createElement('style'); s.id = 'apsProcessingCss';
    s.textContent = [
      '#apsProcessingOverlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(32,10,10,.55);opacity:0;visibility:hidden;transition:opacity .25s ease,visibility .25s}',
      '#apsProcessingOverlay.on{opacity:1;visibility:visible}',
      '#apsProcessingOverlay .apsp-dlg{background:#fffaf1;border-radius:18px;max-width:440px;width:100%;max-height:calc(100vh - 32px);overflow:auto;padding:22px 22px 18px;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.35);border-top:6px solid var(--aps-primary,#400000);transform:translateY(10px) scale(.98);transition:transform .25s ease;font-family:"Noto Serif Tamil","Noto Sans Tamil","Latha","Nirmala UI",serif;color:#2b1b0e}',
      '#apsProcessingOverlay.on .apsp-dlg{transform:none}',
      '.apsp-title{font-size:22px;font-weight:700;color:var(--aps-primary,#400000);margin:0 0 4px}',
      '.apsp-sub{font-size:15px;margin:0 0 12px;color:#4a3626}',
      '.apsp-pic{position:relative;width:150px;height:150px;margin:0 auto 10px}',
      '.apsp-pic img{width:150px;height:150px;border-radius:50%;object-fit:cover;object-position:50% 20%;display:block;border:4px solid #c8962e;background:#f7ecd9}',
      '.apsp-ring{position:absolute;inset:-8px;border-radius:50%;border:3px solid transparent;border-top-color:var(--aps-primary,#400000);border-right-color:#c8962e;animation:apsp-spin 1.1s linear infinite}',
      '@keyframes apsp-spin{to{transform:rotate(360deg)}}',
      '.apsp-proverb{font-size:20px;font-weight:700;color:#8a3b12;margin:6px 0 4px}',
      '.apsp-meaning,.apsp-patience{font-size:14px;line-height:1.6;margin:4px 0;color:#3a2a1a}',
      '.apsp-bar{position:relative;height:8px;border-radius:99px;background:#f0e2c8;overflow:hidden;margin:14px 0 6px}',
      '.apsp-bar i{position:absolute;top:0;bottom:0;left:0;width:35%;border-radius:99px;background:linear-gradient(90deg,var(--aps-primary,#400000),#c8962e);animation:apsp-ind 1.4s ease-in-out infinite}',
      '.apsp-bar.det i{animation:none;transition:width .3s ease}',
      '@keyframes apsp-ind{0%{left:-35%}100%{left:100%}}',
      '.apsp-meta{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-size:12px;color:#6b5a48;min-height:16px}',
      '.apsp-slow{font-size:13px;color:#b5321f;margin-top:4px}',
      '.apsp-bg{margin-top:12px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;border:1px solid #d9c3a0;background:#fff;color:var(--aps-primary,#400000);border-radius:999px;padding:7px 14px;font-size:13px;font-weight:600;cursor:pointer}',
      '.apsp-bg:focus-visible{outline:3px solid #c8962e;outline-offset:2px}',
      '.apsp-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
      '@media (max-width:480px){.apsp-title{font-size:19px}.apsp-pic,.apsp-pic img{width:120px;height:120px}.apsp-proverb{font-size:18px}}',
      '@media (prefers-reduced-motion:reduce){.apsp-ring,.apsp-bar i{animation-duration:4s}#apsProcessingOverlay,.apsp-dlg{transition:none}}'
    ].join('\n');
    this.doc.head.appendChild(s);
  };
  GlobalProcessingOverlay.prototype.build = function () {
    if (this.el) return this.el;
    var d = this.doc, self = this;
    if (d.getElementById('apsProcessingOverlay')) { this.el = d.getElementById('apsProcessingOverlay'); return this.el; } // exactly one
    this.css();
    function el(tag, cls, text) { var e = d.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
    var ov = el('div'); ov.id = 'apsProcessingOverlay'; ov.setAttribute('aria-hidden', 'true');
    var dlg = el('div', 'apsp-dlg'); dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-labelledby', 'apspTitle'); dlg.setAttribute('aria-describedby', 'apspSub'); dlg.lang = 'ta';
    var t = el('h2', 'apsp-title', TEXT.title); t.id = 'apspTitle'; dlg.appendChild(t);
    var sb = el('p', 'apsp-sub', TEXT.sub); sb.id = 'apspSub'; dlg.appendChild(sb);
    var pic = el('div', 'apsp-pic'), img = el('img'); img.alt = 'ஔவையார் (Avvaiyar)'; img.src = this.portrait; img.width = 150; img.height = 150; img.decoding = 'async';
    img.onerror = function () { if (img.src.indexOf('/community/avvaiyar.svg') < 0) img.src = '/community/avvaiyar.svg'; };
    pic.appendChild(img); pic.appendChild(el('span', 'apsp-ring')); dlg.appendChild(pic);
    dlg.appendChild(el('p', 'apsp-proverb', TEXT.proverb));
    dlg.appendChild(el('p', 'apsp-meaning', TEXT.meaning));
    dlg.appendChild(el('p', 'apsp-patience', TEXT.patience));
    var bar = el('div', 'apsp-bar'); bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', 'செயலாக்க நிலை'); bar.appendChild(el('i')); dlg.appendChild(bar);
    dlg.appendChild(el('div', 'apsp-meta')); var slow = el('div', 'apsp-slow', TEXT.slow); slow.hidden = true; dlg.appendChild(slow);
    var bg = el('button', 'apsp-bg', 'Continue in background'); bg.type = 'button'; bg.lang = 'en';
    bg.title = 'Hide this message. The request keeps running and the page shows its result when it is done.';
    bg.onclick = function () { self.svc.dismissVisible(); }; dlg.appendChild(bg);
    var live = el('div', 'apsp-sr'); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); ov.appendChild(live);
    ov.appendChild(dlg);
    ov.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); self.svc.dismissVisible(); } if (e.key === 'Tab') { e.preventDefault(); bg.focus(); } });
    d.body.appendChild(ov); this.el = ov; return ov;
  };
  GlobalProcessingOverlay.prototype.update = function (s) {
    if (!s.visible && !this.el) return;
    var ov = this.build(), d = this.doc;
    var was = ov.classList.contains('on');
    if (s.visible) {
      var sec = Math.floor(s.elapsedMs / 1000);
      ov.querySelector('.apsp-meta').textContent = (s.label ? s.label + ' · ' : '') + sec + ' s' + (s.count > 1 ? ' · ' + s.count + ' tasks' : '') + (s.detail ? ' · ' + s.detail : '');
      ov.querySelector('.apsp-slow').hidden = !s.slow;
      var bar = ov.querySelector('.apsp-bar'), fill = bar.querySelector('i');
      if (s.progress === null) { bar.classList.remove('det'); fill.style.width = ''; bar.removeAttribute('aria-valuenow'); }
      else { bar.classList.add('det'); fill.style.width = s.progress + '%'; bar.setAttribute('aria-valuenow', String(s.progress)); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); }
      if (!was) {
        ov.classList.add('on'); ov.setAttribute('aria-hidden', 'false');
        this.prevFocus = d.activeElement; try { ov.querySelector('.apsp-bg').focus({ preventScroll: true }); } catch (e) { /* old browser */ }
        this.say(TEXT.title + ' ' + TEXT.sub);
      } else if (s.progress !== null && s.progress % 25 === 0) this.say(s.progress + '%');
    } else if (was) {
      ov.classList.remove('on'); ov.setAttribute('aria-hidden', 'true');
      this.say('முடிந்தது'); // "done"
      var p = this.prevFocus; this.prevFocus = null; if (p && p.focus && d.contains(p)) { try { p.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
    }
  };
  GlobalProcessingOverlay.prototype.say = function (text) { if (!this.el || this.announced === text) return; this.announced = text; this.el.querySelector('.apsp-sr').textContent = text; };

  /* ------------------------------------------------------------------ the single instance */
  var classes = { ProcessingStateManager: ProcessingStateManager, GlobalProcessingService: GlobalProcessingService, AzureBackgroundJobTracker: AzureBackgroundJobTracker, GlobalProcessingOverlay: GlobalProcessingOverlay, TEXT: TEXT, DEFAULTS: DEFAULTS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = classes; return; }   // Node tests
  if (root.APSProcessing) return;                                                                // one instance only
  var svc = new GlobalProcessingService();
  var script = root.document && root.document.currentScript;
  var portrait = (script && /^(https:\/\/[^\s"'<>]+|\/community\/[a-z]+\.(svg|jpg))$/.test(script.getAttribute('data-portrait') || '')) ? script.getAttribute('data-portrait') : '/community/avvaiyar.jpg'; // v0.51.1: the APS-supplied portrait (the illustration is the fallback)
  var tracker = new AzureBackgroundJobTracker(svc);
  svc.trackJob = function (o) { return tracker.track(o); };
  root.APSProcessing = svc;
  root.__APSProcessingClasses = classes;
  ['click', 'keydown', 'submit', 'change'].forEach(function (ev) {
    root.document.addEventListener(ev, function (e) { if (ev !== 'keydown' || e.key === 'Enter' || e.key === ' ') svc.noteGesture(); }, true);
  });
  function attach() { var ov = new GlobalProcessingOverlay(root.document, svc, portrait); svc.subscribe(function (s) { ov.update(s); }); var img = new Image(); img.src = portrait; /* warm the cache */ }
  if (root.document.body) attach(); else root.document.addEventListener('DOMContentLoaded', attach);
})(typeof window !== 'undefined' ? window : this);
