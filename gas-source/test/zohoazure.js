// r157: Zoho CRM Sync with ZOHO_VIA_AZURE=on — every Zoho request goes to Azure (azureZohoFetch_), none from here; no secret needed here.
const assert = require('assert');
const { setup } = require('./coveragefixture');
const { install } = require('./zohomock');
const J = x => JSON.parse(JSON.stringify(x));
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('ok  ' + n); } catch (e) { console.error('FAIL ' + n + '\n' + (e.stack || e)); process.exitCode = 1; } };
function prep() {
  const F = setup(); const Z = install(F.env, {}); F.A = F.tok2.admin;
  const props = F.env.ctx.PropertiesService.getScriptProperties();
  // what Azure does: the same Zoho CRM v3 request with ITS token (the emulator accepts any issued-token shape); the answer shape of zhFetch_
  const A = { calls: [] };
  F.env.ctx.azureZohoFetch_ = function (method, path, payload) {
    A.calls.push({ method, path, payload });
    const r = F.env.ctx.UrlFetchApp.fetch('https://www.zohoapis.com/crm/v3' + path, { method, muteHttpExceptions: true, headers: { Authorization: 'Zoho-oauthtoken AT-99-SECRETTOKEN' },
      contentType: payload ? 'application/json' : undefined, payload: payload ? JSON.stringify(payload) : undefined });
    const text = r.getContentText(); let body = null; try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
    return { code: r.getResponseCode(), body, text: text.slice(0, 300) };
  };
  return { F, Z, G: F.G, props, A };
}
function seed(G, Z, A) { const L = J(G.loadZohoSyncStudents(A)).rows.filter(r => !r.multiple); L.forEach((r, i) => Z.records.push({ id: 'Z' + i, Student_APS_Email_Address: r.email, Grade: 'Nilai 1' })); return L; }

t('ZOHO_VIA_AZURE=on: connected without any Zoho secret here; check, preview and sync work; every request went through Azure; no token asked from here', () => {
  const { F, Z, G, props, A } = prep();
  ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_REFRESH_TOKEN'].forEach(k => props.deleteProperty(k));
  assert.strictEqual(J(G.getZohoSyncStatus(F.A)).configured, false, 'off + no secrets → not connected');
  props.setProperty('ZOHO_VIA_AZURE', 'on');
  assert.strictEqual(J(G.getZohoSyncStatus(F.A)).configured, true);
  const c = J(G.checkZohoConnection(F.A)); assert.strictEqual(c.ok, true, JSON.stringify(c));
  const L = seed(G, Z, F.A);
  const P = J(G.previewZohoStudentSync(F.A)); assert.ok(P.rows.length > 0); assert.strictEqual(Z.calls.put, 0);
  const S = J(G.runZohoStudentSync(F.A, { all: true, confirmed: true, requestId: 'az-1' }));
  assert.ok(S.summary.updated > 0); assert.strictEqual(Z.records.find(r => r.id === 'Z0').Grade, L[0].grade);
  assert.strictEqual(Z.calls.token, 0, 'no Zoho sign-in from this project');
  assert.ok(A.calls.length > 3 && A.calls.every(x => x.method === 'get' || x.method === 'put'), 'reads and updates only, all through Azure');
  assert.ok(A.calls.filter(x => x.method === 'put').every(x => x.payload.data.every(d => d.id)), 'updates of existing records only');
  assert.ok(Z.requests.every(r => !/Zoho-oauthtoken AT-\d+-SECRETTOKEN/.test(String(r.headers.Authorization)) || /AT-99-/.test(r.headers.Authorization)), 'only Azure\'s token was used');
});
t('ZOHO_VIA_AZURE=on but Azure cannot be reached → a clear message, nothing written; off → calls Zoho from here as before', () => {
  const { F, Z, G, props } = prep();
  props.setProperty('ZOHO_VIA_AZURE', 'on');
  F.env.ctx.azureZohoFetch_ = function () { throw new Error('Zoho could not be reached through the Azure dashboard (ZOHO_VIA_AZURE=on). Check that Azure is running and its ZOHO_* app settings are set, or remove ZOHO_VIA_AZURE to call Zoho from here.'); };
  const c = J(G.checkZohoConnection(F.A)); assert.strictEqual(c.ok, false); assert.match(c.error, /through the Azure dashboard/);
  assert.strictEqual(Z.calls.put, 0);
  props.deleteProperty('ZOHO_VIA_AZURE');
  assert.strictEqual(J(G.checkZohoConnection(F.A)).ok, true); assert.ok(Z.calls.token >= 1, 'r70 path: token from this project');
});
console.log('ALL ' + pass + ' ZOHO VIA AZURE TESTS PASSED');
