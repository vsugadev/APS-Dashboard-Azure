/**
 * v0.32.0 (Phase 5 step 3): Tickets owned by Azure SQL. The real Code.gs ticket saves run in the Apps Script mock (with its Gmail
 * and Drive mocks), and the same saves run on Azure against Azure SQL (TablesOwner, mirrored to a fake Sheet). Compared:
 * the answers, the five ticket sheets (random IDs and time stamps blanked) and the emails (To, CC, subject).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { scriptSettingsFrom } from '../src/config';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));
const have = fs.existsSync(path.join(GAS, 'test', 'gradingfixture.js'));
const J = (x: unknown) => JSON.parse(JSON.stringify(x));
const D = 'avvaiyarpadasalai.org';
const PT = 'teacherb_aps102@' + D, VP = 'vp.maz_aps9005@' + D, HM = 'hm.maz_aps9012@' + D, MEENA = 'meena_aps5555@' + D;
const SHEETS = ['APS_TICKETS', 'APS_TICKET_MESSAGES', 'APS_TICKET_PARTICIPANTS', 'APS_TICKET_AUDIT_LOG', 'APS_TICKET_CONFIG'];

/** The Apps Script ticket test's setup (test/tickets.js): class chain for MAZHALAI, Gmail + Drive mocks. */
function setup() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { build } = require(path.join(GAS, 'test', 'gradingfixture.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const F: any = build(); const { env, cls, ids } = F;
    { const sh0 = env.wb.insertSheet('__p'); const P = Object.getPrototypeOf(sh0); P.clearContents = P.clearContents || function (this: any) { this.data = []; return this; }; P.autoResizeColumns = P.autoResizeColumns || function (this: any) { return this; };
      P.getMaxRows = P.getMaxRows || function (this: any) { return Math.max(1000, this.data.length); }; delete env.wb.sheets.__p; }
    const NAMES: Record<string, string> = { [VP]: 'Vasanthi Prabhu', [HM]: 'Hari Mohan' };
    env.ctx.Classroom.Courses.Teachers.create = (res: any, cid: string) => { const prof = { id: 'N' + res.userId, name: { fullName: NAMES[res.userId] || 'Named' }, emailAddress: res.userId }; cls.teachers[cid].push({ userId: 'N' + res.userId, profile: prof }); return prof; };
    const maz = cls.courses.find((c: any) => c.id === ids.MAZ);
    maz.description = PT; maz.room = 'Zoom 4 | VP Email: ' + VP + ' | HM Email: ' + HM;
    F.G.syncClassroomData();
    const mail: any = { gmail: [] as any[] };
    env.ctx.Utilities.computeRsaSha256Signature = () => [1, 2, 3];
    env.ctx.Utilities.base64EncodeWebSafe = (b: any) => Buffer.from(Array.isArray(b) ? b.map((x: number) => x & 255) : String(b)).toString('base64url');
    env.ctx.Utilities.base64Encode = (b: any) => Buffer.from(Array.isArray(b) ? b.map((x: number) => x & 255) : String(b)).toString('base64');
    env.ctx.Utilities.base64Decode = (s: string) => Array.from(Buffer.from(String(s), 'base64'));
    env.ctx.Utilities.newBlob = (data: any, mime: string, name: string) => { const bytes = typeof data === 'string' ? Array.from(Buffer.from(data, 'utf8')) : data; return { getBytes: () => bytes, getName: () => name, getContentType: () => mime }; };
    env.ctx.UrlFetchApp.fetch = (url: string, opt: any) => {
      if (/oauth2\.googleapis\.com\/token/.test(url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ access_token: 'AT', expires_in: 3600 }) };
      if (/gmail\/v1\/users\/me\/messages\/send/.test(url)) {
        const raw = Buffer.from(JSON.parse(opt.payload).raw, 'base64url').toString('utf8');
        const hdr = (n: string) => ((raw.match(new RegExp('^' + n + ': (.*)$', 'm')) || [])[1] || '');
        const dec = (s: string) => s.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_m, b) => Buffer.from(b, 'base64').toString('utf8'));
        mail.gmail.push({ to: hdr('To').split(', ').filter(Boolean), cc: hdr('Cc').split(', ').filter(Boolean), subject: dec(hdr('Subject')) });
        return { getResponseCode: () => 200, getContentText: () => '{}' };
      }
      return { getResponseCode: () => 404, getContentText: () => '' };
    };
    let seq = 0;
    env.ctx.DriveApp = { createFolder: () => ({ getId: () => 'FOLD', createFile: () => ({ getId: () => 'FILE' + (++seq) }) }), getFolderById: (id: string) => ({ getId: () => id, createFile: () => ({ getId: () => 'FILE' + (++seq) }) }) };
    env.props.TICKET_MAIL_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'mailer@x.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----K' });
    for (const k of ['tickets', 'messages', 'participants', 'audit', 'config']) F.G.tkSheet_(k); // both sides start from the same (empty) sheets
    return Object.assign(F, { mail });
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
    tablesOwned: ['tickets'], appsScriptBridgeSecret: 'k'.repeat(64) });
  const inner = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: { main: all, attendance: all } });
  const store = new MemorySheetStore(); const db = new DbBackedDataSource(inner, store);
  const fake = new FakeSheets(); for (const n of SHEETS) fake.seed(n, all[n]);
  const owner = new TablesOwner(store, fake, ['tickets'], Date.now, () => undefined); db.tables = owner;
  const ctx = testContext({ cfg }); ctx.data = db; ctx.live = new FixtureLiveSource({ script: F.env.props, user: F.env.userProps || {} }); ctx.tables = owner;
  await owner.start((b: any, n: any) => inner.readSheets(b, n), 3_600_000); owner.stop();
  const reg = (await import('../src/server')).buildRegistry();
  return { ctx, owner, reg, fake };
}

