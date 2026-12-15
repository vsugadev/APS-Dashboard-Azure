/**
 * v0.58.0 — Google Workspace User Management: how each Google account is matched to APS, its lifecycle, integrity flags, and the
 * server-side search / filter / sort / page. Pure functions (no Google, no SQL) so they are tested directly.
 *   APS record  from the Dashboard's own data: Admin / Super Admin / Head Master lists (app settings), HM & VP Access (Admin Control),
 *               Google Classroom teachers + roster teachers + class support members, Classroom students
 *   lifecycle   Suspended → New (created ≤ newDays ago, never signed in) → Inactive (no sign-in for inactiveDays, or never) → Active
 */
import type { AppConfig, WorkspaceConfig } from '../config';
import type { Course, HmVpAssignment } from '../data/types';
import { isInEmailList, normalizeEmail } from '../lib/email';
import { G } from '../gas/classes.generated';
import type { WsUser } from './store';

export type ApsRole = 'Super Admin' | 'Admin' | 'Head Master' | 'HM / VP' | 'BOD' | 'Teacher' | 'Class Support' | 'Student' | 'Zoho Student';
export interface ApsRecord { roles: ApsRole[]; classes: string[] }
export type Lifecycle = 'Active' | 'New' | 'Inactive' | 'Suspended';
export const FLAG_TEXT: Record<string, string> = {
  NO_APS_RECORD: 'No APS record (not in a Google Classroom class, Zoho Student Contacts or a staff / admin list)',
  SUSPENDED_ACTIVE_APS: 'Suspended in Google but still active in APS',
  NEVER_SIGNED_IN: 'Never signed in',
  INACTIVE: 'No sign-in recently',
  NO_RECOVERY_EMAIL: 'No recovery (personal) e-mail in Google',
  GOOGLE_ADMIN: 'Google Workspace administrator',
};
export interface WsRow extends WsUser {
  apsId: string; aps: ApsRole[]; apsLabel: string; classes: string[]; lifecycle: Lifecycle; flags: string[]; attention: boolean;
  daysSinceLogin: number | null; lastReminder: string;
}

/** v0.58.1: `zoho` = APS e-mails in Zoho CRM Student Contacts → 'Zoho Student' when the person is in no active class / list. */
export function apsDirectory(cfg: AppConfig, courses: Course[], hmvp: HmVpAssignment[], zoho?: Map<string, string[]> | null): Map<string, ApsRecord> {
  const m = new Map<string, ApsRecord>();
  const add = (email: unknown, role: ApsRole, cls?: string) => {
    const e = normalizeEmail(email); if (!e) return;
    let r = m.get(e); if (!r) { r = { roles: [], classes: [] }; m.set(e, r); }
    if (r.roles.indexOf(role) < 0) r.roles.push(role);
    if (cls) { const c = String(cls).trim(); if (c && r.classes.indexOf(c) < 0 && r.classes.length < 8) r.classes.push(c); } // v0.58.1: the full Google Classroom name
  };
  for (const e of cfg.superadminEmails || []) add(e, 'Super Admin');
  for (const e of cfg.adminEmails || []) add(e, 'Admin');
  for (const e of cfg.headmasterEmails || []) add(e, 'Head Master');
  for (const e of cfg.bodEmails || []) add(e, 'BOD');
  for (const a of hmvp || []) if (a.active) add(a.email, 'HM / VP');
  for (const c of courses || []) {
    for (const t of c.teachers || []) add(t.email, 'Teacher', c.name);
    for (const t of (c as any).rosterTeacherEmails || []) add(t, 'Teacher', c.name);
    for (const s of (c as any).classSupport || []) if (s && s.member) add(s.email, 'Class Support', c.name);
    for (const s of c.students || []) add(s.email, 'Student', c.name);
  }
  if (zoho) for (const e of zoho.keys()) if (!m.has(e)) add(e, 'Zoho Student');
  return m;
}

