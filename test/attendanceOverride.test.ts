/**
 * v0.55.3 — attendance Override with TABLES_OWNER=…,attendance (v0.41.0 table): the real Code.gs editAttendanceRecordStatus /
 * bulkOverrideAttendance run on Azure (they were not copied into the Azure scope, so Save failed with "S[fn] is not a function").
 * Compared with Code.gs over the same Apps Script fixture: the answer, the week sheet and the audit log. Permissions are Code.gs's own
 * (a class's teacher may edit a student of that class; another teacher may not).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { scriptSettingsFrom } from '../src/config';
import { TABLE_FNS } from '../src/db/tablesOwner';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));
const have = fs.existsSync(path.join(GAS, 'test', 'coveragefixture.js'));
const J = (x: unknown) => JSON.parse(JSON.stringify(x));

test('every owned-table save (TABLE_FNS) is copied into the Azure Code.gs scope — none can fail with "S[fn] is not a function"', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'gas', 'scope.generated.ts'), 'utf8');
  for (const fn of TABLE_FNS) assert.match(src, new RegExp('\\nfunction ' + fn + '\\('), fn + ' is missing from src/gas/scope.generated.ts (tools/gen-gas-scope.js FEATURES)');
});

test('attendance Override owned by Azure SQL: a teacher overrides a student of their class — same answer, week sheet and audit log as Code.gs; another teacher is refused', { skip: !have && 'Apps Script fixture not found' }, async () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { setup, ID, D } = require(path.join(GAS, 'test', 'coveragefixture.js'));
  const log = console.log, warn = console.warn, err = console.error; console.log = () => {}; console.warn = () => {}; console.error = () => {};
  let F: any;
  try { F = setup(); } finally { console.log = log; console.warn = warn; console.error = err; }
  const G = F.G;
  // one captured week: a student of EA (teacher Ayana) and a student of ED, both ABSENT
  const start = G.getAttendanceWeek1Start_(); const date = String(start ? G.ttmToday_(new Date(new Date(start).getTime() + 3 * 86400000)) : '2026-12-04');
  const awk = G.attWeekSheetNameForDate_(date, start); assert.ok(awk, 'week sheet name for ' + date);
  const AWB = G.getAttendanceWorkbook_(); const sh = AWB.getSheetByName(awk) || AWB.insertSheet(awk);
  const rec = (cid: string, cname: string, email: string, name: string) => G.attRecordToRow_({ date, courseId: cid, className: cname, level: 'MUNMAZHALAI', section: 'EA', day: 'FRI', schedStart: '6:30 PM', schedEnd: '8:00 PM', tz: 'EST', academicYear: 'AY26-27',
    personName: name, apsId: 'APS6650', email, role: 'STUDENT', sessionCount: 0, sessionDetails: '', firstJoin: '', lastLeave: '', activeMinutes: 0, status: 'ABSENT', lastUpdated: '12/04/2026 9:00 PM',
    autoStatus: 'ABSENT', captureSource: 'GM', weekOf: 'WK-' + date, weekNo: 13, callMinutes: 95, attendedPct: 0, autoScore: 0, score: 0, actualClassMinutes: 95, effectiveClassMinutes: 95 });
  const STU_A = 'sa0_aps6650' + D, STU_D = 'sd0_aps6680' + D;
  sh.data = [J(G.ATTENDANCE_HEADER_ROW), rec(ID.EA, 'MUNMAZHALAI - EA | FRI 6:30 - 8:00 PM EST | AY26-27', STU_A, 'Stu A0'), rec(ID.ED, 'MUNMAZHALAI - ED | FRI 6:30 - 8:00 PM EST | AY26-27', STU_D, 'Stu D0')];
  const all: Record<string, unknown[][]> = {}; for (const s of F.env.wb.getSheets()) all[s.name] = J(s.data);
  const attAll: Record<string, unknown[][]> = {}; for (const s of AWB.getSheets()) attAll[s.name] = J(s.data);

  const { testContext, testConfig } = await import('./helpers');
  const { FixtureDataSource } = await import('../src/data/sources') as any;
  const { FixtureLiveSource } = await import('../src/live/liveSource');
  const { MemorySheetStore } = await import('../src/db/sheetStore');
  const { DbBackedDataSource } = await import('../src/db/dbData');
  const { TablesOwner } = await import('../src/db/tablesOwner');
  const { FakeSheets } = await import('./tablesFake');
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'ATT', targetSpreadsheetId: 'TGT',
    tablesOwned: ['attendance'], appsScriptBridgeSecret: 'k'.repeat(64) } as any);
  const inner = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: { main: all, attendance: attAll } });
  const store = new MemorySheetStore(); const db = new DbBackedDataSource(inner, store);
  const fake = new FakeSheets(); for (const [n, g] of Object.entries(attAll)) fake.seed(n, g);
  const owner = new TablesOwner(store, fake, ['attendance'], Date.now, () => undefined); db.tables = owner;
  const ctx = testContext({ cfg }); ctx.data = db; ctx.live = new FixtureLiveSource({ script: F.env.props, user: F.env.userProps || {} }); ctx.tables = owner;
  await owner.start((b: any, n: any) => inner.readSheets(b, n), 3_600_000); owner.stop();
  const reg = (await import('../src/server')).buildRegistry();

  const both = async (email: string, role: string, args: unknown[]) => {
    console.log = () => {}; console.warn = () => {}; console.error = () => {};
    let gas: any; try { gas = J(G.editAttendanceRecordStatus(F.tok(email, role), ...J(args))); } catch (e) { gas = { err: (e as Error).message }; } finally { console.log = log; console.warn = warn; console.error = err; }
    const az: any = await reg.call(ctx, 'editAttendanceRecordStatus', [await ctx.sessions.create({ email, role }), ...J(args)]);
    return { gas, az: 'ok' in az ? az.ok : { err: az.err } };
  };
  const AYANA = 'ayana_aps8123' + D;
  const r = await both(AYANA, 'teacher', [ID.EA, date, STU_A, 'STUDENT', 'PRESENT', 'Teacher confirmed this student attended the class']);
  assert.ok(!r.az.err, 'Azure: ' + JSON.stringify(r.az)); assert.ok(!r.gas.err, 'Code.gs: ' + JSON.stringify(r.gas));
  assert.deepEqual(r.az, r.gas, 'same answer'); assert.equal(r.az.status, 'PRESENT'); assert.equal(r.az.score, 100);
  const strip = (g: unknown[][]) => (g || []).map((row) => (row as unknown[]).map((v, j) => (j === 20 || j === 24 ? '' : String(v === null || v === undefined ? '' : v)))); // time stamps
  assert.deepEqual(strip(owner.gridOf('attendance', awk)!.values as unknown[][]), strip(J(AWB.getSheetByName(awk).data)), awk + ': same week sheet');
  const audit = (g: unknown[][]) => (g || []).slice(1).map((row) => (row as unknown[]).slice(1).map(String));
  assert.deepEqual(audit(owner.gridOf('attendance', 'Attendance_Audit_Log')!.values as unknown[][]), audit(J(AWB.getSheetByName('Attendance_Audit_Log').data)), 'same audit log row');
  // another class's teacher → refused, same message, nothing changed
  const r2 = await both(AYANA, 'teacher', [ID.ED, date, STU_D, 'STUDENT', 'PRESENT', 'Trying to change another class record']);
  assert.ok(r2.az.err && r2.az.err === r2.gas.err, 'refused the same way: ' + JSON.stringify(r2));
});

test('phones: while a dialog is open, Ask Suga / the chat bubble / "Found a problem?" / the smoke-test button step aside (no button in the dialog is covered)', () => {
  const sj = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'aps-suga.js'), 'utf8');
  for (const sel of ['.aps-suga-btn', '.chat-toggle-btn', '#apsParallelBar', '#apsSmokeBtn']) assert.ok(sj.includes('body:has(.modal-overlay.open) ' + sel), sel + ' hidden while a dialog is open');
  assert.match(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'aps-smoke.js'), 'utf8'), /b\.id = 'apsSmokeBtn'/);
});
