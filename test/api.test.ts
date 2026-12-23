import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'net';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { testContext, D } from './helpers';
import { createApp, buildRegistry } from '../src/server';
import { Registry, safeErrorMessage } from '../src/api/registry';
import { DashboardPage, checkTemplate, jsonForScript } from '../src/web/render';
import type { AppContext } from '../src/app/context';

const PAGE = `<!DOCTYPE html><html><head><base target="_top"></head><body><a href="<?= APS_OAUTH_AUTH_URL ?>">Sign in</a>
<script>var k = <?!= JSON.stringify(typeof APS_BOOT_TICKET === 'undefined' ? null : APS_BOOT_TICKET) ?>; var t = (<?!= JSON.stringify(APS_BOOT_SESSION_TOKEN) ?>); var u = <?!= JSON.stringify(APS_BOOT_USER) ?>; var e = (<?!= JSON.stringify(APS_BOOT_ERROR) ?>);</script></body></html>`;
function pageFile(html = PAGE): string { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'aps-')), 'Dashboard.html'); fs.writeFileSync(f, html); return f; }

async function serve(ctx: AppContext, html?: string) {
  const app = createApp(ctx, new DashboardPage(pageFile(html)));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = 'http://127.0.0.1:' + (srv.address() as AddressInfo).port;
  const run = async (fn: string, args: unknown[]) => (await fetch(base + '/api/run/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ args }) })).json();
  return { base, run, close: () => new Promise((r) => srv.close(r)) };
}
function bootToken(html: string): string | null { const m = html.match(/var t = \(("[0-9a-f-]{36}"|null)\)/); return m && m[1] !== 'null' ? JSON.parse(m[1]) : null; }

test('Google callback: valid code + fresh state → page carries the session token and user; reused / missing state refused', async () => {
  const ctx = testContext({ claims: { good: { email: 'admin' + D, email_verified: true }, gmail: { email: 'x@gmail.com', email_verified: true } } });
  const s = await serve(ctx);
  try {
    const first = await (await fetch(s.base + '/')).text();
    const state = (first.match(/state=([A-Za-z0-9_.-]+)/) || [])[1];
    assert.ok(state, 'sign-in link with a state nonce'); assert.ok(first.includes('&amp;x=&lt;&amp;&gt;'), 'auth URL HTML-escaped like <?= ?>');
    assert.ok(/<script src="\/aps-gas-shim\.js\?v=[0-9.]+"><\/script>/.test(first), 'shim injected (with the release tag, v0.61.2)');
    assert.ok(first.includes('var t = (null)'), 'no token on a plain visit');
    const ok = await (await fetch(s.base + '/?code=good&state=' + state)).text();
    const token = bootToken(ok); assert.ok(token);
    assert.match(ok, /"role":"admin"/); assert.match(ok, /var e = \(null\)/);
    // v0.23.5: a used (or expired) state of ours restarts the Google sign-in ONCE with a fresh state — no warning page
    const replayR = await fetch(s.base + '/?code=good&state=' + state, { redirect: 'manual' });
    assert.equal(replayR.status, 302); const loc = String(replayR.headers.get('location'));
    assert.match(loc, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?state=/); assert.equal(replayR.headers.get('cache-control'), 'no-store');
    const again = (loc.match(/state=([A-Za-z0-9_.-]+)/) || [])[1];
    assert.ok(bootToken(await (await fetch(s.base + '/?code=good&state=' + again)).text()), 'the restarted sign-in completes');
    const replay = await (await fetch(s.base + '/?code=good&state=' + again)).text(); // the restarted state reused → never a loop
    assert.equal(bootToken(replay), null); assert.match(replay, /"code":"invalid_token"/);
    const forged = await (await fetch(s.base + '/?code=good&state=abc.def', { redirect: 'manual' })).text();
    assert.match(forged, /"code":"invalid_token"/, 'a state that is not ours is refused, not restarted');
    const st2 = ((await (await fetch(s.base + '/')).text()).match(/state=([A-Za-z0-9_.-]+)/) || [])[1];
    const gm = await (await fetch(s.base + '/?code=gmail&state=' + st2)).text();
    assert.match(gm, /"code":"invalid_email"/);
    const tk = await (await fetch(s.base + '/?ticket=aps-20261109-0042')).text();
    assert.ok(tk.includes('var k = "APS-20261109-0042"'), 'ticket deep link kept');
    const tkState = (tk.match(/state=([A-Za-z0-9_.-]+)/) || [])[1];
    const tkBack = await (await fetch(s.base + '/?code=good&state=' + tkState)).text();
    assert.ok(tkBack.includes('var k = "APS-20261109-0042"') && bootToken(tkBack), 'the ticket survives the Google round trip');
    assert.ok((await (await fetch(s.base + '/?ticket=<script>')).text()).includes('var k = null'), 'bad ticket ignored');
    const cancel = await (await fetch(s.base + '/?error=access_denied')).text();
    assert.match(cancel, /"code":"cancelled"/);
    const r = await fetch(s.base + '/healthz'); assert.deepEqual(await r.json(), { ok: true, phase: 1, version: require('../../package.json').version, contact: false });
    assert.equal(r.headers.get('x-powered-by'), null); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  } finally { await s.close(); }
});

test('API: same names and arguments as google.script.run; checks on the server; unported names say so; sign-out ends the session', async () => {
  const ctx = testContext({ claims: {}, access: { admin: { 'adminControl.access': false } } });
  const s = await serve(ctx);
  try {
    const sign = async (email: string) => { const r = await (await import('../src/app/context')).signInWithClaims(ctx, { email, email_verified: true }); assert.ok(r.ok); return (r as { token: string }).token; };
    const sup = await sign('super' + D), adm = await sign('admin' + D), tea = await sign('priya_aps8001' + D);
    const me = await s.run('getCurrentUser', [tea]); assert.equal(me.ok.role, 'teacher'); assert.equal(me.ok.name, 'Priya');
    const ac = await s.run('getAccessControl', [sup]);
    assert.equal(ac.ok.rows.length, 46); /* v0.26.0: + Head Master & Vice Principal Access; v0.56.0: + Kahoot Games */ assert.equal(ac.ok.roles.length, 7); assert.equal(ac.ok.canEdit, true, 'as Code.gs acTableData_ (v0.23.2: saveAccessControl runs Code.gs through the bridge)');
    assert.deepEqual(await s.run('getAccessControl', [adm]), { err: 'ACCESS_OFF: This section has been turned off for your role by the APS administrator.' }, 'Super Admin switched it off for Admin');
    assert.deepEqual(await s.run('getAccessControl', [tea]), { err: 'Only Admin / Super Admin can use Admin Control.' });
    assert.deepEqual(await s.run('getAccessControl', ['forged-token']), { err: 'SESSION_EXPIRED: please sign in again.' });
    const dash = await s.run('getDashboardData', [tea]); // Phase 2: Classes view served from Azure
    assert.equal(dash.ok.role, 'teacher'); assert.deepEqual(dash.ok.courses.map((c: { id: string }) => c.id), ['101'], 'a teacher sees only own classes');
    assert.deepEqual(await s.run('getDashboardData', ['forged-token']), { err: 'SESSION_EXPIRED: please sign in again.' });
    assert.deepEqual(await s.run('checkZohoConnection', [tea]), { err: 'NOT_ON_AZURE_YET: checkZohoConnection' });
    assert.deepEqual(await s.run('requireValidSession_', [tea]), { err: 'Bad request.' }, 'private helpers are never callable');
    const b = await s.run('getStartupBundle', [tea, ['getCurrentUser', 'getMaintenanceStatus']]);
    assert.equal(b.ok.getCurrentUser.ok.role, 'teacher'); assert.deepEqual(b.ok.getMaintenanceStatus, { err: 'NOT_ON_AZURE_YET: getMaintenanceStatus' });
    assert.deepEqual(await s.run('endSession', [tea]), { ok: { ok: true } });
    assert.deepEqual(await s.run('getCurrentUser', [tea]), { err: 'SESSION_EXPIRED: please sign in again.' });
    const bad = await fetch(s.base + '/api/run/getCurrentUser', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json' });
    assert.deepEqual(await bad.json(), { err: 'Bad request.' });
    assert.deepEqual(await s.run('getCurrentUser', 'x' as never), { err: 'Bad request.' });
  } finally { await s.close(); }
});

test('errors never reach the browser with tokens, keys or stack traces', async () => {
  const reg = new Registry().register('boom', () => { throw new Error('failed: Bearer ya29.abc access_token=zzz\n    at secret.ts:1'); });
  const r = await reg.call(testContext(), 'boom', []);
  assert.deepEqual(r, { err: 'failed: Bearer [hidden] access_token=[hidden]' });
  assert.equal(safeErrorMessage('-----BEGIN PRIVATE KEY-----abc-----END PRIVATE KEY----- x'), '[hidden] x');
  const { READS2 } = require('../src/api/endpoints/reads');
  const { ATTENDANCE_READS, LIVE_READS } = require('../src/api/endpoints/classes');
  assert.deepEqual(buildRegistry().names(), ['endSession', 'getAccessControl', 'getClassTeacherAvailabilityView', 'getCurrentUser', 'getDashboardData', 'getDirectoryIndex', 'getMyCountryPreference', 'recordDashboardSignOff', 'getStartupBundle', 'saveDashboardRolePermissions', 'azureReportDifference' /* v0.21.0 parallel run (Azure-only) */, 'getAdminWebAppDeploymentInfo' /* v0.31.0 */, 'sugaChat', 'sugaChatStatus' /* v0.38.0 Agent Suga chat (Azure-only) */, 'attendanceSqlStatus', 'attendanceSqlCheckNow' /* v0.40.0 attendance in Azure SQL (Admin) */, 'getAttendanceInsights' /* v0.45.0 Ask Suga facts */, 'transcriptStatus', 'transcriptSearch', 'transcriptView', 'transcriptPdf', 'transcriptEmail', 'transcriptSettingsGet', 'transcriptSettingsSave' /* v0.46.0 Student Transcript */, 'workspaceStatus', 'workspaceList', 'workspaceUser', 'workspaceSync', 'workspaceReminderPreview', 'workspaceSendReminder', 'workspaceSuspend', 'workspaceRestore', 'workspaceSelect', 'workspaceExport', 'workspaceAudit' /* v0.58.0 Google Workspace User Management */, 'weeklyConfirmStatus', 'weeklyConfirmConfirm', 'weeklyConfirmMine', 'weeklyConfirmTeacher', 'weeklyConfirmOverview', 'weeklyConfirmRemind', 'weeklyConfirmAdminConfirm', 'weeklyConfirmAudit' /* v0.59.0 Weekly Availability */, 'weeklyConfirmTextAccess', 'weeklyConfirmTextList', 'weeklyConfirmTextRecord', 'weeklyConfirmWhatsAppSend' /* v0.63.0 Availability Text Follow-up */, 'contactStatus', 'contactGet', 'contactSave', 'contactCodeSend', 'contactCodeVerify', 'contactAddressSuggest', 'contactAddressPick', 'contactAddressConfirm', 'contactRemindLater', 'contactProgress', 'contactBypass' /* v0.65.0 Contact & Emergency Information */, 'contactWaCodeSend', 'contactWaCodeVerify' /* v0.67.2 */, 'attExportPdf' /* v0.67.3 */, 'liveBoardAccess', 'liveBoardNow', 'liveBoardNotify' /* v0.67.0 */, 'smokeTestStatus', 'smokeTestRun' /* v0.47.0 go-live smoke test */, 'communityCard', 'communitySettingsGet', 'communitySettingsSave' /* v0.49.0 Community & Culture */, 'getStudentSummary' /* v0.52.0 Ask Suga student summary */, 'getContinuousAbsence', 'getDailySummaryReport' /* v0.52.0 Ask Suga management reads */, 'getOnlineNow' /* v0.54.0 online now (Admin) */]
    .concat(ATTENDANCE_READS, LIVE_READS, Object.values(READS2).flat() as string[], require('../src/api/endpoints/writes').WRITE_THROUGH, require('../src/api/endpoints/writes').READ_THROUGH).sort());
});

test('page renderer: fills exactly the five Code.gs template values, script-safe; refuses an unknown template value', () => {
  assert.deepEqual(checkTemplate(PAGE), []);
  assert.deepEqual(checkTemplate(PAGE + '<?= SOMETHING_NEW ?>'), ['<?= SOMETHING_NEW ?>']);
  assert.throws(() => new DashboardPage(pageFile(PAGE + '<?!= x ?>')), /does not fill yet/);
  assert.equal(jsonForScript({ a: '</script><b>' }), '{"a":"\\u003c/script\\u003e\\u003cb\\u003e"}');
  const html = new DashboardPage(pageFile()).render({ authUrl: 'https://x/?a=1&b="2"', token: 't-1', user: { name: '</script>' }, error: null });
  assert.ok(html.includes('href="https://x/?a=1&amp;b=&quot;2&quot;"')); assert.ok(html.includes('var t = ("t-1")')); assert.ok(!html.includes('</script>"'));
});

test('Phase 3 step 2: getDashboardData and recordDashboardSignOff send the SESSION e-mail as a heartbeat (sign-off always); no session → refused', async () => {
  const { testContext, D } = await import('./helpers');
  const { buildRegistry } = await import('../src/server');
  const ctx: any = testContext(); const noted: [string, boolean][] = [];
  ctx.heartbeat = { note: (e: string, f?: boolean) => noted.push([e, !!f]), flush: async () => {}, status: () => ({ sent: 0, failed: 0, error: '' }) };
  const reg = buildRegistry();
  const token = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' });
  await reg.call(ctx, 'getDashboardData', [token]);
  const off: any = await reg.call(ctx, 'recordDashboardSignOff', [token, 'someone_else' + D]);
  assert.deepEqual(off, { ok: null });
  assert.deepEqual(noted, [['priya_aps8001' + D, false], ['priya_aps8001' + D, true]], 'only the session e-mail — never an argument');
  const bad: any = await reg.call(ctx, 'recordDashboardSignOff', ['no-such-token']);
  assert.match(String(bad.err), /SESSION_EXPIRED/);
});