const DAY = 86_400_000;
/** In an active class or a staff / admin list (a Zoho record alone can be a past student). */
export const activeInAps = (roles: ApsRole[]) => roles.some((r) => r !== 'Zoho Student');
export function rowsFrom(users: WsUser[], aps: Map<string, ApsRecord>, ws: WorkspaceConfig, lastRem: Map<string, string>, now: number): WsRow[] {
  const doms = ws.domains;
  return users.filter((u) => doms.indexOf(u.domain) > -1).map((u) => {
    const rec = aps.get(u.email); const roles = rec ? rec.roles : [];
    const created = Date.parse(u.created), last = u.lastLogin ? Date.parse(u.lastLogin) : NaN;
    const days = isNaN(last) ? null : Math.max(0, Math.floor((now - last) / DAY));
    const isNew = !u.lastLogin && !isNaN(created) && now - created <= ws.newDays * DAY;
    const lifecycle: Lifecycle = u.suspended ? 'Suspended' : isNew ? 'New' : (days === null || days >= ws.inactiveDays) ? 'Inactive' : 'Active';
    const flags: string[] = [];
    if (!roles.length && !u.suspended && !u.isAdmin && !u.archived) flags.push('NO_APS_RECORD');
    if (u.suspended && activeInAps(roles)) flags.push('SUSPENDED_ACTIVE_APS');
    if (!u.suspended && !u.lastLogin && !isNew) flags.push('NEVER_SIGNED_IN');
    else if (!u.suspended && days !== null && days >= ws.inactiveDays) flags.push('INACTIVE');
    if (!u.suspended && !u.recoveryEmail) flags.push('NO_RECOVERY_EMAIL');
    if (u.isAdmin) flags.push('GOOGLE_ADMIN');
    return { ...u, apsId: String(G.extractAPSID_(u.email) || ''), aps: roles, apsLabel: roles.length ? roles.join(', ') : 'No APS record', classes: rec ? rec.classes : [],
      lifecycle, flags, attention: flags.some((f) => f === 'NO_APS_RECORD' || f === 'SUSPENDED_ACTIVE_APS' || f === 'NEVER_SIGNED_IN'),
      daysSinceLogin: days, lastReminder: lastRem.get(u.email) || '' };
  });
}

/** APS students / teachers / staff in the Workspace domains who have NO Google account (from the last list). */
export function missingAccounts(users: WsUser[], aps: Map<string, ApsRecord>, ws: WorkspaceConfig, limit = 100): { email: string; aps: string }[] {
  const have = new Set(users.map((u) => u.email)); const out: { email: string; aps: string }[] = [];
  for (const [e, r] of aps) if (ws.domains.indexOf(e.split('@')[1] || '') > -1 && !have.has(e)) out.push({ email: e, aps: r.roles.join(', ') });
  out.sort((a, b) => a.email.localeCompare(b.email));
  return out.slice(0, limit);
}

