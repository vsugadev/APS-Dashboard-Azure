/** v0.40.0 — attendance week sheets imported into Azure SQL and checked, week by week (step 1 of "Attendance owned by Azure SQL"). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testContext, D } from './helpers';
import { buildRegistry } from '../src/server';
import { AttendanceSql, MemoryAttStore, parseWeekGrid, dateKey } from '../src/db/attendanceSql';
import type { DataSource, SheetSnapshot } from '../src/data/types';
import { DashboardPage } from '../src/web/render';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const HEAD = ['Attendance Date', 'Course ID', 'Class Name', 'Level', 'Section', 'Day', 'Scheduled Start', 'Scheduled End', 'Time Zone', 'Academic Year',
  'Person Name', 'APS ID', 'Email', 'Role', 'Session Count', 'Session Details', 'Actual First Join', 'Actual Last Leave', 'Active Minutes', 'Attendance Status'];
const row = (date: unknown, course: string, email: string, role: string, status = 'PRESENT') => { const r: unknown[] = new Array(HEAD.length).fill(''); r[0] = date; r[1] = course; r[2] = 'Nilai ' + course.slice(-1); r[12] = email; r[13] = role; r[19] = status; return r; };
/** a week sheet with `n` classes × (1 teacher + 3 students) */
function week(no: number, n = 3, status = 'PRESENT'): unknown[][] {
  const d = new Date(Date.UTC(2026, 8, 11 + (no - 1) * 7)).toISOString().slice(0, 10);
  const g: unknown[][] = [HEAD];
  for (let c = 1; c <= n; c++) { g.push(row(d, '70000000000' + c, 't' + c + '@aps.org', 'teacher')); for (let s = 1; s <= 3; s++) g.push(row(d, '70000000000' + c, 's' + c + s + '@aps.org', 'student', status)); }
  return g;
}
function source(books: Record<string, unknown[][]>, extra: string[] = ['Attendance_Summary', 'OLD_AWK01ATT']): DataSource & { reads: string[][] } {
  const reads: string[][] = [];
  return { reads, readSheets: async (_b: string, names: string[]): Promise<SheetSnapshot> => {
    reads.push(names);
    const sheets: SheetSnapshot['sheets'] = {}; for (const nm of names) sheets[nm] = books[nm] ? { values: books[nm].map((r) => r.slice()) } : null;
    return { timeZone: 'America/New_York', titles: Object.keys(books).concat(extra), sheets };
  } } as any;
}
const name = (no: number) => 'AWK' + String(no).padStart(2, '0') + 'ATT';

test('week sheet rows: the Code.gs key (class | date | e-mail | role), dates as text or serial, duplicates once, broken rows skipped', () => {
  assert.equal(dateKey(46276), '2026-09-11'); assert.equal(dateKey('2026-09-11T04:00:00.000Z'), '2026-09-11'); assert.equal(dateKey('2026-09-11'), '2026-09-11');
  const g = week(1, 1); g.push(row('2026-09-11', '700000000001', 'S11@aps.org ', 'student')); g.push(row('', '700000000001', 'x@aps.org', 'student')); g.push(row('2026-09-11', '', '', ''));
  const p = parseWeekGrid('AWK01ATT', g);
  assert.equal(p.rows.length, 4); assert.equal(p.duplicates, 1, 'S11@aps.org (case / spaces) = s11@aps.org'); assert.equal(p.skipped, 1);
  assert.equal(p.rows[0].key, '700000000001|2026-09-11|t1@aps.org|teacher');
  assert.equal(parseWeekGrid('AWK01ATT', [HEAD, row(46276, '700000000001', 't1@aps.org', 'teacher')]).rows[0].key, p.rows[0].key, 'serial date = same key');
});

test('import + check: every week imported, MATCH; a change, a new row and a removed row are applied and checked again; nothing re-written when unchanged', async () => {
  const books: Record<string, unknown[][]> = {}; for (let w = 1; w <= 13; w++) books[name(w)] = week(w);
  const src = source(books), store = new MemoryAttStore(), job = new AttendanceSql(src, store, () => {});
  let run = (await job.runOnce())!;
  assert.equal(run.weeks, 13); assert.equal(run.matched, 13); assert.equal(run.ok, true); assert.equal(run.rows, 13 * 12); assert.equal(run.written, 13 * 12);
  assert.equal(store.rows.size, 13 * 12);
  assert.ok(src.reads.slice(1).every((r) => r.length <= 5 && r.every((n) => /^AWK\d+ATT$/.test(n))), 'only week sheets, 5 at a time (not OLD_ backups)');
  let st = await job.status();
  assert.deepEqual(st.totals, { weeks: 13, matched: 13, sheetRows: 156, sqlRows: 156 }); assert.deepEqual(st.weeks.map((w) => w.week).slice(0, 3), ['AWK01ATT', 'AWK02ATT', 'AWK03ATT']);
  // unchanged → nothing written
  run = (await job.runOnce())!; assert.equal(run.written, 0); assert.equal(run.matched, 13);
  // Week 13: an override (status changed), a late joiner, a removed student
  const w13 = books[name(13)]; w13[2][19] = 'EXCUSED'; w13.push(row(w13[1][0], '700000000003', 'new@aps.org', 'student')); w13.splice(5, 1);
  run = (await job.runOnce())!;
  const c13 = (await job.status()).weeks.find((w) => w.week === 'AWK13ATT')!;
  assert.deepEqual([c13.status, c13.added, c13.changed, c13.removed, c13.sheetRows, c13.sqlRows], ['MATCH', 1, 1, 1, 12, 12]);
  assert.equal(JSON.parse(JSON.stringify(Array.from(store.rows.values()).find((r) => r.key === '700000000001|2026-12-04|s11@aps.org|student')!.cells))[19], 'EXCUSED');
});

