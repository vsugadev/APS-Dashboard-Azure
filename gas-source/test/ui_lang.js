// v0.57.0 — Tamil / English switch (Azure page, LANG_TOGGLE=on): real Dashboard.html + public/aps-lang.js + public/i18n/ta.json (node test/ui_lang.js)
const fs = require('fs'); const vm = require('vm'); const path = require('path'); const assert = require('assert');
const { chromium } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright');
const { build } = require('./gradingfixture');
const PUB = path.join(__dirname, '..', '..', 'public');
const F = build({ props: {} }); const { env, cls } = F, G = F.G;
const J = x => JSON.parse(JSON.stringify(x));
{ const sh0 = env.wb.insertSheet('__p'); const P0 = Object.getPrototypeOf(sh0); P0.clearContents = P0.clearContents || function () { this.data = []; return this; }; P0.autoResizeColumns = P0.autoResizeColumns || function () { return this; }; delete env.wb.sheets.__p; }
G.syncClassroomData();
const TA = 'teachera_aps101@avvaiyarpadasalai.org';
(async () => {
  const browser = await chromium.launch(); let passed = 0;
  const t = async (name, fn) => { await fn(); passed++; console.log('PASS', name); };
  const html = fs.readFileSync(__dirname + '/../Dashboard.html', 'utf8').replace(/<\?!?=.*?\?>/gs, 'null').replace(/<head>/i, '<head><script src="/aps-lang.js" defer></script>');
  async function open(email, role, vp, storage) {
    const ctx = await browser.newContext({ viewport: vp || { width: 1366, height: 900 } });
    if (storage) await ctx.addInitScript(s => { try { localStorage.setItem('aps_lang', s); } catch (e) { /* */ } }, storage);
    const p = await ctx.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.route(/^https:\/\/(?!aps\.test\/).*/, r => r.abort());
    const token = F.tok(email, role);
    await p.exposeFunction('__gas', async (fn, args) => { try { const out = G[fn].apply(null, args); return JSON.stringify({ ok: out === undefined ? null : J(out) }); } catch (e) { return JSON.stringify({ err: e.message }); } });
    await p.addInitScript(() => { function runner(s, f) { return new Proxy({}, { get(_, k) { if (k === 'withSuccessHandler') return h => runner(h, f); if (k === 'withFailureHandler') return h => runner(s, h); if (k === 'withUserObject') return () => runner(s, f);
      return (...a) => { window.__gas(k, a).then(r => { r = JSON.parse(r); if ('err' in r) { f && f(new Error(r.err)); } else { s && s(r.ok); } }); }; } }); }
      window.google = { script: { run: runner(null, null), history: {}, url: { getLocation(cb) { cb({ parameter: {}, parameters: {} }); } } } }; });
    await p.route('https://aps.test/aps-lang.js', r => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(PUB, 'aps-lang.js'), 'utf8') }));
    await p.route('https://aps.test/i18n/ta.json', r => r.fulfill({ contentType: 'application/json', body: fs.readFileSync(path.join(PUB, 'i18n', 'ta.json'), 'utf8') }));
    await p.route('https://aps.test/', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await p.goto('https://aps.test/', { waitUntil: 'load' }); await p.waitForTimeout(300);
    const data = J(G.getDashboardData(token));
    await p.evaluate(({ data, token }) => { apsSessionToken = token; currentUser = data; allCourses = data.courses;
      document.getElementById('apsGateOverlay').style.display = 'none'; const so = document.getElementById('apsSignOutBtn'); if (so) so.style.display = '';
      renderViewerInfo(); render(); }, { data, token });
    await p.waitForTimeout(1800); // the switch moves next to Sign Out
    return { p, errors, ctx };
  }
  const shot = (p, n) => p.screenshot({ path: __dirname + '/lang_' + n + '.png' });
  await t('switch next to Sign Out; Tamil swaps labels only (names / class names / APS IDs untouched); English puts every text back', async () => {
    const { p, errors, ctx } = await open(TA, 'teacher');
    assert.ok(await p.isVisible('.aps-lang-sw'), 'switch shown');
    assert.strictEqual(await p.evaluate(() => document.querySelector('.aps-lang-sw').nextElementSibling && document.querySelector('.aps-lang-sw').nextElementSibling.id), 'apsSignOutBtn');
    const text = async () => { await p.mouse.move(1, 1); await p.waitForTimeout(150); return p.evaluate(() => { document.querySelectorAll('#apsTooltip,.aps-tip').forEach(e => e.remove()); return document.body.innerText; }); };
    const before = await text();
    const t0 = Date.now(); await p.click('.aps-lang-sw button[data-l="ta"]'); await p.waitForFunction(() => document.documentElement.classList.contains('aps-ta')); await p.waitForTimeout(200);
    const tamil = await p.evaluate(() => document.body.innerText);
    assert.ok(/வகுப்புகள்/.test(tamil), 'Classes tab in Tamil');
    // v0.57.10: the dashboard title (with its role suffix) in the Admin-approved Tamil wording
    const ttl = await p.textContent('#dashboardTitle');
    assert.ok(ttl.startsWith('ஔவையார் பாடசாலை தமிழ் மெய்நிகர் பள்ளி — வகுப்பறை முகப்புப்பலகை'), ttl);
    assert.ok(!/Classroom Dashboard/.test(ttl), ttl); assert.ok(/வெளியேறு/.test(tamil) || /வெளியேற/.test(tamil), 'Sign Out in Tamil');
    assert.ok(tamil.includes('NILAI 3 - EF') && tamil.includes('Teacher A'), 'class names and people names unchanged');
    assert.ok(tamil.includes('APS101') || !before.includes('APS101'), 'APS ID unchanged');
    assert.strictEqual(await p.getAttribute('html', 'lang'), 'ta');
    await shot(p, 'teacher_tamil'); console.log('   switched in ' + (Date.now() - t0) + ' ms');
    await p.click('.aps-lang-sw button[data-l="en"]'); await p.waitForTimeout(200);
    assert.strictEqual(await text(), before, 'English is exactly as before');
    assert.deepStrictEqual(errors, []); await ctx.close();
  });
  await t('text that loads later is translated too (open a tab after switching); the choice is remembered in this browser', async () => {
    const { p, errors, ctx } = await open(TA, 'teacher', null, 'ta');
    await p.waitForFunction(() => document.documentElement.classList.contains('aps-ta'));
    // a part of the page that appears AFTER switching (as screens / cards load)
    await p.evaluate(() => { const d = document.createElement('div'); d.id = 'late'; d.innerHTML = '<button title="Search">Search</button> <span>🔍 Classes</span> <b>Teacher A</b>'; document.body.appendChild(d); });
    await p.waitForTimeout(300);
    assert.strictEqual(await p.evaluate(() => document.querySelector('#late button').textContent), 'தேடு');
    assert.strictEqual(await p.evaluate(() => { const b = document.querySelector('#late button'); return b.title || b.getAttribute('data-tooltip'); }), 'தேடு', 'tooltip translated');
    assert.strictEqual(await p.evaluate(() => document.querySelector('#late span').textContent), '🔍 வகுப்புகள்', 'emoji kept in front');
    assert.strictEqual(await p.evaluate(() => document.querySelector('#late b').textContent), 'Teacher A', 'a name is never translated');
    assert.strictEqual(await p.evaluate(() => localStorage.getItem('aps_lang')), 'ta');
    assert.deepStrictEqual(errors, []); await ctx.close();
  });
  await t('sign-in page (no Sign Out yet): a small floating switch; phone: no side scroll in Tamil', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage();
    await p.route(/^https:\/\/(?!aps\.test\/).*/, r => r.abort());
    await p.route('https://aps.test/aps-lang.js', r => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(PUB, 'aps-lang.js'), 'utf8') }));
    await p.route('https://aps.test/i18n/ta.json', r => r.fulfill({ contentType: 'application/json', body: fs.readFileSync(path.join(PUB, 'i18n', 'ta.json'), 'utf8') }));
    await p.route('https://aps.test/', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await p.addInitScript(() => { window.google = { script: { run: new Proxy({}, { get: () => () => ({}) }), url: { getLocation(cb) { cb({ parameter: {} }); } } } }; });
    await p.goto('https://aps.test/', { waitUntil: 'load' }); await p.waitForTimeout(500);
    assert.ok(await p.evaluate(() => document.querySelector('.aps-lang-sw.float') !== null), 'floating switch on the sign-in page');
    await p.click('.aps-lang-sw button[data-l="ta"]'); await p.waitForTimeout(400);
    assert.match(await p.evaluate(() => document.body.innerText), /உள்நுழை/);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no side scroll');
    await shot(p, 'signin_phone_tamil'); await ctx.close();
  });
  await t('teacher on a phone in Tamil: tabs wrap, no side scroll', async () => {
    const { p, errors, ctx } = await open(TA, 'teacher', { width: 390, height: 844 }, 'ta');
    await p.waitForFunction(() => document.documentElement.classList.contains('aps-ta')); await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no side scroll');
    await shot(p, 'teacher_phone_tamil');
    assert.deepStrictEqual(errors, []); await ctx.close();
  });
  await browser.close();
  console.log('ALL ' + passed + ' LANGUAGE SWITCH UI TESTS PASSED');
})().catch(e => { console.error('FAIL', e); process.exit(1); });
