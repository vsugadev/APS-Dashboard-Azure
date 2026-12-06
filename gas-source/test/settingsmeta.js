// r159 — APS_SETTINGS_META moved from Script Properties to the second store, packed and lossless. node test/settingsmeta.js
const assert = require('assert'); const fs = require('fs'); const vm = require('vm'); const crypto = require('crypto');
const { setup } = require('./coveragefixture');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('ok  ' + n); } catch (e) { console.error('FAIL ' + n + '\n' + (e.stack || e)); process.exitCode = 1; } };
const SECRET = 'b2'.repeat(32);
function prep() {
  const F = setup(); const ctx = F.env.ctx;
  ctx.ContentService = ctx.ContentService || { MimeType: { JSON: 'json' }, createTextOutput: (x) => ({ x, setMimeType() { return this; }, getContent() { return this.x; } }) };
  ctx.Utilities.getUuid = ctx.Utilities.getUuid || (() => crypto.randomUUID());
  ctx.Utilities.DigestAlgorithm = ctx.Utilities.DigestAlgorithm || { SHA_256: 'sha256' };
  ctx.Utilities.Charset = ctx.Utilities.Charset || { UTF_8: 'utf8' };
  ctx.Utilities.computeDigest = ctx.Utilities.computeDigest || ((alg, s) => Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b)));
  for (const f of ['PortalBridge.gs', 'AzureBridge.gs']) vm.runInContext(fs.readFileSync(__dirname + '/../' + f, 'utf8'), ctx, { filename: f });
  Object.assign(F.env.props, { AZURE_BRIDGE_SECRET: SECRET, AZURE_DASHBOARD_URL: 'https://aps-dashboard-ap.azurewebsites.net', TABLES_OWNER: 'all,settings' });
  F.fwd = (payload) => { const p = JSON.stringify(Object.assign({ v: 1 }, payload)), ts = String(Date.now()), nonce = crypto.randomUUID();
    return JSON.parse(F.G.doPost({ postData: { contents: JSON.stringify({ azure: 1, p, ts, nonce, sig: crypto.createHmac('sha256', SECRET).update(ts + '.' + nonce + '.' + p).digest('hex') }) } }).getContent()); };
  return F;
}
const user = (F) => F.env.userProps || F.env.ctx.PropertiesService.getUserProperties().getProperties();

t('a legacy APS_SETTINGS_META (1,500 student notices) moves to the second store: the grid and its fingerprint are unchanged; ~half the size; Script Properties freed', () => {
  const F = prep(), G = F.G, props = F.env.props, meta = {};
  for (let i = 0; i < 1500; i++) {
    const e = 'student' + i + '_aps' + (1000 + i) + '@avvaiyarpadasalai.org', k = 'apsStudentNoticeAccepted_v1:' + e + '_about';
    props[k] = 'accepted'; meta[k] = [new Date(Date.UTC(2026, 10, 1) + i * 60000).toISOString(), e, G.apsSetFp_('accepted')];
  }
  const odd = 'apsStudentNoticeAccepted_v1:x_aps9@avvaiyarpadasalai.org_rules';
  props[odd] = 'accepted'; meta[odd] = ['12/03/2026 10:00 AM', 'admin@aps.org', G.apsSetFp_('accepted')]; // not an ISO time, saved by someone else
  props.SPECIAL_CLASSES_INTRO_TEXT = 'Welcome'; meta.SPECIAL_CLASSES_INTRO_TEXT = ['2026-12-03T10:00:00.000Z', 'admin@aps.org', G.apsSetFp_('Welcome')];
  props.APS_SETTINGS_META = JSON.stringify(meta);
  const before = JSON.stringify(G.apsSetGrid_()); // first read moves it
  assert.strictEqual(props.APS_SETTINGS_META, undefined, 'gone from Script Properties');
  const packed = F.env.ctx.PropertiesService.getUserProperties().getProperty('APS_SETTINGS_META');
  assert.ok(packed && packed.length < JSON.stringify(meta).length * 0.6, 'packed: ' + packed.length + ' vs ' + JSON.stringify(meta).length);
  const after = JSON.stringify(G.apsSetGrid_());
  assert.strictEqual(after, before, 'exactly the same grid (so the mirror fingerprint does not change)');
  const rows = JSON.parse(after);
  assert.ok(!rows.some((r) => r[2] === 'LOCAL'), 'nothing became LOCAL');
  assert.deepStrictEqual(rows.find((r) => r[0] === odd).slice(2), ['12/03/2026 10:00 AM', 'admin@aps.org'], 'odd times and other savers kept as they were');
  assert.deepStrictEqual(rows.find((r) => r[0] === 'apsStudentNoticeAccepted_v1:student7_aps1007@avvaiyarpadasalai.org_about').slice(2), [new Date(Date.UTC(2026, 10, 1) + 7 * 60000).toISOString(), 'student7_aps1007@avvaiyarpadasalai.org']);
});

t('a mirror from Azure writes the bookkeeping to the second store only; ONE_TIME_moveSettingsMeta reports sizes (no values)', () => {
  const F = prep(), props = F.env.props;
  props.SPECIAL_CLASSES_INTRO_TEXT = 'Hello';
  const read = F.fwd({ action: 'mirrorRead', sheet: '__APS_SETTINGS__', book: 'main' });
  const grid = JSON.parse(read.result.grid);
  const next = [grid[0], ['SPECIAL_CLASSES_INTRO_TEXT', 'Welcome', '2026-12-06T10:00:00.000Z', 'admin@aps.org'], ['apsStudentNoticeAccepted_v1:s_aps1@avvaiyarpadasalai.org_about', 'accepted', '2026-12-06T10:01:00.000Z', 's_aps1@avvaiyarpadasalai.org']];
  const enc = (g) => JSON.stringify(g);
  const m = F.fwd({ action: 'mirror', sheet: '__APS_SETTINGS__', book: 'main', version: 1, mode: 'full', baseHash: read.result.hash, grid: enc(next) });
  assert.strictEqual(m.ok, true, JSON.stringify(m));
  assert.strictEqual(props.APS_SETTINGS_META, undefined, 'never written to Script Properties again');
  const st = F.fwd({ action: 'mirrorStatus', sheets: [{ sheet: '__APS_SETTINGS__', book: 'main' }] }).result.sheets.__APS_SETTINGS__;
  assert.strictEqual(st.changed, false, 'unchanged since the mirror (the bookkeeping is read back correctly)');
  const g2 = JSON.parse(F.fwd({ action: 'mirrorRead', sheet: '__APS_SETTINGS__', book: 'main' }).result.grid);
  assert.deepStrictEqual(g2.slice(1).map((r) => r.slice(0, 4)), next.slice(1).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const r = F.G.ONE_TIME_moveSettingsMeta();
  assert.strictEqual(r.entries, 2); assert.strictEqual(r.removedKb, 0);
});
console.log(pass + '/2 passed');
