/**
 * v0.59.0 Weekly Availability Participation & Confirmation (Azure only). Builds on the EXISTING Teacher Availability answers
 * (Teacher_Weekly_Availability, the "📅 Class Teacher Availability" class card) — it does not add a second availability system.
 *
 * Per teacher + week (one record, dbo.wa_week):
 *   PENDING          waiting for confirmation (before the deadline)
 *   CONFIRMED        every expected class answered, at least one "I'm Available"
 *   NOT_AVAILABLE    every expected class answered "I'm Not Available" (cover arranged / HM support asked) — a response, so it counts
 *   ADMIN_CONFIRMED  an Admin / Super Admin confirmed for the teacher (reason required)
 *   NEEDS_FOLLOW_UP  the deadline passed without an answer
 *   LATE_CONFIRMED   answered after the deadline (thank you — not counted as on time)
 *   ON_LEAVE         approved Apply-Leave covers every class that week — not expected, not counted
 * Participation rate = on-time responses (CONFIRMED / NOT_AVAILABLE / ADMIN_CONFIRMED) ÷ expected weeks, over the last 4 and 12 weeks
 * whose deadline has passed. Wording is volunteer-friendly on purpose (tests check the words that must never appear).
 */
import type { AvailabilityConfig } from '../config';
import type { HmVpAssignment } from '../data/types';
import type { MailMessage, SendResult } from '../mail/gmailSender';
import type { WaEvent, WaStore, WaWeek } from './store';
import type { PlanTeacher, WeekPlan } from './plan';
import { weekIdFor, weekSchedule, previousWeekId, etText, weekLabel, type WeekSchedule } from './time';

export const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Waiting for confirmation', CONFIRMED: 'Confirmed – available', NOT_AVAILABLE: 'Responded – not available this week',
  ADMIN_CONFIRMED: 'Confirmed by admin', NEEDS_FOLLOW_UP: 'Needs Follow-up', LATE_CONFIRMED: 'Confirmed after the deadline', ON_LEAVE: 'On approved leave',
};
const ON_TIME = ['CONFIRMED', 'NOT_AVAILABLE', 'ADMIN_CONFIRMED'];
const RESPONDED = ON_TIME.concat(['LATE_CONFIRMED']);
export type Stage = 'OPEN' | 'FRIENDLY' | 'FINAL' | 'MANUAL';
const STAGE_NO: Record<Stage, number> = { OPEN: 1, FRIENDLY: 2, FINAL: 3, MANUAL: 0 };

export interface ParticipationDeps {
  cfg: AvailabilityConfig; store: WaStore;
  plan(weekId: string): Promise<WeekPlan>;
  mail: { send(m: MailMessage): Promise<SendResult> } | null;
  hmvp(): Promise<HmVpAssignment[]>; headmasterEmails: string[];
  dashboardUrl: string; nilaiOf(courseName: string): string;
  now?: () => number; log?: (m: string) => void;
}
export interface TeacherWeek {
  email: string; name: string; apsId: string; weekId: string; status: string; label: string; expected: number; answered: number;
  classes: { id: string; name: string; nilai: string; section: string; status: string; onLeave: boolean }[]; nilai: string[];
  confirmedAt: string; confirmedBy: string; source: string; reason: string; reminderStage: number; lastReminderAt: string; followUpAt: string;
}

export const apsIdOf = (email: string) => { const m = /_aps([^@]+)@/i.exec(String(email || '')); return m ? m[1].toUpperCase() : ''; };
const iso = (ms: number) => new Date(ms).toISOString();

