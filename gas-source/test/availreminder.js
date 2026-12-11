// r166 — Class Teacher Availability REMINDER (node test/availreminder.js). Plan: docs/AVAILABILITY_REMINDER_PLAN.md
const assert = require('assert');
const vm = require('vm');
const { build } = require('./gradingfixture');
let pass = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('ok  ' + name); } catch (e) { console.error('FAIL ' + name + '\n' + (e.stack || e)); process.exitCode = 1; } };
const D = '@avvaiyarpadasalai.org';
// Oct 2026 (EDT, UTC-4): Mon 5, Tue 6, Wed 7, Thu 8, Fri 9, Sat 10, Sun 11.  Week WK-2026-10-09.
const TUE_1905 = new Date('2026-10-06T23:05:00Z'), TUE_2105 = new Date('2026-10-07T01:05:00Z'), WED_1905 = new Date('2026-10-07T23:05:00Z'),
  FRI_1205 = new Date('2026-10-09T16:05:00Z'), FRI_1910 = new Date('2026-10-09T23:10:00Z'), MON_1905 = new Date('2026-10-05T23:05:00Z');

function setup(props) {
  const F = build({ props: Object.assign({ TICKET_MAIL_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: 'aps-mailer@aps-proj.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----K' }) }, props || {}) });
  const { env, cls } = F;
  env.ctx.Utilities.computeRsaSha256Signature = () => [1, 2, 3];
  const courses = cls.courses.filter(c => /AY2[56]-2[67]$/.test(c.name)).map(c => ({ id: c.id, name: c.name, section: '',
    teachers: (cls.teachers[c.id] || []).filter(x => !/tech support/i.test(x.profile.name.fullName)).map(x => ({ name: x.profile.name.fullName, email: x.profile.emailAddress })),
    students: (cls.students[c.id] || []).map(x => ({ name: x.profile.name.fullName, email: x.profile.emailAddress })) }));
  env.ctx.__courses = courses;
  vm.runInContext('readAllCoursesFromCache_ = function () { return JSON.parse(JSON.stringify(__courses)); };', env.ctx);
  const mails = () => env.stats.mails.filter(m => /Class Teacher Availability/.test(m.subject) && !/Weekly Class Teacher Availability Report/.test(m.subject));
  const log = () => { const sh = env.wb.getSheetByName('Teacher_Availability_Reminder_Log'); return sh ? sh.data.slice(1) : []; };
  const answer = (courseId, email, status, alt) => { const av = F.G.getOrCreateTeacherAvailabilitySheet_(); const c = courses.find(x => x.id === courseId);
    av.appendRow(['WK-2026-10-09', email, 'X', courseId, c.name, '', status, alt || '', '', '', '']); env.ctx.CacheService.getScriptCache().removeAll && env.ctx.CacheService.getScriptCache().removeAll([]); };
  return Object.assign(F, { courses, mails, log, answer, on: () => { env.props.APS_AVAIL_REMINDER_ENABLED = 'true'; } });
}
const TA = 'teachera_aps101' + D, TB = 'teacherb_aps102' + D;

t('off by default: nothing is sent; not a reminder day (Mon) → nothing', () => {
  const F = setup();
  assert.match(JSON.stringify(F.G.arRun_(TUE_1905, 'trigger', {})), /OFF/);
  F.on(); assert.match(JSON.stringify(F.G.arRun_(MON_1905, 'trigger', {})), /NOT_A_REMINDER_DAY/);
  assert.strictEqual(F.mails().length, 0);
});