test('check: a failed write is reported per week (ERROR), the other weeks still match; a week sheet that disappeared is kept in SQL (NO_SHEET); one run at a time', async () => {
  const books: Record<string, unknown[][]> = { [name(1)]: week(1), [name(2)]: week(2) };
  const store = new MemoryAttStore(), job = new AttendanceSql(source(books), store, () => {});
  store.failNext = 'Lock request time out period exceeded';
  const run = (await job.runOnce())!;
  const st = await job.status();
  assert.deepEqual(st.weeks.map((w) => [w.week, w.status]), [['AWK01ATT', 'ERROR'], ['AWK02ATT', 'MATCH']]); assert.match(st.weeks[0].error!, /Lock request/);
  assert.equal(run.ok, false); assert.match(run.error!, /1 week\(s\) do not match/);
  assert.equal((await job.runOnce())!.matched, 2, 'the next run imports it');
  delete books[name(2)];
  await job.runOnce();
  const gone = (await job.status()).weeks.find((w) => w.week === 'AWK02ATT')!;
  assert.deepEqual([gone.status, gone.sqlRows], ['NO_SHEET', 12]); assert.equal(store.rows.size, 24, 'never deleted from SQL');
  // single flight
  const slow = new AttendanceSql(source({ [name(1)]: week(1) }), new MemoryAttStore(), () => {});
  const a = slow.runOnce(), b = await slow.runOnce();
  assert.equal(b, null); await a;
});

test('a mismatch the import cannot fix is shown with counts and a sample without e-mail addresses', async () => {
  class Lossy extends MemoryAttStore { async apply(week: string, up: any[], del: string[]) { await super.apply(week, up.slice(1), del); } }
  const job = new AttendanceSql(source({ [name(1)]: week(1) }), new Lossy(), () => {});
  await job.runOnce();
  const c = (await job.status()).weeks[0];
  assert.equal(c.status, 'MISMATCH'); assert.equal(c.missing, 1); assert.equal(c.sample.length, 1); assert.ok(!/@/.test(c.sample[0]), c.sample[0]);
});

test('Admin panel calls: Admin / Super Admin only (role from the session), Check now single-flight; the page script only when the import runs', async () => {
  const reg = buildRegistry(), ctx = testContext();
  const admin = await ctx.sessions.create({ email: 'admin' + D, role: 'admin' }), sup = await ctx.sessions.create({ email: 'super' + D, role: 'superadmin' });
  const hm = await ctx.sessions.create({ email: 'hm' + D, role: 'headmaster' }), teacher = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' });
  assert.deepEqual((await reg.call(ctx, 'attendanceSqlStatus', [admin]) as any).ok, { allowed: true, enabled: false, shadow: { configured: false, runs: [], streak: 0, lastSevenMatch: 0 }, owner: { owned: false, ready: false, running: false, lastRun: null, pendingMirrors: 0 }, reads: null });
  for (const t of [hm, teacher]) {
    assert.deepEqual((await reg.call(ctx, 'attendanceSqlStatus', [t]) as any).ok, { allowed: false });
    assert.match((await reg.call(ctx, 'attendanceSqlCheckNow', [t]) as any).err, /Only APS administrators/);
  }
  assert.ok((await reg.call(ctx, 'attendanceSqlStatus', ['not-a-token']) as any).err, 'no session → refused');
  ctx.attSql = new AttendanceSql(source({ [name(1)]: week(1) }), new MemoryAttStore(), () => {});
  const go: any = (await reg.call(ctx, 'attendanceSqlCheckNow', [sup]) as any).ok;
  assert.deepEqual(go, { started: true });
  assert.deepEqual((await reg.call(ctx, 'attendanceSqlCheckNow', [admin]) as any).ok, { started: false, reason: 'A check is already running.' });
  while (ctx.attSql.running) await new Promise((r) => setTimeout(r, 5));
  const st: any = (await reg.call(ctx, 'attendanceSqlStatus', [admin]) as any).ok;
  assert.equal(st.enabled, true); assert.deepEqual(st.totals, { weeks: 1, matched: 1, sheetRows: 12, sqlRows: 12 });
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'attsql-')), 'Dashboard.html'); fs.writeFileSync(f, '<html><head></head><body></body></html>');
  const page = new DashboardPage(f, { theme: false });
  assert.match(page.render({ authUrl: '#', token: null, user: null, error: null, attSql: true }), /aps-att-sql\.js/);
  assert.ok(!/aps-att-sql\.js/.test(page.render({ authUrl: '#', token: null, user: null, error: null })));
});