/** The status of one teacher this week from the class answers + the stored record. */
export function deriveStatus(t: PlanTeacher, prev: WaWeek | null, sch: WeekSchedule, nowMs: number): string {
  const exp = t.classes.filter((c) => !c.onLeave);
  if (!exp.length) return 'ON_LEAVE';
  const answered = exp.filter((c) => c.status === 'confirmed' || c.status === 'not_available');
  if (answered.length === exp.length) {
    if (prev && (prev.status === 'ADMIN_CONFIRMED' || prev.status === 'LATE_CONFIRMED')) return prev.status;
    if (prev && prev.status === 'NEEDS_FOLLOW_UP') return 'LATE_CONFIRMED';
    return answered.some((c) => c.status === 'confirmed') ? 'CONFIRMED' : 'NOT_AVAILABLE';
  }
  return nowMs >= sch.deadline.getTime() ? 'NEEDS_FOLLOW_UP' : 'PENDING';
}
export function categoryOf(rate: number | null, th: [number, number, number]): string {
  if (rate === null) return 'Not enough weeks yet';
  if (rate >= th[0]) return 'Excellent'; if (rate >= th[1]) return 'Strong'; if (rate >= th[2]) return 'Could Improve';
  return 'Friendly Follow-up Recommended';
}
export function rateOf(rows: WaWeek[], weeks: string[]): { rate: number | null; expected: number; onTime: number } {
  const set = new Set(weeks); let expected = 0, onTime = 0;
  for (const r of rows) { if (!set.has(r.weekId) || r.status === 'ON_LEAVE' || r.status === 'PENDING') continue; expected++; if (ON_TIME.indexOf(r.status) > -1) onTime++; }
  return { rate: expected ? Math.round((onTime / expected) * 100) : null, expected, onTime };
}

export class ParticipationService {
  private planMemo = new Map<string, { at: number; p: Promise<WeekPlan>; done?: boolean }>();
  private backfilledOn = '';
  private warnedOn = '';
  constructor(public d: ParticipationDeps) {}
  now(): number { return this.d.now ? this.d.now() : Date.now(); }
  log(m: string) { (this.d.log || ((x: string) => console.log(x)))('[WeeklyConfirm] ' + m); }
  schedule(weekId: string): WeekSchedule { return weekSchedule(weekId, this.d.cfg); }
  currentWeek(): string { return weekIdFor(new Date(this.now())); }
  /** Fresh reads at most once a minute (after a confirmation or any class-card availability save: dropped at once).
   *  v0.62.0: a plan 1–10 min old is answered at once while a fresh one is built in the background (the scheduler builds a
   *  fresh one every few minutes anyway). */
  plan(weekId: string, fresh = false): Promise<WeekPlan> {
    const m = this.planMemo.get(weekId), age = m ? this.now() - m.at : Infinity;
    if (!fresh && m && age < 60_000) return m.p;
    if (!fresh && m && m.done && age < 600_000) {
      if (!this.refreshing.has(weekId)) {
        this.refreshing.add(weekId); const at = this.now(), p = this.d.plan(weekId);
        p.then(() => { if (this.planMemo.get(weekId) === m) this.planMemo.set(weekId, { at, p, done: true }); }, () => { /* the old one stays */ })
          .finally(() => this.refreshing.delete(weekId));
      }
      return m.p;
    }
    const e: { at: number; p: Promise<WeekPlan>; done?: boolean } = { at: this.now(), p: this.d.plan(weekId) };
    this.planMemo.set(weekId, e);
    e.p.then(() => { e.done = true; }, () => { if (this.planMemo.get(weekId) === e) this.planMemo.delete(weekId); });
    return e.p;
  }
  private refreshing = new Set<string>();
  private syncMemo = new Map<string, { at: number; p: Promise<{ plan: WeekPlan; rows: TeacherWeek[] }> }>();
  forget(): void { this.planMemo.clear(); this.syncMemo.clear(); }
  /** v0.62.0: the banner of everyone who opens the dashboard within 20 s shares one sync (was one each, at the same time). */
  syncShared(weekId: string): Promise<{ plan: WeekPlan; rows: TeacherWeek[] }> {
    const m = this.syncMemo.get(weekId);
    if (m && this.now() - m.at < 20_000) return m.p;
    const e = { at: this.now(), p: this.sync(weekId) };
    this.syncMemo.set(weekId, e);
    e.p.catch(() => { if (this.syncMemo.get(weekId) === e) this.syncMemo.delete(weekId); });
    return e.p;
  }

