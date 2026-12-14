// Browser test: r175 — APS UX standard: global success confirmation, double-submit guard, Tamil thank-you for "I'm Available",
// ON/OFF switches for binary settings (node test/ui_confirm.js)
const fs = require('fs'); const assert = require('assert');
const { chromium } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright');
const { prep, ID, J, AYANA } = require('./ttfixture');
const F = prep(); const { G } = F;
const tests = []; const t = (n, fn) => tests.push([n, fn]);
let fakeCalls = 0, slowCalls = 0;
G.saveFakeThing = () => { fakeCalls++; return { saved: true }; };
G.saveFakeFail = () => { throw new Error('Could not save — the sheet is busy.'); };
G.saveFakeSoft = () => ({ ok: false, error: 'Nothing changed.' });
G.saveFakeOwn = () => ({ saved: true });
G.sendFakeMail = () => ({ sent: 1 });
G.saveSlowThing = () => { slowCalls++; return { saved: true }; };
(async () => {
  const browser = await chromium.launch();
  const html = fs.readFileSync(__dirname + '/../Dashboard.html', 'utf8').replace(/<\?!?=.*?\?>/gs, 'null');
  const calls = [];
  async function open(token, vp) {
    const ctx = await browser.newContext({ viewport: vp || { width: 1366, height: 1000 } }); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|net::/.test(m.text())) errors.push(m.text()); });
    await page.route(/^https:\/\/(?!aps\.test\/).*/, r => r.abort());
    await page.exposeFunction('__gas', async (fn, args) => {
      calls.push([fn, args]);
      if (fn === 'saveSlowThing') await new Promise(r => setTimeout(r, 700));
      try { const out = G[fn].apply(null, args); return JSON.stringify({ ok: out === undefined ? null : J(out) }); } catch (e) { return JSON.stringify({ err: e.message }); }
    });
    await page.addInitScript(() => { function runner(s, f) { return new Proxy({}, { get(_, p) { if (p === 'withSuccessHandler') return h => runner(h, f); if (p === 'withFailureHandler') return h => runner(s, h); if (p === 'withUserObject') return () => runner(s, f);
      return (...args) => { window.__gas(p, args).then(r => { r = JSON.parse(r); if ('err' in r) { f && f(new Error(r.err)); } else { s && s(r.ok); } }); }; } }); }
      window.google = { script: { run: runner(null, null), history: {}, url: { getLocation(cb) { cb({ parameter: {}, parameters: {} }); } } } }; });
    await page.route('https://aps.test/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await page.goto('https://aps.test/', { waitUntil: 'load' });
    const data = J(G.getDashboardData(token));
    await page.evaluate(({ data, token }) => { apsSessionToken = token; currentUser = data; allCourses = data.courses;
      document.getElementById('apsGateOverlay').style.display = 'none'; renderViewerInfo(); render(); updateClassChangeTabVisibility(); apsApplyTabAccess_(); updateMeetPreviewTabVisibility(); loadWeeklyPanel(); }, { data, token });
    await page.waitForTimeout(600); return { page, errors, ctx, data };
  }
  const toast = p => p.$eval('#toast', e => ({ text: e.textContent, ok: e.classList.contains('ok'), warn: e.classList.contains('warn'), show: e.classList.contains('show') }));
  // a test button on the page that runs a feature's server call the usual way
  const addBtn = (p, id, fn, own) => p.evaluate(({ id, fn, own }) => {
    const b = document.createElement('button'); b.id = id; b.textContent = 'Save'; b.className = 'gtr-btn';
    b.onclick = () => apsScriptRun.withSuccessHandler(() => { if (own) showToast('Feature says: done.'); }).withFailureHandler(err => showToast(err.message, true))[fn]('x');
    document.body.appendChild(b);
  }, { id, fn, own });
  const TK = F.tok(AYANA, 'teacher');
  G.setTeacherAvailabilityStatus(TK, ID.EA, 'pending', '');
  let A, p;

  t('success → one green confirmation, only after the server answered (English)', async () => {
    A = await open(TK); p = A.page;
    await addBtn(p, 'tOk', 'saveFakeThing');
    await p.click('#tOk'); await p.waitForTimeout(400);
    assert.deepStrictEqual(await toast(p), { text: '✓ Saved successfully.', ok: true, warn: false, show: true });
    assert.strictEqual(fakeCalls, 1);
  });
  t('verb-aware wording: send → "Sent successfully."', async () => {
    await addBtn(p, 'tSend', 'sendFakeMail'); await p.click('#tSend'); await p.waitForTimeout(400);
    assert.strictEqual((await toast(p)).text, '✓ Sent successfully.');
  });
  t('failure → the error message only, never a success message', async () => {
    await addBtn(p, 'tFail', 'saveFakeFail'); await p.click('#tFail'); await p.waitForTimeout(400);
    const x = await toast(p); assert.ok(x.warn && !x.ok && /sheet is busy/.test(x.text) && !/success/i.test(x.text), JSON.stringify(x));
    assert.strictEqual(await p.$eval('#tFail', b => b.disabled), false, 'button usable again (retry)');
  });
  t('an answer that reports a problem ({ok:false}) gets no success message', async () => {
    await p.evaluate(() => showToast('before')); await addBtn(p, 'tSoft', 'saveFakeSoft'); await p.click('#tSoft'); await p.waitForTimeout(400);
    assert.strictEqual((await toast(p)).text, 'before');
  });
  t('a feature that shows its own message keeps it (no second message)', async () => {
    await addBtn(p, 'tOwn', 'saveFakeOwn', true); await p.click('#tOwn'); await p.waitForTimeout(400);
    assert.strictEqual((await toast(p)).text, 'Feature says: done.');
  });
  t('double-click: busy button, the request is sent once, button restored after the answer', async () => {
    await addBtn(p, 'tSlow', 'saveSlowThing');
    await p.click('#tSlow'); await p.evaluate(() => document.getElementById('tSlow').click()); // second click while busy
    await p.waitForTimeout(150);
    assert.deepStrictEqual(await p.$eval('#tSlow', b => [b.disabled, b.getAttribute('aria-busy')]), [true, 'true']);
    await p.evaluate(() => apsScriptRun.withSuccessHandler(() => {}).saveSlowThing('x')); // same request again (e.g. Enter key) — dropped while in flight
    await p.waitForTimeout(1000);
    assert.strictEqual(slowCalls, 1, 'sent once');
    assert.deepStrictEqual(await p.$eval('#tSlow', b => [b.disabled, b.getAttribute('aria-busy')]), [false, null]);
    assert.strictEqual((await toast(p)).text, '✓ Saved successfully.');
  });
  t('background / timer calls (no click) never show a confirmation', async () => {
    await p.evaluate(() => showToast('quiet')); await p.waitForTimeout(1700);
    await p.evaluate(() => apsScriptRun.withSuccessHandler(() => {}).saveFakeThing('bg')); await p.waitForTimeout(400);
    assert.strictEqual((await toast(p)).text, 'quiet');
  });
  t('Tamil language → Tamil confirmation', async () => {
    await p.evaluate(() => { window.apsLang = { get: () => 'ta', set() {}, translate() {} }; });
    await p.click('#tOk'); await p.waitForTimeout(400);
    assert.strictEqual((await toast(p)).text, '✓ வெற்றிகரமாக சேமிக்கப்பட்டது.');
    await p.evaluate(() => { delete window.apsLang; });
  });
  const card = '[data-course-id="' + ID.EA + '"] .weekly-inline';
  t('Teacher "I’m Available" → Tamil thank-you with the teacher name and the class date', async () => {
    await p.waitForSelector(card + ' [data-avail-yes]');
    await p.click(card + ' [data-avail-yes]'); await p.waitForTimeout(500);
    const x = await toast(p);
    const c = A.data.courses.find(z => String(z.id) === String(ID.EA));
    const wk = G.getWeeklyPanelData(TK).weekId.slice(3); const off = { FRI: 0, SAT: 1, SUN: 2 }[(/\|\s*(FRI|SAT|SUN)/i.exec(c.name) || [, 'FRI'])[1].toUpperCase()];
    const d = new Date(Date.UTC(+wk.slice(0, 4), +wk.slice(5, 7) - 1, +wk.slice(8, 10) + off));
    const mon = ['ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆகஸ்ட்', 'செப்டம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்'][d.getUTCMonth()];
    assert.ok(x.ok && x.text.startsWith('நன்றி ' + A.data.name + ' ஆசிரியரே! 🙏'), x.text);
    assert.ok(x.text.includes(mon + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear() + ' அன்று நடைபெறும் வகுப்பை நடத்துவதற்கான உங்கள் இருப்பை உறுதிப்படுத்தியுள்ளீர்கள்.'), x.text);
    assert.ok(x.text.includes('மாணவர்களுக்காக உங்கள் நேரத்தையும் அர்ப்பணிப்பையும் வழங்கியதற்கு மிக்க நன்றி!'));
    assert.strictEqual(G.getWeeklyPanelData(TK).availability.find(r => String(r.courseId) === String(ID.EA)).status, 'confirmed', 'saved as before');
    await p.screenshot({ path: __dirname + '/r175_teacher_thanks.png' });
  });
  t('phone: the Tamil thank-you fits the screen', async () => {
    G.setTeacherAvailabilityStatus(TK, ID.EA, 'pending', '');
    const B = await open(TK, { width: 390, height: 760 }); await B.page.waitForSelector(card + ' [data-avail-yes]');
    await B.page.click(card + ' [data-avail-yes]'); await B.page.waitForTimeout(500);
    const box = await B.page.$eval('#toast', e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right }; });
    assert.ok(box.l >= 0 && box.r <= 390, JSON.stringify(box));
    assert.ok(await B.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await B.page.screenshot({ path: __dirname + '/r175_teacher_thanks_phone.png' });
    assert.deepStrictEqual(B.errors, []); await B.ctx.close();
  });
  t('binary settings are ON/OFF switches (role="switch", visible ON / OFF) and still save the same value', async () => {
    const r = await p.evaluate(() => {
      const host = document.createElement('div');
      host.innerHTML = '<label><input type="checkbox" class="aps-switch" role="switch" id="swA" checked> A</label><label><input type="checkbox" class="aps-switch" role="switch" data-no-state id="swB"> B is OFF</label>';
      document.body.appendChild(host);
      return new Promise(res => setTimeout(() => {
        const a = document.getElementById('swA'), cs = getComputedStyle(a);
        const before = a.nextElementSibling.textContent; a.click(); const after = a.nextElementSibling.textContent;
        res({ role: a.getAttribute('role'), app: cs.appearance || cs.webkitAppearance, w: cs.width, before, after, checked: a.checked, noState: !document.getElementById('swB').nextElementSibling || !document.getElementById('swB').nextElementSibling.classList.contains('aps-sw-state') });
      }, 100));
    });
    assert.deepStrictEqual(r, { role: 'switch', app: 'none', w: '36px', before: 'ON', after: 'OFF', checked: false, noState: true });
    const html = fs.readFileSync(__dirname + '/../Dashboard.html', 'utf8');
    for (const id of ['zsOn', 'zsMail', 'zmSearch', 'zmOther', 'userRoleActive', 'scSetCompleted', 'scfLate', 'mhgEnabled', 'taEmailsSwitch', 'amCfgEnabled'])
      assert.ok(new RegExp('<input type="checkbox" class="aps-switch" role="switch" (data-no-state )?id="' + id + '"').test(html), id);
    for (const a of ['data-zm="enabled"', 'data-tk-en=', 'data-tk-chain=', 'data-tk-notify=']) assert.ok(html.includes('class="aps-switch" role="switch" ' + a), a);
    for (const id of ['tccConfirm', 'gtrAck', 'examQpVConfirm', 'zhAll', 'examQpSelAll']) assert.ok(!new RegExp('aps-switch[^>]*id="' + id + '"').test(html), id + ' stays a checkbox (confirmation / selection)');
  });
  t('Test / action buttons stay normal buttons', async () => {
    const html = fs.readFileSync(__dirname + '/../Dashboard.html', 'utf8');
    assert.ok(/<button class="gtr-btn" type="button" id="ctaTestBtn" hidden>Send Test Summary Email<\/button>/.test(html));
    assert.ok(/<button class="gtr-btn" type="button" id="ctaRemTest">Send Test Reminder Email<\/button>/.test(html));
  });
  t('no JavaScript errors', async () => { assert.deepStrictEqual(A.errors, []); });
  let fails = 0;
  for (const [n, fn] of tests) { try { await fn(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + '\n   ' + String(e.stack || e).split('\n').slice(0, 4).join('\n   ')); } }
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL ' + tests.length + ' CONFIRMATION UX TESTS PASSED'); process.exit(fails ? 1 : 0);
})();
