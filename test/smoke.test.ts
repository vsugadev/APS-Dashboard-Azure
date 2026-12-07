/** v0.47.0 — go-live smoke test: Admin only; read screens as each test account (role from the Dashboard); pass / fail only, no data. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/server';
import { runSmoke, SMOKE_PLAN } from '../src/api/endpoints/smoke';
import { WRITE_THROUGH } from '../src/api/endpoints/writes';
import { testContext, testConfig } from './helpers';

const D = '@avvaiyarpadasalai.org';

test('smoke: student / teacher / admin accounts; every "must refuse" check is refused (no security FAIL); no data in the answer; sessions removed', async () => {
  const ctx = testContext({ cfg: testConfig({ smokeAccounts: ['meena_aps5555' + D, 'priya_aps8001' + D, 'admin' + D, 'someone@gmail.com'] } as any) });
  const reg = buildRegistry();
  const r = await runSmoke(ctx, reg, ctx.cfg.smokeAccounts);
  const sec = r.rows.filter((x) => x.expect === 'refuse' && x.result === 'FAIL');
  assert.deepEqual(sec, [], 'no role can open a screen it must not');
  assert.ok(r.rows.some((x) => x.role === 'student' && x.screen === 'getSchoolLeaveAdminData' && x.result === 'PASS'));
  assert.ok(r.rows.some((x) => x.role === 'admin' && x.screen === 'getDashboardData' && x.result === 'PASS'));
  assert.ok(r.rows.some((x) => x.note === 'not an APS e-mail'), 'outside the APS domains → refused');
  assert.ok(r.rows.every((x) => Object.keys(x).sort().join() === 'account,expect,ms,note,result,role,screen'), 'pass / fail / time only');
  assert.ok(!JSON.stringify(r).includes('meena_aps5555'), 'accounts shown partly hidden');
  assert.equal((ctx.sessions as any).size?.() ?? 0, 0);
  assert.match(r.summary, /passed, \d+ failed, \d+ skipped/);
});

test('smoke: the plan only reads (no save), every screen exists; run / status for Admin and Super Admin only', async () => {
  const reg = buildRegistry();
  for (const [role, p] of Object.entries(SMOKE_PLAN)) for (const [fn] of [...p.work, ...p.refuse]) {
    assert.ok(reg.has(fn), role + ': ' + fn + ' is registered');
    if (fn !== 'transcriptSettingsSave') assert.ok(WRITE_THROUGH.indexOf(fn) < 0, fn + ' is a read');
  }
  const ctx = testContext({ cfg: testConfig({ smokeAccounts: ['admin' + D] } as any) });
  const teacher = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' });
  assert.deepEqual((await reg.call(ctx, 'smokeTestStatus', [teacher]) as any).ok, { allowed: false });
  assert.match((await reg.call(ctx, 'smokeTestRun', [teacher]) as any).err, /Only APS administrators/);
  const admin = await ctx.sessions.create({ email: 'admin' + D, role: 'admin' });
  assert.deepEqual((await reg.call(ctx, 'smokeTestStatus', [admin]) as any).ok, { allowed: true, accounts: 1 });
});