  private view(t: PlanTeacher, w: WaWeek, weekId: string): TeacherWeek {
    const exp = t.classes.filter((c) => !c.onLeave);
    return { email: t.email, name: t.name, apsId: apsIdOf(t.email), weekId, status: w.status, label: STATUS_LABEL[w.status] || w.status, expected: exp.length,
      answered: exp.filter((c) => c.status !== 'pending').length,
      classes: t.classes.map((c) => ({ id: c.id, name: c.name, nilai: c.nilai, section: c.section, status: c.status, onLeave: c.onLeave })),
      nilai: Array.from(new Set(t.classes.map((c) => c.nilai).filter(Boolean))), confirmedAt: w.confirmedAt, confirmedBy: w.confirmedBy, source: w.source, reason: w.reason,
      reminderStage: w.reminderStage, lastReminderAt: w.lastReminderAt, followUpAt: w.followUpAt };
  }
  static storedView(w: WaWeek, nilaiOf: (n: string) => string): TeacherWeek {
    const names = w.classes ? w.classes.split(' ¦ ').filter(Boolean) : [];
    return { email: w.teacher, name: w.name, apsId: apsIdOf(w.teacher), weekId: w.weekId, status: w.status, label: STATUS_LABEL[w.status] || w.status, expected: names.length, answered: RESPONDED.indexOf(w.status) > -1 ? names.length : 0,
      classes: names.map((n) => ({ id: '', name: n, nilai: nilaiOf(n), section: '', status: '', onLeave: false })), nilai: Array.from(new Set(names.map(nilaiOf).filter(Boolean))),
      confirmedAt: w.confirmedAt, confirmedBy: w.confirmedBy, source: w.source, reason: w.reason, reminderStage: w.reminderStage, lastReminderAt: w.lastReminderAt, followUpAt: w.followUpAt };
  }
  event(x: Partial<WaEvent> & { teacher: string; weekId: string; event: string }): WaEvent {
    return { at: iso(this.now()), prevStatus: '', newStatus: '', actor: 'SYSTEM', actorRole: 'SYSTEM', source: 'Scheduler', reminderType: '', reason: '', result: 'OK', error: '', dedupe: null, ...x };
  }
  async audit(x: Partial<WaEvent> & { teacher: string; weekId: string; event: string }): Promise<void> {
    await this.d.store.addEvent(this.event(x)).catch((e) => this.log('audit not written: ' + String((e as Error).message).slice(0, 120)));
  }

  /** Brings the stored week up to date with the class answers (status changes are audited). Returns every expected teacher. */
  async sync(weekId: string, opts: { fresh?: boolean; source?: string } = {}): Promise<{ plan: WeekPlan; rows: TeacherWeek[] }> {
    const plan = await this.plan(weekId, !!opts.fresh), sch = this.schedule(weekId), nowMs = this.now();
    const stored = new Map((await this.d.store.weeksOf(weekId)).map((w) => [w.teacher, w]));
    const rows: TeacherWeek[] = [];
    for (const t of plan.teachers) {
      const prev = stored.get(t.email) || null;
      const status = deriveStatus(t, prev, sch, nowMs);
      const classes = t.classes.filter((c) => !c.onLeave).map((c) => c.name).join(' ¦ ').slice(0, 1000);
      const w: WaWeek = prev ? { ...prev } : { teacher: t.email, weekId, name: t.name, status: '', confirmedAt: '', confirmedBy: '', source: '', reason: '', reminderStage: 0, lastReminderAt: '', followUpAt: '', classes, updatedAt: '' };
      const changed = !prev || prev.status !== status || prev.name !== t.name || prev.classes !== classes;
      if (changed) {
        if (RESPONDED.indexOf(status) > -1 && (!prev || RESPONDED.indexOf(prev.status) < 0)) { w.confirmedAt = iso(nowMs); w.confirmedBy = w.confirmedBy || t.email; w.source = w.source && w.source !== 'Scheduler' ? w.source : opts.source || 'Class card'; }
        if (RESPONDED.indexOf(status) < 0) { w.confirmedAt = ''; w.confirmedBy = ''; if (prev && RESPONDED.indexOf(prev.status) > -1) { w.source = ''; w.reason = ''; } }
        w.status = status; w.name = t.name; w.classes = classes; w.updatedAt = iso(nowMs);
        await this.d.store.saveWeek(w);
        if (!prev || prev.status !== status) await this.audit({ teacher: t.email, weekId, event: 'STATUS', prevStatus: prev ? prev.status : '', newStatus: status, source: opts.source || 'Scheduler' });
      }
      rows.push(this.view(t, w, weekId));
    }
    return { plan, rows };
  }

