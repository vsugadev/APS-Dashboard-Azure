/**
 * v0.63.0 Availability Text Follow-up (Azure only; Administration ▾). Teachers who have not yet answered this week's
 * 📅 Class Teacher Availability, with the mobile number written in their class section ("Teacher: Name📞[+1…]"), a ready
 * personal message, and an audit record of every text an Admin / HM / VP sends BY HAND through Google Voice. Azure sends nothing.
 *   weeklyConfirmTextAccess(token)                        → may this person open the tab, and record?
 *   weeklyConfirmTextList(token)                          → { usCa: [...], world: [...], audit: [...] } (their scope only)
 *   weeklyConfirmTextRecord(token, email, action, text)   → action 'sent' | 'skip' | 'undo' — Admin / Super Admin / HM / VP only
 * Who: Admin / Super Admin / BOD every teacher; HM / VP the teachers of their Nilai (HM & VP Access); BOD view + copy only.
 * The role, e-mail and scope always come from the server session — never from the browser.
 */
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import { hmvpRows, hmvpScope, BOD_ROLE } from '../../auth/roles';
import { normalizeEmail } from '../../lib/email';
import { apsIdOf, type ParticipationService, type TeacherWeek } from '../../participation/service';

type Who = { email: string; role: string };
const VIEW = ['admin', 'superadmin', 'headmaster', BOD_ROLE], RECORD = ['admin', 'superadmin', 'headmaster'];
const WAITING = ['PENDING', 'NEEDS_FOLLOW_UP'];
export const TEXT_EVENTS: Record<string, string> = { sent: 'TEXT_SENT', skip: 'TEXT_SKIPPED', undo: 'TEXT_UNDONE' };
const SKIP_REASONS = ['Already confirmed on the Dashboard', 'Contacted another way (call / message / e-mail)', 'Wrong or missing number', 'On leave / not teaching this week', 'Other'];
const inFlight = new Set<string>();

function svc(ctx: AppContext): ParticipationService {
  if (!ctx.participation || !ctx.cfg.availabilityText.enabled) throw new Error('Availability Text Follow-up is not switched on.');
  return ctx.participation;
}
/** null = may not open; else the Nilai scope (null inside = every class) and whether this person may record. */
async function accessOf(ctx: AppContext, s: Who): Promise<{ nilai: string[] | null; record: boolean; label: string } | null> {
  if (VIEW.indexOf(s.role) < 0) return null;
  const record = RECORD.indexOf(s.role) > -1;
  if (s.role !== 'headmaster') return { nilai: null, record, label: s.role === BOD_ROLE ? 'BOD (view only)' : s.role === 'superadmin' ? 'Super Admin' : 'Admin' };
  const sc = hmvpScope(ctx.cfg, s, await hmvpRows(ctx.data));
  if (sc && !sc.length) return null; // in HM & VP Access but not active / no class group
  return { nilai: sc, record, label: sc ? 'Head Master / VP · ' + sc.join(', ') : 'Head Master' };
}
const inScope = (nilai: string[] | null, r: TeacherWeek) => nilai === null || r.nilai.some((n) => nilai.indexOf(n) > -1);

