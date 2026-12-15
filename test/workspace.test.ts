/** v0.58.0 — Google Workspace User Management: server-side roles, APS matching, lifecycle, filters, reminders (cooldown, Zoho → Google),
 *  Suspend / Restore protections, audit, CSV. Google and mail are fakes; nothing leaves the test. */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Registry } from '../src/api/registry';
import { registerWorkspace, resetWorkspaceMemo, type WorkspaceService } from '../src/api/endpoints/workspace';
import { MemoryWorkspaceStore, type WsUser } from '../src/workspace/store';
import { normalizeUser, friendlyGoogleError } from '../src/workspace/google';
import { csvOf, cleanQuery } from '../src/workspace/model';
import { workspaceConfigFrom } from '../src/config';
import type { MailMessage } from '../src/mail/gmailSender';
import { testContext, testConfig, D } from './helpers';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
const U = (email: string, o: Partial<WsUser> = {}): WsUser => ({ email, name: email.split('_')[0], domain: email.split('@')[1], suspended: false, suspensionReason: '', archived: false,
  isAdmin: false, created: daysAgo(200), lastLogin: daysAgo(2), orgUnit: '/Students', recoveryEmail: '', ...o });
function setup(over: Record<string, string> = {}) {
  resetWorkspaceMemo();
  const env = { WORKSPACE_ENABLED: 'on', ...over } as NodeJS.ProcessEnv;
  const base = testConfig();
  const cfg = { ...base, impersonateUser: 'runner' + D, supportEmail: 'help' + D, workspace: workspaceConfigFrom(env, base.allowedDomains) };
  const ctx = testContext({ cfg });
  const reg = new Registry(); registerWorkspace(reg);
  const google: WsUser[] = [
    U('meena_aps5555' + D, { lastLogin: '', created: daysAgo(90) }),                 // student, never signed in
    U('arun_aps5556' + D, { lastLogin: daysAgo(45), recoveryEmail: 'arun.home@gmail.com' }), // student, inactive
    U('devi_aps5557' + D),                                                            // student, active
    U('priya_aps8001' + D, { orgUnit: '/Teachers', recoveryEmail: 'priya@gmail.com', lastLogin: daysAgo(60) }), // teacher, inactive
    U('ghost_aps1234' + D, { lastLogin: daysAgo(400), recoveryEmail: 'ghost@gmail.com' }), // no APS record
    U('fresh_aps1300' + D, { lastLogin: '', created: daysAgo(3) }),                   // New
    U('gone_aps5000' + D, { suspended: true, suspensionReason: 'ADMIN' }),            // suspended, no APS
    U('kavi_aps8002' + D, { suspended: true }),                                       // suspended but still a teacher in APS
    U('admin' + D, { isAdmin: true, orgUnit: '/' }),
    U('someone@gmail.com'),                                                            // other domain — never shown
  ];
  const calls: { email: string; suspended: boolean }[] = []; let lists = 0; let writeScope = true;
  const sent: MailMessage[] = [];
  const svc: WorkspaceService = {
    store: new MemoryWorkspaceStore(),
    directory: { list: async () => { lists++; return google.map((u) => ({ ...u })); },
      setSuspended: async (email, s) => { if (!writeScope) throw new Error('unauthorized_client: Client is unauthorized'); calls.push({ email, suspended: s }); } },
    parents: async (e) => (e === 'meena_aps5555' + D ? { emails: ['amma@gmail.com'] } : { emails: [], reason: 'student not found in Zoho' }),
    mail: { send: async (m) => { sent.push(m); return { ok: true, mode: 'LIVE' }; } }, now: () => NOW,
  };
  ctx.workspace = svc;
  const as = (email: string, role: string) => ctx.sessions.create({ email, role });
  return { ctx, reg, svc, calls, sent, as, store: svc.store as MemoryWorkspaceStore, lists: () => lists, noWriteScope: () => { writeScope = false; } };
}
const ok = (r: any) => { assert.ok(!('err' in r), JSON.stringify(r)); return r.ok; };
const err = (r: any) => { assert.ok('err' in r, 'expected an error: ' + JSON.stringify(r)); return String(r.err); };
beforeEach(() => resetWorkspaceMemo());

