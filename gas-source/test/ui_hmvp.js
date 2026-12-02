// Browser test: r144 Admin Control → Head Master & Vice Principal Access (node test/ui_hmvp.js)
const fs = require('fs'); const assert = require('assert');
const { chromium } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright');
const { build } = require('./gradingfixture');
const F = build({ props: { ADMIN_EMAILS: '["admin@aps.org"]' } }); const { env, tok, J, G } = F;
const sh0 = env.wb.insertSheet('__p'); const P = Object.getPrototypeOf(sh0);
P.clearContents = P.clearContents || function () { this.data = []; return this; }; P.autoResizeColumns = P.autoResizeColumns || function () { return this; }; delete env.wb.sheets.__p;
G.syncClassroomData();

(async () => {
  const browser = await chromium.launch();
  let passed = 0; const t = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };
  const html = fs.readFileSync(__dirname + '/../Dashboard.html', 'utf8').replace(/<\?!?=.*?\?>/gs, 'null');
  async function open(email, role, o) {
    o = o || {};
    const ctx = await browser.newContext({ viewport: o.vp || { width: 1366, height: 1000 } });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const token = tok(email, role);
    await page.exposeFunction('__gas', async (fn, args) => { try { const out = G[fn].apply(null, [token].concat(args)); return JSON.stringify({ ok: out === undefined ? null : J(out) }); } catch (e) { return JSON.stringify({ err: e.message }); } });
    await page.addInitScript(() => { function runner(s, f) { return new Proxy({}, { get(_, p) { if (p === 'withSuccessHandler') return h => runner(h, f); if (p === 'withFailureHandler') return h => runner(s, h); if (p === 'withUserObject') return () => runner(s, f);
      return (...args) => { window.__gas(p, args.slice(1)).then(r => { r = JSON.parse(r); if ('err' in r) { f && f(new Error(r.err)); } else { s && s(r.ok); } }); }; } }); }
      window.google = { script: { run: runner(null, null), history: {}, url: { getLocation(cb) { cb({ parameter: {}, parameters: {} }); } } } }; });
    await page.route('https://aps.test/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await page.goto('https://aps.test/', { waitUntil: 'load' });
    const data = J(G.getDashboardData(token));
    await page.evaluate(({ data, token }) => { apsSessionToken = token; currentUser = data; allCourses = data.courses;
      document.getElementById('apsGateOverlay').style.display = 'none'; renderViewerInfo(); render(); }, { data, token });
    await page.waitForTimeout(200);
    return { page, errors, data };
  }
  await t('admin: Admin Control → Head Master & Vice Principal Access — cards, default list, add VP with class scope, duplicate refused, deactivate with confirmation', async () => {
    const A = await open('admin@aps.org', 'admin'); const p = A.page;
    await p.click('#tabAdminControl'); await p.waitForSelector('#subTabHmVp', { state: 'visible' });
    await p.click('#subTabHmVp'); await p.waitForSelector('#hmvpView', { state: 'visible' });
    await p.waitForFunction(() => /No Head Master or Vice Principal yet/.test(document.getElementById('hmvpBody').textContent));
    assert.strictEqual(await p.isVisible('#hmvpDefaultsBtn'), true);
    await p.click('#hmvpDefaultsBtn'); await p.click('#hmvpConfirmYes');
    await p.waitForFunction(() => document.querySelectorAll('#hmvpBody tr').length === 14);
    assert.deepStrictEqual(await p.$$eval('#hmvpTiles .hmvp-tile b', b => b.map(x => x.textContent)), ['10', '4', '14']);
    assert.strictEqual(await p.isVisible('#hmvpDefaultsBtn'), false, 'nothing missing any more');
    assert.ok(/Malar Vice Principal[\s\S]*NILAI 6/.test(await p.textContent('#hmvpBody')));
    // add a VP: All Classes disables the single groups; a single group unticks All Classes
    await p.click('#hmvpAddBtn'); await p.selectOption('#hmvpRole', 'VP');
    await p.fill('#hmvpEmail', 'vp.test_aps9400@avvaiyarpadasalai.org'); await p.fill('#hmvpName', 'Test Vice Principal');
    await p.check('#hmvpScope input[value="ALL"]');
    assert.strictEqual(await p.$eval('#hmvpScope input[value="NILAI 7"]', i => i.disabled), true);
    await p.uncheck('#hmvpScope input[value="ALL"]'); await p.check('#hmvpScope input[value="NILAI 7"]'); await p.check('#hmvpScope input[value="NILAI 8"]');
    await p.screenshot({ path: __dirname + '/r144_hmvp_form.png' });
    await p.click('#hmvpSaveBtn'); await p.waitForFunction(() => document.querySelectorAll('#hmvpBody tr').length === 15);
    assert.ok(/Saved/.test(await p.textContent('#hmvpMsg')));
    assert.ok(/Test Vice Principal[\s\S]*NILAI 7, NILAI 8/.test(await p.textContent('#hmvpBody')));
    // duplicate (different letter case) → server message shown, nothing added
    await p.click('#hmvpAddBtn'); await p.fill('#hmvpEmail', 'HM.NILAI1_APS9010@avvaiyarpadasalai.org'); await p.fill('#hmvpName', 'Dup'); await p.check('#hmvpScope input[value="NILAI 1"]');
    await p.click('#hmvpSaveBtn'); await p.waitForFunction(() => /already has an HM\/VP assignment/.test(document.getElementById('hmvpMsg').textContent));
    assert.strictEqual(await p.$$eval('#hmvpBody tr', r => r.length), 15);
    // client-side checks before any call
    await p.fill('#hmvpEmail', 'someone@gmail.com'); await p.click('#hmvpSaveBtn'); assert.ok(/APS organization email/.test(await p.textContent('#hmvpMsg')));
    await p.click('#hmvpCancelBtn');
    // deactivate asks first; the record stays (INACTIVE)
    await p.click('#hmvpBody button[data-hmvp-id="HM-NILAI3"][data-hmvp-act="off"]');
    assert.ok(/Deactivate[\s\S]*hm\.nilai3_aps9012/.test(await p.textContent('#hmvpConfirm')));
    await p.screenshot({ path: __dirname + '/r144_hmvp_admin.png' });
    await p.click('#hmvpConfirmYes'); await p.waitForFunction(() => /Deactivated/.test(document.getElementById('hmvpMsg').textContent));
    assert.ok(/INACTIVE/.test(await p.$eval('#hmvpBody button[data-hmvp-id="HM-NILAI3"]', b => b.closest('tr').textContent)));
    assert.strictEqual(await p.$$eval('#hmvpTiles .hmvp-tile b', b => b[2].textContent), '14');
    await p.click('#hmvpHistory summary'); assert.ok(/DEACTIVATE_HM_VP/.test(await p.textContent('#hmvpHistoryBody')));
    await p.fill('#hmvpSearch', 'mugai'); assert.strictEqual(await p.$$eval('#hmvpBody tr', r => r.length), 1);
    assert.deepStrictEqual(A.errors, []);
  });
  await t('phone: the HM / VP table scrolls inside its card (no page-wide horizontal scroll)', async () => {
    const A = await open('admin@aps.org', 'admin', { vp: { width: 390, height: 844 } }); const p = A.page;
    await p.evaluate(() => switchView('hmVp')); await p.waitForFunction(() => document.querySelectorAll('#hmvpBody tr').length >= 14);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no horizontal page scroll');
    await p.screenshot({ path: __dirname + '/r144_hmvp_phone.png', fullPage: false });
  });
  await t('Head Master (Nilai 1) and Vice Principal: badge label, only their class groups; Admin Control never shown; a direct call is refused', async () => {
    const H = await open('hm.nilai1_aps9010@avvaiyarpadasalai.org', 'headmaster'); const p = H.page;
    assert.ok(/\(Head Master\)/.test(await p.textContent('#viewerBadgeText')), await p.textContent('#viewerBadgeText'));
    assert.ok(/class groups: NILAI 1/.test(await p.getAttribute('#viewerBadge', 'title')));
    assert.ok(H.data.courses.length > 0 && H.data.courses.every(c => G.extractNilaiFromCourseName_(c.name) === 'NILAI 1'));
    assert.strictEqual(await p.isVisible('#tabAdminControl'), false);
    const r = await p.evaluate(() => new Promise(res => google.script.run.withSuccessHandler(() => res('ok')).withFailureHandler(e => res(e.message)).getHmVpAssignments()));
    assert.ok(/^Unauthorized/.test(r), r);
    const V = await open('vp.arumbu_aps9003@avvaiyarpadasalai.org', 'headmaster');
    assert.ok(/\(Vice Principal\)/.test(await V.page.textContent('#viewerBadgeText')));
    assert.deepStrictEqual(Array.from(new Set(V.data.courses.map(c => G.extractNilaiFromCourseName_(c.name)))).sort(), ['MAZHALAI', 'NILAI 1']);
    assert.deepStrictEqual(H.errors.concat(V.errors), []);
  });
  await browser.close();
  console.log(passed + ' passed');
})().catch(e => { console.error('FAIL', e); process.exit(1); });
