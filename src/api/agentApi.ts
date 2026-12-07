/**
 * v0.37.0 — Agent Suga read API. POST /api/agent
 *
 * Agent Suga (a separate Azure app, C:\Users\AmChaTS\PycharmProjects\APS Agent Suga) prepares briefings and drafts for APS
 * staff. It reads Dashboard data ONLY through here, and only as a named staff member:
 *
 *   body { suga: 1, p, ts, nonce, sig }   sig = hex HMAC-SHA256(AGENT_SUGA_SECRET, "suga." + ts + "." + nonce + "." + p)
 *   ts within 5 minutes; every nonce used once; p ≤ 20 000 characters. A secret of its own (Key Vault AGENT-SUGA-SECRET),
 *   and its own signed text, so neither bridge secret nor request can be reused here.
 *
 * Actions (p = JSON, v: 1):
 *   { action: "whoami", email }            → { role }                       the role the Dashboard gives that e-mail
 *   { action: "call", fn, args, email }    → { value } | { error }          ONE read function of AGENT_READS, run exactly as
 *                                                                           that person's browser would run it
 *   v0.38.0 { action: "childCall", fn, args, studentEmail } → a STUDENT's own view of ONE screen of CHILD_READS (classes,
 *                                                                           attendance, grades / homework), for Agent Suga's parent chat.
 *                                                                           The e-mail must be a student here; the Parent Portal decided
 *                                                                           (and Agent Suga passes on) that the child belongs to the parent.
 *
 * Rules: read functions only (no save is ever on the list); the role is decided HERE from the e-mail (same rules as sign-in),
 * never taken from the request; only staff roles (AGENT_ROLES) — never a student; the session lives for this call only.
 * App setting AGENT_SUGA_SECRET not set → NOT_CONFIGURED (the endpoint is off).
 */
import crypto from 'crypto';
import express, { type Express } from 'express';
import type { AppContext } from '../app/context';
import type { Registry } from './registry';
import { normalizeEmail, isApsEmailAllowed } from '../lib/email';
import { NonceBook, resolveRole } from './bridge';
import { hmvpRows, hmvpRoleLabel, hmvpScope } from '../auth/roles';

export const AGENT_WINDOW_MS = 5 * 60_000;
export const AGENT_MAX_P = 20_000;
export const AGENT_MAX_ANSWER = 2_000_000;
/** Read-only screens Agent Suga may use. Every name must be a READ registered on Azure (test/agent.test.ts checks it is
 *  not a save of WRITE_THROUGH or an owned table). */
export const AGENT_READS = [
  'getCurrentUser', 'getDashboardData', 'getRealtimeStatusSnapshot', 'getClassTeacherAvailabilityView',
  'listTickets', 'getTicketReports', 'getApplyLeaveData', 'getSchoolLeaveAdminData',
  'getAssignmentMonitoring', 'getAssignmentHealthCard', 'previewMissingGrading',
  'getLastSyncInfo', 'getLastSyncError', 'getAttendanceLastSyncInfo', 'getAttendanceWeekOptions', 'getAttendanceRecordsForViewer',
  'getTempTeacherData', 'getCoveragePlan', 'getClassCoverageTracking',
  'getGradingData', // v0.38.0: the chat's grades / homework answers (read through Apps Script)
  'getAttendanceInsights', // v0.45.0: Ask Suga operational answers (counts only, the person's own scope)
  'getStudentSummary', // v0.52.0: one student's grades + attendance (staff, the person's own scope)
  'getContinuousAbsence', 'getDailySummaryReport', // v0.52.0: absence streaks (same rule as the Wednesday check) + the management report (management only)
];
/** v0.38.0: a student's own screens a parent's chat may read (the child's classes, attendance, grades and homework). */
export const CHILD_READS = ['getDashboardData', 'getAttendanceRecordsForViewer', 'getAttendanceWeekOptions', 'getGradingData'];
/** Staff roles only — the pilot (Admin, Head Master / VP, teachers) and Super Admin. */
export const AGENT_ROLES = ['superadmin', 'admin', 'headmaster', 'teacher', 'vcfo_amchsts_bod']; // v0.45.0: + BOD (read-only, as in the Dashboard)

export function signAgent(secret: string, ts: string, nonce: string, p: string): string {
  return crypto.createHmac('sha256', secret).update('suga.' + ts + '.' + nonce + '.' + p).digest('hex');
}

type Answer = { status: number; body: Record<string, unknown>; why?: string };
const fail = (code: string, status = 400, why?: string): Answer => ({ status, body: { ok: false, code }, why });

