/**
 * v0.44.0 — step 4 of "Attendance owned by Azure SQL": every attendance read (Dashboard screens, Ask Suga staff + parent chat) is
 * answered from Azure SQL; ATT_READS_SQL=on never answers one from the Google mirror (waits for Azure SQL after a restart, then refuses).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DbBackedDataSource } from '../src/db/dbData';
import { MemorySheetStore } from '../src/db/sheetStore';
import { TablesOwner } from '../src/db/tablesOwner';
import { readsStatus } from '../src/api/endpoints/attendanceSql';
import { ATTENDANCE_READS } from '../src/api/endpoints/classes';
import { AGENT_READS, CHILD_READS } from '../src/api/agentApi';
import { loadConfig } from '../src/config';
import { FakeSheets } from './tablesFake';
import type { SheetSnapshot } from '../src/data/types';

const TZ = 'America/New_York';
const J = (x: unknown) => JSON.parse(JSON.stringify(x));
const WEEK = [['Attendance Date', 'Course ID', 'Class Name'], ['2026-12-05', '700', 'Nilai 1']];
const MIRROR = [['Attendance Date', 'Course ID', 'Class Name'], ['OLD', 'mirror', 'Google']];
const REQ = { ranges: ["'AWK13ATT'!A2:C"], valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER', majorDimension: 'ROWS' };

function setup() {
  const google = { sheets: 0, values: 0 };
  const inner: any = {
    readSheets: async (_b: any, names: string[]): Promise<SheetSnapshot> => { google.sheets++; return { timeZone: TZ, titles: ['AWK13ATT', 'Course_AWK_Map'], sheets: Object.fromEntries(names.map((n) => [n, { values: J(MIRROR) }])) }; },
    readValues: async () => { google.values++; return { valueRanges: [{ range: 'x', values: [['mirror']] }] }; },
  };
  const db = new DbBackedDataSource(inner, new MemorySheetStore(), 15 * 60_000, Date.now, () => {});
  const fake = new FakeSheets(); fake.seed('AWK13ATT', WEEK);
  const owner = new TablesOwner(new MemorySheetStore(), fake, ['attendance'], Date.now, () => {});
  db.tables = owner;
  const load = async () => { await owner.start(async (_b: any, n: string[]) => ({ timeZone: TZ, titles: ['AWK13ATT'], sheets: Object.fromEntries(n.map((x) => [x, x === 'AWK13ATT' ? { values: J(WEEK) } : null])) }), 1e9); owner.stop(); };
  return { db, owner, google, load };
}

test('attendance owned and loaded: week sheets and batchGet ranges from Azure SQL, counted; other sheets not counted', async () => {
  const { db, google, load } = setup(); await load();
  const snap = await db.readSheets('attendance', ['AWK13ATT']);
  assert.deepEqual(snap.sheets.AWK13ATT!.values, WEEK);
  const v = await db.readValues('attendance', REQ as any);
  assert.equal(v.valueRanges![0].values![0][2], 'Nilai 1');
  await db.readSheets('attendance', ['Course_AWK_Map']); // not an attendance record sheet
  assert.equal(google.values, 0);
  assert.deepEqual({ sql: db.attReads.sql, google: db.attReads.google }, { sql: 2, google: 0 });
});

test('guard off (default): before Azure SQL has loaded, a read is answered as before and counted as Google', async () => {
  const { db, google } = setup();
  const snap = await db.readSheets('attendance', ['AWK13ATT']);
  assert.equal(snap.sheets.AWK13ATT!.values[1][1], 'mirror'); assert.equal(google.sheets, 1); assert.equal(db.attReads.google, 1);
});

test('ATT_READS_SQL=on: a read during loading waits and is answered from Azure SQL; if Azure SQL never loads it is refused — never the mirror', async () => {
  const a = setup(); a.db.attGuard = true;
  setTimeout(() => { void a.load(); }, 300);
  const snap = await a.db.readSheets('attendance', ['AWK13ATT']);
  assert.deepEqual(snap.sheets.AWK13ATT!.values, WEEK, 'Azure SQL, not the mirror');
  assert.deepEqual({ waited: a.db.attReads.waited, sql: a.db.attReads.sql }, { waited: 1, sql: 1 });
  const b = setup(); b.db.attGuard = true; b.db.attGuardWaitMs = 300;
  await assert.rejects(b.db.readValues('attendance', REQ as any), /ATTENDANCE_LOADING/);
  await assert.rejects(b.db.readSheets('attendance', ['AWK13ATT', 'Attendance_Summary']), /ATTENDANCE_LOADING/);
  assert.deepEqual({ g: b.google.sheets + b.google.values, refused: b.db.attReads.refused }, { g: 0, refused: 2 });
  // a Classes view load (Course_Meet_Link_Detected, Meet link map) is never held up by the guard
  await b.db.readSheets('attendance', ['Course_Meet_Link_Detected', 'Course_Meet_Link_Map']);
});

test('status for the admin panel; Ask Suga (staff + parent chat) reads attendance through the same Dashboard reads; the setting', async () => {
  const { db, owner, load } = setup(); db.attGuard = true; await load(); await db.readSheets('attendance', ['AWK13ATT']);
  const r = readsStatus({ data: db, tables: owner } as any)!;
  assert.equal(r.guard, true); assert.equal(r.owned, true); assert.equal(r.sql, 1); assert.equal(r.google, 0);
  assert.equal(readsStatus({ data: {} } as any), null);
  for (const fn of ['getAttendanceRecordsForViewer', 'getAttendanceWeekOptions']) {
    assert.ok(ATTENDANCE_READS.includes(fn) && AGENT_READS.includes(fn) && CHILD_READS.includes(fn), fn + ': Ask Suga uses the Dashboard read');
  }
  assert.equal(loadConfig({ ATT_READS_SQL: 'on' } as any).attReadsSql, true);
  assert.equal(loadConfig({} as any).attReadsSql, false);
});
