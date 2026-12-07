/** v0.51.0 — Avvaiyarpadasalai branded error pages, GlobalErrorHandler, client error log, official logo route. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderErrorPage, ERRORS, errorRef, kindForStatus, sanitizeForLog, type ErrorKind } from '../src/web/errorPage';
import { BrandLogo } from '../src/web/brand';
import { createApp } from '../src/server';
import { testContext } from './helpers';

const KINDS = Object.keys(ERRORS) as ErrorKind[];

test('every error page: logo + APS Dashboard name, code, English + Tamil heading, reference ID, time, recovery buttons; nothing internal', () => {
  assert.deepEqual(KINDS.sort(), ['400', '401', '403', '404', '408', '429', '500', '502', '503', '504', 'network', 'unexpected'].sort());
  for (const k of KINDS) {
    const h = renderErrorPage(k, { ref: 'APS-ERR-20261207-ABCDEF12', at: new Date('2026-12-07T20:00:00Z'), supportEmail: 'info@avvaiyarpadasalai.org' });
    assert.match(h, /<img src="\/brand\/aps-logo" alt="Avvaiyarpadasalai logo"/, k + ' logo'); assert.match(h, /APS Dashboard/);
    assert.match(h, /APS-ERR-20261207-ABCDEF12/); assert.match(h, /Dec 7, 2026, 3:00 PM ET/);
    assert.match(h, /lang="ta">[஀-௿]/, k + ' Tamil'); assert.match(h, /Back to Dashboard/);
    assert.equal(/Try again/.test(h), ERRORS[k].retry); assert.equal(/>Sign in</.test(h), ERRORS[k].signIn);
    assert.match(h, /mailto:info@avvaiyarpadasalai\.org/);
    assert.ok(!/stack|Exception|at Object\.|node_modules/i.test(h));
  }
  assert.ok(renderErrorPage('401').includes('>Sign in<')); assert.ok(!renderErrorPage('404').includes('Try again'));
  assert.ok(!renderErrorPage('500', { supportEmail: 'x"><script>' }).includes('<script>'), 'support e-mail checked');
  assert.match(errorRef(new Date('2026-12-07T01:00:00Z')), /^APS-ERR-20261207-[0-9A-F]{8}$/); assert.notEqual(errorRef(), errorRef());
  assert.deepEqual([kindForStatus(404), kindForStatus(413), kindForStatus(507), kindForStatus(200)], ['404', '400', '500', 'unexpected']);
});

test('log lines are sanitized: tokens, secrets, long keys, e-mails', () => {
  const s = sanitizeForLog('token=abc.def secret=xyz Bearer eyJhbGciOiJIUzI1NiJ9.payload abcdefghijklmnopqrstuvwxyz0123456789ABCD meena_aps5555@avvaiyarpadasalai.org\nnext');
  assert.ok(!/abc\.def|xyz|eyJhbGci|abcdefghijklmnopqrstuvwxyz0123456789|meena_aps5555/.test(s), s); assert.ok(!s.includes('\n')); assert.match(s, /me•••@avvaiyarpadasalai\.org/);
});

test('official logo: a file placed in public/brand wins; else the official website logo, fetched once and kept; non-images refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-'));
  let calls = 0; const fake: any = async () => { calls++; return { ok: true, headers: new Map([['content-type', 'image/jpeg']]), arrayBuffer: async () => new Uint8Array([0xff, 0xd8, 1, 2]).buffer }; };
  const b = new BrandLogo(dir, 'https://www.avvaiyarpadasalai.org/media/aps-logo.jpg', fake);
  const a = await b.get(); assert.equal(a!.type, 'image/jpeg'); assert.equal(a!.body.length, 4); await b.get(); assert.equal(calls, 1, 'kept in memory');
  fs.mkdirSync(path.join(dir, 'brand')); fs.writeFileSync(path.join(dir, 'brand', 'aps-logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  assert.equal((await b.get())!.type, 'image/png', 'the approved local file');
  const html: any = async () => ({ ok: true, headers: new Map([['content-type', 'text/html']]), arrayBuffer: async () => new ArrayBuffer(3) });
  assert.equal(await new BrandLogo(path.join(dir, 'none'), 'https://x/logo', html).get(), null);
  assert.equal(await new BrandLogo(path.join(dir, 'none'), 'http://insecure/logo', fake).get(), null);
});

test('server: branded 404 for pages, JSON 404 for the API, /error/<code> previews with the real status, bad JSON keeps its old answer, client errors logged sanitized + rate-limited', async () => {
  const app = createApp(testContext(), null); const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const warn = console.warn, err = console.error; const logs: string[] = []; console.warn = (m: string) => logs.push(m); console.error = (m: string) => logs.push(m);
  try {
    const base = 'http://127.0.0.1:' + (srv.address() as any).port;
    let r = await fetch(base + '/no-such-page', { headers: { accept: 'text/html' } }); assert.equal(r.status, 404); const h = await r.text();
    assert.match(h, /Page not found/); assert.match(h, /APS-ERR-\d{8}-[0-9A-F]{8}/); assert.match(h, /\/brand\/aps-logo/);
    r = await fetch(base + '/api/nothing'); assert.equal(r.status, 404); assert.deepEqual(await r.json(), { err: 'Not found.' });
    for (const k of ['503', '401', 'network']) { r = await fetch(base + '/error/' + k); assert.equal(r.status, ERRORS[k as ErrorKind].status || 200); assert.match(await r.text(), new RegExp(ERRORS[k as ErrorKind].title)); }
    r = await fetch(base + '/api/run/getCurrentUser', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad json' });
    assert.equal(r.status, 400); assert.deepEqual(await r.json(), { err: 'Bad request.' }, 'same answer as before');
    assert.ok(logs.some((l) => /^\[Error\] ref=APS-ERR-\d{8}-[0-9A-F]{8} status=400 POST \/api\/run\/getCurrentUser/.test(l)), logs.join('\n'));
    r = await fetch(base + '/api/client-error', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ref: 'APS-ERR-20261207-ABCDEF12', kind: 'server', status: 500, fn: 'saveX<script>', message: 'token=SECRET123 failed for meena_aps5555@avvaiyarpadasalai.org', page: '/' }) });
    assert.equal(r.status, 204);
    const line = logs.find((l) => l.startsWith('[ClientError]'))!; assert.match(line, /ref=APS-ERR-20261207-ABCDEF12 kind=server status=500 call=saveXscript/);
    assert.ok(!/SECRET123|meena_aps5555|<script>/.test(line), line);
    let last = 0; for (let i = 0; i < 31; i++) last = (await fetch(base + '/api/client-error', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status;
    assert.equal(last, 429, 'at most 30 a minute');
    r = await fetch(base + '/healthz'); assert.equal(r.status, 200, 'normal routes untouched');
  } finally { console.warn = warn; console.error = err; srv.close(); }
});

test('dashboard: aps-errors.js only with ERROR_NOTICES=on, once, after the shim; the static Azure pages exist and are branded', async () => {
  const { DashboardPage } = await import('../src/web/render');
  const { loadConfig } = await import('../src/config');
  const base = { PUBLIC_BASE_URL: 'https://x', NODE_ENV: 'production' } as NodeJS.ProcessEnv;
  assert.equal(loadConfig(base).errorNotices, false); assert.equal(loadConfig({ ...base, ERROR_NOTICES: 'on' }).errorNotices, true);
  assert.equal(loadConfig({ ...base, SUPPORT_EMAIL: 'bad' }).supportEmail, ''); assert.equal(loadConfig({ ...base, SUPPORT_URL: 'http://x' }).supportUrl, '');
  const page = new DashboardPage(path.join(__dirname, '..', '..', 'public', 'Dashboard.html'));
  const v = { authUrl: 'https://a', token: null, user: null, error: null };
  assert.ok(!page.render(v).includes('aps-errors.js'));
  const on = page.render({ ...v, errors: true }); assert.equal(on.split('aps-errors.js').length - 1, 1); assert.ok(on.indexOf('aps-gas-shim.js') < on.indexOf('aps-errors.js'));
  const js = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'aps-errors.js'), 'utf8');
  assert.ok(/callFailed/.test(js) && /\/api\/client-error/.test(js) && !/innerHTML/.test(js), 'text only, never HTML');
  for (const c of ['403', '502', '503']) {
    const f = fs.readFileSync(path.join(__dirname, '..', '..', 'infra', 'error-pages', c + '.html'), 'utf8');
    assert.match(f, /https:\/\/www\.avvaiyarpadasalai\.org\/media\/aps-logo\.jpg/); assert.match(f, /aps-dashboard-ap\.azurewebsites\.net/); assert.match(f, /APS-ERR-AZURE-/);
  }
});
