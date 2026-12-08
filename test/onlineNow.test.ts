/** v0.54.0 — "online now" by role (Admin / Super Admin only) + the merged header script. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { onlineFrom, OnlineTrend, ROLE_ORDER } from '../src/api/endpoints/onlineNow';
import { buildRegistry } from '../src/server';
import { FixtureLiveSource } from '../src/live/liveSource';
import { testContext, testConfig } from './helpers';

const D = '@avvaiyarpadasalai.org';
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

test('counts by role from the presence map: seen in the last 5 min only; every role listed (0 too); names and minutes', () => {
  const now = Date.parse('2026-12-11T00:42:00Z'), at = (m: number) => new Date(now - m * 60_000).toISOString();
  const P = { 'a@x': { lastSeen: at(1) }, 'b@x': { lastSeen: at(4) }, 'c@x': { lastSeen: at(9) }, 'd@x': { lastSeen: at(0) }, 'e@x': { lastSeen: 'junk' }, 'f@x': { lastSeen: at(2) } };
  const R: Record<string, { bucket: string; name: string }> = { 'a@x': { bucket: 'student', name: 'Arun' }, 'b@x': { bucket: 'hm', name: 'Karunambikai' }, 'c@x': { bucket: 'teacher', name: 'Old' }, 'd@x': { bucket: 'admin', name: 'Info' }, 'f@x': { bucket: 'weird', name: 'X' } };
  const r = onlineFrom(P, now, (e) => R[e] || { bucket: 'other', name: e });
  assert.equal(r.total, 4, 'c seen 9 min ago, e unreadable');
  assert.deepEqual(r.roles.map((x) => x.key), [...ROLE_ORDER]); assert.equal(r.counts.student, 1); assert.equal(r.counts.hm, 1); assert.equal(r.counts.admin, 1); assert.equal(r.counts.other, 1); assert.equal(r.counts.teacher, 0);
  assert.deepEqual(r.people.map((p) => p.name), ['Info', 'Karunambikai', 'Arun', 'X'], 'leaders first');
  assert.equal(r.people[0].role, 'Admin'); assert.equal(r.people[1].role, 'Head Master (HM)');
  const t = new OnlineTrend(); t.add(0, 3); t.add(30_000, 5); t.add(70_000, 4); t.add(70_000 + 61 * 60_000, 2);
  assert.deepEqual(t.samples.map((s) => s.n), [2], 'kept 60 minutes'); const t2 = new OnlineTrend(); t2.add(0, 3); t2.add(30_000, 5); t2.add(70_000, 4);
  assert.deepEqual(t2.samples.map((s) => s.n), [5, 4], 'one sample a minute (the highest)'); assert.equal(t2.peak()!.n, 5);
});

test('endpoint: Admin / Super Admin get counts by role (HM / VP / BOD / teacher / student from the Dashboard rules); everyone else and the switch off → allowed:false, no numbers', async () => {
  const cfg = testConfig({ onlineNow: true } as any), ctx = testContext({ cfg }); const reg = buildRegistry();
  ctx.live = new FixtureLiveSource({ script: { presenceMap: JSON.stringify({ ['admin' + D]: { lastSeen: ago(30_000) }, ['hm' + D]: { lastSeen: ago(60_000) }, ['bod@amchats.org']: { lastSeen: ago(10_000) },
    ['priya_aps8001' + D]: { lastSeen: ago(90_000) }, ['meena_aps5555' + D]: { lastSeen: ago(20_000) }, ['arun_aps5556' + D]: { lastSeen: ago(15 * 60_000) } }) }, user: {} });
  const tok = (e: string, role: string) => ctx.sessions.create({ email: e, role });
  const r: any = (await reg.call(ctx, 'getOnlineNow', [await tok('admin' + D, 'admin')]) as any).ok;
  assert.equal(r.allowed, true); assert.equal(r.total, 5, 'Arun last seen 15 min ago');
  assert.deepEqual([r.counts.admin, r.counts.hm, r.counts.bod, r.counts.teacher, r.counts.student], [1, 1, 1, 1, 1]);
  assert.ok(r.people.every((p: any) => !('email' in p)), 'no e-mail addresses'); assert.ok(Array.isArray(r.trend) && r.windowMinutes === 5);
  assert.equal(((await reg.call(ctx, 'getOnlineNow', [await tok('super' + D, 'superadmin')])) as any).ok.allowed, true);
  for (const [e, role] of [['hm' + D, 'headmaster'], ['priya_aps8001' + D, 'teacher'], ['meena_aps5555' + D, 'student'], ['bod@amchats.org', 'vcfo_amchsts_bod']])
    assert.deepEqual(((await reg.call(ctx, 'getOnlineNow', [await tok(e, role)])) as any).ok, { allowed: false }, role);
  const off = testContext(); off.live = ctx.live;
  assert.deepEqual(((await reg.call(off, 'getOnlineNow', [await off.sessions.create({ email: 'admin' + D, role: 'admin' })])) as any).ok, { allowed: false }, 'ONLINE_NOW not on');
});

test('page: aps-header.js only with HEADER_V2 / ONLINE_NOW, once, with the right switches; the script keeps every header element (adds, never removes)', async () => {
  const { DashboardPage } = await import('../src/web/render'); const { loadConfig } = await import('../src/config');
  const base = { PUBLIC_BASE_URL: 'https://x', NODE_ENV: 'production' } as NodeJS.ProcessEnv;
  assert.equal(loadConfig(base).headerV2, false); assert.equal(loadConfig({ ...base, HEADER_V2: 'on', ONLINE_NOW: 'on' }).onlineNow, true);
  const page = new DashboardPage(path.join(__dirname, '..', '..', 'public', 'Dashboard.html')); const v = { authUrl: 'https://a', token: null, user: null, error: null };
  assert.ok(!page.render(v).includes('aps-header.js'));
  const both = page.render({ ...v, header: { hero: true, online: true } }); assert.equal(both.split('aps-header.js').length - 1, 1); assert.match(both, /aps-header\.js" defer data-hero="1" data-online="1"/);
  assert.match(page.render({ ...v, header: { hero: false, online: true } }), /aps-header\.js" defer data-online="1"><\/script>/);
  const js = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'aps-header.js'), 'utf8');
  assert.ok(!/innerHTML|\.remove\(\)\s*;\s*\/\/ header|outerHTML/.test(js), 'text only'); assert.ok(!/removeChild\(|replaceWith/.test(js), 'never removes a header element');
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'Dashboard.html'), 'utf8');
  for (const id of ['dashboardTitle', 'syncInfo', 'viewerBadge', 'apsSignOutBtn', 'zoomBtn', 'shareIdeaBtn', 'googleReviewBtn', 'apsSchoolLeaveBanner']) assert.ok(html.includes('id="' + id + '"'), id + ' still in the page');
});

test('v0.55.0 layout: two-column banner (existing block moved, not removed), small kural card on the right, Review after Share Your Idea, Connect With APS in the footer', () => {
  const hj = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'aps-header.js'), 'utf8'), cj = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'aps-community.js'), 'utf8');
  assert.match(hj, /aps-hero-grid/); assert.match(hj, /grid\.appendChild\(top\)/, 'the header block is moved into the grid'); assert.match(hj, /apsHeroSide/); assert.match(hj, /aps-hero-footer/);
  assert.ok(!/removeChild\(|replaceWith|innerHTML/.test(hj), 'the header script never removes or rewrites an element');
  assert.match(cj, /function renderCompact\(\)/); assert.match(cj, /insertBefore\(r, idea\.nextSibling\)/, 'Review APS on Google right after Share Your Idea');
  assert.match(cj, /apsConnectFooter/); assert.match(cj, /querySelector\('footer\.app-footer'\)/); assert.ok(!/innerHTML/.test(cj), 'text only');
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'Dashboard.html'), 'utf8');
  assert.match(html, /<footer class="app-footer">© Avvaiyar Padasalai \| World's First Online Tamil School<\/footer>/, 'the footer the links go into');
});

test('v0.55.1: presence is read from Apps Script User Properties (where apsBigStore_ keeps presenceMap) and the old Script Property copy, newer lastSeen wins', async () => {
  const { presenceOf } = await import('../src/api/endpoints/onlineNow');
  const cfg = testConfig({ onlineNow: true } as any), ctx = testContext({ cfg }); const reg = buildRegistry();
  ctx.live = new FixtureLiveSource({ script: {}, user: { presenceMap: JSON.stringify({ ['admin' + D]: { lastSeen: ago(20_000) }, ['meena_aps5555' + D]: { lastSeen: ago(40_000) } }) } });
  const r: any = (await reg.call(ctx, 'getOnlineNow', [await ctx.sessions.create({ email: 'admin' + D, role: 'admin' })]) as any).ok;
  assert.equal(r.allowed, true); assert.equal(r.total, 2, 'User Properties presenceMap counted (was 0 on live)');
  const m = presenceOf({ script: { presenceMap: JSON.stringify({ a: { lastSeen: '2026-12-08T10:00:00Z' }, b: { lastSeen: '2026-12-08T09:00:00Z' } }) },
    user: { presenceMap: JSON.stringify({ a: { lastSeen: '2026-12-08T09:00:00Z' }, b: { lastSeen: '2026-12-08T11:00:00Z' }, c: { lastSeen: '2026-12-08T08:00:00Z' } }) } });
  assert.equal(m.a.lastSeen, '2026-12-08T10:00:00Z'); assert.equal(m.b.lastSeen, '2026-12-08T11:00:00Z'); assert.ok(m.c);
  assert.deepEqual(presenceOf({ script: { presenceMap: 'not json' }, user: { presenceMap: '[1]' } }), {});
});

test('v0.55.2: kural card shown on every visit (Hide lasts this visit only), one Google review button for students, Online now tooltip not clipped', () => {
  const hj = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'aps-header.js'), 'utf8'), cj = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'aps-community.js'), 'utf8');
  assert.match(cj, /sessionStorage\.getItem\(HKEY\)/, 'banner card hide state is per visit'); assert.ok(!/renderCompact[\s\S]*getPref\(\)[\s\S]*function render\(\)/.test(cj), 'banner card does not use the remembered (localStorage) hide');
  assert.match(cj, /apsc-rib/); assert.match(cj, /'தினம் ஒரு திருக்குறள்'/); assert.match(cj, /'Dhinam Oru Thirukural'/);
  assert.match(cj, /function oneReview\(\)/); assert.match(cj, /getElementById\('googleReviewBtn'\)/); assert.match(cj, /r\.style\.display = gOn \? 'none' : ''/, 'ours hidden while the Dashboard one shows');
  assert.ok(!/googleReviewBtn[^\n]*\.remove\(|removeChild\(g\)/.test(cj), 'the Dashboard review button is never removed');
  assert.match(hj, /\.aps-on-tip\{position:fixed/); assert.match(hj, /\.aps-on-pop\{position:fixed/); assert.match(hj, /function place\(\)/);
  assert.ok(!/x\.title = t\[2\]/.test(hj), 'no native title bubble over the tooltip');
});
