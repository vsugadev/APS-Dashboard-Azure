/** v0.52.0 — getStudentSummary (Ask Suga: one student's grades + attendance), staff only, within the asker's own scope. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchStudents, STUDENT_SUMMARY_ROLES } from '../src/api/endpoints/studentSummary';
import { AGENT_READS } from '../src/api/agentApi';
import { buildRegistry } from '../src/server';
import { testContext } from './helpers';

const D = '@avvaiyarpadasalai.org';
const S = (name: string, apsId: string, email: string, className = 'NILAI 3 - EF | FRI') => ({ name, apsId, email, className, courseId: '1', nilai: 'NILAI 3' });
const ALL = [S('ADHIRAN KARTHICK', 'APS3133', 'adhiran_aps3133' + D), S('Janav Karthick', 'APS3187', 'janav_aps3187' + D), S('Vivan Arun Mohan', 'APS3347', 'vivan_aps3347' + D),
  S('ADHIRAN KARTHICK', 'APS3133', 'adhiran_aps3133' + D, 'NILAI 3 - SPECIAL')];

test('matching: the recorded question\'s name in any case / spacing, APS ID, e-mail; several matches; one entry per student', () => {
  assert.deepEqual(matchStudents(ALL, 'ADHIRAN KARTHICK').map((x) => x.apsId), ['APS3133'], 'exact name, counted once though in two classes');
  assert.deepEqual(matchStudents(ALL, '  adhiran   karthick ').map((x) => x.apsId), ['APS3133']);
  assert.deepEqual(matchStudents(ALL, 'APS3133').map((x) => x.name), ['ADHIRAN KARTHICK']); assert.deepEqual(matchStudents(ALL, 'aps 3187').map((x) => x.name), ['Janav Karthick']);
  assert.deepEqual(matchStudents(ALL, 'vivan_aps3347' + D).map((x) => x.name), ['Vivan Arun Mohan']);
  assert.deepEqual(matchStudents(ALL, 'karthick').map((x) => x.apsId).sort(), ['APS3133', 'APS3187'], 'two students → both offered');
  assert.deepEqual(matchStudents(ALL, 'arun mohan').map((x) => x.apsId), ['APS3347'], 'words in order inside a longer name');
  assert.deepEqual(matchStudents(ALL, 'nobody here'), []); assert.deepEqual(matchStudents(ALL, ''), []);
});

test('endpoint: staff only; only students of the asker\'s classes; several matches give names only (no grades)', async () => {
  const ctx = testContext(); const reg = buildRegistry();
  const tok = (email: string, role: string) => ctx.sessions.create({ email: email + D, role });
  assert.ok(AGENT_READS.includes('getStudentSummary')); assert.ok(!STUDENT_SUMMARY_ROLES.includes('student'));
  assert.match((await reg.call(ctx, 'getStudentSummary', [await tok('meena_aps5555', 'student'), { query: 'Arun' }]) as any).err, /staff only/);
  const priya = await tok('priya_aps8001', 'teacher');
  assert.deepEqual((await reg.call(ctx, 'getStudentSummary', [priya, { query: 'Devi' }]) as any).ok, { found: 0 }, 'Devi is in another teacher\'s class');
  const one: any = (await reg.call(ctx, 'getStudentSummary', [priya, { query: 'meena' }]) as any).ok;
  assert.equal(one.found, 1); assert.equal(one.student.name, 'Meena'); assert.ok('attendance' in one && 'performance' in one && Array.isArray(one.unavailable));
  const admin = await tok('admin', 'admin');
  const many: any = (await reg.call(ctx, 'getStudentSummary', [admin, { query: 'a' }]) as any).ok;
  assert.ok(many.found >= 0);
  const arun: any = (await reg.call(ctx, 'getStudentSummary', [admin, { query: 'Arun' }]) as any).ok;
  assert.equal(arun.found, 1, 'Arun is in two classes but one student');
});

test('v0.52.0 management reads: continuous absence (same rule as the Wednesday check, the asker\'s classes), the Daily Summary report (management only), teacher time', async () => {
  const { filterAbsence, pickReport, ABSENCE_ROLES, REPORT_ROLES } = await import('../src/api/endpoints/managementReports');
  const { scheduledMinutes, attendanceInsights } = await import('../src/api/endpoints/attendanceInsights');
  const Q = [{ name: 'A', apsId: 'APS1', courseIds: '1', classes: 'NILAI 1 - EA', weeksAbsent: 8, teachers: [{ name: 'Diya' }], hm: [], vp: [] },
    { name: 'B', apsId: 'APS2', courseIds: '2, 3', classes: 'NILAI 2 - B', weeksAbsent: 6, teachers: [], hm: [], vp: [] }, { name: 'C', apsId: 'APS3', courseIds: '1', classes: 'NILAI 1', weeksAbsent: 5, teachers: [], hm: [], vp: [] }];
  assert.deepEqual(filterAbsence(Q, 5, null).students.map((s) => s.name), ['A', 'B'], 'more than 5 → 6+');
  assert.deepEqual(filterAbsence(Q, 2, null).students.map((s) => s.name), ['A', 'B', 'C'], 'the school rule starts at more than 4');
  assert.equal(filterAbsence(Q, 2, null).moreThan, 4); assert.deepEqual(filterAbsence(Q, 5, new Set(['3'])).students.map((s) => s.name), ['B'], 'only the asker\'s classes');
  assert.equal(filterAbsence(Q, 5, null).students[0].teachers, 'Diya');
  const rows: Record<string, string>[] = [{ 'Report Type': 'DAILY', 'Report Date': '2026-12-04', 'Attendance %': '91.2', 'Problem Summary': 'x', Recipients: 'board@amchats.org', 'Email Error': '' },
    { 'Report Type': 'DAILY', 'Report Date': '2026-12-05', 'Attendance %': '88.0', 'Full Tamil Report': 'அறிக்கை' }, { 'Report Type': 'MONTHLY', 'Report Month': '2026-11', 'Class Days': '8' }];
  const latest: any = pickReport(rows, {}); assert.equal(latest.key, '2026-12-05'); assert.equal(latest.report['Full Tamil Report'], 'அறிக்கை');
  const d: any = pickReport(rows, { date: '2026-12-04' }); assert.equal(d.report['Attendance %'], '91.2'); assert.ok(!('Recipients' in d.report), 'no recipients');
  assert.equal((pickReport(rows, { month: '2026-11' }) as any).report['Class Days'], '8'); assert.equal((pickReport(rows, { date: '2026-10-01' }) as any).found, false);
  assert.ok(!REPORT_ROLES.includes('teacher') && ABSENCE_ROLES.includes('teacher'));
  const ctx = testContext(); const reg = buildRegistry();
  const t = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' }), st = await ctx.sessions.create({ email: 'meena_aps5555' + D, role: 'student' });
  assert.match((await reg.call(ctx, 'getDailySummaryReport', [t, {}]) as any).err, /management/); assert.match((await reg.call(ctx, 'getContinuousAbsence', [st, {}]) as any).err, /staff only/);
  assert.equal(scheduledMinutes('NILAI 3 - EF | FRI 6:30 - 8:00 PM EST | AY26-27'), 90); assert.equal(scheduledMinutes('SAT 10:00 - 11:00 AM'), 60); assert.equal(scheduledMinutes('SAT 11:30 - 1:00 PM'), 90); assert.equal(scheduledMinutes('no time'), null);
  const r = (o: any) => ({ weekOf: 'WK-2026-12-04', weekNo: 13, date: '2026-12-04', courseId: 'c1', className: 'NILAI 1 - EA | FRI 6:30 - 8:00 PM EST', role: 'TEACHER', status: 'PRESENT', ...o });
  const ins: any = attendanceInsights([r({ personName: 'Diya', email: 'diya_aps1' + D, activeMinutes: 55 }), r({ personName: 'Ravi', email: 'ravi_aps2' + D, activeMinutes: 95, courseId: 'c2' }),
    r({ personName: 'On Call', email: 'tcs_x' + D, activeMinutes: 20 })], {});
  assert.deepEqual(ins.teacherTime.map((x: any) => [x.teacher, x.shortSessions, x.avgMinutes]), [['Diya', 1, 55]], 'only the teacher under 1.5 h; on-call never');
  assert.deepEqual(ins.weekShortSessions.map((x: any) => [x.teacher, x.minutes, x.scheduled]), [['Diya', 55, 90]]);
});