test('roles on the server: Super Admin / Admin yes; BOD only with WORKSPACE_BOD_VIEW (read-only); teacher, student, HM, none refused and audited', async () => {
  const x = setup();
  for (const r of ['teacher', 'student', 'headmaster', 'none', 'vcfo_amchsts_bod']) {
    const t = await x.as('p_' + r + D, r);
    assert.equal(ok(await x.reg.call(x.ctx, 'workspaceStatus', [t])).enabled, false, r);
    assert.match(err(await x.reg.call(x.ctx, 'workspaceList', [t, {}])), /only for APS administrators/, r);
    assert.match(err(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['ghost_aps1234' + D], 'leaving APS', true])), /only for APS administrators/, r);
  }
  assert.ok(x.store.audits.filter((a) => a.action === 'DENIED' && a.reason === 'SUSPEND').length >= 5, 'refused actions are audited');
  assert.equal(x.calls.length, 0, 'nothing was suspended');
  const y = setup({ WORKSPACE_BOD_VIEW: 'on' });
  const bod = await y.as('bod@amchats.org', 'vcfo_amchsts_bod');
  const st = ok(await y.reg.call(y.ctx, 'workspaceStatus', [bod]));
  assert.deepEqual([st.enabled, st.readOnly, st.canWrite, st.canSuspend], [true, true, false, false]);
  assert.equal(ok(await y.reg.call(y.ctx, 'workspaceList', [bod, {}])).total, 9);
  assert.match(err(await y.reg.call(y.ctx, 'workspaceSuspend', [bod, ['ghost_aps1234' + D], 'leaving APS', true])), /read-only/);
  assert.match(err(await y.reg.call(y.ctx, 'workspaceExport', [bod, {}])), /read-only/);
  assert.match(err(await y.reg.call(y.ctx, 'workspaceSendReminder', [bod, ['arun_aps5556' + D], 1])), /read-only/);
  const z = setup({ WORKSPACE_ADMIN_SUSPEND: 'off' });
  const admin = await z.as('admin' + D, 'admin');
  assert.equal(ok(await z.reg.call(z.ctx, 'workspaceStatus', [admin])).canSuspend, false);
  assert.match(err(await z.reg.call(z.ctx, 'workspaceSuspend', [admin, ['ghost_aps1234' + D], 'leaving APS', true])), /Super Admins only/);
  const sup = await z.as('super' + D, 'superadmin');
  assert.equal(ok(await z.reg.call(z.ctx, 'workspaceStatus', [sup])).canSuspend, true);
  const off = setup(); off.ctx.workspace = undefined;
  assert.equal(ok(await off.reg.call(off.ctx, 'workspaceStatus', [await off.as('super' + D, 'superadmin')])).enabled, false, 'switched off = no tab');
});