/** The mobile number written in a class section: "Teacher: Name📞[+1…]" / "ஆசிரியர்: பெயர்📞: [+91…]". Returns '' when none ("TBD"). */
export function phoneFromSection(section: unknown): { phone: string; listedFor: string } {
  const s = String(section || '');
  const m = /(?:Teacher|ஆசிரியர்)\s*:\s*([^|[\u{1F4DE}]*)\u{1F4DE}?\s*:?\s*\[?\s*\u{1F4DE}?\s*(\+?\d[\d\-\s().]{6,}\d)/u.exec(s);
  if (!m) { const n = /(?:Teacher|ஆசிரியர்)\s*:\s*([^|[\u{1F4DE}]*)/u.exec(s); return { phone: '', listedFor: n ? n[1].trim() : '' }; }
  const digits = m[2].replace(/\D/g, ''), plus = m[2].trim().startsWith('+');
  const phone = plus ? '+' + digits : digits.length === 10 ? '+1' + digits : digits.length === 11 && digits[0] === '1' ? '+' + digits : '+' + digits;
  return { phone, listedFor: m[1].trim() };
}
export const isUsCa = (phone: string) => /^\+1\d{10}$/.test(phone);
/** "NILAI 1 - EA | FRI 6:30 - 8:00 PM EST | AY26-27" → "NILAI 1 - EA (Fri 6:30 PM ET)". */
export function shortClass(name: string): string {
  const m = /^(.*?)\s*\|\s*(MON|TUE|WED|THU|FRI|SAT|SUN)\s+([\d:]+)\s*-\s*[\d:]+\s*(AM|PM)/i.exec(String(name || ''));
  return m ? m[1].trim().replace(/\s+/g, ' ') + ' (' + m[2][0].toUpperCase() + m[2].slice(1).toLowerCase() + ' ' + m[3] + ' ' + m[4].toUpperCase() + ' ET)' : String(name || '').split('|')[0].trim();
}
/** "Week of Dec 17 - Dec 19, 2026" → "Dec 17–19". */
export function weekShort(label: string): string {
  const m = /^Week of (\w+) (\d+) - (\w+) (\d+)/.exec(String(label || ''));
  return m ? (m[1] === m[3] ? m[1] + ' ' + m[2] + '–' + m[4] : m[1] + ' ' + m[2] + ' – ' + m[3] + ' ' + m[4]) : String(label || '');
}
const join = (a: string[]) => (a.length < 2 ? a[0] || '' : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
export function textMessage(name: string, classes: string[], week: string, url: string): string {
  return 'Vanakkam ' + (String(name || '').trim() || 'Teacher') + '!\nPlease confirm your class availability for this week (' + week + ') for ' + join(classes) + '.\n' +
    'Login to APS Dashboard ' + url + '.\nThank you for all you do for our students!';
}

export function registerAvailText(reg: Registry): void {
  reg.register('weeklyConfirmTextAccess', async (ctx, [token]) => {
    if (!ctx.participation || !ctx.cfg.availabilityText.enabled) return { view: false, record: false };
    const s = await requireSession(ctx, token), a = await accessOf(ctx, s);
    return { view: !!a, record: !!(a && a.record), scopeLabel: a ? a.label : '' };
  });

  reg.register('weeklyConfirmTextList', async (ctx, [token]) => {
    const p = svc(ctx), s = await requireSession(ctx, token), a = await accessOf(ctx, s);
    if (!a) throw new Error('Availability Text Follow-up is for Admins, Head Masters, Vice Principals and BOD.');
    const weekId = p.currentWeek(), { plan, rows } = await p.sync(weekId), week = weekShort(plan.label), url = ctx.cfg.availabilityText.url;
    const mine = rows.filter((r) => WAITING.indexOf(r.status) > -1 && inScope(a.nilai, r));
    const plans = new Map(plan.teachers.map((t) => [t.email, t]));
    const events = (await p.d.store.events({ weekId, limit: 1000 })).filter((e) => /^TEXT_/.test(e.event));
    const emails = new Set(mine.map((r) => r.email));
    const last = new Map<string, { action: string; at: string; by: string; note: string }>();
    for (const e of events.slice().reverse()) { // oldest first; an undo clears the last record
      if (e.event === 'TEXT_UNDONE') last.delete(e.teacher);
      else last.set(e.teacher, { action: e.event === 'TEXT_SENT' ? 'sent' : 'skip', at: e.at, by: e.actor, note: e.event === 'TEXT_SKIPPED' ? e.reason : '' });
    }
    const list = mine.map((r) => {
      const t = plans.get(r.email), open = (t ? t.classes : []).filter((c) => !c.onLeave && c.status === 'pending');
      let ph = { phone: '', listedFor: '' };
      for (const c of open.concat(t ? t.classes : [])) { const x = phoneFromSection(c.section); if (x.phone) { ph = x; break; } if (!ph.listedFor) ph.listedFor = x.listedFor; }
      const classes = open.map((c) => shortClass(c.name));
      return { email: r.email, name: r.name, apsId: apsIdOf(r.email), status: r.status, label: r.label, classes, answered: r.answered, expected: r.expected,
        phone: ph.phone, listedFor: ph.listedFor, message: textMessage(r.name, classes, week, url), last: last.get(r.email) || null };
    });
    return {
      weekId, weekLabel: plan.label, week, deadline: p.schedule(weekId).deadline.toISOString(), scopeLabel: a.label, record: a.record,
      usCa: list.filter((x) => isUsCa(x.phone)), world: list.filter((x) => !isUsCa(x.phone)),
      audit: events.filter((e) => emails.has(e.teacher)).slice(0, 300).map((e) => ({ at: e.at, teacher: e.teacher, apsId: apsIdOf(e.teacher), action: e.event, by: e.actor, role: e.actorRole, text: e.reason })),
    };
  });

  reg.register('weeklyConfirmTextRecord', async (ctx, [token, emailIn, actionIn, textIn]) => {
    const p = svc(ctx), s = await requireSession(ctx, token), a = await accessOf(ctx, s);
    const email = normalizeEmail(emailIn), action = String(actionIn || ''), weekId = p.currentWeek();
    if (!a || !a.record) {
      await p.audit({ teacher: email || '', weekId, event: 'DENIED', actor: s.email, actorRole: s.role, source: 'Text follow-up', reason: 'text record', result: 'DENIED' });
      throw new Error(a ? 'BOD can view and copy; only Admin, Head Masters and Vice Principals can record.' : 'Availability Text Follow-up is for Admins, Head Masters, Vice Principals and BOD.');
    }
    if (!TEXT_EVENTS[action]) throw new Error('Unknown action.');
    if (!email) throw new Error('Choose a teacher.');
    const key = normalizeEmail(s.email) + '|' + email; if (inFlight.has(key)) throw new Error('Already being saved — please wait a moment.'); inFlight.add(key);
    try {
      const r = (await p.sync(weekId)).rows.find((x) => x.email === email);
      if (!r || !inScope(a.nilai, r)) throw new Error('Not one of your teachers this week.');
      if (action !== 'undo' && WAITING.indexOf(r.status) < 0) throw new Error(r.name + ' has already responded this week (' + r.label + ') — no text needed.');
      let reason = '';
      if (action === 'sent') {
        const t = String(textIn || '').replace(/\r\n/g, '\n').trim();
        if (t.length < 10) throw new Error('The message is empty — copy it into Google Voice first, then press Mark as sent.');
        const ph = (await p.plan(weekId)).teachers.find((x) => x.email === email);
        let phone = ''; for (const c of ph ? ph.classes : []) { const x = phoneFromSection(c.section); if (x.phone) { phone = x.phone; break; } }
        reason = ((phone ? phone + ' · ' : '') + t).slice(0, 400);
      } else if (action === 'skip') {
        reason = SKIP_REASONS.indexOf(String(textIn)) > -1 ? String(textIn) : 'Other';
      } else reason = 'Undo of the last record';
      await p.d.store.addEvent(p.event({ teacher: email, weekId, event: TEXT_EVENTS[action], prevStatus: r.status, newStatus: r.status, actor: normalizeEmail(s.email), actorRole: s.role,
        source: 'Text follow-up', reminderType: 'GOOGLE_VOICE', reason }));
      return { ok: true, name: r.name, action, at: new Date(p.now()).toISOString() };
    } finally { inFlight.delete(key); }
  });
}
