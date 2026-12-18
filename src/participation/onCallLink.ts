/**
 * v0.64.0 On-Call link (Azure only). When an On-Call (temporary) teacher is assigned to a class for this week's class date
 * (Classes ▸ Temp Teacher), the class's 📅 Class Teacher Availability becomes "Not Available → 🟣 On-Call Assigned" and
 * 🧾 Class Coverage Tracking records how EVERY Not Available class this week is handled:
 *   On-Call Assigned → On-Call Teacher Assigned · Parent Teacher Arranged → Parent Volunteer Assigned ·
 *   Sub-Teacher Arranged → Substitute Assigned · Need HM Support / no arrangement → Pending Coverage.
 * Rules (decided with the APS admin, 12/18):
 *  - The Primary Teacher's own "Available" answer is kept (an on-call teacher is sometimes extra help).
 *  - Coverage records written by a person are never changed; only records this link wrote ("Auto · …") follow the class.
 *  - A cancelled / ended assignment undoes ONLY the availability change this link made (back to the earlier answer).
 *  - No new e-mail (Temp Teacher already notifies everyone; the "Not Available" e-mail is not sent for these automatic saves).
 * Every save goes through the EXISTING setTeacherAvailabilityStatus / saveClassCoverage (same checks, audit and history), as the
 * person who made the Temp Teacher assignment when they are Admin / HM / VP, otherwise as APS_ONCALL_LINK_ACTOR (an Admin).
 * Runs every few minutes and right after a Temp Teacher / availability save on Azure. Reads only; writes through the saves.
 */
import type { AppContext } from '../app/context';
import type { Registry } from '../api/registry';
import { gasRun } from '../api/endpoints/classes';
import { roleFromListsAndHmVp, hmvpRows } from '../auth/roles';
import { normalizeEmail } from '../lib/email';
import { REQUEST, newRequest } from '../app/requestContext';
import { NeedData } from '../gas/runtime';

/** Session tokens of the link's own saves (writes.ts sends no "Not Available" e-mail for them). */
export const SYSTEM_TOKENS = new Set<string>();
export const AUTO_PREFIX = 'Auto · ';
const OPEN_TTM = ['SCHEDULED', 'ACTIVE'];

export interface LinkClass {
  courseId: string; name: string; teacherEmail: string; date: string;
  avail: { status: string; alternative: string; updatedBy: string };
  ttm: { id: string; name: string; apsId: string; start: string; removal: string; createdBy: string } | null;
  cct: { status: string; action: string; updatedBy: string } | null;
}
export interface LinkPlan { weekId: string; classes: LinkClass[] }

/** Runs with the Code.gs scope (inside gasRun): this week's ACTIVE classes of the year, their answer, open Temp Teacher rows, coverage records. */
export function linkPlanWithScope(S: any, allCourses: any[], nowDate: Date): LinkPlan {
  const weekId = String(S.getCurrentWeekId_(nowDate)), cfg = S.ctaConfig_();
  const map = S.readTeacherAvailabilityMap_() || {};
  let cct: Record<string, any> = {};
  try { cct = S.cctReadRecords_(weekId) || {}; } catch (e) { if (e instanceof NeedData) throw e; cct = {}; } // no coverage sheet yet
  const ttmBy: Record<string, any[]> = {};
  for (const r of S.ttmRows_() || []) if (OPEN_TTM.indexOf(String(r.Status)) > -1) (ttmBy[String(r.Classroom_ID)] = ttmBy[String(r.Classroom_ID)] || []).push(r);
  const out: LinkClass[] = [];
  for (const c of allCourses || []) {
    if (!S.ctaAyMatch_(c.name, cfg.academicYear) || (c.courseState && c.courseState !== 'ACTIVE')) continue;
    const day = (S.examQpParseClassName_(c.name) || {}).dayOfWeek, date = String(S.apsClassDateInWeek_(weekId, day) || '');
    if (!date || S.apsLeaveSkip_('TEACHER_AVAILABILITY', date)) continue; // school leave this week: nothing to cover
    const t = S.primaryTeacherOf_(c); if (!t || !t.email) continue;
    const a = map[weekId + '|' + String(c.id)];
    const cover = (ttmBy[String(c.id)] || []).filter((r) => String(r.Start_Date) <= date && date <= String(r.Removal_Date || r.Start_Date))[0];
    const rec = cct[weekId + '|' + String(c.id)];
    out.push({ courseId: String(c.id), name: String(c.name || ''), teacherEmail: normalizeEmail(t.email), date,
      avail: { status: a ? String(a.status || 'pending') : 'pending', alternative: a ? String(a.alternative || '') : '', updatedBy: a ? normalizeEmail(a.updatedByEmail) : '' },
      ttm: cover ? { id: String(cover.Assignment_ID), name: String(cover.Temp_Teacher_Name || ''), apsId: String(cover.Temp_Teacher_APSID || ''), start: String(cover.Start_Date), removal: String(cover.Removal_Date), createdBy: normalizeEmail(cover.Created_By_Email) } : null,
      cct: rec && rec.status ? { status: String(rec.status), action: String(rec.action || ''), updatedBy: normalizeEmail(rec.updatedBy) } : null });
  }
  return { weekId, classes: out };
}

