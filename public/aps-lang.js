/*
 * v0.57.0 — Tamil / English language switch, Stage 1 (docs/TAMIL_TOGGLE_PLAN.md). Added by the Azure page only when the app setting
 * LANG_TOGGLE=on (render.ts); with it off the dashboard is exactly as before. Display only: roles and permissions stay on the server.
 *  - "தமிழ் | English" next to Sign Out (a small floating pill when Sign Out is not on screen, e.g. the sign-in page).
 *  - The choice is kept in this browser (localStorage 'aps_lang'; works without it).
 *  - Word list /i18n/ta.json: [{ en, ta }] (teacher-checked; built from docs/i18n/APS_Tamil_word_list_Stage1.xlsx by tools/i18n-build.py).
 *  - Only text that EXACTLY matches an entry is swapped (an emoji / symbol in front is kept), plus placeholder / title / aria-label / data-tooltip (the dashboard's own tooltips) —
 *    so names, class names, APS IDs and table data are never touched. Text that loads later is handled too (MutationObserver).
 *  - Switching back to English puts every original text back.
 */
(function () {
  'use strict';
  if (window.__apsLangLoaded) return; window.__apsLangLoaded = true;
  var KEY = 'aps_lang', ATTRS = ['placeholder', 'title', 'aria-label', 'data-tooltip'], SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1, CODE: 1, PRE: 1, svg: 1, SVG: 1 };
  var map = null, lang = 'en', origText = new WeakMap(), origAttr = new WeakMap(), touched = new Set(), obs = null, queued = [], raf = 0;
  function getPref() { try { return localStorage.getItem(KEY) === 'ta' ? 'ta' : 'en'; } catch (e) { return 'en'; } }
  function setPref(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* not kept in this browser */ } }
  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  // "🎮 Kahoot Games" → prefix "🎮 ", core "Kahoot Games"; trailing ":" kept too
  var LEAD = /^[\s  -⯿\uD800-􏰀-\uDFFF️‍•·|\-–—→←↻⤓✓✔✕×*#+()\[\]]+/;
  function lookup(text) {
    if (!map) return null;
    var raw = String(text); if (!/[A-Za-z]/.test(raw)) return null;
    var lead = (raw.match(LEAD) || [''])[0], rest = raw.slice(lead.length), tail = (rest.match(/[\s:]*$/) || [''])[0], core = norm(rest.slice(0, rest.length - tail.length));
    var ta = map.get(core) || map.get(core.toLowerCase());
    if (!ta) { // v0.57.10: "<known text> (<suffix>)" — e.g. the dashboard title with the role "(Teacher)"; the suffix is translated when known, else kept
      var m = /^(.*\S)\s*\(([^()]+)\)$/.exec(core), base = m && (map.get(m[1]) || map.get(m[1].toLowerCase()));
      if (base) ta = base + ' (' + (map.get(m[2]) || map.get(m[2].toLowerCase()) || m[2]) + ')';
    }
    return ta ? lead + ta + tail : null;
  }
  function skipEl(el) {
    for (var e = el; e && e.nodeType === 1; e = e.parentNode) { if (SKIP[e.nodeName] || e.isContentEditable || (e.hasAttribute && e.hasAttribute('data-no-i18n'))) return true; }
    return false;
  }
  function doText(node) {
    if (!node.parentNode || skipEl(node.parentNode)) return;
    var cur = node.nodeValue, had = origText.has(node), orig = had ? origText.get(node) : null;
    if (lang === 'ta') {
      if (had && cur === lookup(orig)) return;            // already in Tamil
      var ta = lookup(cur);                                // new text, or the page changed it since
      if (!ta) { if (had) { origText.delete(node); touched.delete(node); } return; }
      origText.set(node, cur); touched.add(node); node.nodeValue = ta;
    } else if (had) {
      if (cur === lookup(orig)) node.nodeValue = orig;     // put the English back (unless the page replaced it)
      origText.delete(node); touched.delete(node);
    }
  }
  function doAttrs(el) {
    if (skipEl(el)) return;
    var saved = origAttr.get(el) || {};
    ATTRS.forEach(function (a) {
      if (!el.hasAttribute(a)) return;
      var v = el.getAttribute(a), had = saved[a] !== undefined;
      if (lang === 'ta') {
        if (had && v === lookup(saved[a])) return;
        var ta = lookup(v); if (ta) { saved[a] = v; el.setAttribute(a, ta); } else if (had) delete saved[a];
      } else if (had) { if (v === lookup(saved[a])) el.setAttribute(a, saved[a]); delete saved[a]; }
    });
    if (Object.keys(saved).length) { origAttr.set(el, saved); touched.add(el); } else { origAttr.delete(el); touched.delete(el); }
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 || SKIP[root.nodeName]) return;
    doAttrs(root);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: function (n) { return n.nodeType === 1 && SKIP[n.nodeName] ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
    var n; while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
  }
  function flush() { raf = 0; var q = queued; queued = []; pause(function () { q.forEach(walk); }); }
  function pause(fn) { if (obs) obs.disconnect(); try { fn(); } finally { if (obs) obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS }); } }
  function watch() {
    if (obs || !window.MutationObserver) return;
    obs = new MutationObserver(function (list) {
      if (lang !== 'ta') return;
      list.forEach(function (m) { if (m.type === 'childList') m.addedNodes.forEach(function (x) { queued.push(x); }); else queued.push(m.target); });
      if (!raf) raf = requestAnimationFrame(flush);
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  function apply(v) {
    lang = v === 'ta' ? 'ta' : 'en';
    document.documentElement.classList.toggle('aps-ta', lang === 'ta');
    document.documentElement.setAttribute('lang', lang === 'ta' ? 'ta' : 'en');
    if (lang === 'ta') pause(function () { walk(document.body); });
    else pause(function () { Array.from(touched).forEach(function (n) { if (n.nodeType === 3) doText(n); else doAttrs(n); }); });
    paint();
  }
  // ---- the switch ----
  var sw = null;
  function paint() { if (!sw) return; sw.querySelectorAll('button').forEach(function (b) { var on = b.getAttribute('data-l') === lang; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }); }
  function choose(v) {
    if (v === 'ta' && !map) { load(function () { choose('ta'); }); return; }
    setPref(v); apply(v);
  }
  function makeSwitch() {
    sw = document.createElement('div'); sw.className = 'aps-lang-sw'; sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', 'Language · மொழி'); sw.setAttribute('data-no-i18n', '');
    sw.innerHTML = '<button type="button" data-l="ta" lang="ta">தமிழ்</button><span aria-hidden="true">|</span><button type="button" data-l="en" lang="en">English</button>';
    sw.addEventListener('click', function (e) { var b = e.target.closest('button[data-l]'); if (b) choose(b.getAttribute('data-l')); });
    place(); paint();
  }
  function place() {
    var so = document.getElementById('apsSignOutBtn');
    var visible = so && so.offsetParent !== null;
    if (visible && sw.parentNode !== so.parentNode) { sw.classList.remove('float'); so.parentNode.insertBefore(sw, so); }
    else if (!visible && !sw.classList.contains('float')) { sw.classList.add('float'); document.body.appendChild(sw); }
  }
  var css = '.aps-lang-sw{display:inline-flex;align-items:center;gap:2px;border:1px solid #d0d7e2;border-radius:20px;padding:2px;background:#fff;font:600 13px Roboto,Arial,sans-serif;margin-right:8px;vertical-align:middle}' +
    '.aps-lang-sw button{border:0;background:none;padding:5px 10px;border-radius:16px;cursor:pointer;color:#3c4043;font:inherit}.aps-lang-sw button.on{background:#7a0019;color:#fff}' +
    '.aps-lang-sw span{color:#bbb}.aps-lang-sw button:focus-visible{outline:2px solid #1a73e8;outline-offset:1px}' +
    '.aps-lang-sw.float{position:fixed;top:10px;right:12px;z-index:2147483000;box-shadow:0 2px 10px rgba(0,0,0,.12);margin:0}' +
    'html.aps-ta body{font-family:Roboto,"Noto Sans Tamil","Latha","Nirmala UI",Arial,sans-serif}' +
    'html.aps-ta .view-tab,html.aps-ta .gtr-btn,html.aps-ta button{white-space:normal;line-height:1.25}' +
    '@media (max-width:600px){.aps-lang-sw button{padding:5px 8px}}';
  function load(done) {
    fetch('/i18n/ta.json', { credentials: 'same-origin', cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : []; }).then(function (list) {
      map = new Map(); (Array.isArray(list) ? list : []).forEach(function (x) { if (x && x.en && x.ta) { var k = norm(x.en); map.set(k, String(x.ta)); if (!map.has(k.toLowerCase())) map.set(k.toLowerCase(), String(x.ta)); } });
      done && done();
    }, function () { map = new Map(); done && done(); });
  }
  function start() {
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    makeSwitch(); watch();
    setInterval(place, 1500); // Sign Out appears after sign-in / moves with the merged header
    if (getPref() === 'ta') load(function () { apply('ta'); });
    window.apsLang = { set: choose, get: function () { return lang; }, translate: lookup }; // tests / other scripts
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
