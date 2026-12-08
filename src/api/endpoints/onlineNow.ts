/**
 * v0.54.0 — getOnlineNow(token): how many people are on the APS Dashboard now, by role — Admin / Super Admin ONLY (checked here, from the
 * session; every other role gets { allowed: false } and no number or name). Off until app setting ONLINE_NOW=on.
 *
 * Source: the presence map the Dashboard already keeps (presenceMap — Apps Script User Properties since r119, Script Property before — written by every dashboard heartbeat, Apps Script
 * and Azure (r131 bridge heartbeat); the same data behind "Last Login"). "Online" = seen in the last ONLINE_WINDOW_MS (5 minutes).
 * Roles: the Dashboard's own rules (as at sign-in): Super Admin / Admin / Head Master / Vice Principal (HM / VP assignment label) / BOD /
 * Teacher / Student; anyone else = Other. Names: the Dashboard's own display name (the roster name when known).
 * Trend: one sample a minute (taken when an Admin looks), kept 60 minutes in memory — nothing is stored anywhere.
 */
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import { getViewerRoleForEmail, hmvpRows, hmvpRoleLabel, viewerBadgeName } from '../../auth/roles';

export const ONLINE_ROLES = ['admin', 'superadmin'];
export const ONLINE_WINDOW_MS = 5 * 60_000;
export const ROLE_ORDER = ['superadmin', 'admin', 'hm', 'vp', 'bod', 'teacher', 'student', 'other'] as const;
export const ROLE_LABELS: Record<string, string> = { superadmin: 'Super Admin', admin: 'Admin', hm: 'Head Master (HM)', vp: 'Vice Principal (VP)', bod: 'BOD', teacher: 'Teacher', student: 'Student', other: 'Other' };
const MAX_PEOPLE = 300;

/** In-memory trend (one sample a minute, last 60 minutes). */
export class OnlineTrend {
  samples: { t: number; n: number }[] = [];
  add(t: number, n: number): void {
    const last = this.samples[this.samples.length - 1];
    if (!last || t - last.t >= 60_000) this.samples.push({ t, n }); else last.n = Math.max(last.n, n);
    this.samples = this.samples.filter((s) => t - s.t <= 60 * 60_000);
  }
  peak(): { n: number; t: number } | null { return this.samples.reduce<{ n: number; t: number } | null>((p, s) => (!p || s.n >= p.n ? { n: s.n, t: s.t } : p), null); }
}
const trend = new OnlineTrend();

/** Pure: who is online from the presence map (tests call it directly). `roleOf` gives the bucket and the display name. */
export function onlineFrom(presence: Record<string, { lastSeen?: string }>, now: number, roleOf: (email: string) => { bucket: string; name: string }) {
  const counts: Record<string, number> = {}; for (const r of ROLE_ORDER) counts[r] = 0;
  const people: { name: string; role: string; bucket: string; secondsAgo: number }[] = [];
  for (const [email, v] of Object.entries(presence || {})) {
    const seen = Date.parse(String((v && v.lastSeen) || ''));
    if (!isFinite(seen) || now - seen > ONLINE_WINDOW_MS || seen - now > 60_000) continue;
    const r = roleOf(email); const b = (ROLE_ORDER as readonly string[]).includes(r.bucket) ? r.bucket : 'other';
    counts[b]++; people.push({ name: r.name, role: ROLE_LABELS[b], bucket: b, secondsAgo: Math.max(0, Math.round((now - seen) / 1000)) });
  }
  people.sort((a, b) => ROLE_ORDER.indexOf(a.bucket as never) - ROLE_ORDER.indexOf(b.bucket as never) || a.secondsAgo - b.secondsAgo || a.name.localeCompare(b.name));
  const total = people.length;
  return { total, counts, roles: ROLE_ORDER.map((k) => ({ key: k, label: ROLE_LABELS[k], count: counts[k] })), people: people.slice(0, MAX_PEOPLE), truncated: total > MAX_PEOPLE };
}

/** v0.55.1: Apps Script keeps presenceMap in its USER properties (apsBigStore_ — moved there from Script Properties, which it then
 *  deletes); the Script Property is only the not-yet-moved copy. Read both, as apsBigGetStored_ does, and keep the newer lastSeen per person. */
export function presenceOf(live: { script?: Record<string, string>; user?: Record<string, string> }): Record<string, { lastSeen?: string }> {
  const parse = (raw: unknown): Record<string, { lastSeen?: string }> => { try { const o = JSON.parse(String(raw || '{}')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
  const out: Record<string, { lastSeen?: string }> = {};
  for (const m of [parse((live.script || {}).presenceMap), parse((live.user || {}).presenceMap)])
    for (const [k, v] of Object.entries(m)) { const t = Date.parse(String((v && v.lastSeen) || '')); const old = out[k] ? Date.parse(String(out[k].lastSeen || '')) : NaN; if (!out[k] || (isFinite(t) && !(old >= t))) out[k] = v; }
  return out;
}

export function registerOnlineNow(reg: Registry): void {
  reg.register('getOnlineNow', async (ctx: AppContext, [token]) => {
    const s = await requireSession(ctx, token);
    if (!ctx.cfg.onlineNow || ONLINE_ROLES.indexOf(s.role) < 0) return { allowed: false };
    const live = await ctx.live.get();
    const presence = presenceOf(live);
    const [courses, configured, hmvp] = await Promise.all([ctx.data.readCourses(), ctx.data.readConfiguredUserRoles(), hmvpRows(ctx.data)]);
    const now = Date.now();
    const out = onlineFrom(presence, now, (email) => {
      const v = getViewerRoleForEmail(ctx.cfg, email, courses, configured, hmvp);
      const bucket = v.role === 'headmaster' ? (/vice/i.test(hmvpRoleLabel(ctx.cfg, v, hmvp)) ? 'vp' : 'hm') : v.role === 'vcfo_amchsts_bod' ? 'bod' : v.role;
      let name = ''; try { name = viewerBadgeName(v, courses) || ''; } catch { name = ''; }
      if (!name || name.indexOf('@') > -1) name = email.split('@')[0]; // never a full e-mail address on screen
      return { bucket, name };
    });
    trend.add(now, out.total);
    const pk = trend.peak();
    return { allowed: true, at: new Date(now).toISOString(), windowMinutes: ONLINE_WINDOW_MS / 60_000, ...out,
      trend: trend.samples.map((x) => ({ minutesAgo: Math.round((now - x.t) / 60_000), n: x.n })), peak: pk ? { n: pk.n, minutesAgo: Math.round((now - pk.t) / 60_000) } : null };
  });
}