  /** Every week shown: the current week live, earlier weeks from the stored records. */
  async weekRows(weekId: string): Promise<TeacherWeek[]> {
    if (weekId === this.currentWeek()) return (await this.sync(weekId)).rows;
    return (await this.d.store.weeksOf(weekId)).map((w) => ParticipationService.storedView(w, this.d.nilaiOf));
  }
  /** Weeks whose deadline has passed, newest first (n of them, ending at or before `weekId`). */
  finishedWeeks(n: number, weekId = this.currentWeek()): string[] {
    const out: string[] = []; let w = weekId;
    if (this.now() < this.schedule(w).deadline.getTime()) w = previousWeekId(w);
    while (out.length < n) { out.push(w); w = previousWeekId(w); }
    return out;
  }
  async rates(emails: string[] | null): Promise<Map<string, { r4: number | null; r12: number | null; category: string; weeks: number }>> {
    const w12 = this.finishedWeeks(12), w4 = w12.slice(0, 4);
    const all = await this.d.store.historyAll(w12[w12.length - 1]);
    const by = new Map<string, WaWeek[]>(); for (const r of all) { if (emails && emails.indexOf(r.teacher) < 0) continue; (by.get(r.teacher) || by.set(r.teacher, []).get(r.teacher)!).push(r); }
    const out = new Map<string, { r4: number | null; r12: number | null; category: string; weeks: number }>();
    for (const [e, rows] of by) { const a = rateOf(rows, w4), b = rateOf(rows, w12); out.set(e, { r4: a.rate, r12: b.rate, category: categoryOf(b.rate, this.d.cfg.thresholds), weeks: b.expected }); }
    return out;
  }

  /** Earlier weeks without records (first start): rebuilt once from the class answers. Weeks with no class answers at all
   *  (no school / before the term) are skipped, so nobody is marked for a week the school did not run. */
  async backfill(weeks = 12): Promise<number> {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    if (this.backfilledOn === today) return 0; this.backfilledOn = today;
    let n = 0;
    for (const wk of this.finishedWeeks(weeks).filter((w) => w !== this.currentWeek())) {
      if ((await this.d.store.weeksOf(wk)).length) continue;
      const key = 'backfill|' + wk;
      if (!(await this.d.store.claim(key, this.event({ teacher: '', weekId: wk, event: 'BACKFILL', source: 'Scheduler' })))) continue;
      try {
        const plan = await this.d.plan(wk);
        if (!plan.answered) { this.log(wk + ': no class answers that week — skipped (no school / before the term).'); continue; }
        const sch = this.schedule(wk);
        for (const t of plan.teachers) {
          const s = deriveStatus(t, null, sch, sch.deadline.getTime() + 1);
          const status = s === 'LATE_CONFIRMED' ? (t.classes.some((c) => c.status === 'confirmed') ? 'CONFIRMED' : 'NOT_AVAILABLE') : s;
          await this.d.store.saveWeek({ teacher: t.email, weekId: wk, name: t.name, status, confirmedAt: '', confirmedBy: RESPONDED.indexOf(status) > -1 ? t.email : '', source: 'Earlier week (rebuilt)', reason: '',
            reminderStage: 0, lastReminderAt: '', followUpAt: '', classes: t.classes.filter((c) => !c.onLeave).map((c) => c.name).join(' ¦ ').slice(0, 1000), updatedAt: iso(this.now()) });
          n++;
        }
      } catch (e) { await this.d.store.release(key, this.event({ teacher: '', weekId: wk, event: 'BACKFILL', result: 'FAILED', error: String((e as Error).message).slice(0, 200) })); throw e; }
    }
    if (n) this.log('rebuilt ' + n + ' earlier weekly record(s) from the class answers.');
    return n;
  }

