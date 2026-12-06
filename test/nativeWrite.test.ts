/**
 * v0.43.0 (Apps Script r158) — the daily syncs WRITTEN by Azure (NATIVE_WRITE): class list, roster + grades, Meet links.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { NATIVE_WRITES, NativeWriter, freshSource, type JobWritePort } from '../src/jobs/nativeWrite';
import { runNativeJob, type NativeRun } from '../src/jobs/nativeJobs';
import { TablesOwner } from '../src/db/tablesOwner';
import { MemorySheetStore } from '../src/db/sheetStore';
import { scriptSettingsFrom } from '../src/config';
import { restFromMock } from './jobsMock';
import { FakeSheets } from './tablesFake';
import type { SheetSnapshot } from '../src/data/types';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));
const have = fs.existsSync(path.join(GAS, 'test', 'coveragefixture.js'));
const J = (x: unknown) => JSON.parse(JSON.stringify(x));
const quiet: (m: string) => void = () => {};

function run(dirty: Record<string, { book: 'main' | 'attendance'; grid: unknown[][] }>, extra: Partial<NativeRun> = {}): NativeRun {
  return { job: 'x', ok: true, passes: 1, apiCalls: 3, apiErrors: 0, ms: 10, writes: [], dirty, scriptWrites: {}, value: { ok: true }, ...extra } as unknown as NativeRun;
}
function port(stale: string[][] = []) {
  const calls: any[] = []; let n = 0;
  const p: JobWritePort = {
    base: async (h) => { calls.push({ base: h }); return Object.fromEntries(NATIVE_WRITES[h].sheets.map((s) => [s.name, { hash: 'h-' + s.name, exists: true }])); },
    apply: async (req) => { calls.push({ apply: J(req) }); const s = stale[n++] || []; return s.length ? { stale: s } : { applied: req.sheets.map((x) => x.name) }; },
  };
  return { p, calls };
}
const noDeps = async () => ({} as any);

test('the lists are the SAME as AzureBridge.gs AZURE_JOB_WRITES_, and every sheet exists in Code.gs', { skip: !fs.existsSync(path.join(GAS, 'AzureBridge.gs')) && 'gas-source not found' }, () => {
  const src = fs.readFileSync(path.join(GAS, 'AzureBridge.gs'), 'utf8');
  const m = /var AZURE_JOB_WRITES_ = (\{[\s\S]*?\n\});/.exec(src); assert.ok(m, 'AZURE_JOB_WRITES_ found');
  const sp = (o: any) => J(Object.fromEntries(Object.entries(o).map(([k, v]: any) => [k, { sheets: v.sheets, props: v.props }])));
  assert.deepEqual(sp(vm.runInNewContext('(' + m![1] + ')')), sp(NATIVE_WRITES), 'the same sheets and settings on both sides');
  const code = fs.readFileSync(path.join(GAS, 'Code.gs'), 'utf8');
  for (const spec of Object.values(NATIVE_WRITES)) for (const s of spec.sheets) assert.ok(code.includes("'" + s.name + "'"), s.name + ' is named in Code.gs');
  assert.ok(!NATIVE_WRITES.classroomRosterAutoSync.props.includes('ROSTER_SYNC_RUNNING'), 'the running marker stays Apps Script\'s');
});

test('written by Azure: fingerprints first, then the job, then one apply with only the changed sheets + listed settings', async () => {
  const { p, calls } = port(); const order: string[] = [];
  const w = new NativeWriter(p, null, async () => { order.push('deps'); return {} as any; }, quiet, async (h) => {
    order.push('run'); assert.equal(calls.length, 1, 'fingerprints taken BEFORE the job reads anything');
    return run({ Roster_Students: { book: 'main', grid: [['Email'], ['a@x']] } }, { scriptWrites: { ROSTER_DATA_GEN: '7', ROSTER_SYNC_RUNNING: '1', AZURE_BRIDGE_SECRET: 'x' } } as any);
  });
  const r = await w.run('classroomRosterAutoSync');
  assert.equal(r.ok, true); assert.equal(r.handedToAppsScript, false); assert.match(r.summary, /Roster_Students; 1 setting/);
  const a = calls[1].apply; assert.deepEqual(a.sheets.map((s: any) => [s.name, s.baseHash]), [['Roster_Students', 'h-Roster_Students']]);
  assert.deepEqual(a.props, { ROSTER_DATA_GEN: '7' }, 'never the running marker or anything not listed');
  assert.equal(w.last.classroomRosterAutoSync.ok, true);
});

test('handed to Apps Script: a change outside the sheets (Classroom co-teacher), a sheet not listed, a failed run, an unknown job', async () => {
  const cases: [NativeRun, RegExp][] = [
    [run({ Courses: { book: 'main', grid: [] } }, { writes: [{ kind: 'Classroom Courses.Teachers.create' }] } as any), /outside its sheets.*Teachers\.create/],
    [run({ Courses: { book: 'main', grid: [] }, Dashboard_User_Roles: { book: 'main', grid: [] } }), /also changed Dashboard_User_Roles/],
    [run({}, { ok: false, error: 'quota' } as any), /failed on Azure: quota/],
  ];
  for (const [res, re] of cases) {
    const { p, calls } = port();
    const r = await new NativeWriter(p, null, noDeps, quiet, async () => res).run('apsDailyForceSync');
    assert.equal(r.handedToAppsScript, true); assert.match(r.summary, re); assert.ok(!calls.some((c) => c.apply), 'nothing applied');
  }
  assert.equal((await new NativeWriter(port().p, null, noDeps, quiet, async () => run({})).run('syncAttendanceForAllCourses')).handedToAppsScript, true);
  const sk = await new NativeWriter(port().p, null, noDeps, quiet, async () => run({}, { skipped: true } as any)).run('apsDailyForceSync');
  assert.equal(sk.ok, true); assert.equal(sk.handedToAppsScript, false);
});

test('stale: a sheet changed while the job ran → run once more on fresh data; stale twice → handed to Apps Script', async () => {
  let runs = 0;
  const one = port([['Courses']]);
  const r1 = await new NativeWriter(one.p, null, noDeps, quiet, async () => { runs++; return run({ Courses: { book: 'main', grid: [['x']] } }); }).run('apsDailyForceSync');
  assert.equal(r1.ok, true); assert.equal(r1.attempts, 2); assert.equal(runs, 2); assert.equal(one.calls.filter((c) => c.base).length, 2, 'new fingerprints for the second run');
  const two = port([['Courses'], ['Class_Access_Map']]);
  const r2 = await new NativeWriter(two.p, null, noDeps, quiet, async () => run({ Courses: { book: 'main', grid: [['x']] } })).run('apsDailyForceSync');
  assert.equal(r2.handedToAppsScript, true); assert.match(r2.summary, /^stale: Class_Access_Map/);
});

test('Meet links owned by Azure SQL (TABLES_OWNER=…,meetLinks): stored in Azure SQL (version-checked), no Apps Script fingerprint; a save meanwhile → stale', async () => {
  const head = [['Course ID', 'Meet Link', 'Source', 'Updated At']];
  const gs: Record<string, unknown[][]> = { Course_Meet_Link_Map: head.concat([['1', 'https://meet.google.com/aaa-bbbb-ccc', 'auto', '']]) };
  const google = async (_b: any, names: string[]): Promise<SheetSnapshot> => ({ timeZone: 'UTC', titles: Object.keys(gs), sheets: Object.fromEntries(names.map((n) => [n, gs[n] ? { values: J(gs[n]) } : null])) });
  const store = new MemorySheetStore(), fake = new FakeSheets(); fake.seed('Course_Meet_Link_Map', gs.Course_Meet_Link_Map);
  const owner = new TablesOwner(store, fake, ['meetLinks'], Date.now, quiet);
  await owner.start(google, 1e9); owner.stop();
  const grid = head.concat([['1', 'https://meet.google.com/aaa-bbbb-ccc', 'auto', ''], ['2', 'https://meet.google.com/ddd-eeee-fff', 'auto', '']]);
  const { p, calls } = port();
  const r = await new NativeWriter(p, owner, noDeps, quiet, async () => run({ Course_Meet_Link_Map: { book: 'attendance', grid } }, { scriptWrites: { APS_MEET_AUTOMAP_NOTFOUND: '{}' } } as any)).run('apsDailyMeetLinkAutoMap');
  assert.equal(r.ok, true, r.summary);
  assert.equal(owner.gridOf('attendance', 'Course_Meet_Link_Map')!.values.length, 3);
  assert.ok(!calls.some((c) => c.base), 'no Apps Script fingerprint for an owned sheet');
  assert.deepEqual(calls.find((c) => c.apply).apply.sheets, [], 'only the setting goes to Apps Script'); assert.deepEqual(calls.find((c) => c.apply).apply.props, { APS_MEET_AUTOMAP_NOTFOUND: '{}' });
  // an admin saves a mapping while the job runs → the job's result is not stored (twice → handed to Apps Script)
  const r2 = await new NativeWriter(port().p, owner, noDeps, quiet, async () => {
    await owner.saveTable('meetLinks', 'saveCourseMeetLinkMapping', 'admin@x', async () => ({ value: null, dirty: { Course_Meet_Link_Map: grid.concat([['3', 'https://meet.google.com/ggg-hhhh-iii', 'manual', '']]) }, timeZone: '', props: {} }));
    return run({ Course_Meet_Link_Map: { book: 'attendance', grid } });
  }).run('apsDailyMeetLinkAutoMap');
  assert.equal(r2.handedToAppsScript, true); assert.match(r2.summary, /^stale: Course_Meet_Link_Map/);
  assert.equal(owner.gridOf('attendance', 'Course_Meet_Link_Map')!.values.length, 4, 'the admin\'s save is kept');
  // freshSource: owned sheets from Azure SQL, the rest from Google
  const fs2 = freshSource({ readSheets: async (_b: any, n: string[]) => ({ timeZone: 'UTC', titles: ['Courses'], sheets: Object.fromEntries(n.map((x) => [x, { values: [['g']] }])) }) } as any, owner);
  const snap = await fs2.readSheets('attendance', ['Course_Meet_Link_Map', 'Other']);
  assert.equal(snap.sheets.Course_Meet_Link_Map!.values.length, 4); assert.deepEqual(snap.sheets.Other!.values, [['g']]);
});

test('the real Code.gs roster + grades sync (fixture): only listed sheets change, nothing outside the sheets → written by Azure', { skip: !have && 'Apps Script fixture not found' }, async () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { setup } = require(path.join(GAS, 'test', 'coveragefixture.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  let F: any; try { F = setup(); } finally { console.log = log; console.warn = warn; }
  const snap: Record<string, unknown[][]> = {}; for (const sh of F.env.wb.getSheets()) snap[sh.name] = J(sh.data);
  const readSheets = async (_b: any, names: string[]) => ({ timeZone: 'America/New_York', titles: Object.keys(snap), sheets: Object.fromEntries(names.map((n) => [n, snap[n] ? { values: J(snap[n]) } : null])) });
  const deps = async () => ({ readSheets, fetchApi: restFromMock(F.G).fetchApi, settings: scriptSettingsFrom(J(F.G.PropertiesService.getScriptProperties().getProperties())),
    live: { script: J(F.env.props), user: J(F.env.userProps || {}) }, bookIds: { TGT: 'main' as const, mock: 'attendance' as const } }) as any;
  const { p, calls } = port();
  const r = await new NativeWriter(p, null, deps, quiet, (h, d) => { const l = console.log; console.log = () => {}; return runNativeJob(h, d).finally(() => { console.log = l; }); }).run('classroomRosterAutoSync');
  assert.equal(r.handedToAppsScript, false, r.summary);
  const a = calls.find((c) => c.apply).apply;
  assert.ok(a.sheets.length >= 1 && a.sheets.every((s: any) => NATIVE_WRITES.classroomRosterAutoSync.sheets.some((x) => x.name === s.name)), a.sheets.map((s: any) => s.name).join());
  assert.ok(!('ROSTER_SYNC_RUNNING' in a.props));
});

test('v0.46.2: the roster job\'s new-student e-mail is sent by Azure AFTER the write landed; without AZURE_MAIL it is handed to Apps Script; another outside change still is', async () => {
  const order: string[] = [], sent: any[] = [];
  const mailRun = (extra: any[] = []) => run({ Roster_Students: { book: 'main', grid: [['Email'], ['a@x']] }, New_Student_Email_Log: { book: 'main', grid: [['At'], ['now']] } },
    { writes: [{ kind: 'Mail (TICKETS)', detail: 't@x — New student', mail: { name: 'TICKETS', to: ['t@x'], cc: [], bcc: [], replyTo: '', subject: 'New student', html: '<p>h</p>', text: 't' } }, ...extra] } as any);
  const p = port();
  const realApply = p.p.apply; p.p.apply = async (r) => { order.push('apply'); return realApply(r); };
  const mail = { send: async (m: any) => { order.push('mail'); sent.push(m); return { ok: true, mode: 'LIVE' as const }; } };
  const r = await new NativeWriter(p.p, null, noDeps, quiet, async () => mailRun(), mail).run('classroomRosterAutoSync');
  assert.equal(r.handedToAppsScript, false, r.summary); assert.match(r.summary, /1 of 1 e-mail\(s\) sent by Azure/);
  assert.deepEqual(order, ['apply', 'mail'], 'the e-mail goes only after the write landed');
  assert.deepEqual([sent[0].to, sent[0].subject, sent[0].html], [['t@x'], 'New student', '<p>h</p>'], 'exactly the message Code.gs built');
  const noMail = await new NativeWriter(port().p, null, noDeps, quiet, async () => mailRun(), null).run('classroomRosterAutoSync');
  assert.equal(noMail.handedToAppsScript, true); assert.match(noMail.summary, /AZURE_MAIL/);
  const other = await new NativeWriter(port().p, null, noDeps, quiet, async () => mailRun([{ kind: 'Classroom Courses.Teachers.create', detail: 'x' }]), mail).run('classroomRosterAutoSync');
  assert.equal(other.handedToAppsScript, true); assert.match(other.summary, /Teachers\.create/);
  const stale = port([['Roster_Students'], ['Roster_Students']]); sent.length = 0;
  const st = await new NativeWriter(stale.p, null, noDeps, quiet, async () => mailRun(), mail).run('classroomRosterAutoSync');
  assert.equal(st.handedToAppsScript, true); assert.equal(sent.length, 0, 'stale → nothing written, no e-mail (Apps Script sends it)');
  assert.equal((await new NativeWriter(port().p, null, noDeps, quiet, async () => mailRun(), mail).run('apsDailyForceSync')).handedToAppsScript, true, 'only the jobs whose list allows e-mail');
});