t('Tue 7 PM: one email per teacher listing only their Not Set classes; Available / Not Available get none; From donotreply@', () => {
  const F = setup(); F.on();
  F.answer('8002', TA, 'confirmed');                 // TA: NILAI 3 - EA confirmed → only NILAI 3 - EF left
  F.answer('9002', 'tx2_aps302' + D, 'not_available', 'parent_teacher_arranged'); // Teacher X2: Not Available → no reminder
  F.answer('9003', 'tx3_aps303' + D, 'confirmed');   // Teacher X3: Available → no reminder
  const r = F.G.arRun_(TUE_1905, 'trigger', {});
  assert.strictEqual(r.failed, 0, JSON.stringify(r));
  const ms = F.mails(), to = e => ms.filter(m => m.to === e);
  assert.strictEqual(to(TA).length, 1); assert.strictEqual(to(TB).length, 1);
  assert.strictEqual(to('tx2_aps302' + D).length, 0, 'Not Available → no reminder'); assert.strictEqual(to('tx3_aps303' + D).length, 0, 'Available → no reminder');
  assert.strictEqual(to('tx1_aps301' + D).length, 1);
  const a = to(TA)[0], body = a.htmlBody || a.body || '';
  assert.strictEqual(a.subject, 'Action Required: Please Confirm Your Class Teacher Availability');
  assert.match(a.from, /donotreply@avvaiyarpadasalai\.org/); assert.strictEqual(a.cc, '', 'no CC');
  assert.ok(/NILAI 3 - EF/.test(body) && !/NILAI 3 - EA/.test(body), 'only the Not Set class');
  assert.ok(/Not Set/.test(body) && /If you are NOT available this week/.test(body) && /Parent Teacher Arranged/.test(body) && /Need HM Support/.test(body));
  assert.ok(/Fri 10\/09/.test(body), 'class day + date');
  const b = to(TB)[0].htmlBody || ''; ['NILAI 4 - AB', 'MAZHALAI - CB', 'NILAI 5 - AA', 'NILAI 8 - AB'].forEach(n => assert.ok(b.includes(n), 'TB: all unset classes in ONE email: ' + n));
  assert.strictEqual(r.sent, ms.length);
  const L = F.log(); assert.ok(L.some(x => x[3] === TA && x[6] === 'SENT' && x[5] === 'NILAI 3 - EF'));
});

t('fresh check: confirmed between reminders → no further reminder; already reminded today → not again', () => {
  const F = setup(); F.on();
  F.G.arRun_(TUE_1905, 'trigger', {}); const n1 = F.mails().length;
  const again = F.G.arRun_(TUE_2105, 'manual', {}); // same day (Tue 9 PM ET)
  assert.strictEqual(F.mails().length, n1, 'not twice on one day'); assert.ok(again.skipped >= n1);
  ['8001', '8002'].forEach(id => F.answer(id, TA, 'confirmed'));
  F.G.arRun_(WED_1905, 'trigger', {});
  assert.strictEqual(F.mails().filter(m => m.to === TA).length, 1, 'TA confirmed on Tuesday night → no Wednesday reminder');
  assert.strictEqual(F.mails().filter(m => m.to === TB).length, 2, 'TB still unset → reminded again on Wednesday');
});

t('approved leave on the class date → skipped and logged; missing teacher email → skipped and logged', () => {
  const F = setup(); F.on();
  const lv = F.env.wb.insertSheet('APS_LEAVE_REQUESTS'); const H = F.G.LV_HEADER_.slice ? Array.from(F.G.LV_HEADER_) : F.G.LV_HEADER_;
  const row = H.map(h => ({ Leave_ID: 'L1', User_Email: 'tx1_aps301' + D, Role: 'teacher', Leave_Start_Date: '2026-10-08', Leave_End_Date: '2026-10-12', Status: 'APPROVED' }[h] || ''));
  lv.data = [H, row];
  // a class with no usable teacher email
  F.courses.push({ id: '7777', name: 'NILAI 2 - ZZ | SAT 12:00 - 1:30 PM EST | AY26-27', section: '', teachers: [], students: [] }); F.env.ctx.__courses = F.courses;
  const r = F.G.arRun_(TUE_1905, 'trigger', {});
  assert.strictEqual(F.mails().filter(m => m.to === 'tx1_aps301' + D).length, 0, 'on approved leave → no reminder');
  const L = F.log();
  assert.ok(L.some(x => x[3] === 'tx1_aps301' + D && x[6] === 'SKIPPED' && x[7] === 'APPROVED_LEAVE'));
  assert.ok(L.some(x => x[5] === 'NILAI 2 - ZZ' && x[6] === 'SKIPPED' && x[7] === 'NO_VALID_EMAIL'));
  assert.ok(r.skipped >= 2);
});