/** IDs (random) and time stamps blanked; "Email (<mode>)" → "Email"; uploaded file ids → FILE. */
function norm(name: string, grid: unknown[][]): string[][] {
  const blankCols: Record<string, number[]> = { APS_TICKETS: [0, 24, 25, 26, 27], APS_TICKET_MESSAGES: [0, 1, 8], APS_TICKET_PARTICIPANTS: [0, 8, 10], APS_TICKET_AUDIT_LOG: [0, 1, 8], APS_TICKET_CONFIG: [3] };
  return (grid || []).filter((r) => r && r.some((v) => v !== '' && v !== null && v !== undefined)).map((r, i) => r.map((v, j) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (i > 0 && (blankCols[name] || []).includes(j)) return '';
    s = s.replace(/^Email \([A-Z_]+\)$/, 'Email').replace(/"id":"[^"]+"/g, '"id":"FILE"');
    return s;
  }));
}

test('Tickets owned by Azure SQL: create / reply (with attachment) / status / assign / participants / settings run on Azure with the SAME answers, sheets and emails as Code.gs', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup(); const G = F.G;
  const { ctx, owner, reg } = await azureFor(F);
  const { setTicketPorts } = await import('../src/db/tablesSave');
  const sent: any[] = [], uploads: any[] = [];
  setTicketPorts({
    send: async (from, name, m) => { sent.push({ from, name, to: m.to, cc: m.cc, subject: m.subject }); return { ok: true }; },
    upload: async (email, files: any[]) => { uploads.push({ email, n: files.length }); return files.map((f, i) => ({ id: 'AZ' + i, name: f.name, size: Buffer.from(f.base64, 'base64').length, mime: f.mimeType })); },
  });
  try {
    const tok = async (email: string, role: string) => ctx.sessions.create({ email, role });
    const strip = (o: any) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'ticketId' ? undefined : v)));
    const ticketIds: { gas: string; az: string } = { gas: '', az: '' };
    const both = async (name: string, email: string, role: string, input: any) => {
      const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
      let gas: any;
      try {
        const gi = J(input); if (gi.ticketId === '@') gi.ticketId = ticketIds.gas;
        try { gas = J(G[name](F.tok(email, role), gi)); } catch (e) { gas = { err: (e as Error).message }; }
      } finally { console.log = log; console.warn = warn; }
      const ai = J(input); if (ai.ticketId === '@') ai.ticketId = ticketIds.az;
      const az: any = await reg.call(ctx, name, [await tok(email, role), ai]);
      return { gas, az: 'ok' in az ? az.ok : { err: az.err } };
    };
    const admin = 'admin@aps.org';
    // ---- create (CLASS ROOM: chain + departments, admin CC) ----
    let r = await both('createTicket', admin, 'admin', { type: 'CLASS ROOM', subject: 'Zoom link not working', description: 'Please help with the class link', studentEmail: MEENA, priority: 'HIGH', requestId: 'q1' });
    assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r).slice(0, 400));
    assert.deepEqual(strip(r.az), strip(r.gas), 'create: same answer (number, status, assignees, flags, email)');
    ticketIds.gas = r.gas.ticketId; ticketIds.az = r.az.ticketId; const r0Number = r.az.ticketNumber;
    assert.equal(r.az.email.ok, true);
    // ---- reply with an attachment (staff: the class's primary teacher) ----
    const file = { name: 'screen.png', mimeType: 'image/png', base64: Buffer.from('PNGDATA').toString('base64') };
    r = await both('replyTicket', PT, 'teacher', { ticketId: '@', message: 'Here is a screenshot', attachments: [file] });
    assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r).slice(0, 400)); assert.deepEqual(r.az, r.gas, 'reply: same answer');
    assert.deepEqual(uploads, [{ email: PT, n: 1 }], 'the attachment was uploaded once through Apps Script, for the signed-in teacher');
    // a file type Code.gs refuses is refused on Azure too, before any upload (Apps Script checks it in tkSaveAttachments_; here the port answers its message)
    r = await both('replyTicket', PT, 'teacher', { ticketId: '@', message: '', attachments: [file] });
    assert.equal(r.az.err, r.gas.err, 'empty message: same message'); assert.equal(uploads.length, 1, 'no upload when the save is refused first');
    // ---- status, assignment, participants (Admin) ----
    r = await both('updateTicket', admin, 'admin', { ticketId: '@', status: 'WAITING FOR USER', reason: 'Need the device name' });
    assert.deepEqual(r.az, r.gas, 'status: same answer');
    r = await both('updateTicket', 'joshua_aps3407@' + D, 'student', { ticketId: '@', status: 'CLOSED' });
    assert.ok(r.az.err && r.az.err === r.gas.err, 'a student cannot see / change someone else\'s ticket: ' + JSON.stringify(r));
    r = await both('assignTicket', admin, 'admin', { ticketId: '@', assignees: ['info1@' + D], reason: 'Tech team' });
    assert.deepEqual(r.az, r.gas, 'assign: same answer');
    r = await both('addTicketParticipant', admin, 'admin', { ticketId: '@', email: 'events_aps9018@' + D, reason: 'FYI' });
    assert.deepEqual(r.az, r.gas, 'add participant');
    r = await both('removeTicketParticipant', admin, 'admin', { ticketId: '@', email: 'events_aps9018@' + D, reason: 'not needed' });
    assert.deepEqual(r.az, r.gas, 'remove participant');
    r = await both('saveTicketSettings', admin, 'admin', { adminCc: 'admin@' + D, defaultPriority: 'LOW' });
    assert.ok(!r.az.err, JSON.stringify(r.az).slice(0, 300));
    r = await both('saveTicketSettings', PT, 'teacher', { defaultPriority: 'LOW' });
    assert.ok(r.az.err && r.az.err === r.gas.err, 'settings: Admin only');
    // ---- the five sheets ----
    for (const n of SHEETS) {
      const gas = norm(n, J(F.env.wb.getSheetByName(n).data)), az = norm(n, owner.gridOf('main', n)!.values as unknown[][]);
      assert.deepEqual(az, gas, n + ' differs');
    }
    // ---- the emails ----
    const key = (m: any) => JSON.stringify([m.subject, m.to.slice().sort(), m.cc.slice().sort()]);
    assert.ok(F.mail.gmail.length >= 4, 'Code.gs sent its emails: ' + F.mail.gmail.length);
    assert.deepEqual(sent.map(key).sort(), F.mail.gmail.map(key).sort(), 'Azure sent the same emails (subject, To, CC)');
    assert.ok(sent.every((m) => m.from === 'donotreply@' + D && m.name === 'APS Dashboard Tickets'), 'From donotreply@ as Code.gs');
    // ---- the ticket screens on Azure read the owned rows at once (same view as Code.gs, IDs aside) ----
    const view = async (email: string, role: string) => { const a: any = await reg.call(ctx, 'getTicket', [await tok(email, role), ticketIds.az]); return a.ok; };
    const log = console.log; console.log = () => {};
    let gview: any; try { gview = J(G.getTicket(F.tok(admin, 'admin'), ticketIds.gas)); } finally { console.log = log; }
    const aview = await view(admin, 'admin');
    const ids = (o: any) => JSON.parse(JSON.stringify(o).replace(/"(T|M|A)[0-9A-Z]{6,20}"/g, '"ID"') /* v0.49.2: Code.gs tkId_ = letter + 16 characters of getUuid(); the test stand-in for getUuid sometimes gives fewer (seen: 9) — a flaky mismatch, not a difference */.replace(/"(AZ\d+|FILE\d+)"/g, '"FILE"').replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, 'TS').replace(/"Email \((AZURE|SERVICE_ACCOUNT)\)"/g, '"Email (sender)"')); // the audit says who sent it
    assert.ok(aview && aview.messages && aview.messages.length >= 2, 'Azure shows the ticket with its messages: ' + JSON.stringify(aview).slice(0, 200));
    assert.deepEqual(ids(aview), ids(gview), 'getTicket on Azure = Code.gs');
    const list: any = await reg.call(ctx, 'listTickets', [await tok(admin, 'admin'), { scope: 'all' }]);
    assert.ok(JSON.stringify(list.ok).includes(r0Number), 'All Tickets on Azure lists the new ticket');
  } finally { setTicketPorts(null); }
});