  /** Sends one reminder e-mail once (claim → send → keep, or release on failure so a later run tries again). */
  async remind(t: TeacherWeek, stage: Stage, key: string, actor: { email: string; role: string }, plan: WeekPlan): Promise<'SENT' | 'DONE' | 'FAILED' | 'OFF'> {
    if (!this.d.mail) return 'OFF';
    const ev = this.event({ teacher: t.email, weekId: t.weekId, event: 'REMINDER', reminderType: stage, actor: actor.email, actorRole: actor.role, source: stage === 'MANUAL' ? 'Dashboard' : 'Scheduler', prevStatus: t.status, newStatus: t.status });
    if (!(await this.d.store.claim(key, ev))) return 'DONE';
    const sch = this.schedule(t.weekId);
    try {
      const m = reminderMail(t, stage, plan.label, etText(sch.deadline), this.d.dashboardUrl);
      const r = await this.d.mail.send(m);
      if (!r.ok) throw new Error(r.error || r.mode);
      const w = await this.d.store.getWeek(t.email, t.weekId);
      if (w) { w.reminderStage = Math.max(w.reminderStage, STAGE_NO[stage]); w.lastReminderAt = iso(this.now()); w.updatedAt = w.lastReminderAt; await this.d.store.saveWeek(w); }
      return 'SENT';
    } catch (e) {
      await this.d.store.release(key, { ...ev, result: 'FAILED', error: String((e as Error).message).slice(0, 200) });
      return 'FAILED';
    }
  }

  /** The scheduled run (every few minutes; safe to run again — every e-mail has its own one-time key). */
  async tick(): Promise<{ weekId: string; did: string[] }> {
    const did: string[] = [], nowMs = this.now(), weekId = this.currentWeek(), sch = this.schedule(weekId);
    if (!this.d.cfg.enabled) return { weekId, did: ['off'] };
    try { if (await this.backfill()) did.push('backfill'); } catch (e) { this.log('earlier weeks not rebuilt: ' + String((e as Error).message).slice(0, 160)); }
    if (nowMs < sch.open.getTime()) return { weekId, did: did.concat('before-open') };
    const { plan, rows } = await this.sync(weekId, { fresh: true });
    did.push('sync ' + rows.length);
    if (!this.d.cfg.reminders) return { weekId, did: did.concat('reminders off') };
    if (!this.d.mail) return { weekId, did: did.concat('mail off') };
    if (plan.appsScriptReminderOn) { // r166 reminder still on in Apps Script → never two reminder e-mails
      const today = new Date(nowMs).toISOString().slice(0, 10);
      if (this.warnedOn !== today) { this.warnedOn = today; this.log('reminder e-mails NOT sent: the Apps Script reminder is still on (Script Property APS_AVAIL_REMINDER_ENABLED = true). Switch it OFF to let Azure send.'); }
      return { weekId, did: did.concat('apps-script reminder on') };
    }
    const win = this.d.cfg.windowHours * 3_600_000;
    const stages: [Stage, Date][] = [['OPEN', sch.open], ['FRIENDLY', sch.friendly], ['FINAL', sch.final]];
    for (const [stage, at] of stages) {
      if (nowMs < at.getTime() || nowMs >= at.getTime() + win || nowMs >= sch.deadline.getTime()) continue;
      let sent = 0, failed = 0;
      for (const t of rows.filter((x) => x.status === 'PENDING')) {
        const r = await this.remind(t, stage, 'mail|' + stage + '|' + weekId + '|' + t.email, { email: 'SYSTEM', role: 'SYSTEM' }, plan);
        if (r === 'SENT') sent++; if (r === 'FAILED') failed++;
      }
      did.push(stage + ' ' + sent + (failed ? ' (' + failed + ' failed)' : ''));
      if (sent || failed) this.log(stage + ' e-mail for ' + weekId + ': ' + sent + ' sent' + (failed ? ', ' + failed + ' not sent (tried again on the next run)' : '') + '.');
    }
    if (nowMs >= sch.deadline.getTime() && nowMs < sch.deadline.getTime() + 48 * 3_600_000) did.push(...(await this.afterDeadline(weekId, rows, plan)));
    return { weekId, did };
  }

