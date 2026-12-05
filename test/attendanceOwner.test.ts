/**
 * v0.41.0 — step 3 of "Attendance owned by Azure SQL" (TABLES_OWNER=…,attendance; Apps Script r156): the attendance week sheets as a
 * SHEET FAMILY of an owned table, the attendance sync run natively on Azure and stored in Azure SQL first, then mirrored to the Sheet.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { TablesOwner, TABLES, defOf } from '../src/db/tablesOwner';
import { MemorySheetStore } from '../src/db/sheetStore';
import { AttendanceOwnerSync } from '../src/db/attendanceOwner';
import { runNativeJob } from '../src/jobs/nativeJobs';
import { scriptSettingsFrom } from '../src/config';
import { restFromMock } from './jobsMock';
import { FakeSheets } from './tablesFake';
import type { SheetSnapshot } from '../src/data/types';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));
const have = fs.existsSync(path.join(GAS, 'test', 'coveragefixture.js'));
const J = (x: unknown) => JSON.parse(JSON.stringify(x));
const HEAD = ['Attendance Date', 'Course ID', 'Class Name'];
const att = TABLES.find((t) => t.key === 'attendance')!;
const wk = (n: number, rows = 2) => [HEAD].concat(Array.from({ length: rows }, (_v, i) => ['2026-09-1' + n, '70000000000' + i, 'Nilai ' + i]));
function google(sheets: Record<string, unknown[][]>) {
  return async (_b: any, names: string[]): Promise<SheetSnapshot> => ({ timeZone: 'America/New_York', titles: Object.keys(sheets), sheets: Object.fromEntries(names.map((n) => [n, sheets[n] ? { values: J(sheets[n]) } : null])) });
}

test('sheet family: every AWKnnATT sheet is owned (imported once, found again in Azure SQL), the label itself never; other sheets are not', async () => {
  assert.ok(defOf(att, 'AWK13ATT') && defOf(att, 'AWK101ATT')); assert.equal(defOf(att, 'OLD_AWK01ATT'), null); assert.equal(defOf(att, 'AWKnnATT'), null);
  const gs: Record<string, unknown[][]> = { AWK01ATT: wk(1), AWK02ATT: wk(2), OLD_AWK01ATT: wk(1), Attendance_Summary: [['Course ID']], Course_AWK_Map: [['x']] };
  const store = new MemorySheetStore(), fake = new FakeSheets();
  for (const [n, g] of Object.entries(gs)) fake.seed(n, g);
  const owner = new TablesOwner(store, fake, ['attendance'], Date.now, () => {});
  await owner.start(google(gs), 1e9); owner.stop();
  assert.ok(owner.ready.has('attendance'));
  assert.deepEqual(owner.namesOf(att), ['Attendance_Summary', 'Attendance_Audit_Log', 'Course_Meet_Link_Detected', 'AWK01ATT', 'AWK02ATT']);
  assert.equal(owner.gridOf('attendance', 'AWK02ATT')!.values.length, 3); assert.equal(owner.gridOf('attendance', 'OLD_AWK01ATT'), null);
  assert.ok(owner.serves('attendance', 'AWK13ATT'), 'a week sheet not created yet is still Azure\'s'); assert.ok(!owner.serves('attendance', 'Course_AWK_Map'));
  assert.ok(owner.ownedSheets('attendance').includes('AWK01ATT'));
  // a second instance finds the family members in Azure SQL (no Google needed)
  const second = new TablesOwner(store, fake, ['attendance'], Date.now, () => {});
  await second.start(google({}), 1e9); second.stop();
  assert.deepEqual(second.namesOf(att).filter((n) => /^AWK/.test(n)), ['AWK01ATT', 'AWK02ATT']);
});

test('a run creates a new week sheet: stored in Azure SQL first, mirrored to the Sheet; sync Script Properties sent with the mirror (allow-list only); 20 sheets per status call', async () => {
  const gs: Record<string, unknown[][]> = {}; for (let w = 1; w <= 24; w++) gs['AWK' + String(w).padStart(2, '0') + 'ATT'] = wk(w % 10);
  const store = new MemorySheetStore(), fake = new FakeSheets(); for (const [n, g] of Object.entries(gs)) fake.seed(n, g);
  const owner = new TablesOwner(store, fake, ['attendance'], Date.now, () => {});
  await owner.start(google(gs), 1e9); owner.stop();
  await owner.saveTable('attendance', 'attendanceSync', 'azure-sync', async (writable) => {
    assert.ok(writable.attendance!.includes('AWK24ATT') && writable.attendance!.includes('Attendance_Summary'));
    return { value: { ok: 1 }, dirty: { AWK25ATT: wk(5, 3) }, timeZone: '', props: {} };
  });
  assert.ok(owner.namesOf(att).includes('AWK25ATT')); assert.equal((await store.getOwned('attendance', ['AWK25ATT'])).AWK25ATT!.values.length, 4);
  assert.deepEqual(owner.queueScriptProps(att, { attendanceLastSyncSummary_v1: '{"coursesSynced":3}', attendanceFullRefreshCursor_v1: null, AZURE_BRIDGE_SECRET: 'x' }),
    ['attendanceLastSyncSummary_v1', 'attendanceFullRefreshCursor_v1'], 'only the allow-listed sync properties, never anything else');
  assert.deepEqual(owner.pendingScriptProps(), { attendanceLastSyncSummary_v1: '{"coursesSynced":3}', attendanceFullRefreshCursor_v1: null });
  await owner.flush();
  assert.equal(fake.sheets.get('AWK25ATT')!.grid.length, 4, 'mirrored to the Google Sheet');
  const sp = fake.calls.find((c) => c.scriptProps);
  assert.ok(sp && /^AWK\d+ATT$/.test(sp.sheet) && !('AZURE_BRIDGE_SECRET' in sp.scriptProps!), 'sent with a sheet Azure SQL holds (no Attendance_Summary yet here)');
  assert.deepEqual(owner.pendingScriptProps(), {}, 'cleared once landed');
  let statusCalls = 0; const st = fake.status.bind(fake); fake.status = async (l) => { statusCalls++; assert.ok(l.length <= 20); return st(l); };
  await owner.check(); assert.ok(statusCalls >= 2, '28 sheets → 2 status calls of ≤ 20');
  // the Sheet changed outside Azure (Apps Script ran the sync while Azure was away) → merged row by row, nothing lost
  fake.edit('AWK03ATT', (g) => { g.push(['2026-09-13', '700000000009', 'late joiner']); });
  await owner.check();
  assert.equal(owner.gridOf('attendance', 'AWK03ATT')!.values.length, 4);
});

test('the attendance sync on Azure (the real Code.gs sync over the Apps Script fixture): stored in Azure SQL first, mirrored, an override saved meanwhile makes it run again', { skip: !have && 'Apps Script fixture not found' }, async () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { setup } = require(path.join(GAS, 'test', 'coveragefixture.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  let F: any; try { F = setup(); } finally { console.log = log; console.warn = warn; }
  const snap: Record<string, unknown[][]> = {}; for (const sh of F.env.wb.getSheets()) snap[sh.name] = J(sh.data);
  const { fetchApi } = restFromMock(F.G);
  const store = new MemorySheetStore(), fake = new FakeSheets(); for (const [n, g] of Object.entries(snap)) fake.seed(n, g);
  const owner = new TablesOwner(store, fake, ['attendance'], Date.now, () => {});
  await owner.start(google(snap), 1e9); owner.stop();
  // reads as the dashboard's data source does: owned sheets from Azure SQL, the rest from Google
  const readSheets = async (b: any, names: string[]) => {
    const base = await google(snap)(b, names);
    for (const n of names) { if (owner.serves('attendance', n)) { const g = owner.gridOf('attendance', n); base.sheets[n] = g ? { values: J(g.values) } : null; } }
    base.titles = base.titles.filter((n) => !owner.serves('attendance', n)).concat(owner.ownedSheets('attendance').filter((n) => owner.gridOf('attendance', n)));
    return base;
  };
  let calls = 0, bumped = false;
  const deps = async () => {
    calls++;
    if (!bumped) { bumped = true; await owner.saveTable('attendance', 'editAttendanceRecordStatus', 'admin@aps.org', async () => ({ value: null, dirty: { Attendance_Audit_Log: [['Edited At'], ['2026-12-05', 'admin@aps.org']] }, timeZone: '', props: {} })); }
    return { readSheets, fetchApi, settings: scriptSettingsFrom(J(F.G.PropertiesService.getScriptProperties().getProperties())), live: { script: J(F.env.props), user: {} }, bookIds: { TGT: 'main' as const, mock: 'attendance' as const } };
  };
  const sync = new AttendanceOwnerSync(owner, deps as any, () => {});
  const plain = await runNativeJob('apsDailyAttendanceSync', await deps() as any); // what the same sync produces (reference)
  calls = 0; bumped = true; // the reference run above already saved the "override"; run the owner sync with one more bump
  bumped = false;
  const r = await sync.run('test');
  assert.equal(r.ok, true, r.summary);
  assert.equal(r.attempts, 2, 'an override saved during the run → the run starts again on it');
  assert.ok(plain.ok && !plain.skipped, 'the fixture sync runs: ' + plain.error);
  {
    const weekDirty = Object.keys(plain.dirty).filter((n) => /^AWK\d+ATT$/.test(n));
    for (const n of weekDirty) { assert.ok(owner.gridOf('attendance', n), n + ' stored in Azure SQL'); }
    await owner.flush();
    for (const n of weekDirty) assert.deepEqual(J(fake.sheets.get(n)!.grid).length, J(owner.gridOf('attendance', n)!.values).length, n + ' mirrored');
    assert.ok(fake.calls.some((c) => c.scriptProps && 'attendanceLastSyncSummary_v1' in c.scriptProps), 'the last sync summary reaches Apps Script');
  }
  assert.equal(owner.gridOf('attendance', 'Attendance_Audit_Log')!.values.length, 2, 'the override is kept');
  // one run at a time
  const a = sync.run('a'), b = sync.run('b'); assert.equal(a, b); await a;
});
