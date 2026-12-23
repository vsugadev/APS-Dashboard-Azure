/*
 * Contact & Emergency Information for the APS Dashboard on Azure (v0.65.0). Added by the Azure page only (render.ts, CONTACT_PROFILE=on);
 * the Apps Script dashboard is unchanged. The server (contact*) uses the SIGNED-IN person's e-mail for everything and checks every rule;
 * this page only shows it. Values are shown as text only; nothing is kept in the browser's storage.
 *  - Teachers / staff: a card on Classes (staff other than teachers see it while incomplete, and always from the header button),
 *    a soft gate at sign-in ("Remind me later" until the deadline, never blocking during class time), a five-step form.
 *  - Students: their family-contact status only.
 *  - Admin / Super Admin / HM / VP / BOD: Administration ▾ Contact Information Status (Complete / Incomplete only).
 */
(function () {
  'use strict';
  if (window.__apsContactLoaded) return; window.__apsContactLoaded = true;
  var st = null, data = null, els = {}, busy = {}, step = 'email', places = { session: '', timer: 0, picked: null, typed: false };
  var C = { maroon: '#7a0019', border: '#e0e0e0', muted: '#5f6368', bad: '#c62828', good: '#1e7d32', warn: '#b26a00', soft: '#f6f1f2' };
  var LABEL = { email: 'Personal e-mail', mobile: 'Mobile number', whatsapp: 'WhatsApp number', whatsappVerify: 'WhatsApp number verified', address: 'Mailing address', whatsappChoice: 'WhatsApp preference' }; // v0.67.2: emergency contact no longer asked
  var STEPS = [['email', '1 · E-mail'], ['phones', '2 · Mobile & WhatsApp'], ['address', '3 · Mailing address'], ['whatsapp', '4 · WhatsApp']];

  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined && text !== null) e.textContent = text; return e; }
  function call(fn, args) { return new Promise(function (res, rej) { window.apsContact.call(fn, args, res, function (e) { rej(e || new Error('failed')); }); }); }
  function errText(e) { return String((e && e.message) || e || 'Something went wrong.').replace(/^Error:\s*/, ''); }
  function btn(label, kind) {
    var b = el('button', 'margin:3px 6px 3px 0;padding:9px 14px;min-height:40px;border-radius:8px;cursor:pointer;font-weight:600;font-size:14px;border:1px solid ' +
      (kind === 'primary' ? C.maroon + ';background:' + C.maroon + ';color:#fff' : kind === 'go' ? C.good + ';background:' + C.good + ';color:#fff' : '#c4c9d2;background:#fff;color:#202124'), label);
    b.type = 'button'; return b;
  }
  function input(type, ph, val) { var i = el('input', 'width:100%;box-sizing:border-box;font-size:16px;padding:9px 11px;border:1px solid #c4c9d2;border-radius:8px;min-height:42px;'); i.type = type; if (ph) i.placeholder = ph; if (val) i.value = val; return i; }
  function field(label, node, hint) { var w = el('label', 'display:block;margin:0 0 10px;font-size:13px;font-weight:600;color:#3c4043;', label); w.appendChild(node); if (hint) w.appendChild(el('div', 'font-weight:400;color:' + C.muted + ';font-size:12px;margin-top:3px;', hint)); return w; }
  function ta() { try { return !!(window.apsLang && window.apsLang.get && window.apsLang.get() === 'ta'); } catch (e) { return false; } }
  function success(name) {
    var en = 'நன்றி ' + (name || '') + '! Your contact information has been saved successfully.', tamil = 'நன்றி ' + (name || '') + '! உங்கள் தொடர்பு தகவல் வெற்றிகரமாகச் சேமிக்கப்பட்டது.';
    if (typeof window.apsSuccess_ === 'function') { window.apsSuccess_(en, tamil); return; }
    if (typeof window.showToast === 'function') { window.showToast('✓ ' + (ta() ? tamil : en), false, true); return; }
    msg('✓ ' + en);
  }
  function msg(text, bad) { if (!els.msg) return; els.msg.textContent = text || ''; els.msg.style.color = bad ? C.bad : C.good; }
  function once(key, b, work) {
    if (busy[key]) return; busy[key] = 1;
    var old = b ? b.textContent : ''; if (b) { b.disabled = true; b.setAttribute('aria-busy', 'true'); b.textContent = 'Please wait…'; }
    var done = function () { delete busy[key]; if (b) { b.disabled = false; b.removeAttribute('aria-busy'); b.textContent = old; } };
    Promise.resolve().then(work).then(done, function (e) { done(); msg(errText(e), true); });
  }
  var regionNames = null; try { regionNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { regionNames = null; }
  function countryName(c) { try { return regionNames ? regionNames.of(c) : c; } catch (e) { return c; } }
  function defaultCountry() { var m = /-([A-Z]{2})$/.exec(String(navigator.language || '')); return m ? m[1] : 'US'; }
  function countrySelect(val) {
    var s = el('select', 'font-size:16px;padding:8px;border:1px solid #c4c9d2;border-radius:8px;min-height:42px;max-width:100%;');
    s.setAttribute('aria-label', 'Country code');
    var list = (data && data.countries || []).slice().sort(function (a, b) { return countryName(a.code).localeCompare(countryName(b.code)); });
    ['US', 'CA', 'IN', 'GB', 'AU', 'LK', 'SG', 'MY'].forEach(function (c) { var x = list.filter(function (y) { return y.code === c; })[0]; if (x) list.unshift(x); });
    var seen = {};
    list.forEach(function (c) { if (seen[c.code]) return; seen[c.code] = 1; var o = el('option', '', countryName(c.code) + ' (' + c.dial + ')'); o.value = c.code; s.appendChild(o); });
    s.value = val || defaultCountry(); if (!s.value) s.value = 'US';
    return s;
  }
  function phoneRow(label, country, number) {
    var w = el('div', 'display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px;'), cs = countrySelect(country), n = input('tel', 'Phone number', number || '');
    cs.style.flex = '1 1 200px'; n.style.flex = '1 1 180px'; n.setAttribute('inputmode', 'tel'); n.setAttribute('autocomplete', 'tel-national');
    var lab = el('div', 'font-size:13px;font-weight:600;color:#3c4043;width:100%;', label);
    w.appendChild(lab); w.appendChild(cs); w.appendChild(n);
    return { node: w, country: cs, number: n };
  }
  function nationalOf(p) { if (!p || !p.number) return ''; var c = (data.countries || []).filter(function (x) { return x.code === p.country; })[0]; return c && p.number.indexOf(c.dial) === 0 ? p.number.slice(c.dial.length) : p.number; }

  /* ───────── card on Classes ───────── */
  function card() {
    var old = document.getElementById('apsContactCard'); if (old) old.remove();
    var host = document.getElementById('classesView'); if (!host || !st) return;
    if (!(st.missing && st.missing.length) && currentRole() !== 'teacher' && currentRole() !== 'student') return; // v0.65.1: teachers and students always see their card
    var done = st.kind === 'staff' && !st.missing.length;
    var c = el('section', 'background:#fff;border:1px solid ' + (done ? C.border : '#f0c36d') + ';border-left:5px solid ' + (done ? C.good : C.warn) + ';border-radius:10px;padding:10px 14px;margin:8px 0 10px;');
    c.id = 'apsContactCard'; c.setAttribute('aria-label', 'Contact and emergency information');
    var head = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;');
    head.appendChild(el('div', 'font-weight:700;font-size:15px;color:#5c0011;flex:1 1 220px;', (done ? '👤 ' : '⚠ ') + 'Contact & Emergency Information · எனது தொடர்பு மற்றும் அவசர தகவல்கள்'));
    c.appendChild(head);
    if (st.student) c.appendChild(el('div', 'font-size:13px;margin-top:4px;color:' + C.muted + ';', 'Students: please fill this in with your parent — your family\'s contact details for official APS communication.'));
    var grid = el('div', 'display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;margin:6px 0 4px;');
    var s = st.summary || {};
    [['email', s.email ? s.email.value + (s.email.verified ? ' · ✓ Verified' : ' · not verified') : ''], ['mobile', s.mobile], ['whatsapp', s.whatsapp ? s.whatsapp + (s.whatsappVerified ? ' · ✓ Verified' : st.staff && st.waVerifyOn ? ' · not verified' : '') : ''], ['address', s.address ? '✓ Confirmed' : ''],
      ['whatsappChoice', s.whatsappOptIn === 'OPTED_IN' ? '🟢 Opted In' : s.whatsappOptIn === 'OPTED_OUT' ? 'Opted Out' : '']].forEach(function (r) {
      var miss = st.missing.indexOf(r[0]) > -1;
      var item = el('div', 'min-width:0;overflow-wrap:anywhere;');
      item.appendChild(el('span', 'color:' + C.muted + ';', LABEL[r[0]] + ': '));
      item.appendChild(el('span', 'font-weight:600;color:' + (miss ? C.bad : '#202124') + ';', miss ? '✕ Missing' : r[1]));
      grid.appendChild(item);
    });
    c.appendChild(grid);
    var b = btn(done ? 'Edit My Information' : 'Complete Information', done ? '' : 'primary'); b.onclick = function () { openForm(); };
    c.appendChild(b);
    var anchor = document.getElementById('apsNavAside'); host.insertBefore(c, anchor && anchor.parentNode === host ? anchor.nextSibling : host.firstChild);
  }
  function currentRole() { return (st && st.role) || ''; }

  /* ───────── soft gate ───────── */
  function gate() {
    if (!st || st.kind !== 'staff' || !st.gate || !st.gate.show) return;
    var ov = overlay(), box = ov.box;
    box.appendChild(el('h2', 'margin:0 0 6px;font-size:20px;color:#5c0011;', 'Contact Information Required'));
    box.appendChild(el('p', 'margin:0 0 10px;font-size:14px;line-height:1.5;', 'To keep your APS contact information current and to support important APS notifications, please complete your contact information. This information is required for all APS Dashboard users.'));
    var ul = el('div', 'margin:0 0 12px;font-size:14px;');
    (st.staff && st.waVerifyOn ? ['email', 'mobile', 'whatsapp', 'whatsappVerify', 'address', 'whatsappChoice'] : ['email', 'mobile', 'whatsapp', 'address', 'whatsappChoice']).forEach(function (k) { var miss = st.missing.indexOf(k) > -1; ul.appendChild(el('div', 'padding:2px 0;color:' + (miss ? C.bad : C.good) + ';', (miss ? '✕ ' : '✓ ') + LABEL[k])); });
    box.appendChild(ul);
    var row = el('div', 'display:flex;flex-wrap:wrap;gap:6px;');
    var go = btn('Complete Now', 'primary'); go.onclick = function () { ov.close(); openForm(); }; row.appendChild(go);
    if (st.gate.canSkip) {
      var later = btn(st.gate.classNow ? 'After class' : 'Remind me later');
      later.onclick = function () { once('later', later, function () { return call('contactRemindLater', []).then(function () { ov.close(); }); }); };
      row.appendChild(later);
      if (st.gate.deadline && !st.gate.classNow) box.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';margin:0 0 8px;', 'Please complete it by ' + st.gate.deadline + (st.gate.remindLeft !== null && st.gate.remindLeft !== undefined ? ' · reminders left: ' + st.gate.remindLeft : '') + '.'));
    }
    box.appendChild(row);
    els.msg = el('div', 'font-size:13px;min-height:18px;margin-top:6px;'); box.appendChild(els.msg);
    if (!st.gate.canSkip) ov.lock();
  }
  function overlay() {
    var ov = el('div', 'position:fixed;inset:0;z-index:10050;background:rgba(32,33,36,.55);display:flex;align-items:center;justify-content:center;padding:12px;');
    ov.className = 'aps-ct-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    var box = el('div', 'background:#fff;border-radius:14px;max-width:640px;width:100%;max-height:92vh;overflow:auto;padding:18px 18px 14px;box-shadow:0 12px 40px rgba(0,0,0,.3);box-sizing:border-box;');
    ov.appendChild(box); document.body.appendChild(ov);
    var locked = false;
    var api = { box: box, close: function () { ov.remove(); document.removeEventListener('keydown', esc); }, lock: function () { locked = true; } };
    function esc(e) { if (e.key === 'Escape' && !locked) api.close(); }
    document.addEventListener('keydown', esc);
    return api;
  }

  /* ───────── the form (five short steps, each saved on its own) ───────── */
  function openForm(at) {
    call('contactGet', []).then(function (r) {
      data = r; step = at || firstMissing() || 'email';
      var ov = overlay(); els.ov = ov;
      var head = el('div', 'display:flex;align-items:flex-start;gap:8px;margin-bottom:6px;');
      head.appendChild(el('h2', 'margin:0;flex:1;font-size:19px;color:#5c0011;', 'My Contact Information · எனது தொடர்பு மற்றும் அவசர தகவல்கள்'));
      var x = btn('Close'); x.onclick = function () { ov.close(); refresh(); }; head.appendChild(x);
      ov.box.appendChild(head);
      ov.box.appendChild(el('div', 'font-size:12.5px;color:' + C.muted + ';line-height:1.5;margin:0 0 8px;', data.texts.notice));
      els.tabs = el('div', 'display:flex;flex-wrap:wrap;gap:4px;margin:0 0 8px;'); ov.box.appendChild(els.tabs);
      els.msg = el('div', 'font-size:13px;min-height:18px;margin:0 0 6px;'); els.msg.setAttribute('role', 'status'); ov.box.appendChild(els.msg);
      els.body = el('div'); ov.box.appendChild(els.body);
      draw();
    }, function (e) { alertBox(errText(e)); });
  }
  function alertBox(t) { var ov = overlay(); ov.box.appendChild(el('p', 'margin:0 0 10px;', t)); var b = btn('Close'); b.onclick = ov.close; ov.box.appendChild(b); }
  function firstMissing() {
    var m = data.missing || [];
    if (m.indexOf('email') > -1) return 'email'; if (m.indexOf('mobile') > -1 || m.indexOf('whatsapp') > -1) return 'phones';
    if (m.indexOf('address') > -1) return 'address'; if (m.indexOf('whatsappChoice') > -1 || m.indexOf('whatsappVerify') > -1) return 'whatsapp'; return '';
  }
  function stepDone(k) { var m = data.missing || []; return k === 'email' ? m.indexOf('email') < 0 : k === 'phones' ? m.indexOf('mobile') < 0 && m.indexOf('whatsapp') < 0 : k === 'address' ? m.indexOf('address') < 0 : m.indexOf('whatsappChoice') < 0 && m.indexOf('whatsappVerify') < 0; }
  function draw() {
    msg(''); // v0.67.2: no message from the last step stays on the next one
    els.tabs.textContent = '';
    STEPS.forEach(function (s) { var b = btn((stepDone(s[0]) ? '✓ ' : '') + s[1], step === s[0] ? 'primary' : ''); b.setAttribute('aria-pressed', step === s[0] ? 'true' : 'false'); b.style.fontSize = '13px'; b.onclick = function () { step = s[0]; msg(''); draw(); }; els.tabs.appendChild(b); });
    els.body.textContent = '';
    ({ email: drawEmail, phones: drawPhones, address: drawAddress, emergency: drawEmergency, whatsapp: drawWhatsapp })[step]();
  }
  function closeForm() { try { if (els.ov && els.ov.open !== false) els.ov.close(); } catch (e) { /* already closed */ } }
  function after(r) { // a section saved on the server
    data.missing = r.missing; success(r.name || data.name);
    var next = firstMissing();
    if (!next) { msg('✓ All done — thank you! Your contact information is complete.'); setTimeout(function () { closeForm(); refresh(); }, 900); } // v0.67.2: closes by itself
    else { step = next; draw(); }
    refresh();
  }
  function drawEmail() {
    var b = els.body, p = data.profile;
    b.appendChild(el('p', 'margin:0 0 8px;font-size:13px;', 'A personal e-mail that is not your APS e-mail (' + data.apsEmail + '). We send a 6-digit code to confirm it.'));
    if (p.personalEmail && p.personalEmailVerified) b.appendChild(el('div', 'margin:0 0 8px;font-weight:600;color:' + C.good + ';', '✓ Verified: ' + p.personalEmail));
    var e = input('email', 'name@example.com', p.personalEmail || ''); e.setAttribute('autocomplete', 'email');
    b.appendChild(field('Personal e-mail', e, p.personalEmailVerified ? 'Changing it needs a new code.' : ''));
    var send = btn(p.personalEmailVerified ? 'Send code to change it' : 'Send code', 'primary'); b.appendChild(send);
    var codeBox = el('div', 'display:none;margin-top:10px;');
    var code = input('text', '6-digit code'); code.setAttribute('inputmode', 'numeric'); code.setAttribute('autocomplete', 'one-time-code'); code.maxLength = 6;
    codeBox.appendChild(field('Code from the e-mail', code)); var ver = btn('Verify', 'go'); codeBox.appendChild(ver);
    b.appendChild(codeBox);
    send.onclick = function () { once('send', send, function () { return call('contactCodeSend', [e.value]).then(function (r) { codeBox.style.display = ''; msg('Code sent to ' + r.sentTo + '. It expires in ' + r.expiresMinutes + ' minutes.'); code.focus(); }); }); };
    ver.onclick = function () { once('ver', ver, function () { return call('contactCodeVerify', [code.value]).then(function (r) { data.profile.personalEmail = e.value.trim().toLowerCase(); data.profile.personalEmailVerified = true; after(r); }); }); };
  }
  function drawPhones() {
    var b = els.body, p = data.profile;
    var m = phoneRow('Mobile number', p.mobile ? p.mobile.country : '', p.mobile ? nationalOf(p.mobile) : '');
    if (!p.mobile && data.suggestMobile) { m.number.value = data.suggestMobile; b.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';margin:0 0 4px;', 'Filled in from your class section — please check it.')); }
    b.appendChild(m.node);
    var same = el('label', 'display:flex;gap:8px;align-items:center;margin:0 0 10px;font-size:14px;'); var cb = input('checkbox'); cb.style.cssText = 'width:20px;height:20px;'; cb.checked = !!p.whatsappSameAsMobile;
    same.appendChild(cb); same.appendChild(el('span', '', 'My WhatsApp number is the same as my mobile number')); b.appendChild(same);
    var w = phoneRow('WhatsApp number', p.whatsapp ? p.whatsapp.country : '', p.whatsapp ? nationalOf(p.whatsapp) : ''); b.appendChild(w.node);
    var sync = function () { w.node.style.display = cb.checked ? 'none' : ''; }; cb.onchange = sync; sync();
    b.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';margin:0 0 8px;', 'Giving a WhatsApp number does not sign you up for WhatsApp messages — you choose that in step 5.'));
    var save = btn('Save', 'primary'); b.appendChild(save);
    save.onclick = function () { once('ph', save, function () { return call('contactSave', ['phones', { mobileCountry: m.country.value, mobile: m.number.value, whatsappSameAsMobile: cb.checked, whatsappCountry: w.country.value, whatsapp: w.number.value }]).then(function (r) { return call('contactGet', []).then(function (g) { data = g; after(r); }); }); }); };
  }
  function drawAddress() {
    var b = els.body, p = data.profile;
    b.appendChild(el('p', 'margin:0 0 8px;font-size:13px;line-height:1.5;', data.texts.address));
    if (p.address && p.addressConfirmed) b.appendChild(el('div', 'margin:0 0 8px;font-weight:600;color:' + C.good + ';overflow-wrap:anywhere;', '✓ Confirmed: ' + p.address.formatted));
    var area = el('div'); b.appendChild(area);
    if (data.places && !places.typed) searchUi(area); else formUi(area, places.draft || (p.address && p.address.source === 'form' ? p.address : null)); // v0.67.2: "Change Address" keeps what was typed
  }
  function newSession() { try { return crypto.randomUUID(); } catch (e) { return String(Date.now()) + Math.random().toString(36).slice(2); } }
  function searchUi(area) {
    places.session = newSession();
    var cs = countrySelect(''); cs.style.marginBottom = '8px';
    area.appendChild(field('Country', cs));
    var q = input('search', 'Start typing your street address'); q.setAttribute('autocomplete', 'off'); q.setAttribute('aria-label', 'Search your address');
    area.appendChild(field('Search your address', q));
    var list = el('div', 'border:1px solid ' + C.border + ';border-radius:8px;display:none;margin:-4px 0 10px;overflow:hidden;'); list.setAttribute('role', 'listbox'); area.appendChild(list);
    var typed = el('button', 'background:none;border:0;color:#1565c0;text-decoration:underline;cursor:pointer;font-size:13px;padding:6px 0;', 'I can\'t find my address — type it instead'); typed.type = 'button';
    typed.onclick = function () { places.typed = true; draw(); }; area.appendChild(typed);
    q.oninput = function () {
      clearTimeout(places.timer); var v = q.value.trim(); if (v.length < 3) { list.style.display = 'none'; return; }
      places.timer = setTimeout(function () {
        call('contactAddressSuggest', [v, cs.value, places.session]).then(function (r) {
          if (r.off) { places.typed = true; draw(); return; }
          list.textContent = ''; list.style.display = r.list.length ? '' : 'none';
          r.list.forEach(function (s) {
            var o = el('button', 'display:block;width:100%;text-align:left;background:#fff;border:0;border-bottom:1px solid #f0f0f0;padding:10px 12px;cursor:pointer;font-size:14px;'); o.type = 'button'; o.setAttribute('role', 'option');
            o.appendChild(el('div', 'font-weight:600;', s.main)); o.appendChild(el('div', 'font-size:12px;color:' + C.muted + ';', s.secondary));
            o.onclick = function () { pick(area, s.placeId); }; list.appendChild(o);
          });
        }, function (e) { msg(errText(e), true); });
      }, 350);
    };
  }
  function pick(area, placeId) {
    call('contactAddressPick', [placeId, places.session]).then(function (a) { places.picked = a; confirmUi(area, a, true); }, function (e) { msg(errText(e), true); });
  }
  function confirmUi(area, a, picked) {
    area.textContent = '';
    var box = el('div', 'border:1px solid ' + C.border + ';border-radius:10px;padding:12px;background:' + C.soft + ';');
    box.appendChild(el('div', 'font-weight:700;margin:0 0 6px;', 'Confirm your mailing address'));
    box.appendChild(el('div', 'white-space:pre-line;font-size:15px;line-height:1.5;margin:0 0 8px;', [a.line1, a.line2, [a.city, [a.state, a.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', '), countryName(a.country)].filter(Boolean).join('\n')));
    var unit = null;
    if (picked) { unit = input('text', 'Apartment / unit (optional)', a.line2 || ''); box.appendChild(field('Apartment / unit', unit)); }
    var ok = btn('Confirm Address', 'go'), ch = btn('Change Address');
    ok.onclick = function () { once('addr', ok, function () { var send = picked ? { placeId: a.placeId, line2: unit.value } : a; return call('contactAddressConfirm', [send]).then(function (r) { return call('contactGet', []).then(function (g) { data = g; places.typed = false; places.draft = null; after(r); }); }); }); };
    ch.onclick = function () { places.picked = null; draw(); };
    box.appendChild(ok); box.appendChild(ch); area.appendChild(box);
  }
  /** v0.67.2: the same checks as the server, BEFORE the confirm step (no typing it all again). */
  function addrProblem(x) {
    var POST = { US: /^\d{5}(-?\d{4})?$/, CA: /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/, IN: /^\d{6}$/, GB: /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/, AU: /^\d{4}$/ };
    var HINT = { US: '5 digits, like 23233', CA: 'like A1A 1A1', IN: '6 digits', GB: 'like SW1A 1AA', AU: '4 digits' };
    if (!x.country) return 'Choose your country.';
    if (x.line1.length < 3) return 'Enter your street address (house number and street).';
    if (x.city.length < 2) return 'Enter your city.';
    if (['US', 'CA', 'IN', 'AU'].indexOf(x.country) > -1 && x.state.length < 2) return 'Enter your state / province.';
    if (POST[x.country] && !POST[x.country].test(x.postalCode)) return 'The postal / ZIP code does not look right — ' + HINT[x.country] + '.';
    if (!POST[x.country] && x.postalCode.length < 2) return 'Enter your postal code.';
    return '';
  }
  function formUi(area, a) {
    a = a || {};
    var cs = countrySelect(a.country || ''); area.appendChild(field('Country', cs));
    var l1 = input('text', 'House number and street', a.line1 || ''); l1.setAttribute('autocomplete', 'address-line1'); area.appendChild(field('Street address', l1));
    var l2 = input('text', 'Apartment / unit (optional)', a.line2 || ''); l2.setAttribute('autocomplete', 'address-line2'); area.appendChild(field('Apartment / unit', l2));
    var city = input('text', '', a.city || ''); city.setAttribute('autocomplete', 'address-level2'); area.appendChild(field('City', city));
    var row = el('div', 'display:flex;gap:8px;flex-wrap:wrap;');
    var stt = input('text', '', a.state || ''); stt.setAttribute('autocomplete', 'address-level1'); var pc = input('text', '', a.postalCode || ''); pc.setAttribute('autocomplete', 'postal-code');
    var f1 = field('State / province', stt), f2 = field('Postal / ZIP code', pc); f1.style.flex = '1 1 160px'; f2.style.flex = '1 1 140px'; row.appendChild(f1); row.appendChild(f2); area.appendChild(row);
    if (data.places) { var back = el('button', 'background:none;border:0;color:#1565c0;text-decoration:underline;cursor:pointer;font-size:13px;padding:6px 0;display:block;', 'Search for my address instead'); back.type = 'button'; back.onclick = function () { places.typed = false; draw(); }; area.appendChild(back); }
    var nx = btn('Next — check address', 'primary');
    nx.onclick = function () { var x = { country: cs.value, line1: l1.value.trim(), line2: l2.value.trim(), city: city.value.trim(), state: stt.value.trim(), postalCode: pc.value.trim().toUpperCase() }; places.draft = x; var bad = addrProblem(x); if (bad) { msg(bad, true); return; } msg(''); confirmUi(area, x, false); };
    area.appendChild(nx);
  }
  function drawEmergency() {
    var b = els.body, list = (data.profile.emergency || []).slice();
    b.appendChild(el('p', 'margin:0 0 8px;font-size:13px;line-height:1.5;', data.texts.emergency));
    var forms = [];
    function one(i, e) {
      e = e || {};
      var box = el('fieldset', 'border:1px solid ' + C.border + ';border-radius:10px;padding:10px 12px;margin:0 0 10px;min-width:0;');
      box.appendChild(el('legend', 'font-weight:700;font-size:14px;padding:0 4px;', 'Emergency contact ' + (i + 1) + (i ? ' (optional)' : '')));
      var n = input('text', 'Full name', e.name || ''); box.appendChild(field('Name', n));
      var r = el('select', 'font-size:16px;padding:8px;border:1px solid #c4c9d2;border-radius:8px;min-height:42px;width:100%;'); var o0 = el('option', '', 'Choose…'); o0.value = ''; r.appendChild(o0);
      data.relationships.forEach(function (x) { var o = el('option', '', x); o.value = x; r.appendChild(o); }); r.value = e.relationship || '';
      box.appendChild(field('Relationship', r));
      var ph = phoneRow('Phone number', e.phone ? e.phone.country : '', e.phone ? nationalOf(e.phone) : ''); box.appendChild(ph.node);
      var em = input('email', 'name@example.com (optional)', e.email || ''); box.appendChild(field('E-mail (optional)', em));
      forms.push({ name: n, rel: r, ph: ph, email: em });
      return box;
    }
    b.appendChild(one(0, list[0]));
    var second = el('div'); b.appendChild(second);
    if (list[1]) second.appendChild(one(1, list[1]));
    else { var add = btn('+ Add a second contact (optional)'); add.onclick = function () { add.remove(); second.appendChild(one(1, null)); }; b.appendChild(add); }
    var save = btn('Save', 'primary'); b.appendChild(save);
    save.onclick = function () {
      var contacts = forms.map(function (f) { return { name: f.name.value, relationship: f.rel.value, country: f.ph.country.value, phone: f.ph.number.value, email: f.email.value }; });
      once('em', save, function () { return call('contactSave', ['emergency', { contacts: contacts }]).then(function (r) { return call('contactGet', []).then(function (g) { data = g; after(r); }); }); });
    };
  }
  function drawWhatsapp() {
    var b = els.body, p = data.profile, staff = !!data.staff;
    b.appendChild(el('div', 'font-size:13px;margin:0 0 8px;', 'WhatsApp number: ' + (p.whatsapp ? p.whatsapp.number : '— add it in step 2 first')));
    if (staff) b.appendChild(el('div', 'background:#e8f5e9;border:1px solid #a5d6a7;border-radius:8px;padding:8px 12px;font-size:13px;margin:0 0 8px;',
      'Teachers and APS staff need WhatsApp Opt In — important APS notifications (class changes, availability, coverage) are sent on WhatsApp.'));
    var choice = p.whatsappOptIn === 'OPTED_IN' || p.whatsappOptIn === 'OPTED_OUT' ? p.whatsappOptIn : '';
    if (staff) choice = 'OPTED_IN';
    var radios = [];
    (staff ? [['OPTED_IN', data.texts.whatsappIn]] : [['OPTED_IN', data.texts.whatsappIn], ['OPTED_OUT', data.texts.whatsappOut]]).forEach(function (x) {
      var l = el('label', 'display:flex;gap:10px;align-items:flex-start;border:1px solid ' + C.border + ';border-radius:10px;padding:10px 12px;margin:0 0 8px;cursor:pointer;font-size:14px;line-height:1.45;');
      var r = input(staff ? 'checkbox' : 'radio'); r.name = 'apsWaChoice'; r.value = x[0]; r.checked = choice === x[0]; r.style.cssText = 'width:20px;height:20px;flex:none;margin-top:2px;';
      l.appendChild(r); l.appendChild(el('span', '', x[1])); b.appendChild(l); radios.push(r);
    });
    var needVerify = staff && data.waVerifyOn && p.whatsapp && !data.whatsappVerified;
    var saveChoice = function () {
      var v = radios.filter(function (r) { return r.checked; })[0];
      if (!v) return Promise.reject(new Error(staff ? 'Tick the box to agree to WhatsApp messages from APS.' : 'Choose Opt In or Opt Out.'));
      if (p.whatsappOptIn === v.value) return Promise.resolve(null);
      return call('contactSave', ['whatsapp', { choice: v.value }]).then(function (r) { p.whatsappOptIn = v.value; return r; });
    };
    if (!needVerify) {
      var save = btn('Save', 'primary'); b.appendChild(save);
      save.onclick = function () { once('wa', save, function () { return saveChoice().then(function (r) { if (r) after(r); else after({ missing: data.missing, name: data.name }); }); }); };
      if (data.whatsappVerified) b.appendChild(el('div', 'font-size:13px;color:' + C.good + ';margin-top:6px;', '✓ WhatsApp number verified'));
      return;
    }
    // v0.67.2: teachers / staff verify the WhatsApp number with a code sent ON WhatsApp
    b.appendChild(el('div', 'font-weight:700;margin:6px 0 4px;', 'Verify your WhatsApp number'));
    b.appendChild(el('div', 'font-size:13px;color:' + C.muted + ';margin:0 0 6px;', 'We send a 6-digit code to ' + p.whatsapp.number + ' on WhatsApp (from Avvaiyar Padasalai).'));
    var send = btn('Send code on WhatsApp', 'primary'); b.appendChild(send);
    var box = el('div', 'display:none;margin-top:8px;');
    var code = input('text', '6-digit code'); code.setAttribute('inputmode', 'numeric'); code.setAttribute('autocomplete', 'one-time-code'); code.maxLength = 6;
    box.appendChild(field('Code from WhatsApp', code));
    var ver = btn('Verify and finish', 'go'); box.appendChild(ver); b.appendChild(box);
    send.onclick = function () {
      once('wasend', send, function () { return saveChoice().then(function () { return call('contactWaCodeSend', []); }).then(function (r) {
        if (r.already) { data.whatsappVerified = true; return call('contactStatus', []).then(function () { after({ missing: (data.missing || []).filter(function (k) { return k !== 'whatsappVerify' && k !== 'whatsappChoice'; }), name: data.name }); }); }
        box.style.display = ''; code.focus(); msg('Code sent to ' + r.sentTo + ' on WhatsApp. It expires in ' + r.expiresMinutes + ' minutes.');
      }); });
    };
    ver.onclick = function () {
      if (!/^\d{6}$/.test(code.value.trim())) { msg('Enter the 6-digit code from WhatsApp.', true); return; }
      once('waver', ver, function () { return call('contactWaCodeVerify', [code.value.trim()]).then(function (r) { data.whatsappVerified = true; after(r); }); });
    };
  }

  /* ───────── header button (everyone with a profile) and the Admin progress tab ───────── */
  function headerButton() {
    if (!st || st.kind !== 'staff' || document.getElementById('apsContactBtn')) return;
    var host = document.querySelector('.header-actions'); if (!host) return;
    var b = btn('👤 My Contact Information'); b.id = 'apsContactBtn'; b.onclick = function () { openForm(); }; host.appendChild(b);
  }
  function progressTab() {
    if (!st || !st.progress || document.getElementById('tabContactStatus')) return true;
    var bar = document.querySelector('.view-tabs'), anchor = document.getElementById('ticketsView'); if (!bar || !anchor) return false;
    var tab = el('button'); tab.className = 'view-tab'; tab.id = 'tabContactStatus'; tab.type = 'button'; tab.textContent = '👤 Contact Information Status';
    var admin = document.getElementById('tabAdminControl'); if (admin) bar.insertBefore(tab, admin); else bar.appendChild(tab);
    var view = el('div', 'display:none;max-width:1200px;margin:12px auto;padding:0 12px;'); view.id = 'contactStatusView'; anchor.parentNode.insertBefore(view, anchor.nextSibling);
    var show = function (on) {
      if (on) {
        Array.prototype.forEach.call(view.parentNode.children, function (c) { if (c !== view && /View$|-view$/.test(c.id || '')) c.style.display = 'none'; });
        var cs = document.getElementById('classesSubTabs'); if (cs) cs.style.display = 'none';
        Array.prototype.forEach.call(document.querySelectorAll('.view-tab.active'), function (x) { x.classList.remove('active'); });
        loadProgress(view);
      }
      view.style.display = on ? '' : 'none'; tab.classList.toggle('active', on);
    };
    tab.addEventListener('click', function () { show(true); });
    bar.addEventListener('click', function (e) { var x = e.target && e.target.closest ? e.target.closest('.view-tab') : null; if (x && x !== tab) show(false); });
    return true;
  }
  function loadProgress(view) {
    view.textContent = ''; view.appendChild(el('div', 'padding:16px;color:' + C.muted + ';', 'Loading…'));
    call('contactProgress', []).then(function (r) {
      view.textContent = '';
      var head = el('div', 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:6px;');
      head.appendChild(el('h2', 'margin:0;flex:1;font-size:20px;color:#5c0011;min-width:200px;', 'Contact Information Status'));
      head.appendChild(el('span', 'font-size:13px;color:' + C.muted + ';', r.complete + ' of ' + r.total + ' complete · ' + r.scope + (r.deadline ? ' · deadline ' + r.deadline : '')));
      view.appendChild(head);
      view.appendChild(el('div', 'font-size:13px;color:' + C.muted + ';margin:0 0 8px;', 'Shows only whether each person has completed their contact information — never their details.'));
      var q = input('search', 'Search name, e-mail, APSID or Nilai'); q.style.marginBottom = '8px'; view.appendChild(q);
      var wrap = el('div', 'overflow-x:auto;background:#fff;border:1px solid ' + C.border + ';border-radius:10px;'), t = el('table', 'width:100%;border-collapse:collapse;font-size:13px;');
      wrap.appendChild(t); view.appendChild(wrap);
      els.msg = el('div', 'font-size:13px;min-height:18px;margin-top:6px;'); view.appendChild(els.msg);
      var paint = function () {
        t.textContent = ''; var hr = el('tr', 'background:' + C.soft + ';text-align:left;');
        ['Name', 'Role', 'Nilai', 'Status', 'Updated', ''].forEach(function (h) { hr.appendChild(el('th', 'padding:7px;border-bottom:1px solid ' + C.border + ';white-space:nowrap;', h)); }); t.appendChild(hr);
        var v = q.value.trim().toLowerCase();
        r.rows.filter(function (x) { return !v || (x.name + ' ' + x.email + ' ' + x.apsId + ' ' + x.nilai.join(' ')).toLowerCase().indexOf(v) > -1; }).forEach(function (x) {
          var tr = el('tr', 'border-bottom:1px solid #f0f0f0;');
          var td0 = el('td', 'padding:6px 7px;'); td0.appendChild(el('div', 'font-weight:600;', x.name)); td0.appendChild(el('div', 'font-size:11px;color:' + C.muted + ';overflow-wrap:anywhere;', x.email)); tr.appendChild(td0);
          tr.appendChild(el('td', 'padding:6px 7px;', x.role)); tr.appendChild(el('td', 'padding:6px 7px;', x.nilai.join(', ')));
          var ok = x.status === 'COMPLETE';
          tr.appendChild(el('td', 'padding:6px 7px;font-weight:600;color:' + (ok ? C.good : C.warn) + ';white-space:nowrap;', ok ? '✓ Complete' : x.status === 'NOT_STARTED' ? '⚠ Not started' : '⚠ Incomplete'));
          tr.appendChild(el('td', 'padding:6px 7px;white-space:nowrap;', x.updatedAt ? new Date(x.updatedAt).toLocaleDateString() : ''));
          var td = el('td', 'padding:6px 7px;');
          if (r.canBypass && !ok) { var bp = btn('7-day bypass'); bp.style.fontSize = '12px'; bp.onclick = function () { once('bp|' + x.email, bp, function () { return call('contactBypass', [x.email]).then(function (z) { msg('✓ ' + x.name + ' will not be asked until ' + String(z.until).slice(0, 10) + ' (recorded).'); }); }); }; td.appendChild(bp); }
          tr.appendChild(td); t.appendChild(tr);
        });
      };
      q.oninput = paint; paint();
    }, function (e) { view.textContent = ''; view.appendChild(el('div', 'padding:16px;color:' + C.bad + ';', errText(e))); });
  }

  function refresh() { return call('contactStatus', []).then(function (r) { st = r; card(); }, function () { /* next time */ }); }
  var tries = 0, timer = setInterval(function () {
    if (++tries > 400 || !window.apsContact) { if (tries > 400) clearInterval(timer); return; }
    call('contactStatus', []).then(function (r) {
      clearInterval(timer); st = r; if (!r || !r.enabled) return;
      var b = setInterval(function () { if (!document.getElementById('classesView')) return; clearInterval(b); card(); headerButton(); var p = setInterval(function () { if (progressTab()) clearInterval(p); }, 1000); gate(); }, 800);
    }, function () { /* not signed in yet — try again */ });
  }, 2000);
})();
