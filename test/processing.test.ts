/** v0.50.0 — Global Processing Service (public/aps-processing.js): one service, thresholds, concurrency, clean-up, job tracking; shim + page wiring. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const PUB = path.join(__dirname, '..', '..', 'public');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const P = require(path.join(PUB, 'aps-processing.js'));

/** A fake clock with real "one timer" bookkeeping, so the tests can count timers. */
function clock() {
  let t = 1_000_000, seq = 0; const timers = new Map<number, { at: number; f: () => void }>();
  return {
    now: () => t, timers,
    setTimeout: (f: () => void, ms: number) => { const id = ++seq; timers.set(id, { at: t + ms, f }); return id; },
    clearTimeout: (id: number) => { timers.delete(id); },
    advance(ms: number) { const end = t + ms; for (;;) { const due = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!due) break; t = due[1].at; timers.delete(due[0]); due[1].f(); } t = end; },
  };
}
function service() {
  const c = clock(); const s = new P.GlobalProcessingService({ now: c.now, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout });
  const shots: any[] = []; s.subscribe((x: any) => shots.push(x)); return { c, s, shots, last: () => shots[shots.length - 1] };
}

test('threshold: nothing for 5 s, then the overlay; it hides when the operation ends; exactly one timer at a time', () => {
  const { c, s, last } = service();
  const id = s.startOperation({ label: 'Report' });
  assert.equal(last().visible, false); assert.equal(c.timers.size, 1);
  c.advance(4999); assert.equal(last().visible, false);
  c.advance(1); assert.equal(last().visible, true); assert.equal(last().label, 'Report');
  c.advance(3000); assert.equal(last().elapsedMs, 8000, 'elapsed since the operation started'); assert.ok(c.timers.size <= 1, 'never more than one timer');
  assert.equal(s.endOperation(id, 'done'), true); assert.equal(last().visible, false); assert.equal(c.timers.size, 0, 'timers cleaned up');
  assert.equal(s.endOperation(id, 'done'), false, 'ending twice is harmless');
});

test('a short operation never shows the overlay; per-operation thresholds', () => {
  const { c, s, shots } = service();
  const a = s.startOperation({ label: 'quick' }); c.advance(800); s.endOperation(a, 'done'); c.advance(10_000);
  assert.ok(shots.every((x) => !x.visible));
  s.configure({ thresholds: { generateAppreciationCertificate: 2000 } });
  s.noteGesture(); const b = s.fromCall('generateAppreciationCertificate'); c.advance(2000);
  assert.equal(shots[shots.length - 1].visible, true); assert.match(shots[shots.length - 1].label, /^Generate appreciation certificate$/);
  s.endOperation(b, 'done');
});

test('concurrent operations: A ends but B and C keep the overlay; it hides only when all have ended (done / failed / cancelled)', () => {
  const { c, s, last } = service();
  const A = s.startOperation({ label: 'Report generation' }), B = s.startOperation({ label: 'Data import' }), C = s.startOperation({ label: 'Dashboard refresh' });
  c.advance(6000); assert.equal(last().count, 3);
  s.endOperation(A, 'done'); assert.equal(last().visible, true); assert.equal(last().count, 2);
  s.endOperation(C, 'failed'); assert.equal(last().visible, true);
  s.endOperation(B, 'cancelled'); assert.equal(last().visible, false); assert.equal(s.state.size(), 0);
});

test('progress: real % when every visible operation reports it, else indeterminate (null); detail text kept short', () => {
  const { c, s, last } = service();
  const a = s.startOperation({ label: 'Import' }); c.advance(5000);
  assert.equal(last().progress, null);
  s.updateProgress(a, 40, 'row 400 of 1000'); assert.equal(last().progress, 40); assert.equal(last().detail, 'row 400 of 1000');
  s.updateProgress(a, 140); assert.equal(last().progress, 100);
  const b = s.startOperation({ label: 'Other' }); c.advance(5000); assert.equal(last().progress, null, 'one without progress → indeterminate');
  s.endOperation(a); s.endOperation(b);
});

test('timeout: an operation still open after 10 min is closed, so the overlay can never stay on; "Continue in background" hides it for now', () => {
  const { c, s, last } = service();
  s.startOperation({ label: 'Stuck' }); c.advance(60_000); assert.equal(last().slow, true, 'taking longer than usual');
  c.advance(10 * 60_000); assert.equal(last().visible, false); assert.equal(s.state.size(), 0); assert.equal(c.timers.size, 0);
  const b = s.startOperation({ label: 'Long save' }); c.advance(6000); assert.equal(last().visible, true);
  s.dismissVisible(); assert.equal(last().visible, false); assert.equal(s.state.size(), 1, 'still tracked — the request keeps running');
  const d = s.startOperation({ label: 'Next' }); c.advance(6000); assert.equal(last().visible, true, 'a later operation shows it again');
  s.endOperation(b); s.endOperation(d); assert.equal(last().visible, false);
});

