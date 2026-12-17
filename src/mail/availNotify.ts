/**
 * v0.61.0 — "Not Available to Take Classes" → e-mail to the class's VP / HM (Azure only; APS_AVAILABILITY_NA_EMAIL, default on).
 *
 * After a SUCCESSFUL save of the existing setTeacherAvailabilityStatus with status not_available (class card → 📅 Class Teacher
 * Availability → I'm Not Available), one e-mail goes to:
 *   To  — the VP / HM named on that class (Course Description / Classroom: classSupport roles VP / HM) and the active people of
 *         Admin Control › 🎖️ Head Master & Vice Principal Access whose Nilai covers the class (or ALL)
 *   CC  — the class teacher (Reply-To too, so the HM / VP can reply to the teacher)
 * The person who pressed the button is never e-mailed about their own click.
 *   need_hm_support (or no arrangement) → "Action needed: arrange an alternative teacher"
 *   parent_teacher_arranged / other     → "For your information" (a parent or someone else is covering)
 * Once per class + week + arrangement (a teacher pressing again does not send again; changing the arrangement does).
 * Never blocks or fails the save: a mail problem is logged (counts only, no e-mail addresses).
 */
import type { AppContext } from '../app/context';
import type { Course, HmVpAssignment } from '../data/types';
import { hmvpRows } from '../auth/roles';
import { normalizeEmail } from '../lib/email';
import { G } from '../gas/classes.generated';
import { createMailSender, type MailMessage, type SendResult } from './gmailSender';
import { weekIdFor, weekLabel, fridayOf, addDays, etText } from '../participation/time';

export const ALT_LABEL: Record<string, string> = {
  need_hm_support: 'Need HM Support (no alternative teacher yet)', parent_teacher_arranged: 'Parent Teacher Arranged',
  sub_teacher_arranged: 'Sub-Teacher Arranged', on_call_assigned: 'On-Call Teacher Assigned',
};
const DAY_OFFSET: Record<string, number> = { MON: -4, TUE: -3, WED: -2, THU: -1, FRI: 0, SAT: 1, SUN: 2 };
const sent = new Map<string, number>(); // class|week|arrangement → time (also guarded in Azure SQL when Weekly Availability is on)
export function resetAvailNotify(): void { sent.clear(); }

export interface NaDetails {
  course: Course; weekId: string; alternative: string; actor: { email: string; role: string; name?: string }; at: Date;
}
type Sender = { send(m: MailMessage): Promise<SendResult> };
const esc = (v: unknown) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);

/** The class teacher of record: the Description's PRIMARY_TEACHER, else the first Classroom teacher. */
export function classTeacherOf(c: Course): { email: string; name: string; phone: string } | null {
  const primary = (c.classSupport || []).find((s) => (s.roles || []).indexOf('PRIMARY_TEACHER') > -1 && s.email);
  const ts = (c.teachers || []).filter((t) => t.email);
  const t = (primary && ts.find((x) => normalizeEmail(x.email) === normalizeEmail(primary.email))) || ts.find((x) => !(x as any).supportRole) || ts[0];
  const email = normalizeEmail(t ? t.email : primary ? primary.email : '');
  if (!email) return null;
  return { email, name: String((t && t.name) || email.split('@')[0]), phone: String((t && (t as any).phone) || '') };
}
/** VP / HM named on the class + active HM & VP Access people for its Nilai (or ALL). */
export function recipientsFor(c: Course, hmvp: HmVpAssignment[]): { email: string; label: string }[] {
  const out = new Map<string, string>();
  for (const s of c.classSupport || []) {
    const r = (s.roles || []).filter((x) => x === 'VP' || x === 'HM');
    const e = normalizeEmail(s.email); if (r.length && e) out.set(e, r.join(' / ') + ' (this class)');
  }
  const nilai = String(G.extractNilaiFromCourseName_(c.name) || '');
  for (const a of hmvp) {
    if (!a.active || !a.email) continue;
    if (a.scope.indexOf('ALL') > -1 || (nilai && a.scope.indexOf(nilai) > -1)) { const e = normalizeEmail(a.email); if (!out.has(e)) out.set(e, a.role + (a.displayName ? ' · ' + a.displayName : '')); }
  }
  return Array.from(out, ([email, label]) => ({ email, label }));
}
/** "FRI 6:30 - 8:00 PM EST" → the date in this APS week and the time text. */
export function classWhen(name: string, weekId: string): { date: string; time: string } {
  const m = /\|\s*(MON|TUE|WED|THU|FRI|SAT|SUN)\s+([^|]+?)\s*(\||$)/i.exec(String(name || ''));
  if (!m) return { date: '', time: '' };
  const ymd = addDays(fridayOf(weekId), DAY_OFFSET[m[1].toUpperCase()]);
  const [y, mo, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d, 12)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return { date, time: m[2].replace(/\s*EST$/i, '') + ' ET' };
}

