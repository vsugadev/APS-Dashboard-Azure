/** v0.67.0 — Live Class Board: classes in session by class timing, problems first, Primary / On-Call teacher, Nilai scope, e-mail. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { boardWithScope, coverMail } from '../src/api/endpoints/liveBoard';

const D = '@avvaiyarpadasalai.org';
const course = (id: string, name: string, teacher: string, students: string[], meet = 'https://meet.google.com/abc-defg-hij') =>
  ({ id, name, courseState: 'ACTIVE', teachers: [{ email: teacher, name: teacher.split('_')[0] }], students: students.map((e) => ({ email: e })), meetLink: meet });
const S = (temps: any[] = [], override: any = {}) => ({ getClassStatusOverrideMap_: () => override, applyMeetLinks_: () => undefined, primaryTeacherOf_: (c: any) => c.teachers[0],
  ttmRows_: () => temps, ttmToday_: () => '2026-12-19', normalizeEmail_: (e: unknown) => String(e || '').toLowerCase(),
  ttmTcsList_: () => [{ email: 'vigneshpriyanka_aps8105' + D, name: 'VigneshPriyanka P R' }] });
const NOW = Date.parse('2026-12-19T17:20:00Z'); // Sat 12:20 PM ET

test('board: in-session classes by class timing; states; problems first; scope', () => {
  const cs = [
    course('a', 'NILAI 1 - LD | SAT 12:00 - 1:30 PM EST | AY26-27', 'dhanasri_aps8051' + D, ['s1' + D, 's2' + D]),
    course('b', 'NILAI 2 - LA | SAT 12:00 - 1:30 PM EST | AY26-27', 'tharegha_aps756' + D, ['s3' + D]),
    course('c', 'NILAI 7 - LA | SAT 12:00 - 1:30 PM EST | AY26-27', 'arun_aps865' + D, ['s4' + D]),
    course('d', 'NILAI 3 - LB | SAT 12:00 - 1:30 PM EST | AY26-27', 'divya_aps864' + D, ['s5' + D]),
    course('e', 'NILAI 3 - EF | FRI 6:30 - 8:00 PM EST | AY26-27', 'priya_aps8001' + D, ['s6' + D]),
  ];
  const live = { at: NOW - 20_000, byCourse: {
    a: { code: 'yet_to_start', detail: { text: 'Yet to Start' }, inMeet: [{ e: 's1' + D, since: '' }] },
    b: { code: 'started', detail: { text: 'Teacher joined' }, inMeet: [{ e: 'tharegha_aps756' + D, since: '' }, { e: 's3' + D, since: '' }] },
    c: { code: 'started', detail: {}, inMeet: [{ e: 'vigneshpriyanka_aps8105' + D, since: '', temp: 'VigneshPriyanka P R' }, { e: 's4' + D, since: '' }] },
    d: { code: 'started', detail: { statusUnknown: true, text: 'Google does not show who is in this Meet' }, inMeet: [] },
  } } as any;
  const temps = [{ Status: 'ACTIVE', Classroom_ID: 'c', Start_Date: '2026-12-18', Removal_Date: '2026-12-23', Temp_Teacher_Email: 'vigneshpriyanka_aps8105' + D, Temp_Teacher_Name: 'VigneshPriyanka P R' }];
  const b = boardWithScope(S(temps), cs, live, NOW, null);
  assert.deepEqual(b.classes.map((c) => c.id + ':' + c.state), ['a:NO_TEACHER', 'd:UNKNOWN', 'b:OK', 'c:OK'], 'Friday class not in session; problems first');
  const a = b.classes[0]; assert.equal(a.teacherIn, false); assert.equal(a.studentsIn, 1); assert.equal(a.minutes, 20); assert.equal(a.time, '12:00 PM – 1:30 PM ET');
  assert.equal(b.classes.find((c) => c.id === 'c')!.teacherIn, true, 'the On-Call Teacher counts');
  assert.equal(b.onCallList.length, 1);
  assert.deepEqual(boardWithScope(S(temps), cs, live, NOW, ['NILAI 2']).classes.map((c) => c.id), ['b'], 'HM / VP: their Nilai only');
  assert.equal(boardWithScope(S([], { b: { status: 'rescheduled' } }), cs, live, NOW, null).classes.find((c) => c.id === 'b')!.state, 'MANUAL');
  assert.equal(boardWithScope(S(), cs, null, NOW, null).classes.every((c) => c.state === 'UNKNOWN'), true, 'no live check → not known, never a false red');
  const early = boardWithScope(S(), cs, { at: NOW, byCourse: { b: { code: 'completed', detail: {}, inMeet: [] } } } as any, NOW, null);
  assert.equal(early.classes.find((c) => c.id === 'b')!.state, 'ENDED_EARLY');
  const m = coverMail({ name: 'VigneshPriyanka P R', email: 'vigneshpriyanka_aps8105' + D }, a, { name: 'admin', email: 'admin' + D });
  assert.deepEqual(m.to, ['vigneshpriyanka_aps8105' + D]); assert.equal(m.replyTo, 'admin' + D); assert.match(m.subject, /^Please cover now: NILAI 1 - LD/); assert.match(m.html, /https:\/\/meet\.google\.com\/abc-defg-hij/);
});

test('page + bridge: board script only calls liveBoard*; menu item; refresh pauses when hidden; no innerHTML / storage', () => {
  const js = readFileSync(join(__dirname, '..', '..', 'public', 'aps-live-board.js'), 'utf8');
  assert.ok(!/innerHTML|localStorage|sessionStorage/.test(js)); assert.match(js, /visibilityState === 'hidden'/); assert.match(js, /Yes, send/);
  const shim = readFileSync(join(__dirname, '..', '..', 'public', 'aps-gas-shim.js'), 'utf8'); assert.match(shim, /\/\^liveBoard\[A-Za-z\]\+\$\//);
  assert.match(readFileSync(join(__dirname, '..', '..', 'public', 'aps-nav.js'), 'utf8'), /\['tabLiveBoard', 'Live Class Board'\]/);
});
