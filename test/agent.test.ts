/** v0.37.0 — Agent Suga read API (POST /api/agent): signed, read-only, staff roles only, role decided by the Dashboard. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { testContext, testConfig, D } from './helpers';
import { handleAgent, signAgent, AGENT_READS, AGENT_WINDOW_MS } from '../src/api/agentApi';
import { NonceBook } from '../src/api/bridge';
import { buildRegistry } from '../src/server';
import { WRITE_THROUGH } from '../src/api/endpoints/writes';
import { TABLE_FNS } from '../src/db/tablesOwner';

const SECRET = 'a7'.repeat(32);
const body = (p: Record<string, unknown>, secret = SECRET, ts = String(Date.now())) => {
  const text = JSON.stringify({ v: 1, ...p }), nonce = crypto.randomUUID();
  return { suga: 1, p: text, ts, nonce, sig: signAgent(secret, ts, nonce, text) };
};

test('agent API: off without AGENT_SUGA_SECRET; refuses a bad signature, a replay and an old request', async () => {
  const reg = buildRegistry(), nonces = new NonceBook();
  let a = await handleAgent(testContext(), reg, nonces, body({ action: 'whoami', email: 'admin' + D }));
  assert.equal(a.body.code, 'NOT_CONFIGURED');
  const ctx = testContext({ cfg: testConfig({ agentSugaSecret: SECRET }) });
  a = await handleAgent(ctx, reg, nonces, body({ action: 'whoami', email: 'admin' + D }, 'b8'.repeat(32)));
  assert.equal(a.body.code, 'BAD_SIGNATURE');
  const b = body({ action: 'whoami', email: 'admin' + D });
  assert.equal((await handleAgent(ctx, reg, nonces, b)).body.ok, true);
  assert.equal((await handleAgent(ctx, reg, nonces, b)).body.code, 'REPLAY');
  a = await handleAgent(ctx, reg, nonces, body({ action: 'whoami', email: 'admin' + D }, SECRET, String(Date.now() - AGENT_WINDOW_MS - 1000)));
  assert.equal(a.body.code, 'EXPIRED');
  a = await handleAgent(ctx, reg, nonces, body({ action: 'whoami', email: 'someone@gmail.com' }));
  assert.equal(a.body.code, 'BAD_REQUEST', 'non-APS e-mail');
});

test('agent API: the Dashboard decides the role; reads run as that person; students, saves and unlisted functions are refused', async () => {
  const reg = buildRegistry(), nonces = new NonceBook();
  const ctx = testContext({ cfg: testConfig({ agentSugaSecret: SECRET }) });
  const who = async (email: string) => ((await handleAgent(ctx, reg, nonces, body({ action: 'whoami', email }))).body.result as any).role;
  assert.equal(await who('admin' + D), 'admin');
  assert.equal(await who('hm' + D), 'headmaster');
  assert.equal(await who('priya_aps8001' + D), 'teacher');
  assert.equal(await who('meena_aps5555' + D), 'none', 'a student is never a staff role');
  // a teacher's classes: only their own, exactly as their browser sees them
  const t: any = (await handleAgent(ctx, reg, nonces, body({ action: 'call', fn: 'getDashboardData', args: [], email: 'priya_aps8001' + D }))).body;
  assert.equal(t.ok, true, JSON.stringify(t));
  const tSession = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' });
  assert.deepEqual(t.result.value, (await reg.call(ctx, 'getDashboardData', [tSession]) as any).ok, 'same answer as the browser');
  // refusals
  let a = await handleAgent(ctx, reg, nonces, body({ action: 'call', fn: 'getDashboardData', args: [], email: 'meena_aps5555' + D }));
  assert.equal(a.body.code, 'NOT_ALLOWED', 'student');
  a = await handleAgent(ctx, reg, nonces, body({ action: 'call', fn: 'saveDashboardUserRole', args: ['x' + D, 'admin', true], email: 'super' + D }));
  assert.equal(a.body.code, 'NOT_ALLOWED', 'a save');
  a = await handleAgent(ctx, reg, nonces, body({ action: 'call', fn: 'getDirectoryIndex', args: [], email: 'admin' + D }));
  assert.equal(a.body.code, 'NOT_ALLOWED', 'not on the list');
  // the session made for each call is gone afterwards (only the one this test made itself remains)
  const before = (ctx.sessions as any).map.size;
  await handleAgent(ctx, reg, nonces, body({ action: 'call', fn: 'getCurrentUser', args: [], email: 'admin' + D }));
  assert.equal((ctx.sessions as any).map.size, before, 'no session left behind');
});

test('agent API: the read list holds no save', () => {
  for (const fn of AGENT_READS) {
    assert.ok(WRITE_THROUGH.indexOf(fn) < 0, fn + ' is a save');
    assert.ok(TABLE_FNS.indexOf(fn) < 0, fn + ' is an owned-table save');
    assert.ok(/^(get|list|preview)/.test(fn), fn + ' does not look like a read');
  }
});

test('v0.38.0 childCall: a student\'s own view of the child screens only; staff accounts and other screens refused', async () => {
  const reg = buildRegistry(), nonces = new NonceBook();
  const ctx = testContext({ cfg: testConfig({ agentSugaSecret: SECRET }) });
  const child = async (studentEmail: string, fn: string) => (await handleAgent(ctx, reg, nonces, body({ action: 'childCall', fn, args: [], studentEmail }))).body as any;
  const ok = await child('meena_aps5555' + D, 'getDashboardData');
  assert.equal(ok.ok, true, JSON.stringify(ok));
  const sess = await ctx.sessions.create({ email: 'meena_aps5555' + D, role: 'student' });
  assert.deepEqual(ok.result.value, (await reg.call(ctx, 'getDashboardData', [sess]) as any).ok, 'exactly the student\'s own screen');
  assert.ok(ok.result.value.courses.every((c: any) => c.students.some((s: any) => /meena_aps5555/i.test(s.email))), 'only the child\'s own classes');
  assert.equal((await child('priya_aps8001' + D, 'getDashboardData')).code, 'NOT_ALLOWED', 'a teacher is not a child');
  assert.equal((await child('meena_aps5555' + D, 'listTickets')).code, 'NOT_ALLOWED', 'not a child screen');
  assert.equal((await child('someone@gmail.com', 'getDashboardData')).code, 'BAD_REQUEST');
});

test('v0.38.0 chat panel: staff only, the e-mail comes from the session, the request to Agent Suga is signed; off when not set up', async () => {
  const { signChat, SUGA_UNAVAILABLE } = await import('../src/api/endpoints/suga');
  let sent: any = null;
  const fetchImpl = async (url: string, init: any) => { sent = { url, body: JSON.parse(init.body) }; return { status: 200, text: async () => JSON.stringify({ ok: true, result: { answer: 'You have 1 class today.', remaining: 9, status: 'ANSWERED' } }) }; };
  const reg = buildRegistry(fetchImpl as any);
  const off = testContext();
  const tOff = await off.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' });
  assert.deepEqual((await reg.call(off, 'sugaChatStatus', [tOff]) as any).ok, { enabled: false }, 'no AGENT_SUGA_URL → no panel');
  const ctx = testContext({ cfg: testConfig({ agentSugaSecret: SECRET, agentSugaUrl: 'https://suga.example' }) });
  const t = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' }), s = await ctx.sessions.create({ email: 'meena_aps5555' + D, role: 'student' });
  assert.deepEqual((await reg.call(ctx, 'sugaChatStatus', [t]) as any).ok, { enabled: true });
  assert.deepEqual((await reg.call(ctx, 'sugaChatStatus', [s]) as any).ok, { enabled: true }, 'v0.39.2: students see Ask Suga too');
  const r: any = await reg.call(ctx, 'sugaChat', [t, 'What classes today?', [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'hello' }]]);
  assert.deepEqual({ answer: r.ok.answer, remaining: r.ok.remaining, status: r.ok.status }, { answer: 'You have 1 class today.', remaining: 9, status: 'ANSWERED' });
  assert.equal(sent.url, 'https://suga.example/api/chat');
  const p = JSON.parse(sent.body.p);
  assert.equal(p.email, 'priya_aps8001' + D); assert.equal(p.source, 'dashboard'); assert.equal(p.history.length, 2);
  assert.equal(sent.body.sig, signChat(SECRET, sent.body.ts, sent.body.nonce, sent.body.p), 'signed with AGENT_SUGA_SECRET');
  await reg.call(ctx, 'sugaChat', [s, 'When does the school year start?']);
  assert.equal(JSON.parse(sent.body.p).dashRole, 'student', 'the role goes to Agent Suga (it never answers student-specific questions here)');
  assert.equal(JSON.parse(sent.body.p).email, 'meena_aps5555' + D);
  const parentRole = await ctx.sessions.create({ email: 'someone' + D, role: 'none' } as any);
  assert.match(String((await reg.call(ctx, 'sugaChat', [parentRole, 'hi']) as any).err), /not available for your account/);
  assert.match(String((await reg.call(ctx, 'sugaChat', ['forged-token', 'x']) as any).err), /SESSION_EXPIRED/);
  const down = buildRegistry((async () => { throw new Error('ECONNREFUSED'); }) as any);
  const w = console.warn; console.warn = () => {};
  try { assert.equal((await down.call(ctx, 'sugaChat', [t, 'hello']) as any).err, SUGA_UNAVAILABLE); } finally { console.warn = w; }
});

test('v0.38.0 page: the chat script is added only when Agent Suga is set up', async () => {
  const { DashboardPage } = await import('../src/web/render') as any;
  const path = await import('path');
  const page = new DashboardPage(path.join(__dirname, '..', '..', 'public', 'Dashboard.html'));
  const v = { authUrl: 'https://x', token: null, user: null, error: null };
  assert.ok(!page.render(v).includes('/aps-suga.js'));
  assert.ok(page.render({ ...v, suga: true }).includes('<script src="/aps-suga.js" defer></script>'));
});

test('v0.39.0 Ask Suga: greeting without a question, the chosen language passed on, only safe values returned', async () => {
  let sent: any = null;
  const fetchImpl = async (url: string, init: any) => { sent = JSON.parse(JSON.parse(init.body).p); return { status: 200, text: async () => JSON.stringify({ ok: true, result: { answer: 'Vanakkam! Welcome to Ask APS.', remaining: -1, status: 'HELLO', agentName: 'Ask APS', choices: [{ id: 'en', label: 'English' }, { id: 'ta', label: 'தமிழ்' }, { id: 'f r<', label: 'x' }], sources: [{ title: 'A', url: 'javascript:x' }, { title: 'B', url: 'https://avvaiyarpadasalai.org/' }] } }) }; };
  const reg = buildRegistry(fetchImpl as any);
  const ctx = testContext({ cfg: testConfig({ agentSugaSecret: SECRET, agentSugaUrl: 'https://suga.example' }) });
  const t = await ctx.sessions.create({ email: 'priya_aps8001' + D, role: 'teacher' });
  const h: any = ((await reg.call(ctx, 'sugaChat', [t, '', [], { hello: true }])) as any).ok;
  assert.equal(sent.hello, true); assert.equal(h.agentName, 'Ask APS'); assert.deepEqual(h.choices.map((c: any) => c.id), ['en', 'ta']);
  assert.deepEqual(h.sources.map((x: any) => x.url), ['', 'https://avvaiyarpadasalai.org/'], 'only https links');
  await reg.call(ctx, 'sugaChat', [t, 'When does enrollment start?', [], { language: 'ta' }]);
  assert.equal(sent.language, 'ta'); assert.equal(sent.hello, false); assert.equal(sent.email, 'priya_aps8001' + D, 'e-mail from the session');
  await reg.call(ctx, 'sugaChat', [t, 'x', [], { language: 'fr', email: 'admin' + D }]);
  assert.equal(sent.language, undefined); assert.equal(sent.email, 'priya_aps8001' + D, 'nothing from the browser options can change who is asking');
  assert.match(String((await reg.call(ctx, 'sugaChat', [t, '', []]) as any).err), /type a question/);
  const rev = buildRegistry((async () => ({ status: 200, text: async () => JSON.stringify({ ok: true, result: { answer: 'ok', status: 'ANSWERED', remaining: 1, review: { url: 'javascript:x', text: 'x' } } }) })) as any);
  assert.equal(((await rev.call(ctx, 'sugaChat', [t, 'q', []])) as any).ok.review, undefined, 'a non-https review link is dropped');
});
