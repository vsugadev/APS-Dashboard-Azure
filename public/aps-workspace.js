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
    box.appendChild(select('APS record', 'aps', [['', 'All'], ['Student', 'Student'], ['Teacher', 'Teacher'], ['Class Support', 'Class Support'], ['HM / VP', 'HM / VP'], ['Head Master', 'Head Master'], ['Admin', 'Admin'], ['Super Admin', 'Super Admin'], ['BOD', 'BOD'], ['none', 'No APS record']]));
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
    return call('workspaceList', [q]).then(function (r) { data = r; if (sub === 'users' && els.cards) paint(); }, function (e) { if (els.table) els.table.textContent = ''; msg(errText(e), true); });
  }
  function card(label, n, quick, color) {
    var c = el('button', 'text-align:left;background:#fff;border:1px solid ' + (q.quick === quick && quick ? C.maroon : C.border) + ';border-radius:10px;padding:9px 10px;cursor:pointer;');
    c.type = 'button';
    c.appendChild(el('div', 'font-size:22px;font-weight:700;color:' + (color || '#202124') + ';', String(n)));
    c.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', label));
    c.onclick = function () { q.quick = q.quick === quick ? '' : quick; q.page = 1; load(); };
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
    if (s.noRecovery) els.alerts.appendChild(alertRow('ℹ️ ' + s.noRecovery + ' account(s) have no recovery e-mail in Google (reminders then use Zoho, students only).', 'noRecovery'));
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
    a.appendChild(el('span', 'flex:1;', text)); var b = btn('Show'); b.onclick = function () { q.quick = quick; q.page = 1; load(); }; a.appendChild(b); return a;
  }
  function pickedList() { return Object.keys(picked).filter(function (k) { return picked[k]; }); }
  function paintBulk() {
    var b = els.bulk; b.textContent = '';
    var n = pickedList().length;
    b.appendChild(el('span', 'font-size:13px;color:' + C.muted + ';', n ? n + ' selected' : (st.canWrite ? 'Tick accounts for reminders or Suspend / Restore (at most ' + st.bulkMax + ').' : '')));
    if (!n || !st.canWrite) return;
    if (st.reminderOn) { var rb = btn('✉️ Send reminder'); rb.onclick = function () { reminderFlow(pickedList(), rb); }; b.appendChild(rb); }
    if (st.canSuspend) {
      var sb = btn('⛔ Suspend', 'danger'); sb.onclick = function () { suspendFlow(pickedList(), true); }; b.appendChild(sb);
      var rs = btn('✅ Restore'); rs.onclick = function () { suspendFlow(pickedList(), false); }; b.appendChild(rs);
    }
    var cl = btn('Clear'); cl.onclick = function () { picked = {}; paintBulk(); paintTable(); }; b.appendChild(cl);
  }
  function paintTable() {
    var t = el('table', 'width:100%;border-collapse:collapse;font-size:13px;'), hr = el('tr', 'background:#f6f1f2;text-align:left;');
    var cols = (st.canWrite ? [''] : []).concat(['Name / e-mail', 'APS record', 'Status', 'Last sign-in', 'Created', 'Org unit', 'Issues']);
    cols.forEach(function (c) { hr.appendChild(el('th', 'padding:8px;border-bottom:1px solid ' + C.border + ';white-space:nowrap;', c)); });
    var th = el('thead'); th.appendChild(hr); t.appendChild(th);
    var tb = el('tbody');
    if (!data.users.length) { var tr0 = el('tr'), td0 = el('td', 'padding:14px;color:' + C.muted + ';', 'No accounts match these filters.'); td0.colSpan = cols.length; tr0.appendChild(td0); tb.appendChild(tr0); }
    data.users.forEach(function (u) {
      var tr = el('tr', 'border-bottom:1px solid #f0f0f0;cursor:pointer;');
      tr.onmouseenter = function () { tr.style.background = '#fafafa'; }; tr.onmouseleave = function () { tr.style.background = ''; };
      if (st.canWrite) {
        var tc = el('td', 'padding:6px 8px;'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!picked[u.email]; cb.setAttribute('aria-label', 'Select ' + u.email);
        cb.onclick = function (e) { e.stopPropagation(); if (cb.checked && pickedList().length >= st.bulkMax) { cb.checked = false; msg('At most ' + st.bulkMax + ' accounts at a time.', true); return; } picked[u.email] = cb.checked; paintBulk(); };
        tc.appendChild(cb); tr.appendChild(tc);
      }
      var nm = el('td', 'padding:6px 8px;'); nm.appendChild(el('div', 'font-weight:600;', u.name)); nm.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', u.email)); tr.appendChild(nm);
      tr.appendChild(el('td', 'padding:6px 8px;' + (u.aps === 'No APS record' ? 'color:' + C.bad + ';' : ''), u.aps));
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
      r.reminders.forEach(function (x) { b.appendChild(el('div', 'font-size:12px;padding:2px 0;', whenTime(x.at) + ' · ' + (x.kind === 'NEVER' ? 'never signed in' : 'inactive') + ' · to ' + x.to + ' (' + x.source + ') · by ' + x.by + ' · ' + x.status)); });
      var act = el('div', 'margin-top:12px;display:flex;flex-wrap:wrap;gap:4px;align-items:center;');
      if (st.canWrite && st.reminderOn && !u.suspended) { var rb = btn('✉️ Send reminder'); rb.onclick = function () { d.close(); reminderFlow([u.email], null); }; act.appendChild(rb); }
      if (st.canSuspend) {
        if (u.suspended) { var rs = btn('✅ Restore'); rs.onclick = function () { d.close(); suspendFlow([u.email], false); }; act.appendChild(rs); }
        else if (!r.protected) { var sb = btn('⛔ Suspend', 'danger'); sb.onclick = function () { d.close(); suspendFlow([u.email], true); }; act.appendChild(sb); }
        else act.appendChild(el('span', 'font-size:12px;color:' + C.muted + ';', r.protected));
      }
      var g = el('a', 'font-size:13px;color:#1a73e8;margin-left:6px;', 'Open in Google Admin console ↗'); g.href = st.adminConsole; g.target = '_blank'; g.rel = 'noopener noreferrer'; act.appendChild(g);
      b.appendChild(act);
    }, function (e) { d.box.removeChild(d.box.lastChild); d.err(errText(e)); });
  }
  function reminderFlow(emails, srcBtn) {
    var d = overlay('Send reminder e-mail'); var wait = el('div', 'font-size:13px;color:' + C.muted + ';', 'Checking who can get a reminder…'); d.box.appendChild(wait);
    call('workspaceReminderPreview', [emails]).then(function (r) {
      wait.remove(); var b = d.box;
      b.appendChild(el('p', 'font-size:13px;margin:4px 0 8px;', 'The reminder goes to the personal e-mail (Zoho family record first, then the Google recovery e-mail). It asks the person to sign in; it never contains a password.'));
      if (r.eligible.length) {
        b.appendChild(el('div', 'font-weight:600;font-size:13px;', r.eligible.length + ' will get a reminder:'));
        r.eligible.forEach(function (x) { b.appendChild(el('div', 'font-size:12px;padding:2px 0;', x.name + ' <' + x.email + '> → ' + x.to + ' (' + x.source + ', ' + (x.kind === 'NEVER' ? 'never signed in' : 'inactive') + ')')); });
      }
      if (r.skipped.length) {
        b.appendChild(el('div', 'font-weight:600;font-size:13px;margin-top:8px;color:' + C.warn + ';', r.skipped.length + ' will NOT get one:'));
        r.skipped.forEach(function (x) { b.appendChild(el('div', 'font-size:12px;padding:2px 0;', x.email + ' — ' + x.why)); });
      }
      if (!r.mailOn) { d.err('E-mail from the Azure Dashboard is not switched on (AZURE_MAIL).'); return; }
      if (!r.eligible.length) return;
      var go = btn('Send ' + r.eligible.length + ' reminder' + (r.eligible.length > 1 ? 's' : ''), 'primary'), cancel = btn('Cancel'); cancel.onclick = d.close;
      go.onclick = function () {
        if (busy.remind) return; busy.remind = 1; go.disabled = true; cancel.disabled = true; go.textContent = 'Sending…';
        call('workspaceSendReminder', [r.eligible.map(function (x) { return x.email; }), r.eligible.length]).then(function (s) {
          delete busy.remind; d.close(); picked = {};
          success('Reminder sent to ' + s.sent.length + ' account(s)' + (s.failed.length ? ' · ' + s.failed.length + ' failed' : '') + '.', s.sent.length + ' கணக்குகளுக்கு நினைவூட்டல் அனுப்பப்பட்டது.');
          if (s.failed.length) msg(s.failed.length + ' reminder(s) failed: ' + s.failed.join(', '), true);
          data = null; load();
        }, function (e) { delete busy.remind; go.disabled = false; cancel.disabled = false; go.textContent = 'Send'; d.err(errText(e)); });
      };
      var row = el('div', 'margin-top:12px;'); row.appendChild(go); row.appendChild(cancel); b.appendChild(row);
    }, function (e) { wait.remove(); d.err(errText(e)); });
  }
  function suspendFlow(emails, suspend) {
    var rows = (data && data.users) || [], d = overlay((suspend ? 'Suspend ' : 'Restore ') + emails.length + ' Google account' + (emails.length > 1 ? 's' : '')), b = d.box;
    b.appendChild(el('p', 'font-size:13px;margin:4px 0 8px;', suspend ? 'Suspended accounts cannot sign in to Gmail, Classroom or Meet until restored. Nothing is deleted. Google Workspace admins and APS Admin accounts cannot be suspended here.'
      : 'The account(s) will be able to sign in again.'));
    emails.forEach(function (e) { var u = rows.filter(function (x) { return x.email === e; })[0]; b.appendChild(el('div', 'font-size:12px;padding:2px 0;', e + (u ? ' — ' + u.aps : ''))); });
    var activeAps = suspend && emails.some(function (e) { var u = rows.filter(function (x) { return x.email === e; })[0]; return !u || u.aps !== 'No APS record'; });
    var lab = el('label', 'display:block;font-weight:600;font-size:13px;margin:10px 0 4px;', 'Reason (required, kept in the audit log)');
    var reason = el('textarea', 'width:100%;box-sizing:border-box;min-height:60px;padding:7px;border:1px solid #c4c9d2;border-radius:6px;font-size:13px;'); reason.maxLength = 300;
    b.appendChild(lab); b.appendChild(reason);
    var ack = null;
    if (activeAps) {
      var al = el('label', 'display:flex;gap:6px;align-items:flex-start;font-size:13px;margin-top:8px;color:' + C.bad + ';');
      ack = el('input'); ack.type = 'checkbox'; al.appendChild(ack);
      al.appendChild(el('span', '', 'I understand that at least one of these accounts is still active in APS (class roster or staff list) and will lose access to classes.'));
      b.appendChild(al);
    }
    var go = btn(suspend ? 'Suspend' : 'Restore', suspend ? 'danger' : 'primary'), cancel = btn('Cancel'); cancel.onclick = d.close;
    go.onclick = function () {
      if (busy.susp) return;
      if (reason.value.trim().length < 5) { d.err('Please enter a reason (at least 5 characters).'); return; }
      if (ack && !ack.checked) { d.err('Please tick the confirmation first.'); return; }
      busy.susp = 1; go.disabled = true; cancel.disabled = true; go.textContent = 'Please wait…';
      call(suspend ? 'workspaceSuspend' : 'workspaceRestore', suspend ? [emails, reason.value.trim(), !!(ack && ack.checked)] : [emails, reason.value.trim()]).then(function (r) {
        delete busy.susp; d.close(); picked = {};
        if (suspend) success(r.done.length + ' account(s) suspended.', r.done.length + ' கணக்குகள் இடைநிறுத்தப்பட்டன.');
        else success(r.done.length + ' account(s) restored.', r.done.length + ' கணக்குகள் மீட்டமைக்கப்பட்டன.');
        if (r.failed.length) msg(r.failed.map(function (f) { return f.email + ': ' + f.error; }).join(' · '), true);
        data = null; load();
      }, function (e) { delete busy.susp; go.disabled = false; cancel.disabled = false; go.textContent = suspend ? 'Suspend' : 'Restore'; d.err(errText(e)); });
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