// ---------------- v0.40.1: step 2 — the native attendance sync compared with Apps Script (shadow), row by row
import { compareShadow, compareAttendanceWeek } from '../src/jobs/nativeJobs';
import { shadowStatus } from '../src/api/endpoints/attendanceSql';

const HEAD2 = HEAD.concat(['Last Updated', 'Score']);
const r2 = (course: string, email: string, role: string, status: string, updated: string, score = '1', minutes = '60') => { const r = row('2026-12-04', course, email, role, status); r[18] = minutes; r.push(updated, score); return r; };
const nrun = (dirty: Record<string, unknown[][]>) => ({ job: 'apsDailyAttendanceSync', ok: true, ms: 1000, passes: 1, apiCalls: 3, apiErrors: 0, scriptWrites: {}, writes: [],
  dirty: Object.fromEntries(Object.entries(dirty).map(([n, g]) => [n, { book: 'attendance' as const, grid: g }])) });

test('v0.40.1 shadow: an attendance week sheet is compared by class | date | e-mail | role; "Last Updated" and row order do not count', () => {
  const sheet = [HEAD2, r2('700000000001', 't1@aps.org', 'teacher', 'PRESENT', '2026-12-04T23:00'), r2('700000000001', 's1@aps.org', 'student', 'ABSENT', '2026-12-04T23:00', '0')];
  const azure = [HEAD2, r2('700000000001', 's1@aps.org', 'student', 'ABSENT', '2026-12-04T23:01', '0'), r2('700000000001', 't1@aps.org', 'teacher', 'PRESENT', '2026-12-04T23:01')];
  const same = compareShadow(nrun({ AWK13ATT: azure }) as any, { AWK13ATT: sheet });
  assert.equal(same.verdict, 'MATCH', same.lines.join('\n')); assert.match(same.lines[0], /AWK13ATT: 2 attendance rows on Azure vs 2 in the Sheet — every row IDENTICAL/);
  // a status difference, a timing-only difference, a row only in the Sheet
  const az2 = [HEAD2, r2('700000000001', 't1@aps.org', 'teacher', 'PRESENT', 'x', '1', '55'), r2('700000000001', 's1@aps.org', 'student', 'PRESENT', 'x', '1')];
  const sh2 = sheet.concat([r2('700000000002', 's9@aps.org', 'student', 'PRESENT', 'x')]);
  const c = compareAttendanceWeek('AWK13ATT', az2, sh2);
  assert.deepEqual([c.common, c.onlyAzure, c.onlySheet, c.statusDiffer, c.otherDiffer], [2, 0, 1, 1, 1]);
  assert.ok(c.columns.includes('Attendance Status') && c.columns.includes('Active Minutes') && !c.columns.includes('Last Updated'));
  assert.ok(c.sample.every((x) => !/@/.test(x)), 'no e-mail addresses in the report');
  const diff = compareShadow(nrun({ AWK13ATT: az2 }) as any, { AWK13ATT: sh2 });
  assert.equal(diff.verdict, 'DIFFERENT'); assert.match(diff.lines[0], /1 row\(s\) with a different attendance status \/ score; 1 row\(s\) with different timing details only \(Active Minutes\); 1 only in the Sheet/);
});

test('v0.40.1 panel: the shadow runs of the attendance sync, matches in a row (7 = step 2 gate); not switched on → says how', async () => {
  const ctx = testContext();
  assert.deepEqual(await shadowStatus(ctx), { configured: false, runs: [], streak: 0, lastSevenMatch: 0 });
  const rows = ['MATCH', 'MATCH', 'MATCH', 'DIFFERENT', 'MATCH'].map((v, i) => ({ at: '2026-12-0' + (5 - i) + 'T12:00:00.000Z', verdict: v, summary: 'AWK13ATT: 12 attendance rows on Azure vs 12 in the Sheet — x\njob log (last pass): 3 line(s)\n2 passes' }));
  ctx.nativeShadow = { covers: (j: string) => j === 'apsDailyAttendanceSync', history: async () => rows } as any;
  const s = await shadowStatus(ctx);
  assert.equal(s.configured, true); assert.equal(s.streak, 3); assert.equal(s.lastSevenMatch, 4);
  assert.equal(s.runs[0].summary, 'AWK13ATT: 12 attendance rows on Azure vs 12 in the Sheet — x', 'only the week-sheet lines');
  ctx.nativeShadow = { covers: () => true, history: async () => { throw new Error('Login failed'); } } as any;
  assert.match((await shadowStatus(ctx)).error!, /could not be read: Login failed/);
});
