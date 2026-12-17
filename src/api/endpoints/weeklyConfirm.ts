/**
 * v0.59.0 — Weekly Availability Participation & Confirmation (Azure only; the Apps Script dashboard is unchanged). Off until
 * APS_AVAILABILITY_PARTICIPATION=on.
 *   weeklyConfirmStatus(token)                 → the banner: this person's week (only if they are an expected class teacher) + what they may open
 *   weeklyConfirmConfirm(token)                → "Click to Confirm – I'm Available": every still-open class of THIS person this week
 *   weeklyConfirmMine(token)                   → this person's last 12 weeks + participation
 *   weeklyConfirmOverview(token, filters)      → Admin / Super Admin: everyone; HM / VP: their Nilai only — summary, previous week, rows, follow-up list
 *   weeklyConfirmTeacher(token, email)         → one teacher's 12 weeks (same scope as the overview)
 *   weeklyConfirmRemind(token, emails)         → "Send Friendly Reminder" (Admin / Super Admin / HM / VP, their teachers only; once per 12 h each)
 *   weeklyConfirmAdminConfirm(token, email, reason) → Admin / Super Admin only; reason required
 *   weeklyConfirmAudit(token, filter)          → Admin / Super Admin
 * The role, e-mail and scope always come from the server session — never from the browser. The class answers are saved through the
 * EXISTING setTeacherAvailabilityStatus (same checks as the class card).
 */
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import { hmvpRows, hmvpScope } from '../../auth/roles';
import { normalizeEmail } from '../../lib/email';
import { ParticipationService, STATUS_LABEL, summaryOf, apsIdOf, type TeacherWeek } from '../../participation/service';
import { etText, previousWeekId, weekLabel } from '../../participation/time';

type Who = { email: string; role: string };
type Scope = { all: boolean; nilai: string[]; admin: boolean; label: string } | null;
const inFlight = new Set<string>();

function svc(ctx: AppContext): ParticipationService {
  if (!ctx.participation) throw new Error('Weekly Availability is not switched on.');
  return ctx.participation;
}
/** Who may open the overview, and which classes: Admin / Super Admin everything; HM / VP their Nilai (HM & VP Access); nobody else. */
async function scopeOf(ctx: AppContext, s: Who): Promise<Scope> {
  if (s.role === 'admin' || s.role === 'superadmin') return { all: true, nilai: [], admin: true, label: s.role === 'superadmin' ? 'Super Admin' : 'Admin' };
  if (s.role === 'headmaster') {
    const rows = await hmvpRows(ctx.data), sc = hmvpScope(ctx.cfg, s, rows);
    const a = rows.find((r) => r.active && r.email === normalizeEmail(s.email));
    const label = a ? (a.role === 'VP' ? 'Vice Principal' : 'Head Master') : 'Head Master';
    return sc === null ? { all: true, nilai: [], admin: false, label } : { all: false, nilai: sc, admin: false, label };
  }
  return null;
}
const inScope = (sc: NonNullable<Scope>, r: TeacherWeek) => sc.all || r.nilai.some((n) => sc.nilai.indexOf(n) > -1);
function needOverview(sc: Scope): NonNullable<Scope> { if (!sc) throw new Error('Weekly Availability overview is for Admins, Head Masters and Vice Principals.'); return sc; }
const WEEK_RE = /^WK-\d{4}-\d{2}-\d{2}$/;
const clip = (v: unknown, n: number) => String(v === undefined || v === null ? '' : v).trim().slice(0, n);