test('duplicate key: a second start with the same key while running is refused; run() always ends its operation (finally)', async () => {
  const { s } = service();
  const a = s.startOperation({ key: 'export:grades' }); assert.ok(a); assert.equal(s.startOperation({ key: 'export:grades' }), null);
  s.endOperation(a); assert.ok(s.startOperation({ key: 'export:grades' }));
  const s2 = service().s;
  await assert.rejects(s2.run('boom', () => { throw new Error('x'); })); assert.equal(s2.state.size(), 0);
  assert.equal(await s2.run('ok', async () => 7), 7); assert.equal(s2.state.size(), 0);
});

test('calls from the shim: tracked only when a person started them (click / key) or as a follow-on; background polls and excluded calls never', () => {
  const { c, s } = service();
  assert.equal(s.fromCall('getDashboardData'), null, 'no click → a background refresh');
  s.noteGesture(); c.advance(500);
  const a = s.fromCall('saveTicketSettings'); assert.ok(a, 'right after a click');
  const b = s.fromCall('getDashboardData'); assert.ok(b, 'while one is running → follow-on');
  assert.equal(s.fromCall('getRealtimeStatusSnapshot'), null); assert.equal(s.fromCall('getChatMessages'), null); assert.equal(s.fromCall('sugaChat'), null);
  s.endOperation(a); s.endOperation(b); c.advance(1000);
  assert.ok(s.fromCall('listTickets'), 'within 1.5 s after → the reload after a save');
  c.advance(60_000); s.state.list().forEach((o: any) => s.endOperation(o.id)); c.advance(5000);
  assert.equal(s.fromCall('listTickets'), null);
});

test('background job tracker: overlay until a terminal state (202 is not the end), progress shown, retries, network down waits, sign-in expiry stops', async () => {
  const { s, last } = service();
  let online = true; const waits: number[] = [];
  const tr = new P.AzureBackgroundJobTracker(s, { online: () => online, wait: async (ms: number) => { waits.push(ms); } });
  const states = [{ state: 'running', progress: 10 }, { state: 'running', progress: 60, detail: 'stamping' }, { state: 'done', progress: 100 }];
  let i = 0; const seen: any[] = [];
  const r = await tr.track({ label: 'Exam papers', poll: async () => { seen.push(s.state.size()); return states[i++]; } });
  assert.equal(r.state, 'done'); assert.deepEqual(seen, [1, 1, 1], 'tracked the whole time'); assert.equal(s.state.size(), 0);
  // poll failures: retried with back-off, then failed; the operation is closed
  let n = 0; const f = await tr.track({ label: 'x', maxFailures: 3, poll: async () => { n++; throw new Error('HTTP_502'); } });
  assert.equal(f.state, 'failed'); assert.equal(n, 3); assert.equal(s.state.size(), 0);
  // sign-in expired: stops at once
  let m = 0; const g = await tr.track({ label: 'x', poll: async () => { m++; throw new Error('SESSION_EXPIRED'); } });
  assert.equal(g.state, 'failed'); assert.equal(m, 1);
  // offline: waits without polling, then continues
  online = false; let k = 0; let w = 0;
  const tr2 = new P.AzureBackgroundJobTracker(s, { online: () => online, wait: async () => { if (++w === 2) online = true; } });
  const h = await tr2.track({ label: 'x', poll: async () => { k++; return { state: 'done' }; } });
  assert.equal(h.state, 'done'); assert.equal(k, 1); assert.ok(w >= 2);
  // duplicate job key
  const slow = tr.track({ label: 'y', key: 'job1', poll: () => new Promise((res) => setTimeout(() => res({ state: 'done' }), 20)) });
  assert.deepEqual(await tr.track({ label: 'y', key: 'job1', poll: async () => ({ state: 'done' }) }), { state: 'duplicate' });
  await slow; assert.equal(last().visible, false);
});