test('list: only the configured domains; APS matching, lifecycle, issues, summary, missing accounts; search / filters / sort / pages; one Google read', async () => {
  const x = setup(); const t = await x.as('super' + D, 'superadmin');
  const r = ok(await x.reg.call(x.ctx, 'workspaceList', [t, {}]));
  assert.equal(r.total, 9, 'gmail.com account not shown');
  const by = (e: string) => r.users.find((u: any) => u.email === e);
  assert.equal(by('meena_aps5555' + D).aps, 'Student'); assert.equal(by('meena_aps5555' + D).lifecycle, 'Inactive');
  assert.ok(by('meena_aps5555' + D).flags.includes('NEVER_SIGNED_IN'));
  assert.equal(by('priya_aps8001' + D).aps, 'Teacher'); assert.deepEqual(by('priya_aps8001' + D).classes, ['NILAI 3 - EF | FRI 6:30 - 8:00 PM EST | AY26-27'], 'the full Google Classroom name');
  assert.equal(by('ghost_aps1234' + D).aps, 'No APS record'); assert.ok(by('ghost_aps1234' + D).attention);
  assert.equal(by('fresh_aps1300' + D).lifecycle, 'New'); assert.ok(!by('fresh_aps1300' + D).flags.includes('NEVER_SIGNED_IN'));
  assert.ok(by('kavi_aps8002' + D).flags.includes('SUSPENDED_ACTIVE_APS'));
  assert.ok(!by('gone_aps5000' + D).flags.includes('NO_APS_RECORD'), 'a suspended account is not "no APS record"');
  assert.equal(by('admin' + D).aps, 'Admin'); assert.equal(by('devi_aps5557' + D).lifecycle, 'Active');
  assert.equal(by('devi_aps5557' + D).apsId, 'APS5557');
  assert.deepEqual([r.summary.suspended, r.summary.newAccounts, r.summary.suspendedActiveAps, r.summary.noAps], [2, 1, 1, 2]);
  assert.ok(r.missing.some((m: any) => m.email === 'super' + D), 'APS Super Admin without a Google account is listed');
  const f = async (q: any) => ok(await x.reg.call(x.ctx, 'workspaceList', [t, q]));
  assert.deepEqual((await f({ search: 'aps5556' })).users.map((u: any) => u.email), ['arun_aps5556' + D]);
  assert.deepEqual((await f({ search: 'nilai 1' })).users.map((u: any) => u.email).sort(), ['arun_aps5556' + D, 'devi_aps5557' + D, 'kavi_aps8002' + D]);
  assert.equal((await f({ quick: 'neverSignedIn' })).total, 1);
  assert.equal((await f({ quick: 'suspended' })).total, 2);
  assert.equal((await f({ aps: 'none' })).total, 3, 'ghost, fresh and the suspended gone');
  assert.equal((await f({ orgUnit: '/Teachers' })).total, 1);
  assert.equal((await f({ lifecycle: 'Inactive', aps: 'Student' })).total, 2);
  assert.equal((await f({ sort: 'lastLogin', dir: 'desc' })).users[0].lastLogin, daysAgo(2));
  const p2 = await f({ pageSize: 10, page: 1 }); assert.equal(p2.users.length, 9);
  assert.equal(cleanQuery({ pageSize: 5000 }).pageSize, 200); assert.equal(cleanQuery({ page: -3 }).page, 1);
  assert.equal(x.lists(), 1, 'the saved list is reused, Google is read once');
});

