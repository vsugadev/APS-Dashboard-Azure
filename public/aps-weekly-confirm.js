/*
 * Weekly Availability Participation & Confirmation for the APS Dashboard on Azure (v0.59.0). Added by the Azure page only (render.ts,
 * APS_AVAILABILITY_PARTICIPATION=on); the Apps Script dashboard is unchanged. The server (weeklyConfirmStatus) decides who sees the
 * banner, the tab and each part of it, and checks the role and class scope again on EVERY call — hiding a button here is only for
 * convenience. Values are shown as text only. Volunteer-friendly wording throughout.
 */
(function () {
  'use strict';
  if (window.__apsWeeklyConfirmLoaded) return; window.__apsWeeklyConfirmLoaded = true;
  var st = null, els = {}, sub = '', busy = {}, data = null, picked = {};
  var f = { weekId: '', teacher: '', email: '', nilai: '', section: '', className: '', hm: '', vp: '', status: '', from: '', to: '' };
  var C = { maroon: '#7a0019', border: '#e0e0e0', muted: '#5f6368', bad: '#c62828', good: '#1e7d32', warn: '#b26a00', blue: '#1565c0' };
  var TONE = { CONFIRMED: C.good, NOT_AVAILABLE: '#8d6e00', ADMIN_CONFIRMED: C.blue, LATE_CONFIRMED: '#6a1b9a', NEEDS_FOLLOW_UP: C.warn, PENDING: '#757575', ON_LEAVE: '#455a64' };
  var CAT = { 'Excellent': C.good, 'Strong': '#2e7d32', 'Could Improve': '#8d6e00', 'Friendly Follow-up Recommended': C.warn };

  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined && text !== null) e.textContent = text; return e; }
  function call(fn, args) { return new Promise(function (res, rej) { window.apsWeeklyConfirm.call(fn, args, res, function (e) { rej(e || new Error('failed')); }); }); }
  function btn(label, kind) {
    var b = el('button', 'margin:3px 6px 3px 0;padding:7px 13px;border-radius:6px;cursor:pointer;font-weight:600;font-size:13px;border:1px solid ' +
      (kind === 'primary' ? C.maroon + ';background:' + C.maroon + ';color:#fff' : kind === 'go' ? C.good + ';background:' + C.good + ';color:#fff' : '#c4c9d2;background:#fff;color:#202124'), label);
    b.type = 'button'; return b;
  }
  function errText(e) { return String((e && e.message) || e || 'Something went wrong.').replace(/^Error:\s*/, ''); }
  function ta() { try { return !!(window.apsLang && window.apsLang.get && window.apsLang.get() === 'ta'); } catch (e) { return false; } }
  /** The Dashboard's one confirmation style (English / Tamil) — shown only after the server said OK. */
  function success(en, tamil) {
    if (typeof window.apsSuccess_ === 'function') { window.apsSuccess_(en, tamil); return; }
    if (typeof window.showToast === 'function') { window.showToast('✓ ' + (ta() && tamil ? tamil : en), false, true); return; }
    msg('✓ ' + (ta() && tamil ? tamil : en));
  }
  function msg(text, bad) { if (!els.msg) return; els.msg.textContent = text || ''; els.msg.style.color = bad ? C.bad : C.good; }
  /** Double-submit protection: one click = one request; the button stays disabled until the server answers. */
  function once(key, b, work, onErr) {
    if (busy[key]) return; busy[key] = 1;
    var old = b ? b.textContent : ''; if (b) { b.disabled = true; b.setAttribute('aria-busy', 'true'); b.textContent = 'Please wait…'; }
    var done = function () { delete busy[key]; if (b) { b.disabled = false; b.removeAttribute('aria-busy'); b.textContent = old; } };
    Promise.resolve().then(work).then(done, function (e) { done(); (onErr || function (x) { msg(errText(x), true); })(e); });
  }
  function whenTime(iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function badge(text, color) { return el('span', 'display:inline-block;padding:2px 9px;border-radius:10px;font-size:11px;font-weight:700;color:#fff;background:' + color + ';white-space:nowrap;', text); }
  function pct(x) { return x === null || x === undefined ? '—' : x + '%'; }
  function thanks(name) {
    var n = name || '';
    success('நன்றி ' + n + '! 🙏 Thank you for confirming your availability this week — your students are lucky to have you.',
      'நன்றி ' + n + '! 🙏 இந்த வாரம் உங்கள் வருகையை உறுதிசெய்ததற்கு மிக்க நன்றி — உங்கள் மாணவர்கள் உங்களைப் பெற்றது அவர்களின் பாக்கியம்.');
  }

  /* ───────── persistent banner (until this person responds) ───────── */
  function banner() {
    var old = document.getElementById('apsWeeklyConfirmBanner'); if (old) old.remove();
    if (!st || !st.showBanner || !st.mine) return;
    var bar = document.querySelector('.view-tabs'); if (!bar) return;
    var m = st.mine, follow = m.status === 'NEEDS_FOLLOW_UP';
    var b = el('div', 'margin:10px auto;max-width:1200px;background:' + (follow ? '#fff8e1' : '#fdf6ec') + ';border:1px solid ' + (follow ? '#f0c36d' : '#ecd5b0') + ';border-left:6px solid ' + C.maroon + ';border-radius:10px;padding:12px 16px;display:flex;flex-wrap:wrap;align-items:center;gap:10px;');
    b.id = 'apsWeeklyConfirmBanner'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Weekly availability check-in');
    var txt = el('div', 'flex:1;min-width:240px;font-size:14px;line-height:1.5;');
    txt.appendChild(el('div', 'font-weight:700;font-size:15px;color:#5c0011;', '🙏 Vanakkam ' + (m.name || '') + ' — weekly availability check-in · ' + st.weekLabel));
    txt.appendChild(el('div', '', (follow ? 'We have not received your availability yet — it only takes one click. ' : 'Please confirm your availability for your class' + (m.expected > 1 ? 'es' : '') + ' by ' + st.deadline + '. ') + (m.answered ? '(' + m.answered + ' of ' + m.expected + ' already answered)' : '')));
    txt.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', m.classes.map(function (c) { return (c.status === 'pending' ? '⚪ ' : '🟢 ') + c.name; }).join(' · ')));
    txt.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';margin-top:2px;', 'Not able to take class? On your class card choose 📅 Class Teacher Availability → I’m Not Available — that counts as your response too.'));
    var go = btn('Click to Confirm – I’m Available', 'go'); go.style.fontSize = '14px'; go.style.padding = '10px 16px';
    var err = el('div', 'flex-basis:100%;font-size:13px;color:' + C.bad + ';');
    go.onclick = function () {
      err.textContent = '';
      once('confirm', go, function () {
        return call('weeklyConfirmConfirm', []).then(function (r) {
          if (r && r.failed && r.failed.length) err.textContent = 'Saved ' + r.confirmed + ' class(es); not saved: ' + r.failed.join('; ');
          thanks(r && r.name);
          return refresh();
        });
      }, function (e) { err.textContent = errText(e); });
    };
    b.appendChild(txt); b.appendChild(go); b.appendChild(err);
    bar.parentNode.insertBefore(b, bar);
  }
  function refresh() { return call('weeklyConfirmStatus', []).then(function (r) { st = r; banner(); if (els.view && els.view.style.display !== 'none') frame(); }); }

  /* ───────── tab ───────── */
  function show(on) {
    var view = els.view, tab = els.tab;
    if (on) {
      Array.prototype.forEach.call(view.parentNode.children, function (c) { if (c !== view && /View$|-view$/.test(c.id || '')) c.style.display = 'none'; });
      var cs = document.getElementById('classesSubTabs'); if (cs) cs.style.display = 'none'; // v0.63.0: the Classes sub-tab row belongs to Classes (the Dashboard shows it again on its own tabs)
      Array.prototype.forEach.call(document.querySelectorAll('.view-tab.active'), function (x) { x.classList.remove('active'); });
      frame();
    }
    view.style.display = on ? '' : 'none'; tab.classList.toggle('active', on);
  }
  function build() {
    var bar = document.querySelector('.view-tabs'), anchor = document.getElementById('ticketsView');
    if (!bar || !anchor) return false;
    banner();
    if (!st.mine && !st.overview) return true; // nothing else to show this person
    if (document.getElementById('tabWeeklyConfirm')) return true;
    var tab = el('button'); tab.className = 'view-tab'; tab.id = 'tabWeeklyConfirm'; tab.type = 'button'; tab.textContent = '🙏 Weekly Availability';
    tab.setAttribute('data-tooltip', 'Weekly availability check-in: confirm your week, your participation, and (HM / VP / Admin) who may need a friendly follow-up.');
    var admin = document.getElementById('tabAdminControl'); if (admin) bar.insertBefore(tab, admin); else bar.appendChild(tab);
    var view = el('div', 'display:none;max-width:1200px;margin:12px auto;padding:0 12px;'); view.id = 'weeklyConfirmView';
    anchor.parentNode.insertBefore(view, anchor.nextSibling);
    els.tab = tab; els.view = view; sub = st.overview ? 'overview' : 'mine';
    tab.addEventListener('click', function () { show(true); });
    bar.addEventListener('click', function (e) { var x = e.target && e.target.closest ? e.target.closest('.view-tab') : null; if (x && x !== tab) show(false); });
    return true;
  }
  function frame() {
    var v = els.view; v.textContent = '';
    var head = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:6px;');
    head.appendChild(el('h2', 'margin:0;flex:1;font-size:20px;color:#5c0011;min-width:200px;', 'Weekly Availability'));
    head.appendChild(el('span', 'font-size:12px;color:' + C.muted + ';', st.weekLabel + (st.scopeLabel ? ' · ' + st.scopeLabel : '')));
    v.appendChild(head);
    var tabs = el('div', 'display:flex;gap:6px;margin:6px 0 10px;flex-wrap:wrap;'); tabs.setAttribute('role', 'tablist');
    var subs = []; if (st.mine) subs.push(['mine', '🙋 My Weeks']); if (st.overview) subs.push(['overview', '📊 Participation']); if (st.admin) subs.push(['audit', '📜 History Log']);
    subs.forEach(function (t) {
      var b = btn(t[1], sub === t[0] ? 'primary' : ''); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', sub === t[0] ? 'true' : 'false');
      b.onclick = function () { sub = t[0]; frame(); }; tabs.appendChild(b);
    });
    v.appendChild(tabs);
    els.msg = el('div', 'font-size:13px;min-height:18px;margin:2px 0 6px;'); v.appendChild(els.msg);
    els.body = el('div'); v.appendChild(els.body);
    if (sub === 'audit') auditView(); else if (sub === 'overview') overview(); else mineView();
  }
  function card(title, value, sub2, color) {
    var c = el('div', 'flex:1 1 140px;background:#fff;border:1px solid ' + C.border + ';border-top:4px solid ' + (color || C.maroon) + ';border-radius:10px;padding:10px 12px;');
    c.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', title)); c.appendChild(el('div', 'font-size:22px;font-weight:700;', value));
    if (sub2) c.appendChild(el('div', 'font-size:11px;color:' + C.muted + ';', sub2));
    return c;
  }

  /* ───────── teacher card: my weeks ───────── */
  function historyBlock(target, h) {
    var cards = el('div', 'display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px;');
    cards.appendChild(card('Last 4 weeks', pct(h.rate4), 'responded on time'));
    cards.appendChild(card('Last 12 weeks', pct(h.rate12), h.category, CAT[h.category]));
    target.appendChild(cards);
    var t = el('table', 'width:100%;border-collapse:collapse;font-size:13px;background:#fff;border:1px solid ' + C.border + ';'), hr = el('tr', 'background:#f6f1f2;text-align:left;');
    ['Week', 'Status', 'Classes', 'Responded', 'How'].forEach(function (c) { hr.appendChild(el('th', 'padding:7px;border-bottom:1px solid ' + C.border + ';', c)); });
    t.appendChild(hr);
    if (!h.weeks.length) { var tr0 = el('tr'), td0 = el('td', 'padding:12px;color:' + C.muted + ';', 'No weeks yet.'); td0.colSpan = 5; tr0.appendChild(td0); t.appendChild(tr0); }
    h.weeks.forEach(function (w) {
      var tr = el('tr', 'border-bottom:1px solid #f0f0f0;'), s = el('td', 'padding:6px 7px;'); s.appendChild(badge(w.label, TONE[w.status] || C.muted));
      tr.appendChild(el('td', 'padding:6px 7px;white-space:nowrap;', w.weekId.replace('WK-', 'Fri '))); tr.appendChild(s);
      tr.appendChild(el('td', 'padding:6px 7px;', w.classes.filter(function (c) { return !c.onLeave; }).map(function (c) { return c.name; }).join(' · ')));
      tr.appendChild(el('td', 'padding:6px 7px;white-space:nowrap;', whenTime(w.confirmedAt)));
      tr.appendChild(el('td', 'padding:6px 7px;', w.source + (w.reason ? ' — ' + w.reason : '')));
      t.appendChild(tr);
    });
    var wrap = el('div', 'overflow-x:auto;'); wrap.appendChild(t); target.appendChild(wrap);
  }
  function mineView() {
    var b = els.body, m = st.mine;
    var box = el('div', 'background:#fff;border:1px solid ' + C.border + ';border-radius:12px;padding:14px 16px;margin:0 0 12px;');
    box.appendChild(el('div', 'font-weight:700;font-size:16px;color:#5c0011;margin-bottom:4px;', 'This week · ' + st.weekLabel));
    var line = el('div', 'margin:4px 0;'); line.appendChild(badge(m.label, TONE[m.status] || C.muted));
    if (m.confirmedAt) line.appendChild(el('span', 'margin-left:8px;font-size:12px;color:' + C.muted + ';', 'on ' + whenTime(m.confirmedAt)));
    box.appendChild(line);
    box.appendChild(el('div', 'font-size:13px;color:' + C.muted + ';margin:4px 0;', m.classes.map(function (c) { return (c.status === 'pending' ? '⚪ ' : c.status === 'confirmed' ? '🟢 ' : '🟡 ') + c.name; }).join(' · ')));
    box.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', 'Check-in opens ' + st.opensAt + ' · please respond by ' + st.deadline + '.'));
    if (m.status === 'PENDING' || m.status === 'NEEDS_FOLLOW_UP') {
      var go = btn('Click to Confirm – I’m Available', 'go');
      go.onclick = function () { once('confirm', go, function () { return call('weeklyConfirmConfirm', []).then(function (r) { thanks(r && r.name); return refresh(); }); }); };
      box.appendChild(go);
    }
    b.appendChild(box);
    var h = el('div', '', 'Loading…'); b.appendChild(h);
    call('weeklyConfirmMine', []).then(function (r) { h.textContent = ''; historyBlock(h, r); }, function (e) { h.textContent = ''; msg(errText(e), true); });
  }

  /* ───────── overview (Admin / HM / VP; the server limits the classes) ───────── */
  function overview() {
    var b = els.body;
    var box = el('div', 'display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end;background:#fafafa;border:1px solid ' + C.border + ';border-radius:10px;padding:8px 10px;margin-bottom:10px;');
    function field(label, key, type, opts) {
      var w = el('label', 'display:flex;flex-direction:column;font-size:11px;color:' + C.muted + ';gap:2px;'); w.appendChild(document.createTextNode(label));
      var i;
      if (opts) { i = el('select', 'padding:5px;border:1px solid #c4c9d2;border-radius:6px;font-size:13px;max-width:200px;'); opts.forEach(function (o) { var op = el('option', '', o[1]); op.value = o[0]; i.appendChild(op); }); }
      else { i = el('input', 'padding:5px;border:1px solid #c4c9d2;border-radius:6px;font-size:13px;width:' + (type === 'date' ? '140px' : '130px') + ';'); i.type = type || 'search'; }
      i.value = f[key] || (key === 'weekId' && data ? data.weekId : ''); i.onchange = function () { f[key] = i.value; load(); };
      w.appendChild(i); box.appendChild(w);
    }
    var o = (data && data.options) || { nilai: [], hm: [], vp: [] };
    field('Week', 'weekId', '', ((data && data.weeks) || [{ id: '', label: 'This week' }]).map(function (w) { return [w.id, w.label]; }));
    field('Teacher', 'teacher'); field('APS e-mail / ID', 'email');
    field('Nilai', 'nilai', '', [['', 'All']].concat(o.nilai.map(function (n) { return [n, n]; })));
    field('Section', 'section'); field('Class', 'className');
    field('HM', 'hm', '', [['', 'All']].concat(o.hm.map(function (x) { return [x.email, x.name]; })));
    field('VP', 'vp', '', [['', 'All']].concat(o.vp.map(function (x) { return [x.email, x.name]; })));
    field('Status', 'status', '', [['', 'All']].concat(((data && data.statuses) || []).map(function (s) { return [s.id, s.label]; })));
    field('Responded from', 'from', 'date'); field('to', 'to', 'date');
    var clear = btn('Clear'); clear.onclick = function () { Object.keys(f).forEach(function (k) { f[k] = ''; }); load(); }; box.appendChild(clear);
    b.appendChild(box);
    els.ov = el('div', '', 'Loading…'); b.appendChild(els.ov);
    if (!data) load(); else paint();
  }
  function load() {
    if (els.ov) els.ov.textContent = 'Loading…';
    return call('weeklyConfirmOverview', [f]).then(function (r) { var first = !data; data = r; picked = {}; if (first) { frame(); } else paint(); }, function (e) { if (els.ov) els.ov.textContent = ''; msg(errText(e), true); });
  }
  function paint() {
    var o = els.ov; o.textContent = ''; msg('');
    var s = data.summary, p = data.previous;
    var diff = s.rate === null || p.rate === null ? '' : (s.rate - p.rate >= 0 ? '▲ ' : '▼ ') + Math.abs(s.rate - p.rate) + ' pts vs previous week';
    var cards = el('div', 'display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px;');
    cards.appendChild(card('Participation this week', pct(s.rate), diff || ('previous week ' + pct(p.rate))));
    cards.appendChild(card('Teachers expected', String(s.expected), 'previous week ' + p.expected));
    cards.appendChild(card('Confirmed – available', String(s.CONFIRMED + s.ADMIN_CONFIRMED), (s.ADMIN_CONFIRMED ? s.ADMIN_CONFIRMED + ' by admin · ' : '') + 'prev ' + (p.CONFIRMED + p.ADMIN_CONFIRMED), C.good));
    cards.appendChild(card('Not available (arranged)', String(s.NOT_AVAILABLE), 'prev ' + p.NOT_AVAILABLE, '#8d6e00'));
    cards.appendChild(card('Waiting', String(s.PENDING), 'until ' + data.schedule.deadline, '#757575'));
    cards.appendChild(card('Needs Follow-up', String(s.NEEDS_FOLLOW_UP), 'prev ' + p.NEEDS_FOLLOW_UP + (s.LATE_CONFIRMED ? ' · ' + s.LATE_CONFIRMED + ' responded late' : ''), C.warn));
    cards.appendChild(card('On approved leave', String(s.ON_LEAVE), 'not counted', '#455a64'));
    o.appendChild(cards);
    o.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';margin:0 0 8px;', 'Opens ' + data.schedule.open + ' · friendly reminder ' + data.schedule.friendly + ' · final friendly reminder ' + data.schedule.final + ' · deadline ' + data.schedule.deadline +
      (data.reminders ? '' : ' · reminder e-mails are off') + ' · Excellent ' + data.thresholds[0] + '% · Strong ' + data.thresholds[1] + '%+ · Could Improve ' + data.thresholds[2] + '%+'));

    // Teachers Needing Friendly Follow-up
    var fu = data.rows.filter(function (r) { return data.followUps.indexOf(r.email) > -1; });
    var fbox = el('div', 'background:#fff8e1;border:1px solid #f0c36d;border-radius:10px;padding:10px 12px;margin:0 0 12px;');
    fbox.appendChild(el('div', 'font-weight:700;color:#7a4b00;margin-bottom:4px;', '🤝 Teachers Needing Friendly Follow-up (' + fu.length + ')'));
    if (!fu.length) fbox.appendChild(el('div', 'font-size:13px;', 'Everyone is on track — thank you, teachers! 🎉'));
    else {
      fbox.appendChild(el('div', 'font-size:13px;margin-bottom:6px;', fu.map(function (r) { return r.name + ' (' + r.label + (r.rate12 !== null ? ', ' + r.rate12 + '% over 12 weeks' : '') + ')'; }).join(' · ')));
      if (data.canRemind) {
        var due = fu.filter(function (r) { return r.status === 'PENDING' || r.status === 'NEEDS_FOLLOW_UP'; });
        var all = btn('Send Friendly Reminder to ' + due.length, 'primary'); all.disabled = !due.length;
        all.onclick = function () { remind(due.map(function (r) { return r.email; }), all); };
        fbox.appendChild(all);
      }
    }
    o.appendChild(fbox);

    // table
    var tools = el('div', 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 6px;');
    var selB = btn('Send Friendly Reminder to selected'); selB.disabled = !data.canRemind;
    selB.onclick = function () { var e = Object.keys(picked); if (!e.length) { msg('Choose at least one teacher (tick the box).', true); return; } remind(e, selB); };
    tools.appendChild(selB); tools.appendChild(el('span', 'font-size:12px;color:' + C.muted + ';', data.rows.length + ' teacher(s)'));
    o.appendChild(tools);
    var t = el('table', 'width:100%;border-collapse:collapse;font-size:13px;background:#fff;'), hr = el('tr', 'background:#f6f1f2;text-align:left;');
    var allBox = el('input'); allBox.type = 'checkbox'; allBox.setAttribute('aria-label', 'Select all shown');
    allBox.onchange = function () { data.rows.forEach(function (r) { if (allBox.checked) picked[r.email] = 1; else delete picked[r.email]; }); paint(); };
    var th0 = el('th', 'padding:7px;'); th0.appendChild(allBox); hr.appendChild(th0);
    ['Teacher', 'Classes', 'This week', 'Previous week', 'Responded', '4 wks', '12 wks', ''].forEach(function (c) { hr.appendChild(el('th', 'padding:7px;border-bottom:1px solid ' + C.border + ';white-space:nowrap;', c)); });
    t.appendChild(hr);
    if (!data.rows.length) { var tr0 = el('tr'), td0 = el('td', 'padding:12px;color:' + C.muted + ';', 'No teachers match these filters.'); td0.colSpan = 9; tr0.appendChild(td0); t.appendChild(tr0); }
    data.rows.forEach(function (r) {
      var tr = el('tr', 'border-bottom:1px solid #f0f0f0;vertical-align:top;');
      var cb = el('input'); cb.type = 'checkbox'; cb.checked = !!picked[r.email]; cb.setAttribute('aria-label', 'Select ' + r.name);
      cb.onchange = function () { if (cb.checked) picked[r.email] = 1; else delete picked[r.email]; };
      var c0 = el('td', 'padding:6px 7px;'); c0.appendChild(cb); tr.appendChild(c0);
      var who = el('td', 'padding:6px 7px;'); who.appendChild(el('div', 'font-weight:600;', r.name)); who.appendChild(el('div', 'font-size:11px;color:' + C.muted + ';', r.email + (r.apsId ? ' · ' + r.apsId : ''))); tr.appendChild(who);
      tr.appendChild(el('td', 'padding:6px 7px;font-size:12px;', r.classes.filter(function (c) { return !c.onLeave; }).map(function (c) { return c.name; }).join('\n'))).style.whiteSpace = 'pre-line';
      var s1 = el('td', 'padding:6px 7px;'); s1.appendChild(badge(r.label, TONE[r.status] || C.muted)); if (r.reason) s1.appendChild(el('div', 'font-size:11px;color:' + C.muted + ';', r.reason)); tr.appendChild(s1);
      var s2 = el('td', 'padding:6px 7px;'); if (r.previousStatus) s2.appendChild(badge((data.statuses.filter(function (x) { return x.id === r.previousStatus; })[0] || { label: r.previousStatus }).label, TONE[r.previousStatus] || C.muted)); else s2.textContent = '—'; tr.appendChild(s2);
      tr.appendChild(el('td', 'padding:6px 7px;white-space:nowrap;font-size:12px;', whenTime(r.confirmedAt) || '—'));
      tr.appendChild(el('td', 'padding:6px 7px;', pct(r.rate4)));
      var c12 = el('td', 'padding:6px 7px;'); c12.appendChild(el('div', '', pct(r.rate12))); if (r.rate12 !== null) c12.appendChild(badge(r.category, CAT[r.category] || C.muted)); tr.appendChild(c12);
      var act = el('td', 'padding:6px 7px;white-space:nowrap;');
      var hb = btn('History'); hb.onclick = function () { history(r.email); }; act.appendChild(hb);
      if (data.admin && data.current && (r.status === 'PENDING' || r.status === 'NEEDS_FOLLOW_UP')) { var ab = btn('Confirm for teacher'); ab.onclick = function () { adminConfirm(r); }; act.appendChild(ab); }
      tr.appendChild(act);
      t.appendChild(tr);
    });
    var wrap = el('div', 'overflow-x:auto;border:1px solid ' + C.border + ';border-radius:10px;'); wrap.appendChild(t); o.appendChild(wrap);
  }
  function remind(emails, b) {
    once('remind', b, function () {
      return call('weeklyConfirmRemind', [emails]).then(function (r) {
        var parts = [];
        if (r.sent) parts.push(r.sent + ' sent'); if (r.already) parts.push(r.already + ' already reminded in the last 12 hours'); if (r.skipped.length) parts.push(r.skipped.length + ' skipped (' + r.skipped.map(function (x) { return x.why; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join('; ') + ')'); if (r.failed) parts.push(r.failed + ' not sent — please try again');
        if (r.sent) success('Friendly reminder ' + parts.join(', ') + '.', 'நட்பு நினைவூட்டல் அனுப்பப்பட்டது (' + r.sent + ').'); else msg(parts.join(', ') || 'Nothing to send.', !!r.failed);
        return load();
      });
    });
  }
  function modal(title) {
    var back = el('div', 'position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px;');
    var box = el('div', 'background:#fff;border-radius:12px;max-width:640px;width:100%;max-height:88vh;overflow:auto;padding:16px 18px;'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    var h = el('div', 'display:flex;align-items:center;gap:8px;margin-bottom:8px;'); h.appendChild(el('div', 'flex:1;font-weight:700;font-size:16px;color:#5c0011;', title));
    var x = btn('Close'); x.onclick = function () { back.remove(); }; h.appendChild(x); box.appendChild(h);
    back.onclick = function (e) { if (e.target === back) back.remove(); };
    back.appendChild(box); document.body.appendChild(back);
    return { box: box, close: function () { back.remove(); } };
  }
  function history(email) {
    var m = modal('Weekly history'), body = el('div', '', 'Loading…'); m.box.appendChild(body);
    call('weeklyConfirmTeacher', [email]).then(function (h) { body.textContent = ''; body.appendChild(el('div', 'font-weight:600;margin-bottom:6px;', h.name + ' · ' + h.email)); historyBlock(body, h); }, function (e) { body.textContent = errText(e); body.style.color = C.bad; });
  }
  function adminConfirm(r) {
    var m = modal('Confirm for ' + r.name);
    m.box.appendChild(el('div', 'font-size:13px;margin-bottom:6px;', 'This marks every open class of ' + r.name + ' this week as “I’m Available”. A reason is required and kept in the history log.'));
    var ta2 = el('textarea', 'width:100%;min-height:70px;box-sizing:border-box;padding:8px;border:1px solid #c4c9d2;border-radius:8px;font-size:13px;'); ta2.maxLength = 400; ta2.placeholder = 'Reason (e.g. teacher confirmed by phone with the HM)';
    m.box.appendChild(ta2);
    var err = el('div', 'font-size:13px;color:' + C.bad + ';min-height:18px;'); m.box.appendChild(err);
    var go = btn('Confirm for teacher', 'primary');
    go.onclick = function () {
      err.textContent = ''; if (ta2.value.trim().length < 5) { err.textContent = 'Please give a short reason (at least 5 characters).'; return; }
      once('admin', go, function () { return call('weeklyConfirmAdminConfirm', [r.email, ta2.value.trim()]).then(function (x) { m.close(); success('Confirmed for ' + x.name + '.', x.name + ' அவர்களுக்காக உறுதிசெய்யப்பட்டது.'); return load(); }); }, function (e) { err.textContent = errText(e); });
    };
    m.box.appendChild(go);
  }

  /* ───────── history log (Admin) ───────── */
  function auditView() {
    var b = els.body, q = { teacher: '', weekId: '', event: '' };
    var box = el('div', 'display:flex;flex-wrap:wrap;gap:6px;align-items:flex-end;margin-bottom:8px;');
    [['Teacher e-mail', 'teacher'], ['Week (WK-yyyy-mm-dd)', 'weekId']].forEach(function (x) { var w = el('label', 'display:flex;flex-direction:column;font-size:11px;color:' + C.muted + ';'); w.appendChild(document.createTextNode(x[0])); var i = el('input', 'padding:5px;border:1px solid #c4c9d2;border-radius:6px;'); i.type = 'search'; i.onchange = function () { q[x[1]] = i.value.trim(); run(); }; w.appendChild(i); box.appendChild(w); });
    var w2 = el('label', 'display:flex;flex-direction:column;font-size:11px;color:' + C.muted + ';'); w2.appendChild(document.createTextNode('Event'));
    var sel = el('select', 'padding:5px;border:1px solid #c4c9d2;border-radius:6px;'); ['', 'STATUS', 'CONFIRM', 'ADMIN_CONFIRM', 'REMINDER', 'HMVP_NOTICE', 'ADMIN_SUMMARY', 'BACKFILL', 'DENIED'].forEach(function (x) { var op = el('option', '', x || 'All'); op.value = x; sel.appendChild(op); });
    sel.onchange = function () { q.event = sel.value; run(); }; w2.appendChild(sel); box.appendChild(w2);
    b.appendChild(box);
    var list = el('div', 'overflow-x:auto;background:#fff;border:1px solid ' + C.border + ';border-radius:10px;'); b.appendChild(list);
    function run() {
      list.textContent = 'Loading…';
      call('weeklyConfirmAudit', [q]).then(function (r) {
        var t = el('table', 'width:100%;border-collapse:collapse;font-size:12px;'), hr = el('tr', 'background:#f6f1f2;text-align:left;');
        ['When', 'Week', 'Teacher', 'Event', 'Before → after', 'By', 'How', 'Reminder', 'Reason', 'Result'].forEach(function (c) { hr.appendChild(el('th', 'padding:7px;border-bottom:1px solid ' + C.border + ';white-space:nowrap;', c)); });
        t.appendChild(hr);
        if (!r.rows.length) { var tr0 = el('tr'), td0 = el('td', 'padding:12px;color:' + C.muted + ';', 'No entries.'); td0.colSpan = 10; tr0.appendChild(td0); t.appendChild(tr0); }
        r.rows.forEach(function (x) {
          var tr = el('tr', 'border-bottom:1px solid #f0f0f0;');
          [whenTime(x.at), x.weekId, x.teacher, x.event, x.prevStatus || x.newStatus ? (x.prevStatus || '—') + ' → ' + (x.newStatus || '—') : '', x.actor + (x.actorRole && x.actorRole !== x.actor ? ' (' + x.actorRole + ')' : ''), x.source, x.reminderType, x.reason, x.result + (x.error ? ': ' + x.error : '')]
            .forEach(function (v, i) { tr.appendChild(el('td', 'padding:6px 7px;vertical-align:top;' + (i === 9 && x.result !== 'OK' ? 'color:' + C.bad + ';' : ''), v)); });
          t.appendChild(tr);
        });
        list.textContent = ''; list.appendChild(t);
      }, function (e) { list.textContent = ''; msg(errText(e), true); });
    }
    run();
  }

  var tries = 0, t = setInterval(function () {
    if (++tries > 400 || !window.apsWeeklyConfirm) { if (tries > 400) clearInterval(t); return; }
    call('weeklyConfirmStatus', []).then(function (r) {
      clearInterval(t); if (!r || !r.enabled) return; st = r;
      var b = setInterval(function () { if (build()) clearInterval(b); }, 1000);
      setInterval(function () { if (!busy.confirm) refresh().catch(function () { /* next time */ }); }, 600000);
    }, function () { /* not signed in yet — try again */ });
  }, 2000);
})();
