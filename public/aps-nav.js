/*
 * APS Dashboard on Azure — v0.60.0 compact header, grouped menus and phone menu (NAV_V2=on). PRESENTATION ONLY.
 * Added by the Azure page only (render.ts); the Apps Script dashboard is unchanged, and NAV_V2=off gives today's layout back at once.
 *
 * One source of truth: every menu item (desktop menus, phone menu, quick access, breadcrumb) clicks the EXISTING tab or sub-tab button
 * (same id, same click handler, same server checks). An item is shown only while that button is shown to this person today, so role
 * visibility never changes. Existing elements are only moved or restyled (ids, links and handlers unchanged), never removed:
 *   - the old tab bar (.view-tabs) is hidden and stays in the page (other scripts and the Dashboard keep using its buttons);
 *   - the six header buttons move into the menu bar (Calendar · Syllabus · Live Tech Support inline, the rest under "More");
 *   - the Daily Thirukkural card (aps-community.js) moves into a right-hand column on the Classes page (#apsNavAside);
 *   - the two search boxes become ONE box (class, teacher or student by name, e-mail or APSID): it drives the same hidden #search /
 *     #studentSearch inputs through the Dashboard's own search, so matching works exactly as before (class / teacher first, then student).
 * Labels are text only (textContent). Tabs added later by other scripts (Google Workspace, Student Transcript, Weekly Availability)
 * are picked up by a MutationObserver; a tab this file does not know goes under "More" so nothing is ever lost.
 */
