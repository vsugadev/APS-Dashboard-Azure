/**
 * v0.67.0 SCHEDULED WhatsApp reminders (APS_WHATSAPP_AUTO, e.g. "THU 11:00" Eastern Time). At each slot the server sends the
 * Weekly Availability reminder to every teacher who has not answered and chose WhatsApp Opt In — the same rules as the Admin's
 * button (once per 12 h, test mode). Each slot runs once per week: the run is claimed in the audit (WHATSAPP_AUTO_RUN) first.
 */
import type { AppContext } from '../app/context';
import { sendReminders, waOf } from '../api/endpoints/availText';
import { whatsappMissing } from './core';

const WINDOW_MIN = 60; // a slot may still run up to an hour late (restart / deploy)
export function etParts(t: number): { dow: number; min: number } {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t));
  const g = (k: string) => (f.find((x) => x.type === k) || { value: '' }).value;
  return { dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday')), min: Number(g('hour')) * 60 + Number(g('minute')) };
}

export class WhatsAppAuto {
  private running = false; private lastNote = '';
  constructor(private ctx: AppContext, private log: (m: string) => void = (m) => console.log('[WhatsApp] ' + m)) {}
  /** The slot due now (or null). */
  due(now: number) {
    const et = etParts(now);
    return this.ctx.cfg.whatsapp.auto.find((s) => s.dow === et.dow && et.min >= s.h * 60 + s.m && et.min < s.h * 60 + s.m + WINDOW_MIN) || null;
  }
  async tick(now = Date.now()): Promise<{ ran: boolean; sent?: number; failed?: number; note?: string }> {
    const ctx = this.ctx, p = ctx.participation, slot = this.due(now);
    if (!slot || !p || this.running) return { ran: false };
    const miss = whatsappMissing(ctx.cfg.whatsapp);
    if (miss.length || !ctx.contact) { const n = 'scheduled reminder ' + slot.key + ' not sent: ' + (miss.length ? miss.join(', ') + ' missing' : 'My Contact Information is off'); if (n !== this.lastNote) { this.lastNote = n; this.log(n); } return { ran: false, note: n }; }
    this.running = true;
    try {
      const weekId = p.currentWeek(), key = weekId + ' ' + slot.key;
      const done = await p.d.store.events({ weekId, event: 'WHATSAPP_AUTO_RUN', limit: 200 });
      if (done.some((e) => e.reason === key)) return { ran: false };
      await p.d.store.addEvent(p.event({ teacher: '', weekId, event: 'WHATSAPP_AUTO_RUN', prevStatus: '', newStatus: '', actor: 'APS (scheduled)', actorRole: 'system', source: 'WhatsApp scheduled', reminderType: 'WHATSAPP', reason: key }));
      const { rows } = await p.sync(weekId);
      const emails: string[] = [];
      for (const r of rows) if (r.status === 'PENDING' || r.status === 'NEEDS_FOLLOW_UP') { if ((await waOf(ctx, r.email)).state === 'ready') emails.push(r.email); }
      const out = await sendReminders(ctx, emails, { email: 'APS (scheduled)', role: 'system' }, null, 'WhatsApp scheduled');
      this.log('scheduled reminder ' + key + ': ' + out.sent + ' sent, ' + out.failed + ' failed, ' + (emails.length - out.sent - out.failed) + ' skipped' + (out.test ? ' (TEST MODE — only the test number)' : '') + '.');
      return { ran: true, sent: out.sent, failed: out.failed };
    } finally { this.running = false; }
  }
  start(): void {
    if (!this.ctx.cfg.whatsapp.auto.length) return;
    const t = setInterval(() => { void this.tick().catch((e) => this.log('scheduled reminder failed: ' + String((e as Error).message || e).slice(0, 160))); }, 5 * 60_000);
    (t as any).unref?.();
    this.log('scheduled reminders on: ' + this.ctx.cfg.whatsapp.auto.map((s) => s.key).join(', ') + ' ET (teachers who have not answered and chose WhatsApp Opt In).');
  }
}