export interface ListQuery { search?: string; domain?: string; lifecycle?: string; aps?: string; flag?: string; quick?: string; orgUnit?: string; sort?: string; dir?: string; page?: number; pageSize?: number }
export function cleanQuery(q: unknown): ListQuery {
  const x: any = q && typeof q === 'object' ? q : {};
  const s = (k: string, n = 80) => (typeof x[k] === 'string' ? x[k].replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '');
  return { search: s('search').toLowerCase(), domain: s('domain').toLowerCase(), lifecycle: s('lifecycle'), aps: s('aps'), flag: s('flag'), quick: s('quick'), orgUnit: s('orgUnit', 200),
    sort: s('sort', 20), dir: s('dir', 4) === 'desc' ? 'desc' : 'asc', page: Math.max(1, Math.floor(Number(x.page) || 1)), pageSize: Math.min(200, Math.max(10, Math.floor(Number(x.pageSize) || 50))) };
}
const QUICK: Record<string, (r: WsRow) => boolean> = {
  attention: (r) => r.attention,
  active: (r) => r.lifecycle === 'Active',
  neverSignedIn: (r) => r.flags.indexOf('NEVER_SIGNED_IN') > -1,
  inactive: (r) => r.lifecycle === 'Inactive',
  suspended: (r) => r.suspended,
  noAps: (r) => r.flags.indexOf('NO_APS_RECORD') > -1,
  suspendedActiveAps: (r) => r.flags.indexOf('SUSPENDED_ACTIVE_APS') > -1,
  noRecovery: (r) => r.flags.indexOf('NO_RECOVERY_EMAIL') > -1,
  newAccounts: (r) => r.lifecycle === 'New',
  students: (r) => r.aps.indexOf('Student') > -1 || r.aps.indexOf('Zoho Student') > -1,
  teachers: (r) => r.aps.indexOf('Teacher') > -1 || r.aps.indexOf('Class Support') > -1,
};
export function filterRows(rows: WsRow[], q: ListQuery): WsRow[] {
  let out = rows;
  if (q.domain) out = out.filter((r) => r.domain === q.domain);
  if (q.lifecycle) out = out.filter((r) => r.lifecycle === q.lifecycle);
  if (q.aps) out = q.aps === 'none' ? out.filter((r) => !r.aps.length) : out.filter((r) => r.aps.indexOf(q.aps as ApsRole) > -1);
  if (q.flag) out = out.filter((r) => r.flags.indexOf(q.flag!) > -1);
  if (q.orgUnit) out = out.filter((r) => r.orgUnit === q.orgUnit || r.orgUnit.indexOf(q.orgUnit + '/') === 0);
  if (q.quick && QUICK[q.quick]) out = out.filter(QUICK[q.quick]);
  if (q.search) { const s = q.search; out = out.filter((r) => r.email.indexOf(s) > -1 || r.name.toLowerCase().indexOf(s) > -1 || r.apsId.toLowerCase().indexOf(s) > -1 || r.classes.some((c) => c.toLowerCase().indexOf(s) > -1)); }
  const key = q.sort || 'name', sign = q.dir === 'desc' ? -1 : 1;
  const val = (r: WsRow): string | number => key === 'lastLogin' ? (r.lastLogin || '') : key === 'created' ? r.created : key === 'email' ? r.email : key === 'lifecycle' ? r.lifecycle : key === 'aps' ? r.apsLabel : key === 'orgUnit' ? r.orgUnit : r.name.toLowerCase();
  return out.slice().sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : a.email.localeCompare(b.email)) * sign; });
}
export function summaryOf(rows: WsRow[]) {
  const c = (f: (r: WsRow) => boolean) => rows.filter(f).length;
  return { total: rows.length, active: c((r) => r.lifecycle === 'Active'), inactive: c((r) => r.lifecycle === 'Inactive'), newAccounts: c((r) => r.lifecycle === 'New'),
    suspended: c((r) => r.suspended), neverSignedIn: c(QUICK.neverSignedIn), noAps: c(QUICK.noAps), suspendedActiveAps: c(QUICK.suspendedActiveAps),
    noRecovery: c(QUICK.noRecovery), attention: c(QUICK.attention),
    byDomain: rows.reduce((m: Record<string, number>, r) => { m[r.domain] = (m[r.domain] || 0) + 1; return m; }, {}) };
}
export function isProtectedAccount(cfg: AppConfig, r: { email: string; isAdmin: boolean }, me: string): string {
  if (normalizeEmail(r.email) === normalizeEmail(me)) return 'You cannot suspend your own account.';
  if (r.isAdmin) return 'Google Workspace administrators can only be suspended in the Google Admin console.';
  if (isInEmailList(r.email, cfg.superadminEmails) || isInEmailList(r.email, cfg.adminEmails)) return 'APS Admin / Super Admin accounts can only be suspended in the Google Admin console.';
  if (cfg.impersonateUser && normalizeEmail(r.email) === normalizeEmail(cfg.impersonateUser)) return 'This account runs the APS Dashboard and cannot be suspended here.';
  if (isInEmailList(r.email, cfg.workspace.exclude)) return 'This account is on the Workspace exclusion list (WORKSPACE_EXCLUDE).';
  return '';
}
export function csvOf(rows: WsRow[]): string {
  const q = (v: unknown) => { let s = String(v === undefined || v === null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const head = ['Email', 'Name', 'APS ID', 'Domain', 'APS', 'Classes', 'Lifecycle', 'Suspended', 'Last sign-in', 'Days since sign-in', 'Created', 'Org unit', 'Google admin', 'Issues', 'Last reminder'];
  const lines = [head.join(',')];
  for (const r of rows) lines.push([r.email, r.name, r.apsId, r.domain, r.apsLabel, r.classes.join('; '), r.lifecycle, r.suspended ? 'Yes' : 'No', r.lastLogin || 'Never',
    r.daysSinceLogin === null ? '' : r.daysSinceLogin, r.created, r.orgUnit, r.isAdmin ? 'Yes' : 'No', r.flags.map((f) => FLAG_TEXT[f] || f).join('; '), r.lastReminder].map(q).join(','));
  return lines.join('\r\n') + '\r\n';
}