test('v0.56.2 (r164): Report Kahoot Game Problem runs on Azure (Tickets owned by Azure SQL) with the SAME answer, ticket rows and emails as Code.gs', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup(); const G = F.G;
  // the imported Kahoot lessons (main workbook) — MEENA is a MAZHALAI student
  const ls = F.env.wb.insertSheet('KAHOOT_GAME_LESSONS'); const H = J(G.KG_LESSON_HEADER_);
  const row = (r: number, url: string, status: string) => H.map((h: string) => ({ Lesson_Key: 'MAZHALAI|' + r, Nilai: 'MAZHALAI', Row: r, Lesson_No: String(r), Lesson_Name: r === 1 ? 'என் வீட்டில்' : 'அம்மா இங்கே வா வா',
    Image: '', Kahoot_URL: url, Status: status, Note: '', PDF_File_ID: 'P', PDF_Name: 'APS_AssignmentLink_Mazhalai.pdf', PDF_Updated: '', Imported_At: '2026-12-10 16:00:00', Imported_By: 'info@' + D } as any)[h]);
  ls.data = [H, row(1, 'https://kahoot.it/challenge/01234567', 'OK'), row(2, '', 'NO_LINK')];
  const { ctx, owner, reg } = await azureFor(F);
  const { setTicketPorts } = await import('../src/db/tablesSave');
  const sent: any[] = [];
  setTicketPorts({ send: async (_from, _name, m) => { sent.push({ to: m.to, cc: m.cc, subject: m.subject }); return { ok: true }; }, upload: async () => [] });
  try {
    const tok = async (email: string, role: string) => ctx.sessions.create({ email, role });
    const both = async (email: string, role: string, input: any) => {
      const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
      let gas: any; try { gas = J(G.reportKahootProblem(F.tok(email, role), J(input))); } catch (e) { gas = { err: (e as Error).message }; } finally { console.log = log; console.warn = warn; }
      const az: any = await reg.call(ctx, 'reportKahootProblem', [await tok(email, role), J(input)]);
      return { gas, az: 'ok' in az ? az.ok : { err: az.err } };
    };
    const strip = (o: any) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'ticketId' ? undefined : v)));
    let r = await both(MEENA, 'student', { key: 'MAZHALAI|1', reason: 'The link does not open', description: 'The link does not open.', requestId: 'k1' });
    assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r.az).slice(0, 600));
    assert.deepEqual(strip(r.az), strip(r.gas), 'student report: same answer (number, assignees, email)');
    assert.ok(r.az.assignees.map((a: any) => a.email).includes('games@' + D) && r.az.assignees.map((a: any) => a.email).includes(PT), 'Games team + the class Teacher chain');
    r = await both(PT, 'teacher', { key: 'MAZHALAI|2', reason: 'Other', description: 'There is no game for this lesson.', requestId: 'k2' });
    assert.deepEqual(strip(r.az), strip(r.gas), 'staff report from the preview (no student): same answer');
    assert.deepEqual(r.az.assignees.map((a: any) => a.email).sort(), ['games@' + D, 'games_aps9020@' + D]);
    r = await both(MEENA, 'student', { key: 'NILAI 1|1', description: 'The link does not open.' });
    assert.ok(r.az.err && r.az.err === r.gas.err, 'another Nilai: refused the same way: ' + JSON.stringify(r));
    // the reported time is to the minute — blank it so a minute tick between the two runs cannot fail the test
    const tidy = (n: string, g: unknown[][]) => norm(n, g).map((rw) => rw.map((v) => v.replace(/Reported Date: [^\n]*/, 'Reported Date: X')));
    for (const n of SHEETS) assert.deepEqual(tidy(n, owner.gridOf('main', n)!.values as unknown[][]), tidy(n, J(F.env.wb.getSheetByName(n).data)), n + ' differs');
    const key = (m: any) => JSON.stringify([m.subject, m.to.slice().sort(), m.cc.slice().sort()]);
    assert.ok(F.mail.gmail.length >= 2); assert.deepEqual(sent.map(key).sort(), F.mail.gmail.map(key).sort(), 'Azure sent the same emails');
  } finally { setTicketPorts(null); }
});

