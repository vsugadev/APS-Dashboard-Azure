/**
 * v0.67.0 WhatsApp WEBHOOK (Meta → Azure, /webhooks/whatsapp). A teacher taps ✅ Available or ❌ Not available on the reminder:
 *  - the button carries a SIGNED payload (teacher + week, src/whatsapp/core.ts) — nothing else is trusted;
 *  - the reply must come from that teacher's own WhatsApp number (My Contact Information), or the test number in test mode;
 *  - the answer is saved like the teacher's own click on the Dashboard (setTeacherAvailabilityStatus — Code.gs rules, Azure SQL),
 *    so "Not available" goes to "Need HM Support", the HM / VP e-mail and the On-Call link run as usual;
 *  - a short confirmation is sent back (free text — allowed inside the 24 h after the teacher wrote).
 * Meta's call is checked with X-Hub-Signature-256 (APS_WHATSAPP_APP_SECRET) before anything is read.
 */
import type { AppContext } from '../app/context';
import type { Registry } from '../api/registry';
import { readPayload, sendWhatsAppText, digitsOf, maskNo } from './core';
import { waOf, shortClass, weekShort } from '../api/endpoints/availText';

const seen = new Map<string, number>(); // Meta may deliver the same message more than once
const join = (a: string[]) => (a.length < 2 ? a[0] || '' : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

export async function whatsappWebhook(ctx: AppContext, reg: Registry, body: any, log: (m: string) => void = (m) => console.log('[WhatsApp] ' + m)): Promise<number> {
  let handled = 0;
  for (const entry of (body && body.entry) || []) for (const ch of entry.changes || []) {
    const v = ch.value || {};
    for (const st of v.statuses || []) if (st.status === 'failed') log('delivery failed to ' + maskNo(String(st.recipient_id || '')) + ': ' + String((st.errors && st.errors[0] && (st.errors[0].title || st.errors[0].message)) || 'unknown').slice(0, 160));
    for (const msg of v.messages || []) {
      const id = String(msg.id || ''), t = Date.now();
      if (id && seen.has(id)) continue; if (id) seen.set(id, t);
      if (seen.size > 5000) for (const [k, at] of seen) if (t - at > 86400_000) seen.delete(k);
      const payload = msg.type === 'button' ? msg.button && msg.button.payload : msg.type === 'interactive' ? msg.interactive && msg.interactive.button_reply && msg.interactive.button_reply.id : '';
      if (!payload) continue; // a typed message: nothing to record (the school reads it in WhatsApp Manager)
      handled++;
      await answer(ctx, reg, String(payload), digitsOf(String(msg.from || '')), log).catch((e) => log('answer not recorded: ' + String((e as Error).message || e).slice(0, 160)));
    }
  }
  return handled;
}

async function answer(ctx: AppContext, reg: Registry, payload: string, from: string, log: (m: string) => void): Promise<void> {
  const w = ctx.cfg.whatsapp, p = ctx.participation, reply = (text: string) => sendWhatsAppText(w, from, text).catch((e) => log('reply not sent: ' + String((e as Error).message || e).slice(0, 120)));
  const r = readPayload(w, payload);
  if (!r) { log('a button answer with an unknown signature from ' + maskNo(from) + ' was ignored.'); return; }
  const wa = await waOf(ctx, r.email);
  const fromOk = !!from && (digitsOf(wa.to) === from || (!!w.testTo && digitsOf(w.testTo) === from));
  if (!fromOk) { log('a button answer for ' + r.email.split('@')[0] + ' came from another number (' + maskNo(from) + ') — ignored.'); return; }
  if (!p) return;
  const url = ctx.cfg.availabilityText.url, weekId = p.currentWeek();
  if (r.weekId !== weekId) { await reply('This reminder was for an earlier week. Please answer this week\u2019s Class Teacher Availability on the APS Dashboard: ' + url); return; }
  const plan = await p.plan(weekId, true), me = plan.teachers.find((x) => x.email === r.email);
  const open = me ? me.classes.filter((c) => !c.onLeave && c.status === 'pending') : [];
  if (!me || !open.length) { await reply('Vanakkam! Your Class Teacher Availability for this week is already recorded. Thank you! \u2014 APS'); return; }
  const status = r.kind === 'A' ? 'confirmed' : 'not_available', alt = r.kind === 'A' ? '' : 'need_hm_support';
  const token = await ctx.sessions.create({ email: r.email, role: 'teacher' }); // the teacher's own answer, as their own click
  const failed: string[] = [];
  try {
    for (const c of open) { const x = await reg.call(ctx, 'setTeacherAvailabilityStatus', [token, c.id, status, alt]); if ('err' in x) failed.push(c.name + ': ' + x.err); }
  } finally { await ctx.sessions.remove(token).catch(() => undefined); }
  p.forget();
  const row = (await p.sync(weekId, { fresh: true, source: 'WhatsApp reply' })).rows.find((x) => x.email === r.email);
  await p.audit({ teacher: r.email, weekId, event: r.kind === 'A' ? 'CONFIRM' : 'WHATSAPP_NOT_AVAILABLE', prevStatus: '', newStatus: row ? row.status : '', actor: r.email, actorRole: 'teacher', source: 'WhatsApp reply',
    result: failed.length ? (failed.length === open.length ? 'FAILED' : 'PARTIAL') : 'OK', error: failed.join(' | ').slice(0, 300) });
  const names = join(open.map((c) => shortClass(c.name))), week = weekShort(plan.label);
  if (failed.length === open.length) { await reply('Sorry \u2014 we could not record your answer. Please use the APS Dashboard: ' + url); return; }
  await reply(r.kind === 'A'
    ? '\u0BA8\u0BA9\u0BCD\u0BB1\u0BBF ' + me.name + '! \u2705 Recorded: Available to take your class this week (' + week + ') \u2014 ' + names + '. \u2014 APS'
    : 'Recorded: \u274C Not available this week (' + week + ') \u2014 ' + names + '. Your Head Master will arrange another teacher. You can change this on the APS Dashboard: ' + url + ' \u2014 APS');
  log('answer recorded from WhatsApp: ' + r.email.split('@')[0] + ' ' + (r.kind === 'A' ? 'Available' : 'Not available') + ' (' + (open.length - failed.length) + ' class(es)).');
}
