// r145 — tables OWNED by Azure SQL, the Google Sheet kept as the live backup (Azure v0.27.0). node test/azuretables.js
// Real Code.gs + PortalBridge.gs + AzureBridge.gs in the Apps Script mock:
//  - signed forward actions mirror / mirrorStatus / mirrorRead (as Azure sends them),
//  - the save hooks: with TABLES_OWNER the save goes to Azure (UrlFetchApp = a fake Azure that checks the signature);
//    Azure down / not the owner → the save is made in the Sheet here (Code.gs = the backup).
const assert = require('assert'); const fs = require('fs'); const vm = require('vm'); const crypto = require('crypto');
const { setup } = require('./coveragefixture');
const J = x => JSON.parse(JSON.stringify(x));
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('ok  ' + n); } catch (e) { console.error('FAIL ' + n + '\n' + (e.stack || e)); process.exitCode = 1; } };
const SECRET = 'b2'.repeat(32), URL = 'https://aps-dashboard-ap.azurewebsites.net';
const ROLES = 'Dashboard_User_Roles';

function prep(owner) {
  const F = setup(); const G = F.G, ctx = F.env.ctx;
  ctx.ContentService = ctx.ContentService || { MimeType: { JSON: 'json' }, createTextOutput: (x) => ({ x, setMimeType() { return this; }, getContent() { return this.x; } }) };
  ctx.Utilities.getUuid = ctx.Utilities.getUuid || (() => crypto.randomUUID());
  ctx.Utilities.DigestAlgorithm = ctx.Utilities.DigestAlgorithm || { SHA_256: 'sha256' };
  ctx.Utilities.Charset = ctx.Utilities.Charset || { UTF_8: 'utf8' };
  ctx.Utilities.computeDigest = ctx.Utilities.computeDigest || ((alg, s) => Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)));
  for (const f of ['PortalBridge.gs', 'AzureBridge.gs']) vm.runInContext(fs.readFileSync(__dirname + '/../' + f, 'utf8'), ctx, { filename: f });
  F.env.props.AZURE_BRIDGE_SECRET = SECRET; F.env.props.AZURE_DASHBOARD_URL = URL;
  if (owner) F.env.props.TABLES_OWNER = owner;
  const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses'));
  P.clearContents = P.clearContents || function () { this.data = []; return this; };
  P.getMaxRows = P.getMaxRows || function () { return Math.max(1000, this.data.length); };
  P.insertRowsAfter = P.insertRowsAfter || function () { return this; };
  P.deleteRows = P.deleteRows || function (r, n) { this.data.splice(r - 1, n); return this; };
  const R = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses').getRange(1, 1, 1, 1)); R.getValue = R.getValue || function () { return this.getValues()[0][0]; };
  const sh = F.env.wb.insertSheet(ROLES); sh.maxCols = 26;
  sh.getRange(1, 1, 2, 5).setValues([['Email', 'Role', 'Active', 'Updated At', 'Updated By'], ['old_aps1@avvaiyarpadasalai.org', 'teacher', true, '2026-11-01T00:00:00.000Z', 'admin@aps.org']]);
  F.grid = (n = ROLES) => J(F.env.wb.getSheetByName(n).getDataRange().getValues());
  F.az = { calls: [], down: false, answer: null, code: null };
  ctx.UrlFetchApp = { fetch: (url, opt) => {
    const resp = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
    if (F.az.down) throw new Error('Address unavailable: ' + url);
    const b = JSON.parse(opt.payload);
    const want = crypto.createHmac('sha256', SECRET).update('gas.' + b.ts + '.' + b.nonce + '.' + b.p).digest('hex');
    if (b.gas !== 1 || b.sig !== want) return resp(401, { ok: false, code: 'BAD_SIGNATURE' });
    const p = JSON.parse(b.p); F.az.calls.push(p);
    if (F.az.code) return resp(409, { ok: false, code: F.az.code });
    return resp(200, { ok: true, result: F.az.answer || { value: { fromAzure: true } } });
  } };
  F.fwd = (payload, secret = SECRET) => { const p = JSON.stringify(Object.assign({ v: 1 }, payload)), ts = String(Date.now()), nonce = crypto.randomUUID();
    return JSON.parse(G.doPost({ postData: { contents: JSON.stringify({ azure: 1, p, ts, nonce, sig: crypto.createHmac('sha256', secret).update(ts + '.' + nonce + '.' + p).digest('hex') }) } }).getContent()); };
  const logs = []; F.logs = logs; const keep = ctx.console;
  ctx.console = { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')), info() {} };
  F.restoreConsole = () => { ctx.console = keep; };
  F.superTok = F.tok((J(G.SUPERADMIN_EMAILS)[0] || 'super@aps.org'), 'superadmin');
  return F;
}
const enc = (g) => JSON.stringify(g, function (k, v) { return this[k] instanceof Date ? { $d: this[k].toISOString() } : v; });

