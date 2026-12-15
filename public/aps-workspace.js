/*
 * Google Workspace User Management tab for the APS Dashboard on Azure (v0.58.0). Added by the Azure page only (render.ts,
 * WORKSPACE_ENABLED=on); the Apps Script dashboard is unchanged. The server (workspaceStatus) decides who sees the tab and what they
 * may do, and checks the role again on EVERY call — hiding a button here is only for convenience. Data is shown as text only.
 * No Delete and no passwords: those stay in the Google Admin console.
 */
(function () {
  'use strict';
  if (window.__apsWorkspaceLoaded) return; window.__apsWorkspaceLoaded = true;
  var st = null, els = {}, q = { search: '', domain: '', lifecycle: '', aps: '', flag: '', quick: '', orgUnit: '', sort: 'name', dir: 'asc', page: 1, pageSize: 50 };
  var data = null, picked = {}, sub = 'users', busy = {};
  var C = { maroon: '#7a0019', border: '#e0e0e0', muted: '#5f6368', bad: '#c62828', good: '#1e7d32', warn: '#b26a00' };

  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined && text !== null) e.textContent = text; return e; }
  function call(fn, args) { return new Promise(function (res, rej) { window.apsWorkspace.call(fn, args, res, function (e) { rej(e || new Error('failed')); }); }); }
  function btn(label, kind) {
    var b = el('button', 'margin:3px 6px 3px 0;padding:7px 13px;border-radius:6px;cursor:pointer;font-weight:600;font-size:13px;border:1px solid ' +
      (kind === 'primary' ? C.maroon + ';background:' + C.maroon + ';color:#fff' : kind === 'danger' ? C.bad + ';background:#fff;color:' + C.bad : '#c4c9d2;background:#fff;color:#202124'), label);
    b.type = 'button'; return b;
  }
  function errText(e) { return String((e && e.message) || e || 'Something went wrong.').replace(/^Error:\s*/, ''); }
  function ta() { try { return !!(window.apsLang && window.apsLang.get && window.apsLang.get() === 'ta'); } catch (e) { return false; } }
  /** The Dashboard's one confirmation style (green toast, English / Tamil) — shown only after the server said OK. */
  function success(en, tamil) {
    if (typeof window.apsSuccess_ === 'function') { window.apsSuccess_(en, tamil); return; }
    if (typeof window.showToast === 'function') { window.showToast('✓ ' + (ta() && tamil ? tamil : en), false, true); return; }
    msg('✓ ' + (ta() && tamil ? tamil : en));
  }
  function msg(text, bad) { if (!els.msg) return; els.msg.textContent = text || ''; els.msg.style.color = bad ? C.bad : C.good; }
  /** Double-submit protection: one click = one request; the button stays disabled until the server answers. */
  function once(key, b, work) {
    if (busy[key]) return; busy[key] = 1;
    var old = b ? b.textContent : ''; if (b) { b.disabled = true; b.setAttribute('aria-busy', 'true'); b.textContent = 'Please wait…'; }
    var done = function () { delete busy[key]; if (b) { b.disabled = false; b.removeAttribute('aria-busy'); b.textContent = old; } };
    Promise.resolve().then(work).then(done, function (e) { done(); msg(errText(e), true); });
  }
  function when(iso) { if (!iso) return 'Never'; var d = new Date(iso); return isNaN(d) ? iso : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); }
  function whenTime(iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString(); }
  function badge(text, color) { return el('span', 'display:inline-block;padding:1px 8px;border-radius:10px;font-size:11px;font-weight:700;color:#fff;background:' + color + ';white-space:nowrap;', text); }
  var LIFE = { Active: C.good, New: '#1565c0', Inactive: C.warn, Suspended: C.bad };

  function show(on) {
    var view = els.view, tab = els.tab;
    if (on) {
      Array.prototype.forEach.call(view.parentNode.children, function (c) { if (c !== view && /View$|-view$/.test(c.id || '')) c.style.display = 'none'; });
      Array.prototype.forEach.call(document.querySelectorAll('.view-tab.active'), function (b) { b.classList.remove('active'); });
      if (!data) load();
    }
    view.style.display = on ? '' : 'none'; tab.classList.toggle('active', on);
  }
  function build() {
    var bar = document.querySelector('.view-tabs'), anchor = document.getElementById('ticketsView');
    if (!bar || !anchor || document.getElementById('tabWorkspace')) return false;
    var tab = el('button'); tab.className = 'view-tab'; tab.id = 'tabWorkspace'; tab.type = 'button'; tab.textContent = '🛡️ Google Workspace';
    tab.setAttribute('data-tooltip', 'Admin: APS Google accounts — last sign-in, accounts that need attention, reminder e-mails, Suspend / Restore and the audit log.');
    var admin = document.getElementById('tabAdminControl'); if (admin) bar.insertBefore(tab, admin); else bar.appendChild(tab);
    var view = el('div', 'display:none;max-width:1200px;margin:12px auto;padding:0 12px;'); view.id = 'workspaceView';
    anchor.parentNode.insertBefore(view, anchor.nextSibling);
    els.tab = tab; els.view = view;
    tab.addEventListener('click', function () { show(true); });
    bar.addEventListener('click', function (e) { var b = e.target && e.target.closest ? e.target.closest('.view-tab') : null; if (b && b !== tab) show(false); });
    frame();
    return true;
  }
  function frame() {
    var v = els.view; v.textContent = '';
    var head = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:6px;');
    head.appendChild(el('h2', 'margin:0;flex:1;font-size:20px;color:#5c0011;min-width:200px;', 'Google Workspace User Management'));
    head.appendChild(el('span', 'font-size:12px;color:' + C.muted + ';', st.roleLabel + (st.readOnly ? ' · read-only' : '')));
    v.appendChild(head);
    var tabs = el('div', 'display:flex;gap:6px;margin:6px 0 10px;flex-wrap:wrap;'); tabs.setAttribute('role', 'tablist');
    [['users', '👥 User Management'], ['audit', '📜 Audit Log']].forEach(function (t) {
      var b = btn(t[1], sub === t[0] ? 'primary' : ''); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', sub === t[0] ? 'true' : 'false');
      b.onclick = function () { sub = t[0]; frame(); }; tabs.appendChild(b);
    });
    v.appendChild(tabs);
    els.msg = el('div', 'font-size:13px;min-height:18px;margin:2px 0 6px;'); v.appendChild(els.msg);
    els.body = el('div'); v.appendChild(els.body);
    if (sub === 'audit') auditView(); else usersView();
  }

  /* ---------------- User Management ---------------- */
  function usersView() {
    var b = els.body; b.textContent = '';
    var tools = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:8px;');
    els.synced = el('span', 'font-size:12px;color:' + C.muted + ';flex:1;min-width:180px;', data ? 'Google list from ' + whenTime(data.syncedAt) : 'Loading…');
    tools.appendChild(els.synced);
    if (st.canWrite) { var sy = btn('🔄 Sync now'); sy.onclick = function () { once('sync', sy, function () { return call('workspaceSync', []).then(function (r) { success('Synced ' + r.count + ' Google accounts.', 'ஒத்திசைக்கப்பட்டது.'); data = null; load(); }); }); }; tools.appendChild(sy); }
    if (st.canExport) { var ex = btn('⬇️ Export CSV'); ex.onclick = function () { once('export', ex, exportCsv); }; tools.appendChild(ex); }
    var ac = el('a', 'font-size:13px;color:#1a73e8;margin-left:4px;', 'Open Google Admin console ↗'); ac.href = st.adminConsole; ac.target = '_blank'; ac.rel = 'noopener noreferrer'; tools.appendChild(ac);
    b.appendChild(tools);
    els.warn = el('div'); b.appendChild(els.warn);
    els.cards = el('div', 'display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;margin-bottom:10px;'); b.appendChild(els.cards);
    els.alerts = el('div'); b.appendChild(els.alerts);
    b.appendChild(filters());
    els.bulk = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0;'); b.appendChild(els.bulk);
    els.table = el('div', 'overflow-x:auto;background:#fff;border:1px solid ' + C.border + ';border-radius:10px;'); b.appendChild(els.table);
    els.pager = el('div', 'display:flex;align-items:center;gap:8px;margin:8px 0;font-size:13px;'); b.appendChild(els.pager);
    if (data) paint(); else load();
  }
  function select(label, key, options) {
    var wrap = el('label', 'display:flex;flex-direction:column;font-size:11px;color:' + C.muted + ';gap:2px;', label);
    var s = el('select', 'padding:6px;border:1px solid #c4c9d2;border-radius:6px;font-size:13px;min-width:120px;');
    options.forEach(function (o) { var op = el('option', '', o[1]); op.value = o[0]; s.appendChild(op); });
    s.value = q[key] || ''; s.onchange = function () { q[key] = s.value; q.page = 1; load(); };
    wrap.appendChild(s); return wrap;
  }
  function filters() {
    var box = el('div', 'display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;background:#fff;border:1px solid ' + C.border + ';border-radius:10px;padding:10px;margin-bottom:6px;');
    var sw = el('label', 'display:flex;flex-direction:column;font-size:11px;color:' + C.muted + ';gap:2px;flex:1;min-width:200px;', 'Search (name, e-mail, APS ID, class)');
    var si = el('input', 'padding:7px;border:1px solid #c4c9d2;border-radius:6px;font-size:13px;'); si.type = 'search'; si.maxLength = 80; si.value = q.search; si.placeholder = 'e.g. Meena or aps1234';
    var t = null; si.oninput = function () { clearTimeout(t); t = setTimeout(function () { q.search = si.value.trim(); q.page = 1; load(); }, 350); };
    sw.appendChild(si); box.appendChild(sw);
    box.appendChild(select('Domain', 'domain', [['', 'All domains']].concat(st.domains.map(function (d) { return [d, d]; }))));
    box.appendChild(select('Lifecycle', 'lifecycle', [['', 'All'], ['Active', 'Active'], ['New', 'New'], ['Inactive', 'Inactive'], ['Suspended', 'Suspended']]));
    box.appendChild(select('APS record', 'aps', [['', 'All'], ['Student', 'Student'], ['Teacher', 'Teacher'], ['Class Support', 'Class Support'], ['HM / VP', 'HM / VP'], ['Head Master', 'Head Master'], ['Admin', 'Admin'], ['Super Admin', 'Super Admin'], ['BOD', 'BOD'], ['Zoho Student', 'Zoho Student (not in a class)'], ['none', 'No APS record']]));
    var fl = [['', 'Any']]; Object.keys(st.flagText).forEach(function (k) { fl.push([k, st.flagText[k]]); });
    box.appendChild(select('Issue', 'flag', fl));
    els.filterHasOu = !!(data && data.orgUnits && data.orgUnits.length > 1);
    if (els.filterHasOu) box.appendChild(select('Org unit', 'orgUnit', [['', 'All']].concat(data.orgUnits.map(function (o) { return [o, o]; }))));
    box.appendChild(select('Sort by', 'sort', [['name', 'Name'], ['email', 'E-mail'], ['lastLogin', 'Last sign-in'], ['created', 'Created'], ['lifecycle', 'Lifecycle'], ['aps', 'APS record'], ['orgUnit', 'Org unit']]));
    box.appendChild(select('Order', 'dir', [['asc', 'A → Z / oldest'], ['desc', 'Z → A / newest']]));
    var rs = btn('Reset'); rs.onclick = function () { q = { search: '', domain: '', lifecycle: '', aps: '', flag: '', quick: '', orgUnit: '', sort: 'name', dir: 'asc', page: 1, pageSize: 50 }; picked = {}; usersView(); load(); };
    box.appendChild(rs);
    return box;
  }
  function load() {
    if (els.table) els.table.textContent = 'Loading Google Workspace accounts…';
    if (els.pager) els.pager.textContent = '';
    return call('workspaceList', [q]).then(function (r) { data = r; if (els.msg && els.msg.style.color === C.bad) msg(''); if (sub === 'users' && els.cards) paint(); }, function (e) { if (els.table) els.table.textContent = ''; msg(errText(e), true); });
  }
  var QUICK_LABEL = { attention: 'Needs attention', active: 'Active', inactive: 'Inactive', neverSignedIn: 'Never signed in', newAccounts: 'New', suspended: 'Suspended', noAps: 'No APS record', suspendedActiveAps: 'Suspended but active in APS', noRecovery: 'No recovery e-mail', students: 'Students', teachers: 'Teachers' };
  /** A card or an alert's Show = that list only (the domain choice stays; search and other filters are cleared). */
  function onlyQuick(quick) {
    var dom = q.domain;
    q = { search: '', domain: dom, lifecycle: '', aps: '', flag: '', quick: quick, orgUnit: '', sort: q.sort, dir: q.dir, page: 1, pageSize: 50 };
    usersView(); load();
  }
  function card(label, n, quick, color) {
    var c = el('button', 'text-align:left;background:#fff;border:1px solid ' + (q.quick === quick && quick ? C.maroon : C.border) + ';border-radius:10px;padding:9px 10px;cursor:pointer;');
    c.type = 'button';
    c.appendChild(el('div', 'font-size:22px;font-weight:700;color:' + (color || '#202124') + ';', String(n)));
    c.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', label));
    c.onclick = function () { onlyQuick(q.quick === quick ? '' : quick); };
    return c;
  }
  function paint() {
    var r = data, s = r.summary;
    if (!els.filterHasOu && r.orgUnits && r.orgUnits.length > 1) { usersView(); return; } // first load: add the Org unit filter
    els.synced.textContent = 'Google list from ' + whenTime(r.syncedAt) + ' · ' + s.total + ' accounts in ' + st.domains.join(', ');
    els.warn.textContent = ''; if (r.warning) els.warn.appendChild(el('div', 'background:#fff4e5;border:1px solid #ffcc80;border-radius:8px;padding:8px;margin-bottom:8px;font-size:13px;', r.warning));
    els.cards.textContent = '';
    els.cards.appendChild(card('All accounts', s.total, ''));
    els.cards.appendChild(card('Active', s.active, 'active', C.good));
    els.cards.appendChild(card('Inactive (' + st.inactiveDays + '+ days)', s.inactive, 'inactive', C.warn));
    els.cards.appendChild(card('Never signed in', s.neverSignedIn, 'neverSignedIn', C.warn));
    els.cards.appendChild(card('New (' + st.newDays + ' days)', s.newAccounts, 'newAccounts', '#1565c0'));
    els.cards.appendChild(card('Suspended', s.suspended, 'suspended', C.bad));
    els.cards.appendChild(card('No APS record', s.noAps, 'noAps', C.bad));
    els.cards.appendChild(card('Needs attention', s.attention, 'attention', C.bad));
    els.alerts.textContent = '';
    if (s.suspendedActiveAps) els.alerts.appendChild(alertRow('⚠️ ' + s.suspendedActiveAps + ' suspended account(s) are still active in APS (class roster or staff list).', 'suspendedActiveAps'));
    if (s.noRecovery) {
      var ar = alertRow('ℹ️ ' + s.noRecovery + ' account(s) have no recovery (personal) e-mail in Google.', 'noRecovery');
      if (st.canWrite && st.reminderOn) { // v0.58.1: ask them (APS address, copy to the Zoho family e-mail) to add one
        var ask = btn('✉️ Ask them to add one');
        ask.onclick = function () { once('askrec', ask, function () { return call('workspaceSelect', [{ quick: 'noRecovery', domain: q.domain }]).then(function (r) { reminderFlow(r.emails, 'RECOVERY'); }); }); };
        ar.appendChild(ask);
      }
      els.alerts.appendChild(ar);
    }
    if (r.missing && r.missing.length) {
      var d = el('details', 'background:#fff;border:1px solid ' + C.border + ';border-radius:8px;padding:8px;margin-bottom:8px;font-size:13px;');
      d.appendChild(el('summary', 'cursor:pointer;font-weight:600;', '🔎 ' + r.missing.length + (r.missing.length >= 50 ? '+' : '') + ' APS member(s) without a Google Workspace account'));
      r.missing.forEach(function (m) { d.appendChild(el('div', 'padding:2px 0;', m.email + ' — ' + m.aps)); });
      els.alerts.appendChild(d);
    }
    paintBulk(); paintTable(); paintPager();
  }
  function alertRow(text, quick) {
    var a = el('div', 'display:flex;gap:8px;align-items:center;background:#fff8e1;border:1px solid #ffe082;border-radius:8px;padding:7px 9px;margin-bottom:6px;font-size:13px;');
    a.appendChild(el('span', 'flex:1;', text)); var b = btn('Show'); b.onclick = function () { onlyQuick(quick); }; a.appendChild(b); return a;
  }
  function pickedList() { return Object.keys(picked).filter(function (k) { return picked[k]; }); }
  function paintBulk() {
    var b = els.bulk; b.textContent = '';
    if (q.quick) {
      var chip = el('span', 'display:inline-flex;align-items:center;gap:6px;background:#f6e7ea;border:1px solid ' + C.maroon + ';color:' + C.maroon + ';border-radius:14px;padding:3px 10px;font-size:12px;font-weight:600;', 'Showing: ' + (QUICK_LABEL[q.quick] || q.quick));
      var x = el('button', 'border:0;background:none;cursor:pointer;color:' + C.maroon + ';font-weight:700;', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Show all');
      x.onclick = function () { onlyQuick(''); }; chip.appendChild(x); b.appendChild(chip);
    }
    var n = pickedList().length;
    b.appendChild(el('span', 'font-size:13px;color:' + C.muted + ';', n ? n + ' selected' : (st.canWrite ? 'Tick accounts, or select all, for reminders or Suspend / Restore.' : '')));
    if (!st.canWrite) return;
    if (data && data.total > n) {
      var all = btn('☑️ Select all ' + data.total + ' matching');
      all.onclick = function () { once('select', all, function () { return call('workspaceSelect', [q]).then(function (r) { picked = {}; r.emails.forEach(function (e) { picked[e] = true; }); paintBulk(); paintTable(); if (r.total > r.emails.length) msg('Selected the first ' + r.emails.length + ' of ' + r.total + '.', true); }); }); };
      b.appendChild(all);
    }
    if (!n) return;
    if (st.reminderOn) {
      var rb = btn('✉️ Send sign-in reminder'); rb.onclick = function () { reminderFlow(pickedList(), 'SIGNIN'); }; b.appendChild(rb);
      var rr = btn('✉️ Ask to add recovery e-mail'); rr.onclick = function () { reminderFlow(pickedList(), 'RECOVERY'); }; b.appendChild(rr);
    }
    if (st.canSuspend) {
      var sb = btn('⛔ Suspend', 'danger'); sb.onclick = function () { suspendFlow(pickedList(), true); }; b.appendChild(sb);
      var rs = btn('✅ Restore'); rs.onclick = function () { suspendFlow(pickedList(), false); }; b.appendChild(rs);
    }
    var cl = btn('Clear selection'); cl.onclick = function () { picked = {}; paintBulk(); paintTable(); }; b.appendChild(cl);
  }
  function paintTable() {
    var t = el('table', 'width:100%;border-collapse:collapse;font-size:13px;'), hr = el('tr', 'background:#f6f1f2;text-align:left;');
    var cols = ['Name / e-mail', 'APS record / Google Classroom', 'Status', 'Last sign-in', 'Created', 'Org unit', 'Issues'];
    if (st.canWrite) { // select / unselect every account on this page
      var h0 = el('th', 'padding:8px;border-bottom:1px solid ' + C.border + ';'), all = el('input'); all.type = 'checkbox'; all.setAttribute('aria-label', 'Select all on this page');
      all.checked = data.users.length > 0 && data.users.every(function (u) { return picked[u.email]; });
      all.onclick = function () { data.users.forEach(function (u) { picked[u.email] = all.checked; }); paintBulk(); paintTable(); };
      h0.appendChild(all); hr.appendChild(h0);
    }
    cols.forEach(function (c) { hr.appendChild(el('th', 'padding:8px;border-bottom:1px solid ' + C.border + ';white-space:nowrap;', c)); });
    var th = el('thead'); th.appendChild(hr); t.appendChild(th);
    var tb = el('tbody');
    if (!data.users.length) { var tr0 = el('tr'), td0 = el('td', 'padding:14px;color:' + C.muted + ';', 'No accounts match these filters.' + (q.search || q.lifecycle || q.aps || q.flag || q.orgUnit ? ' Press Reset to clear the search and filters.' : '')); td0.colSpan = cols.length + (st.canWrite ? 1 : 0); tr0.appendChild(td0); tb.appendChild(tr0); }
    data.users.forEach(function (u) {
      var tr = el('tr', 'border-bottom:1px solid #f0f0f0;cursor:pointer;');
      tr.onmouseenter = function () { tr.style.background = '#fafafa'; }; tr.onmouseleave = function () { tr.style.background = ''; };
      if (st.canWrite) {
        var tc = el('td', 'padding:6px 8px;'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!picked[u.email]; cb.setAttribute('aria-label', 'Select ' + u.email);
        cb.onclick = function (e) { e.stopPropagation(); picked[u.email] = cb.checked; paintBulk(); };
        tc.onclick = function (e) { e.stopPropagation(); };
        tc.appendChild(cb); tr.appendChild(tc);
      }
      var nm = el('td', 'padding:6px 8px;'); nm.appendChild(el('div', 'font-weight:600;', u.name)); nm.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', u.email)); tr.appendChild(nm);
      var ap = el('td', 'padding:6px 8px;');
      ap.appendChild(el('div', u.aps === 'No APS record' ? 'color:' + C.bad + ';' : '', u.aps));
      (u.classes || []).forEach(function (c) { ap.appendChild(el('div', 'font-size:11px;color:#1a5276;margin-top:2px;', '🏫 ' + c)); }); // the full Google Classroom name
      tr.appendChild(ap);
      var stc = el('td', 'padding:6px 8px;'); stc.appendChild(badge(u.lifecycle, LIFE[u.lifecycle] || C.muted)); if (u.isAdmin) { stc.appendChild(document.createTextNode(' ')); stc.appendChild(badge('Google admin', '#455a64')); } tr.appendChild(stc);
      tr.appendChild(el('td', 'padding:6px 8px;white-space:nowrap;', u.lastLogin ? when(u.lastLogin) + ' (' + u.daysSinceLogin + ' d)' : 'Never'));
      tr.appendChild(el('td', 'padding:6px 8px;white-space:nowrap;', when(u.created)));
      tr.appendChild(el('td', 'padding:6px 8px;font-size:12px;', u.orgUnit));
      tr.appendChild(el('td', 'padding:6px 8px;font-size:12px;color:' + (u.attention ? C.bad : C.muted) + ';', u.flags.filter(function (f) { return f !== 'GOOGLE_ADMIN'; }).map(function (f) { return st.flagText[f] || f; }).join(' · ')));
      tr.onclick = function () { detail(u.email); };
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    els.table.textContent = ''; els.table.appendChild(t);
  }
  function paintPager() {
    var p = els.pager; p.textContent = '';
    var pages = Math.max(1, Math.ceil(data.total / data.pageSize));
    var prev = btn('‹ Previous'); prev.disabled = data.page <= 1; prev.onclick = function () { q.page = data.page - 1; load(); };
    var next = btn('Next ›'); next.disabled = data.page >= pages; next.onclick = function () { q.page = data.page + 1; load(); };
    p.appendChild(prev); p.appendChild(el('span', '', 'Page ' + data.page + ' of ' + pages + ' · ' + data.total + ' account(s)')); p.appendChild(next);
  }
  function exportCsv() {
    return call('workspaceExport', [q]).then(function (r) {
      var blob = new Blob(['﻿' + r.csv], { type: 'text/csv;charset=utf-8' }), url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = r.fileName; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
      success('Exported ' + r.count + ' account(s).', r.count + ' கணக்குகள் ஏற்றுமதி செய்யப்பட்டன.');
    });
  }

  /* ---------------- dialogs ---------------- */
  function overlay(title) {
    var o = el('div', 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9000;display:flex;align-items:flex-start;justify-content:center;padding:40px 12px;overflow:auto;');
    var box = el('div', 'background:#fff;border-radius:12px;max-width:640px;width:100%;padding:16px 18px;box-shadow:0 8px 30px rgba(0,0,0,.3);');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    var h = el('div', 'display:flex;align-items:center;gap:8px;margin-bottom:8px;'); h.appendChild(el('h3', 'margin:0;flex:1;font-size:17px;color:#5c0011;', title));
    var x = btn('✕'); x.setAttribute('aria-label', 'Close'); x.onclick = function () { o.remove(); }; h.appendChild(x);
    box.appendChild(h); o.appendChild(box);
    o.addEventListener('click', function (e) { if (e.target === o) o.remove(); });
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { o.remove(); document.removeEventListener('keydown', k); } });
    document.body.appendChild(o);
    var m = el('div', 'font-size:13px;min-height:16px;margin:4px 0;'); box.appendChild(m);
    return { o: o, box: box, err: function (t) { m.textContent = t || ''; m.style.color = C.bad; }, close: function () { o.remove(); } };
  }
  function kv(box, k, v, color) { var r = el('div', 'display:flex;gap:8px;padding:3px 0;font-size:13px;border-bottom:1px solid #f4f4f4;'); r.appendChild(el('div', 'width:170px;color:' + C.muted + ';flex-shrink:0;', k)); r.appendChild(el('div', 'flex:1;word-break:break-word;' + (color ? 'color:' + color + ';' : ''), v)); box.appendChild(r); }
  function detail(email) {
    var d = overlay('Account details'); d.box.appendChild(el('div', 'color:' + C.muted + ';font-size:13px;', 'Loading…'));
    call('workspaceUser', [email]).then(function (r) {
      var u = r.user, b = d.box; b.removeChild(b.lastChild);
      kv(b, 'Name', u.name); kv(b, 'APS e-mail', u.email); kv(b, 'APS ID', u.apsId || '—'); kv(b, 'APS record', u.aps, u.aps === 'No APS record' ? C.bad : '');
      if (u.classes.length) kv(b, 'Classes', u.classes.join(' · '));
      kv(b, 'Status', u.lifecycle + (u.suspended && u.suspensionReason ? ' (' + u.suspensionReason + ')' : ''), LIFE[u.lifecycle]);
      kv(b, 'Last sign-in', u.lastLogin ? whenTime(u.lastLogin) + ' (' + u.daysSinceLogin + ' days ago)' : 'Never');
      kv(b, 'Created', whenTime(u.created)); kv(b, 'Org unit', u.orgUnit); kv(b, 'Google admin', u.isAdmin ? 'Yes' : 'No');
      kv(b, 'Personal e-mail', r.personal.email ? r.personal.email + ' (from ' + r.personal.source + ')' : 'Not found — ' + r.personal.reason, r.personal.email ? '' : C.warn);
      kv(b, 'Issues', u.flagText.length ? u.flagText.join(' · ') : 'None', u.attention ? C.bad : '');
      b.appendChild(el('div', 'font-weight:600;font-size:13px;margin:10px 0 4px;', 'Reminder history'));
      if (!r.reminders.length) b.appendChild(el('div', 'font-size:13px;color:' + C.muted + ';', 'No reminder sent yet.'));
      r.reminders.forEach(function (x) { b.appendChild(el('div', 'font-size:12px;padding:2px 0;', whenTime(x.at) + ' · ' + (x.kind === 'NEVER' ? 'never signed in' : x.kind === 'RECOVERY' ? 'add recovery e-mail' : 'inactive') + ' · to ' + x.to + ' (' + x.source + ') · by ' + x.by + ' · ' + x.status)); });
      var act = el('div', 'margin-top:12px;display:flex;flex-wrap:wrap;gap:4px;align-items:center;');
      if (st.canWrite && st.reminderOn && !u.suspended) { var rb = btn('✉️ Send reminder'); rb.onclick = function () { d.close(); reminderFlow([u.email], 'SIGNIN'); }; act.appendChild(rb); }
      if (st.canWrite && st.reminderOn && !u.suspended && u.flags.indexOf('NO_RECOVERY_EMAIL') > -1) { var rq = btn('✉️ Ask to add recovery e-mail'); rq.onclick = function () { d.close(); reminderFlow([u.email], 'RECOVERY'); }; act.appendChild(rq); }
      if (st.canSuspend) {
        if (u.suspended) { var rs = btn('✅ Restore'); rs.onclick = function () { d.close(); suspendFlow([u.email], false); }; act.appendChild(rs); }
        else if (!r.protected) { var sb = btn('⛔ Suspend', 'danger'); sb.onclick = function () { d.close(); suspendFlow([u.email], true); }; act.appendChild(sb); }
        else act.appendChild(el('span', 'font-size:12px;color:' + C.muted + ';', r.protected));
      }
      var g = el('a', 'font-size:13px;color:#1a73e8;margin-left:6px;', 'Open in Google Admin console ↗'); g.href = st.adminConsole; g.target = '_blank'; g.rel = 'noopener noreferrer'; act.appendChild(g);
      b.appendChild(act);
    }, function (e) { d.box.removeChild(d.box.lastChild); d.err(errText(e)); });
  }
  function chunks(list, n) { var out = []; for (var i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; }
  /** Long lists: the first `max` lines, then "… and N more". */
  function listLines(b, items, max, line) {
    items.slice(0, max).forEach(function (x) { b.appendChild(el('div', 'font-size:12px;padding:2px 0;', line(x))); });
    if (items.length > max) b.appendChild(el('div', 'font-size:12px;padding:2px 0;color:' + C.muted + ';', '… and ' + (items.length - max) + ' more'));
  }
  function reminderFlow(emails, type) {
    type = type === 'RECOVERY' ? 'RECOVERY' : 'SIGNIN';
    var d = overlay(type === 'RECOVERY' ? 'Ask to add a recovery (personal) e-mail' : 'Send sign-in reminder e-mail'); var wait = el('div', 'font-size:13px;color:' + C.muted + ';', 'Checking who can get a reminder…'); d.box.appendChild(wait);
    var parts = chunks(emails, st.bulkMax), batches = [], eligible = [], skipped = [], mailOn = true, i = 0;
    (function next() { // preview in batches of WORKSPACE_BULK_MAX (nothing is sent)
      if (!document.body.contains(d.o)) return;
      if (i >= parts.length) return show();
      wait.textContent = 'Checking who can get a reminder… ' + Math.min(emails.length, (i + 1) * st.bulkMax) + ' / ' + emails.length;
      call('workspaceReminderPreview', [parts[i], type]).then(function (r) {
        batches.push(r.eligible.map(function (x) { return x.email; })); eligible = eligible.concat(r.eligible); skipped = skipped.concat(r.skipped); mailOn = r.mailOn; i++; next();
      }, function (e) { wait.remove(); d.err(errText(e)); });
    })();
    function show() {
      wait.remove(); var b = d.box;
      b.appendChild(el('p', 'font-size:13px;margin:4px 0 8px;', type === 'RECOVERY'
        ? 'The e-mail goes to the student\'s own APS address, with a copy to the family e-mail in Zoho when there is one. It explains how to add a recovery (personal) e-mail at myaccount.google.com; it never contains a password.'
        : 'The reminder goes to the personal e-mail (Zoho family record first, then the Google recovery e-mail). It asks the person to sign in; it never contains a password.'));
      if (eligible.length) {
        b.appendChild(el('div', 'font-weight:600;font-size:13px;', eligible.length + ' will get a reminder:'));
        listLines(b, eligible, 30, function (x) { return x.kind === 'RECOVERY' ? x.name + ' → ' + x.to + ((x.cc || []).length ? ' (copy: ' + x.cc.join(', ') + ')' : ' (no family e-mail in Zoho)') : x.name + ' <' + x.email + '> → ' + x.to + ' (' + x.source + ', ' + (x.kind === 'NEVER' ? 'never signed in' : 'inactive') + ')'; });
      }
      if (skipped.length) {
        var why = {}; skipped.forEach(function (x) { var k = x.why.replace(/\(.*$/, '').replace(/on \d{4}-\d{2}-\d{2}/, '').trim(); why[k] = (why[k] || 0) + 1; });
        b.appendChild(el('div', 'font-weight:600;font-size:13px;margin-top:8px;color:' + C.warn + ';', skipped.length + ' will NOT get one: ' + Object.keys(why).map(function (k) { return why[k] + ' ' + k; }).join(' · ')));
        var det = el('details', 'font-size:12px;'); det.appendChild(el('summary', 'cursor:pointer;', 'Show the list'));
        listLines(det, skipped, 300, function (x) { return x.email + ' — ' + x.why; }); b.appendChild(det);
      }
      if (!mailOn) { d.err('E-mail from the Azure Dashboard is not switched on (AZURE_MAIL).'); return; }
      if (!eligible.length) return;
      if (eligible.length > st.reminderHourly) { d.err('At most ' + st.reminderHourly + ' reminder e-mails per hour. Please select fewer accounts.'); return; }
      var go = btn('Send ' + eligible.length + ' e-mail' + (eligible.length > 1 ? 's' : ''), 'primary'), cancel = btn('Cancel'); cancel.onclick = d.close;
      var prog = el('div', 'font-size:13px;margin-top:6px;color:' + C.muted + ';');
      go.onclick = function () {
        if (busy.remind) return; busy.remind = 1; go.disabled = true; cancel.disabled = true;
        var sent = 0, failed = [], j = 0, todo = batches.filter(function (x) { return x.length; });
        (function send() {
          if (j >= todo.length) {
            delete busy.remind; d.close(); picked = {};
            success((type === 'RECOVERY' ? 'Recovery e-mail request sent to ' : 'Reminder sent to ') + sent + ' account(s)' + (failed.length ? ' · ' + failed.length + ' failed' : '') + '.', sent + ' கணக்குகளுக்கு நினைவூட்டல் அனுப்பப்பட்டது.');
            if (failed.length) msg(failed.length + ' reminder(s) failed: ' + failed.slice(0, 20).join(', '), true);
            data = null; load(); return;
          }
          go.textContent = 'Sending… ' + sent + ' / ' + eligible.length;
          call('workspaceSendReminder', [todo[j], todo[j].length, type]).then(function (r) { sent += r.sent.length; failed = failed.concat(r.failed); j++; send(); },
            function (e) { delete busy.remind; cancel.disabled = false; go.textContent = 'Stopped'; d.err((sent ? sent + ' sent, then stopped: ' : '') + errText(e)); if (sent) { picked = {}; data = null; load(); } });
        })();
      };
      var row = el('div', 'margin-top:12px;'); row.appendChild(go); row.appendChild(cancel); b.appendChild(row); b.appendChild(prog);
    }
  }
  function suspendFlow(emails, suspend) {
    var rows = (data && data.users) || [], bulk = emails.length > st.bulkMax, b;
    var d = overlay((suspend ? 'Suspend ' : 'Restore ') + emails.length + ' Google account' + (emails.length > 1 ? 's' : '')); b = d.box;
    b.appendChild(el('p', 'font-size:13px;margin:4px 0 8px;', suspend ? 'Suspended accounts cannot sign in to Gmail, Classroom or Meet until restored. Nothing is deleted. Google Workspace admins and APS Admin accounts cannot be suspended here' + (bulk ? ' — they are skipped and listed.' : '.')
      : 'The account(s) will be able to sign in again.'));
    listLines(b, emails, 30, function (e) { var u = rows.filter(function (x) { return x.email === e; })[0]; return e + (u ? ' — ' + u.aps : ''); });
    var activeAps = suspend && emails.some(function (e) { var u = rows.filter(function (x) { return x.email === e; })[0]; return !u || (u.aps !== 'No APS record' && u.aps !== 'Zoho Student'); });
    var lab = el('label', 'display:block;font-weight:600;font-size:13px;margin:10px 0 4px;', 'Reason (required, kept in the audit log)');
    var reason = el('textarea', 'width:100%;box-sizing:border-box;min-height:60px;padding:7px;border:1px solid #c4c9d2;border-radius:6px;font-size:13px;'); reason.maxLength = 300;
    b.appendChild(lab); b.appendChild(reason);
    var ack = null, typed = null;
    if (activeAps) {
      var al = el('label', 'display:flex;gap:6px;align-items:flex-start;font-size:13px;margin-top:8px;color:' + C.bad + ';');
      ack = el('input'); ack.type = 'checkbox'; al.appendChild(ack);
      al.appendChild(el('span', '', 'I understand that some of these accounts may still be active in APS (class roster or staff list) and will lose access to classes.'));
      b.appendChild(al);
    }
    if (bulk) { // many accounts: type the number to confirm
      b.appendChild(el('label', 'display:block;font-weight:600;font-size:13px;margin:10px 0 4px;', 'Type ' + emails.length + ' to confirm'));
      typed = el('input', 'padding:7px;border:1px solid #c4c9d2;border-radius:6px;font-size:13px;width:120px;'); typed.inputMode = 'numeric'; b.appendChild(typed);
    }
    var go = btn(suspend ? 'Suspend' : 'Restore', suspend ? 'danger' : 'primary'), cancel = btn('Cancel'); cancel.onclick = d.close;
    go.onclick = function () {
      if (busy.susp) return;
      if (reason.value.trim().length < 5) { d.err('Please enter a reason (at least 5 characters).'); return; }
      if (ack && !ack.checked) { d.err('Please tick the confirmation first.'); return; }
      if (typed && typed.value.trim() !== String(emails.length)) { d.err('Please type ' + emails.length + ' to confirm.'); return; }
      busy.susp = 1; go.disabled = true; cancel.disabled = true;
      var parts = chunks(emails, st.bulkMax), j = 0, done = [], failed = [], skipped = [], why = reason.value.trim(), opts = { skipProtected: bulk };
      (function nextBatch() {
        if (j >= parts.length) {
          delete busy.susp; d.close(); picked = {};
          if (suspend) success(done.length + ' account(s) suspended.', done.length + ' கணக்குகள் இடைநிறுத்தப்பட்டன.');
          else success(done.length + ' account(s) restored.', done.length + ' கணக்குகள் மீட்டமைக்கப்பட்டன.');
          var notes = failed.map(function (f) { return f.email + ': ' + f.error; }).concat(skipped.map(function (x) { return x.email + ' skipped: ' + x.why; }));
          if (notes.length) msg(notes.slice(0, 15).join(' · ') + (notes.length > 15 ? ' · … ' + (notes.length - 15) + ' more' : ''), true);
          data = null; load(); return;
        }
        go.textContent = 'Please wait… ' + done.length + ' / ' + emails.length;
        call(suspend ? 'workspaceSuspend' : 'workspaceRestore', suspend ? [parts[j], why, !!(ack && ack.checked), opts] : [parts[j], why, opts]).then(function (r) {
          done = done.concat(r.done); failed = failed.concat(r.failed || []); skipped = skipped.concat(r.skipped || []); j++; nextBatch();
        }, function (e) { delete busy.susp; cancel.disabled = false; go.textContent = 'Stopped'; d.err((done.length ? done.length + ' done, then stopped: ' : '') + errText(e)); if (done.length) { picked = {}; data = null; load(); } });
      })();
    };
    var row = el('div', 'margin-top:12px;'); row.appendChild(go); row.appendChild(cancel); b.appendChild(row);
    reason.focus();
  }

  /* ---------------- Audit Log ---------------- */
  function auditView() {
    var b = els.body; b.textContent = '';
    var f = { action: '', admin: '', target: '', from: '', to: '' };
    var box = el('div', 'display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;background:#fff;border:1px solid ' + C.border + ';border-radius:10px;padding:10px;margin-bottom:8px;');
    var field = function (label, key, type, opts) {
      var w = el('label', 'display:flex;flex-direction:column;font-size:11px;color:' + C.muted + ';gap:2px;', label), i;
      if (opts) { i = el('select', 'padding:6px;border:1px solid #c4c9d2;border-radius:6px;font-size:13px;'); opts.forEach(function (o) { var op = el('option', '', o || 'All'); op.value = o; i.appendChild(op); }); }
      else { i = el('input', 'padding:6px;border:1px solid #c4c9d2;border-radius:6px;font-size:13px;'); i.type = type; i.maxLength = 120; }
      i.onchange = function () { f[key] = i.value; run(); }; w.appendChild(i); box.appendChild(w);
    };
    field('Action', 'action', '', ['', 'SUSPEND', 'RESTORE', 'REMINDER', 'SYNC', 'EXPORT', 'VIEW_USER', 'DENIED']);
    field('Admin', 'admin', 'search'); field('Account', 'target', 'search'); field('From', 'from', 'date'); field('To', 'to', 'date');
    b.appendChild(box);
    var list = el('div', 'overflow-x:auto;background:#fff;border:1px solid ' + C.border + ';border-radius:10px;'); b.appendChild(list);
    function run() {
      list.textContent = 'Loading…';
      call('workspaceAudit', [f]).then(function (r) {
        var t = el('table', 'width:100%;border-collapse:collapse;font-size:12px;'), hr = el('tr', 'background:#f6f1f2;text-align:left;');
        ['When', 'Admin', 'Action', 'Account', 'Org unit', 'Before → after', 'Reason', 'Result', 'Ref'].forEach(function (c) { hr.appendChild(el('th', 'padding:7px;border-bottom:1px solid ' + C.border + ';white-space:nowrap;', c)); });
        t.appendChild(hr);
        if (!r.rows.length) { var tr0 = el('tr'), td0 = el('td', 'padding:12px;color:' + C.muted + ';', 'No audit entries.'); td0.colSpan = 9; tr0.appendChild(td0); t.appendChild(tr0); }
        r.rows.forEach(function (x) {
          var tr = el('tr', 'border-bottom:1px solid #f0f0f0;');
          [whenTime(x.at), x.admin, x.action, x.target, x.orgUnit, x.prevStatus || x.newStatus ? (x.prevStatus || '—') + ' → ' + (x.newStatus || '—') : '', x.reason, x.result + (x.error ? ': ' + x.error : ''), x.correlationId]
            .forEach(function (v, i) { tr.appendChild(el('td', 'padding:6px 7px;vertical-align:top;' + (i === 7 && x.result !== 'OK' && x.result !== 'SUCCESS' ? 'color:' + C.bad + ';' : ''), v)); });
          t.appendChild(tr);
        });
        list.textContent = ''; list.appendChild(t);
      }, function (e) { list.textContent = ''; msg(errText(e), true); });
    }
    run();
  }

  var tries = 0, t = setInterval(function () {
    if (++tries > 400 || !window.apsWorkspace) { if (tries > 400) clearInterval(t); return; }
    call('workspaceStatus', []).then(function (r) {
      clearInterval(t); if (!r || !r.enabled) return; st = r;
      var b = setInterval(function () { if (build()) clearInterval(b); }, 1000);
    }, function () { /* not signed in yet — try again */ });
  }, 2000);
})();
