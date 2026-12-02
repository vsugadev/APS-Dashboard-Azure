/**
 * v0.30.0: live Google Meet class status worked out ON AZURE (src/live/nativeClassLive.ts). The real Code.gs module runs in the
 * Apps Script mock (the class card Apps Script shows), then the same code runs on Azure with every Google request over REST —
 * answered by the SAME mock services — and the status, its text and the people "in Meet" must be the same.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { NativeClassLive, RoutedClassLive, parseClassLiveMode, compareLive, emptyStats, statsLine } from '../src/live/nativeClassLive';
import type { ClassLive, ClassLiveSource } from '../src/live/classLive';
import { scriptSettingsFrom } from '../src/config';
import { restFromMock } from './jobsMock';
import type { ApiAnswer, ApiRequest } from '../src/gas/jobsRuntime';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));
const have = fs.existsSync(path.join(GAS, 'test', 'gradingfixture.js'));
const J = (x: unknown) => JSON.parse(JSON.stringify(x));
const RealDate = Date;
const at = (hm: string) => '2026-10-09T' + hm + ':00-04:00'; // Friday; N3EF = FRI 6:30 - 8:00 PM EST
const ms = (hm: string) => new RealDate(at(hm)).getTime();
const TA = 'teachera_aps101@avvaiyarpadasalai.org', JO = 'joshua_aps3407@avvaiyarpadasalai.org';
const ended = (email: string, from: string, to: string, code?: string) => ({ actor: { email }, id: { time: new RealDate(ms(to)).toISOString() },
  events: [{ name: 'call_ended', parameters: [{ name: 'meeting_code', value: code || 'AAABBBBCCC' }, { name: 'duration_seconds', intValue: String((ms(to) - ms(from)) / 1000) }, { name: 'organizer_email', value: TA }] }] });

function setNow(G: any, hm: string) { const T = ms(hm); class D extends RealDate { constructor(...a: any[]) { if (a.length) super(...(a as [])); else super(T); } static now() { return T; } } G.Date = D; }
function setup(audit?: any[]) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { build } = require(path.join(GAS, 'test', 'gradingfixture.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const F: any = build(); const { G, env } = F;
    { const sh0 = env.wb.insertSheet('__p'); const P = Object.getPrototypeOf(sh0); P.clearContents = P.clearContents || function (this: any) { this.data = []; return this; }; P.autoResizeColumns = P.autoResizeColumns || function (this: any) { return this; }; delete env.wb.sheets.__p; }
    setNow(G, '12:00'); G.syncClassroomData();
    env.ctx.AdminReports.Activities.list = (_u: string, _app: string, o: any) => { const s = new RealDate(o.startTime).getTime(), e = o.endTime ? new RealDate(o.endTime).getTime() : Infinity;
      return { items: (F.audit || []).filter((it: any) => { const x = new RealDate(it.id.time).getTime(); return x >= s && x <= e; }) }; };
    F.audit = audit || [];
    F.card = (hm: string) => { setNow(G, hm); delete env.cache['aps_class_meet_live_v1']; const log2 = console.log; console.log = () => {}; try { return J(G.getDashboardData(F.tok('admin@aps.org', 'admin'))).courses.find((c: any) => String(c.id) === F.ids.N3EF); } finally { console.log = log2; } };
    return F;
  } finally { console.log = log; console.warn = warn; }
}
/** REST → the mock: Classroom / Reports / Directory as in the jobs tests, + Meet REST through the mock's UrlFetchApp.fetchAll */
function rest(F: any) {
  const base = restFromMock(F.G);
  const fetchApi = async (r: ApiRequest): Promise<ApiAnswer> => {
    if (/^https:\/\/meet\.googleapis\.com\//.test(r.url)) {
      base.calls.push(r);
      const x = F.env.ctx.UrlFetchApp.fetchAll ? F.env.ctx.UrlFetchApp.fetchAll([{ url: r.url }])[0] : { getResponseCode: () => 403, getContentText: () => 'denied' };
      const code = x.getResponseCode(), t = x.getContentText(); let body: any; try { body = JSON.parse(t); } catch { body = t; }
      return code === 200 ? { ok: true, status: 200, body } : { ok: false, status: code, body, error: 'HTTP ' + code };
    }
    return base.fetchApi(r);
  };
  return { fetchApi, calls: base.calls };
}
function nativeFor(F: any, hm: () => string, withAppsMarks = false) {
  const { testConfig } = require('./helpers');
  const { FixtureDataSource } = require('../src/data/sources');
  const snap = () => { const all: Record<string, unknown[][]> = {}; for (const sh of F.env.wb.getSheets()) all[sh.name] = J(sh.data); return all; };
  const cfg = testConfig({ scriptSettings: scriptSettingsFrom(J(F.G.PropertiesService.getScriptProperties().getProperties())), targetSpreadsheetId: 'TGT', attendanceSpreadsheetId: 'mock' });
  const r = rest(F);
  const nl = new NativeClassLive({ ctx: () => { const s = snap(); return { cfg, data: new FixtureDataSource({ courses: [], userRoles: {}, accessOverrides: {}, sheets: { main: s, attendance: s } as any }),
    live: { get: async () => { const p = J(F.env.props); if (!withAppsMarks) { delete p.classStartedMarkMap; delete p.classMeetEndedMarkMap; } return { script: p, user: {} }; } } } as any; },
    tokens: async () => 't', fetchApi: r.fetchApi, now: () => ms(hm()) });
  return { nl, calls: r.calls };
}