test('Tickets on Azure: an email Azure cannot send → EMAIL_FAILED in the audit log and Code.gs\'s own "could not be sent" message; the ticket is saved', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup();
  const { ctx, owner, reg } = await azureFor(F);
  const { setTicketPorts } = await import('../src/db/tablesSave');
  setTicketPorts({ send: async () => ({ ok: false, error: 'Gmail API HTTP 500' }), upload: async () => [] });
  const warn = console.warn; console.warn = () => {};
  try {
    const r: any = await reg.call(ctx, 'createTicket', [await ctx.sessions.create({ email: 'admin@aps.org', role: 'admin' }), { type: 'CLASS ROOM', subject: 'Help please', description: 'Please help with this', studentEmail: MEENA }]);
    assert.ok(r.ok && r.ok.ticketNumber, JSON.stringify(r).slice(0, 300));
    assert.equal(r.ok.email.ok, false); assert.match(r.ok.email.error, /could not be sent; the ticket is saved/);
    const audit = (owner.gridOf('main', 'APS_TICKET_AUDIT_LOG')!.values as unknown[][]).slice(1).map((x) => String(x[3]));
    assert.ok(audit.includes('EMAIL_FAILED'), 'EMAIL_FAILED recorded: ' + audit.join(','));
    assert.equal((owner.gridOf('main', 'APS_TICKETS')!.values as unknown[][]).length, 2, 'the ticket is saved');
  } finally { setTicketPorts(null); console.warn = warn; }
});