test('reminders: never-signed-in / inactive only; Zoho first then Google recovery; cooldown; count must match the preview; audit + history', async () => {
  const x = setup(); const t = await x.as('admin' + D, 'admin');
  const all = ['meena_aps5555' + D, 'arun_aps5556' + D, 'devi_aps5557' + D, 'priya_aps8001' + D, 'gone_aps5000' + D, 'fresh_aps1300' + D];
  const p = ok(await x.reg.call(x.ctx, 'workspaceReminderPreview', [t, all]));
  const to = Object.fromEntries(p.eligible.map((e: any) => [e.email, e.to + '|' + e.source + '|' + e.kind]));
  assert.deepEqual(to, { ['meena_aps5555' + D]: 'amma@gmail.com|Zoho|NEVER', ['arun_aps5556' + D]: 'arun.home@gmail.com|Google|INACTIVE', ['priya_aps8001' + D]: 'priya@gmail.com|Google|INACTIVE' });
  const why = Object.fromEntries(p.skipped.map((s: any) => [s.email, s.why]));
  assert.match(why['devi_aps5557' + D], /signed in within 30 days/); assert.match(why['gone_aps5000' + D], /suspended/); assert.match(why['fresh_aps1300' + D], /no personal e-mail/);
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSendReminder', [t, all, 2])), /changed since the preview/);
  assert.equal(x.sent.length, 0);
  const s = ok(await x.reg.call(x.ctx, 'workspaceSendReminder', [t, all, 3]));
  assert.equal(s.sent.length, 3); assert.equal(x.sent.length, 3);
  const m = x.sent.find((y) => y.to[0] === 'amma@gmail.com')!;
  assert.match(m.text, /has not been signed in to yet/); assert.match(m.text, /help@avvaiyarpadasalai\.org/); assert.doesNotMatch(m.text + m.html, /password:/i);
  assert.match(x.sent.find((y) => y.to[0] === 'priya@gmail.com')!.text, /for 60 days/);
  assert.equal(x.store.audits.filter((a) => a.action === 'REMINDER' && a.result === 'SUCCESS').length, 3);
  const again = ok(await x.reg.call(x.ctx, 'workspaceReminderPreview', [t, ['arun_aps5556' + D]]));
  assert.equal(again.eligible.length, 0); assert.match(again.skipped[0].why, /once per 30 days/);
  const d = ok(await x.reg.call(x.ctx, 'workspaceUser', [t, 'meena_aps5555' + D]));
  assert.equal(d.reminders.length, 1); assert.equal(d.personal.email, 'amma@gmail.com'); assert.equal(d.personal.source, 'Zoho');
  assert.match(err(await x.reg.call(x.ctx, 'workspaceReminderPreview', [t, Array.from({ length: 26 }, (_, i) => 'a' + i + D)])), /at most 25/);
  const y = setup({ WORKSPACE_REMINDER_ENABLED: 'off' });
  assert.match(err(await y.reg.call(y.ctx, 'workspaceSendReminder', [await y.as('admin' + D, 'admin'), ['arun_aps5556' + D], 1])), /switched off/);
});

test('suspend / restore: reason required; never self, Google admin, APS Admin, the Dashboard runner or excluded; active-APS needs the tick; audit; missing scope explained', async () => {
  const x = setup({ WORKSPACE_EXCLUDE: 'devi_aps5557' + D }); const t = await x.as('super' + D, 'superadmin');
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['ghost_aps1234' + D], 'no', true])), /reason/);
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['admin' + D], 'leaving APS', true])), /Google Workspace administrators/);
  await x.ctx.workspace!.store.saveSnapshot({ at: new Date(NOW).toISOString(), users: [U('super' + D), U('runner' + D), U('devi_aps5557' + D), U('ghost_aps1234' + D), U('arun_aps5556' + D), U('gone_aps5000' + D, { suspended: true })] });
  resetWorkspaceMemo();
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['super' + D], 'leaving APS', true])), /your own account/);
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['runner' + D], 'leaving APS', true])), /runs the APS Dashboard/);
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['devi_aps5557' + D], 'leaving APS', true])), /exclusion list/);
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['arun_aps5556' + D], 'leaving APS', false])), /still active in APS/);
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['ghost_aps1234' + D, 'nobody_aps1' + D], 'leaving APS', true])), /not in the Google Workspace list/);
  assert.equal(x.calls.length, 0, 'one refused account stops the whole request');
  const r = ok(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['ghost_aps1234' + D, 'arun_aps5556' + D], 'Left APS in 2025', true]));
  assert.deepEqual(r.done.sort(), ['arun_aps5556' + D, 'ghost_aps1234' + D]);
  assert.deepEqual(x.calls, [{ email: 'ghost_aps1234' + D, suspended: true }, { email: 'arun_aps5556' + D, suspended: true }]);
  const a = x.store.audits.filter((y) => y.action === 'SUSPEND' && y.result === 'SUCCESS');
  assert.equal(a.length, 2); assert.equal(a[0].reason, 'Left APS in 2025'); assert.equal(a[0].prevStatus, 'Active'); assert.equal(a[0].newStatus, 'Suspended'); assert.equal(a[0].correlationId, a[1].correlationId);
  assert.equal(ok(await x.reg.call(x.ctx, 'workspaceList', [t, { quick: 'suspended' }])).total, 3, 'the saved list is updated');
  const rs = ok(await x.reg.call(x.ctx, 'workspaceRestore', [t, ['gone_aps5000' + D], 'Re-joined APS']));
  assert.deepEqual(rs.done, ['gone_aps5000' + D]); assert.deepEqual(x.calls[2], { email: 'gone_aps5000' + D, suspended: false });
  x.noWriteScope();
  assert.match(err(await x.reg.call(x.ctx, 'workspaceRestore', [t, ['ghost_aps1234' + D], 'Back again'])), /not set up yet.*admin\.directory\.user/);
  assert.ok(x.store.audits.some((y) => y.action === 'RESTORE' && y.result === 'FAILED'));
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSuspend', [t, Array.from({ length: 26 }, (_, i) => 'a' + i + D), 'too many', true])), /at most 25/);
});

