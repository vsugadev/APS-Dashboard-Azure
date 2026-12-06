/*
 * Student Transcript tab for the APS Dashboard on Azure (v0.46.0). Added by the Azure page only (render.ts, TRANSCRIPT_ENABLED=on);
 * the Apps Script dashboard is unchanged. The server (transcriptStatus) decides who sees the tab and what they may do; every call
 * is checked again on the server (role + student scope). Data is shown as text only (never HTML from the server).
 */
(function () {
  'use strict';
  if (window.__apsTranscriptLoaded) return; window.__apsTranscriptLoaded = true;
  var st = null, cur = null, busy = false, els = {};
  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined) e.textContent = text; return e; }
  function call(fn, args) { return new Promise(function (res, rej) { window.apsTranscript.call(fn, args, res, function (e) { rej(e || new Error('failed')); }); }); }
  function btn(label, primary) { var b = el('button', 'margin:4px 6px 4px 0;padding:7px 14px;border-radius:6px;cursor:pointer;font-weight:600;font-size:13px;border:1px solid ' + (primary ? '#7a0019;background:#7a0019;color:#fff' : '#c4c9d2;background:#fff;color:#202124'), label); b.type = 'button'; return b; }
  function msg(text, bad) { els.msg.textContent = text || ''; els.msg.style.color = bad ? '#c62828' : '#1e7d32'; }
  function blobOf(b64) { var bin = atob(b64), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: 'application/pdf' }); }

  function show(on) {
    var view = els.view, tab = els.tab;
    if (on) {
      Array.prototype.forEach.call(view.parentNode.children, function (c) { if (c !== view && /View$|-view$/.test(c.id || '')) c.style.display = 'none'; });
      Array.prototype.forEach.call(document.querySelectorAll('.view-tab.active'), function (b) { b.classList.remove('active'); });
    }
    view.style.display = on ? '' : 'none'; tab.classList.toggle('active', on);
  }
  function build() {
    var bar = document.querySelector('.view-tabs'), anchor = document.getElementById('ticketsView');
    if (!bar || !anchor || document.getElementById('tabTranscript')) return false;
    var tab = el('button'); tab.className = 'view-tab'; tab.id = 'tabTranscript'; tab.type = 'button'; tab.textContent = '🎓 Student Transcript';
    tab.setAttribute('data-tooltip', 'Official Student Transcript (PDF): attendance, Google Classroom grades and Tamil Thadam, signed by the Principal.');
    var admin = document.getElementById('tabAdminControl'); if (admin) bar.insertBefore(tab, admin); else bar.appendChild(tab);
    var view = el('div', 'display:none;max-width:1000px;margin:12px auto;padding:0 12px;'); view.id = 'transcriptView';
    anchor.parentNode.insertBefore(view, anchor.nextSibling);
    els.tab = tab; els.view = view;
    tab.addEventListener('click', function () { show(true); });
    bar.addEventListener('click', function (e) { var b = e.target && e.target.closest ? e.target.closest('.view-tab') : null; if (b && b !== tab) show(false); });
    render();
    return true;
  }
  function render() {
    var v = els.view; v.textContent = '';
    var head = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:8px;');
    head.appendChild(el('h2', 'margin:0;flex:1;font-size:20px;color:#5c0011;', 'Student Transcript'));
    head.appendChild(el('span', 'font-size:12px;color:#5f6368;', st.roleLabel + (st.readOnly ? ' · read-only' : '') + (st.switchedOff ? ' · switched off for other users' : '')));
    if (st.canSettings) { var sb = btn('Transcript settings'); sb.onclick = settings; head.appendChild(sb); }
    v.appendChild(head);
    els.msg = el('div', 'font-size:13px;min-height:18px;margin:4px 0;'); v.appendChild(els.msg);
    var pick = el('div', 'background:#fff;border:1px solid #e0e0e0;border-radius:10px;padding:12px;margin-bottom:12px;');
    if (st.canSearch) {
      pick.appendChild(el('label', 'display:block;font-weight:600;font-size:13px;margin-bottom:4px;', 'Search Student (name, APS ID or APS email)'));
      var row = el('div', 'display:flex;gap:6px;flex-wrap:wrap;'), q = el('input', 'flex:1;min-width:200px;padding:8px;border:1px solid #c4c9d2;border-radius:6px;font-size:14px;');
      q.type = 'search'; q.placeholder = 'e.g. Meena or aps1234'; q.maxLength = 80;
      var go = btn('Search', true); row.appendChild(q); row.appendChild(go); pick.appendChild(row);
      var list = el('div', 'margin-top:8px;max-height:260px;overflow:auto;'); pick.appendChild(list);
      var run = function () {
        list.textContent = 'Searching…';
        call('transcriptSearch', [q.value]).then(function (r) {
          list.textContent = '';
          if (!r.students.length) { list.textContent = 'No student found in your classes.'; return; }
          r.students.forEach(function (s) {
            var b = el('button', 'display:block;width:100%;text-align:left;padding:7px 9px;margin:2px 0;border:1px solid #eee;border-radius:6px;background:#fafafa;cursor:pointer;font-size:13px;', s.name + ' · ' + (s.apsId || s.email) + ' · ' + s.className);
            b.type = 'button'; b.onclick = function () { view(s.email); }; list.appendChild(b);
          });
          if (r.total > r.students.length) list.appendChild(el('div', 'font-size:12px;color:#5f6368;margin-top:4px;', r.total + ' students match — type more to narrow the list.'));
        }, function (e) { list.textContent = e.message; });
      };
      go.onclick = run; q.addEventListener('keydown', function (e) { if (e.key === 'Enter') run(); });
    } else {
      pick.appendChild(el('div', 'font-size:14px;', 'Student: ' + st.self));
      var vb = btn('View Transcript', true); vb.onclick = function () { view(''); }; pick.appendChild(vb);
    }
    v.appendChild(pick);
    els.doc = el('div'); v.appendChild(els.doc);
  }
  function view(email) {
    if (busy) return; busy = true; msg('Loading the transcript…');
    call('transcriptView', [email]).then(function (r) { busy = false; msg(''); cur = { email: email, r: r }; doc(r); }, function (e) { busy = false; msg(e.message, true); });
  }
  function line(box, label, value) { var p = el('div', 'display:flex;gap:8px;font-size:13.5px;margin:2px 0;'); p.appendChild(el('b', 'min-width:150px;color:#555;', label)); p.appendChild(el('span', '', value || '—')); box.appendChild(p); }
  function section(box, title) { box.appendChild(el('div', 'margin:14px 0 6px;padding-bottom:3px;border-bottom:1px solid #7a0019;color:#7a0019;font:700 12.5px Georgia,serif;letter-spacing:.06em;', title.toUpperCase())); }
  function doc(r) {
    var t = r.transcript, d = els.doc; d.textContent = '';
    var actions = el('div', 'margin-bottom:8px;');
    var dl = btn('Download PDF', true), pr = btn('Print'), em = btn('Email Transcript');
    dl.onclick = function () { pdf('DOWNLOAD'); }; pr.onclick = function () { pdf('PRINT'); }; em.onclick = function () { emailBox(r); };
    actions.appendChild(dl); actions.appendChild(pr); actions.appendChild(em); d.appendChild(actions);
    els.mail = el('div'); d.appendChild(els.mail);
    var page = el('div', 'background:#fff;border:1px solid #d9d4cf;box-shadow:0 2px 10px rgba(0,0,0,.08);padding:28px 32px;font-family:Georgia,"Times New Roman",serif;color:#1a1a1f;max-width:816px;');
    page.appendChild(el('div', 'text-align:center;font:700 20px Georgia,serif;color:#7a0019;letter-spacing:.04em;', 'AVVAIYAR PADASALAI'));
    page.appendChild(el('div', 'text-align:center;font-style:italic;color:#555;', 'Tamil Virtual School'));
    page.appendChild(el('div', 'text-align:center;font:700 16px Georgia,serif;margin-top:14px;', 'OFFICIAL STUDENT TRANSCRIPT'));
    page.appendChild(el('div', 'text-align:center;', 'Academic Year ' + (t.academicYear || '—').replace('-', '–')));
    section(page, 'Student Information');
    line(page, 'Student Name', t.student.name); line(page, 'APS Student ID', t.student.apsId); line(page, 'APS Email', t.student.email);
    line(page, 'Nilai (Grade)', t.student.nilai); line(page, 'Section', t.student.section); line(page, 'Course', t.student.className);
    section(page, 'Academic Summary'); line(page, 'Academic Status', t.status);
    section(page, 'Attendance');
    if (t.attendance) { var a = t.attendance; line(page, 'Classes Scheduled', String(a.scheduled)); line(page, 'Classes Attended', a.attended + (a.partial ? ' (' + a.partial + ' partial)' : '')); line(page, 'Classes Missed', String(a.missed)); line(page, 'Attendance %', a.pct.toFixed(1) + '%' + (a.official ? ' (official APS overall)' : '')); }
    else page.appendChild(el('div', 'font-style:italic;color:#666;', 'Not recorded for this academic year.'));
    section(page, 'Academic Performance');
    if (t.performance && t.performance.rows.length) {
      t.performance.rows.forEach(function (x) { line(page, x.area, x.avgPct.toFixed(1) + '% (' + x.graded + ' graded)'); });
      if (t.performance.overallPct !== null) line(page, 'Overall', t.performance.overallPct.toFixed(1) + '% (' + t.performance.graded + ' graded)');
      page.appendChild(el('div', 'font-size:12px;font-style:italic;color:#666;margin-top:4px;', 'Points earned as a percentage of points possible on graded Google Classroom work. APS does not assign letter grades.'));
    } else page.appendChild(el('div', 'font-style:italic;color:#666;', 'No graded work recorded for this academic year.'));
    section(page, 'Tamil Thadam');
    if (t.tamilThadam) { line(page, 'Points', String(t.tamilThadam.points)); line(page, 'Level', t.tamilThadam.level); line(page, 'Badges Earned', String(t.tamilThadam.badges)); }
    else page.appendChild(el('div', 'font-style:italic;color:#666;', 'Not recorded for this academic year.'));
    if (t.unavailable && t.unavailable.length) page.appendChild(el('div', 'margin-top:10px;font-size:12px;color:#8a6d00;', 'Could not be read just now: ' + t.unavailable.join(', ') + ' — try again before downloading.'));
    section(page, 'Issue'); line(page, 'Issued Date', t.issuedDate); line(page, 'Transcript ID', t.transcriptId);
    d.appendChild(page);
  }
  function pdf(action) {
    if (busy || !cur) return; busy = true; msg(action === 'PRINT' ? 'Preparing to print…' : 'Preparing the PDF…');
    call('transcriptPdf', [cur.email, action]).then(function (r) {
      busy = false; msg('');
      var url = URL.createObjectURL(blobOf(r.base64));
      if (action === 'PRINT') {
        var f = el('iframe', 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'); f.src = url; document.body.appendChild(f);
        f.onload = function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { window.open(url, '_blank'); } setTimeout(function () { f.remove(); URL.revokeObjectURL(url); }, 60000); };
      } else { var a = el('a'); a.href = url; a.download = r.fileName; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 30000); }
    }, function (e) { busy = false; msg(e.message, true); });
  }
  function emailBox(r) {
    var box = els.mail; box.textContent = '';
    var w = el('div', 'background:#fff8ec;border:1px solid #f0c27a;border-radius:8px;padding:10px 12px;margin:6px 0 10px;font-size:13.5px;');
    w.appendChild(el('b', '', 'Send Student Transcript'));
    var mk = function (label, detail, disabled) { var l = el('label', 'display:block;margin:6px 0;' + (disabled ? 'color:#999;' : '')), c = el('input'); c.type = 'checkbox'; c.disabled = !!disabled; l.appendChild(c); l.appendChild(document.createTextNode(' ' + label + ' — ' + detail)); w.appendChild(l); return c; };
    var p = r.recipients, cp = mk('Parent Email', p.parent.length ? p.parent.join(', ') : 'not on record (' + p.parentReason + ')', !p.parent.length), cs = mk('Student APS Email', p.student, false);
    w.appendChild(el('label', 'display:block;margin:8px 0 3px;', 'Other email address (not in the APS record) — optional, up to 3, separated by commas'));
    var oth = el('input', 'width:100%;max-width:520px;box-sizing:border-box;padding:7px;border:1px solid #c4c9d2;border-radius:6px;font-size:14px;'); oth.type = 'text'; oth.placeholder = 'e.g. counselor@school.org'; oth.maxLength = 400; w.appendChild(oth);
    w.appendChild(el('div', 'height:6px;'));
    var send = btn('Send Transcript', true); w.appendChild(send);
    if (!r.mailOn) { send.disabled = true; w.appendChild(el('div', 'color:#c62828;', 'E-mail is not switched on for the Azure Dashboard.')); }
    send.onclick = function () {
      var other = oth.value.trim();
      if (!cp.checked && !cs.checked && !other) { msg('Choose Parent Email, Student APS Email or enter another email address.', true); return; }
      send.disabled = true; msg('Sending…');
      call('transcriptEmail', [cur.email, { parent: cp.checked, student: cs.checked, other: other }]).then(function (x) { box.textContent = ''; msg('Transcript sent to ' + x.sent.join(', ') + (x.mode !== 'LIVE' ? ' (' + x.mode + ')' : '') + '.'); },
        function (e) { send.disabled = false; msg(e.message, true); });
    };
    box.appendChild(w);
  }
  function settings() {
    msg('Loading settings…');
    call('transcriptSettingsGet', []).then(function (s) {
      msg(''); var d = els.doc; d.textContent = '';
      var f = el('div', 'background:#fff;border:1px solid #e0e0e0;border-radius:10px;padding:14px;'); f.appendChild(el('h3', 'margin:0 0 8px;', 'Transcript settings (Admin / Super Admin)'));
      var fields = {}, inp = function (k, label, long) { f.appendChild(el('label', 'display:block;font-weight:600;font-size:13px;margin-top:8px;', label)); var i = el(long ? 'textarea' : 'input', 'width:100%;box-sizing:border-box;padding:7px;border:1px solid #c4c9d2;border-radius:6px;font-size:14px;' + (long ? 'height:70px;' : '')); i.value = s[k] || ''; f.appendChild(i); fields[k] = i; };
      var en = el('label', 'display:block;margin:4px 0;'), ec = el('input'); ec.type = 'checkbox'; ec.checked = !!s.enabled; en.appendChild(ec); en.appendChild(document.createTextNode(' Transcript tab on for all roles')); f.appendChild(en);
      inp('principalName', 'Principal Name'); inp('principalTitle', 'Principal Title'); inp('orgName', 'Organization Name'); inp('orgSubtitle', 'Subtitle'); inp('website', 'Website'); inp('footer', 'Transcript Footer'); inp('statement', 'Official Statement', true);
      f.appendChild(el('label', 'display:block;font-weight:600;font-size:13px;margin-top:8px;', 'Principal Digital Signature (PNG or JPEG, under 300 KB)'));
      var img = el('img', 'display:' + (s.signature ? 'block' : 'none') + ';max-height:70px;margin:6px 0;border:1px dashed #ccc;'); if (s.signature) img.src = s.signature; f.appendChild(img);
      var file = el('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg'; f.appendChild(file);
      var newSig = null, removeSig = false, rm = btn('Remove signature'); rm.onclick = function () { removeSig = true; newSig = null; img.style.display = 'none'; }; f.appendChild(rm);
      file.onchange = function () { var x = file.files && file.files[0]; if (!x) return; if (x.size > 300000) { msg('The signature image must be smaller than 300 KB.', true); return; } var rd = new FileReader(); rd.onload = function () { newSig = String(rd.result); removeSig = false; img.src = newSig; img.style.display = 'block'; }; rd.readAsDataURL(x); };
      // APS logo (top of the transcript): the uploaded one, else the logo on the APS website
      f.appendChild(el('label', 'display:block;font-weight:600;font-size:13px;margin-top:10px;', 'APS Logo (PNG or JPEG, under 500 KB) — if none is uploaded, the logo from the APS website is used'));
      var limg = el('img', 'display:' + (s.logo ? 'block' : 'none') + ';max-height:70px;margin:6px 0;border:1px dashed #ccc;'); if (s.logo) limg.src = s.logo; f.appendChild(limg);
      var lfile = el('input'); lfile.type = 'file'; lfile.accept = 'image/png,image/jpeg'; f.appendChild(lfile);
      var newLogo = null, removeLogo = false, lrm = btn('Use the website logo'); lrm.onclick = function () { removeLogo = true; newLogo = null; limg.style.display = 'none'; }; f.appendChild(lrm);
      lfile.onchange = function () { var x = lfile.files && lfile.files[0]; if (!x) return; if (x.size > 500000) { msg('The logo image must be smaller than 500 KB.', true); return; } var rd = new FileReader(); rd.onload = function () { newLogo = String(rd.result); removeLogo = false; limg.src = newLogo; limg.style.display = 'block'; }; rd.readAsDataURL(x); };
      var save = btn('Save settings', true), back = btn('Back');
      save.onclick = function () {
        var v = { enabled: ec.checked }; Object.keys(fields).forEach(function (k) { v[k] = fields[k].value; }); if (newSig) v.signature = newSig; if (removeSig) v.removeSignature = true; if (newLogo) v.logo = newLogo; if (removeLogo) v.removeLogo = true;
        save.disabled = true; call('transcriptSettingsSave', [v]).then(function () { save.disabled = false; msg('Settings saved.'); }, function (e) { save.disabled = false; msg(e.message, true); });
      };
      back.onclick = function () { els.doc.textContent = ''; if (cur) doc(cur.r); };
      f.appendChild(el('div', 'margin-top:10px;')); f.appendChild(save); f.appendChild(back);
      if (s.audit && s.audit.length) {
        f.appendChild(el('h4', 'margin:14px 0 4px;', 'Recent transcript activity'));
        var wrap = el('div', 'overflow-x:auto;'), tb = el('table', 'border-collapse:collapse;font-size:12px;');
        var hr = el('tr'); ['When', 'User', 'Role', 'Student', 'Transcript ID', 'Action', 'Result'].forEach(function (h) { hr.appendChild(el('th', 'text-align:left;padding:3px 8px;border-bottom:1px solid #ddd;', h)); }); tb.appendChild(hr);
        s.audit.forEach(function (a) { var tr = el('tr'); [new Date(a.at).toLocaleString(), a.user, a.role, a.student, a.transcriptId, a.action, a.status].forEach(function (x) { tr.appendChild(el('td', 'padding:3px 8px;border-bottom:1px solid #f0f0f0;', String(x || ''))); }); tb.appendChild(tr); });
        wrap.appendChild(tb); f.appendChild(wrap);
      }
      d.appendChild(f);
    }, function (e) { msg(e.message, true); });
  }
  var tries = 0, t = setInterval(function () {
    if (++tries > 400 || !window.apsTranscript) { if (tries > 400) clearInterval(t); return; }
    call('transcriptStatus', []).then(function (s) {
      clearInterval(t); if (!s || !s.enabled) return; st = s;
      var b = setInterval(function () { if (build()) clearInterval(b); }, 1000);
    }, function () { /* not signed in yet — try again */ });
  }, 2000);
})();