export function registerWeeklyConfirm(reg: Registry): void {
  reg.register('weeklyConfirmStatus', async (ctx, [token]) => {
    const p = ctx.participation; if (!p) return { enabled: false };
    const s = await requireSession(ctx, token), sc = await scopeOf(ctx, s);
    const weekId = p.currentWeek(), sch = p.schedule(weekId);
    let mine: TeacherWeek | null = null;
    // v0.62.0: a student is never an expected class teacher (a teacher's role always wins over student) → no week plan built
    if (s.role !== 'student') try { mine = (await p.syncShared(weekId)).rows.find((r) => r.email === normalizeEmail(s.email)) || null; } catch (e) { p.log('banner not built: ' + String((e as Error).message).slice(0, 120)); }
    const open = p.now() >= sch.open.getTime();
    return { enabled: true, weekId, weekLabel: weekLabel(weekId), opensAt: etText(sch.open), deadline: etText(sch.deadline), open,
      overview: !!sc, admin: !!(sc && sc.admin), scopeLabel: sc ? sc.label : '',
      mine: mine ? { name: mine.name, status: mine.status, label: mine.label, expected: mine.expected, answered: mine.answered,
        classes: mine.classes.filter((c) => !c.onLeave).map((c) => ({ name: c.name, status: c.status })), confirmedAt: mine.confirmedAt } : null,
      showBanner: !!(mine && open && (mine.status === 'PENDING' || mine.status === 'NEEDS_FOLLOW_UP')) };
  });

  reg.register('weeklyConfirmConfirm', async (ctx, [token]) => {
    const p = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    if (inFlight.has(email)) throw new Error('Your confirmation is already being saved — please wait a moment.');
    inFlight.add(email);
    try {
      const weekId = p.currentWeek();
      const me = (await p.plan(weekId, true)).teachers.find((t) => t.email === email);
      if (!me) throw new Error('You do not have a class to confirm this week.');
      const open = me.classes.filter((c) => !c.onLeave && c.status === 'pending');
      const failed: string[] = [];
      for (const c of open) {
        const r = await reg.call(ctx, 'setTeacherAvailabilityStatus', [token, c.id, 'confirmed', '']);
        if ('err' in r) failed.push(c.name + ': ' + r.err);
      }
      p.forget();
      const row = (await p.sync(weekId, { fresh: true, source: 'Dashboard banner' })).rows.find((r) => r.email === email);
      await p.audit({ teacher: email, weekId, event: 'CONFIRM', prevStatus: '', newStatus: row ? row.status : '', actor: email, actorRole: s.role, source: 'Dashboard banner',
        result: failed.length ? (failed.length === open.length && open.length ? 'FAILED' : 'PARTIAL') : 'OK', error: failed.join(' | ').slice(0, 300) });
      if (failed.length && failed.length === open.length) throw new Error('Your confirmation could not be saved: ' + failed[0]);
      return { ok: true, name: me.name, confirmed: open.length - failed.length, already: open.length === 0, failed, status: row ? row.status : '', label: row ? row.label : '' };
    } finally { inFlight.delete(email); }
  });

  reg.register('weeklyConfirmMine', async (ctx, [token]) => {
    const p = svc(ctx), s = await requireSession(ctx, token);
    return teacherHistory(p, normalizeEmail(s.email));
  });

  reg.register('weeklyConfirmTeacher', async (ctx, [token, emailIn]) => {
    const p = svc(ctx), s = await requireSession(ctx, token), sc = needOverview(await scopeOf(ctx, s));
    const email = normalizeEmail(emailIn); if (!email) throw new Error('Choose a teacher.');
    const h = await teacherHistory(p, email);
    if (!sc.all && !h.weeks.some((w) => w.nilai.some((n) => sc.nilai.indexOf(n) > -1))) throw new Error('This teacher is not in your classes.');
    return h;
  });

  reg.register('weeklyConfirmOverview', async (ctx, [token, fIn]) => {
    const p = svc(ctx), s = await requireSession(ctx, token), sc = needOverview(await scopeOf(ctx, s));
    const f = (fIn && typeof fIn === 'object' ? fIn : {}) as Record<string, unknown>;
    const current = p.currentWeek(), weekId = WEEK_RE.test(String(f.weekId || '')) ? String(f.weekId) : current;
    const leaders = (await hmvpRows(ctx.data)).filter((a) => a.active);
    let rows = (await p.weekRows(weekId)).filter((r) => inScope(sc, r));
    const prevRows = (await p.weekRows(previousWeekId(weekId))).filter((r) => inScope(sc, r));
    const summary = summaryOf(rows), previous = summaryOf(prevRows);
    const prevBy = new Map(prevRows.map((r) => [r.email, r.status]));
    const rates = await p.rates(rows.map((r) => r.email));
    // filters (all on the server; text is matched case-insensitively)
    const lc = (v: unknown) => clip(v, 200).toLowerCase();
    const q = { teacher: lc(f.teacher), email: lc(f.email), nilai: clip(f.nilai, 40), section: lc(f.section), cls: lc(f.className), status: clip(f.status, 30), hm: normalizeEmail(f.hm), vp: normalizeEmail(f.vp), from: clip(f.from, 10), to: clip(f.to, 10) };
    const leaderScope = (e: string) => { const a = leaders.find((x) => x.email === e); return a ? (a.scope.indexOf('ALL') > -1 ? null : a.scope) : []; };
    rows = rows.filter((r) => (!q.teacher || r.name.toLowerCase().indexOf(q.teacher) > -1)
      && (!q.email || r.email.indexOf(q.email) > -1 || r.apsId.toLowerCase() === q.email)
      && (!q.nilai || r.nilai.indexOf(q.nilai) > -1)
      && (!q.section || r.classes.some((c) => (c.section + ' ' + c.name).toLowerCase().indexOf(q.section) > -1))
      && (!q.cls || r.classes.some((c) => c.name.toLowerCase().indexOf(q.cls) > -1))
      && (!q.status || r.status === q.status)
      && (!q.hm || (() => { const l = leaderScope(q.hm); return l === null || r.nilai.some((n) => l.indexOf(n) > -1); })())
      && (!q.vp || (() => { const l = leaderScope(q.vp); return l === null || r.nilai.some((n) => l.indexOf(n) > -1); })())
      && (!q.from || (r.confirmedAt && r.confirmedAt.slice(0, 10) >= q.from)) && (!q.to || (r.confirmedAt && r.confirmedAt.slice(0, 10) <= q.to)));
    const out = rows.map((r) => { const x = rates.get(r.email); return { ...r, rate4: x ? x.r4 : null, rate12: x ? x.r12 : null, category: x ? x.category : 'Not enough weeks yet', previousStatus: prevBy.get(r.email) || '' }; }).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.email.localeCompare(b.email));
    const follow = out.filter((r) => r.status === 'NEEDS_FOLLOW_UP' || (weekId === current && r.status === 'PENDING' && p.now() >= p.schedule(weekId).final.getTime()) || r.category === 'Friendly Follow-up Recommended');
    const weeks: { id: string; label: string }[] = []; let w = current; for (let i = 0; i < 12; i++) { weeks.push({ id: w, label: weekLabel(w) }); w = previousWeekId(w); }
    const nilaiAll = Array.from(new Set(([] as string[]).concat(...(await p.weekRows(weekId)).filter((r) => inScope(sc, r)).map((r) => r.nilai)))).sort();
    const sch = p.schedule(weekId);
    return {
      weekId, weekLabel: weekLabel(weekId), current: weekId === current, scopeLabel: sc.label, admin: sc.admin, canRemind: weekId === current,
      schedule: { open: etText(sch.open), friendly: etText(sch.friendly), final: etText(sch.final), deadline: etText(sch.deadline) },
      summary, previous, rows: out, followUps: follow.map((r) => r.email), weeks, statuses: Object.keys(STATUS_LABEL).map((k) => ({ id: k, label: STATUS_LABEL[k] })),
      options: { nilai: nilaiAll, hm: leaders.filter((a) => a.role === 'HM').map((a) => ({ email: a.email, name: a.displayName || a.email })), vp: leaders.filter((a) => a.role === 'VP').map((a) => ({ email: a.email, name: a.displayName || a.email })) },
      thresholds: ctx.cfg.availability.thresholds, reminders: ctx.cfg.availability.reminders,
    };
  });

  reg.register('weeklyConfirmRemind', async (ctx, [token, emailsIn]) => {
    const p = svc(ctx), s = await requireSession(ctx, token), sc = needOverview(await scopeOf(ctx, s));
    if (!p.d.mail) throw new Error('E-mail is not switched on for the Azure dashboard (AZURE_MAIL).');
    const emails = Array.from(new Set((Array.isArray(emailsIn) ? emailsIn : [emailsIn]).map(normalizeEmail).filter(Boolean))).slice(0, 60);
    if (!emails.length) throw new Error('Choose at least one teacher.');
    const weekId = p.currentWeek(), { plan, rows } = await p.sync(weekId);
    const bucket = Math.floor(p.now() / (12 * 3_600_000));
    const res = { sent: 0, already: 0, skipped: [] as { email: string; why: string }[], failed: 0 };
    for (const e of emails) {
      const r = rows.find((x) => x.email === e);
      if (!r || !inScope(sc, r)) { res.skipped.push({ email: e, why: 'Not one of your teachers this week' }); continue; }
      if (r.status !== 'PENDING' && r.status !== 'NEEDS_FOLLOW_UP') { res.skipped.push({ email: e, why: 'Already responded (' + r.label + ')' }); continue; }
      const out = await p.remind(r, 'MANUAL', 'manual|' + weekId + '|' + e + '|' + bucket, { email: s.email, role: s.role }, plan);
      if (out === 'SENT') res.sent++; else if (out === 'DONE') res.already++; else res.failed++;
    }
    return res;
  });

  reg.register('weeklyConfirmAdminConfirm', async (ctx, [token, emailIn, reasonIn]) => {
    const p = svc(ctx), s = await requireSession(ctx, token);
    if (s.role !== 'admin' && s.role !== 'superadmin') {
      await p.audit({ teacher: normalizeEmail(emailIn) || '', weekId: p.currentWeek(), event: 'DENIED', actor: s.email, actorRole: s.role, source: 'Dashboard', reason: 'admin confirm', result: 'DENIED' });
      throw new Error('Only an Admin or Super Admin can confirm for a teacher.');
    }
    const email = normalizeEmail(emailIn), reason = clip(reasonIn, 400);
    if (!email) throw new Error('Choose a teacher.');
    if (reason.length < 5) throw new Error('Please give a short reason (at least 5 characters) — it is kept in the audit history.');
    const key = 'admin|' + email; if (inFlight.has(key)) throw new Error('Already being saved — please wait a moment.'); inFlight.add(key);
    try {
      const weekId = p.currentWeek(), t = (await p.plan(weekId, true)).teachers.find((x) => x.email === email);
      if (!t) throw new Error('This teacher has no class this week.');
      const before = (await p.d.store.getWeek(email, weekId))?.status || '';
      const open = t.classes.filter((c) => !c.onLeave && c.status === 'pending'), failed: string[] = [];
      for (const c of open) { const r = await reg.call(ctx, 'setTeacherAvailabilityStatus', [token, c.id, 'confirmed', '']); if ('err' in r) failed.push(c.name + ': ' + r.err); }
      if (failed.length) {
        await p.audit({ teacher: email, weekId, event: 'ADMIN_CONFIRM', prevStatus: before, actor: s.email, actorRole: s.role, source: 'Dashboard', reason, result: 'FAILED', error: failed.join(' | ').slice(0, 300) });
        throw new Error('Not saved: ' + failed[0]);
      }
      p.forget();
      await p.sync(weekId, { fresh: true, source: 'Admin' });
      const w = await p.d.store.getWeek(email, weekId);
      if (w) { w.status = 'ADMIN_CONFIRMED'; w.confirmedAt = new Date(p.now()).toISOString(); w.confirmedBy = normalizeEmail(s.email); w.source = 'Admin'; w.reason = reason; w.updatedAt = w.confirmedAt; await p.d.store.saveWeek(w); }
      await p.audit({ teacher: email, weekId, event: 'ADMIN_CONFIRM', prevStatus: before, newStatus: 'ADMIN_CONFIRMED', actor: s.email, actorRole: s.role, source: 'Dashboard', reason });
      return { ok: true, name: t.name, status: 'ADMIN_CONFIRMED', label: STATUS_LABEL.ADMIN_CONFIRMED };
    } finally { inFlight.delete(key); }
  });

  reg.register('weeklyConfirmAudit', async (ctx, [token, fIn]) => {
    const p = svc(ctx), s = await requireSession(ctx, token);
    if (s.role !== 'admin' && s.role !== 'superadmin') throw new Error('The audit history is for Admins and Super Admins.');
    const f = (fIn && typeof fIn === 'object' ? fIn : {}) as Record<string, unknown>;
    const rows = await p.d.store.events({ teacher: normalizeEmail(f.teacher) || undefined, weekId: WEEK_RE.test(String(f.weekId || '')) ? String(f.weekId) : undefined, event: /^[A-Z_]{2,30}$/.test(String(f.event || '')) ? String(f.event) : undefined, limit: 300 });
    return { rows };
  });
}

async function teacherHistory(p: ParticipationService, email: string) {
  const current = p.currentWeek();
  const now = (await p.sync(current)).rows.find((r) => r.email === email) || null;
  const stored = await p.d.store.historyOf(email, p.finishedWeeks(12)[11]);
  const weeks = stored.filter((w) => w.weekId !== current).map((w) => ParticipationService.storedView(w, p.d.nilaiOf));
  if (now) weeks.unshift(now);
  const r = (await p.rates([email])).get(email);
  return { email, apsId: apsIdOf(email), name: now ? now.name : (stored[0] ? stored[0].name : email.split('@')[0]), weeks: weeks.slice(0, 13),
    rate4: r ? r.r4 : null, rate12: r ? r.r12 : null, category: r ? r.category : 'Not enough weeks yet', thresholds: p.d.cfg.thresholds };
}