test('sync cooldown, export CSV (safe cells, audited), audit filters, Google helpers', async () => {
  const x = setup(); const t = await x.as('admin' + D, 'admin');
  assert.equal(ok(await x.reg.call(x.ctx, 'workspaceSync', [t])).count, 10);
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSync', [t])), /less than 2 minutes/);
  const e = ok(await x.reg.call(x.ctx, 'workspaceExport', [t, { quick: 'noAps' }]));
  assert.equal(e.count, 2); assert.match(e.fileName, /^APS-Google-Workspace-Users-2026-12-15\.csv$/); assert.match(e.csv.split('\r\n')[0], /^Email,Name,APS ID/);
  assert.ok(x.store.audits.some((a) => a.action === 'EXPORT' && a.newStatus === '2'));
  const rows = ok(await x.reg.call(x.ctx, 'workspaceAudit', [t, { action: 'sync' }])).rows;
  assert.equal(rows.length, 1); assert.equal(rows[0].action, 'SYNC');
  assert.match(csvOf([{ ...U('x' + D), name: '=HYPERLINK("bad")', apsId: '', aps: [], apsLabel: '', classes: [], lifecycle: 'Active', flags: [], attention: false, daysSinceLogin: 1, lastReminder: '' }]), /"'=HYPERLINK\(""bad""\)"/);
  const n = normalizeUser({ primaryEmail: 'A_aps1@Avvaiyarpadasalai.org', lastLoginTime: '1970-01-01T00:00:00.000Z', name: { fullName: 'A B' } });
  assert.deepEqual([n.email, n.lastLogin, n.domain, n.name], ['a_aps1@avvaiyarpadasalai.org', '', 'avvaiyarpadasalai.org', 'A B']);
  assert.match(friendlyGoogleError(new Error('GOOGLE_API_429'), false), /busy/);
  assert.match(friendlyGoogleError(new Error('unauthorized_client'), false), /admin\.directory\.user\.readonly/);
  const c = workspaceConfigFrom({ WORKSPACE_DOMAINS: 'namaps.org, bad domain', WORKSPACE_INACTIVE_DAYS: '2', WORKSPACE_BULK_MAX: '500' } as any, ['a.org']);
  assert.deepEqual([c.enabled, c.domains, c.inactiveDays, c.bulkMax, c.reminderOn, c.bodView], [false, ['namaps.org'], 7, 100, true, false]);
});

test('page: the tab script is added only when switched on; the shim lets the page call only workspace* functions', async () => {
  const path = await import('node:path'); const fs = await import('node:fs');
  const { DashboardPage } = await import('../src/web/render');
  const page = new DashboardPage(path.join(__dirname, '..', '..', 'public', 'Dashboard.html'));
  const v = { authUrl: '/auth', token: null, user: null, error: null };
  assert.ok(page.render({ ...v, workspace: true }).includes('<script src="/aps-workspace.js" defer></script>'));
  assert.ok(!page.render(v).includes('aps-workspace.js'));
  const shim = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'aps-gas-shim.js'), 'utf8');
  assert.match(shim, /window\.apsWorkspace = \{[\s\S]*?\^workspace\[A-Za-z\]\+\$/);
  const ui = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'aps-workspace.js'), 'utf8');
  assert.doesNotMatch(ui, /innerHTML|workspaceDelete|password\s*[:=]/i, 'text only, no delete, no password');
});

