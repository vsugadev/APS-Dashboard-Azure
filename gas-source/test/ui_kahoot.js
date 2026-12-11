// Browser test: r162 — 🎮 Kahoot Games tab (node test/ui_kahoot.js). Real Nilai PDFs + real pdf-lib for the import.
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const { chromium } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright');
const { makeContext } = require('./gasmock');
const J = x => JSON.parse(JSON.stringify(x));
const env = makeContext({ props: {} });
const PDF = n => Array.from(fs.readFileSync(__dirname + '/kahoot/' + n));
const files = { N1: { name: 'APS_AssignmentLink_Nilai1.pdf', bytes: PDF('APS_AssignmentLink_Nilai1.pdf') } };
const ID = { N1: '1SDUB-zv0BXRLQA16a69c7x_ZufkF8uo-' };
env.ctx.DriveApp = { getFileById: id => { if (id !== ID.N1) throw new Error('No item'); const f = files.N1; return { getName: () => f.name, getLastUpdated: () => new Date('2026-09-20T10:00:00Z'), getBlob: () => ({ getBytes: () => f.bytes.slice() }) }; } };
['Array', 'Object', 'String', 'Number', 'RegExp', 'Error', 'JSON', 'Math', 'parseInt', 'isFinite', 'encodeURIComponent'].forEach(k => delete env.ctx[k]);
vm.runInContext(fs.readFileSync(__dirname + '/../Code.gs', 'utf8') + '\n' + fs.readFileSync(__dirname + '/../PdfLib.gs', 'utf8'), env.ctx, { filename: 'Code.gs+PdfLib.gs' });
const G = env.ctx, DOM = '@avvaiyarpadasalai.org';
const cs = env.wb.insertSheet('Courses'); cs.data[0] = new Array(18).fill('h');
[{ id: 'C1', name: 'NILAI 1 - EA | FRI 6:30 - 8:00 PM EST | AY26-27', link: 'https://classroom.google.com/c/1', teachers: [{ name: 'Teacher One', email: 'tone_aps801' + DOM }],
  students: [{ name: 'Migali R', email: 'migali_aps3427' + DOM }, { name: 'Kavin S', email: 'kavin_aps213' + DOM }, { name: 'Nila P', email: 'nila_aps2356' + DOM }] }]
  .forEach((c, i) => { const row = new Array(18).fill(''); row[0] = c.id; row[17] = JSON.stringify(c); cs.data[i + 1] = row; });
