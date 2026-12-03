/**
 * v0.34.0 (Phase 5 step 5): School Leave, parent feedback and the Teacher Appreciation settings owned by Azure SQL. The real Code.gs saves
 * run in the Apps Script mock, the same saves run on Azure against Azure SQL; answers, sheets (time stamps / random ids blanked) and the
 * announcement emails are compared. A mailing list Azure cannot send to is logged FAILED, so "Resend" sends only that list.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { scriptSettingsFrom } from '../src/config';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));
const have = fs.existsSync(path.join(GAS, 'test', 'coveragefixture.js'));
const J = (x: unknown) => JSON.parse(JSON.stringify(x));
const SL = ['APS_SCHOOL_LEAVES', 'APS_SCHOOL_LEAVE_AUDIT_LOG', 'APS_SCHOOL_LEAVE_EMAIL_LOG'];
const OTHER = ['Teacher_Star_Points', 'TEACHER_APPRECIATION_CONFIG', 'TEACHER_APPRECIATION_CONFIG_AUDIT'];

function setup() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { setup: fx, ID, D } = require(path.join(GAS, 'test', 'coveragefixture.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const F: any = fx({ props: { APS_ENVIRONMENT: 'LIVE' } }); const G = F.G;
    const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses')); P.getMaxRows = P.getMaxRows || function (this: any) { return Math.max(1000, this.data.length); };
    const mails: any[] = []; F.failOn = null;
    G.apsGmailSend_ = (profile: string, m: any) => { if (F.failOn && F.failOn(m)) return { ok: false, error: 'quota' }; mails.push({ profile, to: J(m.to), subject: m.subject }); return { ok: true }; };
    // both sides start from the same (empty) sheets
    G.ctaSheet_(G.SL_SHEET_, J(G.SL_HEADER_)); G.ctaSheet_(G.SL_AUDIT_SHEET_, J(G.SL_AUDIT_HEADER_)); G.ctaSheet_(G.SL_EMAIL_SHEET_, J(G.SL_EMAIL_HEADER_));
    G.getOrCreateTeacherStarPointsSheet_(); G.taSheet_(G.TA_CONFIG_SHEET_, J(G.TA_CONFIG_HEADER_)); G.taSheet_(G.TA_CONFIG_AUDIT_SHEET_, J(G.TA_CONFIG_AUDIT_HEADER_));
    return Object.assign(F, { ID, D, mails });
  } finally { console.log = log; console.warn = warn; }
}

async function azureFor(F: any, owned: string[]) {
  const { testContext, testConfig } = await import('./helpers');
  const { FixtureDataSource } = await import('../src/data/sources') as any;
  const { FixtureLiveSource } = await import('../src/live/liveSource');
  const { MemorySheetStore } = await import('../src/db/sheetStore');
  const { DbBackedDataSource } = await import('../src/db/dbData');
  const { TablesOwner, TABLES } = await import('../src/db/tablesOwner');
  const { FakeSheets } = await import('./tablesFake');
  const G = F.G, list = (k: string) => J(G.getConfigList_(k, []));
  const all: Record<string, unknown[][]> = {}; for (const sh of F.env.wb.getSheets()) all[sh.name] = J(sh.data);
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT',
    tablesOwned: owned, appsScriptBridgeSecret: 'k'.repeat(64) });
  const inner = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: { main: all, attendance: all } });
  const store = new MemorySheetStore(); const db = new DbBackedDataSource(inner, store);
  const fake = new FakeSheets(); for (const t of TABLES) for (const s of t.sheets) if (all[s.name]) fake.seed(s.name, all[s.name]);
  const owner = new TablesOwner(store, fake, owned, Date.now, () => undefined); db.tables = owner;
  const ctx = testContext({ cfg }); ctx.data = db; ctx.live = new FixtureLiveSource({ script: F.env.props, user: F.env.userProps || {} }); ctx.tables = owner;
  await owner.start((b: any, n: any) => inner.readSheets(b, n), 3_600_000); owner.stop();
  const reg = (await import('../src/server')).buildRegistry();
  /** the same save on both sides; `azArgs` when an id differs between the two (random ids) */
  const both = async (fn: string, email: string, role: string, args: unknown[], azArgs?: unknown[]) => {
    const log = console.log; console.log = () => {};
    let gas: any; try { gas = J(G[fn](F.tok(email, role), ...J(args))); } catch (e) { gas = { err: (e as Error).message }; } finally { console.log = log; }
    const az: any = await reg.call(ctx, fn, [await ctx.sessions.create({ email, role }), ...J(azArgs || args)]);
    return { gas, az: 'ok' in az ? az.ok : { err: az.err } };
  };
  return { ctx, owner, reg, both };
}
/** time stamps and random ids blanked */
const STAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?Z?)?$|^SLE?-\d{8}-[\w-]+$|^SLA-[\w-]+$/;
const norm = (grid: unknown[][]) => (grid || []).filter((r) => r && r.some((v) => v !== '' && v !== null && v !== undefined))
  .map((r, i) => r.map((v) => { const s = String(v === null || v === undefined ? '' : v); return i > 0 && STAMP.test(s) ? 'X' : s; }));
