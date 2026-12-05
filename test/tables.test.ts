/**
 * v0.27.0 (Phase 5 step 2) — tables owned by Azure SQL, mirrored to the Google Sheets (src/db/tablesOwner.ts).
 * Unit tests with a fake Apps Script side that follows the AzureBridge.gs r145 rules (version, fingerprint, never
 * overwriting a change made in the Sheet). The real Code.gs functions run in test/classes.parity.test.ts "tables".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { TablesOwner, TABLES, TABLE_FNS, rowDelta, mergeGrids, sameGrid, TABLES_NOT_READY } from '../src/db/tablesOwner';
import { MemorySheetStore, decodeGrid } from '../src/db/sheetStore';
import { FakeSheets } from './tablesFake';
import { TABLE_KEYS, parseTablesOwner, loadConfig, configWarnings } from '../src/config';
import { changedEntries } from '../src/db/tablesSave';
import { WRITE_THROUGH, tableFallbackReason } from '../src/api/endpoints/writes';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));

const ROLES_H = ['Email', 'Role', 'Active', 'Updated At', 'Updated By'];
const quiet = () => undefined;

async function owner(keys = ['userRoles'], grids: Record<string, unknown[][]> = { Dashboard_User_Roles: [ROLES_H, ['a@x.org', 'teacher', true, '2026-11-01T00:00:00.000Z', 'admin@x.org']] }) {
  const store = new MemorySheetStore(), sheets = new FakeSheets();
  for (const [n, g] of Object.entries(grids)) sheets.seed(n, g);
  const o = new TablesOwner(store, sheets, keys, Date.now, quiet);
  await o.start(async (_b, names) => ({ timeZone: 'America/New_York', sheets: Object.fromEntries(names.map((n) => [n, grids[n] ? { values: grids[n] } : null])), titles: Object.keys(grids) }), 3_600_000);
  o.stop();
  return { o, store, sheets };
}

test('tables: the same table list as Code.gs constants, AzureBridge.gs APS_TABLES_, the config keys and the write-through list', { skip: !fs.existsSync(path.join(GAS, 'Code.gs')) && 'gas-source not found' }, () => {
  const code = fs.readFileSync(path.join(GAS, 'Code.gs'), 'utf8'), bridge = fs.readFileSync(path.join(GAS, 'AzureBridge.gs'), 'utf8');
  const constant = (n: string) => (new RegExp('var ' + n + "\\s*=\\s*'([^']+)'").exec(code) || [])[1];
  assert.equal(TABLES[0].sheets[0].name, constant('USER_ROLE_SHEET_NAME'));
  assert.deepEqual(TABLES[1].sheets.map((s) => s.name), [constant('UC_SHEET_'), constant('UC_AUDIT_SHEET_')]);
  assert.equal(TABLES[2].sheets[0].name, constant('TEACHER_AVAILABILITY_SHEET_NAME'));
  assert.equal(TABLES[3].sheets[0].name, constant('ATTENDANCE_MEET_LINK_MAP_SHEET_NAME'));
  assert.equal(TABLES[2].props![0], constant('TEACHER_AVAILABILITY_REALTIME_PROP_KEY'));
  // v0.28.0
  assert.deepEqual(TABLES[4].sheets.map((s) => s.name), [constant('HMVP_SHEET_'), constant('HMVP_AUDIT_SHEET_')]);
  assert.deepEqual(TABLES[5].sheets.map((s) => s.name), [constant('AC_SHEET_'), constant('AC_AUDIT_SHEET_')]);
  assert.equal(TABLES[6].sheets[0].name, constant('CTA_SELECTION_SHEET_'));
  assert.deepEqual(TABLES.map((t) => t.key), TABLE_KEYS);
  // AzureBridge.gs keeps the same tables (key, book, sheets, functions)
  const m = /var APS_TABLES_ = (\{[\s\S]*?\n\});/.exec(bridge); assert.ok(m, 'APS_TABLES_ in AzureBridge.gs');
  // eslint-disable-next-line no-new-func
  const gasTables = new Function('return ' + m![1])();
  for (const t of TABLES) assert.deepEqual({ book: gasTables[t.key].book, sheets: gasTables[t.key].sheets, fns: gasTables[t.key].fns }, { book: t.book, sheets: t.sheets.filter((s) => !s.pattern).map((s) => s.name), fns: t.fns }, t.key);
  // v0.41.0 (r156): sheet families (the attendance week sheets) and the Script Properties a native run may set — the same on both sides
  for (const t of TABLES) {
    const fam = t.sheets.filter((s) => s.pattern);
    assert.deepEqual(gasTables[t.key].families || {}, Object.fromEntries(fam.map((s) => [s.name, s.pattern!.source])), t.key + ' families');
    assert.deepEqual(gasTables[t.key].scriptProps || [], t.scriptProps || [], t.key + ' scriptProps');
  }
  const att = TABLES.find((t) => t.key === 'attendance')!;
  assert.deepEqual(att.sheets.filter((s) => !s.pattern).map((s) => s.name), [constant('ATTENDANCE_SUMMARY_SHEET_NAME'), constant('ATTENDANCE_AUDIT_LOG_SHEET_NAME'), constant('CLASS_MEET_DETECTED_SHEET_')]);
  for (const p of att.scriptProps!) assert.match(code, new RegExp("'" + p + "'"), p + ' is a Code.gs Script Property');
  // every owned save is also on the write-through list (Azure passes it to Apps Script when its database is not ready)
  for (const fn of TABLE_FNS) assert.ok(WRITE_THROUGH.includes(fn), fn);
  // every owned save in Code.gs asks AzureBridge.gs first (the Apps Script dashboard sends it to Azure when Azure owns it)
  for (const fn of TABLE_FNS) assert.match(code, new RegExp("apsTablesForward_\\('" + fn + "'"), fn + ' has the r145 hook');
});

test('tables: TABLES_OWNER parsing (all / a list / unknown names warned; off by default)', () => {
  assert.deepEqual(parseTablesOwner(''), []);
  const BY_NAME = ['tickets', 'leave', 'schoolLeave', 'settings', 'attendance'];
  assert.deepEqual(parseTablesOwner('all'), TABLE_KEYS.filter((k) => BY_NAME.indexOf(k) < 0), 'v0.32–0.36: tables whose saves send email (and the settings) only by name');
  assert.deepEqual(parseTablesOwner('all,tickets'), TABLE_KEYS.filter((k) => k !== 'leave' && k !== 'schoolLeave' && k !== 'settings' && k !== 'attendance'));
  assert.deepEqual(parseTablesOwner('all,tickets,leave,schoolLeave'), TABLE_KEYS.filter((k) => k !== 'settings' && k !== 'attendance'));
  assert.deepEqual(parseTablesOwner('all,tickets,leave,schoolLeave,settings'), TABLE_KEYS.filter((k) => k !== 'attendance'));
  assert.deepEqual(parseTablesOwner('all,tickets,leave,schoolLeave,settings,attendance'), TABLE_KEYS, 'v0.41.0: attendance by name only');
  assert.deepEqual(parseTablesOwner('tickets'), ['tickets']);
  assert.deepEqual(parseTablesOwner(' meetLinks , userRoles'), ['userRoles', 'meetLinks']);
  const cfg = loadConfig({ TABLES_OWNER: 'userRoles,users', NODE_ENV: 'development', DATA_MODE: 'sheets' } as any);
  assert.deepEqual(cfg.tablesOwned, ['userRoles']); assert.deepEqual(cfg.tablesUnknown, ['users']);
  assert.ok(configWarnings(cfg).some((w) => /TABLES_OWNER names not known \(ignored\): users/.test(w)));
  assert.equal(loadConfig({} as any).tablesOwned.length, 0, 'off unless switched on');
});

test('tables: grid helpers — row delta, merge by key / append-only, normalised compare', () => {
  const d = new Date('2026-12-01T10:00:00.000Z');
  assert.ok(sameGrid([['a', 1, true, d, '']], [['a', '1', 'TRUE', new Date(d.getTime())]]), 'types normalised, trailing blanks ignored');
  assert.deepEqual(rowDelta([['h'], ['a'], ['b']], [['h'], ['a'], ['B'], ['c']]), [[3, ['B']], [4, ['c']]]);
  assert.equal(rowDelta([['h'], ['a'], ['b']], [['h'], ['b']]), null, 'a removed row → whole sheet');
  assert.deepEqual(rowDelta([['h'], ['a', 'x']], [['h'], ['a']]), [[2, ['a', '']]], 'a cleared cell is written as empty');
  const def = TABLES[0].sheets[0];
  const sql = [ROLES_H, ['a@x.org', 'teacher', true, '2026-11-02', 'z'], ['b@x.org', 'admin', true, '2026-11-02', 'z']];
  const sheet = [ROLES_H, ['A@x.org', 'student', true, '2026-11-03', 'y'], ['b@x.org', 'teacher', true, '2026-11-01', 'y'], ['c@x.org', 'bod', true, '2026-11-03', 'y']];
  const m = mergeGrids(sql, sheet, def);
  assert.deepEqual(m.grid.map((r) => r[1]), ['Role', 'student', 'admin', 'bod'], 'newer Sheet row wins; older loses; new key added');
  assert.equal(m.added, 1); assert.equal(m.replaced, 1);
  const log = mergeGrids([['At'], ['1'], ['2']], [['At'], ['1'], ['3']], TABLES[1].sheets[1]);
  assert.deepEqual(log.grid, [['At'], ['1'], ['2'], ['3']], 'audit log keeps every row');
});

test('tables: import, owned save, mirror (changed rows only; whole sheet after a delete), Sheet == Azure SQL after each step', async () => {
  const { o, store, sheets } = await owner();
  assert.ok(o.ready.has('userRoles') && o.serves('main', 'Dashboard_User_Roles'));
  assert.equal((await store.getOwned('main', ['Dashboard_User_Roles'])).Dashboard_User_Roles!.updatedBy, 'import');
  await o.check(); // first check: never mirrored → content equal → acknowledged
  assert.equal(sheets.calls.at(-1)!.mode, 'ack'); assert.equal(sheets.sheets.get('Dashboard_User_Roles')!.v, 1);
  const add = (email: string, role: string) => async () => { const g = o.gridOf('main', 'Dashboard_User_Roles')!.values.map((r) => r.slice()); g.push([email, role, true, new Date().toISOString(), 'boss@x.org']); return { value: 'ok', dirty: { Dashboard_User_Roles: g }, timeZone: 'America/New_York', props: {} }; };
  assert.equal(await o.save('saveDashboardUserRole', 'boss@x.org', add('b@x.org', 'admin')), 'ok');
  await o.flush();
  let last = sheets.calls.at(-1)!;
  assert.equal(last.mode, 'delta'); assert.equal(last.base, 1); assert.equal(last.version, 2);
  assert.deepEqual((decodeGrid(last.rows!) as any)[0][0], 3, 'only the new row');
  assert.ok(sameGrid(sheets.sheets.get('Dashboard_User_Roles')!.grid, o.gridOf('main', 'Dashboard_User_Roles')!.values));
  // delete → whole sheet
  await o.save('deleteDashboardUserRole', 'boss@x.org', async () => ({ value: 'gone', dirty: { Dashboard_User_Roles: o.gridOf('main', 'Dashboard_User_Roles')!.values.filter((r) => r[0] !== 'a@x.org') }, timeZone: 'America/New_York', props: {} }));
  await o.flush();
  last = sheets.calls.at(-1)!; assert.equal(last.mode, 'full');
  assert.ok(sameGrid(sheets.sheets.get('Dashboard_User_Roles')!.grid, o.gridOf('main', 'Dashboard_User_Roles')!.values));
  assert.deepEqual(o.pending(), []);
  // nothing changed → nothing stored, nothing mirrored
  const before = sheets.calls.length, v = o.gridOf('main', 'Dashboard_User_Roles')!.version;
  await o.save('saveDashboardUserRole', 'boss@x.org', async () => ({ value: 'same', dirty: {}, timeZone: '', props: {} }));
  await o.flush(); assert.equal(sheets.calls.length, before); assert.equal(o.gridOf('main', 'Dashboard_User_Roles')!.version, v);
});

test('tables: Apps Script down — the save is still stored at once; the mirror lands when Apps Script answers again', async () => {
  const { o, sheets } = await owner();
  await o.check();
  sheets.down = true;
  const g = o.gridOf('main', 'Dashboard_User_Roles')!.values.map((r) => r.slice()); g.push(['n@x.org', 'teacher', true, 't', 'b']);
  await o.save('saveDashboardUserRole', 'b@x.org', async () => ({ value: 1, dirty: { Dashboard_User_Roles: g }, timeZone: 'America/New_York', props: {} }));
  await o.flush();
  assert.deepEqual(o.pending(), ['main\u0000Dashboard_User_Roles'], 'waiting');
  sheets.down = false; await o.flush();
  assert.deepEqual(o.pending(), []); assert.ok(sameGrid(sheets.sheets.get('Dashboard_User_Roles')!.grid, g));
});

test('tables: another instance saved first → the save runs again on its data (no lost update); database down → TABLES_NOT_READY (passed to Apps Script)', async () => {
  const { o, store } = await owner();
  let runs = 0;
  const run = async () => {
    runs++;
    const g = o.gridOf('main', 'Dashboard_User_Roles')!.values.map((r) => r.slice());
    if (runs === 1) { const other = g.concat([['other@x.org', 'teacher', true, 't', 'o']]); await store.putOwned('main', 'Dashboard_User_Roles', other, 'America/New_York', 1, 'other instance'); }
    g.push(['mine@x.org', 'teacher', true, 't', 'me']);
    return { value: runs, dirty: { Dashboard_User_Roles: g }, timeZone: 'America/New_York', props: {} };
  };
  assert.equal(await o.save('saveDashboardUserRole', 'me@x.org', run), 2, 'ran twice');
  const emails = o.gridOf('main', 'Dashboard_User_Roles')!.values.map((r) => r[0]);
  assert.ok(emails.includes('other@x.org') && emails.includes('mine@x.org'), 'both saves kept');
  store.failNext = true;
  await assert.rejects(o.save('saveDashboardUserRole', 'me@x.org', run), (e: Error) => e.message === TABLES_NOT_READY);
  await assert.rejects(o.save('setTeacherAvailabilityStatus', 'me@x.org', run), (e: Error) => e.message === TABLES_NOT_READY, 'a table not owned');
  assert.equal(tableFallbackReason(new Error(TABLES_NOT_READY)), 'Azure SQL not ready');
  assert.ok(tableFallbackReason(new Error('READ_ONLY: the Azure dashboard does not change Google Sheets yet.')), 'a write outside the owned sheets → Apps Script');
  assert.equal(tableFallbackReason(new Error('Enter a valid APS email address.')), null, 'Code.gs messages are shown as they are');
});

test('tables: a change made in the Sheet (job / Apps Script dashboard while Azure was away / manual edit) is ADOPTED; changed on both sides → MERGED and mirrored back; a mirror never overwrites it', async () => {
  const { o, sheets } = await owner();
  await o.check();
  // 1) Sheet changed, Azure not → adopted as it is (deletes too)
  sheets.edit('Dashboard_User_Roles', (g) => { g[1][1] = 'student'; g.push(['job@x.org', 'teacher', true, '2026-12-01', 'job']); });
  await o.check();
  let sql = o.gridOf('main', 'Dashboard_User_Roles')!;
  assert.equal(sql.updatedBy, 'sheet'); assert.equal(sql.values[1][1], 'student'); assert.ok(sql.values.some((r) => r[0] === 'job@x.org'));
  assert.equal(sheets.calls.at(-1)!.mode, 'ack'); assert.equal(sheets.sheets.get('Dashboard_User_Roles')!.v, sql.version);
  // 2) both changed: Azure saves while the Sheet also has a new row
  sheets.edit('Dashboard_User_Roles', (g) => { g.push(['sheet@x.org', 'teacher', true, '2026-12-02', 'apps script']); });
  const g = sql.values.map((r) => r.slice()); g.push(['azure@x.org', 'teacher', true, '2026-12-02', 'azure']);
  await o.save('saveDashboardUserRole', 'a@x.org', async () => ({ value: 1, dirty: { Dashboard_User_Roles: g }, timeZone: 'America/New_York', props: {} }));
  await o.flush();
  assert.equal(sheets.calls.at(-1)!.mode, 'delta'); // refused: the Sheet changed outside — nothing overwritten
  assert.ok(sheets.sheets.get('Dashboard_User_Roles')!.grid.some((r) => r[0] === 'sheet@x.org'), 'the Sheet row is still there');
  assert.deepEqual(o.pending(), ['main\u0000Dashboard_User_Roles']);
  await o.check();
  sql = o.gridOf('main', 'Dashboard_User_Roles')!;
  const emails = sql.values.map((r) => r[0]);
  assert.ok(emails.includes('sheet@x.org') && emails.includes('azure@x.org'), 'merged: ' + emails.join(', '));
  assert.equal(sql.updatedBy, 'sheet+azure');
  assert.ok(sameGrid(sheets.sheets.get('Dashboard_User_Roles')!.grid, sql.values), 'the merge is mirrored back');
  assert.deepEqual(o.pending(), []);
  // 3) quiet check: nothing to do
  const n = sheets.calls.length; await o.check(); assert.equal(sheets.calls.length, n);
});

test('tables: a sheet that does not exist yet (Code.gs creates it on the first save) and the availability realtime entries handed to Apps Script', async () => {
  const { o, sheets } = await owner(['availability'], {});
  assert.ok(o.serves('main', 'Teacher_Weekly_Availability')); assert.equal(o.gridOf('main', 'Teacher_Weekly_Availability'), null);
  await o.check(); // no sheet anywhere → nothing
  assert.equal(sheets.calls.length, 0);
  const grid = [['Week ID', 'Teacher Email'], ['2026-W49', 't@x.org']];
  await o.save('setTeacherAvailabilityStatus', 't@x.org', async () => ({ value: 1, dirty: { Teacher_Weekly_Availability: grid }, timeZone: 'America/New_York',
    props: { teacherAvailabilityRealtimeMap: { '2026-W49|123': { status: 'CONFIRMED' } }, notAllowed: { x: 1 } } }));
  await o.flush();
  const c = sheets.calls.at(-1)!;
  assert.equal(c.mode, 'full'); assert.deepEqual(c.props, { teacherAvailabilityRealtimeMap: { '2026-W49|123': { status: 'CONFIRMED' } } }, 'only the allow-listed property');
  assert.ok(sameGrid(sheets.sheets.get('Teacher_Weekly_Availability')!.grid, grid));
  assert.deepEqual(changedEntries('{"a":1,"b":2}', '{"a":1,"b":3,"c":4}'), { b: 3, c: 4 });
  assert.deepEqual(changedEntries('{"a":1}', null), {}); assert.deepEqual(changedEntries(null, 'not json'), {});
});

test('v0.29.1: a mirror with Tamil / accented text is signed as pure ASCII (BAD_SIGNATURE fix); the value is unchanged after JSON.parse', async () => {
  const { asciiJson } = await import('../src/live/liveSource');
  const v = { rows: [[2, ['அவ்வையார் பாடசாலை', 'José', '✓ OK']]] };
  const t = asciiJson(v);
  assert.ok(/^[\x00-\x7e]*$/.test(t), 'ASCII only'); assert.deepEqual(JSON.parse(t), v);
});

test('v0.29.1: a Sheet that only lacks Azure\'s newer rows is NOT merged again and again (no version churn) — the mirror is retried instead', async () => {
  const { o, sheets } = await owner();
  await o.check();
  const g = o.gridOf('main', 'Dashboard_User_Roles')!.values.map((r) => r.slice()); g.push(['new@x.org', 'teacher', true, '2026-12-03', 'b']);
  sheets.down = true;
  await o.save('saveDashboardUserRole', 'b@x.org', async () => ({ value: 1, dirty: { Dashboard_User_Roles: g }, timeZone: 'America/New_York', props: {} }));
  await o.flush(); sheets.down = false;
  sheets.edit('Dashboard_User_Roles', (x) => { x[1][4] = 'touched'; x[1][4] = 'admin@x.org'; }); // no real change
  sheets.sheets.get('Dashboard_User_Roles')!.h = 'stale'; // looks changed since the last mirror (as when a mirror never landed)
  const v = o.gridOf('main', 'Dashboard_User_Roles')!.version;
  await o.check(); await o.check();
  assert.equal(o.gridOf('main', 'Dashboard_User_Roles')!.version, v, 'no new versions stored');
});