(function () {
  'use strict';
  if (window.__apsNavLoaded) return; window.__apsNavLoaded = true;

  /* ---------- the groups (ids of the EXISTING tab buttons) ---------- */
  var CLASSES_SUBS = [['subTabClasses', 'Google Classroom'], ['tabTeacherAvail', 'Teacher Availability Report'], ['subTabCoverage', 'Temporary Class Coverage'],
    ['subTabCoverageTracking', 'Class Coverage Tracking'], ['subTabTempTeacher', 'Temp Teacher']];
  var GROUPS = [
    { key: 'classes', label: 'Classes & Teaching', items: [['tabClasses', 'Classes', CLASSES_SUBS], ['tabLiveBoard', 'Live Class Board'], ['tabAssignClassroom', 'Assign Classroom'], ['tabSpecialClasses', 'Special Classes']] },
    { key: 'students', label: 'Students', items: [['tabAttendance', 'Attendance'], ['tabTranscript', 'Student Transcript'], ['rl-tab', 'Letters'], ['tabExamination', 'Examination'], ['tabTamilThadam', 'Tamil Thadam']] },
    { key: 'teachers', label: 'Teachers & Volunteers', items: [['tabTeacherMgmt', 'Volunteer/Teacher Management'], ['tabWeeklyConfirm', 'Weekly Availability'], ['tabApplyLeave', 'Apply Leave']] },
    { key: 'learning', label: 'Learning', items: [['tabAssignMon', 'Assignment Monitoring'], ['tabKahoot', 'Kahoot Games'], ['tabKb', 'Knowledge Base – Videos']] },
    { key: 'integrations', label: 'Integrations', items: [['tabWorkspace', 'Google Workspace'], ['tabZohoSync', 'Zoho CRM Sync'], ['tabMeetPreview', 'GCM – Preview'], ['tabTickets', 'Tickets']] },
    { key: 'admin', label: 'Administration', items: [['tabOnboarding', 'Active Directory'], ['tabAvailText', 'Availability Text Follow-up'], ['tabContactStatus', 'Contact Information Status'], ['tabAdminControl', 'Admin Control']] },
  ];
  var QUICK = [['tabAttendance', 'Attendance'], ['tabAssignClassroom', 'Assign Classroom'], ['tabClasses>tabTeacherAvail', 'Teacher Availability'], ['tabAssignMon', 'Assignment Monitoring'], ['tabTickets', 'Tickets']];
  var KNOWN = {}; GROUPS.forEach(function (g) { g.items.forEach(function (i) { KNOWN[i[0]] = 1; }); });

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; }
  var root = document.documentElement;
  var parts = {}, openKey = '', subSeen = false, rafId = 0;

  /* ---------- visibility of an existing button (exactly what the person sees today) ---------- */
  function shown(b) { return !!b && !b.classList.contains('aps-moved') && b.style.display !== 'none' && !b.hidden && getComputedStyle(b).display !== 'none'; }
  function classesSubsAllowed() { var s = $('classesSubTabs'); if (s && s.style.display !== 'none' && getComputedStyle(s).display !== 'none') subSeen = true; return subSeen; }
  function subShown(id) { return classesSubsAllowed() && shown($(id)); }
  function cleanLabel(b) { var t = (b.childNodes[0] && b.childNodes[0].nodeType === 3 ? b.textContent : b.textContent) || ''; return t.replace(/NEW$/, '').replace(/^[^\p{L}\p{N}]+/u, '').trim() || b.id; }
  /** The menu model, built fresh from the page every time (one source of truth). */
  function model() {
    var groups = GROUPS.map(function (g) {
      var items = g.items.filter(function (i) { return shown($(i[0])); }).map(function (i) {
        var subs = (i[2] || []).filter(function (s) { return subShown(s[0]); }).map(function (s) { return { id: s[0], label: s[1], parent: i[0] }; });
        return { id: i[0], label: i[1], subs: subs.length > 1 ? subs : [], isNew: !!($(i[0]) && $(i[0]).querySelector('.kg-new')) };
      });
      return { key: g.key, label: g.label, items: items };
    });
    var extra = Array.prototype.filter.call(document.querySelectorAll('.view-tabs .view-tab'), function (b) { return b.id && !KNOWN[b.id] && shown(b); })
      .map(function (b) { return { id: b.id, label: cleanLabel(b), subs: [] }; });
    if (extra.length) groups.push({ key: 'more', label: 'More', items: extra });
    return groups.filter(function (g) { return g.items.length; });
  }
  function activeTab() { return document.querySelector('.view-tabs .view-tab.active'); }
  function activeSub() {
    var box = Array.prototype.filter.call(document.querySelectorAll('.cls-subtabs'), function (s) { return s.getClientRects().length > 0; })[0]; // rendered (its own view is open)
    if (!box) return null;
    return box.querySelector('.gtr-btn[aria-selected="true"]') || box.querySelector('.gtr-btn.primary');
  }
  /** Click the existing button(s): `parent>child` opens the parent tab first, then its sub-tab. */
  function go(id, parent) {
    close();
    var p = parent && $(parent), b = $(id);
    if (p && !(p.classList.contains('active'))) p.click();
    if (b) setTimeout(function () { if (b !== p) b.click(); schedule(); }, p ? 30 : 0);
    if (window.innerWidth < 960) drawer(false);
  }

  /* ---------- building the bars ---------- */
  function build() {
    var header = document.querySelector('.app-header'), tabs = document.querySelector('.view-tabs');
    if (!header || !tabs || parts.bar) return !!parts.bar;
    root.classList.add('apsn');
    // menu bar
    var bar = el('nav', 'apsn-bar'); bar.setAttribute('aria-label', 'Main menu');
    var groups = el('div', 'apsn-groups'); bar.appendChild(groups);
    var res = el('div', 'apsn-res'); bar.appendChild(res);
    header.parentNode.insertBefore(bar, header.nextSibling);
    // context row: breadcrumb + quick access
    var ctx = el('div', 'apsn-ctx'); var crumb = el('div', 'apsn-crumb'); crumb.setAttribute('aria-label', 'You are here');
    var quick = el('div', 'apsn-quick'); quick.setAttribute('aria-label', 'Quick access');
    ctx.appendChild(crumb); ctx.appendChild(quick); bar.parentNode.insertBefore(ctx, bar.nextSibling);
    parts = { header: header, bar: bar, groups: groups, res: res, ctx: ctx, crumb: crumb, quick: quick };
    resources(); headerBits(); aside(); search(); filtersToggle(); footer();
    document.addEventListener('click', function (e) { if (openKey && !(e.target.closest && e.target.closest('.apsn-g-wrap'))) close(); if (parts.more && !parts.more.contains(e.target)) moreOpen(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (openKey) { var k = openKey; close(); var t = groups.querySelector('[data-k="' + k + '"] > .apsn-g'); if (t) t.focus(); } moreOpen(false); drawer(false); } });
    var mo = new MutationObserver(schedule);
    mo.observe(tabs, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    document.querySelectorAll('.cls-subtabs').forEach(function (s) { mo.observe(s, { subtree: true, attributes: true, attributeFilter: ['class', 'style', 'aria-selected'] }); });
    var cv = $('classesView'); if (cv) mo.observe(cv, { attributes: true, attributeFilter: ['style'] });
    var ha = parts.resBox; if (ha) mo.observe(ha, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', schedule);
    schedule();
    return true;
  }
  function schedule() { if (!rafId) rafId = requestAnimationFrame(function () { rafId = 0; paint(); }); }

  function paint() {
    var m = model(), act = activeTab(), sub = activeSub(), actId = act ? act.id : '';
    var actGroup = m.filter(function (g) { return g.items.some(function (i) { return i.id === actId; }); })[0];
    // desktop menus (rebuilt only when the model changes)
    var sig = JSON.stringify(m);
    if (sig !== parts.sig) { parts.sig = sig; menus(m); drawerBody(m); quickAccess(); }
    parts.groups.querySelectorAll('.apsn-g-wrap').forEach(function (w) { var on = !!actGroup && w.getAttribute('data-k') === actGroup.key; w.classList.toggle('on', on); w.firstChild.setAttribute('aria-current', on ? 'page' : 'false'); });
    document.querySelectorAll('.apsn-i').forEach(function (a) { var on = a.getAttribute('data-id') === actId && !a.getAttribute('data-parent') || (sub && a.getAttribute('data-id') === sub.id); a.classList.toggle('on', !!on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    // breadcrumb
    var c = parts.crumb; c.textContent = '';
    var page = act ? (labelOf(actId) || cleanLabel(act)) : '';
    var bits = [actGroup ? actGroup.label : '', page, sub && sub !== act ? cleanLabel(sub) : ''].filter(Boolean);
    bits.forEach(function (t, i) { if (i) c.appendChild(el('span', 'sep', '›')).setAttribute('aria-hidden', 'true'); c.appendChild(el(i === bits.length - 1 ? 'b' : 'span', null, t)); });
    if (parts.mTitle) { parts.mTitle.textContent = bits[bits.length - 1] || 'APS Dashboard'; parts.mGroup.textContent = bits.slice(0, -1).join(' › '); }
    // the Thirukkural column only on the Classes page
    var cv = $('classesView'); root.classList.toggle('apsn-home', !!cv && cv.style.display !== 'none' && getComputedStyle(cv).display !== 'none');
    resVisibility(); filterCount();
  }
  function labelOf(id) { var f = ''; GROUPS.forEach(function (g) { g.items.forEach(function (i) { if (i[0] === id) f = i[1]; }); }); return f; }

  function menus(m) {
    var host = parts.groups; host.textContent = '';
    m.forEach(function (g) {
      var w = el('div', 'apsn-g-wrap'); w.setAttribute('data-k', g.key);
      var b = el('button', 'apsn-g'); b.type = 'button'; b.setAttribute('aria-haspopup', 'true'); b.setAttribute('aria-expanded', 'false');
      b.appendChild(el('span', null, g.label)); b.appendChild(el('span', 'car', '▾')).setAttribute('aria-hidden', 'true');
      var panel = el('div', 'apsn-menu'); panel.setAttribute('role', 'menu'); panel.setAttribute('aria-label', g.label); panel.hidden = true;
      g.items.forEach(function (i) {
        panel.appendChild(item(i.label, i.id, null, i.isNew));
        i.subs.forEach(function (s) { panel.appendChild(item(s.label, s.id, s.parent, false, true)); });
      });
      b.addEventListener('click', function (e) { e.stopPropagation(); openKey === g.key ? close() : open(g.key); });
      b.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown') { e.preventDefault(); open(g.key); var f = panel.querySelector('.apsn-i'); if (f) f.focus(); } });
      panel.addEventListener('keydown', function (e) {
        var list = Array.prototype.slice.call(panel.querySelectorAll('.apsn-i')), i = list.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); (list[i + 1] || list[0]).focus(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); (list[i - 1] || list[list.length - 1]).focus(); }
        if (e.key === 'Tab') close();
      });
      w.appendChild(b); w.appendChild(panel); host.appendChild(w);
    });
  }
  function item(label, id, parent, isNew, isSub) {
    var a = el('button', 'apsn-i' + (isSub ? ' sub' : '')); a.type = 'button'; a.setAttribute('role', 'menuitem'); a.setAttribute('data-id', id); if (parent) a.setAttribute('data-parent', parent);
    a.appendChild(el('span', null, label)); if (isNew) a.appendChild(el('span', 'new', 'NEW'));
    a.addEventListener('click', function () { go(id, parent); });
    return a;
  }
  function open(k) { close(); openKey = k; var w = parts.groups.querySelector('[data-k="' + k + '"]'); if (!w) return; w.classList.add('open'); w.firstChild.setAttribute('aria-expanded', 'true'); w.lastChild.hidden = false; }
  function close() { if (!parts.groups) return; parts.groups.querySelectorAll('.apsn-g-wrap.open').forEach(function (w) { w.classList.remove('open'); w.firstChild.setAttribute('aria-expanded', 'false'); w.lastChild.hidden = true; }); openKey = ''; }

  function quickAccess() {
    var q = parts.quick; q.textContent = '';
    var shownItems = QUICK.filter(function (x) { var p = x[0].split('>'); return p.length > 1 ? shown($(p[0])) && subShown(p[1]) : shown($(p[0])); });
    if (!shownItems.length) return;
    q.appendChild(el('span', 'lab', 'Quick access'));
    shownItems.forEach(function (x) { var p = x[0].split('>'), b = el('button', 'apsn-q', x[1]); b.type = 'button'; b.addEventListener('click', function () { p.length > 1 ? go(p[1], p[0]) : go(p[0]); }); q.appendChild(b); });
  }

  /* ---------- header: the six buttons into the menu bar; phone controls ---------- */
  var RES = [ // [selector of the EXISTING element, short label for the phone menu / narrow screens]
    ['a.header-link-btn[href*="calendar"]', 'School Calendar', 'inline'], ['a.header-link-btn[href*="syllabus"]', 'Syllabus', 'inline'], ['#zoomBtn', 'Live Tech Support (Zoom)', 'inline'],
    ['a.header-link-btn[href*="helpdesk"]', 'Raise Service Request'], ['#shareIdeaBtn', 'Share Your Idea'], ['#apsReviewBtn', 'Review APS on Google'], ['#googleReviewBtn', 'Google Review']];
  function resources() {
    var ha = document.querySelector('.header-actions'); if (!ha) return;
    parts.resBox = ha; ha.classList.add('apsn-res-box'); parts.res.appendChild(ha); // moved as a whole: every link and handler unchanged
    var more = el('div', 'apsn-more'); var mb = el('button', 'apsn-more-btn'); mb.type = 'button'; mb.setAttribute('aria-haspopup', 'true'); mb.setAttribute('aria-expanded', 'false');
    mb.appendChild(el('span', null, 'More')); mb.appendChild(el('span', 'car', '▾')).setAttribute('aria-hidden', 'true');
    var panel = el('div', 'apsn-more-panel'); panel.hidden = true; panel.setAttribute('aria-label', 'More resources');
    var narrow = el('div', 'apsn-narrow'); panel.appendChild(narrow); // Calendar / Syllabus when the screen is too narrow for them inline
    RES.slice(0, 2).forEach(function (r) { var b = el('button', 'apsn-proxy', r[1]); b.type = 'button'; b.addEventListener('click', function () { var o = document.querySelector(r[0]); if (o) o.click(); moreOpen(false); }); narrow.appendChild(b); });
    more.appendChild(mb); more.appendChild(panel); ha.appendChild(more); parts.more = more; parts.morePanel = panel; parts.moreBtn = mb;
    mb.addEventListener('click', function (e) { e.stopPropagation(); moreOpen(panel.hidden); });
    resVisibility();
  }
  /** Keep the "More" items inside the More panel (other scripts add Review APS on Google next to Share Your Idea later). */
  function resVisibility() {
    var ha = parts.resBox, panel = parts.morePanel; if (!ha || !panel) return;
    RES.forEach(function (r) { if (r[2]) return; var o = ha.querySelector(r[0]) || document.querySelector(r[0]); if (o && o.parentNode !== panel) panel.appendChild(o); });
  }
  function moreOpen(on) { if (!parts.morePanel) return; parts.morePanel.hidden = !on; parts.moreBtn.setAttribute('aria-expanded', on ? 'true' : 'false'); }
  function headerBits() {
    var h = parts.header, top = h.querySelector('.app-header-top'); if (!top) return;
    // phone: ☰ and ⋮ (account, language, sign out, online now — the same elements, shown in a second row when open)
    var burger = el('button', 'apsn-burger'); burger.type = 'button'; burger.setAttribute('aria-label', 'Open menu'); burger.setAttribute('aria-expanded', 'false');
    burger.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    var dots = el('button', 'apsn-dots'); dots.type = 'button'; dots.setAttribute('aria-label', 'Account, language and sign out'); dots.setAttribute('aria-expanded', 'false');
    dots.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
    top.insertBefore(burger, top.firstChild); top.appendChild(dots);
    burger.addEventListener('click', function () { drawer(true); });
    dots.addEventListener('click', function () { var on = !h.classList.contains('apsn-acct'); h.classList.toggle('apsn-acct', on); dots.setAttribute('aria-expanded', on ? 'true' : 'false'); });
    parts.burger = burger;
    var row = h.querySelector('.brand-row'); if (row) { var sh = el('div', 'apsn-short', 'APS Dashboard'); row.appendChild(sh); } // phone: the long title is replaced by a short one (same page)
    // phone: where am I (section › page)
    var here = el('div', 'apsn-here'); parts.mGroup = el('div', 'g'); parts.mTitle = el('div', 't', ''); here.appendChild(parts.mGroup); here.appendChild(parts.mTitle);
    parts.ctx.insertBefore(here, parts.ctx.firstChild);
    // phone menu (drawer)
    var back = el('div', 'apsn-back'); back.hidden = true; back.addEventListener('click', function () { drawer(false); });
    var d = el('nav', 'apsn-drawer'); d.setAttribute('aria-label', 'Main menu'); d.hidden = true; d.setAttribute('tabindex', '-1');
    var dh = el('div', 'apsn-dh'); dh.appendChild(el('b', null, 'APS Dashboard'));
    var x = el('button', 'apsn-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close menu'); x.addEventListener('click', function () { drawer(false); }); dh.appendChild(x);
    var db = el('div', 'apsn-db'); d.appendChild(dh); d.appendChild(db);
    document.body.appendChild(back); document.body.appendChild(d); parts.drawer = d; parts.drawerBody = db; parts.back = back;
  }
  function drawer(on) {
    if (!parts.drawer) return; parts.drawer.hidden = !on; parts.back.hidden = !on; root.classList.toggle('apsn-lock', !!on);
    if (parts.burger) parts.burger.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) parts.drawer.focus(); else if (parts.burger && document.activeElement && parts.drawer.contains(document.activeElement)) parts.burger.focus();
  }
  function drawerBody(m) {
    var db = parts.drawerBody; if (!db) return; db.textContent = '';
    var actGroup = (function () { var a = activeTab(); return a ? m.filter(function (g) { return g.items.some(function (i) { return i.id === a.id; }); })[0] : null; })();
    m.forEach(function (g) { section(g.label, g.key === (actGroup && actGroup.key), function (box) { g.items.forEach(function (i) { box.appendChild(item(i.label, i.id, null, i.isNew)); i.subs.forEach(function (s) { box.appendChild(item(s.label, s.id, s.parent, false, true)); }); }); }); });
    section('Help & Resources', false, function (box) {
      RES.forEach(function (r) {
        var o = document.querySelector(r[0]); if (!o || o.style.display === 'none') return;
        var b = el('button', 'apsn-i', r[1]); b.type = 'button'; b.addEventListener('click', function () { drawer(false); o.click(); }); box.appendChild(b);
      });
    }, true);
  }
  function section(label, expanded, fill, gold) {
    var db = parts.drawerBody, h = el('button', 'apsn-sec' + (gold ? ' gold' : '')); h.type = 'button'; h.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    h.appendChild(el('span', null, label)); h.appendChild(el('span', 'car', '›')).setAttribute('aria-hidden', 'true');
    var box = el('div', 'apsn-secbox'); box.hidden = !expanded; fill(box);
    h.addEventListener('click', function () { box.hidden = !box.hidden; h.setAttribute('aria-expanded', box.hidden ? 'false' : 'true'); });
    db.appendChild(h); db.appendChild(box);
  }

  /* ---------- Daily Thirukkural: inside the title card (header) on wide screens, above the classes on narrow ones ----------
   * The card itself (aps-community.js: kural, Share, Hide, Settings, More) is unchanged — only WHERE it sits changes. */
  var WIDE = window.matchMedia ? window.matchMedia('(min-width: 1100px)') : { matches: true, addListener: function () {} };
  function aside() {
    var cv = $('classesView'); if (!cv || $('apsNavAside')) return;
    var a = el('aside', 'apsn-aside'); a.id = 'apsNavAside'; a.setAttribute('aria-label', 'Daily Thirukkural');
    parts.aside = a; placeAside(); watchHeader();
    var card = $('apsCommunityCard'); if (card) a.appendChild(card); // already drawn by aps-community.js: move it (its next render keeps it here)
    var on = function () { placeAside(); };
    if (WIDE.addEventListener) WIDE.addEventListener('change', on); else WIDE.addListener(on);
  }
  /** v0.63.1: the kural goes into the title card only when the title (with the school logo) keeps at least 380 px beside it;
   *  otherwise it sits above the classes. Measured from the header's own buttons, so it fits every role (Admin has more buttons). */
  var BRAND_MIN = 380, ASIDE_MIN = 740, GAP = 10; // the kural card needs about 740 px for its two lines
  function headerFits(top) {
    if (!WIDE.matches || !top) return false;
    var cs = getComputedStyle(top), inner = top.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0), brand = top.querySelector(':scope > div'), used = 0, n = 0;
    Array.prototype.forEach.call(top.children, function (c) {
      if (c === brand || c === parts.aside) return;
      var w = c.getBoundingClientRect().width; if (w > 0) { used += w; n++; }
    });
    return inner - Math.max(used + GAP * Math.max(0, n - 1), ASIDE_MIN) - GAP >= BRAND_MIN;
  }
  var placing = 0;
  function placeAside() {
    var a = parts.aside, top = parts.header && parts.header.querySelector('.app-header-top'), cv = $('classesView'); if (!a) return;
    var inHeader = headerFits(top);
    if (inHeader) { if (a.parentNode !== top) top.appendChild(a); }
    else if (cv && a.parentNode !== cv) cv.insertBefore(a, cv.firstChild);
    if (root.classList.contains('apsn-kural-top') !== inHeader) {
      root.classList.toggle('apsn-kural-top', inHeader);
      setTimeout(function () { window.dispatchEvent(new Event('resize')); }, 50); // the card fits its two kural lines to the new width
    }
  }
  function watchHeader() { // re-check when the window or the header's buttons change (online-now badge, language switch appear later)
    var top = parts.header && parts.header.querySelector('.app-header-top'); if (!top || watchHeader.on) return; watchHeader.on = true;
    var again = function () { if (placing) return; placing = requestAnimationFrame(function () { placing = 0; placeAside(); }); };
    window.addEventListener('resize', again);
    try { new MutationObserver(again).observe(top, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] }); } catch (e) { /* old browser: resize only */ }
  }

  /* ---------- ONE search box: class, teacher OR student, by name, e-mail or APSID ----------
   * It drives the Dashboard's own two searches (same matching: Tamil / English, name, APS e-mail, APSID):
   *   1. the class / teacher search (#search) is tried first;
   *   2. if no class matches, the same words are tried as a student search (#studentSearch) — the classes that have that student,
   *      with the Dashboard's own "N classes with a student matching …" line and ✕ Clear.
   * Both run through the Dashboard's own render (Enter on #studentSearch = runStudentSearch), so every filter still applies. */
  function search() {
    var row = $('clsSearchRow'), s1 = $('search'), s2 = $('studentSearch'); if (!row || !s1 || !s2) return;
    var box = el('div', 'apsn-search'); box.setAttribute('role', 'search');
    var ico = el('span', 'ico'); ico.setAttribute('aria-hidden', 'true'); ico.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
    var inp = el('input'); inp.type = 'search'; inp.id = 'apsnSearch'; inp.autocomplete = 'off';
    inp.placeholder = 'Search class, teacher or student by name, email or APSID'; inp.setAttribute('aria-label', inp.placeholder);
    var hint = el('span', 'apsn-hint'); hint.setAttribute('role', 'status'); hint.setAttribute('aria-live', 'polite');
    box.appendChild(ico); box.appendChild(inp); row.insertBefore(box, row.firstChild); row.insertBefore(hint, box.nextSibling); row.classList.add('apsn-one');
    var cards = function () { return document.querySelectorAll('#grid .card').length; };
    // runs the Dashboard's render now: Enter on the student box = runStudentSearch() → render() (reads both boxes)
    var run = function (cls, stu) { s1.value = cls; s2.value = stu; s2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); };
    var timer = 0, last = null;
    function apply() {
      var q = inp.value.trim(); if (q === last) return; last = q;
      if (!q) { run('', ''); hint.textContent = ''; return; }
      run(q, ''); var n = cards();
      if (n) { hint.textContent = n + ' class' + (n === 1 ? '' : 'es') + ' matching “' + q + '” (class / teacher)'; return; }
      run('', q); n = cards(); // the Dashboard shows "N classes with a student matching …"
      if (n) { hint.textContent = ''; return; }
      run(q, ''); hint.textContent = 'No class, teacher or student matches “' + q + '”. Try a name, APS email or APSID.';
    }
    inp.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(apply, 300); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { clearTimeout(timer); last = null; apply(); } });
    inp.addEventListener('search', function () { clearTimeout(timer); apply(); }); // the ✕ in the box
    // the Dashboard's own Clear buttons empty both searches: show that in the one box too
    ['clearFilters', 'clearStudentSearch'].forEach(function (id) { var b = $(id); if (b) b.addEventListener('click', function () { setTimeout(function () { inp.value = s1.value || s2.value; last = inp.value.trim(); if (!inp.value) hint.textContent = ''; }, 0); }); });
    inp.value = s1.value || s2.value; last = inp.value.trim();
  }

  /* ---------- phone: "Filters" opens the existing filter rows ---------- */
  function filtersToggle() {
    var row = $('clsSearchRow'); if (!row) return;
    var b = el('button', 'apsn-filters'); b.type = 'button'; b.setAttribute('aria-expanded', 'false');
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>';
    b.appendChild(el('span', null, 'Filters')); var n = el('span', 'n'); b.appendChild(n); parts.fCount = n; parts.fBtn = b;
    b.addEventListener('click', function () { var on = !root.classList.contains('apsn-filters-open'); root.classList.toggle('apsn-filters-open', on); b.setAttribute('aria-expanded', on ? 'true' : 'false'); });
    row.appendChild(b);
    ['classesNilaiFilter', 'classesTimeFilter', 'teacherAvailabilityFilter', 'classStatusFilter'].forEach(function (id) { var s = $(id); if (s) s.addEventListener('change', filterCount); });
  }
  function filterCount() {
    if (!parts.fCount) return;
    var sel = ['classesNilaiFilter', 'classesTimeFilter', 'teacherAvailabilityFilter', 'classStatusFilter'].map($).filter(Boolean);
    var any = sel.some(shown) || shown($('classesStatusToolbar'));
    parts.fBtn.style.display = any ? '' : 'none';
    var k = sel.filter(function (s) { return s.value; }).length; parts.fCount.textContent = k ? String(k) : '';
  }
  function footer() {
    var f = document.querySelector('footer.app-footer'), acc = parts.header.querySelector('.brand-accreditation');
    if (f && acc) { acc.classList.add('apsn-acc'); f.appendChild(acc); } // the accreditation line now sits in the footer (same text)
  }

  /* ---------- styles ---------- */
  var CSS = [
    'html.apsn{--apsn-m:#7a0019;--apsn-d:#5a0a14;--apsn-gold:#c9a227;--apsn-bg:#f6f3ee;--apsn-line:#e6dfd4;--apsn-mute:#5f5a55}',
    'html.apsn body{background:var(--apsn-bg)!important}',
    'html.apsn .view-tabs{display:none!important}',
    /* compact header (works with or without HEADER_V2) */
    'html.apsn .app-header{background:var(--apsn-d)!important;border:0!important;border-bottom:3px solid var(--apsn-gold)!important;border-radius:14px 14px 0 0!important;box-shadow:none!important;padding:0!important;margin-bottom:0!important;color:#fff;overflow:visible!important}',
    'html.apsn .app-header .aps-thoranam,html.apsn .app-header .aps-kolam{display:none!important}',
    'html.apsn .app-header .aps-hero-grid{display:block!important;padding:0!important}',
    'html.apsn .app-header .aps-hero-side{display:none!important}',
    'html.apsn .app-header-top{display:flex!important;flex-wrap:nowrap!important;align-items:center!important;gap:10px!important;padding:10px 18px!important;min-height:60px}',
    'html.apsn .app-header-top > div:first-of-type{flex:1 1 auto!important;min-width:0}',
    'html.apsn .app-header .brand-row{display:flex;align-items:center;gap:10px;margin:0!important}',
    'html.apsn .app-header .brand-logo{width:40px!important;height:40px!important;padding:2px!important;border-width:2px!important;box-shadow:none!important;flex:none}',
    'html.apsn .app-header #dashboardTitle{font-size:17px!important;line-height:1.25!important;color:#fff!important;margin:0!important;white-space:normal;overflow-wrap:break-word}', /* v0.63.1: wraps instead of being cut off */
    'html.apsn .app-header .aps-hero-ta{font-size:12px!important;margin:1px 0 0 50px!important;color:#ecd4a4!important;white-space:normal;overflow-wrap:break-word}',
    'html.apsn .app-header .subtitle{margin:2px 0 0 50px!important;font-size:11.5px!important;color:#f0dcc0!important;white-space:normal;overflow-wrap:break-word}',
    'html.apsn .app-header #syncInfo{background:none!important;padding:0!important;display:inline!important}',
    'html.apsn .app-header .aps-deployment-info{margin-left:50px;font-size:11px!important}',
    'html.apsn .app-header .aps-online{padding:4px 10px!important;border-radius:10px!important;box-shadow:none!important;margin:0!important;gap:6px!important}',
    'html.apsn .app-header .aps-online .on-n{font-size:16px!important}html.apsn .app-header .aps-online .on-admin{display:none}',
    'html.apsn .app-header .viewer-badge{font-size:12px!important;padding:4px 10px!important;white-space:nowrap}',
    'html.apsn .app-header .aps-lang-sw{margin:0!important;flex:none}',
    'html.apsn .app-header #apsSignOutBtn{padding:6px 12px!important;font-size:13px!important;white-space:nowrap}',
    'html.apsn .app-header .aps-school-leave-banner{margin:0 18px 10px!important}',
    'html.apsn .apsn-burger,html.apsn .apsn-dots{display:none;width:44px;height:44px;border:0;background:none;color:#fff;align-items:center;justify-content:center;border-radius:8px;cursor:pointer;flex:none}',
    /* menu bar */
    '.apsn-bar{display:flex;align-items:center;gap:8px;background:#fff;border:1px solid var(--apsn-line);border-top:0;border-radius:0 0 14px 14px;padding:0 8px;position:relative;z-index:50}',
    '.apsn-groups{display:flex;align-items:center;flex:1 1 auto;min-width:0;flex-wrap:wrap}',
    '.apsn-g-wrap{position:relative}',
    '.apsn-g{display:flex;align-items:center;gap:5px;height:46px;padding:0 11px;border:0;border-bottom:3px solid transparent;background:none;font:inherit;font-size:13.5px;font-weight:600;color:#3b3b3b;cursor:pointer;white-space:nowrap}',
    '.apsn-g:hover{color:var(--apsn-m)}.apsn-g .car{font-size:11px;color:#8a817a}',
    '.apsn-g-wrap.on > .apsn-g{color:var(--apsn-m);border-bottom-color:var(--apsn-m)}',
    '.apsn-menu{position:absolute;left:0;top:calc(100% + 4px);min-width:250px;background:#fff;border:1px solid var(--apsn-line);border-radius:12px;box-shadow:0 12px 28px rgba(40,20,10,.16);padding:6px;z-index:60}',
    '.apsn-i{display:flex;align-items:center;gap:8px;width:100%;min-height:40px;padding:8px 12px;border:0;background:none;border-radius:8px;font:inherit;font-size:13.5px;color:#2b2724;text-align:left;cursor:pointer}',
    '.apsn-i:hover,.apsn-i:focus-visible{background:#f7efe9;color:var(--apsn-m)}',
    '.apsn-i.sub{padding-left:26px;font-size:13px;color:var(--apsn-mute);min-height:36px}',
    '.apsn-i.on{color:var(--apsn-m);font-weight:700;background:#f9efe9}',
    '.apsn-i .new{font-size:10px;font-weight:800;color:#5a3d00;background:#f3d27a;border-radius:6px;padding:1px 6px}',
    '.apsn-res{flex:none;display:flex;align-items:center}',
    'html.apsn .apsn-res .header-actions{display:flex!important;align-items:center!important;gap:2px!important;padding:0!important;margin:0!important;background:none!important;border:0!important;flex-wrap:nowrap!important}',
    'html.apsn .apsn-res .header-actions > .header-link-btn{background:none!important;border:0!important;box-shadow:none!important;color:var(--apsn-m)!important;font-weight:600!important;font-size:13px!important;padding:6px 8px!important;border-radius:8px!important;white-space:nowrap}',
    'html.apsn .apsn-res .header-actions > .zoom-btn{background:#e0b84a!important;color:#3d2600!important;border:0!important;box-shadow:none!important;border-radius:8px!important;padding:7px 12px!important;font-size:13px!important;font-weight:700!important;white-space:nowrap;margin:0 4px}',
    '.apsn-more{position:relative}',
    '.apsn-more-btn{display:flex;align-items:center;gap:4px;height:36px;padding:0 10px;border:0;background:none;font:inherit;font-size:13px;font-weight:600;color:#3b3b3b;cursor:pointer;border-radius:8px}',
    '.apsn-more-panel{position:absolute;right:0;top:calc(100% + 6px);min-width:240px;background:#fff;border:1px solid var(--apsn-line);border-radius:12px;box-shadow:0 12px 28px rgba(40,20,10,.16);padding:6px;z-index:60;display:flex;flex-direction:column}',
    'html.apsn .apsn-more-panel > .header-link-btn,.apsn-proxy{display:block!important;width:100%;text-align:left!important;background:none!important;border:0!important;box-shadow:none!important;color:#2b2724!important;font:inherit!important;font-size:13.5px!important;font-weight:500!important;padding:10px 12px!important;border-radius:8px!important;cursor:pointer;margin:0!important}',
    'html.apsn .apsn-more-panel > .header-link-btn:hover,.apsn-proxy:hover{background:#f7efe9!important;color:var(--apsn-m)!important}',
    'html.apsn .apsn-more-panel > .header-link-btn[style*="display: none"]{display:none!important}',
    '.apsn-narrow{display:none;flex-direction:column}',
    '.apsn-menu[hidden],.apsn-more-panel[hidden]{display:none!important}',
    /* Tamil labels are longer: keep each menu on one line, Calendar / Syllabus go under More */
    'html.apsn.aps-ta .apsn-g,html.apsn.aps-ta .apsn-res .header-actions > *{white-space:nowrap!important}',
    'html.apsn.aps-ta .apsn-g{font-size:12.5px;padding:0 7px}',
    'html.apsn.aps-ta .apsn-res .header-actions > a.header-link-btn[href*="calendar"],html.apsn.aps-ta .apsn-res .header-actions > a.header-link-btn[href*="syllabus"]{display:none!important}',
    'html.apsn.aps-ta .apsn-narrow{display:flex}',
    'html.apsn .cls-subtabs::before{content:none!important;display:none!important}',
    '.apsn-short{display:none;font-size:15px;font-weight:700;color:#fff;white-space:nowrap}',
    /* context row: breadcrumb + quick access */
    '.apsn-ctx{display:flex;align-items:center;gap:6px 14px;flex-wrap:wrap;padding:10px 4px 4px;font-size:12.5px}',
    '.apsn-crumb{color:#8a817a;display:flex;gap:6px;align-items:center;flex-wrap:wrap}.apsn-crumb b{color:#2b2724}',
    '.apsn-quick{margin-left:auto;display:flex;align-items:center;gap:2px;flex-wrap:wrap}',
    '.apsn-quick .lab{font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#8a817a;margin-right:4px}',
    '.apsn-q{border:0;background:none;color:var(--apsn-m);font:inherit;font-size:12.5px;padding:6px 8px;border-radius:6px;cursor:pointer}.apsn-q:hover{background:#f7efe9}',
    '.apsn-here{display:none}',
    /* section tabs (existing .cls-subtabs, restyled) */
    'html.apsn .cls-subtabs{background:none!important;border:0!important;border-bottom:1px solid var(--apsn-line)!important;border-radius:0!important;box-shadow:none!important;padding:0 4px!important;margin:2px 0 12px!important;gap:0 20px!important;flex-wrap:wrap}',
    'html.apsn .cls-subtabs .gtr-btn{background:none!important;border:0!important;border-bottom:2px solid transparent!important;border-radius:0!important;box-shadow:none!important;color:var(--apsn-mute)!important;font-weight:500!important;font-size:13px!important;padding:9px 2px!important;margin:0!important;min-height:40px}',
    'html.apsn .cls-subtabs .gtr-btn.primary,html.apsn .cls-subtabs .gtr-btn[aria-selected="true"]{color:var(--apsn-m)!important;font-weight:700!important;border-bottom-color:var(--apsn-m)!important}',
    /* Thirukkural column (Classes page) */
    '.apsn-aside{display:none}',
    'html.apsn.apsn-home .apsn-aside{display:block}',
    'html.apsn .apsn-aside .apsc{margin:0!important;border-radius:12px!important;overflow:hidden}',
    'html.apsn .apsn-aside .apsc-compact{grid-template-columns:auto minmax(0,1fr)!important}html.apsn .apsn-aside .apsc-compact .apsc-pic{width:34px!important;height:34px!important;margin:12px 0 12px 8px!important}html.apsn .apsn-aside .apsc-compact .apsc-cb{padding:10px 12px 10px 0!important}',
    /* wide screens: the kural card sits in the title card's empty space (one row from 1600 px; under the account buttons below that) */
    '@media (min-width:1100px){',
    ' html.apsn.apsn-kural-top .app-header-top{display:grid!important;grid-template-columns:minmax(0,1fr) repeat(6,auto);column-gap:10px!important;row-gap:8px!important;align-items:center!important}',
    ' html.apsn.apsn-kural-top .app-header-top > div:first-of-type{grid-column:1;grid-row:1 / span 2;min-width:0;align-self:center}',
    ' html.apsn.apsn-kural-top .app-header-top > :not(div:first-of-type):not(.apsn-aside){grid-row:1;justify-self:end}',
    ' html.apsn.apsn-kural-top .app-header .apsn-aside{display:block;grid-column:2 / -1;grid-row:2;min-width:560px;max-width:780px;justify-self:end;width:100%}',
    ' html.apsn.apsn-kural-top .app-header .brand-row{display:flex;align-items:center;gap:12px;flex-wrap:nowrap}html.apsn.apsn-kural-top .app-header .brand-logo{flex:none;display:block}',
    ' html.apsn.apsn-kural-top .app-header #dashboardTitle{white-space:normal;overflow-wrap:break-word;min-width:0}',
    ' html.apsn.apsn-kural-top .app-header .apsn-aside:empty{display:none}',
    ' html.apsn .app-header .apsn-aside .apsc-compact{grid-template-columns:46px minmax(0,1fr)!important;border-radius:10px!important;box-shadow:none!important;text-align:left}',
    ' html.apsn .app-header .apsn-aside .apsc-compact .apsc-rib{padding:4px 8px 4px 12px!important;gap:6px}',
    ' html.apsn .app-header .apsn-aside .apsc-compact .apsc-kt .ta{font-size:13px}html.apsn .app-header .apsn-aside .apsc-compact .apsc-kt .en{font-size:9px}',
    ' html.apsn .app-header .apsn-aside .apsc-ico{width:22px;height:22px;font-size:11px}',
    ' html.apsn .app-header .apsn-aside .apsc-compact .apsc-pic{width:34px!important;height:34px!important;margin:8px 0 8px 8px!important}',
    ' html.apsn .app-header .apsn-aside .apsc-compact .apsc-cb{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:12px;align-items:center;padding:6px 12px 7px 0!important}',
    ' html.apsn .app-header .apsn-aside .apsc-compact .apsc-cb > *{grid-column:1 / -1}',
    ' html.apsn .app-header .apsn-aside .apsc-compact .apsc-ct{grid-column:1;grid-row:1;font-size:15px;line-height:1.3;padding-left:10px}',
    ' html.apsn .app-header .apsn-aside .apsc-compact .apsc-ce{grid-column:1 / -1;grid-row:2;font-size:11px;line-height:1.35;margin:3px 0 0}',
    ' html.apsn .app-header .apsn-aside .apsc-compact .apsc-cm{grid-column:2;grid-row:1;align-self:center;flex-direction:column;align-items:flex-end;gap:3px;margin:0;text-align:right;max-width:210px;font-size:10px}',
    '}',
    'html.apsn .apsn-aside:empty{display:none!important}',
    /* Assignment Health strip, search, filters */
    'html.apsn .am-home{border-left-width:1px!important;border-color:var(--apsn-line)!important;padding:10px 16px!important;gap:6px 16px!important}',
    'html.apsn .am-home .am-home-stats b{font-size:17px}',
    'html.apsn .am-home #amHomeOpen{background:none!important;border:0!important;color:var(--apsn-m)!important;font-weight:700!important;padding:4px 0!important;box-shadow:none!important}',
    'html.apsn #clsSearchRow.apsn-one{display:flex;flex-wrap:wrap;gap:8px;align-items:center}',
    'html.apsn #clsSearchRow.apsn-one .cls-search-cell{display:none!important}',
    'html.apsn #clsSearchRow.apsn-one #studentSearch{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;border:0!important;opacity:0!important;pointer-events:none;overflow:hidden;clip:rect(0 0 0 0)}',
    'html.apsn #clsSearchRow.apsn-one .student-toolbar{flex:0 1 auto;padding:0!important;margin:0!important;background:none!important;border:0!important;min-height:0}',
    '.apsn-search{flex:1 1 420px;display:flex;align-items:center;gap:8px;height:42px;background:#fff;border:1px solid #d9d2c7;border-radius:10px;padding:0 6px 0 12px;color:#8a817a}',
    '.apsn-search:focus-within{border-color:var(--apsn-m);box-shadow:0 0 0 3px rgba(122,0,25,.12)}',
    '.apsn-search input{flex:1;min-width:0;border:0!important;outline:0;background:none;font:inherit;font-size:14px;color:#1f1b18;box-shadow:none!important;padding:0!important;height:auto!important}',
    '.apsn-hint{font-size:12px;color:var(--apsn-mute)}.apsn-hint:empty{display:none}',
    '.apsn-filters{display:none;align-items:center;gap:6px;height:44px;padding:0 14px;border:1px solid #d9d2c7;border-radius:10px;background:#fff;font:inherit;font-size:14px;font-weight:600;color:#2b2724;cursor:pointer}',
    '.apsn-filters .n:not(:empty){background:var(--apsn-m);color:#fff;border-radius:9px;padding:0 7px;font-size:11px}',
    /* focus and touch */
    'html.apsn .apsn-bar button:focus-visible,html.apsn .apsn-ctx button:focus-visible,.apsn-drawer button:focus-visible,.apsn-search button:focus-visible,html.apsn .app-header button:focus-visible{outline:3px solid #c9a227;outline-offset:1px}',
    /* footer line */
    '.apsn-acc{flex-basis:100%;font-size:11.5px;color:#e0c9b9;opacity:.9}',
    /* phone menu */
    '.apsn-back{position:fixed;inset:0;background:rgba(20,10,8,.45);z-index:9500}',
    '.apsn-drawer{position:fixed;top:0;left:0;bottom:0;width:min(320px,86vw);background:#fff;z-index:9501;display:flex;flex-direction:column;box-shadow:4px 0 24px rgba(0,0,0,.2);outline:0}',
    '.apsn-drawer[hidden],.apsn-back[hidden]{display:none!important}',
    '.apsn-dh{display:flex;align-items:center;gap:8px;background:var(--apsn-d);color:#fff;padding:8px 8px 8px 18px;min-height:56px;font-size:15px}.apsn-dh b{flex:1}',
    '.apsn-x{width:44px;height:44px;border:0;background:none;color:#fff;font-size:24px;cursor:pointer;border-radius:8px}',
    '.apsn-db{flex:1;overflow:auto;padding:6px 0 16px}',
    '.apsn-sec{display:flex;align-items:center;width:100%;min-height:48px;padding:0 18px;border:0;background:none;font:inherit;font-size:15px;font-weight:700;color:#1f1b18;text-align:left;cursor:pointer}',
    '.apsn-sec span:first-child{flex:1}.apsn-sec .car{transition:transform .15s}.apsn-sec[aria-expanded="true"] .car{transform:rotate(90deg)}.apsn-sec.gold{color:#7a5a00}',
    '.apsn-secbox{padding:0 8px 6px 14px}.apsn-secbox .apsn-i{min-height:44px;font-size:14px}',
    'html.apsn-lock,html.apsn-lock body{overflow:hidden}',
    /* narrower laptops: Calendar / Syllabus go under More */
    '@media (max-width:1279px){html.apsn .apsn-res .header-actions > a.header-link-btn[href*="calendar"],html.apsn .apsn-res .header-actions > a.header-link-btn[href*="syllabus"]{display:none!important}.apsn-narrow{display:flex}.apsn-g{padding:0 8px;font-size:13px}}',
    /* tablet + phone: ☰ menu */
    '@media (max-width:959px){',
    ' .apsn-bar{display:none}',
    ' html.apsn .apsn-burger{display:flex}',
    ' html.apsn .app-header{border-radius:12px!important}',
    ' html.apsn .app-header .aps-hero-ta,html.apsn .app-header .aps-deployment-info{display:none!important}',
    ' html.apsn .app-header-top{flex-wrap:nowrap!important;padding:6px 4px!important;gap:4px 6px!important;min-height:56px;position:relative}',
    ' html.apsn .app-header.apsn-acct .app-header-top{flex-wrap:wrap!important}',
    ' html.apsn .app-header-top > div:first-of-type{flex:1 1 0!important}',
    ' html.apsn .app-header #dashboardTitle{display:none!important}',
    ' html.apsn .apsn-short{display:block}',
    ' html.apsn .apsn-dots{display:flex}',
    ' html.apsn .app-header:not(.apsn-acct) .aps-online,html.apsn .app-header:not(.apsn-acct) .viewer-badge,html.apsn .app-header:not(.apsn-acct) .aps-lang-sw,html.apsn .app-header:not(.apsn-acct) #apsSignOutBtn{visibility:hidden!important;position:absolute!important;right:0;top:0;pointer-events:none}',
    ' html.apsn .app-header.apsn-acct .aps-online,html.apsn .app-header.apsn-acct .viewer-badge,html.apsn .app-header.apsn-acct .aps-lang-sw,html.apsn .app-header.apsn-acct #apsSignOutBtn{order:9}',
    ' html.apsn .app-header.apsn-acct .app-header-top::after{content:"";order:8;flex-basis:100%}',
    ' html.apsn .app-header.apsn-acct #apsSignOutBtn{min-height:40px}',
    ' html.apsn .app-header .subtitle{margin-left:0!important}',
    ' .apsn-quick{display:none}',
    '}',
    '@media (max-width:767px){',
    ' html.apsn body{padding-left:10px!important;padding-right:10px!important}',
    ' html.apsn .app-header .brand-logo{width:32px!important;height:32px!important}',
    ' html.apsn .app-header #dashboardTitle{font-size:15px!important}',
    ' .apsn-crumb{display:none}',
    ' .apsn-here{display:block;padding:2px 4px}.apsn-here .g{font-size:11.5px;color:#8a817a}.apsn-here .t{font-size:17px;font-weight:700;color:#1f1b18}',
    ' html.apsn .cls-subtabs{flex-wrap:nowrap!important;overflow-x:auto;gap:8px!important;border-bottom:0!important;padding:4px 0 8px!important;scrollbar-width:none}',
    ' html.apsn .cls-subtabs .gtr-btn{flex:none;border:1px solid #d9d2c7!important;border-radius:17px!important;background:#fff!important;padding:0 12px!important;min-height:36px;white-space:nowrap}',
    ' html.apsn .cls-subtabs .gtr-btn.primary,html.apsn .cls-subtabs .gtr-btn[aria-selected="true"]{background:var(--apsn-m)!important;border-color:var(--apsn-m)!important;color:#fff!important}',
    ' html.apsn .apsn-aside{margin:0 0 12px}',
    ' html.apsn .am-home .am-home-stats{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px!important;width:100%}',
    ' html.apsn .am-home .am-home-stats span{background:#faf7f2;border-radius:8px;padding:6px 8px;font-size:11.5px;display:flex;flex-direction:column}',
    ' .apsn-search{flex-basis:100%;height:46px}',
    ' .apsn-filters{display:inline-flex}',
    ' html.apsn:not(.apsn-filters-open) #classesView .cls-filter-toolbar,html.apsn:not(.apsn-filters-open) #classesStatusToolbar{display:none!important}',
    ' html.apsn #classesStatusToolbar{overflow-x:auto}',
    ' html.apsn #summary{display:flex;flex-wrap:wrap;gap:6px}',
    '}',
    '@media (prefers-reduced-motion:reduce){.apsn-sec .car{transition:none}}',
  ].join('\n');

  function start() {
    var st = document.createElement('style'); st.id = 'apsNavCss'; st.textContent = CSS; document.head.appendChild(st);
    var tries = 0, t = setInterval(function () { if (build() || ++tries > 120) clearInterval(t); }, 250);
    // keep the More items together and the kural card in its column as other scripts draw them later
    setInterval(function () { if (!parts.bar) return; resVisibility(); var a = $('apsNavAside'), c = $('apsCommunityCard'); if (a && c && c.parentNode !== a) a.appendChild(c); schedule(); }, 1500);
  }
  window.apsNav = { model: function () { return model(); }, go: go }; // tests
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
