/** v0.63.0 — Availability Text Follow-up (Administration ▾): who may open / record (server-side), Nilai scope for HM / VP, BOD view only,
 *  USA / Canada vs rest of world split by the number in the class section, the personal message, audit records, undo. Data is fake. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Registry } from '../src/api/registry';
import { registerAvailText, phoneFromSection, shortClass, weekShort, textMessage, isUsCa } from '../src/api/endpoints/availText';
import { ParticipationService } from '../src/participation/service';
import { MemoryWaStore } from '../src/participation/store';
import { availabilityConfigFrom, loadConfig } from '../src/config';
import { FixtureDataSource } from '../src/data/sources';
import { G } from '../src/gas/classes.generated';
import type { PlanTeacher, WeekPlan } from '../src/participation/plan';
import { testContext, testConfig, testCourses, D } from './helpers';
import { DashboardPage } from '../src/web/render';

const WK = 'WK-2026-12-18', NOW = Date.parse('2026-12-17T18:00:00Z');
const cls = (id: string, name: string, section: string, status = 'pending') => ({ id, name, nilai: String(G.extractNilaiFromCourseName_(name) || ''), section, date: '2026-12-18', status, alternative: '', updatedAt: '', onLeave: false });
function setup(env: Record<string, string> = {}) {
  const teachers: PlanTeacher[] = [
    { email: 'priya_aps8001' + D, name: 'Priya R', classes: [cls('101', 'NILAI 3 - EF | FRI 6:30 - 8:00 PM EST | AY26-27', 'Teacher: Priya📞[+1 (603) 930-4666] | HM: X [+16035550100]')] },
    { email: 'kavi_aps8002' + D, name: 'Kavi S', classes: [cls('102', 'NILAI 1 - EA | SAT 10:00 - 11:30 AM EST | AY26-27', 'ஆசிரியர்: கவி📞: [+919884034720] | HM: Y')] },
    { email: 'tbd_aps8003' + D, name: 'Tara B', classes: [cls('103', 'NILAI 1 - EB | SUN 10:00 - 11:30 AM EST | AY26-27', 'ஆசிரியர்: தாரா📞: [TBD] | HM: Y')] },
    { email: 'done_aps8004' + D, name: 'Done D', classes: [cls('104', 'NILAI 3 - EG | FRI 6:30 - 8:00 PM EST | AY26-27', 'Teacher: D📞[+16035550111]', 'confirmed')] },
  ];
  const plan = async (weekId: string): Promise<WeekPlan> => ({ weekId, label: 'Week of Dec 17 - Dec 19, 2026', teachers: JSON.parse(JSON.stringify(weekId === WK ? teachers : [])), answered: 1, appsScriptReminderOn: false });
  const cfgA = availabilityConfigFrom({ APS_AVAILABILITY_PARTICIPATION: 'on' } as NodeJS.ProcessEnv);
  const base = loadConfig({ ...env } as any);
  const cfg = { ...testConfig(), availability: cfgA, availabilityText: base.availabilityText };
  const ctx = testContext({ cfg });
  ctx.data = new FixtureDataSource({ courses: testCourses(), hmvp: [{ email: 'vp_aps7001' + D, role: 'VP', displayName: 'VP Valli', scope: ['NILAI 3'], active: true }] });
  const store = new MemoryWaStore();
  ctx.participation = new ParticipationService({ cfg: cfgA, store, plan, hmvp: () => ctx.data.readHmVpAssignments!(), headmasterEmails: cfg.headmasterEmails, dashboardUrl: 'https://x', nilaiOf: (n) => String(G.extractNilaiFromCourseName_(n) || ''), mail: null, now: () => NOW, log: () => undefined });
  const reg = new Registry(); registerAvailText(reg);
  return { ctx, reg, store, as: (email: string, role: string) => ctx.sessions.create({ email, role }) };
}
const ok = (r: any) => { assert.ok(!('err' in r), JSON.stringify(r)); return r.ok; };
const err = (r: any) => { assert.ok('err' in r, 'expected an error: ' + JSON.stringify(r)); return String(r.err); };

test('numbers from the class section (English and Tamil), US / Canada test, short class, week, message', () => {
  assert.deepEqual(phoneFromSection('Teacher: Rajesh📞[+16543215784] | HM: Ravi Anand [📞+919839516458]'), { phone: '+16543215784', listedFor: 'Rajesh' });
  assert.deepEqual(phoneFromSection('ஆசிரியர்: அங்கயற்கண்ணி📞: [+919884034720] | HM: x [+1(603)930-4666]'), { phone: '+919884034720', listedFor: 'அங்கயற்கண்ணி' });
  assert.equal(phoneFromSection('ஆசிரியர்: கிருபா📞: [TBD] | HM: x [+1(603)930-4666]').phone, '', 'the HM number is never taken for the teacher');
  assert.equal(phoneFromSection('Teacher: A📞[603-930-4666]').phone, '+16039304666', '10 digits → +1');
  assert.ok(isUsCa('+16039304666')); assert.ok(!isUsCa('+919884034720'));
  assert.equal(shortClass('NILAI 3 - CC | FRI 7:30 - 9:00 PM EST | AY26-27'), 'NILAI 3 - CC (Fri 7:30 PM ET)');
  assert.equal(weekShort('Week of Dec 17 - Dec 19, 2026'), 'Dec 17–19');
  assert.equal(textMessage('Balaji Gunasekaran', ['NILAI 3 - CC (Fri 7:30 PM ET)'], 'Dec 17–19', 'https://www.namaps.org/dashboard'),
    'Vanakkam Balaji Gunasekaran!\nPlease confirm your class availability for this week (Dec 17–19) for NILAI 3 - CC (Fri 7:30 PM ET).\nLogin to APS Dashboard https://www.namaps.org/dashboard.\nThank you for all you do for our students!');
});

test('who: Admin / Super Admin / BOD every teacher, HM / VP their Nilai, BOD view only; teacher and student refused (server-side)', async () => {
  const x = setup();
  const admin = await x.as('admin' + D, 'admin'), bod = await x.as('bod@amchats.org', 'vcfo_amchsts_bod'), vp = await x.as('vp_aps7001' + D, 'headmaster');
  const r = ok(await x.reg.call(x.ctx, 'weeklyConfirmTextList', [admin]));
  assert.deepEqual(r.usCa.map((t: any) => t.email), ['priya_aps8001' + D]);
  assert.deepEqual(r.world.map((t: any) => t.email).sort(), ['kavi_aps8002' + D, 'tbd_aps8003' + D], 'rest of world + no number; the teacher who answered is not listed');
  assert.equal(r.usCa[0].phone, '+16039304666'); assert.match(r.usCa[0].message, /^Vanakkam Priya R!\nPlease confirm .*\(Dec 17–19\) for NILAI 3 - EF \(Fri 6:30 PM ET\)\.\nLogin to APS Dashboard https:\/\/www\.namaps\.org\/dashboard\./);
  assert.equal(r.record, true);
  const b = ok(await x.reg.call(x.ctx, 'weeklyConfirmTextList', [bod])); assert.equal(b.record, false); assert.equal(b.usCa.length + b.world.length, 3);
  assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmTextRecord', [bod, 'priya_aps8001' + D, 'sent', 'hello there teacher'])), /view and copy/);
  const v = ok(await x.reg.call(x.ctx, 'weeklyConfirmTextList', [vp]));
  assert.deepEqual(v.usCa.map((t: any) => t.email).concat(v.world.map((t: any) => t.email)), ['priya_aps8001' + D], 'VP: NILAI 3 only');
  assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmTextRecord', [vp, 'kavi_aps8002' + D, 'skip', 'Other'])), /Not one of your teachers/);
  for (const [e, role] of [['priya_aps8001' + D, 'teacher'], ['meena_aps5555' + D, 'student']]) {
    const t = await x.as(e, role);
    assert.equal(ok(await x.reg.call(x.ctx, 'weeklyConfirmTextAccess', [t])).view, false);
    assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmTextList', [t])), /for Admins/);
    assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmTextRecord', [t, 'priya_aps8001' + D, 'sent', 'x'.repeat(20)])), /for Admins/);
  }
  assert.ok(x.store.log.some((e) => e.event === 'DENIED' && e.actorRole === 'student'), 'refusals are audited');
  assert.deepEqual(ok(await x.reg.call(x.ctx, 'weeklyConfirmTextAccess', [bod])), { view: true, record: false, scopeLabel: 'BOD (view only)' });
});

test('audit: Mark as sent keeps who, when, the number and the exact text; skip reasons; undo; already-responded refused; switch off', async () => {
  const x = setup();
  const admin = await x.as('admin' + D, 'admin');
  const msg = 'Vanakkam Priya R!\nPlease confirm…';
  assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmTextRecord', [admin, 'priya_aps8001' + D, 'sent', ' '])), /message is empty/);
  ok(await x.reg.call(x.ctx, 'weeklyConfirmTextRecord', [admin, 'priya_aps8001' + D, 'sent', msg]));
  ok(await x.reg.call(x.ctx, 'weeklyConfirmTextRecord', [admin, 'kavi_aps8002' + D, 'skip', 'Contacted another way (call / message / e-mail)']));
  ok(await x.reg.call(x.ctx, 'weeklyConfirmTextRecord', [admin, 'tbd_aps8003' + D, 'skip', '<b>made up</b>']));
  const r = ok(await x.reg.call(x.ctx, 'weeklyConfirmTextList', [admin]));
  assert.equal(r.usCa[0].last.action, 'sent'); assert.equal(r.usCa[0].last.by, 'admin' + D);
  const sent = r.audit.find((a: any) => a.action === 'TEXT_SENT'); assert.equal(sent.text, '+16039304666 · ' + msg); assert.equal(sent.role, 'admin');
  assert.equal(r.audit.find((a: any) => a.teacher === 'tbd_aps8003' + D).text, 'Other', 'only the fixed reasons are kept');
  ok(await x.reg.call(x.ctx, 'weeklyConfirmTextRecord', [admin, 'priya_aps8001' + D, 'undo', '']));
  assert.equal(ok(await x.reg.call(x.ctx, 'weeklyConfirmTextList', [admin])).usCa[0].last, null, 'undo clears the last record (history kept)');
  assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmTextRecord', [admin, 'done_aps8004' + D, 'sent', msg])), /Not one of your teachers|already responded/);
  assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmTextRecord', [admin, 'priya_aps8001' + D, 'delete', ''])), /Unknown action/);
  const off = setup({ APS_AVAILABILITY_TEXT: 'off' });
  assert.equal(ok(await off.reg.call(off.ctx, 'weeklyConfirmTextAccess', [await off.as('admin' + D, 'admin')])).view, false);
});

test('the page: script only with Weekly Availability + this switch; listed under Administration; values shown as text only', () => {
  const page = new DashboardPage(join(__dirname, '..', '..', 'public', 'Dashboard.html'));
  const v = { authUrl: 'https://accounts.google.com/x', token: null, user: null, error: null } as any;
  assert.ok(!page.render({ ...v, weeklyConfirm: true }).includes('aps-avail-text.js'));
  assert.ok(page.render({ ...v, weeklyConfirm: true, availText: true }).includes('<script src="/aps-avail-text.js" defer></script>'));
  assert.ok(!page.render({ ...v, availText: true }).includes('aps-avail-text.js'), 'needs Weekly Availability');
  const nav = readFileSync(join(__dirname, '..', '..', 'public', 'aps-nav.js'), 'utf8');
  assert.match(nav, /key: 'admin', label: 'Administration', items: \[\['tabOnboarding', 'Active Directory'\], \['tabAvailText', 'Availability Text Follow-up'\]/);
  const js = readFileSync(join(__dirname, '..', '..', 'public', 'aps-avail-text.js'), 'utf8');
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|document\.write/); assert.match(js, /weeklyConfirmText(Access|List|Record)/);
  assert.equal(loadConfig({} as any).availabilityText.url, 'https://www.namaps.org/dashboard');
  assert.equal(loadConfig({ APS_AVAILABILITY_TEXT_URL: 'javascript:alert(1)' } as any).availabilityText.url, 'https://www.namaps.org/dashboard');
});
