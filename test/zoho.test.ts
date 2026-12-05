/** v0.42.0 (Apps Script r157) — Zoho CRM called by Azure with its Key Vault credentials (ZOHO_VIA_AZURE=on in Apps Script). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { checkZohoRequest, ZohoProxy, scrub } from '../src/zoho/zohoProxy';
import { handleReverse, NonceBook, signReverse } from '../src/api/bridge';
import { testContext, testConfig } from './helpers';

const CREDS = { clientId: '1000.CLIENTID12345', clientSecret: 'secret-abcdef-123456', refreshToken: '1000.refresh-token-xyz-987', accountsUrl: 'https://accounts.zoho.com', apiDomain: 'https://www.zohoapis.com' };
const ID = '4876876000000123456';

test('only the requests the Zoho CRM Sync screens make: reads, and updates of existing records (≤ 100)', () => {
  const ok = (m: string, p: string, b: unknown = null) => { const r = checkZohoRequest({ method: m, path: p, payload: b }); assert.ok(typeof r !== 'string', m + ' ' + p + ' → ' + r); };
  const no = (m: string, p: string, b: unknown = null) => assert.equal(typeof checkZohoRequest({ method: m, path: p, payload: b }), 'string', m + ' ' + p);
  ok('get', '/settings/modules'); ok('get', '/settings/fields?module=Student_Contacts');
  ok('get', '/Student_Contacts?fields=Student_APS_Email_Address,Grade&per_page=200&page_token=abc'); ok('get', '/Student_Contacts?fields=Grade&ids=' + ID + ',' + ID);
  ok('get', '/Student_Contacts/search?criteria=' + encodeURIComponent('(Student_APS_Email_Address:equals:a@b.org)')); ok('GET', '/Student_Contacts/search?email=a%40b.org');
  ok('put', '/Student_Contacts', { data: [{ id: ID, Grade: 'Nilai 3' }] });
  no('post', '/Student_Contacts', { data: [{ Grade: 'x' }] }); no('delete', '/Student_Contacts?ids=' + ID); no('patch', '/Student_Contacts');
  no('put', '/Student_Contacts', { data: [{ Grade: 'no id = a create' }] }); no('put', '/Student_Contacts', { data: Array.from({ length: 101 }, () => ({ id: ID })) });
  no('put', '/settings/fields', { data: [{ id: ID }] }); no('get', '/users'); no('get', '/org'); no('get', '/coql'); no('get', '/settings/profiles');
  no('get', '/Student_Contacts/' + ID + '/Notes'); no('get', '/../oauth'); no('get', 'https://evil.example/x'); no('get', '/A B');
});

test('Zoho client on Azure: one sign-in, token reused, one refresh after a 401; the CRM v3 address Code.gs uses; secrets never in an answer', async () => {
  const seen: { url: string; init: any }[] = []; let tokens = 0, expireOnce = true;
  const f = (async (url: string, init: any) => {
    seen.push({ url, init });
    if (url.endsWith('/oauth/v2/token')) { tokens++; return new Response(JSON.stringify({ access_token: 'AT-' + tokens, expires_in: 3600 }), { status: 200 }); }
    if (expireOnce && init.headers.Authorization === 'Zoho-oauthtoken AT-1') { expireOnce = false; return new Response(JSON.stringify({ code: 'INVALID_TOKEN' }), { status: 401 }); }
    return new Response(JSON.stringify({ data: [{ id: ID }], echo: 'refresh_token=' + CREDS.refreshToken + ' Zoho-oauthtoken AT-2' }), { status: 200 });
  }) as unknown as typeof fetch;
  const z = new ZohoProxy(CREDS, f);
  assert.equal(z.configured(), true); assert.ok(!z.describe().includes('secret'));
  const a = await z.request('get', '/settings/modules', null);
  assert.equal(a.code, 200); assert.equal(tokens, 2, 'refreshed once after the 401');
  assert.equal(seen.filter((s) => !s.url.endsWith('/token')).at(-1)!.url, 'https://www.zohoapis.com/crm/v3/settings/modules');
  assert.ok(!a.text.includes(CREDS.refreshToken) && !a.text.includes('AT-2'), a.text);
  await z.request('put', '/Student_Contacts', { data: [{ id: ID, Grade: 'Nilai 2' }] });
  assert.equal(tokens, 2, 'token reused'); assert.equal(seen.at(-1)!.init.method, 'PUT'); assert.equal(JSON.parse(seen.at(-1)!.init.body).data[0].id, ID);
  // sign-in refused → a clear message without any secret
  const bad = new ZohoProxy(CREDS, (async () => new Response(JSON.stringify({ error: 'invalid_code ' + CREDS.clientSecret }), { status: 400 })) as unknown as typeof fetch);
  await assert.rejects(bad.request('get', '/settings/modules', null), (e: Error) => /Zoho sign-in failed on Azure/.test(e.message) && !e.message.includes(CREDS.clientSecret));
  assert.equal(new ZohoProxy({ ...CREDS, apiDomain: 'https://evil.example' }).configured(), false, 'data-centre allow-list');
  assert.equal(scrub('client_secret=' + CREDS.clientSecret, CREDS), 'client_secret=***');
});

test('reverse action zohoFetch: signed requests only; refused without Azure credentials or for a request Code.gs never makes; the Zoho answer passed back', async () => {
  const S = 'k'.repeat(64);
  const mk = (p: any) => { const ps = JSON.stringify(p), ts = String(Date.now()), nonce = crypto.randomUUID(); return { gas: 1, p: ps, ts, nonce, sig: signReverse(S, ts, nonce, ps) }; };
  const off = testContext({ cfg: testConfig({ appsScriptBridgeSecret: S }) });
  assert.equal((await handleReverse(off, new NonceBook(), mk({ action: 'zohoFetch', v: 1, method: 'get', path: '/settings/modules' }))).body.code, 'NOT_CONFIGURED');
  const ctx = testContext({ cfg: testConfig({ appsScriptBridgeSecret: S, zohoClientId: CREDS.clientId, zohoClientSecret: CREDS.clientSecret, zohoRefreshToken: CREDS.refreshToken } as any) });
  const bad = await handleReverse(ctx, new NonceBook(), mk({ action: 'zohoFetch', v: 1, method: 'post', path: '/Student_Contacts', payload: { data: [{}] } }));
  assert.equal(bad.body.code, 'BAD_REQUEST'); assert.match(String(bad.why), /method not allowed/);
  const forged = mk({ action: 'zohoFetch', v: 1, method: 'get', path: '/settings/modules' }); forged.sig = signReverse('x'.repeat(64), forged.ts, forged.nonce, forged.p);
  assert.equal((await handleReverse(ctx, new NonceBook(), forged)).body.code, 'BAD_SIGNATURE');
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => (String(url).endsWith('/oauth/v2/token') ? new Response(JSON.stringify({ access_token: 'AT-9', expires_in: 3600 }), { status: 200 })
    : new Response(JSON.stringify({ modules: [{ api_name: 'Student_Contacts' }] }), { status: 200 }))) as any;
  try {
    const r: any = await handleReverse(ctx, new NonceBook(), mk({ action: 'zohoFetch', v: 1, method: 'get', path: '/settings/modules' }));
    assert.equal(r.body.ok, true); assert.equal(r.body.result.code, 200); assert.equal(r.body.result.body.modules[0].api_name, 'Student_Contacts');
    assert.ok(!JSON.stringify(r.body).includes(CREDS.clientSecret) && !JSON.stringify(r.body).includes('AT-9'));
  } finally { globalThis.fetch = real; }
});