test('v0.58.1: Zoho Student Contacts (bulk) — a student in Zoho but in no active class is "Zoho Student", not "No APS record"; family e-mail from the bulk read', async () => {
  const x = setup(); const t = await x.as('admin' + D, 'admin');
  let zCalls = 0;
  x.svc.zoho = async () => { zCalls++; return { at: NOW, students: new Map([['ghost_aps1234' + D, ['ghost.mom@gmail.com']], ['meena_aps5555' + D, []]]) }; };
  const r = ok(await x.reg.call(x.ctx, 'workspaceList', [t, {}]));
  const g = r.users.find((u: any) => u.email === 'ghost_aps1234' + D);
  assert.equal(g.aps, 'Zoho Student'); assert.ok(!g.flags.includes('NO_APS_RECORD'));
  assert.equal(r.users.find((u: any) => u.email === 'meena_aps5555' + D).aps, 'Student', 'class match wins');
  assert.equal(r.summary.noAps, 1, 'only fresh is left');
  assert.equal(ok(await x.reg.call(x.ctx, 'workspaceList', [t, { aps: 'Zoho Student' }])).total, 1);
  const p = ok(await x.reg.call(x.ctx, 'workspaceReminderPreview', [t, ['ghost_aps1234' + D]]));
  assert.deepEqual(p.eligible.map((e: any) => e.to + '|' + e.source), ['ghost.mom@gmail.com|Zoho']);
  // a Zoho record alone is not "active in APS": no tick needed, and suspended Zoho-only accounts are not flagged
  ok(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['ghost_aps1234' + D], 'Left APS last year', false]));
  ok(await x.reg.call(x.ctx, 'workspaceList', [t, {}]));
  assert.equal(zCalls, 1, 'Zoho is read once per sync period');
  const y = setup(); const t2 = await y.as('admin' + D, 'admin');
  y.svc.zoho = async () => { throw new Error('HTTP 500'); };
  const w = ok(await y.reg.call(y.ctx, 'workspaceList', [t2, {}]));
  assert.match(w.warning, /Zoho Student Contacts not read/); assert.equal(w.total, 9, 'the list still shows');
});

test('v0.58.1: Select all matching (server-side filter) and bulk Suspend with skipProtected (refused accounts skipped, not fatal)', async () => {
  const x = setup(); const t = await x.as('super' + D, 'superadmin');
  const sel = ok(await x.reg.call(x.ctx, 'workspaceSelect', [t, { lifecycle: 'Inactive' }]));
  assert.equal(sel.total, sel.emails.length); assert.ok(sel.emails.includes('ghost_aps1234' + D));
  const bod = setup({ WORKSPACE_BOD_VIEW: 'on' });
  assert.match(err(await bod.reg.call(bod.ctx, 'workspaceSelect', [await bod.as('bod@amchats.org', 'vcfo_amchsts_bod'), {}])), /read-only/);
  const r = ok(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['ghost_aps1234' + D, 'admin' + D, 'nobody_aps1' + D], 'Clean-up of old accounts', true, { skipProtected: true }]));
  assert.deepEqual(r.done, ['ghost_aps1234' + D]);
  assert.deepEqual(r.skipped.map((s: any) => s.email).sort(), ['admin' + D, 'nobody_aps1' + D]);
  assert.deepEqual(x.calls, [{ email: 'ghost_aps1234' + D, suspended: true }]);
  assert.match(err(await x.reg.call(x.ctx, 'workspaceSuspend', [t, ['devi_aps5557' + D, 'admin' + D], 'Clean-up of old accounts', true])), /Google Workspace administrators/, 'without skipProtected one refusal still stops all');
});