export function buildNaMail(x: NaDetails, to: { email: string; label: string }[], dashboardUrl: string): MailMessage {
  const c = x.course, t = classTeacherOf(c), when = classWhen(c.name, x.weekId), alt = x.alternative || 'need_hm_support';
  const action = alt === 'need_hm_support';
  const altText = ALT_LABEL[alt] || alt;
  const shortWhen = when.date ? ' · ' + when.date : '';
  const subject = (action ? 'Action needed: arrange an alternative teacher · ' : 'For your information: teacher not available, ' + (ALT_LABEL[alt] || alt) + ' · ') + c.name + shortWhen;
  const students = (c.students || []).length;
  const link = typeof c.link === 'string' && /^https:\/\//.test(c.link) ? c.link : '';
  const contacts = typeof c.section === 'string' ? c.section.trim() : '';
  const by = x.actor.email === (t && t.email) ? 'the class teacher' : (x.actor.name || x.actor.email) + ' (' + x.actor.role + ')';
  const rows: [string, string][] = [
    ['Class', c.name], ['Class date & time', [when.date, when.time].filter(Boolean).join(' · ') || '—'], ['Week', weekLabel(x.weekId)],
    ['Class teacher', t ? t.name + ' · ' + t.email + (t.phone ? ' · ' + t.phone : '') : '—'],
    ['Availability', 'Not Available to Take Classes'], ['Arrangement', altText], ['Marked by', by + ' · ' + etText(x.at)],
    ['Students', String(students)],
  ];
  if (contacts) rows.push(['Contacts (Google Classroom)', contacts]);
  if (link) rows.push(['Google Classroom', link]);
  rows.push(['Sent to', to.map((r) => r.label).join(', ')]);
  const td = 'padding:8px 10px;border-bottom:1px solid #eee;font-size:14px;vertical-align:top;';
  const table = '<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 14px;"><tbody>' +
    rows.map((r) => '<tr><td style="' + td + 'color:#5f6368;width:170px;">' + esc(r[0]) + '</td><td style="' + td + 'font-weight:600;">' + (r[0] === 'Google Classroom' ? '<a href="' + esc(r[1]) + '">Open the class</a>' : esc(r[1])) + '</td></tr>').join('') + '</tbody></table>';
  const P = (s: string) => '<p style="font-size:15px;line-height:1.55;margin:0 0 12px;">' + s + '</p>';
  const lead = action
    ? P('<b>' + esc(t ? t.name : 'The class teacher') + '</b> is <b>not available</b> to take this class and has asked for <b>HM support</b>. Please arrange an alternative teacher.')
    : P('<b>' + esc(t ? t.name : 'The class teacher') + '</b> is <b>not available</b> to take this class. Arrangement: <b>' + esc(altText) + '</b>. No action is needed unless that arrangement falls through.');
  const steps = action
    ? '<div style="background:#fdf2ec;border:1px solid #f3c9b4;border-left:5px solid #c4410f;border-radius:10px;padding:12px 16px;margin:0 0 14px;font-size:14px;line-height:1.6;"><b>How to arrange</b><ol style="margin:6px 0 0;padding-left:20px;">' +
      '<li>Find a substitute or on-call teacher, or merge the class for this session (Dashboard → Classes &amp; Teaching → Classes → <b>Temporary Class Coverage</b>).</li>' +
      '<li>On the class card → 📅 <b>Class Teacher Availability</b>, record what was arranged (<b>Sub-Teacher Arranged</b> or <b>On-Call Assigned</b>) so the class shows as covered.</li>' +
      '<li>Record the coverage in <b>Class Coverage Tracking</b>, and let the teacher and parents know.</li></ol></div>'
    : '';
  const body = P('Vanakkam,') + lead + table + steps +
    P('Thank you for supporting our teachers and students. You can reply to this e-mail to reach the class teacher.');
  const html = '<!doctype html><html><body style="margin:0;background:#f6f1f2;font-family:Arial,Helvetica,sans-serif;color:#202124;"><div style="max-width:640px;margin:0 auto;padding:18px;">' +
    '<div style="background:' + (action ? '#a83a0c' : '#7a0019') + ';color:#fff;border-radius:12px 12px 0 0;padding:14px 18px;font-size:18px;font-weight:700;">' + (action ? 'Alternative teacher needed' : 'Teacher not available — arranged') + '</div>' +
    '<div style="background:#fff;border-radius:0 0 12px 12px;padding:18px;">' + body +
    (dashboardUrl ? '<p style="margin:16px 0 6px;"><a href="' + esc(dashboardUrl) + '" style="display:inline-block;background:#7a0019;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:700;">OPEN APS DASHBOARD</a></p>' : '') +
    '<p style="font-size:14px;line-height:1.5;margin:16px 0 0;"><b>APS Tech Support Team</b><br>Avvaiyar Padasalai Tamil Virtual School</p>' +
    '<p style="font-size:12px;color:#6b6b6b;line-height:1.5;margin:14px 0 0;">Sent automatically when a class is marked "Not Available to Take Classes" on the APS Dashboard.</p></div></div></body></html>';
  const text = ['Vanakkam,', '', action ? (t ? t.name : 'The class teacher') + ' is not available to take this class and has asked for HM support. Please arrange an alternative teacher.'
    : (t ? t.name : 'The class teacher') + ' is not available to take this class. Arrangement: ' + altText + '.', '']
    .concat(rows.map((r) => r[0] + ': ' + r[1]))
    .concat(action ? ['', 'How to arrange: find a substitute / on-call teacher or merge the class (Classes > Temporary Class Coverage); then on the class card record Sub-Teacher Arranged or On-Call Assigned; record it in Class Coverage Tracking.'] : [])
    .concat(['', 'Dashboard: ' + dashboardUrl, '', 'APS Tech Support Team']).join('\n');
  return { to: to.map((r) => r.email), cc: t ? [t.email] : [], replyTo: t ? t.email : undefined, subject, html, text };
}