test('AZURE_CLASS_LIVE modes', () => {
  assert.equal(parseClassLiveMode(undefined), 'on'); assert.equal(parseClassLiveMode(' Native '), 'native'); assert.equal(parseClassLiveMode('compare'), 'compare');
  assert.equal(parseClassLiveMode('off'), 'off'); assert.equal(parseClassLiveMode('nonsense'), 'on');
});

test('native live Meet status = Apps Script\'s: Meet REST live (teacher + student) → Class Started, people in Meet; conference over → Class Ended (Azure keeps its own "started" mark)', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup(); const { G, env } = F;
  setNow(G, '12:00'); G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  let live = true;
  env.ctx.AdminDirectory.Users.get = (id: string) => ({ primaryEmail: ({ TA, UJ: JO } as any)[id] });
  env.ctx.UrlFetchApp.fetchAll = (reqs: any[]) => reqs.map((r) => {
    if (/\/spaces\/abc-defg-hij$/.test(r.url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify(live ? { name: 'spaces/x', activeConference: { conferenceRecord: 'conferenceRecords/c1' } } : { name: 'spaces/x' }) };
    if (/conferenceRecords\/c1\/participants/.test(r.url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ participants: [
      { signedinUser: { user: 'users/TA' }, earliestStartTime: new RealDate(ms('18:27')).toISOString() }, { signedinUser: { user: 'users/UJ' }, earliestStartTime: new RealDate(ms('18:29')).toISOString() }] }) };
    return { getResponseCode: () => 403, getContentText: () => 'denied' };
  });
  let hm = '18:35';
  const { nl, calls } = nativeFor(F, () => hm);
  const apps = F.card('18:35');
  const az = (await nl.compute()).byCourse[F.ids.N3EF];
  assert.equal(apps.classStatusLabel, 'Class Started');
  assert.equal(az.code, apps.classStatus); assert.equal(az.detail.text, apps.classMeetDetail.text); assert.equal(az.detail.liveNow, true);
  assert.deepEqual(az.inMeet.map((x) => x.e).sort(), [JO, TA].sort());
  assert.ok(calls.some((c) => /meet\.googleapis\.com\/v2\/spaces\/abc-defg-hij$/.test(c.url)), 'Meet REST over the service account');
  assert.ok(calls.some((c) => /\/admin\/directory\/v1\/users\/TA/.test(c.url)), 'who a participant is: Admin Directory');
  assert.ok(nl.lastRun!.passes <= 8, 'few passes: ' + nl.lastRun!.passes);
  // the teacher closes the Meet early
  live = false; hm = '19:10';
  const apps2 = F.card('19:10');
  const az2 = (await nl.compute()).byCourse[F.ids.N3EF];
  assert.equal(apps2.classStatusLabel, 'Class Ended');
  assert.equal(az2.code, apps2.classStatus); assert.equal(az2.detail.text, apps2.classMeetDetail.text);
  assert.deepEqual(az2.inMeet, [], 'nobody lit up after the class ended');
});