test('Tickets on Azure need Azure email: with AZURE_MAIL off the save goes to Apps Script (fallback), never saved without its email', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = setup();
  const { ctx, reg, owner } = await azureFor(F);
  const warn = console.warn, warned: string[] = []; console.warn = (m: unknown) => { warned.push(String(m)); };
  try {
    const r: any = await reg.call(ctx, 'createTicket', [await ctx.sessions.create({ email: 'admin@aps.org', role: 'admin' }), { type: 'CLASS ROOM', subject: 'Help please', description: 'Please help with this', studentEmail: MEENA }]);
    assert.ok(r.err, 'not saved on Azure (the test has no bridge, so Apps Script is not reachable either)');
    assert.ok(warned.some((w) => /passed to Apps Script \(Azure email is off/.test(w)), warned.join(' | '));
    assert.equal((owner.gridOf('main', 'APS_TICKETS')!.values as unknown[][]).length, 1, 'nothing stored in Azure SQL');
  } finally { console.warn = warn; }
});

test('patchMailResults marks only the mails that failed, in Code.gs\'s words', async () => {
  const { patchMailResults } = await import('../src/db/tablesSave');
  const v: any = { ok: true, email: [{ ok: true, to: ['a@x'], cc: ['c@x'] }, { ok: true, to: ['b@x'], cc: [] }] };
  patchMailResults(v, [['b@x']]);
  assert.equal(v.email[0].ok, true); assert.equal(v.email[1].ok, false); assert.match(v.email[1].error, /could not be sent; the ticket is saved/);
});