const strip = (o: any) => JSON.parse(JSON.stringify(o, (k, v) => (/^(leaveId|createdAt|updatedAt|approvedAt|at|sentAt|notifiedAt)$/.test(k) ? undefined : (typeof v === 'string' && STAMP.test(v) ? 'X' : v))));

test('School Leave owned by Azure SQL: draft → approve with announcement → cancel run on Azure with the SAME answers, sheets and emails (From attendance@, one per list) as Code.gs', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup();
  const { owner, both } = await azureFor(F, ['schoolLeave']);
  const { setTicketPorts } = await import('../src/db/tablesSave');
  const sent: any[] = [];
  setTicketPorts({ send: async (from, name, m) => { sent.push({ from, name, to: m.to, subject: m.subject }); return { ok: true }; }, upload: async () => [] });
  try {
    const admin = 'admin@aps.org';
    const form = { title: 'APS Virtual School Holiday', startDate: '2026-12-24', endDate: '2026-12-27', reason: 'Winter holiday', leaveType: 'School Holiday', status: 'DRAFT', notify: 'save' };
    let r = await both('saveSchoolLeave', admin, 'admin', [form]);
    assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r).slice(0, 300)); assert.deepEqual(strip(r.az), strip(r.gas), 'draft: same answer');
    const gid = r.gas.leave.leaveId, aid = r.az.leave.leaveId;
    r = await both('saveSchoolLeave', admin, 'admin', [form]); assert.ok(r.az.err && r.az.err === r.gas.err, 'duplicate: same message ' + JSON.stringify(r));
    r = await both('saveSchoolLeave', 'kavitha_aps8130@avvaiyarpadasalai.org', 'teacher', [form]); assert.ok(r.az.err && r.az.err === r.gas.err, 'teacher refused');
    r = await both('approveSchoolLeave', admin, 'admin', [gid, { notify: 'send' }], [aid, { notify: 'send' }]);
    assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r).slice(0, 300)); assert.deepEqual(strip(r.az), strip(r.gas), 'approve + announce: same answer');
    r = await both('sendSchoolLeaveNotification', admin, 'admin', [gid, {}], [aid, {}]);
    assert.deepEqual(strip(r.az), strip(r.gas), 'resend when every list has it: nothing sent again');
    r = await both('cancelSchoolLeave', admin, 'admin', [gid, { notify: 'send' }], [aid, { notify: 'send' }]);
    assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r).slice(0, 300)); assert.deepEqual(strip(r.az), strip(r.gas), 'cancel + notice: same answer');
    for (const n of SL) assert.deepEqual(norm(owner.gridOf('main', n)!.values as unknown[][]), norm(J(F.env.wb.getSheetByName(n).data)), n + ' differs');
    const key = (m: any) => JSON.stringify([m.subject, [].concat(m.to).sort()]);
    assert.equal(F.mails.length, 8, 'Code.gs: 4 announcement + 4 cancellation messages');
    assert.deepEqual(sent.map(key).sort(), F.mails.map(key).sort(), 'Azure sent the same messages');
    assert.ok(sent.every((m) => m.from === 'attendance@avvaiyarpadasalai.org' && m.name === 'APS Attendance'), 'From attendance@ (SCHOOL_LEAVE_EMAIL_PROFILE default)');
  } finally { setTicketPorts(null); }
});

