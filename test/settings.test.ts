/**
 * v0.36.0 (Phase 6 step 1): settings (Script Properties) owned by Azure SQL. End to end against the REAL Apps Script side:
 * Code.gs + PortalBridge.gs + AzureBridge.gs r154 run in the Apps Script mock (project A); Azure's TablesOwner imports the settings
 * from A through the signed bridge (mirrorRead), runs the six saves itself (the copied Code.gs), stores them in Azure SQL and mirrors
 * them back — A's Script Properties and audit logs then match a second mock (project B) that ran the same saves in plain Code.gs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import * as crypto from 'crypto';
import { scriptSettingsFrom } from '../src/config';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));
const have = fs.existsSync(path.join(GAS, 'test', 'coveragefixture.js'));
const J = (x: unknown) => JSON.parse(JSON.stringify(x));
const SECRET = 'c3'.repeat(32);
const START = { rosterHiddenStaffVisible_v1: 'false', SPECIAL_CLASSES_INTRO_TEXT: 'Join a Special Class', SPECIAL_CLASSES_SHOW_COMPLETED: 'false', TEACHER_APPRECIATION_EMAILS: 'off' };
const SETTING = /^(rosterHiddenStaffVisible_v1|TEACHER_APPRECIATION_EMAILS|MISSING_GRADING_CONFIG|SPECIAL_CLASSES_(SHOW_COMPLETED|INTRO_TEXT|EMPTY_TEXT)|examAnnouncementSeq_v1|apsStudentNoticeAccepted_v1:.+)$/;
const AUDITS = ['AM_Audit_Log', 'TEACHER_APPRECIATION_CONFIG_AUDIT', 'APS_SPECIAL_CLASSES_AUDIT'];

function project(owner: string) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { setup, D } = require(path.join(GAS, 'test', 'coveragefixture.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const F: any = setup({ props: { ...START } }); const G = F.G, ctx = F.env.ctx;
    ctx.ContentService = ctx.ContentService || { MimeType: { JSON: 'json' }, createTextOutput: (x: string) => ({ x, setMimeType() { return this; }, getContent() { return this.x; } }) };
    ctx.Utilities.getUuid = ctx.Utilities.getUuid || (() => crypto.randomUUID());
    ctx.Utilities.DigestAlgorithm = ctx.Utilities.DigestAlgorithm || { SHA_256: 'sha256' };
    ctx.Utilities.Charset = ctx.Utilities.Charset || { UTF_8: 'utf8' };
    ctx.Utilities.computeDigest = ctx.Utilities.computeDigest || ((_a: unknown, s: string) => Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)));
    for (const f of ['PortalBridge.gs', 'AzureBridge.gs']) vm.runInContext(fs.readFileSync(path.join(GAS, f), 'utf8'), ctx, { filename: f });
    F.env.props.AZURE_BRIDGE_SECRET = SECRET;
    if (owner) F.env.props.TABLES_OWNER = owner;
    const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses'));
    P.clearContents = P.clearContents || function (this: any) { this.data = []; return this; };
    P.getMaxRows = P.getMaxRows || function (this: any) { return Math.max(1000, this.data.length); };
    P.insertRowsAfter = P.insertRowsAfter || function (this: any) { return this; };
    // the signed forward bridge, as Azure calls it
    F.fwd = (payload: Record<string, unknown>) => {
      const p = JSON.stringify(Object.assign({ v: 1 }, payload)), ts = String(Date.now()), nonce = crypto.randomUUID();
      const lg = console.log, wr = console.warn; console.log = () => {}; console.warn = () => {};
      try { return JSON.parse(G.doPost({ postData: { contents: JSON.stringify({ azure: 1, p, ts, nonce, sig: crypto.createHmac('sha256', SECRET).update(ts + '.' + nonce + '.' + p).digest('hex') }) } }).getContent()); }
      finally { console.log = lg; console.warn = wr; }
    };
    F.settings = () => { const o: Record<string, string> = {}; for (const [k, v] of Object.entries(F.env.props)) if (SETTING.test(k)) o[k] = String(v); return o; };
    F.audit = (n: string) => { for (const wb of [F.env.wb, ...Object.values(F.env.books || {})] as any[]) { const sh = wb && wb.getSheetByName && wb.getSheetByName(n); if (sh) return J(sh.getDataRange().getValues()); } return []; };
    return Object.assign(F, { D });
  } finally { console.log = log; console.warn = warn; }
}

/** Azure's mirror port = the real AzureBridge.gs in project A. */
function portTo(A: any, state: { down: boolean }) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { decodeSheetGrid } = require('../src/db/tablesOwner');
  const call = (p: Record<string, unknown>) => { if (state.down) throw new Error('NETWORK'); const r = A.fwd(p); if (!r.ok) throw new Error(r.code || 'BRIDGE'); return r.result; };
  return {
    send: async (req: any) => call({ action: 'mirror', ...req }),
    status: async (sheets: any) => (call({ action: 'mirrorStatus', sheets }) || {}).sheets || {},
    read: async (sheet: string, book: string) => { const r = call({ action: 'mirrorRead', sheet, book }) || {}; return { grid: decodeSheetGrid(r.grid), version: Number(r.version) || 0, hash: String(r.hash || ''), exists: !!r.exists }; },
  };
}