t('owner NOT set: User Roles save works exactly as before (Sheet written here); Azure never called', () => {
  const F = prep(''); const G = F.G;
  G.SUPERADMIN_EMAILS = ['super@aps.org']; const tok = F.tok('super@aps.org', 'superadmin');
  J(G.saveDashboardUserRole(tok, 'new_aps2@avvaiyarpadasalai.org', 'teacher', true));
  assert.ok(F.grid().some(r => r[0] === 'new_aps2@avvaiyarpadasalai.org')); assert.strictEqual(F.az.calls.length, 0);
});
t('owner = all: the save goes to Azure (e-mail only, never a role); Azure\'s answer returned; the Sheet is NOT written here (Azure mirrors it)', () => {
  const F = prep('all'); const G = F.G;
  G.SUPERADMIN_EMAILS = ['super@aps.org']; const tok = F.tok('super@aps.org', 'superadmin');
  const before = JSON.stringify(F.grid());
  assert.deepStrictEqual(J(G.saveDashboardUserRole(tok, 'new_aps2@avvaiyarpadasalai.org', 'teacher', true)), { fromAzure: true });
  const c = F.az.calls[0]; assert.deepStrictEqual(Object.keys(c).sort(), ['action', 'args', 'email', 'fn', 'v']);
  assert.strictEqual(c.fn, 'saveDashboardUserRole'); assert.strictEqual(c.email, 'super@aps.org'); assert.deepStrictEqual(c.args, ['new_aps2@avvaiyarpadasalai.org', 'teacher', true]);
  assert.strictEqual(JSON.stringify(F.grid()), before);
  F.az.answer = { error: 'Enter a valid APS email address.' };
  assert.throws(() => G.saveDashboardUserRole(tok, 'bad', 'teacher', true), /^Error: Enter a valid APS email address\.$/, 'Azure\'s Code.gs message unchanged');
  // the other hooked saves forward too (the list must match Azure's TABLES)
  F.az.answer = null; F.az.calls = [];
  J(G.setMyDefaultCountry(F.tok2.teacher, 'CA', 'Canada')); J(G.setUserCountryByAdmin(F.tok2.admin, 'x_aps3@avvaiyarpadasalai.org', 'IN', 'India'));
  J(G.setTeacherAvailabilityStatus(F.tok2.admin, '1', 'CONFIRMED', '')); J(G.saveCourseMeetLinkMapping(F.tok2.admin, '1', 'abc-defg-hij', 'n')); J(G.deleteDashboardUserRole(tok, 'old_aps1@avvaiyarpadasalai.org'));
  assert.deepStrictEqual(F.az.calls.map(x => x.fn), ['setMyDefaultCountry', 'setUserCountryByAdmin', 'setTeacherAvailabilityStatus', 'saveCourseMeetLinkMapping', 'deleteDashboardUserRole']);
});
t('owner = userCountry only: browser country detection asks Azure ONLY when something would change (no call per sign-in)', () => {
  const F = prep('userCountry'); const G = F.G;
  G.recordViewerCountry(F.tok2.teacher, 'US', 'United States'); // no row + US → nothing to do
  assert.strictEqual(F.az.calls.length, 0);
  G.recordViewerCountry(F.tok2.teacher, 'FR', 'France');
  assert.strictEqual(F.az.calls.length, 1); assert.strictEqual(F.az.calls[0].fn, 'recordViewerCountry');
  G.SUPERADMIN_EMAILS = ['super@aps.org']; J(G.saveDashboardUserRole(F.tok('super@aps.org', 'superadmin'), 'n_aps4@avvaiyarpadasalai.org', 'teacher', true));
  assert.strictEqual(F.az.calls.length, 1, 'User Roles not owned → saved here');
});
t('owner = all, Azure DOWN or NOT the owner / not ready: the save is made HERE in the Sheet (Code.gs backup) and logged', () => {
  const F = prep('all'); const G = F.G;
  G.SUPERADMIN_EMAILS = ['super@aps.org']; const tok = F.tok('super@aps.org', 'superadmin');
  F.az.down = true;
  J(G.saveDashboardUserRole(tok, 'down_aps5@avvaiyarpadasalai.org', 'teacher', true));
  assert.ok(F.grid().some(r => r[0] === 'down_aps5@avvaiyarpadasalai.org'), 'saved in the Sheet');
  assert.ok(F.logs.some(l => /Azure did not take it .* saved in the Sheet here/.test(l)));
  F.az.down = false; F.az.code = 'NOT_OWNER';
  J(G.saveDashboardUserRole(tok, 'notowner_aps6@avvaiyarpadasalai.org', 'teacher', true));
  assert.ok(F.grid().some(r => r[0] === 'notowner_aps6@avvaiyarpadasalai.org'));
  assert.ok(!F.logs.join('\n').includes(SECRET), 'the secret is never logged');
});
t('loop guard: a save that came FROM Azure (its database not ready) is made here, never sent back to Azure', () => {
  const F = prep('all'); const G = F.G;
  G.SUPERADMIN_EMAILS = ['super@aps.org'];
  const tok = 'az_' + 'x'.repeat(32);
  F.env.ctx.CacheService.getScriptCache().put(G.SESSION_CACHE_PREFIX_ + tok, JSON.stringify({ email: 'super@aps.org', role: 'superadmin', via: 'azure' }), 420);
  J(G.saveDashboardUserRole(tok, 'via_aps7@avvaiyarpadasalai.org', 'teacher', true));
  assert.strictEqual(F.az.calls.length, 0); assert.ok(F.grid().some(r => r[0] === 'via_aps7@avvaiyarpadasalai.org'));
});
t('mirrorStatus / mirror / mirrorRead: ack, delta (changed rows), full, version guard, caches cleared, never overwriting a change made here', () => {
  const F = prep('all'); const G = F.G;
  let st = F.fwd({ action: 'mirrorStatus', sheets: [{ sheet: ROLES, book: 'main' }, { sheet: 'Not_A_Table', book: 'main' }] });
  assert.ok(st.ok); assert.deepStrictEqual(Object.keys(st.result.sheets), [ROLES], 'only owned sheets');
  let s0 = st.result.sheets[ROLES]; assert.strictEqual(s0.version, 0); assert.strictEqual(s0.changed, true, 'never mirrored'); assert.ok(/^[0-9a-f]{64}$/.test(s0.hash));
  // Azure: same content → ack version 1
  const read = F.fwd({ action: 'mirrorRead', sheet: ROLES, book: 'main' }).result;
  assert.strictEqual(read.exists, true); assert.strictEqual(JSON.parse(read.grid)[1][0], 'old_aps1@avvaiyarpadasalai.org');
  let a = F.fwd({ action: 'mirror', sheet: ROLES, book: 'main', version: 1, mode: 'ack', baseHash: read.hash }).result;
  assert.strictEqual(a.version, 1);
  st = F.fwd({ action: 'mirrorStatus', sheets: [{ sheet: ROLES, book: 'main' }] }).result.sheets[ROLES];
  assert.strictEqual(st.version, 1); assert.strictEqual(st.changed, false);
  // a delta adds row 3; the cached role list is cleared
  F.env.ctx.CacheService.getScriptCache().put(G.USER_ROLE_CACHE_KEY, '{}', 60);
  a = F.fwd({ action: 'mirror', sheet: ROLES, book: 'main', version: 2, mode: 'delta', base: 1, baseHash: st.hash, rows: enc([[3, ['az_aps8@avvaiyarpadasalai.org', 'student', true, new Date('2026-12-02T10:00:00Z'), 'super@aps.org']]]) }).result;
  assert.strictEqual(a.version, 2); assert.strictEqual(F.grid()[2][0], 'az_aps8@avvaiyarpadasalai.org');
  assert.ok(F.grid()[2][3] instanceof Date || /2026-12-02/.test(String(F.grid()[2][3])), 'date cell written as a date');
  assert.strictEqual(F.env.ctx.CacheService.getScriptCache().get(G.USER_ROLE_CACHE_KEY), null, 'cache cleared');
  assert.strictEqual(J(G.readConfiguredUserRoles_())['az_aps8@avvaiyarpadasalai.org'], 'student', 'Code.gs here sees the mirrored row at once');
  // a retry of the same version is skipped; a delta on the wrong base asks for the whole sheet
  assert.strictEqual(F.fwd({ action: 'mirror', sheet: ROLES, book: 'main', version: 2, mode: 'delta', base: 1, rows: '[]' }).result.skipped, true);
  assert.strictEqual(F.fwd({ action: 'mirror', sheet: ROLES, book: 'main', version: 3, mode: 'delta', base: 1, baseHash: a.hash, rows: '[]' }).result.needFull, true);
  // a change made HERE (a job, a manual edit) → status says changed; a mirror is refused (never overwrites it)
  F.env.wb.getSheetByName(ROLES).getRange(4, 1, 1, 5).setValues([['job_aps9@avvaiyarpadasalai.org', 'teacher', true, 'x', 'job']]);
  st = F.fwd({ action: 'mirrorStatus', sheets: [{ sheet: ROLES, book: 'main' }] }).result.sheets[ROLES];
  assert.strictEqual(st.changed, true);
  const refused = F.fwd({ action: 'mirror', sheet: ROLES, book: 'main', version: 3, mode: 'full', grid: enc([['Email'], ['only@x.org']]) }).result;
  assert.strictEqual(refused.outsideChange, true); assert.strictEqual(F.grid()[3][0], 'job_aps9@avvaiyarpadasalai.org', 'the job row is still there');
  // after Azure merged it (base = what it read), the whole sheet is written
  const r2 = F.fwd({ action: 'mirrorRead', sheet: ROLES, book: 'main' }).result;
  const merged = JSON.parse(r2.grid); merged.push(['azure_aps10@avvaiyarpadasalai.org', 'teacher', true, 'y', 'azure']);
  a = F.fwd({ action: 'mirror', sheet: ROLES, book: 'main', version: 4, mode: 'full', baseHash: r2.hash, grid: JSON.stringify(merged) }).result;
  assert.strictEqual(a.version, 4); assert.deepStrictEqual(F.grid().map(r => r[0]).slice(-2), ['job_aps9@avvaiyarpadasalai.org', 'azure_aps10@avvaiyarpadasalai.org']);
  assert.strictEqual(F.fwd({ action: 'mirrorStatus', sheets: [{ sheet: ROLES, book: 'main' }] }).result.sheets[ROLES].changed, false);
});
t('mirror: availability realtime entries merged into the Script Property; a sheet that does not exist yet is created; refusals', () => {
  const F = prep('all'); const G = F.G;
  const wk = G.getCurrentWeekId_();
  const grid = [['Week ID', 'Teacher Email', 'Teacher Name', 'Course ID'], [wk, 't@x.org', 'T', '123']];
  const a = F.fwd({ action: 'mirror', sheet: 'Teacher_Weekly_Availability', book: 'main', version: 1, mode: 'full', grid: JSON.stringify(grid),
    props: { teacherAvailabilityRealtimeMap: { [wk + '|123']: { weekId: wk, courseId: '123', status: 'CONFIRMED', alternative: '', updatedAt: 'now', updatedByName: 'T' }, 'bad key': { status: 'x' } } } }).result;
  assert.strictEqual(a.version, 1); assert.deepStrictEqual(F.grid('Teacher_Weekly_Availability')[1].slice(0, 4), grid[1]);
  const map = J(G.getRealtimeAvailabilityMap_()); assert.strictEqual(map[wk + '|123'].status, 'CONFIRMED'); assert.ok(!map['bad key']);
  assert.strictEqual(F.fwd({ action: 'mirror', sheet: 'Courses', book: 'main', version: 9, mode: 'full', grid: '[]' }).code, 'BAD_REQUEST', 'only owned table sheets');
  assert.strictEqual(F.fwd({ action: 'mirror', sheet: ROLES, book: 'attendance', version: 9, mode: 'full', grid: '[]' }).code, 'BAD_REQUEST', 'wrong book');
  assert.strictEqual(F.fwd({ action: 'mirrorStatus', sheets: [] }, 'z'.repeat(64)).code, 'BAD_SIGNATURE');
  const lines = G.ONE_TIME_tablesStatus(); assert.ok(lines[0].includes('userRoles'), lines[0]);
  assert.ok(!lines.join('\n').includes('old_aps1'), 'the status shows no data');
});
t('r146: Head Master & VP access, Access Control and the weekly Teacher Availability form are sent to Azure too; a mirror clears their caches here', () => {
  const F = prep('hmVp,accessControl,ctaSelection'); const G = F.G;
  J(G.addDefaultHmVpAssignments(F.tok2.admin)); J(G.setHmVpAssignmentStatus(F.tok2.admin, 'HM-NILAI1', false));
  J(G.saveHmVpAssignment(F.tok2.admin, { id: 'HM-NILAI2', email: 'hm.nilai2_aps9011@avvaiyarpadasalai.org', role: 'HM', displayName: 'x', scope: ['NILAI 2'] }));
  J(G.saveAccessControl(F.tok2.admin, [{ role: 'teacher', key: 'directory', visible: false }]));
  J(G.submitClassTeacherAvailability(F.tok2.teacher, { status: 'CONFIRMED', nilai: ['NILAI 1'], times: ['x'] }));
  assert.deepStrictEqual(F.az.calls.map(x => x.fn), ['addDefaultHmVpAssignments', 'setHmVpAssignmentStatus', 'saveHmVpAssignment', 'saveAccessControl', 'submitClassTeacherAvailability']);
  assert.ok(!F.env.wb.getSheetByName('Dashboard_HM_VP_Access'), 'nothing written here (Azure saves and mirrors)');
  J(G.saveDashboardUserRole(F.tok('super@aps.org', 'superadmin'), 'n_aps4@avvaiyarpadasalai.org', 'teacher', true));
  assert.strictEqual(F.az.calls.length, 5, 'User Roles not in this TABLES_OWNER list → saved here');
  // a mirror of the HM / VP sheet and of Access Control clears this project's caches
  const cache = F.env.ctx.CacheService.getScriptCache();
  cache.put(G.HMVP_CACHE_KEY_, '[]', 60); cache.put(G.AC_CACHE_KEY_, '{}', 60);
  const hm = [J(G.HMVP_HEADER_), ['HM-T', 'hm.t_aps9999@avvaiyarpadasalai.org', 'HM', 'T', 'NILAI 7', true, '', '', '', '']];
  assert.strictEqual(F.fwd({ action: 'mirror', sheet: 'Dashboard_HM_VP_Access', book: 'main', version: 1, mode: 'full', grid: JSON.stringify(hm) }).result.version, 1);
  assert.strictEqual(cache.get(G.HMVP_CACHE_KEY_), null, 'HM / VP cache cleared');
  assert.ok(J(G.hmvpReadAll_()).some(a => a.email === 'hm.t_aps9999@avvaiyarpadasalai.org'), 'Code.gs here sees the mirrored HM at once');
  const ac = [J(G.AC_HEADER_), ['teacher', 'directory', 'x', 'FALSE', '2026-12-02T00:00:00Z', 'admin@aps.org']];
  F.fwd({ action: 'mirror', sheet: 'Dashboard_Access_Control', book: 'main', version: 1, mode: 'full', grid: JSON.stringify(ac) });
  assert.strictEqual(cache.get(G.AC_CACHE_KEY_), null, 'Access Control cache cleared');
});
t('r150: Tickets are owned only by name (TABLES_OWNER=all,tickets); saves go to Azure, a save WITH attachments stays here; tkAttach stores files with the same checks', () => {
  let F = prep('all'); let G = F.G;
  assert.ok(G.apsTablesOwned_().indexOf('tickets') === -1, '"all" alone does not include tickets (their saves send email)');
  F = prep('all,tickets'); G = F.G;
  assert.ok(G.apsTablesOwned_().indexOf('tickets') > -1 && G.apsTablesOwned_().indexOf('userRoles') > -1, 'all + tickets');
  const ctx = F.env.ctx; let seq = 0, made = [];
  ctx.DriveApp = { createFolder: () => ({ getId: () => 'FOLD', createFile: (b) => { made.push(b.getName()); return { getId: () => 'FILE' + (++seq) }; } }), getFolderById: (id) => ({ getId: () => id, createFile: (b) => { made.push(b.getName()); return { getId: () => 'FILE' + (++seq) }; } }) };
  ctx.Utilities.base64Decode = ctx.Utilities.base64Decode || ((x) => Array.from(Buffer.from(String(x), 'base64')));
  ctx.Utilities.newBlob = (data, mime, name) => ({ getBytes: () => data, getName: () => name, getContentType: () => mime });
  const tok = F.tok('admin@aps.org', 'admin');
  // no attachment → sent to Azure (the save runs there)
  F.az.answer = { value: { ok: true, ticketNumber: 'APS-X' } };
  const v = J(G.createTicket(tok, { type: 'TECH SUPPORT', subject: 'Login issue', description: 'Cannot log in today' }));
  assert.deepStrictEqual(v, { ok: true, ticketNumber: 'APS-X' }); assert.strictEqual(F.az.calls.pop().fn, 'createTicket');
  // with an attachment → stays here (Drive folder of this project); not sent to Azure
  const n0 = F.az.calls.length;
  const w = J(G.createTicket(tok, { type: 'TECH SUPPORT', subject: 'Screen issue', description: 'See the screenshot', attachments: [{ name: 'a.png', mimeType: 'image/png', base64: Buffer.from('x').toString('base64') }] }));
  assert.ok(w.ok && /^APS-/.test(w.ticketNumber), JSON.stringify(w)); assert.strictEqual(F.az.calls.length, n0, 'not forwarded'); assert.deepStrictEqual(made, ['a.png']);
  // tkAttach (signed, from Azure): same Code.gs function and checks
  const ok = F.fwd({ action: 'tkAttach', email: 'teacherb_aps102@avvaiyarpadasalai.org', files: [{ name: 'b.pdf', mimeType: 'application/pdf', base64: Buffer.from('pdf').toString('base64') }] });
  assert.strictEqual(ok.ok, true); assert.deepStrictEqual(ok.result.files.map(f => [f.name, f.mime]), [['b.pdf', 'application/pdf']]);
  const bad = F.fwd({ action: 'tkAttach', email: 'teacherb_aps102@avvaiyarpadasalai.org', files: [{ name: 'x.exe', mimeType: 'application/x-msdownload', base64: 'eA==' }] });
  assert.match(bad.result.error, /not an allowed file type/);
  assert.strictEqual(F.fwd({ action: 'tkAttach', email: 'x@evil.example', files: [] }).ok, false, 'non-APS e-mail refused');
  assert.strictEqual(F.fwd({ action: 'tkAttach', email: 'teacherb_aps102@avvaiyarpadasalai.org', files: [] }, 'c3'.repeat(32)).ok, false, 'bad signature refused');
  const F2 = prep('all');
  assert.strictEqual(F2.fwd({ action: 'tkAttach', email: 'teacherb_aps102@avvaiyarpadasalai.org', files: [] }).ok, false, 'refused when tickets are not owned by Azure');
});
t('r151: Apply Leave owned only by name; leave saves go to Azure; lvAttendance runs the Code.gs attendance step for a student\'s own leave only', () => {
  let F = prep('all,tickets'); let G = F.G;
  assert.ok(G.apsTablesOwned_().indexOf('leave') === -1, 'not owned unless named');
  F = prep('all,leave'); G = F.G;
  assert.ok(G.apsTablesOwned_().indexOf('leave') > -1 && G.apsTablesOwned_().indexOf('tickets') === -1);
  F.az.answer = { value: { ok: true, mailOk: true, message: 'from Azure' } };
  const stu = 'sa0_aps6650@avvaiyarpadasalai.org';
  const v = J(G.submitLeaveRequest(F.tok(stu, 'student'), { startDate: '2026-12-20', endDate: '2026-12-21', reason: 'Trip', requestId: 'RQ1' }));
  assert.strictEqual(v.message, 'from Azure'); assert.strictEqual(F.az.calls.pop().fn, 'submitLeaveRequest');
  const rec = { Leave_ID: 'LV-20261220-RQ1', Role: 'student', User_Email: stu, Leave_Start_Date: '2026-12-20', Leave_End_Date: '2026-12-21', Reason: 'Trip' };
  const seen = []; const real = G.lvApplyToCapturedAttendance_;
  F.env.ctx.lvApplyToCapturedAttendance_ = (r, a) => { seen.push([r.Leave_ID, r.User_Email, a.email, a.role]); return { applied: 2, manualKept: 1, sheets: 1 }; };
  const ok = F.fwd({ action: 'lvAttendance', email: stu, rec, actor: { email: stu, role: 'student' } });
  assert.strictEqual(ok.ok, true, JSON.stringify(ok)); assert.deepStrictEqual(ok.result, { applied: 2, manualKept: 1, sheets: 1 });
  assert.deepStrictEqual(seen, [['LV-20261220-RQ1', stu, stu, 'student']], 'the same Code.gs step, as the student');
  const no = (o, why) => assert.strictEqual(F.fwd(Object.assign({ action: 'lvAttendance', email: stu, rec, actor: {} }, o)).ok, false, why);
  no({ email: 'teacherb_aps102@avvaiyarpadasalai.org' }, 'only the leave\'s own student');
  no({ rec: Object.assign({}, rec, { Role: 'teacher' }) }, 'student leave only');
  no({ rec: Object.assign({}, rec, { Leave_End_Date: '2026-12-19' }) }, 'end before start');
  no({ rec: Object.assign({}, rec, { Leave_ID: 'X1' }) }, 'leave id format');
  no({ email: 'x@evil.example', rec: Object.assign({}, rec, { User_Email: 'x@evil.example' }) }, 'non-APS e-mail');
  assert.strictEqual(seen.length, 1, 'nothing marked for a refused request');
  F.env.ctx.lvApplyToCapturedAttendance_ = real;
  assert.strictEqual(prep('all').fwd({ action: 'lvAttendance', email: stu, rec, actor: {} }).ok, false, 'refused when leave is not owned by Azure');
});
t('r152: School Leave by name, feedback + appreciation settings with "all"; a School Leave mirror clears its cache; AZURE_PRIMARY=redirect sends people to Azure, ?stay=1 / sign-in stay here', () => {
  let F = prep('all'); let G = F.G;
  const owned = G.apsTablesOwned_();
  assert.ok(owned.indexOf('feedback') > -1 && owned.indexOf('appreciationConfig') > -1 && owned.indexOf('schoolLeave') === -1, owned.join(','));
  F = prep('all,schoolLeave'); G = F.G;
  assert.ok(G.apsTablesOwned_().indexOf('schoolLeave') > -1);
  F.az.answer = { value: { leave: { leaveId: 'SL-AZ' } } };
  assert.deepStrictEqual(J(G.saveSchoolLeave(F.tok('admin@aps.org', 'admin'), { title: 'x' })), { leave: { leaveId: 'SL-AZ' } }); assert.strictEqual(F.az.calls.pop().fn, 'saveSchoolLeave');
  const cache = F.env.ctx.CacheService.getScriptCache(); cache.put(G.SL_CACHE_KEY_, '[]', 600);
  const grid = [J(G.SL_HEADER_)];
  assert.strictEqual(F.fwd({ action: 'mirror', sheet: 'APS_SCHOOL_LEAVES', book: 'main', version: 1, mode: 'full', grid: JSON.stringify(grid) }).ok, true);
  assert.strictEqual(cache.get(G.SL_CACHE_KEY_), null, 'School Leave cache cleared by the mirror');
  // ---- cutover ----
  const page = (p) => { const r = G.doGet({ parameter: p || {} }); return r && (r.getContent ? r.getContent() : (r.x || r.html || r.content || '')); };
  F.env.ctx.HtmlService = F.env.ctx.HtmlService || {};
  const H = F.env.ctx.HtmlService; const keepCreate = H.createHtmlOutput;
  H.XFrameOptionsMode = H.XFrameOptionsMode || { ALLOWALL: 'ALLOWALL' };
  H.createHtmlOutput = (html) => ({ html, getContent() { return this.html; }, setTitle() { return this; }, setXFrameOptionsMode() { return this; } });
  assert.strictEqual(G.apsAzurePrimaryPage_({ parameter: {} }), null, 'AZURE_PRIMARY not set: the dashboard opens here, as before');
  F.env.props.AZURE_PRIMARY = 'redirect';
  const html = page({ ticket: 'aps-20261203-0007' });
  assert.ok(html.includes('https://aps-dashboard-ap.azurewebsites.net/?ticket=APS-20261203-0007'), 'to Azure, with the ticket');
  assert.ok(/Use the backup dashboard/.test(html) && /\?stay=1/.test(html), 'backup link');
  assert.strictEqual(G.apsAzurePrimaryPage_({ parameter: { stay: '1' } }), null, '?stay=1 opens the backup here');
  assert.strictEqual(G.apsAzurePrimaryPage_({ parameter: { code: 'x' } }), null, 'a sign-in under way finishes here');
  assert.ok(!page({ ticket: '"><script>alert(1)</script>' }).includes('<script>alert'), 'a bad ticket value is never echoed');
  F.env.props.AZURE_DASHBOARD_URL = 'javascript:alert(1)';
  assert.strictEqual(G.apsAzurePrimaryPage_({ parameter: {} }), null, 'no valid Azure address: never redirect');
  H.createHtmlOutput = keepCreate;
});
t('r154: settings by name only; the grid is the Script Properties (only the setting keys, never a secret); a mirror sets / removes them, appends the audit rows once, refuses an outside change; IDs issued by Azure are known here', () => {
  let F = prep('all'); let G = F.G;
  assert.strictEqual(G.apsTablesOwned_().indexOf('settings'), -1, '"all" does not include the settings');
  F = prep('all,settings'); G = F.G; const props = F.env.props;
  assert.ok(G.apsTablesOwned_().indexOf('settings') > -1);
  props.rosterHiddenStaffVisible_v1 = 'false'; props.SPECIAL_CLASSES_INTRO_TEXT = 'Hello'; props.TICKET_MAIL_REFRESH_TOKEN = 'never-sent'; props['apsStudentNoticeAccepted_v1:s@x.org_about'] = 'accepted';
  // the save hook: owned → Azure runs it
  F.az.answer = { value: { visible: true } };
  assert.deepStrictEqual(J(G.setRosterHiddenStaffVisible(F.tok('admin@aps.org', 'admin'), true)), { visible: true });
  assert.strictEqual(F.az.calls.pop().fn, 'setRosterHiddenStaffVisible'); assert.strictEqual(props.rosterHiddenStaffVisible_v1, 'false', 'not written here (Azure mirrors it)');
  const read = F.fwd({ action: 'mirrorRead', sheet: '__APS_SETTINGS__', book: 'main' });
  const grid = JSON.parse(read.result.grid);
  assert.deepStrictEqual(grid.map((r) => r[0]), ['Key', 'SPECIAL_CLASSES_INTRO_TEXT', 'apsStudentNoticeAccepted_v1:s@x.org_about', 'rosterHiddenStaffVisible_v1'], 'setting keys only, sorted; no secret');
  assert.ok(!JSON.stringify(read).includes('never-sent'));
  assert.strictEqual(grid[1][2], 'LOCAL', 'not set by Azure yet → LOCAL');
  // Azure's grid: one changed, one removed, one added (+ a secret name that must be ignored), with the audit rows
  const next = [grid[0], ['SPECIAL_CLASSES_INTRO_TEXT', 'Welcome', '2026-12-03T10:00:00.000Z', 'admin@aps.org'], grid[2],
    ['TICKET_MAIL_REFRESH_TOKEN', 'stolen', 't', 'x'], ['examAnnouncementSeq_v1', JSON.stringify({ date: '20261203', seq: 2 }), '2026-12-03T10:00:00.000Z', 'admin@aps.org']];
  const am = [['12/03/2026 10:00:00 AM', 'admin@aps.org', 'admin', 'MISSING_GRADING_SETTINGS', '', '', '', '', '', '', 'days: 14 → 21', 'SUCCESS']];
  const m1 = F.fwd({ action: 'mirror', sheet: '__APS_SETTINGS__', book: 'main', version: 1, mode: 'full', baseHash: read.result.hash, grid: enc(next),
    appends: [{ sheet: 'AM_Audit_Log', rows: enc(am) }, { sheet: 'Dashboard_User_Roles', rows: enc([['evil']]) }] });
  assert.strictEqual(m1.ok, true, JSON.stringify(m1));
  assert.strictEqual(props.SPECIAL_CLASSES_INTRO_TEXT, 'Welcome'); assert.strictEqual(props.rosterHiddenStaffVisible_v1, undefined, 'removed');
  assert.strictEqual(props.TICKET_MAIL_REFRESH_TOKEN, 'never-sent', 'a secret is never written by a mirror');
  assert.strictEqual(F.grid('AM_Audit_Log').filter((r) => r[3] === 'MISSING_GRADING_SETTINGS').length, 1, 'audit row appended');
  assert.ok(!F.grid().some((r) => r[0] === 'evil'), 'only the listed logs');
  const cache = F.env.ctx.CacheService.getScriptCache();
  assert.strictEqual(cache.get('examAnnKnown_ANN' + '20261203_0002'), '1', 'Azure-issued ID known here');
  // a retry of the same version: nothing applied twice
  const again = F.fwd({ action: 'mirror', sheet: '__APS_SETTINGS__', book: 'main', version: 1, mode: 'full', grid: enc(next), appends: [{ sheet: 'AM_Audit_Log', rows: enc(am) }] });
  assert.strictEqual(again.result.skipped, true); assert.strictEqual(F.grid('AM_Audit_Log').filter((r) => r[3] === 'MISSING_GRADING_SETTINGS').length, 1, 'not appended twice');
  // status: unchanged since the mirror; then a change made here → changed, and the next mirror is refused (Azure adopts first)
  let st = F.fwd({ action: 'mirrorStatus', sheets: [{ sheet: '__APS_SETTINGS__', book: 'main' }] }).result.sheets.__APS_SETTINGS__;
  assert.deepStrictEqual([st.version, st.changed], [1, false]);
  props.SPECIAL_CLASSES_INTRO_TEXT = 'Changed here';
  st = F.fwd({ action: 'mirrorStatus', sheets: [{ sheet: '__APS_SETTINGS__', book: 'main' }] }).result.sheets.__APS_SETTINGS__;
  assert.strictEqual(st.changed, true);
  const row = JSON.parse(F.fwd({ action: 'mirrorRead', sheet: '__APS_SETTINGS__', book: 'main' }).result.grid).find((r) => r[0] === 'SPECIAL_CLASSES_INTRO_TEXT');
  assert.deepStrictEqual(row.slice(1, 3), ['Changed here', 'LOCAL'], 'changed here → LOCAL (newer than Azure\'s in a merge)');
  const m2 = F.fwd({ action: 'mirror', sheet: '__APS_SETTINGS__', book: 'main', version: 2, mode: 'full', grid: enc(next) });
  assert.strictEqual(m2.result.outsideChange, true); assert.strictEqual(props.SPECIAL_CLASSES_INTRO_TEXT, 'Changed here', 'never overwritten');
  assert.strictEqual(F.fwd({ action: 'mirror', sheet: '__APS_SETTINGS__', book: 'main', version: 3, mode: 'delta', base: 1, rows: '[]', baseHash: st.hash }).result.needFull, true, 'settings: always the whole grid');
});
console.log(pass + '/12 passed');
