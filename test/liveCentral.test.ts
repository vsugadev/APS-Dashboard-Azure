/**
 * v0.65.1: (1) UrlFetchApp.fetchAll on Azure asks for every missing URL of a batch in ONE pass (was one pass per URL, so 30
 * classes' Meet checks ran out of passes and every card said "Teacher: not known"); a call that never reached Google keeps its
 * reason; (2) ONE central Google Meet check on a timer — screens only read its answer; (3) the browser shares identical reads.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { join } from 'path';
import { runNativeBody } from '../src/jobs/nativeJobs';
import { NativeClassLive, liveDiagLine } from '../src/live/nativeClassLive';
import type { ApiAnswer, ApiRequest } from '../src/gas/jobsRuntime';

const deps = (fetchApi: (r: ApiRequest) => Promise<ApiAnswer>) => ({
  readSheets: async () => ({ sheets: {}, timeZone: 'America/New_York', titles: [] }) as any, readValues: async () => null as any,
  fetchApi, settings: {}, live: { script: {}, user: {} } as any, bookIds: {}, maxPasses: 6,
});

test('fetchAll: 30 Meet spaces in ONE pass; refused calls keep their reason', async () => {
  const seen: string[] = [];
  const fetchApi = async (r: ApiRequest): Promise<ApiAnswer> => { seen.push(r.url); return /bad/.test(r.url) ? { ok: false, status: 0, body: null, error: 'unauthorized_client: scope not allowed' } : { ok: true, status: 200, body: { name: r.url } }; };
  const urls = Array.from({ length: 30 }, (_x, i) => 'https://meet.googleapis.com/v2/spaces/abc-defg-h' + String(i).padStart(2, '0')).concat('https://meet.googleapis.com/v2/spaces/bad-code-xyz');
  const run = await runNativeBody('t', (_S, rt) => rt.UrlFetchApp.fetchAll(urls.map((url) => ({ url, muteHttpExceptions: true }))).map((x: any) => [x.getResponseCode(), x.getContentText()]), deps(fetchApi) as any);
  assert.equal(run.ok, true, String(run.error)); assert.equal(run.passes, 2, 'one pass asks, the next answers');
  assert.equal(seen.length, 31, 'each URL fetched once');
  const out = run.value as [number, string][];
  assert.equal(out[0][0], 200); assert.equal(out[30][0], 0); assert.match(out[30][1], /unauthorized_client/);
});

test('central scheduler: screens only read the answer; one Google check at a time', async () => {
  let computes = 0;
  const n = new NativeClassLive({ ctx: () => ({}) as any, tokens: async () => 't' });
  (n as any).compute = async () => { computes++; await new Promise((r) => setTimeout(r, 30)); return { at: Date.now(), byCourse: { c1: { code: 'started', detail: {}, inMeet: [] } } }; };
  n.start(60_000, 60_000);
  const many = await Promise.all(Array.from({ length: 25 }, () => n.peek())); // 25 people open Classes at once
  assert.equal(computes, 1, 'one Meet check for everybody'); assert.ok(many.every((x) => x && x.byCourse.c1));
  await n.peek(); await n.peek(); assert.equal(computes, 1, 'later reads never start another check'); n.stop();
  assert.match(liveDiagLine({ classesInWindow: 30, rest: { ok: 28, noAccess: 2, lastError: 'HTTP 403 for x: teacher@aps.org denied', live: 27 }, part: { calls: 27, people: 120, byEmail: 118, byName: 2 }, audit: 'ok' }),
    /30 class\(es\) in session · Meet readable 28 · refused 2 \(HTTP 403 for x: •@• denied\).*people 120/);
});

test('browser: identical reads shared, reads held while the tab is hidden, saves never held', () => {
  const js = readFileSync(join(__dirname, '..', '..', 'public', 'aps-gas-shim.js'), 'utf8');
  assert.match(js, /function isRead\(name\) \{ return \/\^get\[A-Z\]\/\.test/); assert.match(js, /visibilitychange/);
  assert.match(js, /if \(!isRead\(name\)\) \{ call\(name/);
});
