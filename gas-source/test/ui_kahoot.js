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
  const calls = []; let passed = 0, slowNilai = ''; const t = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };
  async function open(token, vp) {
    const ctx = await browser.newContext({ viewport: vp || { width: 1366, height: 1000 }, deviceScaleFactor: 2 }); const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.route(/^https:\/\/(?!aps\.test\/).*/, r => r.abort());
    await page.exposeFunction('__gas', async (fn, args) => { calls.push(fn); if (fn === 'getKahootGames' && slowNilai && args[1] && args[1].nilai === slowNilai) await new Promise(r => setTimeout(r, 1200)); try { const out = G[fn].apply(null, args); return JSON.stringify({ ok: out === undefined ? null : J(out) }); } catch (e) { return JSON.stringify({ err: e.message }); } });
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
    assert.strictEqual(await p.textContent('#kgNick'), 'APS3427'); assert.match(await p.textContent('#kgModalTitle'), /காய்கறித் தோட்டம்/);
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
    await p.click('#tabKahoot'); await p.waitForSelector('.kg-prog');
    const rowsTxt = await p.textContent('.kg-prog'); assert.ok(/APS3427/.test(rowsTxt) && /APS2356/.test(rowsTxt));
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
  await browser.close();
  console.log('ALL ' + passed + ' KAHOOT GAMES UI TESTS PASSED');
})().catch(e => { console.error('FAIL', e); process.exit(1); });