async function azureFor(A: any) {
  const { testContext, testConfig } = await import('./helpers');
  const { FixtureDataSource } = await import('../src/data/sources') as any;
  const { FixtureLiveSource } = await import('../src/live/liveSource');
  const { MemorySheetStore } = await import('../src/db/sheetStore');
  const { DbBackedDataSource } = await import('../src/db/dbData');
  const { TablesOwner } = await import('../src/db/tablesOwner');
  const G = A.G, list = (k: string) => J(G.getConfigList_(k, []));
  const all: Record<string, unknown[][]> = {}; for (const sh of A.env.wb.getSheets()) all[sh.name] = J(sh.data);
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT',
    tablesOwned: ['settings'], appsScriptBridgeSecret: 'k'.repeat(64) });
  const inner = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: { main: all, attendance: all } });
  const store = new MemorySheetStore(); const db = new DbBackedDataSource(inner, store);
  const state = { down: false };
  const owner = new TablesOwner(store, portTo(A, state), ['settings'], Date.now, () => undefined); db.tables = owner;
  const ctx = testContext({ cfg }); ctx.data = db; ctx.tables = owner;
  ctx.live = new FixtureLiveSource({ script: J(A.env.props), user: {} });
  await owner.start((b: any, n: any) => inner.readSheets(b, n), 3_600_000); owner.stop();
  const reg = (await import('../src/server')).buildRegistry();
  return { ctx, owner, reg, state };
}

const quietly = <T>(f: () => T): T => { const l = console.log, w = console.warn; console.log = () => {}; console.warn = () => {}; try { return f(); } finally { console.log = l; console.warn = w; } };
const noTime = (rows: unknown[][]) => rows.map((r) => (r || []).map((v, j) => (j === 0 && /^\d{1,2}\/\d{1,2}\/\d{4}|^\d{4}-\d{2}-\d{2}/.test(String(v)) ? '' : String(v))));

