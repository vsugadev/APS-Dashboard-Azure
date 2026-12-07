/** v0.45.0 — getAttendanceInsights (Ask Suga operational answers) + BOD on the agent API + whoami label / scope. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attendanceInsights, INSIGHT_ROLES } from '../src/api/endpoints/attendanceInsights';
import { AGENT_READS, AGENT_ROLES } from '../src/api/agentApi';

const W1 = 'WK-2026-11-27', W2 = 'WK-2026-12-04';
const row = (o: any) => ({ weekNo: o.weekOf === W2 ? 13 : 12, className: 'NILAI 2 - A', courseId: 'c1', activeMinutes: o.status === 'ABSENT' ? 0 : 60, ...o });
function data() {
  const rows: any[] = [];
  const dates = ['2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28', '2026-12-05'];
  dates.forEach((d, i) => {
    const w = d >= '2026-12-01' ? W2 : W1;
    rows.push(row({ date: d, weekOf: w, role: 'TEACHER', personName: 'Priya', email: 'priya_aps1@x.org', status: d === '2026-12-05' ? 'ABSENT' : 'PRESENT', overrideReason: d === '2026-12-05' ? 'Sick leave' : '' }));
    rows.push(row({ date: d, weekOf: w, role: 'STUDENT', personName: 'Meena', email: 'meena_aps2@x.org', status: 'ABSENT' }));
    rows.push(row({ date: d, weekOf: w, role: 'STUDENT', personName: 'Arun', email: 'arun_aps3@x.org', status: i === 0 ? 'ABSENT' : 'PRESENT' }));
  });
  rows.push(row({ date: '2026-12-05', weekOf: W2, role: 'TEACHER', personName: 'On Call', email: 'tcs_oncall1@x.org', status: 'PRESENT' }));
  rows.push(row({ date: '2026-12-05', weekOf: W2, courseId: 'c2', className: 'NILAI 3 - B', role: 'TEACHER', personName: 'Ravi', email: 'ravi_aps4@x.org', status: 'ABSENT' }));
  rows.push(row({ date: '2026-12-05', weekOf: W2, courseId: 'c2', className: 'NILAI 3 - B', role: 'STUDENT', personName: 'Kavi', email: 'kavi_aps5@x.org', status: 'ABSENT' }));
  return rows;
}

test('insights: students over the threshold, the latest week, teacher absences with reason and substitute, classes not conducted', () => {
  const r = attendanceInsights(data(), {});
  assert.equal(r.threshold, 4);
  assert.deepEqual(r.students.map((s) => [s.name, s.absent, s.classes, s.attendancePct]), [['Meena', 5, 5, 0]], 'only Meena missed 4+ (Arun 1)');
  assert.equal(r.week!.weekOf, W2, 'the latest week by default');
  assert.deepEqual(r.week!.totals, { classes: 2, sessions: 2, conducted: 1, notConducted: 1, teacherAbsences: 2, studentAbsences: 2, studentRows: 3 });
  const priya = r.teacherConcerns.find((t) => t.teacher === 'Priya')!, ravi = r.teacherConcerns.find((t) => t.teacher === 'Ravi')!;
  assert.equal(priya.reason, 'Sick leave'); assert.equal(priya.substitute, 'On Call'); assert.equal(priya.classConducted, true);
  assert.equal(ravi.substitute, ''); assert.equal(ravi.classConducted, false);
  assert.ok(!r.teacherConcerns.some((t) => /tcs_/.test(t.email)), 'on-call accounts are never listed as absent');
  assert.equal(r.weeks.length, 2);
});

test('insights: one day, another week, threshold; empty data', () => {
  const r = attendanceInsights(data(), { date: '2026-11-28', weekOf: W1, threshold: 1 });
  assert.equal(r.day!.totals.sessions, 1); assert.equal(r.day!.totals.teacherAbsences, 0);
  assert.equal(r.week!.weekOf, W1); assert.equal(r.studentsAtRisk, 3);
  const e = attendanceInsights([], {});
  assert.equal(e.week, null); assert.deepEqual(e.students, []); assert.equal(e.schoolYear.sessions, 0);
});

test('v0.52.0: students absent in the week (or day), with class and course id; sessions carry courseId', () => {
  const r = attendanceInsights(data(), {});
  assert.deepEqual(r.weekAbsentStudents.map((x) => [x.name, x.className, x.courseId, x.date]), [['Meena', 'NILAI 2 - A', 'c1', '2026-12-05'], ['Kavi', 'NILAI 3 - B', 'c2', '2026-12-05']]);
  assert.equal(r.weekAbsentCount, 2); assert.ok(r.week!.sessions.every((s: any) => s.courseId));
  const d = attendanceInsights(data(), { date: '2026-11-07', weekOf: W1 });
  assert.deepEqual(d.weekAbsentStudents.map((x) => x.name).sort(), ['Arun', 'Meena'], 'one day only');
});

test('agent API: BOD may use Ask Suga reads; the insights read is on the list; students never get insights', () => {
  assert.ok(AGENT_ROLES.includes('vcfo_amchsts_bod'));
  assert.ok(AGENT_READS.includes('getAttendanceInsights'));
  assert.ok(!INSIGHT_ROLES.includes('student'));
});