test('v0.58.1: zohoStudentIndex reads Student Contacts in pages of 200 (page token), keeps parent e-mails, read only', async () => {
  const { zohoStudentIndex } = await import('../src/workspace/zoho');
  const paths: string[] = [];
  const proxy: any = { configured: () => true, request: async (m: string, path: string) => {
    paths.push(m + ' ' + path);
    if (path === '/settings/modules') return { code: 200, body: { modules: [{ api_name: 'Student_Contacts', plural_label: 'Student Contacts' }] } };
    if (path.startsWith('/settings/fields')) return { code: 200, body: { fields: [{ api_name: 'Student_APS_Email_Address', field_label: 'Student APS Email' }, { api_name: 'Mother_Email', field_label: 'Mother Email' }] } };
    if (path.includes('page=1')) return { code: 200, body: { data: [{ Student_APS_Email_Address: 'A_aps1' + D, Mother_Email: 'ma@gmail.com' }, { Student_APS_Email_Address: 'bad' }], info: { more_records: true, next_page_token: 'tok2' } } };
    if (path.includes('page_token=tok2')) return { code: 200, body: { data: [{ Student_APS_Email_Address: 'b_aps2' + D, Mother_Email: 'b_aps2' + D }], info: { more_records: false } } };
    return { code: 500, body: null };
  } };
  const idx = await zohoStudentIndex(testConfig(), proxy)();
  assert.deepEqual(Array.from(idx!.students.entries()), [['a_aps1' + D, ['ma@gmail.com']], ['b_aps2' + D, []]]);
  assert.ok(paths.every((p) => p.startsWith('get ')), 'read only'); assert.ok(paths.some((p) => /per_page=200/.test(p)));
  assert.equal(await zohoStudentIndex(testConfig(), { configured: () => false } as any)(), null);
});

test('v0.58.1: "add a recovery e-mail" request — only accounts without one; to the APS address, copy to the Zoho family e-mail; own 30-day cooldown', async () => {
  const x = setup(); const t = await x.as('admin' + D, 'admin');
  x.svc.zoho = async () => ({ at: NOW, students: new Map([['meena_aps5555' + D, ['amma@gmail.com']]]) });
  const p = ok(await x.reg.call(x.ctx, 'workspaceReminderPreview', [t, ['meena_aps5555' + D, 'devi_aps5557' + D, 'arun_aps5556' + D, 'gone_aps5000' + D], 'RECOVERY']));
  assert.deepEqual(p.eligible.map((e: any) => [e.email, e.to, e.cc.join(',')]), [['meena_aps5555' + D, 'meena_aps5555' + D, 'amma@gmail.com'], ['devi_aps5557' + D, 'devi_aps5557' + D, '']], 'active devi too: it is not about signing in');
  assert.match(p.skipped.find((s: any) => s.email === 'arun_aps5556' + D).why, /already has a recovery e-mail/);
  const s = ok(await x.reg.call(x.ctx, 'workspaceSendReminder', [t, ['meena_aps5555' + D, 'devi_aps5557' + D], 2, 'RECOVERY']));
  assert.equal(s.sent.length, 2);
  const m = x.sent.find((y) => y.to[0] === 'meena_aps5555' + D)!;
  assert.deepEqual(m.cc, ['amma@gmail.com']); assert.match(m.subject, /recovery e-mail/); assert.match(m.text, /myaccount\.google\.com\/recovery\/email/); assert.doesNotMatch(m.text, /password:/i);
  assert.match(ok(await x.reg.call(x.ctx, 'workspaceReminderPreview', [t, ['meena_aps5555' + D], 'RECOVERY'])).skipped[0].why, /once per 30 days/);
  assert.equal(ok(await x.reg.call(x.ctx, 'workspaceReminderPreview', [t, ['meena_aps5555' + D]])).eligible.length, 1, 'a recovery request does not block the sign-in reminder');
});