const tok = (email, role) => { const k = 'tok_' + email; env.cache['aps_sess_' + k] = JSON.stringify({ email, role }); return k; };
const T = { admin: tok('info' + DOM, 'admin'), student: tok('migali_aps3427' + DOM, 'student'), teacher: tok('tone_aps801' + DOM, 'teacher') };
env.wb.insertSheet('KAHOOT_GAME_APS_DASHBOARD').data = [['NILAI', 'KAHOOT_LINK', 'GOOGLE_DRIVE_LINK'], ['NILAI 1', 'APS_AssignmentLink_Nilai1.pdf', 'https://drive.google.com/file/d/' + ID.N1 + '/view'], ['NILAI 3', 'APS_AssignmentLink_Nilai1.pdf', 'https://drive.google.com/file/d/' + ID.N1 + '/view']];
const seed = fs.readFileSync(__dirname + '/kahoot/KAHOOT_GAME_LESSON_NAMES.csv', 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/).map(l => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; });
env.wb.insertSheet('KAHOOT_GAME_LESSON_NAMES').data = [seed[0]].concat(seed.slice(1).filter(r => r[0] === 'NILAI 1').map(r => [r[0], Number(r[1]), Number(r[2]), r[3], r[4], r[5]]));
const acOn = () => { const sh = env.wb.insertSheet(G.AC_SHEET_); sh.data = [G.AC_HEADER_.slice(), ['student', 'kahootGames', 'Kahoot Games', 'TRUE', '', 'info' + DOM]]; delete env.cache[G.AC_CACHE_KEY_]; };
(async () => {
  await G.importKahootGames(T.admin, {}); acOn();
  // two earlier attempts for Migali (lesson 1 on two days, lesson 2 once) so the stars show
  env.wb.sheets.KAHOOT_ATTEMPTS = undefined;
  const at = env.wb.insertSheet('KAHOOT_ATTEMPTS'); at.data = [G.KG_ATTEMPT_HEADER_.slice(),
    ['2026-12-04 19:00:00', '2026-12-04', 'migali_aps3427' + DOM, 'APS3427', 'NILAI 1', 'NILAI 1 - EA', 'NILAI 1|1', 'நிலை 1 : பாடம் 1 : உறவுகள்', 1, 1, 'DASHBOARD'],
    ['2026-12-06 10:00:00', '2026-12-06', 'migali_aps3427' + DOM, 'APS3427', 'NILAI 1', 'NILAI 1 - EA', 'NILAI 1|1', 'நிலை 1 : பாடம் 1 : உறவுகள்', 2, 2, 'DASHBOARD'],
    ['2026-12-06 10:20:00', '2026-12-06', 'migali_aps3427' + DOM, 'APS3427', 'NILAI 1', 'NILAI 1 - EA', 'NILAI 1|2', 'நிலை 1 : பாடம் 2 : காய்கறித் தோட்டம்', 1, 1, 'DASHBOARD']];
  const browser = await chromium.launch();
  const html = fs.readFileSync(__dirname + '/../Dashboard.html', 'utf8').replace(/<\?!?=.*?\?>/gs, 'null');
  const calls = []; let passed = 0, slowNilai = '', slowFn = ''; const t = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };
  async function open(token, vp) {
    const ctx = await browser.newContext({ viewport: vp || { width: 1366, height: 1000 }, deviceScaleFactor: 2 }); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.route(/^https:\/\/(?!aps\.test\/).*/, r => r.abort());
    await page.exposeFunction('__gas', async (fn, args) => { calls.push(fn); if (fn === 'getKahootGames' && slowNilai && args[1] && args[1].nilai === slowNilai) await new Promise(r => setTimeout(r, 1200)); if (slowFn && fn === slowFn) await new Promise(r => setTimeout(r, 900)); try { const out = G[fn].apply(null, args); return JSON.stringify({ ok: out === undefined ? null : J(out) }); } catch (e) { return JSON.stringify({ err: e.message }); } });
    await page.addInitScript(() => { function runner(s, f) { return new Proxy({}, { get(_, p) { if (p === 'withSuccessHandler') return h => runner(h, f); if (p === 'withFailureHandler') return h => runner(s, h); if (p === 'withUserObject') return () => runner(s, f);
      return (...args) => { window.__gas(p, args).then(r => { r = JSON.parse(r); if ('err' in r) { f && f(new Error(r.err)); } else { s && s(r.ok); } }); }; } }); }
      window.google = { script: { run: runner(null, null), history: {}, url: { getLocation(cb) { cb({ parameter: {}, parameters: {} }); } } } };
      window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
    await page.route('https://aps.test/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await page.goto('https://aps.test/', { waitUntil: 'load' });
    const data = J(G.getDashboardData(token));
    await page.evaluate(({ data, token }) => { apsSessionToken = token; currentUser = data; allCourses = data.courses;
      document.getElementById('apsGateOverlay').style.display = 'none'; renderViewerInfo(); render(); updateClassChangeTabVisibility(); apsApplyTabAccess_(); updateMeetPreviewTabVisibility(); }, { data, token });
    await page.waitForTimeout(250);
    return { page, errors, ctx };
  }
  const clean = p => p.evaluate(() => { document.querySelectorAll('.aps-tip,#apsTooltip').forEach(e => e.style.display = 'none'); document.activeElement && document.activeElement.blur(); });
  const out = (n) => __dirname + '/r162_' + n + '.png';
  await t('Student: tab visible (colourful), lessons from the PDF in order with names, stars, Kahoot name = APS ID', async () => {
    const S = await open(T.student), p = S.page;
    assert.strictEqual(await p.isVisible('#tabKahoot'), true);
    await clean(p); await p.locator('.view-tabs, #tabKahoot').first().screenshot({ path: out('tab') }).catch(() => {});
    await p.click('#tabKahoot'); await p.waitForSelector('.kg-card');
    const cards = await p.$$eval('.kg-card', c => c.map(x => x.querySelector('.kg-ttl').textContent));
    assert.strictEqual(cards.length, 21); assert.strictEqual(cards[1], 'காய்கறித் தோட்டம்'); assert.deepStrictEqual([cards[6], cards[7]], ['வாகனங்கள் - 1', 'வாகனங்கள் - 2']);
    assert.ok((await p.textContent('.kg-hero')).includes('APS3427'));
    assert.ok((await p.textContent('.kg-sum')).includes('2 / 21'));
    await clean(p); await p.screenshot({ path: out('student_laptop') });
    // overlay → Continue opens the exact PDF link in a new tab; the attempt is recorded and the card updates
    await p.click('.kg-card[data-kg-key="NILAI 1|2"]'); await p.waitForSelector('#kgModal.open');
    assert.strictEqual(await p.textContent('#kgNick'), 'APS3427_2', 'r165: APSID_<attempt no.> — lesson 2 was played once'); assert.match(await p.textContent('#kgNickBox'), /attempt 2/);
    await p.click('#kgBump'); assert.strictEqual(await p.textContent('#kgNick'), 'APS3427_3', '"Nickname already taken" → the next name'); assert.match(await p.textContent('#kgModalTitle'), /காய்கறித் தோட்டம்/);
    await clean(p); await p.screenshot({ path: out('overlay_laptop') });
    await p.click('#kgGo'); await p.waitForFunction(() => window.__opened.length === 1);
    assert.strictEqual(await p.evaluate(() => window.__opened[0]), 'https://kahoot.it/challenge/004520405?challenge-id=6aae1113-5edf-40db-9315-aa99aca4e446_1730141149465');
    await p.waitForFunction(() => /Played 2×/.test(document.querySelector('.kg-card[data-kg-key="NILAI 1|2"]').textContent));
    assert.ok(calls.includes('recordKahootAttempt'));
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('Student on a phone: two cards a row, overlay fits, no side scroll', async () => {
    const S = await open(T.student, { width: 390, height: 844 }), p = S.page;
    await p.click('#tabKahoot'); await p.waitForSelector('.kg-card');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no side scroll');
    await clean(p); await p.screenshot({ path: out('student_phone') });
    await p.evaluate(() => document.querySelector('.kg-grid').scrollIntoView()); await p.waitForTimeout(150); await p.screenshot({ path: out('student_phone_cards') });
    await p.click('.kg-card[data-kg-key="NILAI 1|9"]'); await p.waitForSelector('#kgModal.open'); await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => document.querySelector('#kgModal .modal').getBoundingClientRect().width <= window.innerWidth));
    await clean(p); await p.screenshot({ path: out('overlay_phone') });
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('Teacher: preview + class progress (stars per student per lesson); preview attempts are not recorded', async () => {
    const S = await open(T.teacher), p = S.page;
    await p.click('#tabKahoot'); await p.waitForSelector('#kgProgSec .kg-prog');
    const rowsTxt = await p.textContent('#kgProgSec .kg-prog'); assert.ok(/APS3427/.test(rowsTxt) && /APS2356/.test(rowsTxt));
    await clean(p); await p.screenshot({ path: out('teacher_laptop'), fullPage: true });
    const n = J(G.getKahootGames(T.student, {})).lessons[0].attempts;
    await p.click('.kg-card[data-kg-key="NILAI 1|1"]'); await p.waitForSelector('#kgModal.open'); assert.ok(!(await p.isVisible('#kgNickBox')));
    await p.click('#kgGo'); await p.waitForTimeout(300); assert.strictEqual(J(G.getKahootGames(T.student, {})).lessons[0].attempts, n);
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('Admin: import status table + Re-import button', async () => {
    const S = await open(T.admin), p = S.page;
    await p.click('#tabKahoot'); await p.waitForSelector('#kgImportBtn');
    assert.match(await p.textContent('#kgBody'), /Ready|Names to fill/);
    await clean(p); await p.locator('#kgImportBtn').scrollIntoViewIfNeeded(); await p.screenshot({ path: out('admin_import') });
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('r162 fix: switching Nilai quickly shows the Nilai picked last (a slower, older answer is ignored); import time in APS time', async () => {
    const S = await open(T.admin), p = S.page;
    await p.click('#tabKahoot'); await p.waitForSelector('.kg-card');
    assert.ok(!/GMT|Coordinated Universal Time/.test(await p.textContent('#kgBody')), 'no raw UTC date');
    slowNilai = 'NILAI 3';
    await p.selectOption('#kgNilai', 'NILAI 3'); await p.waitForTimeout(100);
    await p.selectOption('#kgNilai', 'NILAI 1');
    await p.waitForTimeout(1800); // the slow NILAI 3 answer has arrived by now
    assert.strictEqual(await p.$eval('#kgNilai', s => s.value), 'NILAI 1');
    assert.match(await p.textContent('.kg-hero'), /நிலை 1/);
    assert.match(await p.textContent('.kg-card[data-kg-key="NILAI 1|2"]'), /நிலை 1 : பாடம் 2/);
    await p.click('.kg-card[data-kg-key="NILAI 1|2"]'); await p.waitForSelector('#kgModal.open');
    assert.match(await p.textContent('#kgModalSub'), /நிலை 1 : பாடம் 2/);
    slowNilai = ''; assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('r162 fix: lessons without a name still get different pictures', async () => {
    const sh = env.wb.getSheetByName('KAHOOT_GAME_LESSONS'), col = G.KG_LESSON_HEADER_.indexOf('Lesson_Name');
    sh.data.slice(1).forEach(x => { if (x[1] === 'NILAI 3') x[col] = ''; }); env.ctx.CacheService.getScriptCache().remove('kg_lessons_v1');
    const S = await open(T.admin), p = S.page;
    await p.click('#tabKahoot'); await p.waitForSelector('.kg-card'); await p.selectOption('#kgNilai', 'NILAI 3');
    await p.waitForFunction(() => /நிலை 3/.test(document.querySelector('.kg-hero').textContent));
    const pics = await p.$$eval('.kg-card svg', a => a.slice(0, 6).map(x => x.innerHTML));
    assert.ok(new Set(pics).size >= 5, 'pictures differ');
    await clean(p); await p.screenshot({ path: out('noname_pictures') });
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('r164: search in Tamil / English / Tanglish, only the student\'s own Nilai; "No Kahoot lessons found."', async () => {
    const S = await open(T.student), p = S.page;
    await p.click('#tabKahoot'); await p.waitForSelector('.kg-card');
    const first = async q => { await p.fill('#kgSearch', q); await p.waitForTimeout(350); return p.$$eval('.kg-card', c => c.map(x => x.getAttribute('data-kg-key'))); };
    for (const q of ['vegetable garden', 'kaaykari thottam', 'காய்கறி', 'Vegetable   GARDEN!']) assert.strictEqual((await first(q))[0], 'NILAI 1|2', q);
    assert.deepStrictEqual((await first('vehicles')).slice(0, 2), ['NILAI 1|7', 'NILAI 1|8']);
    assert.strictEqual((await first('colours'))[0], 'NILAI 1|10');
    await clean(p); await p.locator('.kg-grid').screenshot({ path: out('search_colours') });
    assert.deepStrictEqual(await first('veedu enge'), [], 'a Nilai 2 lesson is never searched for a Nilai 1 student');
    assert.match(await p.textContent('#kgGrid'), /No Kahoot lessons found\./);
    await p.fill('#kgSearch', ''); await p.waitForTimeout(300); assert.strictEqual((await p.$$('.kg-card')).length, 21);
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('r164: Report Kahoot Game Problem — link in the pop-up, form with server context, chips, validation, Submitting…, ticket, success', async () => {
    const S = await open(T.student), p = S.page;
    await p.click('#tabKahoot'); await p.waitForSelector('.kg-card');
    await p.click('.kg-card[data-kg-key="NILAI 1|2"]'); await p.waitForSelector('#kgModal.open');
    assert.match(await p.textContent('#kgRepLink'), /Game not working\?/);
    await clean(p); await p.locator('#kgModal .modal').screenshot({ path: out('overlay_report_link') });
    await p.click('#kgRepLink'); await p.waitForSelector('#kgRepModal.open');
    assert.ok(!(await p.isVisible('#kgModal.open')), 'the play pop-up closes');
    const ctx = await p.textContent('#kgRepCtx'); assert.ok(/நிலை 1/.test(ctx) && /பாடம் 2/.test(ctx) && /APS3427/.test(ctx) && /migali_aps3427@/.test(ctx), ctx);
    assert.strictEqual(await p.textContent('#kgRepTitle'), 'காய்கறித் தோட்டம்');
    await p.click('#kgRepSubmit'); assert.match(await p.textContent('#kgRepErr'), /Please describe the Kahoot Game problem/);
    await p.click('.kg-rchip[data-kg-reason="Challenge has ended"]'); assert.strictEqual(await p.inputValue('#kgRepText'), 'Challenge has ended.');
    await p.click('.kg-rchip[data-kg-reason="The link does not open"]'); assert.strictEqual(await p.inputValue('#kgRepText'), 'The link does not open.', 'a chip replaces the text another chip wrote');
    await p.fill('#kgRepText', 'The link does not open. It says the challenge is closed.');
    await clean(p); await p.locator('#kgRepModal .modal').screenshot({ path: out('report_form') });
    const n0 = (env.wb.getSheetByName('APS_TICKETS') || { data: [] }).data.length;
    slowFn = 'reportKahootProblem';
    await p.click('#kgRepSubmit');
    assert.strictEqual(await p.textContent('#kgRepSubmit'), 'Submitting…'); assert.strictEqual(await p.$eval('#kgRepSubmit', b => b.disabled), true);
    await p.click('#kgRepSubmit', { force: true }).catch(() => {}); // a second click does nothing
    await p.waitForFunction(() => !document.querySelector('#kgRepModal').classList.contains('open'), null, { timeout: 8000 });
    slowFn = '';
    assert.match(await p.textContent('#toast'), /Kahoot Game Problem Reported Successfully/);
    const tk = env.wb.getSheetByName('APS_TICKETS').data; assert.strictEqual(tk.length, n0 + (n0 ? 1 : 2), 'one ticket, not two');
    assert.match(String(tk[tk.length - 1][tk[0].indexOf('Description')]), /It says the challenge is closed\./);
    assert.strictEqual(calls.filter(c => c === 'reportKahootProblem').length, 1);
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('r164: a failed report says so (no technical text) and keeps the form', async () => {
    const S = await open(T.student), p = S.page, orig = G.reportKahootProblem;
    G.reportKahootProblem = () => { throw new Error('Service invoked too many times: gmail'); };
    try {
      await p.click('#tabKahoot'); await p.waitForSelector('.kg-card');
      await p.click('.kg-card[data-kg-key="NILAI 1|3"]'); await p.waitForSelector('#kgModal.open'); await p.click('#kgRepLink');
      await p.fill('#kgRepText', 'The game is not loading at all.'); await p.click('#kgRepSubmit');
      await p.waitForFunction(() => /could not submit your report/.test(document.querySelector('#kgRepErr').textContent));
      assert.ok(!/gmail|Service/.test(await p.textContent('#kgRepErr'))); assert.ok(await p.isVisible('#kgRepModal.open'));
      assert.strictEqual(await p.textContent('#kgRepSubmit'), 'Submit Report'); assert.strictEqual(await p.$eval('#kgRepSubmit', b => b.disabled), false);
      assert.ok(!/Reported Successfully/.test(await p.textContent('#toast')));
    } finally { G.reportKahootProblem = orig; }
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('r164: back from Kahoot → "Did it open and play?" — No opens the report for that lesson; phone layout', async () => {
    const S = await open(T.student, { width: 390, height: 844 }), p = S.page;
    await p.click('#tabKahoot'); await p.waitForSelector('.kg-card');
    await p.click('.kg-card[data-kg-key="NILAI 1|5"]'); await p.waitForSelector('#kgModal.open'); await p.click('#kgGo');
    await p.waitForTimeout(400);
    await p.evaluate(() => { kg.pending.at -= 60000; document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForSelector('#kgBack.open');
    assert.match(await p.textContent('#kgBackQ'), /நண்பர்களுடன் ஒரு விளையாட்டு/);
    await p.waitForTimeout(350); await clean(p); await p.screenshot({ path: out('back_prompt_phone') });
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); assert.ok(await p.isVisible('#kgBack.open'), 'asked once');
    await p.click('#kgBackNo'); await p.waitForSelector('#kgRepModal.open');
    assert.match(await p.textContent('#kgRepTitle'), /நண்பர்களுடன் ஒரு விளையாட்டு/);
    assert.ok(await p.evaluate(() => document.querySelector('#kgRepModal .modal').getBoundingClientRect().width <= window.innerWidth));
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await clean(p); await p.screenshot({ path: out('report_form_phone') });
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('r164: Kahoot Games is on for students by default (no Access Control row)', async () => {
    env.wb.getSheetByName(G.AC_SHEET_).data = [G.AC_HEADER_.slice()]; delete env.cache[G.AC_CACHE_KEY_];
    const S = await open(T.student), p = S.page;
    assert.strictEqual(await p.isVisible('#tabKahoot'), true);
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('r165: student — 📈 My progress: every lesson with stars, times played, days, first / last date', async () => {
    const S = await open(T.student), p = S.page;
    await p.click('#tabKahoot'); await p.waitForSelector('.kg-mypbtn');
    await p.click('.kg-mypbtn'); await p.waitForSelector('#kgProgModal.open'); await p.waitForSelector('#kgProgBody table');
    assert.match(await p.textContent('#kgProgTitle'), /My Kahoot progress/); assert.match(await p.textContent('#kgProgSub'), /APS3427 · NILAI 1 - EA/);
    assert.strictEqual((await p.$$('#kgProgBody tbody tr')).length, 21);
    const r1 = await p.textContent('#kgProgBody tbody tr:first-child'); assert.ok(/உறவுகள்/.test(r1) && /★★/.test(r1) && /12\/04\/2026/.test(r1), r1);
    assert.ok(!(await p.$('#kgOvSec')), 'no class overview for students');
    await clean(p); await p.locator('#kgProgModal .modal').screenshot({ path: out('my_progress') });
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('r165: teacher — class overview (own classes) → class → tap a student → that student\'s progress; phone', async () => {
    const S = await open(T.teacher, { width: 390, height: 844 }), p = S.page;
    await p.click('#tabKahoot'); await p.waitForSelector('#kgOverview table');
    assert.match(await p.textContent('#kgOverview'), /The classes you teach or support · 1 class/);
    assert.strictEqual((await p.$$('#kgOverview tbody tr')).length, 1);
    await clean(p); await p.locator('#kgOvSec').screenshot({ path: out('overview_teacher_phone') });
    await p.click('#kgOverview [data-kg-cls]'); await p.waitForTimeout(600); await p.waitForSelector('.kg-plink');
    await p.click('.kg-plink >> text=Nila P'); await p.waitForSelector('#kgProgModal.open'); await p.waitForSelector('#kgProgBody table');
    assert.match(await p.textContent('#kgProgTitle'), /Nila P/); assert.match(await p.textContent('#kgProgSub'), /APS2356/);
    assert.ok(await p.evaluate(() => document.querySelector('#kgProgModal .modal').getBoundingClientRect().width <= window.innerWidth));
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await clean(p); await p.screenshot({ path: out('student_progress_phone') });
    assert.deepStrictEqual(S.errors, []); await S.ctx.close();
  });
  await t('r165: BOD — every class in the overview; Admin too', async () => {
    for (const [tk, label] of [[tok('bod_aps9001' + DOM, 'vcfo_amchsts_bod'), 'BOD'], [T.admin, 'Admin']]) {
      const S = await open(tk), p = S.page;
      await p.click('#tabKahoot'); await p.waitForSelector('#kgOverview table');
      assert.match(await p.textContent('#kgOverview'), /Every class in APS/, label);
      if (label === 'BOD') { await clean(p); await p.locator('#kgOvSec').screenshot({ path: out('overview_bod') }); }
      assert.deepStrictEqual(S.errors, []); await S.ctx.close();
    }
  });
  await browser.close();
  console.log('ALL ' + passed + ' KAHOOT GAMES UI TESTS PASSED');
})().catch(e => { console.error('FAIL', e); process.exit(1); });