const mdy = (ymd: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd); return m ? m[2] + '/' + m[3] + '/' + m[1] : ymd; };
/** How a Not Available class is handled → its Coverage Status (null = not a coverage issue). */
export function coverageFor(avail: { status: string; alternative: string }, ttm: LinkClass['ttm']): { status: string; action: string } | null {
  if (avail.status !== 'not_available') return null;
  switch (avail.alternative) {
    case 'on_call_assigned': return { status: 'ON_CALL_TEACHER_ASSIGNED', action: AUTO_PREFIX + (ttm ? 'On-call teacher ' + ttm.name + (ttm.apsId ? ' (' + ttm.apsId + ')' : '') + ' assigned ' + mdy(ttm.start) + ' – ' + mdy(ttm.removal) + ' (Temp Teacher)' : 'Class Teacher Availability: Alternative: On-Call Assigned') };
    case 'parent_teacher_arranged': return { status: 'PARENT_VOLUNTEER_ASSIGNED', action: AUTO_PREFIX + 'Class Teacher Availability: Parent Teacher Arranged' };
    case 'sub_teacher_arranged': return { status: 'SUBSTITUTE_ASSIGNED', action: AUTO_PREFIX + 'Class Teacher Availability: Sub-Teacher Arranged' };
    default: return { status: 'PENDING_COVERAGE', action: AUTO_PREFIX + 'Class Teacher Availability: Need HM Support — waiting for an alternative teacher' };
  }
}
export interface PrevAuto { prevStatus: string; prevAlt: string; actor: string }
export interface LinkStep { courseId: string; kind: 'avail' | 'undo' | 'cct'; actor: 'creator' | 'system'; args: unknown[]; why: string }

/** What to change for one class (pure). `prev` = the link's last availability change for this class this week, if any. */
export function decide(c: LinkClass, prev: PrevAuto | null, systemEmail: string): LinkStep[] {
  const steps: LinkStep[] = [];
  let avail = { ...c.avail };
  const isOnCall = avail.status === 'not_available' && avail.alternative === 'on_call_assigned';
  if (c.ttm && avail.status !== 'confirmed' && !isOnCall) { // the Primary Teacher's own "Available" is kept
    steps.push({ courseId: c.courseId, kind: 'avail', actor: 'creator', args: [c.courseId, 'not_available', 'on_call_assigned'], why: 'On-call teacher ' + c.ttm.name + ' assigned' });
    avail = { status: 'not_available', alternative: 'on_call_assigned', updatedBy: '' };
  } else if (!c.ttm && isOnCall && prev && avail.updatedBy && avail.updatedBy === prev.actor) { // assignment cancelled / ended: undo only the link's own change
    const back = prev.prevStatus === 'not_available' ? [c.courseId, 'not_available', prev.prevAlt || 'need_hm_support'] : [c.courseId, prev.prevStatus === 'confirmed' ? 'confirmed' : 'pending', ''];
    steps.push({ courseId: c.courseId, kind: 'undo', actor: 'system', args: back, why: 'On-call assignment no longer covers ' + c.date });
    avail = { status: String(back[1]), alternative: String(back[2] || ''), updatedBy: '' };
  }
  const want = coverageFor(avail, c.ttm);
  const auto = !c.cct || c.cct.action.indexOf(AUTO_PREFIX) === 0; // a person's record is never changed
  if (auto) {
    if (want && (!c.cct || c.cct.status !== want.status || c.cct.action !== want.action))
      steps.push({ courseId: c.courseId, kind: 'cct', actor: want.status === 'ON_CALL_TEACHER_ASSIGNED' && c.ttm ? 'creator' : 'system', args: [{ courseId: c.courseId, status: want.status, action: want.action.slice(0, 300) }], why: want.status });
    else if (!want && c.cct) steps.push({ courseId: c.courseId, kind: 'cct', actor: 'system', args: [{ courseId: c.courseId, status: '', action: '' }], why: 'no longer a coverage issue' });
  }
  void systemEmail;
  return steps;
}

export class OnCallLink {
  private running = false; private again = false;
  lastRun: { at: string; changed: number; failed: number; note: string } | null = null;
  constructor(private ctx: AppContext, private reg: Registry, private log: (m: string) => void = (m) => console.log('[OnCall] ' + m)) {}

  /** Re-check soon (after a Temp Teacher / availability save), reading that person's own change from Google. */
  soon(byEmail: string | null, delayMs = 3000): void {
    setTimeout(() => { void REQUEST.run({ ...newRequest(), email: byEmail }, () => this.run()); }, delayMs).unref?.();
  }

