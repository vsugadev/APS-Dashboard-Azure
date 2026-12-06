/**
 * v0.38.0 — Agent Suga chat in the Dashboard (Admin, Super Admin, Head Master / VP, teachers).
 *
 * The chat panel (public/aps-suga.js) calls two functions with the page's own session, like every other Dashboard call:
 *   sugaChatStatus(token)                    → { enabled, firstName }   enabled only for staff roles and when Agent Suga is set up
 *   sugaChat(token, question, history)       → { answer, remaining, status }
 * The Dashboard sends the question server-to-server to Agent Suga (AGENT_SUGA_URL + "/api/chat"), signed with AGENT_SUGA_SECRET
 * and naming the signed-in person's e-mail from the SESSION (never from the browser). Agent Suga then reads Dashboard data back
 * through POST /api/agent as that person, so the answer can only contain what their own screens show.
 * v0.39.0 — "Ask Suga" (Agent Suga v0.3.0: local knowledge + local open-source model):
 *   sugaChat(token, question, history, opts)   opts = { hello?: true, language?: 'en' | 'ta' }
 *   → { answer, remaining, status, agentName, language?, choices?, sources? }. hello = greeting + English / தமிழ் choice.
 *   An Admin / Super Admin may type "--Update--Prompt-Ask-Sugadev: …" to add a priority update (Agent Suga asks this Dashboard
 *   for the role; the browser never decides it).
 */
import crypto from 'crypto';
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import type { FetchLike } from '../../live/liveSource';
import { AGENT_ROLES } from '../agentApi';
/** v0.39.2: everyone signed in to the Dashboard may use Ask Suga — staff and students. Answers come from APS's public information
 *  (students never get another student's data: student-specific questions are not answered here). The role goes to Agent Suga. */
export const SUGA_CHAT_ROLES = AGENT_ROLES.concat(['student']);

/** v0.39.1: 210 s — the first answer after a quiet spell waits for the local model to wake up (App Service allows 230 s). */
export const SUGA_TIMEOUT_MS = 210_000;
export const SUGA_UNAVAILABLE = 'The assistant could not answer right now. Please try again in a few minutes.'; // v0.39.1: no hard-coded name (the name is a setting)
export function signChat(secret: string, ts: string, nonce: string, p: string): string {
  return crypto.createHmac('sha256', secret).update('suga-chat.' + ts + '.' + nonce + '.' + p).digest('hex');
}
export function sugaReady(ctx: AppContext): boolean { return /^https?:\/\//.test(ctx.cfg.agentSugaUrl || '') && (ctx.cfg.agentSugaSecret || '').length >= 32; }

export function registerSuga(reg: Registry, fetchImpl?: FetchLike, now: () => number = Date.now): void {
  reg.register('sugaChatStatus', async (ctx, [token]) => {
    const s = await requireSession(ctx, token);
    return { enabled: sugaReady(ctx) && SUGA_CHAT_ROLES.indexOf(s.role) > -1 };
  });
  reg.register('sugaChat', async (ctx, [token, question, history, opts]) => {
    const s = await requireSession(ctx, token);
    if (!sugaReady(ctx) || SUGA_CHAT_ROLES.indexOf(s.role) < 0) throw new Error('The assistant is not available for your account.');
    const o: any = opts && typeof opts === 'object' ? opts : {};
    const hello = o.hello === true, language = o.language === 'en' || o.language === 'ta' ? o.language : undefined;
    const q = String(question || '').trim();
    if (!q && !hello) throw new Error('Please type a question.');
    if (q.length > 1000) throw new Error('Please keep your question under 1000 characters.');
    const h = (Array.isArray(history) ? history : []).slice(-6).map((x: any) => ({ role: x && x.role === 'assistant' ? 'assistant' : 'user', text: String(x && x.text || '').slice(0, 1500) }));
    const p = JSON.stringify({ v: 1, source: 'dashboard', email: s.email, dashRole: s.role, question: q, history: h, hello, language }), ts = String(now()), nonce = crypto.randomUUID();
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
    const r = body.result;
    return {
      answer: String(r.answer || ''), remaining: Number(r.remaining), status: String(r.status || ''),
      agentName: String(r.agentName || 'Ask Suga').slice(0, 40), language: r.language === 'en' || r.language === 'ta' ? r.language : undefined,
      // v0.45.0: + the review-gate / role-check buttons (id + the text they send) as well as English / தமிழ்
      choices: Array.isArray(r.choices) ? r.choices.filter((c: any) => c && /^[a-z_]{2,24}$/.test(String(c.id || ''))).slice(0, 4).map((c: any) => ({ id: String(c.id), label: String(c.label || c.id).slice(0, 40),
        ...(typeof c.send === 'string' && c.send ? { send: String(c.send).slice(0, 60) } : {}) })) : undefined,
      gate: r.gate && /^https:\/\/[^\s"'<>]+$/i.test(String(r.gate.url || '')) ? { kind: 'review', url: String(r.gate.url).slice(0, 500), button: String(r.gate.button || '').slice(0, 60),
        ...(/^[A-Z_]{3,30}$/.test(String(r.gate.send || '')) ? { send: String(r.gate.send) } : {}) } : undefined, // v0.46.0: what a click on the review button sends
      review: r.review && /^https:\/\/[^\s"'<>]+$/i.test(String(r.review.url || '')) ? { url: String(r.review.url).slice(0, 500), text: String(r.review.text || '').slice(0, 300),
        button: String(r.review.button || '').slice(0, 60), afterAnswers: Math.min(20, Math.max(1, Math.floor(Number(r.review.afterAnswers) || 2))) } : undefined,
      sources: Array.isArray(r.sources) ? r.sources.slice(0, 5).map((x: any) => ({ title: String(x && x.title || '').slice(0, 120), url: /^https:\/\//.test(String(x && x.url || '')) ? String(x.url).slice(0, 500) : '' })) : undefined,
    };
  });
}