export async function handleAgent(ctx: AppContext, reg: Registry, nonces: NonceBook, body: any, now: () => number = Date.now): Promise<Answer> {
  const secret = ctx.cfg.agentSugaSecret;
  if (!secret || secret.length < 32) return fail('NOT_CONFIGURED', 503);
  if (!body || body.suga !== 1 || typeof body.p !== 'string' || typeof body.ts !== 'string' || typeof body.nonce !== 'string' || typeof body.sig !== 'string') return fail('BAD_REQUEST', 400, 'not an agent body');
  if (body.p.length > AGENT_MAX_P || !/^[0-9a-f]{64}$/.test(body.sig) || !/^[A-Za-z0-9-]{8,64}$/.test(body.nonce)) return fail('BAD_REQUEST', 400, 'size / signature / nonce format');
  const want = Buffer.from(signAgent(secret, body.ts, body.nonce, body.p), 'hex'), got = Buffer.from(body.sig, 'hex');
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return fail('BAD_SIGNATURE', 401);
  const ts = Number(body.ts);
  if (!Number.isFinite(ts) || Math.abs(now() - ts) > AGENT_WINDOW_MS) return fail('EXPIRED', 401);
  if (!nonces.use(body.nonce)) return fail('REPLAY', 401);
  let p: any;
  try { p = JSON.parse(body.p); } catch { return fail('BAD_REQUEST', 400, 'p is not JSON'); }
  if (!p || p.v !== 1) return fail('BAD_REQUEST', 400, 'version');
  if (p.action === 'childCall') return childCall(ctx, reg, p);
  const email = normalizeEmail(p.email);
  if (!email || !isApsEmailAllowed(email, ctx.cfg.allowedDomains)) return fail('BAD_REQUEST', 400, 'e-mail domain not in APS_ALLOWED_DOMAINS');
  const role = await resolveRole(ctx, email);
  if (role === null) return fail('NOT_READY', 503);
  if (p.action === 'whoami') {
    // v0.45.0: + label (Head Master / Vice Principal …) and scope ('all' | 'assigned') for Ask Suga's role confirmation — no other data
    const r = AGENT_ROLES.indexOf(role) > -1 ? role : 'none';
    let label = '', scope = 'all';
    if (r === 'headmaster') { const rows = await hmvpRows(ctx.data); const v = { email, role: r }; label = hmvpRoleLabel(ctx.cfg, v as any, rows); scope = hmvpScope(ctx.cfg, v as any, rows) ? 'assigned' : 'all'; }
    return { status: 200, body: { ok: true, result: { role: r, label, scope } } };
  }
  if (p.action !== 'call') return fail('BAD_REQUEST', 400, 'unknown action');
  const fn = String(p.fn || ''), args = Array.isArray(p.args) ? p.args : [];
  if (AGENT_READS.indexOf(fn) < 0 || !reg.has(fn)) return fail('NOT_ALLOWED', 403, 'function not on the agent read list: ' + fn.slice(0, 40));
  if (AGENT_ROLES.indexOf(role) < 0) return fail('NOT_ALLOWED', 403, 'role ' + role + ' is not a staff role');
  const token = await ctx.sessions.create({ email, role });
  try {
    const out = await reg.call(ctx, fn, [token, ...args]);
    if ('err' in out) return { status: 200, body: { ok: true, result: { error: String(out.err).slice(0, 300) } } };
    const text = JSON.stringify(out.ok === undefined ? null : out.ok);
    if (text.length > AGENT_MAX_ANSWER) return fail('TOO_LARGE', 413, fn + ' answer ' + text.length + ' characters');
    return { status: 200, body: { ok: true, result: { value: JSON.parse(text) } } };
  } finally { await ctx.sessions.remove(token); }
}

/** v0.38.0: one read screen as the child (a student) sees it. */
async function childCall(ctx: AppContext, reg: Registry, p: any): Promise<Answer> {
  const email = normalizeEmail(p.studentEmail), fn = String(p.fn || ''), args = Array.isArray(p.args) ? p.args : [];
  if (!email || !isApsEmailAllowed(email, ctx.cfg.allowedDomains)) return fail('BAD_REQUEST', 400, 'child e-mail not an APS e-mail');
  if (CHILD_READS.indexOf(fn) < 0 || !reg.has(fn)) return fail('NOT_ALLOWED', 403, 'function not on the child read list: ' + fn.slice(0, 40));
  const role = await resolveRole(ctx, email);
  if (role === null) return fail('NOT_READY', 503);
  if (role !== 'student') return fail('NOT_ALLOWED', 403, 'childCall for a ' + role + ' account');
  const token = await ctx.sessions.create({ email, role });
  try {
    const out = await reg.call(ctx, fn, [token, ...args]);
    if ('err' in out) return { status: 200, body: { ok: true, result: { error: String(out.err).slice(0, 300) } } };
    const text = JSON.stringify(out.ok === undefined ? null : out.ok);
    if (text.length > AGENT_MAX_ANSWER) return fail('TOO_LARGE', 413, fn + ' answer ' + text.length + ' characters');
    return { status: 200, body: { ok: true, result: { value: JSON.parse(text) } } };
  } finally { await ctx.sessions.remove(token); }
}

export function mountAgentApi(app: Express, ctx: AppContext, reg: Registry, nonces = new NonceBook()): void {
  app.post('/api/agent', express.json({ limit: '64kb' }), async (req, res) => {
    let a: Answer;
    try { a = await handleAgent(ctx, reg, nonces, req.body); }
    catch (e) { console.error('[Agent] call failed: ' + String((e as Error).message).slice(0, 120)); a = fail('ERROR', 500); }
    if (!a.body.ok && a.body.code !== 'NOT_CONFIGURED') console.warn('[Agent] request refused: ' + a.body.code + (a.why ? ' — ' + a.why : ''));
    res.setHeader('Cache-Control', 'no-store');
    res.status(a.status).json(a.body);
  });
}
