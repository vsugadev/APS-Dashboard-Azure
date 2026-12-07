/** v0.53.0 — slow read screens answered at once from THIS person's last answer while a fresh one is fetched; any save clears it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Registry } from '../src/api/registry';
import { ResponseCache } from '../src/api/responseCache';
import { SWR_NAMES } from '../src/server';
import { loadConfig } from '../src/config';
import { testContext } from './helpers';

const D = '@avvaiyarpadasalai.org';
const tick = () => new Promise((r) => setImmediate(r));

function setup() {
  let now = 1_000_000; const cache = new ResponseCache(30_000, 600, () => now);
  const reg = new Registry(); reg.cache = cache; reg.swrNames.add('getSlow');
  let calls = 0, value = 'v1'; let pend: { started: () => void; wait: Promise<void> } | null = null;
  reg.register('getSlow', async (_ctx, [_t, opt]) => { calls++; const p = pend; if (p) { pend = null; p.started(); await p.wait; } return { value, opt, n: calls }; });
  return { reg, cache, advance: (ms: number) => { now += ms; }, calls: () => calls, setValue: (v: string) => { value = v; }, hold: () => { let release!: () => void, started!: () => void; const wait = new Promise<void>((r) => { release = r; }); const s = new Promise<void>((r) => { started = r; }); pend = { started, wait }; return { started: s, release }; } };
}

test('fresh (≤ 60 s): the same person gets the saved answer without a new read; another person / other arguments never get it', async () => {
  const x = setup(), ctx = testContext();
  const a = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' }), b = await ctx.sessions.create({ email: 'kavi_aps8002' + D, role: 'teacher' });
  const r1: any = await x.reg.call(ctx, 'getSlow', [a, { w: 1 }]); assert.equal(r1.ok.n, 1);
  x.advance(30_000); assert.equal(((await x.reg.call(ctx, 'getSlow', [a, { w: 1 }])) as any).ok.n, 1, 'fresh copy'); assert.equal(x.calls(), 1);
  assert.equal(((await x.reg.call(ctx, 'getSlow', [b, { w: 1 }])) as any).ok.n, 2, 'another person → their own read');
  assert.equal(((await x.reg.call(ctx, 'getSlow', [a, { w: 2 }])) as any).ok.n, 3, 'other arguments → a new read');
  const a2 = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' });
  assert.equal(((await x.reg.call(ctx, 'getSlow', [a2, { w: 1 }])) as any).ok.n, 1, 'the same person on a new sign-in / device gets their copy (keyed by e-mail + role)');
});

test('stale (60 s – 5 min): answered AT ONCE from the old copy, one background refresh, the next answer is the fresh one; older than 5 min → wait', async () => {
  const x = setup(), ctx = testContext(); const a = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' });
  await x.reg.call(ctx, 'getSlow', [a]); x.setValue('v2'); x.advance(90_000);
  const h = x.hold(); // the background refresh waits here until released
  const s: any = await x.reg.call(ctx, 'getSlow', [a]); assert.equal(s.ok.value, 'v1', 'old copy at once');
  await h.started;
  const s2: any = await x.reg.call(ctx, 'getSlow', [a]); assert.equal(s2.ok.value, 'v1', 'still the old copy while the refresh runs');
  h.release(); await tick(); await tick();
  assert.equal(x.calls(), 2, 'one refresh even when asked twice');
  assert.equal(((await x.reg.call(ctx, 'getSlow', [a])) as any).ok.value, 'v2', 'the refreshed answer');
  x.setValue('v3'); x.advance(301_000);
  assert.equal(((await x.reg.call(ctx, 'getSlow', [a])) as any).ok.value, 'v3', 'too old → a fresh read, waited for');
});

test('a save clears it; a refresh that started before the save never stores its older answer; a signed-out session is refused even with a copy', async () => {
  const x = setup(), ctx = testContext(); const a = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' });
  await x.reg.call(ctx, 'getSlow', [a]); x.cache.clear();
  x.setValue('after-save'); assert.equal(((await x.reg.call(ctx, 'getSlow', [a])) as any).ok.value, 'after-save', 'after a save: a fresh read');
  x.advance(90_000); x.setValue('old-while-saving'); const h = x.hold();
  await x.reg.call(ctx, 'getSlow', [a]); await h.started; // stale → the refresh starts and waits
  x.cache.clear(); h.release(); await tick(); await tick();
  x.setValue('newest'); assert.equal(((await x.reg.call(ctx, 'getSlow', [a])) as any).ok.value, 'newest', 'the refresh from before the save was not stored');
  await ctx.sessions.remove(a);
  assert.ok('err' in (await x.reg.call(ctx, 'getSlow', [a])) as any, 'session checked on every answer');
});

test('which screens; switch: PERF_SWR_SECONDS (default 300, 0 = off); live class status is never on the list', () => {
  assert.deepEqual(SWR_NAMES, ['getExamQuestionPaperMonitoring', 'getGradingData', 'getAssignmentMonitoring', 'getAssignmentHealthCard']);
  assert.ok(!SWR_NAMES.includes('getRealtimeStatusSnapshot') && !SWR_NAMES.includes('getDashboardData'));
  const base = { PUBLIC_BASE_URL: 'https://x', NODE_ENV: 'production' } as NodeJS.ProcessEnv;
  assert.equal(loadConfig(base).perfSwrSeconds, 300); assert.equal(loadConfig({ ...base, PERF_SWR_SECONDS: '0' }).perfSwrSeconds, 0);
  const c = new ResponseCache(30_000, 10, () => 0); c.swrMaxMs = 0; c.swrSet('k', { ok: 1 }, c.generation()); assert.equal(c.swrGet('k'), null, 'off');
});
