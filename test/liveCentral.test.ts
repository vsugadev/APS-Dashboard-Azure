/**
 * v0.65.1: (1) UrlFetchApp.fetchAll on Azure asks for every missing URL of a batch in ONE pass (was one pass per URL, so 30
 * classes' Meet checks ran out of passes and every card said "Teacher: not known"); a call that never reached Google keeps its
 * reason; (2) ONE central Google Meet check on a timer — screens only read its answer; (3) the browser shares identical reads.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { runNativeBody } from '../src/jobs/nativeJobs';
import { NativeClassLive, liveDiagLine } from '../src/live/nativeClassLive';
import type { ApiAnswer, ApiRequest } from '../src/gas/jobsRuntime';

const deps = (fetchApi: (r: ApiRequest) => Promise<ApiAnswer>) => ({
  readSheets: async () => ({ sheets: {}, timeZone: 'America/New_York', titles: [] }) as any, readValues: async () => null as any,
  fetchApi, settings: {}, live: { script: {}, user: {} } as any, bookIds: {}, maxPasses: 6,
});

test('fetchAll: 30 Meet spaces in ONE pass; refused calls keep their reason', async () => {
  const seen: string[] = [];
  const fetchApi = async (r: ApiRequest): Promise<ApiAnswer> => { seen.push(r.url); return /bad/.test(r.url) ? { ok: false, status: 0, body: null, error: 'unauthorized_client: scope not allowed' } : { ok: true, status: 200, body: { name: r.url } }; };
  const urls = Array.from({ length: 30 }, (_x, i) => 'https://meet.googleapis.com/v2/spaces/abc-defg-h' + String(i).padStart(2, '0')).concat('https://meet.googleapis.com/v2/spaces/bad-code-xyz');
  const run = await runNativeBody('t', (_S, rt) => rt.UrlFetchApp.fetchAll(urls.map((url) => ({ url, muteHttpExceptions: true }))).map((x: any) => [x.getResponseCode(), x.getContentText()]), deps(fetchApi) as any);
  assert.equal(run.ok, true, String(run.error)); assert.equal(run.passes, 2, 'one pass asks, the next answers');
  assert.equal(seen.length, 31, 'each URL fetched once');
  const out = run.value as [number, string][];
  assert.equal(out[0][0], 200); assert.equal(out[30][0], 0); assert.match(out[30][1], /unauthorized_client/);
});

test('central scheduler: screens only read the answer; one Google check at a time', async () => {
  let computes = 0;
  const n = new NativeClassLive({ ctx: () => ({}) as any, tokens: async () => 't' });
  (n as any).compute = async () => { computes++; await new Promise((r) => setTimeout(r, 30)); return { at: Date.now(), byCourse: { c1: { code: 'started', detail: {}, inMeet: [] } } }; };
  n.start(60_000, 60_000);
  const many = await Promise.all(Array.from({ length: 25 }, () => n.peek())); // 25 people open Classes at once
  assert.equal(computes, 1, 'one Meet check for everybody'); assert.ok(many.every((x) => x && x.byCourse.c1));
  await n.peek(); await n.peek(); assert.equal(computes, 1, 'later reads never start another check'); n.stop();
  assert.match(liveDiagLine({ classesInWindow: 30, rest: { ok: 28, noAccess: 2, lastError: 'HTTP 403 for x: teacher@aps.org denied', live: 27 }, part: { calls: 27, people: 120, byEmail: 118, byName: 2 }, audit: 'ok' }),
    /30 class\(es\) in session · Meet readable 28 · refused 2 \(HTTP 403 for x: •@• denied\).*people 120/);
});

test('browser: identical reads shared, reads held while the tab is hidden, saves never held', () => {
  const js = readFileSync(join(__dirname, '..', '..', 'public', 'aps-gas-shim.js'), 'utf8');
  assert.match(js, /function isRead\(name\) \{ return \/\^get\[A-Z\]\/\.test/); assert.match(js, /visibilitychange/);
  assert.match(js, /if \(!isRead\(name\)\) \{ call\(name/);
});

test('v0.65.2 Meet owner: a refused participant list is read again AS the class Primary Teacher; remembered; other calls untouched', async () => {
  const asked: string[] = [];
  const n = new NativeClassLive({ ctx: () => ({}) as any, tokens: async () => 't',
    fetchApi: async (r) => (/participants/.test(r.url) ? { ok: false, status: 403, body: { error: { message: 'denied' } }, error: 'HTTP 403' }
      : { ok: true, status: 200, body: { activeConference: { conferenceRecord: 'conferenceRecords/cr1' } } }),
    fetchAs: async (r, who) => { asked.push(who + ' ' + r.url.split('/v2/')[1].split('?')[0]); return who === 'keerthika_aps8053@aps.org' ? { ok: true, status: 200, body: { participants: [{ signedinUser: { user: 'users/1' } }] } } : { ok: false, status: 403, body: {}, error: 'HTTP 403' }; } });
  (n as any).meetTeachers.set('frm-gjob-zrm', ['keerthika_aps8053@aps.org', 'hm@aps.org']);
  const f = (n as any).meetFetcher(n['d'].fetchApi);
  const sp = await f({ service: 'meet', url: 'https://meet.googleapis.com/v2/spaces/frm-gjob-zrm', scopes: [] });
  assert.equal(sp.ok, true); assert.deepEqual(asked, [], 'a readable space is not asked again');
  const p1 = await f({ service: 'meet', url: 'https://meet.googleapis.com/v2/conferenceRecords/cr1/participants?pageSize=100', scopes: [] });
  assert.equal(p1.ok, true, 'read as the Primary Teacher'); assert.equal(asked.length, 1);
  const p2 = await f({ service: 'meet', url: 'https://meet.googleapis.com/v2/conferenceRecords/cr1/participants?pageSize=100', scopes: [] });
  assert.equal(p2.ok, true); assert.equal(asked.length, 2, 'next time straight as the teacher who could read it');
  const other = await f({ service: 'meet', url: 'https://meet.googleapis.com/v2/conferenceRecords/zz9/participants', scopes: [] });
  assert.equal(other.ok, false, 'unknown Meet: nobody else is tried'); assert.equal(asked.length, 2);
});

test('v0.65.2 On-Call Teacher: today\'s Temp Teacher counts as the class teacher in Meet, and shows on the card', async () => {
  const { primaryOnly, onCallTeachers } = await import('../src/live/nativeClassLive');
  const { applyClassLive } = await import('../src/live/classLive');
  const S = { normalizeEmail_: (e: unknown) => String(e || '').trim().toLowerCase(), ttmToday_: () => '2026-12-19',
    primaryTeacherOf_: (c: any) => c.teachers[0],
    ttmRows_: () => [{ Status: 'ACTIVE', Classroom_ID: 'n7la', Start_Date: '2026-12-18', Removal_Date: '2026-12-23', Temp_Teacher_Email: 'VigneshPriyanka_aps8105@aps.org', Temp_Teacher_Name: 'VigneshPriyanka P R' },
      { Status: 'ACTIVE', Classroom_ID: 'old', Start_Date: '2026-12-01', Removal_Date: '2026-12-05', Temp_Teacher_Email: 'x@aps.org', Temp_Teacher_Name: 'X' },
      { Status: 'CANCELLED', Classroom_ID: 'n7la', Start_Date: '2026-12-18', Removal_Date: '2026-12-23', Temp_Teacher_Email: 'y@aps.org', Temp_Teacher_Name: 'Y' }] };
  const temps = onCallTeachers(S, new Date());
  assert.deepEqual([...temps.keys()], ['n7la'], 'only an open assignment covering today');
  const courses = [{ id: 'n7la', teachers: [{ email: 'arun_aps865@aps.org' }, { email: 'vp_aps9006@aps.org' }] }];
  primaryOnly(S, courses, temps);
  assert.deepEqual(courses[0].teachers.map((t: any) => t.email.toLowerCase()), ['arun_aps865@aps.org', 'vigneshpriyanka_aps8105@aps.org'], 'Primary Teacher + On-Call Teacher; VP not counted');
  const card: any = { id: 'n7la', teachers: [{ email: 'arun_aps865@aps.org' }], students: [{ email: 'harini_aps437@aps.org' }] };
  applyClassLive({ at: 1, byCourse: { n7la: { code: 'started', detail: {}, inMeet: [{ e: 'vigneshpriyanka_aps8105@aps.org', since: 's', temp: 'VigneshPriyanka P R' }, { e: 'harini_aps437@aps.org', since: 's' }] } } }, card);
  assert.equal(card.teachers.length, 2); assert.equal(card.teachers[1].inMeet, true); assert.match(card.teachers[1].name, /On-Call Teacher/);
  assert.equal(card.students[0].inMeet, true);
});
