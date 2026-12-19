/** v0.64.0 — On-Call link: Temp Teacher assignment → Class Teacher Availability "On-Call Assigned" (teacher's own "Available" kept) and
 *  Class Coverage Tracking for every Not Available class (person's records never changed), undo on cancel, no e-mail, real Code.gs readers. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decide, coverageFor, OnCallLink, AUTO_PREFIX, SYSTEM_TOKENS, type LinkClass } from '../src/participation/onCallLink';
import { Registry } from '../src/api/registry';
import { ParticipationService } from '../src/participation/service';
import { MemoryWaStore } from '../src/participation/store';
import { availabilityConfigFrom, loadConfig } from '../src/config';
import { FixtureDataSource } from '../src/data/sources';
import { G } from '../src/gas/classes.generated';
import { testContext, testConfig, D } from './helpers';

const TTM = { id: 'TTM-1', name: 'Dhanasri Manikandan', apsId: 'APS8051', start: '2026-12-17', removal: '2026-12-23', createdBy: 'vp_aps7001' + D };
const cls = (avail: Partial<LinkClass['avail']>, ttm: LinkClass['ttm'] = null, cct: LinkClass['cct'] = null): LinkClass =>
  ({ courseId: '101', name: 'NILAI 5 - CA | FRI 7:30 - 9:00 PM EST | AY26-27', teacherEmail: 'anitha_aps8043' + D, date: '2026-12-18', avail: { status: 'pending', alternative: '', updatedBy: '', ...avail }, ttm, cct });

test('decide: on-call assigned → availability On-Call Assigned + coverage On-Call Teacher Assigned; teacher\'s own Available kept', () => {
  const s = decide(cls({ status: 'not_available', alternative: 'need_hm_support' }, TTM), null, 'admin' + D);
  assert.deepEqual(s.map((x) => x.kind), ['avail', 'cct']);
  assert.deepEqual(s[0].args, ['101', 'not_available', 'on_call_assigned']); assert.equal(s[0].actor, 'creator');
  assert.equal((s[1].args[0] as any).status, 'ON_CALL_TEACHER_ASSIGNED');
  assert.equal((s[1].args[0] as any).action, AUTO_PREFIX + 'On-call teacher Dhanasri Manikandan (APS8051) assigned 12/17/2026 – 12/23/2026 (Temp Teacher)');
  assert.deepEqual(decide(cls({ status: 'pending' }, TTM), null, 'x').map((x) => x.kind), ['avail', 'cct'], 'Not Set → On-Call Assigned');
  assert.deepEqual(decide(cls({ status: 'confirmed' }, TTM), null, 'x'), [], 'Available is kept, no coverage record');
  const done = decide(cls({ status: 'not_available', alternative: 'on_call_assigned' }, TTM, { status: 'ON_CALL_TEACHER_ASSIGNED', action: coverageFor({ status: 'not_available', alternative: 'on_call_assigned' }, TTM)!.action, updatedBy: 'vp' }), null, 'x');
  assert.deepEqual(done, [], 'nothing to do twice');
});

test('coverage for every Not Available class follows how it is handled; a person\'s record is never changed; auto record cleared when Available', () => {
  const st = (alt: string) => coverageFor({ status: 'not_available', alternative: alt }, null)!.status;
  assert.equal(st('parent_teacher_arranged'), 'PARENT_VOLUNTEER_ASSIGNED'); assert.equal(st('sub_teacher_arranged'), 'SUBSTITUTE_ASSIGNED');
  assert.equal(st('need_hm_support'), 'PENDING_COVERAGE'); assert.equal(st(''), 'PENDING_COVERAGE'); assert.equal(st('on_call_assigned'), 'ON_CALL_TEACHER_ASSIGNED');
  assert.equal(coverageFor({ status: 'confirmed', alternative: '' }, null), null); assert.equal(coverageFor({ status: 'pending', alternative: '' }, null), null);
  const s1 = decide(cls({ status: 'not_available', alternative: 'need_hm_support' }), null, 'x');
  assert.deepEqual(s1.map((x) => [x.kind, (x.args[0] as any).status]), [['cct', 'PENDING_COVERAGE']]);
  const human = { status: 'HM_COVERED', action: 'HM taught the class', updatedBy: 'hm' + D };
  assert.deepEqual(decide(cls({ status: 'not_available', alternative: 'need_hm_support' }, null, human), null, 'x'), [], 'person\'s record kept');
  assert.deepEqual(decide(cls({ status: 'not_available', alternative: 'need_hm_support' }, TTM, human), null, 'x').map((x) => x.kind), ['avail'], 'availability still follows, coverage left alone');
  const auto = { status: 'PENDING_COVERAGE', action: AUTO_PREFIX + 'x', updatedBy: 'admin' + D };
  const clr = decide(cls({ status: 'confirmed' }, null, auto), null, 'x'); assert.equal((clr[0].args[0] as any).status, '', 'auto record cleared once the teacher is Available');
});

test('undo: a cancelled / ended assignment restores only the link\'s own availability change', () => {
  const prev = { prevStatus: 'not_available', prevAlt: 'need_hm_support', actor: 'vp_aps7001' + D };
  const u = decide(cls({ status: 'not_available', alternative: 'on_call_assigned', updatedBy: 'vp_aps7001' + D }), prev, 'x');
  assert.deepEqual(u[0].args, ['101', 'not_available', 'need_hm_support']); assert.equal(u[0].kind, 'undo');
  assert.equal((u[1].args[0] as any).status, 'PENDING_COVERAGE');
  assert.deepEqual(decide(cls({ status: 'not_available', alternative: 'on_call_assigned', updatedBy: 'hm' + D }), prev, 'x').map((x) => x.kind), ['cct'], 'set by a person afterwards → not undone');
  assert.deepEqual(decide(cls({ status: 'not_available', alternative: 'on_call_assigned', updatedBy: 'vp_aps7001' + D }), { ...prev, prevStatus: 'pending', prevAlt: '' }, 'x')[0].args, ['101', 'pending', '']);
});

test('end to end with the copied Code.gs readers: saves go through setTeacherAvailabilityStatus / saveClassCoverage as the assigning VP, no e-mail token leaks, run is idempotent', async () => {
  const D2 = (s: string) => 'date:' + s;
  const course = { id: '101', name: 'NILAI 5 - CA | FRI 7:30 - 9:00 PM EST | AY26-27', courseState: 'ACTIVE', section: '', teachers: [{ email: 'anitha_aps8043' + D, name: 'Anitha Vairavel' }], students: [],
    classSupport: [{ email: 'anitha_aps8043' + D, member: true, roles: ['PRIMARY_TEACHER'], sources: ['DESCRIPTION'] }] };
  const course2 = { ...course, id: '102', name: 'NILAI 3 - CA | FRI 7:30 - 9:00 PM EST | AY26-27', teachers: [{ email: 'radha_aps874' + D, name: 'Radha' }], classSupport: [{ email: 'radha_aps874' + D, member: true, roles: ['PRIMARY_TEACHER'], sources: ['DESCRIPTION'] }] };
  const now = new Date();
  const cfgA = availabilityConfigFrom({ APS_AVAILABILITY_PARTICIPATION: 'on' } as NodeJS.ProcessEnv);
  const cfg = { ...testConfig(), availability: cfgA, onCallLink: loadConfig({} as any).onCallLink };
  const ctx = testContext({ cfg });
  // this week's id / date as the copied Code.gs computes them
  const { gasRun } = await import('../src/api/endpoints/classes');
  const probe = await gasRun(ctx, null, (S: any) => ({ wk: String(S.getCurrentWeekId_(now)), date: String(S.apsClassDateInWeek_(S.getCurrentWeekId_(now), S.examQpParseClassName_(course.name).dayOfWeek)) }));
  assert.match(probe.date, /^\d{4}-\d{2}-\d{2}$/, JSON.stringify(probe));
  const TTMH = ['Assignment_ID', 'Classroom_ID', 'Classroom_Name', 'Section', 'Primary_Teacher_Name', 'Primary_Teacher_Email', 'Temp_Teacher_Name', 'Temp_Teacher_APSID', 'Temp_Teacher_Email', 'Start_Date', 'Removal_Date', 'Reason', 'Created_By', 'Created_By_Email', 'Created_By_Role', 'Created_Timestamp', 'Status'];
  const TWA = ['Week ID', 'Teacher Email', 'Teacher Name', 'Course ID', 'Course Name', 'Section (Day/Time)', 'Availability Status', 'Alternative Arrangement', 'Updated At', 'Updated By Email', 'Updated By Name'];
  ctx.data = new FixtureDataSource({ courses: [course, course2] as any, hmvp: [{ email: 'vp_aps7001' + D, role: 'VP', displayName: 'VP', scope: ['NILAI 5'], active: true }], sheets: { main: {
    TEMP_TEACHER_ASSIGNMENTS: [TTMH, ['TTM-1', '101', course.name, '', 'Anitha', 'anitha_aps8043' + D, 'Dhanasri Manikandan', 'APS8051', 'dhanasri_aps8051' + D, D2(probe.date + 'T12:00:00Z'), D2(probe.date + 'T12:00:00Z'), 'leave', 'VP', 'vp_aps7001' + D, 'headmaster', D2('2026-12-17T10:00:00Z'), 'ACTIVE']],
    Teacher_Weekly_Availability: [TWA, [probe.wk, 'anitha_aps8043' + D, 'Anitha', '101', course.name, '', 'not_available', 'need_hm_support', '', 'anitha_aps8043' + D, 'Anitha'],
      [probe.wk, 'radha_aps874' + D, 'Radha', '102', course2.name, '', 'not_available', 'parent_teacher_arranged', '', 'radha_aps874' + D, 'Radha']],
  } } } as any);
  const store = new MemoryWaStore();
  ctx.participation = new ParticipationService({ cfg: cfgA, store, plan: async () => ({ weekId: probe.wk, label: '', teachers: [], answered: 0, appsScriptReminderOn: false }), hmvp: async () => [], headmasterEmails: [], dashboardUrl: '', nilaiOf: (n) => String(G.extractNilaiFromCourseName_(n) || ''), mail: null, log: () => undefined });
  const calls: string[] = [];
  const reg = new Registry();
  reg.register('setTeacherAvailabilityStatus', async (c, [token, id, st, alt]) => { const s = await c.sessions.get(String(token)); assert.ok(SYSTEM_TOKENS.has(String(token)), 'marked as the link\'s own save'); calls.push('avail ' + id + ' ' + st + '/' + alt + ' by ' + s!.email + ' ' + s!.role); return true; });
  reg.register('saveClassCoverage', async (c, [token, o]) => { const s = await c.sessions.get(String(token)); calls.push('cct ' + (o as any).courseId + ' ' + (o as any).status + ' by ' + s!.email + ' wk=' + ((o as any).weekId === probe.wk)); return { ok: true }; });
  const logs: string[] = [];
  const link = new OnCallLink(ctx, reg, (m) => logs.push(m));
  const r = await link.run();
  assert.deepEqual(calls.sort(), ['avail 101 not_available/on_call_assigned by vp_aps7001' + D + ' headmaster', 'cct 101 ON_CALL_TEACHER_ASSIGNED by vp_aps7001' + D + ' wk=true', 'cct 102 PARENT_VOLUNTEER_ASSIGNED by admin' + D + ' wk=true'].sort());
  assert.equal(r.changed, 3); assert.equal(r.failed, 0);
  assert.equal(SYSTEM_TOKENS.size, 0, 'tokens removed after the run');
  assert.ok(store.log.some((e) => e.event === 'ONCALL_AUTO' && JSON.parse(e.reason).c === '101' && JSON.parse(e.reason).a === 'need_hm_support'), 'previous answer kept for undo');
  assert.ok(logs.some((m) => /NILAI 5 - CA: On-call teacher Dhanasri Manikandan assigned — availability → On-Call Assigned \(as headmaster\)/.test(m)), logs.join('\n'));
});

test('wiring: writes.ts sends no "Not Available" e-mail for the link\'s saves and re-checks after Temp Teacher / availability saves; plan counts covered weeks like leave; config', () => {
  const w = readFileSync(join(__dirname, '..', '..', 'src', 'api', 'endpoints', 'writes.ts'), 'utf8');
  assert.match(w, /if \(!system\) void notifyNotAvailable/); assert.match(w, /ONCALL_TRIGGERS = \['createTempTeacherAssignment', 'cancelTempTeacherAssignment', 'removeTempTeacherNow', 'setTeacherAvailabilityStatus'\]/);
  assert.match(readFileSync(join(__dirname, '..', '..', 'src', 'participation', 'plan.ts'), 'utf8'), /String\(a\.alternative \|\| ''\) === 'on_call_assigned'/);
  assert.deepEqual(loadConfig({} as any).onCallLink, { enabled: true, actor: '', minutes: 5 });
  assert.equal(loadConfig({ APS_ONCALL_LINK: 'off', APS_ONCALL_LINK_ACTOR: 'Admin@X.org', APS_ONCALL_LINK_MINUTES: '1' } as any).onCallLink.enabled, false);
  assert.equal(loadConfig({ APS_ONCALL_LINK_ACTOR: 'Admin@X.org', APS_ONCALL_LINK_MINUTES: '1' } as any).onCallLink.minutes, 2);
});

test('v0.64.0 live Meet status: AZURE_CLASS_LIVE=azure = Azure only (Apps Script never asked), Primary Teacher only, up to 40 passes', async () => {
  const { RoutedClassLive, parseClassLiveMode, primaryOnly } = await import('../src/live/nativeClassLive');
  assert.equal(parseClassLiveMode('Azure'), 'azure'); assert.equal(loadConfig({ AZURE_CLASS_LIVE: 'azure' } as any).classLiveMode, 'azure');
  let appsAsked = 0;
  const apps = { peek: async () => { appsAsked++; return { at: 1, byCourse: { x: { code: 'started', detail: {}, inMeet: [] } } }; }, error: '' };
  const nat = { peek: async () => null, error: 'too many passes (40)' } as any;
  const r = new RoutedClassLive('azure', apps, nat);
  assert.equal(await r.peek(), null, 'Azure could not work it out → no answer (cards say so), never Apps Script');
  assert.equal(appsAsked, 0); assert.equal(r.error, 'too many passes (40)');
  const S = { primaryTeacherOf_: (c: any) => c.id === 'a' ? { email: 'P@x.org', name: 'P' } : null, normalizeEmail_: (e: any) => String(e || '').trim().toLowerCase() };
  const cs = [{ id: 'a', teachers: [{ email: 'hm@x.org' }, { email: 'p@x.org' }, { email: 'vp@x.org' }] }, { id: 'b', teachers: [{ email: 't1@x.org' }, { email: 't2@x.org' }] }];
  primaryOnly(S, cs);
  assert.deepEqual(cs[0].teachers.map((t: any) => t.email), ['p@x.org'], 'HM / VP / other teachers do not count as "teacher joined"');
  assert.equal(cs[1].teachers.length, 2, 'no Primary Teacher on record → left as it is');
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'live', 'nativeClassLive.ts'), 'utf8');
  assert.match(src, /maxPasses: 40/); assert.match(src, /if \(this\.d\.primaryOnly\) primaryOnly\(S, courses, temps\)/);
  const srv = readFileSync(join(__dirname, '..', '..', 'src', 'server.ts'), 'utf8');
  assert.match(srv, /cfg\.classLiveMode !== 'azure' && bridgeUsable\(cfg\) \? new BridgeClassLive/); assert.match(srv, /primaryOnly: cfg\.classLiveMode === 'azure'/);
});