  /** Once per week after the deadline: follow-up date on each record, one notice per HM / VP (their classes only), one admin summary. */
  async afterDeadline(weekId: string, rows: TeacherWeek[], plan: WeekPlan): Promise<string[]> {
    const did: string[] = [], follow = rows.filter((r) => r.status === 'NEEDS_FOLLOW_UP');
    for (const r of follow) {
      if (r.followUpAt) continue;
      const w = await this.d.store.getWeek(r.email, weekId); if (!w) continue;
      w.followUpAt = iso(this.now()); w.updatedAt = w.followUpAt; await this.d.store.saveWeek(w); r.followUpAt = w.followUpAt;
    }
    const mail = this.d.mail!;
    const sendOnce = async (key: string, to: string, m: MailMessage, kind: string) => {
      const ev = this.event({ teacher: to, weekId, event: kind, source: 'Scheduler', reminderType: kind });
      if (!(await this.d.store.claim(key, ev))) return false;
      try { const r = await mail.send(m); if (!r.ok) throw new Error(r.error || r.mode); return true; }
      catch (e) { await this.d.store.release(key, { ...ev, result: 'FAILED', error: String((e as Error).message).slice(0, 200) }); return false; }
    };
    // HM / VP: active rows of HM & VP Access (their Nilai), plus HEADMASTER_EMAILS (every class)
    const leaders = new Map<string, { name: string; scope: string[] | null; role: string }>();
    for (const e of this.d.headmasterEmails) leaders.set(e.toLowerCase(), { name: '', scope: null, role: 'HM' });
    for (const a of await this.d.hmvp()) if (a.active && a.email) leaders.set(a.email, { name: a.displayName, scope: a.scope.indexOf('ALL') > -1 ? null : a.scope, role: a.role });
    let notices = 0;
    for (const [email, l] of leaders) {
      const mine = follow.filter((r) => l.scope === null || r.nilai.some((n) => l.scope!.indexOf(n) > -1));
      if (!mine.length) continue;
      if (await sendOnce('hmvp|' + weekId + '|' + email, email, leaderMail(l.name || email.split('@')[0], l.role, mine, plan.label, this.d.dashboardUrl, email), 'HMVP_NOTICE')) notices++;
    }
    if (notices) did.push('hm/vp notices ' + notices);
    if (this.d.cfg.adminEmails.length) {
      const prev = (await this.d.store.weeksOf(previousWeekId(weekId))).map((w) => ParticipationService.storedView(w, this.d.nilaiOf));
      const m = adminSummaryMail(rows, prev, plan.label, this.d.dashboardUrl, this.d.cfg.adminEmails);
      if (await sendOnce('admin|' + weekId, this.d.cfg.adminEmails.join(','), m, 'ADMIN_SUMMARY')) did.push('admin summary');
    }
    return did;
  }
}