test('native = Apps Script: Meet audit log only (people who left) → started; nobody and no live check → "status not available"', { skip: !have && 'Apps Script fixture not found' }, async () => {
  let F = setup([ended(TA, '18:29', '18:40'), ended(JO, '18:30', '18:41')]);
  let hm = '18:45';
  let n = nativeFor(F, () => hm);
  let apps = F.card(hm), az = (await n.nl.compute()).byCourse[F.ids.N3EF];
  assert.equal(az.code, apps.classStatus); assert.equal(az.detail.text, apps.classMeetDetail.text);
  assert.deepEqual(az.detail.sources, apps.classMeetDetail.sources);
  // Code.gs's own refresh time (45 s in class time) holds on Azure too: a second refresh 20 s later calls Google for nothing
  const before = n.calls.length; hm = '18:45'; await n.nl.compute();
  assert.equal(n.calls.length, before, 'no Google call within the refresh time');
  F = setup(); hm = '18:45'; n = nativeFor(F, () => hm);
  apps = F.card(hm); az = (await n.nl.compute()).byCourse[F.ids.N3EF];
  assert.equal(apps.classMeetDetail.text, 'Live Google Meet status not available for this class');
  assert.equal(az.code, apps.classStatus); assert.equal(az.detail.text, apps.classMeetDetail.text); assert.equal(az.detail.statusUnknown, true);
  // not in any Meet window → no live status at all (schedule-based, as on Apps Script)
  hm = '12:00'; const none = await n.nl.compute();
  assert.deepEqual(none.byCourse, {});
});

test('a Join click on the Azure dashboard counts like Apps Script\'s (own teacher only; admin never)', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup(); const { G } = F;
  let hm = '18:15'; const { nl } = nativeFor(F, () => hm);
  setNow(G, '18:15'); assert.equal(G.recordMeetJoinClick(F.tok(TA, 'teacher'), F.ids.N3EF).recorded, true);
  nl.noteJoin(TA, F.ids.N3EF); nl.noteJoin('admin@aps.org', F.ids.N3EF);
  hm = '18:20';
  const apps = F.card('18:20'), az = (await nl.compute()).byCourse[F.ids.N3EF];
  assert.match(apps.classMeetDetail.text, /teacher joined/);
  assert.equal(az.code, apps.classStatus); assert.equal(az.detail.text, apps.classMeetDetail.text);
  assert.deepEqual(az.detail.sources, ['Dashboard Join']);
});

test('routing: compare shows Apps Script\'s answer and counts agreement; native shows Azure\'s and falls back to Apps Script', async () => {
  const mk = (code: string, text: string, people: string[]): ClassLive => ({ at: Date.now(), byCourse: { '1': { code, detail: { text }, inMeet: people.map((e) => ({ e, since: '' })) } } });
  const A = mk('started', 'Teacher joined 6:31 PM · 2 students joined', ['a', 'b']);
  const src = (v: ClassLive | null, error = ''): ClassLiveSource & { error: string } => ({ peek: async () => v, error });
  const native: any = { peek: async () => mk('started', 'Teacher joined 6:31 PM · 2 students joined', ['a', 'b']), error: '', noteJoin: () => undefined };
  const logs: string[] = [];
  const cmp = new RoutedClassLive('compare', src(A), native, Date.now, (m) => logs.push(m));
  assert.equal(await cmp.peek(), A);
  await new Promise((r) => setImmediate(r));
  cmp.hourly(); assert.match(logs[0], /1 class check\(s\) — same status 100%, same people in Meet 100%/);
  const nat = new RoutedClassLive('native', src(A), { ...native, peek: async () => null, error: 'HTTP 403' } as any);
  assert.equal(await nat.peek(), A, 'Azure could not work it out → Apps Script\'s answer');
  const own = mk('completed', 'Class ended around 7:40 PM', []);
  assert.equal(await new RoutedClassLive('native', src(A), { ...native, peek: async () => own } as any).peek(), own);
  const s = emptyStats(); compareLive(A, mk('yet_to_start', 'Live Google Meet status not available for this class', []), s);
  assert.equal(s.sameStatus, 0); assert.match(statsLine(s), /same status 0%/);
});