test('shim: every call ends its operation before the page handler runs — success, server error, network error, bad JSON; nothing tracked without the service', async () => {
  const src = fs.readFileSync(path.join(PUB, 'aps-gas-shim.js'), 'utf8');
  const events: string[] = [];
  const mkWin = (fetchImpl: any, withSvc: boolean) => {
    const win: any = { location: { search: '', pathname: '/', hash: '' }, history: { replaceState() {} }, fetch: fetchImpl, URLSearchParams, Proxy, Promise, JSON, Error, Object, Array, String };
    if (withSvc) win.APSProcessing = { fromCall: (fn: string) => { events.push('start:' + fn); return 'id-' + fn; }, endOperation: (id: string, st: string) => { events.push('end:' + id + ':' + st); } };
    win.window = win; vm.createContext(win); vm.runInContext(src, win); return win;
  };
  const answer = (body: any, ok = true) => async () => ({ ok, status: ok ? 200 : 500, json: async () => body });
  const run = (win: any, fn: string) => new Promise<void>((res) => win.google.script.run.withSuccessHandler(() => { events.push('ok:' + fn); res(); }).withFailureHandler((e: Error) => { events.push('err:' + fn + ':' + e.message.slice(0, 20)); res(); })[fn]('t'));
  await run(mkWin(answer({ ok: 1 }), true), 'a');
  await run(mkWin(answer({ err: 'Denied' }), true), 'b');
  await run(mkWin(async () => { throw new Error('offline'); }, true), 'c');
  await run(mkWin(async () => ({ ok: false, status: 502, json: async () => { throw new Error('html'); } }), true), 'd');
  assert.deepEqual(events, ['start:a', 'end:id-a:done', 'ok:a', 'start:b', 'end:id-b:failed', 'err:b:Denied', 'start:c', 'end:id-c:failed', 'err:c:Network error — plea', 'start:d', 'end:id-d:failed', 'err:d:Server error (502).']);
  events.length = 0; await run(mkWin(answer({ ok: 1 }), false), 'e'); assert.deepEqual(events, ['ok:e'], 'GLOBAL_PROCESSING off → shim behaves as before');
});

test('page: the processing script is added once, only with GLOBAL_PROCESSING=on; portrait only an https address; Tamil text present', async () => {
  const { loadConfig } = await import('../src/config');
  const base = { PUBLIC_BASE_URL: 'https://x', NODE_ENV: 'production' } as NodeJS.ProcessEnv;
  assert.equal(loadConfig(base).globalProcessing, false);
  assert.equal(loadConfig({ ...base, GLOBAL_PROCESSING: 'on' }).globalProcessing, true);
  assert.equal(loadConfig({ ...base, PROCESSING_PORTRAIT_URL: 'javascript:alert(1)' }).processingPortraitUrl, '');
  assert.equal(loadConfig({ ...base, PROCESSING_PORTRAIT_URL: 'https://www.avvaiyarpadasalai.org/media/avvaiyar.png' }).processingPortraitUrl, 'https://www.avvaiyarpadasalai.org/media/avvaiyar.png');
  const { DashboardPage } = await import('../src/web/render');
  const page = new DashboardPage(path.join(PUB, 'Dashboard.html'));
  const v = { authUrl: 'https://a', token: null, user: null, error: null };
  assert.ok(!page.render(v).includes('aps-processing.js'));
  const on = page.render({ ...v, processing: { portrait: 'https://www.avvaiyarpadasalai.org/a.png' } });
  assert.equal(on.split('aps-processing.js').length - 1, 1, 'exactly one');
  assert.ok(on.indexOf('aps-gas-shim.js') < on.indexOf('aps-processing.js')); assert.match(on, /data-portrait="https:\/\/www\.avvaiyarpadasalai\.org\/a\.png"/);
  assert.ok(!page.render({ ...v, processing: { portrait: 'https://x" onload="a' } }).includes('data-portrait'), 'a bad address is dropped');
  for (const t of Object.values(P.TEXT) as string[]) assert.ok(/[஀-௿]/.test(t));
  assert.equal(P.TEXT.proverb, 'பொறுத்தார் பூமி ஆள்வார்');
  const { COMMUNITY_ART } = await import('../src/community/art');
  // v0.51.1: the APS-supplied portrait is the default (square JPEG served from the code), the illustration the fallback
  assert.match(fs.readFileSync(path.join(PUB, 'aps-processing.js'), 'utf8'), /: '\/community\/avvaiyar\.jpg'/);
  const { AVVAIYAR_PORTRAIT_JPEG } = await import('../src/community/art'); const jb = Buffer.from(AVVAIYAR_PORTRAIT_JPEG, 'base64');
  assert.ok(jb[0] === 0xff && jb[1] === 0xd8 && jb.length < 60_000, 'a small JPEG');
  const { createApp } = await import('../src/server'); const { testContext } = await import('./helpers');
  const srv = createApp(testContext(), null).listen(0); await new Promise((r) => srv.once('listening', r));
  try { const r = await fetch('http://127.0.0.1:' + (srv.address() as any).port + '/community/avvaiyar.jpg'); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal(Buffer.from(await r.arrayBuffer()).length, jb.length); } finally { srv.close(); }
  assert.match(COMMUNITY_ART.avvaiyar, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 240 240"/); assert.ok(!/<script|\son[a-z]+=|href=/i.test(COMMUNITY_ART.avvaiyar));
});