t('Friday: classes that already started are left out (the job runs at 12 PM; checked at 7:10 PM)', () => {
  const F = setup(); F.on();
  const noon = JSON.parse(JSON.stringify(F.G.arPlan_(FRI_1205, {})));
  const ta = noon.teachers.find(x => x.email === TA); assert.deepStrictEqual(ta.classes.map(c => c.short), ['NILAI 3 - EF', 'NILAI 3 - EA'], 'Fri 6:30 PM and Sat class, nothing started at noon');
  const eve = JSON.parse(JSON.stringify(F.G.arPlan_(FRI_1910, {})));
  assert.deepStrictEqual(eve.teachers.find(x => x.email === TA).classes.map(c => c.short), ['NILAI 3 - EA'], 'Fri 6:30 PM class already started');
  assert.ok(eve.skipped.some(x => x.email === TA && x.reason === 'CLASS_ALREADY_STARTED'));
});

t('weekly scheduler: Tue / Wed / Thu 7 PM and Fri 12 PM entries; runs once per slot through wjRun_', () => {
  const F = setup(); F.on();
  const ids = ['AVAIL_REMINDER_TUE', 'AVAIL_REMINDER_WED', 'AVAIL_REMINDER_THU', 'AVAIL_REMINDER_FRI'];
  assert.deepStrictEqual(ids.map(id => { const j = F.G.wjJob_(id); return [j.dow, j.hour]; }), [[2, 19], [3, 19], [4, 19], [5, 12]]);
  F.env.props.APS_WEEKLY_JOBS_STATE = JSON.stringify({ installedAt: '2026-10-01 00:00:00', jobs: {} });
  const r1 = F.G.wjRun_(TUE_1905, 'trigger', { only: 'AVAIL_REMINDER_TUE' }); assert.strictEqual(r1.ran[0].result, 'OK');
  const n = F.mails().length; assert.ok(n > 0);
  F.G.wjRun_(new Date('2026-10-07T00:05:00Z'), 'trigger', { only: 'AVAIL_REMINDER_TUE' }); assert.strictEqual(F.mails().length, n, 'once per slot');
});

t('Admin controls: switch on / off and "send a test to me" (Admin only; nothing to teachers)', () => {
  const F = setup();
  const ad = F.tok('admin@aps.org', 'admin'), te = F.tok(TA, 'teacher');
  assert.throws(() => F.G.setAvailabilityReminderEnabled(te, true), /Only an Admin/);
  assert.throws(() => F.G.sendAvailabilityReminderTest(te), /Only an Admin/);
  assert.strictEqual(F.G.setAvailabilityReminderEnabled(ad, true).enabled, true); assert.strictEqual(F.env.props.APS_AVAIL_REMINDER_ENABLED, 'true');
  assert.strictEqual(F.G.setAvailabilityReminderEnabled(ad, false).enabled, false);
  const r = JSON.parse(JSON.stringify(F.G.sendAvailabilityReminderTest(ad)));
  const ms = F.mails(); assert.strictEqual(ms.length, 1); assert.strictEqual(ms[0].to, 'admin@aps.org'); assert.match(ms[0].subject, /^\[TEST\] /);
  assert.ok(r.wouldRemind.length > 0 && r.wouldRemind.some(x => x.email === TA));
  assert.throws(() => F.G.sendAvailabilityReminderTest(ad), /less than a minute/);
  const v = JSON.parse(JSON.stringify(F.G.getClassTeacherAvailabilityView(ad)));
  assert.strictEqual(v.reminder.enabled, false); assert.match(v.reminder.schedule, /Fri 12 PM/);
  assert.ok(!('reminder' in JSON.parse(JSON.stringify(F.G.getClassTeacherAvailabilityView(te)))), 'teachers do not get the reminder controls');
});

t('a failed send is logged, the run continues with the other teachers', () => {
  const F = setup({}); F.on();
  let n = 0; const orig = F.G.apsGmailSend_;
  F.G.apsGmailSend_ = (p, m) => (++n === 1 ? { ok: false, error: 'boom' } : orig(p, m));
  vm.runInContext('void 0', F.env.ctx);
  const r = F.G.arRun_(TUE_1905, 'trigger', {});
  assert.strictEqual(r.failed, 1); assert.ok(r.sent > 0);
  assert.ok(F.log().some(x => x[6] === 'FAILED' && x[7] === 'boom'));
  F.G.apsGmailSend_ = orig;
});

console.log(pass + ' passed');