let mailer: Sender | null | undefined;
/** Called after a successful setTeacherAvailabilityStatus save. Never throws. */
export async function notifyNotAvailable(ctx: AppContext, actor: { email: string; role: string }, args: unknown[], deps: { mail?: Sender | null; now?: () => number } = {}): Promise<string> {
  try {
    if (!ctx.cfg.availNaEmail) return 'off';
    const courseId = String(args[0] || ''), status = String(args[1] || ''), alternative = String(args[2] || '');
    if (status !== 'not_available' || !courseId) return 'not-na';
    const now = new Date(deps.now ? deps.now() : Date.now()), weekId = weekIdFor(now);
    const key = weekId + '|' + courseId + '|' + (alternative || 'need_hm_support');
    const prev = sent.get(key); if (prev && now.getTime() - prev < 7 * 86_400_000) return 'already';
    const mail = deps.mail !== undefined ? deps.mail : (mailer === undefined ? (mailer = createMailSender(ctx.cfg, 'Avvaiyar Padasalai')) : mailer);
    if (!mail) { console.warn('[AvailNotify] not sent: Azure e-mail is off (AZURE_MAIL).'); return 'mail-off'; }
    const course = (await ctx.data.readCourses()).find((c) => String(c.id) === courseId);
    if (!course) return 'no-course';
    const me = normalizeEmail(actor.email);
    const to = recipientsFor(course, await hmvpRows(ctx.data)).filter((r) => r.email !== me);
    if (!to.length) { console.warn('[AvailNotify] class ' + courseId + ': no VP / HM to e-mail (none on the class or in HM & VP Access for its Nilai).'); return 'no-recipients'; }
    // once per class + week + arrangement across instances (Azure SQL), when Weekly Availability keeps records
    const store = ctx.participation && ctx.participation.d.store;
    const ev = { at: now.toISOString(), teacher: courseId, weekId, event: 'NA_NOTICE', prevStatus: '', newStatus: 'NOT_AVAILABLE', actor: me, actorRole: actor.role, source: 'Class card', reminderType: alternative || 'need_hm_support', reason: '', result: 'OK', error: '', dedupe: null as string | null };
    if (store && !(await store.claim('na|' + key, ev))) { sent.set(key, now.getTime()); return 'already'; }
    sent.set(key, now.getTime());
    const actorName = ((course.teachers || []).find((t) => normalizeEmail(t.email) === me) || {} as any).name;
    const m = buildNaMail({ course, weekId, alternative, actor: { email: me, role: actor.role, name: actorName }, at: now }, to, ctx.cfg.publicBaseUrl);
    if (m.cc && m.cc.length) m.cc = m.cc.filter((e) => to.every((r) => r.email !== e));
    const r = await mail.send(m);
    if (!r.ok) {
      sent.delete(key);
      if (store) await store.release('na|' + key, { ...ev, result: 'FAILED', error: String(r.error || r.mode).slice(0, 200) }).catch(() => undefined);
      console.warn('[AvailNotify] class ' + courseId + ': e-mail not sent (' + String(r.error || r.mode).slice(0, 80) + ').');
      return 'failed';
    }
    console.log('[AvailNotify] class ' + courseId + ' marked Not Available (' + (alternative || 'need_hm_support') + '): e-mail sent to ' + to.length + ' VP / HM.');
    return 'sent';
  } catch (e) {
    console.warn('[AvailNotify] not sent: ' + String((e as Error).message).slice(0, 120));
    return 'error';
  }
}