  async run(): Promise<{ changed: number; failed: number }> {
    if (this.running) { this.again = true; return { changed: 0, failed: 0 }; }
    this.running = true;
    try { return await this.once(); }
    finally { this.running = false; if (this.again) { this.again = false; setTimeout(() => { void this.run(); }, 1000).unref?.(); } }
  }

  private async once(): Promise<{ changed: number; failed: number }> {
    const ctx = this.ctx, p = ctx.participation; if (!p) return { changed: 0, failed: 0 };
    const sysEmail = normalizeEmail(ctx.cfg.onCallLink.actor || ctx.cfg.adminEmails[0] || '');
    const hmvp = await hmvpRows(ctx.data), sysRole = roleFromListsAndHmVp(ctx.cfg, sysEmail, hmvp);
    if (!sysEmail || (sysRole !== 'admin' && sysRole !== 'superadmin')) { this.note('not run: APS_ONCALL_LINK_ACTOR must be an Admin e-mail'); return { changed: 0, failed: 0 }; }
    const courses = await ctx.data.readCourses();
    const plan = await gasRun(ctx, null, (S) => linkPlanWithScope(S, courses, new Date()), { key: 'onCallLink' });
    const events = await p.d.store.events({ weekId: plan.weekId, event: 'ONCALL_AUTO', limit: 1000 });
    const prevOf = (id: string): PrevAuto | null => {
      for (const e of events) { try { const x = JSON.parse(e.reason); if (x && x.c === id) return { prevStatus: String(x.s || 'pending'), prevAlt: String(x.a || ''), actor: normalizeEmail(e.actor) }; } catch { /* skip */ } }
      return null;
    };
    const tokens = new Map<string, string>();
    const tokenFor = async (email: string, role: string) => {
      const k = email + '|' + role; let t = tokens.get(k);
      if (!t) { t = await ctx.sessions.create({ email, role }); SYSTEM_TOKENS.add(t); tokens.set(k, t); }
      return t;
    };
    let changed = 0, failed = 0;
    try {
      for (const c of plan.classes) {
        for (const st of decide(c, prevOf(c.courseId), sysEmail)) {
          const creator = st.actor === 'creator' && c.ttm ? c.ttm.createdBy : '', cRole = creator ? roleFromListsAndHmVp(ctx.cfg, creator, hmvp) : null;
          const tries: [string, string][] = creator && cRole && ['admin', 'superadmin', 'headmaster'].indexOf(cRole) > -1 ? [[creator, cRole], [sysEmail, sysRole!]] : [[sysEmail, sysRole!]];
          let done = false, lastErr = '';
          for (const [email, role] of tries) {
            const token = await tokenFor(email, role);
            const fn = st.kind === 'cct' ? 'saveClassCoverage' : 'setTeacherAvailabilityStatus';
            const args = st.kind === 'cct' ? [token, { ...(st.args[0] as object), weekId: plan.weekId, requestId: 'oncall-' + plan.weekId + '-' + c.courseId + '-' + Date.now() }] : [token, ...st.args];
            const r = await this.reg.call(ctx, fn, args);
            if ('err' in r) { lastErr = r.err; continue; }
            done = true; changed++;
            if (st.kind === 'avail') await p.d.store.addEvent(p.event({ teacher: c.teacherEmail, weekId: plan.weekId, event: 'ONCALL_AUTO', actor: email, actorRole: role, source: 'On-Call link', reason: JSON.stringify({ c: c.courseId, s: c.avail.status, a: c.avail.alternative }).slice(0, 400) }));
            if (st.kind === 'undo') await p.d.store.addEvent(p.event({ teacher: c.teacherEmail, weekId: plan.weekId, event: 'ONCALL_UNDO', actor: email, actorRole: role, source: 'On-Call link', reason: JSON.stringify({ c: c.courseId }).slice(0, 400) }));
            this.log(c.name.split('|')[0].trim() + ': ' + (st.kind === 'cct' ? 'coverage → ' + st.why : st.why + (st.kind === 'undo' ? ' — availability restored' : ' — availability → On-Call Assigned')) + ' (as ' + role + ').');
            break;
          }
          if (!done) { failed++; this.log(c.name.split('|')[0].trim() + ': ' + st.kind + ' not saved — ' + lastErr.slice(0, 140)); }
        }
      }
    } finally {
      for (const t of tokens.values()) { SYSTEM_TOKENS.delete(t); await ctx.sessions.remove(t).catch(() => undefined); }
    }
    if (changed) p.forget();
    this.lastRun = { at: new Date().toISOString(), changed, failed, note: '' };
    return { changed, failed };
  }
  private note(m: string) { const t = new Date().toISOString(); if (!this.lastRun || this.lastRun.note !== m) this.log(m); this.lastRun = { at: t, changed: 0, failed: 0, note: m }; }
}
