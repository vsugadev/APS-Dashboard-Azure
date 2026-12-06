/**
 * v0.29.0 (Phase 4 step 3): the four daily syncs run natively on Azure (shadow). The REAL Code.gs jobs run in the Apps
 * Script mock, then the same code runs on Azure (src/jobs/nativeJobs.ts) where every Google API request goes over REST —
 * answered here from the SAME mock services — and the results are compared.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { runNativeJob, compareShadow, parseNativeList, googleApiFetcher, NATIVE_JOBS } from '../src/jobs/nativeJobs';
import { queryString, SCOPE, type ApiRequest, type ApiAnswer } from '../src/gas/jobsRuntime';
import { JOBS_COUNTS } from '../src/gas/jobs.generated';
import { scriptSettingsFrom } from '../src/config';
import { restFromMock } from './jobsMock';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));
const have = fs.existsSync(path.join(GAS, 'test', 'coveragefixture.js'));
const J = (x: unknown) => JSON.parse(JSON.stringify(x));
function loadFixture() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { setup } = require(path.join(GAS, 'test', 'coveragefixture.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try { return setup(); } finally { console.log = log; console.warn = warn; }
}
function sheetsOf(F: any): Record<string, unknown[][]> { const all: Record<string, unknown[][]> = {}; for (const sh of F.env.wb.getSheets()) all[sh.name] = J(sh.data); return all; }
function deps(F: any, fetchApi: (r: ApiRequest) => Promise<ApiAnswer>) {
  const snap = sheetsOf(F);
  const readSheets = async (_b: any, names: string[]) => ({ timeZone: 'America/New_York', titles: Object.keys(snap), sheets: Object.fromEntries(names.map((n) => [n, snap[n] ? { values: J(snap[n]) } : null])) });
  return { readSheets, fetchApi, settings: scriptSettingsFrom(J(F.G.PropertiesService.getScriptProperties().getProperties())),
    live: { script: J(F.env.props), user: J(F.env.userProps || {}) }, bookIds: { TGT: 'main' as const, mock: 'attendance' as const } };
}

test('native jobs: the job list, the setting parser and the generated copy', () => {
  assert.deepEqual(Object.keys(NATIVE_JOBS), ['apsDailyForceSync', 'apsDailyAttendanceSync', 'classroomRosterAutoSync', 'apsDailyMeetLinkAutoMap']);
  assert.deepEqual(parseNativeList('all').on.length, 4);
  assert.deepEqual(parseNativeList('apsDailyForceSync, nope'), { on: ['apsDailyForceSync'], unknown: ['nope'] });
  assert.ok(JOBS_COUNTS.functions > 100, 'the job closure is copied: ' + JSON.stringify(JOBS_COUNTS));
  assert.equal(queryString({ courseStates: ['ACTIVE', 'ARCHIVED'], pageSize: 100, pageToken: undefined }), '?courseStates=ACTIVE&courseStates=ARCHIVED&pageSize=100');
});

test('native class list sync (apsDailyForceSync → syncClassroomData_): same classes, teachers and students as Code.gs; nothing written anywhere', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  // Classroom add-teacher works (as in production): Apps Script adds the class HM as co-teacher, so Azure's later read sees them
  G.Classroom.Courses.Teachers.create = (res: any, cid: string) => { const p = { userId: res.userId, courseId: cid, profile: { id: res.userId, emailAddress: res.userId, name: { fullName: res.userId } } }; (F.cls.teachers[cid] = F.cls.teachers[cid] || []).push(p); return J(p); };
  G.syncClassroomData(); // Apps Script's own run (the mock) writes the Courses sheet
  const before = JSON.stringify(sheetsOf(F));
  const { fetchApi, calls } = restFromMock(G);
  const run = await runNativeJob('apsDailyForceSync', deps(F, fetchApi));
  assert.ok(run.ok, String(run.error)); assert.equal(typeof run.value, 'number', 'returns the class count like Code.gs');
  assert.ok(run.dirty.Courses, 'the class cache was rebuilt (in memory)');
  const rep = compareShadow(run, sheetsOf(F));
  assert.match(rep.lines.join('\n'), /Courses: \d+ classes on Azure vs \d+ in the Sheet — every class, teacher and student list IDENTICAL/);
  assert.ok(calls.some((c) => /\/v1\/courses\?/.test(c.url) && c.scopes.includes(SCOPE.courses)), 'Courses.list over REST with the read-only scope');
  assert.ok(calls.some((c) => /\/students\?/.test(c.url) && c.scopes.includes(SCOPE.rosters)), 'Students.list over REST');
  assert.ok(run.passes <= 10, 'few passes: ' + run.passes);
  assert.equal(JSON.stringify(sheetsOf(F)), before, 'the Sheets are untouched');
  // a class Apps Script has but Azure does not see (e.g. a permission problem) is reported
  const lost = J(G.Classroom.Courses.list({ courseStates: ['ACTIVE'], pageSize: 100 }).courses)[0].id;
  const run2 = await runNativeJob('apsDailyForceSync', deps(F, async (r) => (r.url.includes('/courses/' + lost + '/') ? { ok: false, status: 403, body: null, error: 'The caller does not have permission' } : fetchApi(r))));
  const rep2 = compareShadow(run2, sheetsOf(F));
  assert.equal(rep2.verdict === 'MATCH', false, 'a missing roster is a difference: ' + rep2.lines.join(' | '));
});

test('native shadow of the other three syncs runs to the end on the same data and reports (attendance, roster + grades, Meet link auto-map)', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  const { fetchApi } = restFromMock(G);
  for (const job of ['apsDailyAttendanceSync', 'classroomRosterAutoSync', 'apsDailyMeetLinkAutoMap']) {
    const run = await runNativeJob(job, deps(F, fetchApi));
    const rep = compareShadow(run, sheetsOf(F));
    assert.ok(['MATCH', 'DIFFERENT', 'SKIPPED'].includes(rep.verdict), job + ': ' + rep.lines.join(' | '));
    assert.ok(rep.lines.length >= 1);
  }
});

test('Google REST fetcher: only the scopes of the request; retries 429 / 5xx; never throws', async () => {
  const asked: string[][] = []; let n = 0;
  const f = (async (url: string, init: any) => { n++; assert.match(init.headers.Authorization, /^Bearer tok-/); return n < 2 ? { ok: false, status: 429, text: async () => '{}' } : { ok: true, status: 200, text: async () => '{"courses":[]}' }; }) as unknown as typeof fetch;
  const get = googleApiFetcher(async (s) => { asked.push(s); return 'tok-' + s.length; }, f, async () => undefined);
  const a = await get({ service: 'classroom', url: 'https://classroom.googleapis.com/v1/courses', scopes: [SCOPE.courses] });
  assert.deepEqual(a, { ok: true, status: 200, body: { courses: [] } }); assert.deepEqual(asked[0], [SCOPE.courses]);
  const bad = await googleApiFetcher(async () => { throw new Error('unauthorized_client'); }, f, async () => undefined)({ service: 'reports', url: 'https://x', scopes: [SCOPE.reports] });
  assert.equal(bad.ok, false); assert.match(String(bad.error), /unauthorized_client/);
});

test('shadow scheduler: runs after Apps Script\'s run of a listed job, compares with Google, stores the report; scope check names what is missing', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const { NativeShadow, checkScopes } = await import('../src/jobs/nativeShadow');
  const { testContext, testConfig } = await import('./helpers');
  const { FixtureDataSource } = await import('../src/data/sources');
  const F = loadFixture(); const G = F.G;
  G.Classroom.Courses.Teachers.create = (res: any, cid: string) => { const p = { userId: res.userId, profile: { id: res.userId, emailAddress: res.userId, name: { fullName: res.userId } } }; (F.cls.teachers[cid] = F.cls.teachers[cid] || []).push(p); return J(p); };
  G.syncClassroomData();
  const snap = sheetsOf(F);
  const ctx: any = testContext({ cfg: testConfig({ scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), targetSpreadsheetId: 'TGT', attendanceSpreadsheetId: 'mock' }) });
  ctx.data = new FixtureDataSource({ courses: [], userRoles: {}, accessOverrides: {}, sheets: { main: snap, attendance: snap } as any });
  ctx.live = { get: async () => ({ script: J(F.env.props), user: {} }), status: () => ({ ok: true, at: 0, error: '' }) };
  const saved: any[] = [], logs: string[] = [];
  const ns = new NativeShadow(ctx, ['apsDailyForceSync'], async () => 'tok', { save: async (r) => { saved.push(r); } }, (m) => logs.push(m), restFromMock(G).fetchApi);
  ns.afterAppsScript('apsDailyMeetLinkAutoMap', true); // not listed → nothing
  const rep = await ns.run('apsDailyForceSync');
  assert.ok(rep, logs.join('\n')); assert.match(rep!.lines.join('\n'), /every class, teacher and student list IDENTICAL/);
  assert.equal(saved.length, 1); assert.match(logs.join('\n'), /\[NativeJobs\] shadow apsDailyForceSync: (MATCH|DIFFERENT)/);
  const sc = await checkScopes(async (s) => { if (s[0].includes('meetings')) throw new Error('unauthorized_client'); return 't'; });
  assert.ok(sc.missing.some((m) => /meetings\.space\.readonly/.test(m)) && sc.ok.includes('courses'));
});

test('v0.29.1: rows matched by key — "Azure did more classrooms" is told apart from "rows differ"', async () => {
  const { keyedCompare } = await import('../src/jobs/nativeJobs');
  const H = ['Work_Key', 'Title', 'Last_Synced'];
  const sheet = [H, ['c1|w1', 'L1', 't0'], ['c1|w2', 'L2', 't0']];
  const azure = [H, ['c1|w1', 'L1', 't0'], ['c1|w2', 'L2', 't0'], ['c2|w9', 'L9', 't1']];
  assert.deepEqual(keyedCompare(azure, sheet), { common: 2, onlyAzure: 1, onlySheet: 0, rowsDiffer: 0, columns: [] });
  const changed = [H, ['c1|w1', 'L1', 't1'], ['c1|w2', 'L2b', 't1']];
  assert.deepEqual(keyedCompare(changed, sheet), { common: 2, onlyAzure: 0, onlySheet: 0, rowsDiffer: 2, columns: ['Last_Synced', 'Title'] });
  assert.equal(keyedCompare([H, ['a'], ['a']], sheet), null, 'repeated keys → no keyed compare');
  const run: any = { job: 'classroomRosterAutoSync', ok: true, passes: 1, apiCalls: 0, apiErrors: 0, ms: 0, writes: [], dirty: { Grading_CourseWork: { book: 'main', grid: azure } } };
  const rep = compareShadow(run, { Grading_CourseWork: sheet });
  assert.match(rep.lines.join('\n'), /2 row\(s\) in both, same values; 1 only on Azure/);
  assert.match(rep.lines.join('\n'), /6-minute limit/);
});

test('v0.29.1: the shadow run records an email Code.gs sends with its Gmail sender (never NOT_CONFIGURED, nothing sent)', async () => {
  const { makeJobsRuntime } = await import('../src/gas/jobsRuntime');
  const writes: any[] = [];
  const rt: any = makeJobsRuntime({ main: null as any, attendance: null, settings: {}, liveProps: { script: {}, user: {} }, session: null, values: {}, bookIds: {}, need: () => undefined,
    extra: {}, extraIds: [], api: new Map(), writes, runAt: Date.now(), needApi: () => undefined } as any);
  const r = rt.apsGmailSend_('TICKETS', { to: ['t@x.org'], cc: [], subject: 'New student in your class' });
  assert.equal(r.ok, true); assert.equal(writes.length, 1); assert.match(writes[0].kind, /^Mail \(TICKETS\)$/); assert.match(writes[0].detail, /t@x\.org — New student/);
});

test('v0.29.1: a shadow run waits for 10 quiet minutes (it slows screens while it works)', async () => {
  const { NativeShadow, noteUserActivity, quietFor, QUIET_MS } = await import('../src/jobs/nativeShadow');
  noteUserActivity(Date.now()); assert.equal(quietFor(QUIET_MS), false);
  const logs: string[] = []; const ns = new NativeShadow({} as any, ['apsDailyForceSync'], async () => 't', null, (m) => logs.push(m));
  let slept = 0; const go = await ns.waitQuiet('apsDailyForceSync', async () => { slept++; noteUserActivity(Date.now() - QUIET_MS - 1); });
  assert.equal(go, true); assert.equal(slept, 1); assert.match(logs.join('\n'), /waits until nobody has used the dashboard for 10 minutes/);
  noteUserActivity(0);
});

test('v0.46.2: the shadow report shows examples per differing column (e-mails partly hidden) and which classes the extra rows belong to', async () => {
  const { keyedDetail, maskValue } = await import('../src/jobs/nativeJobs');
  const H = ['Work_Key', 'Course_ID', 'Title', 'Owner'];
  const sheet = [H, ['k1', 'c1', 'HW 1', 'meena_aps5@avvaiyarpadasalai.org'], ['k2', 'c1', 'HW 2', 'x@y.org']];
  const azure = [H, ['k1', 'c1', 'HW 1 (new)', 'meena_aps5@avvaiyarpadasalai.org'], ['k2', 'c1', 'HW 2', 'z@y.org'], ['k3', 'c2', 'HW 1', ''], ['k4', 'c1', 'HW 3', '']];
  const d = keyedDetail(azure, sheet);
  assert.equal(d.groups, 'Course_ID: 2 on Azure vs 1 in the Sheet; rows only on Azure: 1 in classes the Sheet has no rows for, 1 in classes the Sheet already has');
  assert.ok(d.examples.some((e) => e.startsWith('Title (1): k1 → Azure "HW 1 (new)" | Sheet "HW 1"')));
  assert.ok(d.examples.some((e) => e.includes('Azure "z•••@y.org" | Sheet "x•••@y.org"')), 'e-mails partly hidden');
  assert.equal(maskValue('priya_aps8001@avvaiyarpadasalai.org'), 'p•••@avvaiyarpadasalai.org');
});