test('settings owned by Azure SQL: the six saves run on Azure with Code.gs\'s answers; Apps Script\'s Script Properties and audit logs end up the same as plain Code.gs', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const A = project('settings'), B = project('');
  const { ctx, owner, reg } = await azureFor(A);
  assert.deepEqual(owner.settings(), A.settings(), 'imported from Apps Script (mirrorRead)');
  const admin = 'admin@aps.org';
  const both = async (fn: string, email: string, role: string, ...args: unknown[]) => {
    let gas: any; try { gas = J(quietly(() => B.G[fn](B.tok(email, role), ...J(args)))); } catch (e) { gas = { err: (e as Error).message }; }
    const az: any = await reg.call(ctx, fn, [await ctx.sessions.create({ email, role }), ...J(args)]);
    return { gas, az: 'ok' in az ? az.ok : { err: az.err } };
  };
  let r = await both('setRosterHiddenStaffVisible', admin, 'admin', true);
  assert.deepEqual(r.az, r.gas); assert.deepEqual(r.az, { visible: true });
  r = await both('setTeacherAppreciationEmails', admin, 'admin', true);
  assert.deepEqual(r.az, r.gas); assert.equal(r.az.emailsOn, true);
  const mhg = J(B.G.mhgConfig_()); mhg.enabled = !mhg.enabled; mhg.days = 21;
  if (!mhg.to || !mhg.to.length) mhg.to = ['gradinghelp@avvaiyarpadasalai.org'];
  r = await both('saveMissingGradingConfig', admin, 'admin', mhg);
  assert.ok(!r.az.err, JSON.stringify(r)); assert.deepEqual(r.az, r.gas);
  r = await both('saveSpecialClassesSettings', admin, 'admin', { showCompleted: true, intro: 'Welcome to Special Classes', emptyText: '' });
  assert.deepEqual(r.az, r.gas);
  const id1 = await both('generateAnnouncementId', admin, 'admin'), id2 = await both('generateAnnouncementId', admin, 'admin');
  assert.deepEqual([id1.az, id2.az], [id1.gas, id2.gas], 'same announcement IDs (same counter)'); assert.notEqual(id1.az, id2.az);
  r = await both('acceptStudentLoginNotice', 'sa0_aps6650' + A.D, 'student', 'about');
  assert.deepEqual(r.az, r.gas);
  // refusals: same messages
  r = await both('setRosterHiddenStaffVisible', 'ayana_aps8123' + A.D, 'teacher', false);
  assert.ok(r.az.err && r.az.err === r.gas.err, JSON.stringify(r));
  r = await both('saveSpecialClassesSettings', admin, 'admin', { intro: 'x'.repeat(1001) });
  assert.ok(r.az.err && r.az.err === r.gas.err, JSON.stringify(r));

  assert.equal(owner.stats.fallbacks, 0, 'nothing passed to Apps Script'); assert.ok(owner.stats.saves >= 7, 'saves in Azure SQL: ' + owner.stats.saves);
  for (const n of AUDITS) assert.ok(A.audit(n).length >= 2 && B.audit(n).length >= 2, n + ' has a header and a row on both sides');
  // Azure SQL has them at once; the mirror landed in Apps Script → the same Script Properties as plain Code.gs
  await owner.flush();
  assert.deepEqual(owner.pending(), [], 'mirror landed');
  assert.deepEqual(A.settings(), B.settings(), 'Apps Script settings == Code.gs');
  assert.deepEqual(owner.settings(), B.settings(), 'Azure SQL settings == Code.gs');
  for (const n of AUDITS) assert.deepEqual(noTime(A.audit(n)), noTime(B.audit(n)), n + ': same audit rows (appended once)');
  assert.ok(A.audit('AM_Audit_Log').some((x: unknown[]) => x[3] === 'MISSING_GRADING_SETTINGS'), 'Grading Help Team audit row');
  assert.ok(A.audit('TEACHER_APPRECIATION_CONFIG_AUDIT').some((x: unknown[]) => x[3] === 'emails' && x[5] === 'on'), 'appreciation emails audit row');
  // IDs Azure issued are known to Apps Script (posting / changing that announcement there accepts it)
  const cache = A.env.ctx.CacheService.getScriptCache();
  assert.equal(cache.get('examAnnKnown_' + id2.az), '1');
  // the mirror again (a retry of the same version) adds nothing
  await (owner as any).mirrorOne('main', '__APS_SETTINGS__', true);
  for (const n of AUDITS) assert.deepEqual(noTime(A.audit(n)), noTime(B.audit(n)), n + ': not appended twice');
});

