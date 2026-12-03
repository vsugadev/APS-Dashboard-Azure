/**
 * v0.38.0 — Agent Suga chat in the Dashboard (Admin, Super Admin, Head Master / VP, teachers).
 *
 * The chat panel (public/aps-suga.js) calls two functions with the page's own session, like every other Dashboard call:
 *   sugaChatStatus(token)                    → { enabled, firstName }   enabled only for staff roles and when Agent Suga is set up
 *   sugaChat(token, question, history)       → { answer, remaining, status }
 * The Dashboard sends the question server-to-server to Agent Suga (AGENT_SUGA_URL + "/api/chat"), signed with AGENT_SUGA_SECRET
 * and naming the signed-in person's e-mail from the SESSION (never from the browser). Agent Suga then reads Dashboard data back
 * through POST /api/agent as that person, so the answer can only contain what their own screens show.
 */
import crypto from 'crypto';
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import type { FetchLike } from '../../live/liveSource';
import { AGENT_ROLES } from '../agentApi';

export const SUGA_TIMEOUT_MS = 90_000;
export const SUGA_UNAVAILABLE = 'Agent Suga could not answer right now. Please try again in a few minutes.';
export function signChat(secret: string, ts: string, nonce: string, p: string): string {
  return crypto.createHmac('sha256', secret).update('suga-chat.' + ts + '.' + nonce + '.' + p).digest('hex');
}
export function sugaReady(ctx: AppContext): boolean { return /^https?:\/\//.test(ctx.cfg.agentSugaUrl || '') && (ctx.cfg.agentSugaSecret || '').length >= 32; }

export function registerSuga(reg: Registry, fetchImpl?: FetchLike, now: () => number = Date.now): void {
  reg.register('sugaChatStatus', async (ctx, [token]) => {
    const s = await requireSession(ctx, token);
    return { enabled: sugaReady(ctx) && AGENT_ROLES.indexOf(s.role) > -1 };
  });
  reg.register('sugaChat', async (ctx, [token, question, history]) => {
    const s = await requireSession(ctx, token);
    if (!sugaReady(ctx) || AGENT_ROLES.indexOf(s.role) < 0) throw new Error('Agent Suga is not available for your account.');
    const q = String(question || '').trim();
    if (!q) throw new Error('Please type a question.');
    if (q.length > 1000) throw new Error('Please keep your question under 1000 characters.');
    const h = (Array.isArray(history) ? history : []).slice(-6).map((x: any) => ({ role: x && x.role === 'assistant' ? 'assistant' : 'user', text: String(x && x.text || '').slice(0, 1500) }));
    const p = JSON.stringify({ v: 1, source: 'dashboard', email: s.email, question: q, history: h }), ts = String(now()), nonce = crypto.randomUUID();
    const f = fetchImpl || (fetch as unknown as FetchLike);
    let body: any = null;
    try {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), SUGA_TIMEOUT_MS);
      try {
        const res = await f(ctx.cfg.agentSugaUrl.replace(/\/+$/, '') + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat: 1, p, ts, nonce, sig: signChat(ctx.cfg.agentSugaSecret, ts, nonce, p) }), signal: ctl.signal } as never);
        body = JSON.parse(await res.text());
      } finally { clearTimeout(timer); }
    } catch (e) { console.warn('[Suga] chat not answered: ' + String((e as Error).message).slice(0, 80)); throw new Error(SUGA_UNAVAILABLE); }
    if (!body || body.ok !== true || !body.result) { console.warn('[Suga] chat refused: ' + String(body && body.code || 'no answer')); throw new Error(SUGA_UNAVAILABLE); }
    return { answer: String(body.result.answer || ''), remaining: Number(body.result.remaining), status: String(body.result.status || '') };
  });
}
