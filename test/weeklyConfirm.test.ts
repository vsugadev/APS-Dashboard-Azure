/** v0.59.0 — Weekly Availability Participation & Confirmation: APS weeks / schedule (ET), statuses, one-click confirm through the
 *  existing setTeacherAvailabilityStatus, role scopes on the server, idempotent scheduled e-mails, the Apps Script reminder guard,
 *  deadline notices, admin confirm (reason), participation rates and the volunteer-friendly wording. Mail and data are fakes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Registry } from '../src/api/registry';
import { registerWeeklyConfirm } from '../src/api/endpoints/weeklyConfirm';
import { ParticipationService, deriveStatus, categoryOf, rateOf } from '../src/participation/service';
import { MemoryWaStore } from '../src/participation/store';
import { weekIdFor, weekSchedule, etText, previousWeekId, weekLabel } from '../src/participation/time';
import type { WeekPlan, PlanTeacher } from '../src/participation/plan';
import { availabilityConfigFrom, loadConfig } from '../src/config';
import { FixtureDataSource } from '../src/data/sources';
import { G } from '../src/gas/classes.generated';
import type { MailMessage } from '../src/mail/gmailSender';
import { testContext, testConfig, testCourses, D } from './helpers';

const T = (iso: string) => Date.parse(iso);
const WK = 'WK-2026-12-18';
const TUE_OPEN = T('2026-12-16T00:00:00Z'), THU = T('2026-12-18T00:00:00Z'), FRI_NOON = T('2026-12-18T17:00:00Z'), DEADLINE = T('2026-12-18T22:00:00Z');
const cls = (id: string, name: string, status = 'pending', onLeave = false) => ({ id, name, nilai: String(G.extractNilaiFromCourseName_(name) || ''), section: '', date: '2026-12-18', status, alternative: '', updatedAt: '', onLeave });

function setup(o: { env?: Record<string, string>; arOn?: boolean; failMail?: () => boolean } = {}) {
  let now = TUE_OPEN + 60_000;
  const teachers: PlanTeacher[] = [
    { email: 'priya_aps8001' + D, name: 'Priya', classes: [cls('101', 'NILAI 3 - EF | FRI 6:30 - 8:00 PM EST | AY26-27')] },
    { email: 'kavi_aps8002' + D, name: 'Kavi', classes: [cls('102', 'NILAI 1 - EA | SAT 10:00 - 11:30 AM EST | AY26-27'), cls('103', 'NILAI 1 - EB | SUN 10:00 - 11:30 AM EST | AY26-27')] },
    { email: 'leave_aps8003' + D, name: 'Lakshmi', classes: [cls('104', 'NILAI 3 - EG | FRI 6:30 - 8:00 PM EST | AY26-27', 'pending', true)] },
  ];
  const history: Record<string, PlanTeacher[]> = {};
  let plans = 0;
  const plan = async (weekId: string): Promise<WeekPlan> => {
    plans++;
    const list = weekId === WK ? teachers : (history[weekId] || []);
    return { weekId, label: weekLabel(weekId), teachers: JSON.parse(JSON.stringify(list)), answered: list.reduce((n, t) => n + t.classes.filter((c) => c.status !== 'pending').length, 0), appsScriptReminderOn: !!o.arOn };
  };
  const cfgA = availabilityConfigFrom({ APS_AVAILABILITY_PARTICIPATION: 'on', APS_AVAILABILITY_REMINDER_ENABLED: 'on', APS_AVAILABILITY_ADMIN_EMAILS: 'office' + D, ...(o.env || {}) } as NodeJS.ProcessEnv);
  const cfg = { ...testConfig(), availability: cfgA };
  const ctx = testContext({ cfg });
  ctx.data = new FixtureDataSource({ courses: testCourses(), hmvp: [{ email: 'vp_aps7001' + D, role: 'VP', displayName: 'VP Valli', scope: ['NILAI 3'], active: true }] });
  const sent: MailMessage[] = [];
  const store = new MemoryWaStore();
  const p = new ParticipationService({
    cfg: cfgA, store, plan, hmvp: () => ctx.data.readHmVpAssignments!(), headmasterEmails: cfg.headmasterEmails, dashboardUrl: 'https://aps.example.org', nilaiOf: (n) => String(G.extractNilaiFromCourseName_(n) || ''),
    mail: { send: async (m) => { if (o.failMail && o.failMail()) return { ok: false, mode: 'LIVE', error: 'boom' }; sent.push(m); return { ok: true, mode: 'LIVE' }; } },
    now: () => now, log: () => undefined,
  });
  ctx.participation = p;
  const reg = new Registry(); registerWeeklyConfirm(reg);
  const setCalls: { who: string; id: string; status: string }[] = [];
  reg.register('setTeacherAvailabilityStatus', async (c, [token, id, status]) => { // the existing save (fake): own class or staff
    const s = await c.sessions.get(String(token)); if (!s) throw new Error('SESSION_EXPIRED');
    const t = teachers.find((x) => x.classes.some((k) => k.id === id))!;
    if (t.email !== s.email && ['admin', 'superadmin', 'headmaster'].indexOf(s.role) < 0) throw new Error('Not your class');
    t.classes.find((k) => k.id === id)!.status = String(status); setCalls.push({ who: s.email, id: String(id), status: String(status) });
    return true;
  });
  const as = (email: string, role: string) => ctx.sessions.create({ email, role });
  return { ctx, reg, p, store, sent, teachers, history, setCalls, as, at: (ms: number) => { now = ms; }, plans: () => plans };
}
const ok = (r: any) => { assert.ok(!('err' in r), JSON.stringify(r)); return r.ok; };
const err = (r: any) => { assert.ok('err' in r, 'expected an error: ' + JSON.stringify(r)); return String(r.err); };

test('APS weeks: same Friday anchor as getCurrentWeekId_ (ET), schedule Tue 7 PM / Thu 7 PM / Fri 12 PM / Fri 5 PM, DST', () => {
  assert.equal(weekIdFor(new Date('2026-12-15T15:00:00Z')), WK);          // Tue
  assert.equal(weekIdFor(new Date('2026-12-21T03:00:00Z')), WK);          // Sun 10 PM ET → still that Friday
  assert.equal(weekIdFor(new Date('2026-12-21T06:00:00Z')), 'WK-2026-12-25'); // Mon 1 AM ET → next Friday
  const s = weekSchedule(WK);
  assert.equal(s.open.toISOString(), new Date(TUE_OPEN).toISOString()); assert.equal(s.friendly.getTime(), THU);
  assert.equal(s.final.getTime(), FRI_NOON); assert.equal(s.deadline.getTime(), DEADLINE);
  assert.equal(weekSchedule('WK-2026-06-19').deadline.toISOString(), '2026-06-19T21:00:00.000Z'); // EDT
  assert.equal(previousWeekId(WK), 'WK-2026-12-11'); assert.equal(weekLabel(WK), 'Week of Dec 18 - Dec 20, 2026');
  assert.match(etText(s.deadline), /Fri Dec 18 · 5:00 PM EST/);
  const c = availabilityConfigFrom({ APS_AVAILABILITY_REMINDER_1_DAY: 'wed 18:30', APS_AVAILABILITY_DEADLINE: 'nonsense', APS_AVAILABILITY_PARTICIPATION_THRESHOLDS: '95,85,70' } as NodeJS.ProcessEnv);
  assert.equal(c.open, 'WED 18:30'); assert.equal(c.deadline, 'FRI 17:00'); assert.deepEqual(c.thresholds, [95, 85, 70]);
  assert.equal(c.enabled, false); assert.equal(c.reminders, false);
  assert.equal(loadConfig({ NODE_ENV: 'test' } as NodeJS.ProcessEnv).availability.enabled, false);
});

test('statuses: pending, confirmed, responded-not-available, on leave, needs follow-up, after the deadline; rates and categories', () => {
  const sch = weekSchedule(WK);
  const t = (s: string[], leave = false): PlanTeacher => ({ email: 'x' + D, name: 'X', classes: s.map((v, i) => cls(String(i), 'NILAI 3 - A | FRI 6:30 - 8:00 PM EST | AY26-27', v, leave)) });
  assert.equal(deriveStatus(t(['pending']), null, sch, TUE_OPEN), 'PENDING');
  assert.equal(deriveStatus(t(['confirmed', 'pending']), null, sch, TUE_OPEN), 'PENDING');
  assert.equal(deriveStatus(t(['confirmed', 'not_available']), null, sch, TUE_OPEN), 'CONFIRMED');
  assert.equal(deriveStatus(t(['not_available']), null, sch, TUE_OPEN), 'NOT_AVAILABLE');
  assert.equal(deriveStatus(t(['pending'], true), null, sch, TUE_OPEN), 'ON_LEAVE');
  assert.equal(deriveStatus(t(['pending']), null, sch, DEADLINE), 'NEEDS_FOLLOW_UP');
  const prev = { status: 'NEEDS_FOLLOW_UP' } as any;
  assert.equal(deriveStatus(t(['confirmed']), prev, sch, DEADLINE + 1), 'LATE_CONFIRMED');
  assert.equal(deriveStatus(t(['confirmed']), { status: 'ADMIN_CONFIRMED' } as any, sch, DEADLINE + 1), 'ADMIN_CONFIRMED');
  const rows = ['CONFIRMED', 'CONFIRMED', 'NOT_AVAILABLE', 'NEEDS_FOLLOW_UP', 'ON_LEAVE', 'LATE_CONFIRMED'].map((s, i) => ({ weekId: 'W' + i, status: s } as any));
  assert.deepEqual(rateOf(rows, rows.map((r) => r.weekId)), { rate: 60, expected: 5, onTime: 3 });
  const th: [number, number, number] = [100, 90, 75];
  assert.equal(categoryOf(100, th), 'Excellent'); assert.equal(categoryOf(95, th), 'Strong'); assert.equal(categoryOf(80, th), 'Could Improve');
  assert.equal(categoryOf(60, th), 'Friendly Follow-up Recommended'); assert.equal(categoryOf(null, th), 'Not enough weeks yet');
});

test('banner + one-click confirm: only the teacher’s own open classes, through setTeacherAvailabilityStatus; thank-you name; double submit refused', async () => {
  const x = setup();
  const kavi = await x.as('kavi_aps8002' + D, 'teacher');
  const st = ok(await x.reg.call(x.ctx, 'weeklyConfirmStatus', [kavi]));
  assert.equal(st.showBanner, true); assert.equal(st.mine.status, 'PENDING'); assert.equal(st.mine.expected, 2); assert.equal(st.overview, false);
  const [a, b] = await Promise.all([x.reg.call(x.ctx, 'weeklyConfirmConfirm', [kavi]), x.reg.call(x.ctx, 'weeklyConfirmConfirm', [kavi])]);
  const good = 'ok' in a ? a : b, other = 'ok' in a ? b : a;
  assert.match(err(other), /already being saved/);
  assert.equal((good as any).ok.name, 'Kavi'); assert.equal((good as any).ok.confirmed, 2); assert.equal((good as any).ok.status, 'CONFIRMED');
  assert.deepEqual(x.setCalls.map((c) => c.who + ' ' + c.id + ' ' + c.status), ['kavi_aps8002' + D + ' 102 confirmed', 'kavi_aps8002' + D + ' 103 confirmed']);
  const st2 = ok(await x.reg.call(x.ctx, 'weeklyConfirmStatus', [kavi]));
  assert.equal(st2.showBanner, false); assert.equal(st2.mine.status, 'CONFIRMED');
  const w = await x.store.getWeek('kavi_aps8002' + D, WK); assert.equal(w!.source, 'Dashboard banner'); assert.ok(w!.confirmedAt);
  assert.ok(x.store.log.some((e) => e.event === 'CONFIRM' && e.actor === 'kavi_aps8002' + D && e.result === 'OK'));
  // again: nothing left to save
  assert.equal(ok(await x.reg.call(x.ctx, 'weeklyConfirmConfirm', [kavi])).already, true);
  // someone without a class this week
  assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmConfirm', [await x.as('meena_aps5555' + D, 'student')])), /do not have a class/);
  // before the check-in opens: no banner
  x.at(TUE_OPEN - 3_600_000); const pr = await x.as('priya_aps8001' + D, 'teacher');
  assert.equal(ok(await x.reg.call(x.ctx, 'weeklyConfirmStatus', [pr])).showBanner, false);
});

test('role scopes on the server: Admin / Super Admin all, HM (HEADMASTER_EMAILS) all, VP only their Nilai; teacher, student, BOD refused', async () => {
  const x = setup();
  const names = async (tok: string) => ok(await x.reg.call(x.ctx, 'weeklyConfirmOverview', [tok, {}])).rows.map((r: any) => r.name).sort();
  assert.deepEqual(await names(await x.as('admin' + D, 'admin')), ['Kavi', 'Lakshmi', 'Priya']);
  assert.deepEqual(await names(await x.as('super' + D, 'superadmin')), ['Kavi', 'Lakshmi', 'Priya']);
  assert.deepEqual(await names(await x.as('hm' + D, 'headmaster')), ['Kavi', 'Lakshmi', 'Priya']);
  const vp = await x.as('vp_aps7001' + D, 'headmaster');
  assert.deepEqual(await names(vp), ['Lakshmi', 'Priya']);
  assert.equal(ok(await x.reg.call(x.ctx, 'weeklyConfirmStatus', [vp])).scopeLabel, 'Vice Principal');
  assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmTeacher', [vp, 'kavi_aps8002' + D])), /not in your classes/);
  for (const [e, r] of [['priya_aps8001' + D, 'teacher'], ['meena_aps5555' + D, 'student'], ['bod@amchats.org', 'vcfo_amchsts_bod']]) {
    const tok = await x.as(e, r);
    assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmOverview', [tok, {}])), /for Admins, Head Masters and Vice Principals/, r);
    assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmRemind', [tok, ['kavi_aps8002' + D]])), /for Admins, Head Masters/, r);
    assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmAdminConfirm', [tok, 'kavi_aps8002' + D, 'phoned the HM'])), /Only an Admin or Super Admin/, r);
    assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmAudit', [tok, {}])), /for Admins and Super Admins/, r);
  }
  assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmAdminConfirm', [vp, 'priya_aps8001' + D, 'phoned the HM'])), /Only an Admin or Super Admin/);
  assert.ok(x.store.log.some((e) => e.event === 'DENIED' && e.actor === 'vp_aps7001' + D));
  // the browser cannot widen the scope: a VP asking for Kavi's Nilai still gets nothing outside NILAI 3
  assert.deepEqual(ok(await x.reg.call(x.ctx, 'weeklyConfirmOverview', [vp, { nilai: 'NILAI 1' }])).rows, []);
  assert.equal(err(await x.reg.call(x.ctx, 'weeklyConfirmOverview', ['forged-token', {}])).length > 0, true);
});

test('filters, summary, previous-week comparison and the follow-up list', async () => {
  const x = setup();
  x.history['WK-2026-12-11'] = [];
  await x.store.saveWeek({ teacher: 'priya_aps8001' + D, weekId: 'WK-2026-12-11', name: 'Priya', status: 'CONFIRMED', confirmedAt: '2026-12-09T01:00:00Z', confirmedBy: '', source: 'Class card', reason: '', reminderStage: 0, lastReminderAt: '', followUpAt: '', classes: 'NILAI 3 - EF | FRI 6:30 - 8:00 PM EST | AY26-27', updatedAt: '' });
  await x.store.saveWeek({ teacher: 'kavi_aps8002' + D, weekId: 'WK-2026-12-11', name: 'Kavi', status: 'NEEDS_FOLLOW_UP', confirmedAt: '', confirmedBy: '', source: '', reason: '', reminderStage: 3, lastReminderAt: '', followUpAt: '', classes: 'NILAI 1 - EA | SAT 10:00 - 11:30 AM EST | AY26-27', updatedAt: '' });
  x.teachers[0].classes[0].status = 'confirmed';
  x.at(DEADLINE + 60_000);
  const adm = await x.as('admin' + D, 'admin');
  const r = ok(await x.reg.call(x.ctx, 'weeklyConfirmOverview', [adm, {}]));
  assert.equal(r.summary.expected, 2); assert.equal(r.summary.CONFIRMED, 1); assert.equal(r.summary.NEEDS_FOLLOW_UP, 1); assert.equal(r.summary.ON_LEAVE, 1); assert.equal(r.summary.rate, 50);
  assert.equal(r.previous.rate, 50); assert.equal(r.rows.find((x2: any) => x2.name === 'Kavi').previousStatus, 'NEEDS_FOLLOW_UP');
  assert.deepEqual(r.followUps, ['kavi_aps8002' + D]);
  assert.equal(r.rows.find((x2: any) => x2.name === 'Kavi').rate4, 0); assert.equal(r.rows.find((x2: any) => x2.name === 'Kavi').category, 'Friendly Follow-up Recommended');
  assert.equal(r.rows.find((x2: any) => x2.name === 'Priya').category, 'Excellent');
  const by = async (f: any) => ok(await x.reg.call(x.ctx, 'weeklyConfirmOverview', [adm, f])).rows.map((y: any) => y.name);
  assert.deepEqual(await by({ status: 'NEEDS_FOLLOW_UP' }), ['Kavi']); assert.deepEqual(await by({ nilai: 'NILAI 3' }), ['Lakshmi', 'Priya']);
  assert.deepEqual(await by({ email: '8002' }), ['Kavi']); assert.deepEqual(await by({ teacher: 'pri' }), ['Priya']); assert.deepEqual(await by({ className: 'sun 10' }), ['Kavi']);
  assert.deepEqual(await by({ vp: 'vp_aps7001' + D }), ['Lakshmi', 'Priya']);
  assert.deepEqual((await by({ weekId: 'WK-2026-12-11' })).sort(), ['Kavi', 'Priya']);
});

test('scheduled e-mails: open / friendly / final to waiting teachers only, once each (idempotent), stop after confirming, none outside the window', async () => {
  const x = setup();
  await x.p.tick(); await x.p.tick();
  assert.deepEqual(x.sent.map((m) => m.to[0]).sort(), ['kavi_aps8002' + D, 'priya_aps8001' + D]); // not Lakshmi (approved leave)
  assert.match(x.sent[0].subject, /Weekly availability check-in · Week of Dec 18/);
  assert.match(x.sent[0].html, /Click to Confirm – I’m Available/);
  x.teachers[0].classes[0].status = 'confirmed'; x.p.forget(); // Priya answers on the class card
  x.at(TUE_OPEN + 5 * 3_600_000); await x.p.tick(); assert.equal(x.sent.length, 2); // between the slots: nothing
  x.at(THU + 60_000); await x.p.tick(); await x.p.tick();
  assert.deepEqual(x.sent.slice(2).map((m) => m.to[0] + ' ' + m.subject.split(':')[0]), ['kavi_aps8002' + D + ' Friendly reminder']);
  x.at(FRI_NOON + 60_000); await x.p.tick();
  assert.match(x.sent[3].subject, /^Final friendly reminder/); assert.equal(x.sent.length, 4);
  assert.equal((await x.store.getWeek('kavi_aps8002' + D, WK))!.reminderStage, 3);
  assert.equal((await x.store.getWeek('priya_aps8001' + D, WK))!.status, 'CONFIRMED');
});

test('Apps Script reminder still on → Azure sends nothing; reminders off → nothing; a failed e-mail is tried again on the next run', async () => {
  const a = setup({ arOn: true }); await a.p.tick(); assert.equal(a.sent.length, 0);
  const b = setup({ env: { APS_AVAILABILITY_REMINDER_ENABLED: 'off' } }); const r = await b.p.tick(); assert.equal(b.sent.length, 0); assert.ok(r.did.includes('reminders off'));
  let fail = true; const c = setup({ failMail: () => fail });
  await c.p.tick(); assert.equal(c.sent.length, 0); assert.ok(c.store.log.some((e) => e.event === 'REMINDER' && e.result === 'FAILED'));
  fail = false; await c.p.tick(); assert.equal(c.sent.length, 2);
});

test('after the deadline: Needs Follow-up, one HM / VP notice each (their classes only), one admin summary — once', async () => {
  const x = setup();
  x.teachers[1].classes.forEach((k) => (k.status = 'confirmed')); // Kavi answered
  x.at(DEADLINE + 60_000); await x.p.tick(); await x.p.tick();
  assert.equal((await x.store.getWeek('priya_aps8001' + D, WK))!.status, 'NEEDS_FOLLOW_UP'); assert.ok((await x.store.getWeek('priya_aps8001' + D, WK))!.followUpAt);
  const to = x.sent.map((m) => m.to.join(',') + ' | ' + m.subject).sort();
  assert.deepEqual(to, ['hm' + D + ' | Teachers who may need a friendly follow-up · Week of Dec 18 - Dec 20, 2026 (HM)', 'office' + D + ' | Weekly availability summary · Week of Dec 18 - Dec 20, 2026',
    'vp_aps7001' + D + ' | Teachers who may need a friendly follow-up · Week of Dec 18 - Dec 20, 2026 (VP)']);
  assert.match(x.sent.find((m) => m.to[0] === 'vp_aps7001' + D)!.text, /Priya/);
  // a late answer is thanked, not counted as on time
  x.teachers[0].classes[0].status = 'confirmed'; x.p.forget(); await x.p.tick();
  assert.equal((await x.store.getWeek('priya_aps8001' + D, WK))!.status, 'LATE_CONFIRMED');
  assert.equal(x.sent.length, 3);
});

test('Send Friendly Reminder: scoped, waiting teachers only, once per 12 hours; Admin confirm needs a reason and is audited', async () => {
  const x = setup();
  const vp = await x.as('vp_aps7001' + D, 'headmaster');
  const r1 = ok(await x.reg.call(x.ctx, 'weeklyConfirmRemind', [vp, ['priya_aps8001' + D, 'kavi_aps8002' + D, 'leave_aps8003' + D]]));
  assert.equal(r1.sent, 1); assert.deepEqual(r1.skipped.map((s: any) => s.why), ['Not one of your teachers this week', 'Already responded (On approved leave)']);
  assert.match(x.sent[0].html, /Head Master \/ Vice Principal asked us/);
  assert.equal(ok(await x.reg.call(x.ctx, 'weeklyConfirmRemind', [vp, ['priya_aps8001' + D]])).already, 1);
  const adm = await x.as('admin' + D, 'admin');
  assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmAdminConfirm', [adm, 'kavi_aps8002' + D, 'ok'])), /short reason/);
  const a = ok(await x.reg.call(x.ctx, 'weeklyConfirmAdminConfirm', [adm, 'kavi_aps8002' + D, 'Confirmed by phone with HM']));
  assert.equal(a.status, 'ADMIN_CONFIRMED');
  const w = (await x.store.getWeek('kavi_aps8002' + D, WK))!; assert.equal(w.reason, 'Confirmed by phone with HM'); assert.equal(w.confirmedBy, 'admin' + D);
  x.p.forget(); await x.p.sync(WK, { fresh: true }); assert.equal((await x.store.getWeek('kavi_aps8002' + D, WK))!.status, 'ADMIN_CONFIRMED'); // kept
  const log = ok(await x.reg.call(x.ctx, 'weeklyConfirmAudit', [adm, { event: 'ADMIN_CONFIRM' }])).rows;
  assert.equal(log[0].reason, 'Confirmed by phone with HM'); assert.equal(log[0].newStatus, 'ADMIN_CONFIRMED');
  assert.match(ok(await x.reg.call(x.ctx, 'weeklyConfirmRemind', [adm, ['kavi_aps8002' + D]])).skipped[0].why, /Already responded \(Confirmed by admin\)/);
});

test('earlier weeks are rebuilt once from the class answers; weeks with no answers (no school) are skipped; teacher history + rates', async () => {
  const x = setup();
  x.history['WK-2026-12-11'] = [{ email: 'priya_aps8001' + D, name: 'Priya', classes: [cls('101', 'NILAI 3 - EF | FRI 6:30 - 8:00 PM EST | AY26-27', 'confirmed')] }, { email: 'kavi_aps8002' + D, name: 'Kavi', classes: [cls('102', 'NILAI 1 - EA | SAT 10:00 - 11:30 AM EST | AY26-27')] }];
  x.history['WK-2026-12-04'] = [{ email: 'priya_aps8001' + D, name: 'Priya', classes: [cls('101', 'NILAI 3 - EF | FRI 6:30 - 8:00 PM EST | AY26-27')] }]; // nobody answered → no school
  assert.equal(await x.p.backfill(), 2); assert.equal(await x.p.backfill(), 0);
  assert.equal((await x.store.getWeek('kavi_aps8002' + D, 'WK-2026-12-11'))!.status, 'NEEDS_FOLLOW_UP');
  assert.equal((await x.store.weeksOf('WK-2026-12-04')).length, 0);
  const pr = await x.as('priya_aps8001' + D, 'teacher');
  const h = ok(await x.reg.call(x.ctx, 'weeklyConfirmMine', [pr]));
  assert.equal(h.rate4, 100); assert.equal(h.category, 'Excellent'); assert.deepEqual(h.weeks.map((w: any) => w.status), ['PENDING', 'CONFIRMED']);
});

test('volunteer-friendly wording: none of the forbidden words in the page, the e-mails or the server messages; no SMS / WhatsApp', () => {
  const files = ['public/aps-weekly-confirm.js', 'src/participation/service.ts', 'src/api/endpoints/weeklyConfirm.ts', 'src/participation/plan.ts'].map((f) => readFileSync(join(__dirname, '..', '..', f), 'utf8'));
  for (const s of files) {
    assert.doesNotMatch(s, /complian|non-complian|at risk|at-risk|overdue|violation|whatsapp|\bsms\b|twilio/i);
  }
});

test('the page: banner + tab script only when switched on; the shim allows only weeklyConfirm* calls', async () => {
  const shim = readFileSync(join(__dirname, '..', '..', 'public/aps-gas-shim.js'), 'utf8');
  assert.match(shim, /window\.apsWeeklyConfirm = \{[\s\S]*?\^weeklyConfirm\[A-Za-z\]\+\$/);
  const src = readFileSync(join(__dirname, '..', '..', 'src/web/render.ts'), 'utf8');
  assert.match(src, /v\.weeklyConfirm \? '<script src="\/aps-weekly-confirm\.js" defer><\/script>' : ''/);
});

test('v0.62.0 speed: student → no week plan built; banners share one sync for 20 s; a 1–10 min old plan answered at once and rebuilt in the background; a class-card save shows at once', async () => {
  const x = setup();
  const meena = await x.as('meena_aps5555' + D, 'student');
  const s0 = ok(await x.reg.call(x.ctx, 'weeklyConfirmStatus', [meena]));
  assert.equal(s0.mine, null); assert.equal(s0.showBanner, false); assert.equal(x.plans(), 0, 'student: no plan built');
  const kavi = await x.as('kavi_aps8002' + D, 'teacher'), pr = await x.as('priya_aps8001' + D, 'teacher');
  await Promise.all([x.reg.call(x.ctx, 'weeklyConfirmStatus', [kavi]), x.reg.call(x.ctx, 'weeklyConfirmStatus', [pr])]);
  assert.equal(x.plans(), 1, 'one plan for both banners');
  x.at(TUE_OPEN + 60_000 + 5 * 60_000); // 5 min later: answered at once from the old plan, a fresh one is built in the background
  const before = x.plans();
  assert.equal(ok(await x.reg.call(x.ctx, 'weeklyConfirmStatus', [kavi])).mine.status, 'PENDING');
  await new Promise((r) => setImmediate(r));
  assert.equal(x.plans(), before + 1, 'rebuilt in the background');
  // the existing class-card save (Azure writes.ts calls forget()) → the next banner reads the new answer
  x.teachers[1].classes.forEach((c) => { c.status = 'confirmed'; }); x.p.forget();
  assert.equal(ok(await x.reg.call(x.ctx, 'weeklyConfirmStatus', [kavi])).mine.status, 'CONFIRMED');
  x.at(TUE_OPEN + 60_000 + 20 * 60_000); // more than 10 min: waits for a fresh plan (never older than 10 min)
  const b2 = x.plans(); await x.reg.call(x.ctx, 'weeklyConfirmStatus', [kavi]); assert.equal(x.plans(), b2 + 1);
});