test('settings on Azure: Apps Script down → saved in Azure SQL, Azure\'s screens see it at once, the mirror lands later; a change made in Apps Script is adopted', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const A = project('settings');
  const { ctx, owner, reg, state } = await azureFor(A);
  const { gasRun } = await import('../src/api/endpoints/classes');
  const admin = { email: 'admin@aps.org', role: 'admin' };
  state.down = true;
  const warn = console.warn; console.warn = () => {};
  try {
    const r: any = await reg.call(ctx, 'setRosterHiddenStaffVisible', [await ctx.sessions.create(admin), true]);
    assert.deepEqual(r.ok, { visible: true });
    assert.equal(owner.settings()!.rosterHiddenStaffVisible_v1, 'true', 'stored in Azure SQL');
    assert.equal(A.env.props.rosterHiddenStaffVisible_v1, 'false', 'Apps Script not reached yet');
    const seen = await gasRun(ctx, admin, (S) => S.getRosterHiddenStaffVisible_());
    assert.equal(seen, true, 'Code.gs on Azure reads the owned value (live snapshot still says false)');
    state.down = false; await owner.flush();
    assert.equal(A.env.props.rosterHiddenStaffVisible_v1, 'true', 'mirror landed');
    // a save made on the Apps Script dashboard while Azure could not be reached → adopted at the next check
    A.env.props.SPECIAL_CLASSES_INTRO_TEXT = 'Changed in Apps Script';
    await owner.check();
    assert.equal(owner.settings()!.SPECIAL_CLASSES_INTRO_TEXT, 'Changed in Apps Script', 'adopted');
    assert.equal(A.env.props.rosterHiddenStaffVisible_v1, 'true', 'nothing of Azure\'s lost');
  } finally { console.warn = warn; }
});

test('settings: a save that writes a setting Azure does not own is passed to Apps Script; the settings helpers', async () => {
  const { settingsGridAfter, settingsOf, overlaySettings, isSettingKey, SETTINGS_HEADER } = await import('../src/db/tablesOwner');
  const { tableFallbackReason } = await import('../src/api/endpoints/writes');
  const { READ_ONLY_MSG } = await import('../src/gas/runtime');
  assert.ok(tableFallbackReason(new Error(READ_ONLY_MSG + ' (setting liveMap is not owned by Azure)')), 'READ_ONLY → Apps Script runs it');
  assert.ok(isSettingKey('apsStudentNoticeAccepted_v1:a@b.org_about') && !isSettingKey('apsStudentNoticeAccepted_v1:') && !isSettingKey('liveMap') && !isSettingKey('TICKET_MAIL_REFRESH_TOKEN'));
  const g0 = [SETTINGS_HEADER, ['b', '1', 't0', 'x'], ['rosterHiddenStaffVisible_v1', 'false', 't0', 'x']];
  const g1 = settingsGridAfter(g0, { rosterHiddenStaffVisible_v1: 'true', SPECIAL_CLASSES_INTRO_TEXT: 'Hi', liveMap: '{}' }, 't1', 'admin@aps.org');
  assert.deepEqual(g1, [SETTINGS_HEADER, ['SPECIAL_CLASSES_INTRO_TEXT', 'Hi', 't1', 'admin@aps.org'], ['b', '1', 't0', 'x'], ['rosterHiddenStaffVisible_v1', 'true', 't1', 'admin@aps.org']]);
  assert.deepEqual(settingsGridAfter(g1, { rosterHiddenStaffVisible_v1: 'true' }, 't2', 'y'), g1, 'same value: time / name unchanged');
  assert.deepEqual(settingsOf(settingsGridAfter(g1, { SPECIAL_CLASSES_INTRO_TEXT: null }, 't2', 'y')), { rosterHiddenStaffVisible_v1: 'true' }, 'deleted; unknown key "b" ignored');
  const live = { script: { rosterHiddenStaffVisible_v1: 'false', SPECIAL_CLASSES_INTRO_TEXT: 'old', liveMap: '{"1":1}' }, user: {} };
  assert.deepEqual(overlaySettings(live, { rosterHiddenStaffVisible_v1: 'true' }).script, { liveMap: '{"1":1}', rosterHiddenStaffVisible_v1: 'true' }, 'owned values win; a deleted one stays deleted');
  assert.equal(overlaySettings(live, null), live, 'not owned → unchanged');
});
