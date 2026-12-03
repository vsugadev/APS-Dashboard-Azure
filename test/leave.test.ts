/**
 * v0.33.0 (Phase 5 step 4): Apply Leave owned by Azure SQL. The real Code.gs leave saves run in the Apps Script mock (its Gmail emulator),
 * and the same saves run on Azure against Azure SQL. Compared: answers, the two leave sheets (time stamps blanked) and the emails.
 * Also: a student's attendance step goes to Apps Script (lvAttendance), a failed email is recorded so "Resend" sends only that part.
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
const SHEETS = ['APS_LEAVE_REQUESTS', 'APS_LEAVE_AUDIT'];
const PROPS = { TICKET_MAIL_OAUTH_CLIENT_ID: 'cid', TICKET_MAIL_OAUTH_CLIENT_SECRET: 'cs', TICKET_MAIL_REFRESH_TOKEN: 'rt' };

function setup() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { setup: fx, D } = require(path.join(GAS, 'test', 'coveragefixture.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const F: any = fx({ props: PROPS }); const G = F.G;
    const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses')); P.getMaxRows = P.getMaxRows || function (this: any) { return Math.max(1000, this.data.length); };
    G.lvSheet_(G.LV_SHEET_, J(G.LV_HEADER_)); G.lvSheet_(G.LV_AUDIT_SHEET_, J(G.LV_AUDIT_HEADER_)); // both sides start from the same (empty) sheets
    const NOW = G.ttmToday_(new Date());
    return Object.assign(F, { D, plus: (n: number) => G.lvAddDays_(NOW, n) });
  } finally { console.log = log; console.warn = warn; }
}

async function azureFor(F: any) {
  const { testContext, testConfig } = await import('./helpers');
  const { FixtureDataSource } = await import('../src/data/sources') as any;
  const { FixtureLiveSource } = await import('../src/live/liveSource');
  const { MemorySheetStore } = await import('../src/db/sheetStore');
  const { DbBackedDataSource } = await import('../src/db/dbData');
  const { TablesOwner } = await import('../src/db/tablesOwner');
  const { FakeSheets } = await import('./tablesFake');
  const G = F.G, list = (k: string) => J(G.getConfigList_(k, []));
  const all: Record<string, unknown[][]> = {}; for (const sh of F.env.wb.getSheets()) all[sh.name] = J(sh.data);
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT',
    tablesOwned: ['leave'], appsScriptBridgeSecret: 'k'.repeat(64) });
  const inner = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: { main: all, attendance: all } });
  const store = new MemorySheetStore(); const db = new DbBackedDataSource(inner, store);
  const fake = new FakeSheets(); for (const n of SHEETS) fake.seed(n, all[n]);
  const owner = new TablesOwner(store, fake, ['leave'], Date.now, () => undefined); db.tables = owner;
  const ctx = testContext({ cfg }); ctx.data = db; ctx.live = new FixtureLiveSource({ script: F.env.props, user: F.env.userProps || {} }); ctx.tables = owner;
  await owner.start((b: any, n: any) => inner.readSheets(b, n), 3_600_000); owner.stop();
  const reg = (await import('../src/server')).buildRegistry();
  return { ctx, owner, reg };
}
const norm = (name: string, grid: unknown[][]) => (grid || []).filter((r) => r && r.some((v) => v !== '' && v !== null && v !== undefined))
  .map((r, i) => r.map((v, j) => (i > 0 && ((name === 'APS_LEAVE_REQUESTS' && (j === 9 || j === 18)) || (name === 'APS_LEAVE_AUDIT' && j === 0)) ? '' : String(v === null || v === undefined ? '' : v))));

test('Apply Leave owned by Azure SQL: teacher and student leave run on Azure with the SAME answers, sheets and emails as Code.gs; a student\'s attendance step goes to Apps Script', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup(); const G = F.G, D = F.D;
  const { ctx, owner, reg } = await azureFor(F);
  const { setTicketPorts } = await import('../src/db/tablesSave');
  const sent: any[] = [], att: any[] = [];
  setTicketPorts({ send: async (from, name, m) => { sent.push({ from, name, to: m.to.join(','), cc: m.cc.join(','), subject: m.subject }); return { ok: true }; }, upload: async () => [],
    leaveAttendance: async (email, rec, actor) => { att.push({ email, rec, actor }); return G.lvApplyToCapturedAttendance_(J(rec), J(actor)); } });
  try {
    const AY = 'ayana_aps8123' + D, STU = 'sa0_aps6650' + D;
    const both = async (fn: string, email: string, role: string, req: any) => {
      const log = console.log; console.log = () => {};
      let gas: any; try { gas = J(G[fn](F.tok(email, role), J(req))); } catch (e) { gas = { err: (e as Error).message }; } finally { console.log = log; }
      const az: any = await reg.call(ctx, fn, [await ctx.sessions.create({ email, role }), J(req)]);
      return { gas, az: 'ok' in az ? az.ok : { err: az.err } };
    };
    // teacher leave: consolidated notice to HM + confirmation to the teacher
    let r = await both('submitLeaveRequest', AY, 'teacher', { startDate: F.plus(1), endDate: F.plus(1), reason: 'Personal family function out of state', requestId: 'RTEACHER01' });
    assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r).slice(0, 300)); assert.deepEqual(r.az, r.gas, 'teacher leave: same answer');
    assert.equal(att.length, 0, 'teacher leave: no attendance step');
    // student leave (future dates — nothing captured yet): the attendance step is asked of Apps Script, for the student, once
    r = await both('submitLeaveRequest', STU, 'student', { startDate: F.plus(2), endDate: F.plus(4), reason: 'Family vacation to India', requestId: 'RSTUDENT01' });
    assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r).slice(0, 300)); assert.deepEqual(r.az, r.gas, 'student leave: same answer');
    assert.equal(att.length, 1); assert.equal(att[0].email, STU); assert.equal(att[0].rec.Role, 'student'); assert.equal(att[0].rec.User_Email, STU);
    // validation: same messages
    r = await both('submitLeaveRequest', AY, 'teacher', { startDate: F.plus(3), endDate: F.plus(1), reason: 'x', requestId: 'RBAD000001' });
    assert.ok(r.az.err && r.az.err === r.gas.err, JSON.stringify(r));
    r = await both('submitLeaveRequest', AY, 'teacher', { startDate: F.plus(1), endDate: F.plus(1), reason: 'Overlapping request', requestId: 'RTEACHER02' });
    assert.ok(r.az.err && r.az.err === r.gas.err && /already exists/.test(r.az.err), 'overlap: ' + JSON.stringify(r));
    r = await both('retryLeaveNotification', AY, 'teacher', { leaveId: 'x' });
    assert.ok(r.az.err && r.az.err === r.gas.err, 'resend: Admin only');
    // sheets and emails
    for (const n of SHEETS) assert.deepEqual(norm(n, owner.gridOf('main', n)!.values as unknown[][]), norm(n, J(F.env.wb.getSheetByName(n).data)), n + ' differs');
    const key = (m: any) => JSON.stringify([m.subject, String(m.to).split(',').sort(), String(m.cc || '').split(',').filter(Boolean).sort()]);
    const gm = F.env.stats.mails.filter((m: any) => /Leave/.test(m.subject));
    assert.equal(gm.length, 3, 'Code.gs: notice + confirmation (teacher), notice (student)');
    assert.deepEqual(sent.map(key).sort(), gm.map(key).sort(), 'Azure sent the same emails');
  } finally { setTicketPorts(null); }
});

test('Apply Leave on Azure: an email Azure cannot send → leave saved, PARTIAL with that part FAILED, Code.gs\'s message; Resend sends only that part', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup(); const D = F.D;
  const { ctx, owner, reg } = await azureFor(F);
  const { setTicketPorts } = await import('../src/db/tablesSave');
  let failNotice = true; const sent: string[] = [];
  setTicketPorts({ send: async (_f, _n, m) => { if (failNotice && /^APS Teacher Leave Notification/.test(m.subject)) return { ok: false, error: 'Gmail API HTTP 500' }; sent.push(m.subject); return { ok: true }; }, upload: async () => [] });
  const warn = console.warn; console.warn = () => {};
  try {
    const AY = 'ayana_aps8123' + D;
    const r: any = ((await reg.call(ctx, 'submitLeaveRequest', [await ctx.sessions.create({ email: AY, role: 'teacher' }), { startDate: F.plus(10), endDate: F.plus(10), reason: 'Personal appointment', requestId: 'RFAIL00001' }])) as any).ok;
    assert.equal(r.ok, true); assert.equal(r.mailOk, false);
    assert.equal(r.message, 'Your leave request was saved successfully, but notification could not be sent. The APS Admin team has been notified.');
    const row = () => { const g = owner.gridOf('main', 'APS_LEAVE_REQUESTS')!.values as unknown[][]; return g.find((x) => x[0] === r.leave.id)!.map(String); };
    assert.equal(row()[14], 'PARTIAL'); assert.match(row()[15], /NOTICE=FAILED Azure could not send it: Gmail API HTTP 500/); assert.match(row()[15], /CONFIRM=SENT/);
    assert.deepEqual(sent, [sent.find((s) => /Leave Request Submitted/.test(s))], 'the confirmation went out');
    const audit = (owner.gridOf('main', 'APS_LEAVE_AUDIT')!.values as unknown[][]).slice(1).map((x) => String(x[2]));
    assert.ok(audit.includes('EMAIL_FAILED'), audit.join(','));
    // Admin presses Resend: only the notice is sent now
    failNotice = false; sent.length = 0;
    const admin = { email: 'admin@aps.org', role: 'admin' };
    const rr: any = ((await reg.call(ctx, 'retryLeaveNotification', [await ctx.sessions.create(admin), { leaveId: r.leave.id }])) as any).ok;
    assert.equal(rr.ok, true, JSON.stringify(rr)); assert.deepEqual(sent.map((s) => s.split(' – ')[0]), ['APS Teacher Leave Notification'], 'confirmation not re-sent');
    assert.equal(row()[14], 'SENT');
    const again: any = ((await reg.call(ctx, 'retryLeaveNotification', [await ctx.sessions.create(admin), { leaveId: r.leave.id }])) as any).ok;
    assert.equal(again.message, 'All notifications were already sent.');
  } finally { setTicketPorts(null); console.warn = warn; }
});
