// r158 — daily syncs written by Azure: signed actions jobBase / jobApply (real Code.gs + AzureBridge.gs in the Apps Script mock).
const assert = require('assert'); const fs = require('fs'); const vm = require('vm'); const crypto = require('crypto');
const { setup } = require('./coveragefixture');
const J = x => JSON.parse(JSON.stringify(x));
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('ok  ' + n); } catch (e) { console.error('FAIL ' + n + '\n' + (e.stack || e)); process.exitCode = 1; } };
const SECRET = 'b2'.repeat(32);
function prep(jobs) {
  const F = setup(); const G = F.G, ctx = F.env.ctx;
  ctx.ContentService = ctx.ContentService || { MimeType: { JSON: 'json' }, createTextOutput: (x) => ({ x, setMimeType() { return this; }, getContent() { return this.x; } }) };
  ctx.Utilities.getUuid = ctx.Utilities.getUuid || (() => crypto.randomUUID());
  ctx.Utilities.DigestAlgorithm = ctx.Utilities.DigestAlgorithm || { SHA_256: 'sha256' };
  ctx.Utilities.Charset = ctx.Utilities.Charset || { UTF_8: 'utf8' };
  ctx.Utilities.computeDigest = ctx.Utilities.computeDigest || ((alg, s) => Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)));
  for (const f of ['PortalBridge.gs', 'AzureBridge.gs']) vm.runInContext(fs.readFileSync(__dirname + '/../' + f, 'utf8'), ctx, { filename: f });
  F.env.props.AZURE_BRIDGE_SECRET = SECRET; F.env.props.AZURE_DASHBOARD_URL = 'https://aps-dashboard-ap.azurewebsites.net';
  if (jobs) F.env.props.APS_JOBS_ON_AZURE = jobs;
  const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses'));
  P.clearContents = P.clearContents || function () { this.data = []; return this; };
  P.getMaxRows = P.getMaxRows || function () { return Math.max(1000, this.data.length); };
  P.insertRowsAfter = P.insertRowsAfter || function () { return this; };
  F.fwd = (payload) => { const p = JSON.stringify(Object.assign({ v: 1 }, payload)), ts = String(Date.now()), nonce = crypto.randomUUID();
    return JSON.parse(G.doPost({ postData: { contents: JSON.stringify({ azure: 1, p, ts, nonce, sig: crypto.createHmac('sha256', SECRET).update(ts + '.' + nonce + '.' + p).digest('hex') }) } }).getContent()); };
  F.grid = (n) => J(F.env.wb.getSheetByName(n).getDataRange().getValues());
  return F;
}
const enc = (g) => JSON.stringify(g, function (k, v) { return this[k] instanceof Date ? { $d: this[k].toISOString() } : v; });

t('only jobs listed in APS_JOBS_ON_AZURE and known here; fingerprints only (no data)', () => {
  let F = prep('');
  assert.strictEqual(F.fwd({ action: 'jobBase', handler: 'apsDailyForceSync' }).code, 'NOT_ON_AZURE');
  F = prep('apsDailyForceSync,classroomRosterAutoSync,apsDailyMeetLinkAutoMap');
  assert.strictEqual(F.fwd({ action: 'jobBase', handler: 'syncAttendanceForAllCourses' }).code, 'BAD_REQUEST');
  const b = F.fwd({ action: 'jobBase', handler: 'apsDailyForceSync' });
  assert.strictEqual(b.ok, true); assert.deepStrictEqual(Object.keys(b.result.sheets), ['Courses', 'Class_Access_Map', 'Class_Access_Audit']);
  assert.ok(/^[0-9a-f]{64}$/.test(b.result.sheets.Courses.hash) && b.result.sheets.Courses.exists === true);
  assert.ok(!JSON.stringify(b).includes('@'), 'no data in the answer');
});
t('apply: written when nothing changed since the fingerprint; only the listed settings; caches refreshed', () => {
  const F = prep('apsDailyForceSync');
  const base = F.fwd({ action: 'jobBase', handler: 'apsDailyForceSync' }).result.sheets;
  const g = F.grid('Courses'); g[1][1] = 'Renamed class by Azure';
  const a = F.fwd({ action: 'jobApply', handler: 'apsDailyForceSync', runId: 'r1', sheets: [{ book: 'main', name: 'Courses', baseHash: base.Courses.hash, grid: enc(g) }], props: { lastSync: '2026-12-05T22:00:00.000Z', lastSyncError: null } });
  assert.strictEqual(a.ok, true, JSON.stringify(a)); assert.deepStrictEqual(a.result.applied, ['Courses']);
  assert.strictEqual(F.grid('Courses')[1][1], 'Renamed class by Azure'); assert.strictEqual(F.env.props.lastSync, '2026-12-05T22:00:00.000Z'); assert.ok(!('lastSyncError' in F.env.props));
});
t('apply refused: a sheet changed since the fingerprint (stale, nothing written); a sheet or setting not in the job\'s list', () => {
  const F = prep('apsDailyForceSync,apsDailyMeetLinkAutoMap');
  const base = F.fwd({ action: 'jobBase', handler: 'apsDailyForceSync' }).result.sheets;
  const before = F.grid('Courses');
  F.env.wb.getSheetByName('Courses').getRange(2, 11).setValue(true); // the live status changed meanwhile
  const g = J(before); g[1][1] = 'Azure version';
  const a = F.fwd({ action: 'jobApply', handler: 'apsDailyForceSync', runId: 'r2', sheets: [{ book: 'main', name: 'Courses', baseHash: base.Courses.hash, grid: enc(g) }], props: { lastSync: 'x' } });
  assert.deepStrictEqual(a.result.stale, ['Courses']); assert.notStrictEqual(F.grid('Courses')[1][1], 'Azure version'); assert.notStrictEqual(F.env.props.lastSync, 'x');
  assert.strictEqual(F.fwd({ action: 'jobApply', handler: 'apsDailyForceSync', sheets: [{ book: 'main', name: 'Dashboard_User_Roles', baseHash: '', grid: '[]' }], props: {} }).code, 'BAD_REQUEST');
  assert.strictEqual(F.fwd({ action: 'jobApply', handler: 'apsDailyForceSync', sheets: [], props: { AZURE_BRIDGE_SECRET: 'x' } }).code, 'BAD_REQUEST');
  assert.strictEqual(F.fwd({ action: 'jobApply', handler: 'apsDailyMeetLinkAutoMap', sheets: [], props: { APS_MEET_AUTOMAP_NOTFOUND: '{}' } }).ok, true);
});
console.log('ALL ' + pass + ' AZURE JOB WRITE TESTS PASSED');
