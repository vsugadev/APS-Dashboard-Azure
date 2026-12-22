/*
 * Live Class Board for the APS Dashboard on Azure (v0.67.0; Classes & Teaching ▾). Every class in session now, problems first:
 * Primary Teacher (or today's On-Call Teacher) not in the Meet, Meet ended early, no students, status not known. It reads the server's
 * ONE central Google Meet check — refreshing here never asks Google again. Admin / HM / VP can e-mail the class's Meet link to an
 * On-Call Teacher's APS e-mail (with a confirm step). The server checks the role and Nilai scope on EVERY call. Text only; no storage.
 */
(function () {
  'use strict';
  if (window.__apsLiveBoardLoaded) return; window.__apsLiveBoardLoaded = true;
  var data = null, els = {}, show = 'problems', q = '', timer = null, busy = {}, open = false;
  var C = { maroon: '#7a0019', border: '#e0e0e0', muted: '#5f6368', bad: '#c62828', good: '#1e7d32', warn: '#b26a00', soft: '#f6f1f2', grey: '#757575' };
  var STATE = {
    NO_TEACHER: ['🔴', 'Teacher not in Meet', C.bad], ENDED_EARLY: ['🟠', 'Meet ended early', C.warn], NO_STUDENTS: ['🟡', 'No students yet', C.warn],
    UNKNOWN: ['⚪', 'Not known (Google does not show who is in this Meet)', C.grey], MANUAL: ['⚫', 'Manual status', C.grey], STARTING: ['🕒', 'Starting soon', C.muted], OK: ['🟢', 'Teacher in Meet', C.good]
  };
  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined && text !== null) e.textContent = text; return e; }
  function call(fn, args) { return new Promise(function (res, rej) { window.apsLiveBoard.call(fn, args, res, function (e) { rej(e || new Error('failed')); }); }); }
  function btn(label, kind) {
    var b = el('button', 'margin:3px 6px 3px 0;padding:7px 12px;min-height:36px;border-radius:6px;cursor:pointer;font-weight:600;font-size:13px;border:1px solid ' +
      (kind === 'primary' ? C.maroon + ';background:' + C.maroon + ';color:#fff' : '#c4c9d2;background:#fff;color:#202124'), label);
    b.type = 'button'; return b;
  }
  function errText(e) { return String((e && e.message) || e || 'Something went wrong.').replace(/^Error:\s*/, ''); }
  function msg(text, bad) { if (!els.msg) return; els.msg.textContent = text || ''; els.msg.style.color = bad ? C.bad : C.good; }
  function success(en, ta) { if (typeof window.apsSuccess_ === 'function') window.apsSuccess_(en, ta); else msg('✓ ' + en); }
  function link(href, label) { var a = el('a', 'display:inline-block;margin:3px 8px 3px 0;font-size:13px;font-weight:600;color:' + C.maroon + ';', label); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }

  function showView(on) {
    open = on;
    if (on) {
      Array.prototype.forEach.call(els.view.parentNode.children, function (c) { if (c !== els.view && /View$|-view$/.test(c.id || '')) c.style.display = 'none'; });
      var cs = document.getElementById('classesSubTabs'); if (cs) cs.style.display = 'none';
      Array.prototype.forEach.call(document.querySelectorAll('.view-tab.active'), function (x) { x.classList.remove('active'); });
      load(true);
    } else if (timer) { clearTimeout(timer); timer = null; }
    els.view.style.display = on ? '' : 'none'; els.tab.classList.toggle('active', on);
  }
  function build() {
    var bar = document.querySelector('.view-tabs'), anchor = document.getElementById('ticketsView');
    if (!bar || !anchor) return false;
    if (document.getElementById('tabLiveBoard')) return true;
    var tab = el('button'); tab.className = 'view-tab'; tab.id = 'tabLiveBoard'; tab.type = 'button'; tab.textContent = '🛰 Live Class Board';
    tab.setAttribute('data-tooltip', 'Every class in session now, problems first: teacher not in the Meet, Meet ended early, no students.');
    var admin = document.getElementById('tabAdminControl'); if (admin) bar.insertBefore(tab, admin); else bar.appendChild(tab);
    var view = el('div', 'display:none;max-width:1300px;margin:12px auto;padding:0 12px;'); view.id = 'liveBoardView';
    anchor.parentNode.insertBefore(view, anchor.nextSibling);
    els.tab = tab; els.view = view;
    tab.addEventListener('click', function () { showView(true); });
    bar.addEventListener('click', function (e) { var x = e.target && e.target.closest ? e.target.closest('.view-tab') : null; if (x && x !== tab) showView(false); });
    return true;
  }
  function load(first) {
    if (first) { els.view.textContent = ''; els.view.appendChild(el('div', 'padding:18px;color:' + C.muted + ';', 'Loading the classes in session…')); }
    return call('liveBoardNow', []).then(function (r) { data = r; frame(); schedule(); }, function (e) {
      if (first || !data) { els.view.textContent = ''; els.view.appendChild(el('div', 'padding:18px;color:' + C.bad + ';', errText(e))); }
      schedule();
    });
  }
  function schedule() { // 45 s, only while the board is open and the tab is visible (reads the central check — no Google call)
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; if (!open) return; if (document.visibilityState === 'hidden') { schedule(); return; } if (!Object.keys(busy).length) load(false); else schedule(); }, 45000);
  }
  function frame() {
    var v = els.view; v.textContent = '';
    var head = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:4px;');
    head.appendChild(el('h2', 'margin:0;flex:1;font-size:20px;color:#5c0011;min-width:200px;', '🛰 Live Class Board'));
    var when = new Date(data.now).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit' });
    var chk = data.liveAt ? new Date(data.liveAt).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '—';
    head.appendChild(el('span', 'font-size:12px;color:' + C.muted + ';', 'Updated ' + when + ' ET · Meet checked ' + chk + ' ET · ' + data.scope));
    var re = btn('↻ Refresh'); re.onclick = function () { load(false); }; head.appendChild(re);
    v.appendChild(head);
    if (!data.liveOn) v.appendChild(el('div', 'background:#fff8e1;border:1px solid #f0c36d;border-radius:8px;padding:8px 12px;font-size:13px;margin:6px 0;', 'Live Google Meet status is off (AZURE_CLASS_LIVE) — only the class times are shown.'));
    var counts = {}; data.classes.forEach(function (c) { counts[c.state] = (counts[c.state] || 0) + 1; });
    var chips = el('div', 'display:flex;flex-wrap:wrap;gap:6px;margin:8px 0;');
    chips.appendChild(el('span', 'background:#fff;border:1px solid ' + C.border + ';border-radius:16px;padding:4px 10px;font-size:13px;font-weight:600;', data.classes.length + ' in session'));
    ['NO_TEACHER', 'ENDED_EARLY', 'NO_STUDENTS', 'UNKNOWN', 'OK'].forEach(function (k) {
      if (!counts[k]) return; chips.appendChild(el('span', 'background:#fff;border:1px solid ' + C.border + ';border-radius:16px;padding:4px 10px;font-size:13px;color:' + STATE[k][2] + ';', STATE[k][0] + ' ' + counts[k] + ' ' + STATE[k][1].split(' (')[0]));
    });
    v.appendChild(chips);
    var bar = el('div', 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 8px;');
    var s = el('input', 'flex:1 1 240px;font-size:16px;padding:8px 12px;border:1px solid #c4c9d2;border-radius:8px;min-height:40px;');
    s.type = 'search'; s.placeholder = 'Search class, Nilai or teacher'; s.setAttribute('aria-label', 'Search classes'); s.value = q;
    s.oninput = function () { q = s.value.trim().toLowerCase(); grid(); }; bar.appendChild(s);
    [['problems', 'Problems first'], ['all', 'All classes']].forEach(function (f) { var b = btn(f[1], show === f[0] ? 'primary' : ''); b.onclick = function () { show = f[0]; frame(); }; bar.appendChild(b); });
    v.appendChild(bar);
    els.msg = el('div', 'font-size:13px;min-height:18px;margin:2px 0 6px;'); els.msg.setAttribute('role', 'status'); v.appendChild(els.msg);
    els.grid = el('div', 'display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:10px;'); v.appendChild(els.grid);
    grid();
  }
  function grid() {
    var box = els.grid; box.textContent = '';
    var rows = data.classes.filter(function (c) {
      if (show === 'problems' && (c.state === 'OK' || c.state === 'STARTING')) return false;
      if (!q) return true;
      return (c.name + ' ' + c.nilai + ' ' + (c.primary ? c.primary.name + ' ' + c.primary.email : '') + ' ' + c.onCall.map(function (t) { return t.name; }).join(' ')).toLowerCase().indexOf(q) > -1;
    });
    if (!rows.length) { box.appendChild(el('div', 'padding:16px;color:' + C.muted + ';background:#fff;border:1px solid ' + C.border + ';border-radius:10px;', !data.classes.length ? 'No class is in session right now.' : show === 'problems' ? 'No problems right now. 🙏' : 'No class matches.')); return; }
    rows.forEach(function (c) { box.appendChild(card(c)); });
  }
  function card(c) {
    var st = STATE[c.state] || STATE.OK;
    var d = el('div', 'background:#fff;border:1px solid ' + C.border + ';border-left:5px solid ' + st[2] + ';border-radius:10px;padding:10px 12px;min-width:0;');
    d.appendChild(el('div', 'font-weight:700;font-size:15px;overflow-wrap:anywhere;', c.short));
    d.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', c.time + (c.state !== 'STARTING' ? ' · ' + (c.minutes >= 0 ? c.minutes + ' min since start' : '') : ' · starts in ' + (-c.minutes) + ' min')));
    d.appendChild(el('div', 'font-weight:700;margin:6px 0 2px;color:' + st[2] + ';', st[0] + ' ' + (c.state === 'MANUAL' ? 'Class ' + c.manual + ' (manual status)' : st[1])));
    d.appendChild(el('div', 'font-size:13px;', '👩‍🏫 ' + (c.primary ? c.primary.name : 'No Primary Teacher') + (c.state === 'UNKNOWN' ? '' : c.teacherIn ? ' · in Meet ✓' : ' · not in Meet')));
    if (c.onCall.length) d.appendChild(el('div', 'font-size:13px;color:#6a1b9a;', 'On-Call: ' + c.onCall.map(function (t) { return t.name; }).join(', ')));
    d.appendChild(el('div', 'font-size:13px;', '👥 ' + (c.state === 'UNKNOWN' ? 'not known' : c.studentsIn + ' of ' + c.studentsTotal + ' students')));
    if (c.text) d.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';margin-top:2px;', c.text));
    var acts = el('div', 'margin-top:6px;');
    if (c.meetLink) acts.appendChild(link(c.meetLink, '🎥 Open Meet'));
    if (c.classroomLink) acts.appendChild(link(c.classroomLink, '🏫 Classroom'));
    d.appendChild(acts);
    if (data.act && (c.state === 'NO_TEACHER' || c.state === 'ENDED_EARLY' || c.state === 'UNKNOWN')) d.appendChild(askBox(c));
    return d;
  }
  function askBox(c) {
    var w = el('div', 'margin-top:6px;border-top:1px dashed ' + C.border + ';padding-top:6px;');
    if (!data.mail) { w.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', 'E-mail from Azure is off (AZURE_MAIL) — use Temp Teacher to assign an On-Call Teacher.')); return w; }
    if (!data.onCallList.length) { w.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', 'No On-Call Teachers in the list.')); return w; }
    var sel = el('select', 'width:100%;font-size:15px;min-height:38px;border:1px solid #c4c9d2;border-radius:6px;padding:4px 8px;margin-bottom:4px;');
    sel.setAttribute('aria-label', 'On-Call Teacher for ' + c.short);
    var o0 = el('option', '', 'Choose an On-Call Teacher…'); o0.value = ''; sel.appendChild(o0);
    data.onCallList.forEach(function (t) { var o = el('option', '', t.name + ' (' + t.email.split('@')[0] + ')'); o.value = t.email; sel.appendChild(o); });
    var go = btn('✉ E-mail the Meet link', 'primary'), conf = el('div', 'display:none;flex-wrap:wrap;gap:4px;align-items:center;font-size:13px;');
    var text = el('span', 'font-weight:600;flex:1 1 100%;'), yes = btn('Yes, send', 'primary'), no = btn('Cancel');
    conf.appendChild(text); conf.appendChild(yes); conf.appendChild(no);
    go.onclick = function () {
      if (!sel.value) { msg('Choose an On-Call Teacher first.', true); return; }
      text.textContent = 'E-mail the Meet link of ' + c.short + ' to ' + sel.options[sel.selectedIndex].text + ' (APS e-mail)?';
      conf.style.display = 'flex'; go.style.display = 'none';
    };
    no.onclick = function () { conf.style.display = 'none'; go.style.display = ''; };
    yes.onclick = function () {
      var key = 'n|' + c.id; if (busy[key]) return; busy[key] = 1; yes.disabled = true; yes.textContent = 'Please wait…';
      call('liveBoardNotify', [c.id, sel.value]).then(function (r) {
        delete busy[key]; success('Meet link e-mailed to ' + r.name + ' for ' + r.cls, r.name + ' அவர்களுக்கு Meet இணைப்பு மின்னஞ்சல் அனுப்பப்பட்டது');
        conf.style.display = 'none'; go.style.display = ''; yes.disabled = false; yes.textContent = 'Yes, send';
        w.appendChild(el('div', 'font-size:12px;color:' + C.good + ';', '✓ Sent to ' + r.name + ' — assign them in Temp Teacher so the class shows On-Call Assigned.'));
      }, function (e) { delete busy[key]; yes.disabled = false; yes.textContent = 'Yes, send'; msg(errText(e), true); });
    };
    w.appendChild(sel); w.appendChild(go); w.appendChild(conf);
    return w;
  }

  var tries = 0, t0 = setInterval(function () {
    if (++tries > 400 || !window.apsLiveBoard) { if (tries > 400) clearInterval(t0); return; }
    call('liveBoardAccess', []).then(function (r) {
      clearInterval(t0); if (!r || !r.view) return;
      var b = setInterval(function () { if (build()) clearInterval(b); }, 1000);
    }, function () { /* not signed in yet — try again */ });
  }, 2000);
})();
