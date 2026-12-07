/** v0.49.0 — APS Community & Culture: internal Thirukkural library, daily choice, heritage art, links checked on the server, Admin-only settings. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildRegistry, createApp } from '../src/server';
import { COMMUNITY_ART } from '../src/community/art';
import { kural, kuralOfDay, etDayNumber, artOfDay, HERITAGE_ART, KURAL_COUNT, ARAM_PORUL_LAST } from '../src/community/kural';
import { safeLink, clearCommunityCache, DEFAULT_REVIEW_URL } from '../src/api/endpoints/community';
import { MemoryCommunityStore } from '../src/community/store';
import { runSmoke } from '../src/api/endpoints/smoke';
import { testContext, testConfig } from './helpers';

const D = '@avvaiyarpadasalai.org';

test('library: all 1,330 kurals with Tamil, transliteration, Pope verse and prose; 133 chapters of 10; three paals', () => {
  assert.equal(KURAL_COUNT, 1330);
  for (let n = 1; n <= 1330; n++) {
    const k = kural(n)!;
    assert.ok(k.line1 && k.line2 && k.transliteration && k.popeVerse && k.prose, 'kural ' + n + ' complete');
    assert.ok(/[஀-௿]/.test(k.line1 + k.line2), 'kural ' + n + ' Tamil');
    assert.equal(k.chapter.n, Math.ceil(n / 10));
  }
  assert.equal(kural(1)!.line1, 'அகர முதல எழுத்தெல்லாம் ஆதி');
  assert.match(kural(1)!.popeVerse, /^A, as its first of letters, every speech maintains/, 'G. U. Pope (1886)');
  assert.equal(kural(391)!.chapter.n, 40); assert.equal(kural(391)!.chapter.ta, 'கல்வி');
  assert.deepEqual([kural(1)!.paal.en, kural(400)!.paal.en, kural(1100)!.paal.en], ['Virtue', 'Wealth', 'Love']);
  assert.equal(kural(0), null); assert.equal(kural(1331), null); assert.equal(kural(2.5), null);
  const raw = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'community', 'kural.json'), 'utf8');
  assert.ok(!/"(mv|sp|mk)"/.test(raw), 'modern commentaries not included');
});

test('daily kural: same all day in New York, changes at midnight ET, never Inbam unless switched on, pinned wins, every Aram/Porul kural in 1080 days', () => {
  const a = kuralOfDay(new Date('2026-12-07T05:30:00Z')), b = kuralOfDay(new Date('2026-12-08T04:59:00Z')), c = kuralOfDay(new Date('2026-12-08T05:01:00Z'));
  assert.equal(a.n, b.n, 'same New York day (00:30 → 23:59 EST)'); assert.notEqual(b.n, c.n, 'new day after midnight ET');
  assert.equal(etDayNumber(new Date('2026-12-08T04:59:00Z')) + 1, etDayNumber(new Date('2026-12-08T05:01:00Z')));
  const seen = new Set<number>(); const t0 = Date.parse('2026-01-01T17:00:00Z');
  for (let i = 0; i < ARAM_PORUL_LAST; i++) { const k = kuralOfDay(new Date(t0 + i * 86_400_000)); assert.ok(k.n <= ARAM_PORUL_LAST, 'no Inbam by default'); seen.add(k.n); }
  assert.equal(seen.size, ARAM_PORUL_LAST, 'every kural 1–1080 once in 1080 days');
  assert.notEqual(Math.abs(kuralOfDay(new Date(t0)).n - kuralOfDay(new Date(t0 + 86_400_000)).n), 1, 'next day is a different chapter, not the next kural');
  assert.equal(kuralOfDay(new Date(), { pinned: 391 }).n, 391);
  let inbam = false; for (let i = 0; i < 1330; i++) if (kuralOfDay(new Date(t0 + i * 86_400_000), { includeInbam: true }).n > ARAM_PORUL_LAST) inbam = true;
  assert.ok(inbam, 'Inbam appears only when switched on');
});

test('heritage art: original APS SVGs (in the code, v0.49.1) with a real viewBox, no scripts, no outside links; served at /community/<name>.svg; one a day', async () => {
  for (const id of [...HERITAGE_ART.map((a) => a.id), 'thoranam']) {
    const s = COMMUNITY_ART[id]; assert.ok(s, id + ' exists');
    assert.match(s, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/, id + ' viewBox');
    assert.ok(!/<script|\son[a-z]+=|href=|https?:\/\/(?!www\.w3\.org\/2000\/svg")/i.test(s), id + ' is a plain picture');
  }
  for (const a of HERITAGE_ART) assert.ok(a.ta && a.en && a.caption);
  const app = createApp(testContext(), null); const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  try {
    const base = 'http://127.0.0.1:' + (srv.address() as any).port;
    const r = await fetch(base + '/community/kolam.svg'); assert.equal(r.status, 200); assert.match(r.headers.get('content-type') || '', /image\/svg\+xml/);
    assert.equal(await r.text(), COMMUNITY_ART.kolam);
    assert.equal((await fetch(base + '/community/__proto__.svg')).status, 404); assert.equal((await fetch(base + '/community/nope.svg')).status, 404);
  } finally { srv.close(); }
  assert.equal(artOfDay(new Date('2026-12-07T15:00:00Z')).id, artOfDay(new Date('2026-12-08T04:00:00Z')).id);
});

test('links: https on the network\'s own domain only', () => {
  const fb = ['facebook.com', 'fb.com'];
  assert.equal(safeLink('https://www.facebook.com/AvvaiyarPadasalai', fb), 'https://www.facebook.com/AvvaiyarPadasalai');
  for (const bad of ['http://facebook.com/x', 'https://facebook.com.evil.com/x', 'https://evilfacebook.com', 'javascript:alert(1)', 'https://user:pw@facebook.com', 'https://facebook.com:8443/x', 'https://facebook.com/x"onmouseover=1', '', 'https://facebook.com/<b>'])
    assert.equal(safeLink(bad, fb), null, bad);
});

test('endpoints: card for every role (no personal data), settings Admin / Super Admin only (checked on the server), switched off hides it for others', async () => {
  const store = new MemoryCommunityStore(); clearCommunityCache();
  const ctx = testContext(); ctx.community = { store, now: () => new Date('2026-12-07T15:00:00Z') };
  const reg = buildRegistry();
  const tok = (email: string, role: string) => ctx.sessions.create({ email: email + D, role });
  const student = await tok('meena_aps5555', 'student'), teacher = await tok('priya_aps8001', 'teacher'), bod = await tok('bod', 'vcfo_amchsts_bod'), admin = await tok('admin', 'admin');
  const card: any = (await reg.call(ctx, 'communityCard', [student]) as any).ok;
  assert.equal(card.enabled, true); assert.equal(card.canSettings, false);
  assert.ok(card.kural.n >= 1 && card.kural.n <= ARAM_PORUL_LAST && card.kural.popeVerse);
  assert.match(card.art.src, /^\/community\/[a-z]+\.svg$/);
  assert.deepEqual(card.review, { url: DEFAULT_REVIEW_URL });
  assert.deepEqual(card.social.map((x: any) => x.id), ['website'], 'only links an admin set (website by default)');
  assert.ok(!JSON.stringify(card).includes('meena'), 'nothing personal');
  assert.match(card.share.text, /Thirukkural \d+/); assert.match(card.share.url, /^https:\/\/www\.avvaiyarpadasalai\.org/);
  for (const t of [student, teacher, bod]) {
    assert.match((await reg.call(ctx, 'communitySettingsGet', [t]) as any).err, /Only APS administrators/);
    assert.match((await reg.call(ctx, 'communitySettingsSave', [t, { enabled: false }]) as any).err, /Only APS administrators/);
  }
  assert.deepEqual(store.settings, {}, 'nothing saved by non-admins');
  assert.match((await reg.call(ctx, 'communitySettingsSave', [admin, { social: { facebook: 'https://evil.example/x' } }]) as any).err, /Facebook link must be an https/);
  assert.match((await reg.call(ctx, 'communitySettingsSave', [admin, { pinnedKural: 2000 }]) as any).err, /1 to 1330/);
  const saved: any = (await reg.call(ctx, 'communitySettingsSave', [admin, { social: { facebook: 'https://www.facebook.com/aps', youtube: 'https://youtube.com/@aps' }, pinnedKural: 391, english: false, showReview: false }]) as any).ok;
  assert.ok(saved.saved.includes('social.facebook') && saved.saved.includes('pinnedKural'));
  const c2: any = (await reg.call(ctx, 'communityCard', [teacher]) as any).ok;
  assert.equal(c2.kural.n, 391); assert.equal(c2.kural.pinned, true); assert.equal(c2.kural.popeVerse, '', 'English off'); assert.equal(c2.review, null);
  assert.deepEqual(c2.social.map((x: any) => x.id), ['website', 'facebook', 'youtube']);
  assert.equal(store.audits.length, 1); assert.equal(store.audits[0].user, 'admin' + D);
  await reg.call(ctx, 'communitySettingsSave', [admin, { enabled: false }]);
  assert.deepEqual((await reg.call(ctx, 'communityCard', [student]) as any).ok, { enabled: false }, 'switched off → hidden for others');
  const ca: any = (await reg.call(ctx, 'communityCard', [admin]) as any).ok; assert.equal(ca.switchedOff, true); assert.equal(ca.canSettings, true);
  const g: any = (await reg.call(ctx, 'communitySettingsGet', [admin]) as any).ok; assert.equal(g.enabled, false); assert.equal(g.social.facebook, 'https://www.facebook.com/aps');
  assert.match((await reg.call(ctx, 'communityCard', ['not-a-token-xxxxxxxxxxxxxxxx']) as any).err, /sign|session|expired/i, 'signed-in users only');
});

test('switched off (no COMMUNITY_ENABLED): card answers enabled:false, settings refused, smoke shows SKIPPED (not FAIL)', async () => {
  const ctx = testContext({ cfg: testConfig({ smokeAccounts: ['meena_aps5555' + D, 'admin' + D] } as any) }); const reg = buildRegistry();
  const s = await ctx.sessions.create({ email: 'admin' + D, role: 'admin' });
  assert.deepEqual((await reg.call(ctx, 'communityCard', [s]) as any).ok, { enabled: false });
  assert.match((await reg.call(ctx, 'communitySettingsGet', [s]) as any).err, /not switched on/);
  const r = await runSmoke(ctx, reg, ctx.cfg.smokeAccounts);
  assert.ok(r.rows.filter((x) => /^community/.test(x.screen)).every((x) => x.result === 'SKIPPED'));
});