/* ───────────── e-mails (plain, warm wording; every value escaped) ───────────── */
const esc = (s: unknown) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);
function shell(title: string, body: string, url: string, button: string): string {
  return '<!doctype html><html><body style="margin:0;background:#f6f1f2;font-family:Arial,Helvetica,sans-serif;color:#202124;">' +
    '<div style="max-width:620px;margin:0 auto;padding:18px;"><div style="background:#7a0019;color:#fff;border-radius:12px 12px 0 0;padding:14px 18px;font-size:18px;font-weight:700;">' + esc(title) + '</div>' +
    '<div style="background:#fff;border-radius:0 0 12px 12px;padding:18px;">' + body +
    (url ? '<p style="margin:18px 0 6px;"><a href="' + esc(url) + '" style="display:inline-block;background:#7a0019;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:700;">' + esc(button) + '</a></p>' : '') +
    '<p style="font-size:14px;line-height:1.5;margin:16px 0 0;">With gratitude,<br><b>APS Tech Support Team</b><br>Avvaiyar Padasalai Tamil Virtual School</p>' +
    '<p style="font-size:12px;color:#6b6b6b;line-height:1.5;margin:14px 0 0;">This mailbox is not monitored — for help use <b>Raise Service Request</b> in the dashboard.</p></div></div></body></html>';
}
const P = (t: string) => '<p style="font-size:15px;line-height:1.55;margin:0 0 12px;">' + t + '</p>';
function classTable(t: TeacherWeek): string {
  const td = 'padding:8px 10px;border-bottom:1px solid #eee;font-size:14px;';
  return '<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 14px;"><tbody>' +
    t.classes.filter((c) => !c.onLeave).map((c) => '<tr><td style="' + td + 'font-weight:700;">' + esc(c.name) + '</td><td style="' + td + '">' + (c.status === 'pending' || !c.status ? '⚪ Waiting' : c.status === 'confirmed' ? '🟢 Confirmed' : '🟡 Responded') + '</td></tr>').join('') + '</tbody></table>';
}
export function reminderMail(t: TeacherWeek, stage: Stage, label: string, deadline: string, url: string): MailMessage {
  const name = t.name || t.email;
  const subject = stage === 'OPEN' ? 'Weekly availability check-in · ' + label
    : stage === 'FINAL' ? 'Final friendly reminder: please confirm your availability · ' + label
      : 'Friendly reminder: please confirm your availability · ' + label;
  const lead = stage === 'OPEN' ? 'Thank you for everything you do for our students! The weekly availability check-in for <b>' + esc(label) + '</b> is now open.'
    : stage === 'FINAL' ? 'A last gentle reminder — we have not yet received your availability for <b>' + esc(label) + '</b>. It only takes one click.'
      : stage === 'MANUAL' ? 'Your Head Master / Vice Principal asked us to send a gentle reminder about your availability for <b>' + esc(label) + '</b>.'
        : 'Just a friendly reminder to confirm your availability for <b>' + esc(label) + '</b>.';
  const body = P('Vanakkam <b>' + esc(name) + '</b>,') + P(lead) + classTable(t) +
    P('Please open the APS Dashboard and press <b>“Click to Confirm – I’m Available”</b> on the banner at the top. Please confirm by <b>' + esc(deadline) + '</b>.') +
    '<div style="background:#f6f8fc;border-radius:8px;padding:10px 14px;margin:0 0 12px;font-size:14px;line-height:1.55;"><b>Not able to take class this week?</b> No problem — on your class card choose 📅 <b>Class Teacher Availability → I’m Not Available</b>, then <b>Parent Teacher Arranged</b> or <b>Need HM Support</b>. That counts as your response too.</div>' +
    P('Reminders stop as soon as you respond. Thank you for your time and care! 🙏');
  const text = ['Vanakkam ' + name + ',', '', lead.replace(/<[^>]+>/g, ''), ''].concat(t.classes.filter((c) => !c.onLeave).map((c) => '• ' + c.name))
    .concat(['', 'Open the APS Dashboard (' + url + ') and press "Click to Confirm – I\'m Available" on the banner. Please confirm by ' + deadline + '.',
      'Not able to take class this week? On your class card choose Class Teacher Availability → I\'m Not Available → Parent Teacher Arranged or Need HM Support.', '', 'With gratitude,', 'APS Tech Support Team']).join('\n');
  return { to: [t.email], subject, html: shell('Weekly availability check-in', body, url, 'OPEN APS DASHBOARD'), text };
}
function leaderMail(name: string, role: string, list: TeacherWeek[], label: string, url: string, to: string): MailMessage {
  const td = 'padding:8px 10px;border-bottom:1px solid #eee;font-size:14px;vertical-align:top;';
  const rows = list.map((r) => '<tr><td style="' + td + 'font-weight:700;">' + esc(r.name) + '<div style="font-weight:400;color:#5f6368;font-size:12px;">' + esc(r.email) + '</div></td><td style="' + td + '">' + r.classes.filter((c) => !c.onLeave).map((c) => esc(c.name)).join('<br>') + '</td></tr>').join('');
  const body = P('Vanakkam <b>' + esc(name) + '</b>,') +
    P('The weekly availability check-in for <b>' + esc(label) + '</b> has closed. The teacher(s) below in your classes have not responded yet. A kind personal check-in usually helps — they may simply have missed the e-mails.') +
    '<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 14px;"><tbody>' + rows + '</tbody></table>' +
    P('In the dashboard: <b>Weekly Availability → Teachers Needing Friendly Follow-up</b> (you can send a friendly reminder from there). Thank you for supporting our teachers!');
  const text = ['Vanakkam ' + name + ',', '', 'The weekly availability check-in for ' + label + ' has closed. These teachers in your classes have not responded yet:']
    .concat(list.map((r) => '• ' + r.name + ' (' + r.email + ') — ' + r.classes.filter((c) => !c.onLeave).map((c) => c.name).join('; ')))
    .concat(['', 'Dashboard: Weekly Availability → Teachers Needing Friendly Follow-up (' + url + ').', '', 'With gratitude,', 'APS Tech Support Team']).join('\n');
  return { to: [to], subject: 'Teachers who may need a friendly follow-up · ' + label + (role ? ' (' + role + ')' : ''), html: shell('Weekly availability follow-up', body, url, 'OPEN APS DASHBOARD'), text };
}
export function summaryOf(rows: TeacherWeek[]): Record<string, number> & { rate: number | null } {
  const c: Record<string, number> = { expected: 0, CONFIRMED: 0, NOT_AVAILABLE: 0, ADMIN_CONFIRMED: 0, LATE_CONFIRMED: 0, NEEDS_FOLLOW_UP: 0, PENDING: 0, ON_LEAVE: 0 };
  for (const r of rows) { c[r.status] = (c[r.status] || 0) + 1; if (r.status !== 'ON_LEAVE') c.expected++; }
  const decided = c.expected - c.PENDING, onTime = c.CONFIRMED + c.NOT_AVAILABLE + c.ADMIN_CONFIRMED;
  return Object.assign(c, { responded: onTime + c.LATE_CONFIRMED, rate: decided > 0 ? Math.round((onTime / decided) * 100) : null as number | null }) as any;
}
function adminSummaryMail(rows: TeacherWeek[], prev: TeacherWeek[], label: string, url: string, to: string[]): MailMessage {
  const a = summaryOf(rows), b = summaryOf(prev);
  const pct = (x: number | null) => (x === null ? '—' : x + '%');
  const td = 'padding:7px 10px;border-bottom:1px solid #eee;font-size:14px;';
  const line = (k: string, lab: string) => '<tr><td style="' + td + '">' + lab + '</td><td style="' + td + 'text-align:right;font-weight:700;">' + (a as any)[k] + '</td><td style="' + td + 'text-align:right;color:#5f6368;">' + (prev.length ? (b as any)[k] : '—') + '</td></tr>';
  const follow = rows.filter((r) => r.status === 'NEEDS_FOLLOW_UP');
  const body = P('Vanakkam,') + P('Here is the weekly availability summary for <b>' + esc(label) + '</b>.') +
    '<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 14px;"><tr style="background:#f8f5f0;"><th style="' + td + 'text-align:left;"></th><th style="' + td + 'text-align:right;">This week</th><th style="' + td + 'text-align:right;">Previous week</th></tr>' +
    '<tr><td style="' + td + '"><b>Participation rate</b></td><td style="' + td + 'text-align:right;font-weight:700;">' + pct(a.rate) + '</td><td style="' + td + 'text-align:right;color:#5f6368;">' + (prev.length ? pct(b.rate) : '—') + '</td></tr>' +
    line('expected', 'Teachers expected') + line('CONFIRMED', 'Confirmed – available') + line('NOT_AVAILABLE', 'Responded – not available') + line('ADMIN_CONFIRMED', 'Confirmed by admin') +
    line('LATE_CONFIRMED', 'Confirmed after the deadline') + line('NEEDS_FOLLOW_UP', 'Needs Follow-up') + line('ON_LEAVE', 'On approved leave') + '</table>' +
    (follow.length ? P('<b>Teachers needing a friendly follow-up (' + follow.length + '):</b><br>' + follow.map((r) => esc(r.name) + ' — ' + esc(r.classes.filter((c) => !c.onLeave).map((c) => c.name).join('; '))).join('<br>')) : P('Every expected teacher responded this week — wonderful! 🎉'));
  const text = ['Weekly availability summary — ' + label, '', 'Participation rate: ' + pct(a.rate) + ' (previous week ' + (prev.length ? pct(b.rate) : '—') + ')',
    'Teachers expected: ' + a.expected, 'Confirmed – available: ' + a.CONFIRMED, 'Responded – not available: ' + a.NOT_AVAILABLE, 'Confirmed by admin: ' + a.ADMIN_CONFIRMED,
    'Confirmed after the deadline: ' + a.LATE_CONFIRMED, 'Needs Follow-up: ' + a.NEEDS_FOLLOW_UP, 'On approved leave: ' + a.ON_LEAVE, '']
    .concat(follow.map((r) => '• ' + r.name + ' (' + r.email + ')')).concat(['', 'Dashboard: ' + url]).join('\n');
  return { to, subject: 'Weekly availability summary · ' + label, html: shell('Weekly availability summary', body, url, 'OPEN APS DASHBOARD'), text };
}
export { weekLabel };