test('School Leave on Azure: a list Azure cannot send to → logged FAILED, status PARTIAL, Notified_Version not advanced; Resend sends only that list', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup();
  const { owner, reg, ctx } = await azureFor(F, ['schoolLeave']);
  const { setTicketPorts } = await import('../src/db/tablesSave');
  let fail = true; const sent: string[] = [];
  setTicketPorts({ send: async (_f, _n, m) => { if (fail && m.to[0] === 'teachers@avvaiyarpadasalai.org') return { ok: false, error: 'Gmail API HTTP 429' }; sent.push(m.to[0]); return { ok: true }; }, upload: async () => [] });
  const warn = console.warn; console.warn = () => {};
  try {
    const call = async (fn: string, args: unknown[]) => ((await reg.call(ctx, fn, [await ctx.sessions.create({ email: 'admin@aps.org', role: 'admin' }), ...args])) as any);
    const d = (await call('saveSchoolLeave', [{ title: 'Holiday', startDate: '2026-12-24', endDate: '2026-12-25', reason: 'Winter holiday', leaveType: 'School Holiday', status: 'DRAFT', notify: 'save' }])).ok;
    const r = (await call('approveSchoolLeave', [d.leave.leaveId, { notify: 'send' }])).ok;
    const row = () => (owner.gridOf('main', 'APS_SCHOOL_LEAVES')!.values as unknown[][]).find((x) => x[0] === d.leave.leaveId)!.map(String);
    assert.equal(row()[13], 'PARTIAL', 'Notification_Status'); assert.equal(row()[16], '', 'Notified_Version not advanced');
    assert.equal(r.notification.status, 'PARTIAL'); assert.equal(r.notification.failed, 1); assert.equal(r.notification.sent, 3);
    const elog = (owner.gridOf('main', 'APS_SCHOOL_LEAVE_EMAIL_LOG')!.values as unknown[][]).slice(1).map((x) => [String(x[2]), String(x[5])]);
    assert.deepEqual(elog.find((x) => x[0] === 'teachers@avvaiyarpadasalai.org'), ['teachers@avvaiyarpadasalai.org', 'FAILED']);
    fail = false; sent.length = 0;
    const again = (await call('sendSchoolLeaveNotification', [d.leave.leaveId, {}])).ok;
    assert.deepEqual(sent, ['teachers@avvaiyarpadasalai.org'], 'only the failed list'); assert.equal(again.status, 'SENT');
    assert.equal(row()[13], 'SENT'); assert.equal(row()[16], '1', 'Notified_Version now set');
  } finally { setTicketPorts(null); console.warn = warn; }
});

test('Parent feedback and Teacher Appreciation settings owned by Azure SQL: the SAME answers and sheets as Code.gs; refusals the same', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup(); const G = F.G;
  const { owner, both } = await azureFor(F, ['feedback', 'appreciationConfig']);
  const stu = 'sa0_aps6650@avvaiyarpadasalai.org';
  let r = await both('submitParentFeedback', stu, 'student', [F.ID.EA, 'up', 4]);
  assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r).slice(0, 300)); assert.deepEqual(strip(r.az), strip(r.gas), 'feedback: same answer');
  r = await both('submitParentFeedback', stu, 'student', [F.ID.EA, 'down', 2]); assert.deepEqual(strip(r.az), strip(r.gas), 'feedback changed the same week: same answer');
  r = await both('submitParentFeedback', 'kavitha_aps8130@avvaiyarpadasalai.org', 'teacher', [F.ID.EA, 'up', 5]); assert.ok(r.az.err && r.az.err === r.gas.err, 'teacher refused');
  const cfg = J(G.taConfig_()); cfg.appreciateMin = 88; cfg.attendanceTarget = 82; // two settings changed (audited one row each)
  r = await both('saveTeacherAppreciationConfig', 'admin@aps.org', 'admin', [cfg]);
  assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r).slice(0, 300)); assert.deepEqual(strip(r.az), strip(r.gas), 'appreciation settings: same answer');
  r = await both('saveTeacherAppreciationConfig', 'kavitha_aps8130@avvaiyarpadasalai.org', 'teacher', [cfg]); assert.ok(r.az.err && r.az.err === r.gas.err, 'Admin only');
  for (const n of OTHER) assert.deepEqual(norm(owner.gridOf('main', n)!.values as unknown[][]), norm(J(F.env.wb.getSheetByName(n).data)), n + ' differs');
});
