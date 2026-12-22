/*
 * Availability Text Follow-up for the APS Dashboard on Azure (v0.63.0; Administration ▾). Added by the Azure page only (render.ts, with
 * Weekly Availability on); the Apps Script dashboard is unchanged. Lists the teachers who have not answered this week's
 * 📅 Class Teacher Availability, split into USA / Canada and Rest of world, with the mobile number from the class section, a ready
 * personal message, copy buttons, and an audit record of each text sent BY HAND through Google Voice. v0.66.0: 💬 WhatsApp sub-tab —
 * the SERVER sends the approved WhatsApp template to the number in My Contact Information (Opt In only).
 * The server (weeklyConfirmText*) checks the role and Nilai scope on EVERY call — hiding a button here is only for convenience.
 * Values are shown as text only.
 */
(function () {
  'use strict';
  if (window.__apsAvailTextLoaded) return; window.__apsAvailTextLoaded = true;
  var acc = null, data = null, els = {}, sub = 'us', q = '', show = 'todo', busy = {}, drafts = {};
  var C = { maroon: '#7a0019', border: '#e0e0e0', muted: '#5f6368', bad: '#c62828', good: '#1e7d32', warn: '#b26a00', soft: '#f6f1f2' };
  var SKIPS = ['Already confirmed on the Dashboard', 'Contacted another way (call / message / e-mail)', 'Wrong or missing number', 'On leave / not teaching this week', 'Other'];

  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined && text !== null) e.textContent = text; return e; }
  function call(fn, args) { return new Promise(function (res, rej) { window.apsWeeklyConfirm.call(fn, args, res, function (e) { rej(e || new Error('failed')); }); }); }
  function btn(label, kind) {
    var b = el('button', 'margin:3px 6px 3px 0;padding:8px 13px;min-height:38px;border-radius:6px;cursor:pointer;font-weight:600;font-size:13px;border:1px solid ' +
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
  function once(key, b, work, onErr) {
    if (busy[key]) return; busy[key] = 1;
    var old = b ? b.textContent : ''; if (b) { b.disabled = true; b.setAttribute('aria-busy', 'true'); b.textContent = 'Please wait…'; }
    var done = function () { delete busy[key]; if (b) { b.disabled = false; b.removeAttribute('aria-busy'); b.textContent = old; } };
    Promise.resolve().then(work).then(done, function (e) { done(); (onErr || function (x) { msg(errText(x), true); })(e); });
  }
  function when(iso) { var d = new Date(iso); return isNaN(d) ? String(iso || '') : d.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET'; }
  function pretty(p) {
    var d = String(p || '').replace(/\D/g, '');
    if (/^\+1\d{10}$/.test(p)) return '+1 (' + d.slice(1, 4) + ') ' + d.slice(4, 7) + '-' + d.slice(7);
    if (/^\+91\d{10}$/.test(p)) return '+91 ' + d.slice(2, 7) + ' ' + d.slice(7);
    return p || '';
  }
  function copy(text, label) {
    var ok = function () { success(label + ' copied', label === 'Number' ? 'எண் நகலெடுக்கப்பட்டது' : 'செய்தி நகலெடுக்கப்பட்டது'); };
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(ok, function () { fallback(); }); return; }
    fallback();
    function fallback() {
      var t = el('textarea', 'position:fixed;left:-9999px;top:0;'); t.value = text; document.body.appendChild(t); t.select();
      var done = false; try { done = document.execCommand('copy'); } catch (e) { done = false; }
      t.remove(); if (done) ok(); else msg('Copy was blocked — select the text and press Ctrl+C.', true);
    }
  }

  /* ───────── tab ───────── */
  function showView(on) {
    var view = els.view, tab = els.tab;
    if (on) {
      Array.prototype.forEach.call(view.parentNode.children, function (c) { if (c !== view && /View$|-view$/.test(c.id || '')) c.style.display = 'none'; });
      var cs = document.getElementById('classesSubTabs'); if (cs) cs.style.display = 'none'; // v0.63.0: the Classes sub-tab row belongs to Classes (the Dashboard shows it again on its own tabs)
      Array.prototype.forEach.call(document.querySelectorAll('.view-tab.active'), function (x) { x.classList.remove('active'); });
      load();
    }
    view.style.display = on ? '' : 'none'; tab.classList.toggle('active', on);
  }
  function build() {
    var bar = document.querySelector('.view-tabs'), anchor = document.getElementById('ticketsView');
    if (!bar || !anchor) return false;
    if (document.getElementById('tabAvailText')) return true;
    var tab = el('button'); tab.className = 'view-tab'; tab.id = 'tabAvailText'; tab.type = 'button'; tab.textContent = '📱 Availability Text Follow-up';
    tab.setAttribute('data-tooltip', 'Teachers who have not answered Class Teacher Availability this week: mobile number, ready message and copy buttons for Google Voice, with an audit record.');
    var admin = document.getElementById('tabAdminControl'); if (admin) bar.insertBefore(tab, admin); else bar.appendChild(tab);
    var view = el('div', 'display:none;max-width:1200px;margin:12px auto;padding:0 12px;'); view.id = 'availTextView';
    anchor.parentNode.insertBefore(view, anchor.nextSibling);
    els.tab = tab; els.view = view;
    tab.addEventListener('click', function () { showView(true); });
    bar.addEventListener('click', function (e) { var x = e.target && e.target.closest ? e.target.closest('.view-tab') : null; if (x && x !== tab) showView(false); });
    return true;
  }
  function load() {
    var v = els.view; v.textContent = '';
    v.appendChild(el('div', 'padding:18px;color:' + C.muted + ';', 'Loading this week’s list…'));
    return call('weeklyConfirmTextList', []).then(function (r) { data = r; frame(); }, function (e) { v.textContent = ''; v.appendChild(el('div', 'padding:18px;color:' + C.bad + ';', errText(e))); });
  }
  function frame() {
    var v = els.view; v.textContent = '';
    var head = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:4px;');
    head.appendChild(el('h2', 'margin:0;flex:1;font-size:20px;color:#5c0011;min-width:200px;', 'Availability Text Follow-up'));
    head.appendChild(el('span', 'font-size:12px;color:' + C.muted + ';', data.weekLabel + ' · ' + data.scopeLabel));
    var re = btn('↻ Refresh'); re.onclick = function () { load(); }; head.appendChild(re);
    v.appendChild(head);
    v.appendChild(el('div', 'font-size:13px;color:' + C.muted + ';line-height:1.5;margin:0 0 8px;',
      'Teachers who have not answered 📅 Class Teacher Availability for one or more classes this week. Open Google Voice (voice.google.com → Messages), copy the number and the message into it and send — then press Mark as sent here. For Google Voice the Dashboard only keeps the record; the 💬 WhatsApp tab sends the WhatsApp reminder from APS itself. Numbers come from each class section in Google Classroom.' +
      (data.record ? '' : ' You can view and copy; recording is for Admin, Head Masters and Vice Principals.')));
    var tabs = el('div', 'display:flex;gap:6px;margin:6px 0 8px;flex-wrap:wrap;'); tabs.setAttribute('role', 'tablist');
    var waReady = data.usCa.concat(data.world).filter(function (t) { return t.wa && t.wa.state === 'ready'; }).length;
    [['us', '🇺🇸🇨🇦 USA / Canada (' + data.usCa.length + ')'], ['world', '🌍 Rest of world (' + data.world.length + ')'], ['wa', '💬 WhatsApp (' + waReady + ' opted in)'], ['audit', '📜 Audit log (' + data.audit.length + ')']].forEach(function (t) {
      var b = btn(t[1], sub === t[0] ? 'primary' : ''); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', sub === t[0] ? 'true' : 'false');
      b.onclick = function () { sub = t[0]; frame(); }; tabs.appendChild(b);
    });
    v.appendChild(tabs);
    els.msg = el('div', 'font-size:13px;min-height:18px;margin:2px 0 6px;'); els.msg.setAttribute('role', 'status'); v.appendChild(els.msg);
    if (sub === 'audit') { auditView(v); return; }
    if (sub === 'wa') { waView(v); return; }
    var bar = el('div', 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px;');
    var s = el('input', 'flex:1 1 240px;font-size:16px;padding:8px 12px;border:1px solid #c4c9d2;border-radius:8px;min-height:40px;');
    s.type = 'search'; s.placeholder = 'Search name, APSID, class or number'; s.setAttribute('aria-label', 'Search teachers'); s.value = q;
    s.oninput = function () { q = s.value.trim().toLowerCase(); list(); };
    bar.appendChild(s);
    [['todo', 'Not yet sent'], ['done', 'Sent / skipped'], ['all', 'All']].forEach(function (f) {
      var b = btn(f[1], show === f[0] ? 'primary' : ''); b.onclick = function () { show = f[0]; frame(); }; bar.appendChild(b);
    });
    v.appendChild(bar);
    if (sub === 'world') v.appendChild(el('div', 'background:#fff8e1;border:1px solid #f0c36d;border-radius:8px;padding:8px 12px;font-size:13px;margin:0 0 10px;',
      'Google Voice usually can’t text numbers outside the US and Canada. Call or message these teachers another way (or e-mail them), then record it here with Skip → “Contacted another way”.'));
    els.list = el('div', 'display:grid;gap:10px;'); v.appendChild(els.list);
    list();
  }
  function rowsNow() {
    return (sub === 'world' ? data.world : data.usCa).filter(function (t) {
      if (show === 'todo' && t.last) return false; if (show === 'done' && !t.last) return false;
      if (!q) return true;
      return (t.name + ' ' + t.apsId + ' ' + t.email + ' ' + t.classes.join(' ') + ' ' + t.phone + ' ' + t.listedFor).toLowerCase().indexOf(q) > -1;
    });
  }
  function list() {
    var box = els.list; box.textContent = '';
    var rows = rowsNow();
    if (!rows.length) { box.appendChild(el('div', 'padding:16px;color:' + C.muted + ';background:#fff;border:1px solid ' + C.border + ';border-radius:10px;', show === 'todo' ? 'Nobody left to text in this list. 🙏' : 'Nobody matches.')); return; }
    rows.forEach(function (t) { box.appendChild(card(t)); });
  }
  function card(t) {
    var c = el('div', 'background:#fff;border:1px solid ' + C.border + ';border-left:5px solid ' + (t.last ? C.good : C.maroon) + ';border-radius:10px;padding:12px 14px;display:flex;flex-wrap:wrap;gap:12px 20px;');
    var left = el('div', 'flex:1 1 260px;min-width:0;');
    left.appendChild(el('div', 'font-weight:700;font-size:16px;', t.name));
    left.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';overflow-wrap:anywhere;', 'APS' + t.apsId + ' · ' + t.email + ' · ' + t.label));
    var chips = el('div', 'display:flex;flex-wrap:wrap;gap:5px;margin:6px 0;');
    t.classes.forEach(function (k) { chips.appendChild(el('span', 'background:' + C.soft + ';border-radius:6px;padding:2px 8px;font-size:12px;', k)); });
    left.appendChild(chips);
    if (t.answered) left.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', t.answered + ' of ' + t.expected + ' classes already answered'));
    left.appendChild(el('div', 'font-size:18px;font-weight:700;margin-top:6px;', t.phone ? pretty(t.phone) : 'No mobile in the class section'));
    left.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', t.phone ? 'Listed for “' + (t.listedFor || '—') + '”' : 'Add it to the class section, or reach the teacher by e-mail.'));
    if (t.last) left.appendChild(el('div', 'display:inline-block;margin-top:6px;font-size:12px;background:#e8f5e9;color:' + C.good + ';border-radius:6px;padding:3px 8px;',
      (t.last.action === 'sent' ? 'Marked sent' : 'Skipped: ' + t.last.note) + ' · ' + when(t.last.at) + ' · ' + t.last.by));
    var right = el('div', 'flex:1.3 1 320px;min-width:0;');
    var area = el('textarea', 'width:100%;box-sizing:border-box;font:inherit;font-size:15px;line-height:1.45;padding:8px 10px;border:1px solid #c4c9d2;border-radius:8px;min-height:120px;resize:vertical;');
    area.setAttribute('aria-label', 'Message to ' + t.name); area.value = drafts[t.email] || t.message;
    var cnt = el('div', 'font-size:11px;color:' + C.muted + ';text-align:right;');
    var upd = function () { var n = area.value.length; cnt.textContent = n + ' characters · ' + Math.ceil(n / 160) + ' text part' + (n > 160 ? 's' : ''); };
    area.oninput = function () { drafts[t.email] = area.value; upd(); }; upd();
    right.appendChild(area); right.appendChild(cnt);
    var acts = el('div', 'margin-top:4px;');
    if (t.phone) { var cn = btn('Copy number'); cn.onclick = function () { copy(t.phone, 'Number'); }; acts.appendChild(cn); }
    else { var ce = btn('Copy e-mail'); ce.onclick = function () { copy(t.email, 'E-mail'); }; acts.appendChild(ce); }
    var cm = btn('Copy message'); cm.onclick = function () { copy(area.value, 'Message'); }; acts.appendChild(cm);
    var rs = btn('Reset text'); rs.onclick = function () { delete drafts[t.email]; area.value = t.message; upd(); }; acts.appendChild(rs);
    var skipBox = el('div', 'display:none;flex-wrap:wrap;gap:6px;margin-top:4px;');
    if (data.record) {
      if (t.last) {
        var un = btn('Undo'); un.onclick = function () { record(t, 'undo', '', un); }; acts.appendChild(un);
      } else {
        if (t.phone && sub === 'us') { var ms = btn('Mark as sent', 'go'); ms.onclick = function () { record(t, 'sent', area.value, ms); }; acts.appendChild(ms); }
        var sk = btn('Skip…'); sk.onclick = function () { skipBox.style.display = skipBox.style.display === 'none' ? 'flex' : 'none'; }; acts.appendChild(sk);
        var sel = el('select', 'flex:1 1 220px;font-size:15px;min-height:38px;border:1px solid #c4c9d2;border-radius:6px;padding:4px 8px;'); sel.setAttribute('aria-label', 'Reason');
        SKIPS.forEach(function (r) { var o = el('option', '', r); o.value = r; sel.appendChild(o); });
        if (sub === 'world') sel.value = SKIPS[1];
        var go = btn('Record skip', 'primary'); go.onclick = function () { record(t, 'skip', sel.value, go); };
        skipBox.appendChild(sel); skipBox.appendChild(go);
      }
    }
    right.appendChild(acts); right.appendChild(skipBox);
    c.appendChild(left); c.appendChild(right);
    return c;
  }
  function record(t, action, text, b) {
    msg('');
    once('rec|' + t.email, b, function () {
      return call('weeklyConfirmTextRecord', [t.email, action, text]).then(function (r) {
        if (action === 'sent') { delete drafts[t.email]; success('Recorded: text sent to ' + r.name, r.name + ' அவர்களுக்கு அனுப்பியது பதிவு செய்யப்பட்டது'); }
        else if (action === 'skip') success('Skip recorded for ' + r.name, r.name + ' — தவிர்ப்பு பதிவு செய்யப்பட்டது');
        else success('Undone for ' + r.name, r.name + ' — திரும்பப் பெறப்பட்டது');
        return load();
      });
    });
  }
  /* ───────── v0.66.0 WhatsApp: the SERVER sends an approved Meta template to the WhatsApp number in 👤 My Contact Information (Opt In only) ───────── */
  var WA_STATE = { ready: '🟢 Opted In', not_opted_in: 'Not opted in', no_number: 'No WhatsApp number', no_profile: 'Contact information not filled in' };
  function waView(v) {
    var w = data.whatsapp || {}, all = data.usCa.concat(data.world);
    var info = el('div', 'background:#f6f1f2;border:1px solid ' + C.border + ';border-radius:8px;padding:8px 12px;font-size:13px;line-height:1.5;margin:0 0 10px;');
    info.textContent = 'APS sends the approved WhatsApp reminder from the school\u2019s WhatsApp number to the number each teacher gave in 👤 My Contact Information — only teachers who chose WhatsApp Opt In. Numbers are shown masked. One reminder per teacher in 12 hours.';
    v.appendChild(info);
    if (!w.contact) v.appendChild(el('div', 'background:#fff8e1;border:1px solid #f0c36d;border-radius:8px;padding:8px 12px;font-size:13px;margin:0 0 10px;', 'My Contact Information is switched off (CONTACT_PROFILE) — no WhatsApp numbers yet.'));
    if (!w.ready) v.appendChild(el('div', 'background:#fff8e1;border:1px solid #f0c36d;border-radius:8px;padding:8px 12px;font-size:13px;margin:0 0 10px;', 'WhatsApp sending is not set up yet — Azure setting(s) missing: ' + (w.missing || []).join(', ') + '.'));
    v.appendChild(el('div', 'font-size:13px;color:' + C.muted + ';margin:0 0 10px;line-height:1.5;',
      '⏰ Scheduled: ' + (w.auto && w.auto.length ? w.auto.join(', ') + ' ET (automatic, opted-in teachers who have not answered)' : 'off (APS_WHATSAPP_AUTO)') +
      ' · ✅/❌ reply buttons: ' + (w.buttons ? (w.webhook ? 'on — a teacher\u2019s tap is recorded on the Dashboard' : 'on, but the webhook is not set up (APS_WHATSAPP_VERIFY_TOKEN / APS_WHATSAPP_APP_SECRET)') : 'off (APS_WHATSAPP_TEMPLATE_BUTTONS)')));
    if (w.test) v.appendChild(el('div', 'background:#e3f2fd;border:1px solid #90caf9;border-radius:8px;padding:8px 12px;font-size:13px;margin:0 0 10px;', 'TEST MODE — every message goes only to ' + w.test + ' (APS_WHATSAPP_TEST_TO). Remove that setting to send to the teachers.'));
    var ready = all.filter(function (t) { return t.wa && t.wa.state === 'ready' && !(t.wa.last && t.wa.last.ok && Date.now() - new Date(t.wa.last.at).getTime() < 12 * 3600000); });
    var bar = el('div', 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px;');
    if (data.record && w.ready && ready.length) {
      var allB = btn('Send WhatsApp to all opted-in (' + ready.length + ')', 'go');
      var conf = el('div', 'display:none;flex-wrap:wrap;gap:6px;align-items:center;font-size:13px;');
      conf.appendChild(el('span', 'font-weight:600;', 'Send the reminder to ' + ready.length + ' teacher' + (ready.length === 1 ? '' : 's') + (w.test ? ' (test number only)' : '') + '?'));
      var yes = btn('Yes, send', 'primary'), no = btn('Cancel');
      allB.onclick = function () { conf.style.display = 'flex'; allB.style.display = 'none'; };
      no.onclick = function () { conf.style.display = 'none'; allB.style.display = ''; };
      yes.onclick = function () { waSend(ready.map(function (t) { return t.email; }), yes); };
      conf.appendChild(yes); conf.appendChild(no);
      bar.appendChild(allB); bar.appendChild(conf);
    }
    v.appendChild(bar);
    var wrap = el('div', 'overflow-x:auto;background:#fff;border:1px solid ' + C.border + ';border-radius:10px;');
    var t = el('table', 'width:100%;border-collapse:collapse;font-size:13px;'), hr = el('tr', 'background:' + C.soft + ';text-align:left;');
    ['Teacher', 'Classes not answered', 'WhatsApp', 'Last reminder', ''].forEach(function (h) { hr.appendChild(el('th', 'padding:7px;border-bottom:1px solid ' + C.border + ';white-space:nowrap;', h)); });
    t.appendChild(hr);
    if (!all.length) { var tr0 = el('tr'), td0 = el('td', 'padding:14px;color:' + C.muted + ';', 'Every teacher has answered this week. 🙏'); td0.colSpan = 5; tr0.appendChild(td0); t.appendChild(tr0); }
    all.slice().sort(function (a, b) { return (a.wa.state === 'ready' ? 0 : 1) - (b.wa.state === 'ready' ? 0 : 1) || a.name.localeCompare(b.name); }).forEach(function (x) {
      var tr = el('tr', 'border-bottom:1px solid #f0f0f0;vertical-align:top;');
      tr.appendChild(el('td', 'padding:6px 7px;', x.name + ' (APS' + x.apsId + ')'));
      tr.appendChild(el('td', 'padding:6px 7px;', x.classes.join(', ')));
      tr.appendChild(el('td', 'padding:6px 7px;white-space:nowrap;color:' + (x.wa.state === 'ready' ? C.good : C.muted) + ';', WA_STATE[x.wa.state] + (x.wa.masked ? ' · ' + x.wa.masked : '')));
      tr.appendChild(el('td', 'padding:6px 7px;color:' + (x.wa.last && !x.wa.last.ok ? C.bad : C.muted) + ';', x.wa.last ? (x.wa.last.ok ? '✓ Sent ' : '✕ Failed ') + when(x.wa.last.at) + (x.wa.last.ok ? '' : ' — ' + x.wa.last.note) : '—'));
      var td = el('td', 'padding:6px 7px;white-space:nowrap;');
      if (data.record && w.ready && x.wa.state === 'ready') { var b = btn('Send WhatsApp'); b.onclick = function () { waSend([x.email], b); }; td.appendChild(b); }
      tr.appendChild(td); t.appendChild(tr);
    });
    wrap.appendChild(t); v.appendChild(wrap);
  }
  function waSend(emails, b) {
    msg('');
    once('wa|' + emails.join(','), b, function () {
      return call('weeklyConfirmWhatsAppSend', [emails]).then(function (r) {
        var bad = r.results.filter(function (x) { return x.result !== 'sent'; });
        if (r.sent) success('WhatsApp reminder sent to ' + r.sent + ' teacher' + (r.sent === 1 ? '' : 's') + (r.test ? ' (test number)' : ''), r.sent + ' ஆசிரியர்களுக்கு WhatsApp நினைவூட்டல் அனுப்பப்பட்டது');
        return load().then(function () { if (bad.length) msg(bad.map(function (x) { return x.name + ': ' + x.detail; }).join(' · '), true); });
      });
    });
  }
  function auditView(v) {
    var wrap = el('div', 'overflow-x:auto;background:#fff;border:1px solid ' + C.border + ';border-radius:10px;');
    var t = el('table', 'width:100%;border-collapse:collapse;font-size:13px;'), hr = el('tr', 'background:' + C.soft + ';text-align:left;');
    ['When', 'Teacher', 'Action', 'By', 'Number · message / note'].forEach(function (h) { hr.appendChild(el('th', 'padding:7px;border-bottom:1px solid ' + C.border + ';white-space:nowrap;', h)); });
    t.appendChild(hr);
    if (!data.audit.length) { var tr0 = el('tr'), td0 = el('td', 'padding:14px;color:' + C.muted + ';', 'Nothing recorded yet this week.'); td0.colSpan = 5; tr0.appendChild(td0); t.appendChild(tr0); }
    var label = { TEXT_SENT: 'Marked sent (Google Voice)', TEXT_SKIPPED: 'Skipped', TEXT_UNDONE: 'Undone', WHATSAPP_SENT: 'WhatsApp sent (by APS)', WHATSAPP_FAILED: 'WhatsApp failed', WHATSAPP_NOT_AVAILABLE: '❌ Not available (WhatsApp reply)' };
    data.audit.forEach(function (a) {
      var tr = el('tr', 'border-bottom:1px solid #f0f0f0;vertical-align:top;');
      tr.appendChild(el('td', 'padding:6px 7px;white-space:nowrap;', when(a.at)));
      tr.appendChild(el('td', 'padding:6px 7px;', a.teacher + ' (APS' + a.apsId + ')'));
      tr.appendChild(el('td', 'padding:6px 7px;white-space:nowrap;', label[a.action] || a.action));
      tr.appendChild(el('td', 'padding:6px 7px;', a.by + ' · ' + a.role));
      tr.appendChild(el('td', 'padding:6px 7px;white-space:pre-wrap;max-width:460px;', a.text));
      t.appendChild(tr);
    });
    wrap.appendChild(t); v.appendChild(wrap);
  }

  var tries = 0, timer = setInterval(function () {
    if (++tries > 400 || !window.apsWeeklyConfirm) { if (tries > 400) clearInterval(timer); return; }
    call('weeklyConfirmTextAccess', []).then(function (r) {
      clearInterval(timer); acc = r; if (!r || !r.view) return;
      var b = setInterval(function () { if (build()) clearInterval(b); }, 1000);
    }, function () { /* not signed in yet — try again */ });
  }, 2000);
})();
