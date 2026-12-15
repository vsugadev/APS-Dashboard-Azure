/**
 * v0.58.0 — Google Workspace User Management (Azure only; the Apps Script dashboard is unchanged). Off until WORKSPACE_ENABLED=on.
 *   workspaceStatus(token)                       → who may do what (from the session only)
 *   workspaceList(token, query)                  → server-side search / filters / sort / page (50) + summary cards + alerts
 *   workspaceUser(token, email)                  → one account: Google + APS details, personal e-mail (Zoho, then Google), reminders     audit VIEW_USER
 *   workspaceSync(token)                         → re-read the Google user list now (at most once in 2 minutes)                          audit SYNC
 *   workspaceReminderPreview(token, emails)      → who would get a reminder, who not and why (nothing is sent)
 *   workspaceSendReminder(token, emails, count)  → sends; `count` must equal the previewed number (the list is checked again)      audit REMINDER
 *   workspaceSuspend(token, emails, reason, ack) / workspaceRestore(token, emails, reason)                                         audit SUSPEND / RESTORE
 *   workspaceExport(token, query)                → CSV of the filtered list (Admin / Super Admin)                                   audit EXPORT
 *   workspaceAudit(token, filter)                → the audit log
 * Every call: session → role (Super Admin / Admin; BOD read-only only with WORKSPACE_BOD_VIEW=on) → action. The browser's role, e-mail,
 * hidden buttons or parameters are never trusted. No Delete and no password handling — those stay in the Google Admin console.
 */
import { randomUUID } from 'node:crypto';
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import { hmvpRows } from '../../auth/roles';
import { normalizeEmail } from '../../lib/email';
import type { Course } from '../../data/types';
import type { WorkspaceStore, WsAudit, WsUser } from '../../workspace/store';
import { friendlyGoogleError, type WorkspaceDirectory } from '../../workspace/google';
import { apsDirectory, rowsFrom, filterRows, summaryOf, missingAccounts, cleanQuery, isProtectedAccount, csvOf, activeInAps, FLAG_TEXT, type WsRow } from '../../workspace/model';
import type { ZohoIndex, ZohoIndexLoader } from '../../workspace/zoho';
import type { ParentFinder } from '../../transcript/parentEmail';
import type { MailMessage, SendResult } from '../../mail/gmailSender';

export interface WorkspaceService {
  store: WorkspaceStore; directory: WorkspaceDirectory; parents: ParentFinder | null;
  /** v0.58.1: Zoho CRM Student Contacts in bulk (APS students + family e-mails); null = Zoho not used */
  zoho?: ZohoIndexLoader | null;
  mail: { send(m: MailMessage): Promise<SendResult> } | null; now?: () => number;
}
type Access = { email: string; role: string; canWrite: boolean; canSuspend: boolean; readOnly: boolean };
const ROLE_LABEL: Record<string, string> = { superadmin: 'Super Admin', admin: 'Admin', vcfo_amchsts_bod: 'BOD' };
const EMAIL_RE = /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,24}$/;
const CONTACT_TTL = 7 * 86_400_000;
const SYNC_GAP = 2 * 60_000;
const sentByAdmin = new Map<string, number[]>();
let memo: { at: number; key: string; users: WsUser[]; syncedAt: string } | null = null;
let zohoMemo: { at: number; idx: ZohoIndex | null; error: string } | null = null;
let zohoLoading: Promise<void> | null = null;
let syncing: Promise<{ at: string; users: WsUser[] }> | null = null;
let lastManualSync = 0;
/** tests only */
export function resetWorkspaceMemo(): void { memo = null; syncing = null; lastManualSync = 0; sentByAdmin.clear(); zohoMemo = null; zohoLoading = null; }

function svc(ctx: AppContext): WorkspaceService {
  if (!ctx.workspace) throw new Error('Google Workspace User Management is not switched on.');
  return ctx.workspace;
}
const nowOf = (s: WorkspaceService) => (s.now ? s.now() : Date.now());
function accessOf(ctx: AppContext, email: string, role: string): Access | null {
  const ws = ctx.cfg.workspace;
  if (role === 'superadmin') return { email, role, canWrite: true, canSuspend: true, readOnly: false };
  if (role === 'admin') return { email, role, canWrite: true, canSuspend: ws.adminSuspend, readOnly: false };
  if (role === 'vcfo_amchsts_bod' && ws.bodView) return { email, role, canWrite: false, canSuspend: false, readOnly: true };
  return null;
}
async function viewer(ctx: AppContext, token: unknown, action = ''): Promise<{ a: Access; s: WorkspaceService }> {
  const s = svc(ctx), sess = await requireSession(ctx, token);
  const a = accessOf(ctx, sess.email, sess.role);
  if (!a) {
    if (action) await audit(s, { admin: sess.email, role: sess.role, action: 'DENIED', target: '', reason: action, result: 'DENIED' });
    throw new Error('Google Workspace User Management is only for APS administrators.');
  }
  return { a, s };
}
async function audit(s: WorkspaceService, x: Partial<WsAudit> & { admin: string; role: string; action: string }): Promise<void> {
  const row: WsAudit = { at: new Date(nowOf(s)).toISOString(), target: '', orgUnit: '', prevStatus: '', newStatus: '', reason: '', result: 'OK', error: '', source: 'Dashboard', correlationId: '', ...x };
  await s.store.addAudit(row).catch((e) => console.warn('[Workspace] audit not written: ' + String((e as Error).message).slice(0, 120)));
}
function needWrite(a: Access) { if (!a.canWrite) throw new Error('Your access to Google Workspace User Management is read-only.'); }

async function syncNow(ctx: AppContext, s: WorkspaceService): Promise<{ at: string; users: WsUser[] }> {
  if (!syncing) syncing = (async () => {
    try {
      const users = await s.directory.list();
      const snap = { at: new Date(nowOf(s)).toISOString(), users };
      await s.store.saveSnapshot(snap);
      memo = null;
      return snap;
    } finally { syncing = null; }
  })();
  return syncing;
}
/** The Google user list: the saved copy, re-read from Google when older than WORKSPACE_SYNC_MINUTES (kept in memory 60 s). */
async function users(ctx: AppContext, s: WorkspaceService): Promise<{ users: WsUser[]; syncedAt: string; warning: string }> {
  const now = nowOf(s);
  if (memo && now - memo.at < 60_000) return { users: memo.users, syncedAt: memo.syncedAt, warning: '' };
  let snap = await s.store.getSnapshot();
  let warning = '';
  if (!snap || now - Date.parse(snap.at) > ctx.cfg.workspace.syncMinutes * 60_000) {
    try { snap = await syncNow(ctx, s); } catch (e) {
      if (!snap) throw new Error(friendlyGoogleError(e, false));
      warning = 'Showing the list from ' + snap.at + ' — ' + friendlyGoogleError(e, false);
    }
  }
  memo = { at: now, key: snap.at, users: snap.users, syncedAt: snap.at };
  return { users: snap.users, syncedAt: snap.at, warning };
}
/** Zoho Student Contacts, read in bulk at most once per WORKSPACE_SYNC_MINUTES (and on Sync now); a failure keeps the last copy. */
async function zohoIndex(ctx: AppContext, s: WorkspaceService, force = false): Promise<{ idx: ZohoIndex | null; error: string }> {
  if (!s.zoho) return { idx: null, error: '' };
  const now = nowOf(s);
  if (!force && zohoMemo && now - zohoMemo.at < ctx.cfg.workspace.syncMinutes * 60_000) return zohoMemo;
  if (!zohoLoading) zohoLoading = (async () => {
    try { const idx = await s.zoho!(); zohoMemo = { at: nowOf(s), idx: idx || (zohoMemo && zohoMemo.idx) || null, error: idx ? '' : 'Zoho is not set up on Azure' }; }
    catch (e) { zohoMemo = { at: nowOf(s), idx: (zohoMemo && zohoMemo.idx) || null, error: 'Zoho Student Contacts not read: ' + String((e as Error).message || e).slice(0, 100) }; }
    finally { zohoLoading = null; }
  })();
  // never hold the page for Zoho: after 8 s the list is shown without it (the read finishes in the background)
  const wait = zohoLoading;
  if (wait) { let t: NodeJS.Timeout | undefined; await Promise.race([wait, new Promise<void>((r) => { t = setTimeout(r, 8000); if (t.unref) t.unref(); })]); if (t) clearTimeout(t); }
  return zohoMemo || { idx: null, error: 'Zoho Student Contacts are still loading — press Refresh in a minute' };
}
async function rows(ctx: AppContext, s: WorkspaceService) {
  const u = await users(ctx, s);
  const courses = (await ctx.data.readCourses()) as Course[];
  const z = await zohoIndex(ctx, s);
  const aps = apsDirectory(ctx.cfg, courses, await hmvpRows(ctx.data), z.idx ? z.idx.students : null);
  const last = await s.store.lastReminders().catch(() => new Map<string, string>());
  return { ...u, warning: [u.warning, z.error].filter(Boolean).join(' · '), zoho: z.idx, aps, last, rows: rowsFrom(u.users, aps, ctx.cfg.workspace, last, nowOf(s)) };
}
const pub = (r: WsRow) => ({ email: r.email, name: r.name, apsId: r.apsId, domain: r.domain, aps: r.apsLabel, classes: r.classes, lifecycle: r.lifecycle, suspended: r.suspended,
  lastLogin: r.lastLogin, daysSinceLogin: r.daysSinceLogin, created: r.created, orgUnit: r.orgUnit, isAdmin: r.isAdmin, flags: r.flags, attention: r.attention, lastReminder: r.lastReminder });

/** Personal e-mail for a reminder: Zoho CRM (students' family record) first, then the Google recovery e-mail. Cached 7 days. */
async function personalEmail(s: WorkspaceService, r: WsRow, zoho?: ZohoIndex | null): Promise<{ email: string; source: string; reason: string }> {
  const now = nowOf(s);
  const zp = zoho ? (zoho.students.get(r.email) || []).find((x) => EMAIL_RE.test(x) && x !== r.email) : undefined; // v0.58.1: from the bulk Zoho read — no extra call
  if (zp) return { email: zp, source: 'Zoho', reason: '' };
  const c = await s.store.getContact(r.email).catch(() => null);
  if (c && c.personal && now - Date.parse(c.at) < CONTACT_TTL) return { email: c.personal, source: c.source, reason: '' };
  let reason = '';
  if (zoho && zoho.students.has(r.email)) reason = 'Zoho: no parent e-mail on the record';
  else if (s.parents && !zoho && (r.aps.indexOf('Student') > -1)) {
    const p = await s.parents(r.email).catch((e) => ({ emails: [] as string[], reason: String((e as Error).message).slice(0, 80) }));
    const e = (p.emails || []).find((x) => EMAIL_RE.test(x) && x !== r.email);
    if (e) { await s.store.saveContact({ email: r.email, personal: e, source: 'Zoho', at: new Date(now).toISOString() }).catch(() => undefined); return { email: e, source: 'Zoho', reason: '' }; }
    reason = 'Zoho: ' + (p.reason || 'no e-mail');
  }
  const g = r.recoveryEmail;
  if (g && EMAIL_RE.test(g) && g !== r.email) { await s.store.saveContact({ email: r.email, personal: g, source: 'Google', at: new Date(now).toISOString() }).catch(() => undefined); return { email: g, source: 'Google', reason: '' }; }
  return { email: '', source: '', reason: (reason ? reason + '; ' : '') + 'no Google recovery e-mail' };
}
function listOfEmails(raw: unknown, max: number): string[] {
  const list = (Array.isArray(raw) ? raw : [raw]).map((x) => normalizeEmail(x)).filter((x): x is string => !!x && EMAIL_RE.test(x));
  const u = Array.from(new Set(list));
  if (!u.length) throw new Error('Choose at least one account.');
  if (u.length > max) throw new Error('Choose at most ' + max + ' accounts at a time.');
  return u;
}
/** v0.58.1: 'SIGNIN' = please sign in (never / inactive); 'RECOVERY' = please add a recovery (personal) e-mail in Google. */
export type ReminderType = 'SIGNIN' | 'RECOVERY';
const typeOf = (t: unknown): ReminderType => (t === 'RECOVERY' ? 'RECOVERY' : 'SIGNIN');
type Plan = { row: WsRow; kind: 'NEVER' | 'INACTIVE' | 'RECOVERY'; to: string; cc: string[]; source: string };
async function reminderPlan(ctx: AppContext, s: WorkspaceService, emails: string[], type: ReminderType = 'SIGNIN') {
  const ws = ctx.cfg.workspace, R = await rows(ctx, s), all = R.rows, by = new Map(all.map((r) => [r.email, r]));
  const now = nowOf(s), ok: Plan[] = [], skipped: { email: string; why: string }[] = [];
  for (const e of emails) {
    const r = by.get(e);
    if (!r) { skipped.push({ email: e, why: 'not in the Google Workspace list' }); continue; }
    if (r.suspended || r.archived) { skipped.push({ email: e, why: 'account is suspended' }); continue; }
    if (ws.exclude.indexOf(e) > -1) { skipped.push({ email: e, why: 'on the exclusion list' }); continue; }
    if (type === 'RECOVERY') {
      // to the student's own APS address (the account works — it only lacks a recovery e-mail), copy to the family e-mail in Zoho
      if (r.recoveryEmail) { skipped.push({ email: e, why: 'already has a recovery e-mail in Google' }); continue; }
      const lr = R.last.get(e + '|RECOVERY');
      if (lr && now - Date.parse(lr) < ws.cooldownDays * 86_400_000) { skipped.push({ email: e, why: 'asked on ' + lr.slice(0, 10) + ' (once per ' + ws.cooldownDays + ' days)' }); continue; }
      const fam = R.zoho ? (R.zoho.students.get(e) || []).filter((x) => EMAIL_RE.test(x) && x !== e).slice(0, 2) : [];
      ok.push({ row: r, kind: 'RECOVERY', to: e, cc: fam, source: fam.length ? 'APS + Zoho' : 'APS' });
      continue;
    }
    const never = !r.lastLogin;
    if (!never && (r.daysSinceLogin || 0) < ws.inactiveDays) { skipped.push({ email: e, why: 'signed in within ' + ws.inactiveDays + ' days' }); continue; }
    if (r.lastReminder && now - Date.parse(r.lastReminder) < ws.cooldownDays * 86_400_000) { skipped.push({ email: e, why: 'reminded on ' + r.lastReminder.slice(0, 10) + ' (once per ' + ws.cooldownDays + ' days)' }); continue; }
    const p = await personalEmail(s, r, R.zoho);
    if (!p.email) { skipped.push({ email: e, why: 'no personal e-mail (' + p.reason + ')' }); continue; }
    ok.push({ row: r, kind: never ? 'NEVER' : 'INACTIVE', to: p.email, cc: [], source: p.source });
  }
  return { ok, skipped };
}
const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
export function reminderMessage(ctx: AppContext, p: Plan): MailMessage {
  const first = p.row.name.split(/\s+/)[0] || 'there';
  const help = ctx.cfg.supportEmail ? 'e-mail ' + ctx.cfg.supportEmail : ctx.cfg.supportUrl ? 'visit ' + ctx.cfg.supportUrl : 'contact your class teacher or the APS office';
  const html = (lines: string[]) => '<div style="font-family:Arial,sans-serif;font-size:14px;color:#202124;line-height:1.5">' + lines.map((l) => '<p>' + esc(l) + '</p>').join('') + '<p>Thank you,<br><b>Avvaiyar Padasalai Tamil Virtual School</b></p></div>';
  if (p.kind === 'RECOVERY') {
    const lines = [
      'Dear ' + first + ' / Parent,',
      'Your Avvaiyar Padasalai (APS) Google account ' + p.row.email + ' does not have a recovery (personal) e-mail address yet.',
      'Please add one so you can get back into the account if the password is forgotten: sign in with ' + p.row.email + ' at https://myaccount.google.com/recovery/email and enter a personal e-mail address (a parent\'s e-mail is fine).',
      'This account is used for Google Classroom, Google Meet classes and the APS Classroom Dashboard. If you need help, please ' + help + '. APS will never ask for your password by e-mail.',
    ];
    return { to: [p.to], cc: p.cc.length ? p.cc : undefined, subject: 'Please add a recovery e-mail to your APS Google account – ' + p.row.email,
      text: lines.join('\n\n') + '\n\nThank you,\nAvvaiyar Padasalai Tamil Virtual School', html: html(lines) };
  }
  const lines = [
    'Dear ' + first + ' / Parent,',
    p.kind === 'NEVER' ? 'An Avvaiyar Padasalai (APS) Google account has been created: ' + p.row.email + '. Our records show it has not been signed in to yet.'
      : 'Our records show the Avvaiyar Padasalai (APS) Google account ' + p.row.email + ' has not been signed in to for ' + (p.row.daysSinceLogin || 0) + ' days.',
    'This account is used for Google Classroom, Google Meet classes and the APS Classroom Dashboard. Please sign in at https://accounts.google.com with ' + p.row.email + '.',
    'If you do not remember the password, please ' + help + '. APS will never ask for your password by e-mail.',
  ];
  if (ctx.cfg.publicBaseUrl) lines.push('APS Classroom Dashboard: ' + ctx.cfg.publicBaseUrl);
  return { to: [p.to], subject: 'Please sign in to your APS Google account – ' + p.row.email,
    text: lines.join('\n\n') + '\n\nThank you,\nAvvaiyar Padasalai Tamil Virtual School',
    html: '<div style="font-family:Arial,sans-serif;font-size:14px;color:#202124;line-height:1.5">' + lines.map((l) => '<p>' + esc(l) + '</p>').join('') + '<p>Thank you,<br><b>Avvaiyar Padasalai Tamil Virtual School</b></p></div>' };
}

/** `skipProtected` (v0.58.1, "Select all" in batches): a refused / unknown account is skipped and reported instead of stopping the batch. */
async function setSuspended(ctx: AppContext, token: unknown, emailsRaw: unknown, reasonRaw: unknown, ack: unknown, suspend: boolean, skipProtected = false) {
  const action = suspend ? 'SUSPEND' : 'RESTORE';
  const { a, s } = await viewer(ctx, token, action);
  needWrite(a);
  if (!a.canSuspend) { await audit(s, { admin: a.email, role: a.role, action: 'DENIED', reason: action, result: 'DENIED' }); throw new Error('Suspend / Restore is for Super Admins only (WORKSPACE_ADMIN_SUSPEND is off).'); }
  const reason = String(reasonRaw || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 300);
  if (reason.length < 5) throw new Error('Please enter a reason (at least 5 characters).');
  const emails = listOfEmails(emailsRaw, ctx.cfg.workspace.bulkMax);
  const all = (await rows(ctx, s)).rows, by = new Map(all.map((r) => [r.email, r]));
  // check every account first: one refused account stops the whole request (nothing is half done) — unless skipProtected
  const plan: WsRow[] = [], skipped: { email: string; why: string }[] = [];
  for (const e of emails) {
    const r = by.get(e);
    if (!r) { if (skipProtected) { skipped.push({ email: e, why: 'not in the Google Workspace list' }); continue; } throw new Error(e + ' is not in the Google Workspace list. Press Sync and try again.'); }
    if (suspend) {
      const why = isProtectedAccount(ctx.cfg, r, a.email);
      if (why) { await audit(s, { admin: a.email, role: a.role, action, target: e, orgUnit: r.orgUnit, prevStatus: 'Active', newStatus: 'Active', reason, result: 'REFUSED', error: why }); if (skipProtected) { skipped.push({ email: e, why }); continue; } throw new Error(e + ': ' + why); }
      if (activeInAps(r.aps) && ack !== true) throw new Error(e + ' is still active in APS (' + r.apsLabel + '). Tick the confirmation to suspend anyway.');
    }
    plan.push(r);
  }
  const cid = randomUUID().slice(0, 18), done: string[] = [], failed: { email: string; error: string }[] = [];
  for (const r of plan) {
    const prev = r.suspended ? 'Suspended' : 'Active';
    if (r.suspended === suspend) { done.push(r.email); await audit(s, { admin: a.email, role: a.role, action, target: r.email, orgUnit: r.orgUnit, prevStatus: prev, newStatus: prev, reason, result: 'NO_CHANGE', correlationId: cid }); continue; }
    try {
      await s.directory.setSuspended(r.email, suspend);
      done.push(r.email);
      await audit(s, { admin: a.email, role: a.role, action, target: r.email, orgUnit: r.orgUnit, prevStatus: prev, newStatus: suspend ? 'Suspended' : 'Active', reason, result: 'SUCCESS', correlationId: cid });
    } catch (e) {
      const msg = friendlyGoogleError(e, true);
      failed.push({ email: r.email, error: msg });
      await audit(s, { admin: a.email, role: a.role, action, target: r.email, orgUnit: r.orgUnit, prevStatus: prev, newStatus: prev, reason, result: 'FAILED', error: String((e as Error).message || e).slice(0, 200), correlationId: cid });
      if (/not set up yet/.test(msg)) break; // the scope is missing — every other account would fail the same way
    }
  }
  if (done.length) { // keep the saved list in step without a full re-read
    const snap = await s.store.getSnapshot();
    if (snap) { for (const u of snap.users) if (done.indexOf(u.email) > -1) { u.suspended = suspend; if (!suspend) u.suspensionReason = ''; else u.suspensionReason = 'ADMIN'; } await s.store.saveSnapshot(snap); }
    memo = null;
  }
  if (!done.length && failed.length) throw new Error(failed[0].error);
  return { done, failed, skipped, correlationId: cid };
}

export function registerWorkspace(reg: Registry): void {
  reg.register('workspaceStatus', async (ctx, [token]) => {
    const sess = await requireSession(ctx, token);
    const a = ctx.workspace ? accessOf(ctx, sess.email, sess.role) : null;
    if (!a) return { enabled: false };
    const ws = ctx.cfg.workspace;
    return { enabled: true, role: a.role, roleLabel: ROLE_LABEL[a.role] || a.role, readOnly: a.readOnly, canWrite: a.canWrite, canSuspend: a.canSuspend,
      canExport: a.canWrite, reminderOn: ws.reminderOn && !!ctx.workspace!.mail, domains: ws.domains, inactiveDays: ws.inactiveDays, newDays: ws.newDays,
      cooldownDays: ws.cooldownDays, syncMinutes: ws.syncMinutes, bulkMax: ws.bulkMax, reminderHourly: ws.reminderHourly, flagText: FLAG_TEXT, adminConsole: 'https://admin.google.com/ac/users' };
  });
  reg.register('workspaceList', async (ctx, [token, query]) => {
    const { s } = await viewer(ctx, token);
    const q = cleanQuery(query), r = await rows(ctx, s);
    const hit = filterRows(r.rows, q), start = (q.page! - 1) * q.pageSize!;
    const missing = missingAccounts(r.users, r.aps, ctx.cfg.workspace, 50);
    return { syncedAt: r.syncedAt, warning: r.warning, total: hit.length, page: q.page, pageSize: q.pageSize, users: hit.slice(start, start + q.pageSize!).map(pub),
      summary: summaryOf(r.rows), missing, orgUnits: Array.from(new Set(r.rows.map((x) => x.orgUnit))).sort().slice(0, 200) };
  });
  reg.register('workspaceUser', async (ctx, [token, emailRaw]) => {
    const { a, s } = await viewer(ctx, token);
    const e = normalizeEmail(emailRaw); const R = await rows(ctx, s); const r = e ? R.rows.find((x) => x.email === e) : undefined;
    if (!r) throw new Error('That account is not in the Google Workspace list.');
    const p = await personalEmail(s, r, R.zoho);
    await audit(s, { admin: a.email, role: a.role, action: 'VIEW_USER', target: r.email, orgUnit: r.orgUnit });
    const mask = (x: string) => (a.readOnly && x ? x.slice(0, 2) + '•••@' + (x.split('@')[1] || '') : x);
    return { user: { ...pub(r), suspensionReason: r.suspensionReason, archived: r.archived, flagText: r.flags.map((f) => FLAG_TEXT[f] || f) },
      personal: { email: mask(p.email), source: p.source, reason: p.reason }, reminders: (await s.store.reminders(r.email, 20).catch(() => [])).map((x) => ({ ...x, to: mask(x.to) })),
      protected: isProtectedAccount(ctx.cfg, r, a.email) };
  });
  reg.register('workspaceSync', async (ctx, [token]) => {
    const { a, s } = await viewer(ctx, token, 'SYNC');
    needWrite(a);
    const now = nowOf(s);
    if (now - lastManualSync < SYNC_GAP) throw new Error('The list was synced less than 2 minutes ago. Please wait a moment.');
    lastManualSync = now;
    try {
      const snap = await syncNow(ctx, s);
      await zohoIndex(ctx, s, true);
      await audit(s, { admin: a.email, role: a.role, action: 'SYNC', result: 'SUCCESS', newStatus: String(snap.users.length) });
      return { syncedAt: snap.at, count: snap.users.length };
    } catch (e) {
      const msg = friendlyGoogleError(e, false);
      await audit(s, { admin: a.email, role: a.role, action: 'SYNC', result: 'FAILED', error: String((e as Error).message || e).slice(0, 200) });
      throw new Error(msg);
    }
  });
  reg.register('workspaceReminderPreview', async (ctx, [token, emails, type]) => {
    const { a, s } = await viewer(ctx, token, 'REMINDER');
    needWrite(a);
    if (!ctx.cfg.workspace.reminderOn) throw new Error('Reminder e-mails are switched off (WORKSPACE_REMINDER_ENABLED).');
    const p = await reminderPlan(ctx, s, listOfEmails(emails, ctx.cfg.workspace.bulkMax), typeOf(type));
    return { eligible: p.ok.map((x) => ({ email: x.row.email, name: x.row.name, kind: x.kind, to: x.to, cc: x.cc, source: x.source })), skipped: p.skipped, mailOn: !!s.mail };
  });
  reg.register('workspaceSendReminder', async (ctx, [token, emails, confirmCount, type]) => {
    const { a, s } = await viewer(ctx, token, 'REMINDER');
    needWrite(a);
    if (!ctx.cfg.workspace.reminderOn) throw new Error('Reminder e-mails are switched off (WORKSPACE_REMINDER_ENABLED).');
    if (!s.mail) throw new Error('E-mail from the Azure Dashboard is not switched on (AZURE_MAIL).');
    const p = await reminderPlan(ctx, s, listOfEmails(emails, ctx.cfg.workspace.bulkMax), typeOf(type));
    if (!p.ok.length) throw new Error('None of the chosen accounts can get a reminder now.');
    if (Number(confirmCount) !== p.ok.length) throw new Error('The list changed since the preview (' + p.ok.length + ' now). Please preview again.');
    const now = nowOf(s), mine = (sentByAdmin.get(a.email) || []).filter((x) => now - x < 3600_000);
    const cap = ctx.cfg.workspace.reminderHourly;
    if (mine.length + p.ok.length > cap) throw new Error('At most ' + cap + ' reminder e-mails per hour (' + mine.length + ' sent in the last hour). Please try again later.');
    const cid = randomUUID().slice(0, 18), sent: string[] = [], failed: string[] = [];
    for (const x of p.ok) {
      let r: SendResult;
      try { r = await s.mail.send(reminderMessage(ctx, x)); } catch (e) { r = { ok: false, mode: 'LIVE', error: String((e as Error).message || e).slice(0, 120) }; }
      const status = r.ok ? 'SENT' + (r.mode !== 'LIVE' ? ' (' + r.mode + ')' : '') : 'FAILED: ' + (r.error || r.mode);
      await s.store.addReminder({ at: new Date(nowOf(s)).toISOString(), email: x.row.email, to: [x.to].concat(x.cc).join(','), source: x.source, by: a.email, kind: x.kind, status }).catch(() => undefined);
      await audit(s, { admin: a.email, role: a.role, action: 'REMINDER', target: x.row.email, orgUnit: x.row.orgUnit, reason: x.kind + ' → ' + x.source, result: r.ok ? 'SUCCESS' : 'FAILED', error: r.ok ? '' : status, correlationId: cid });
      if (r.ok) { sent.push(x.row.email); mine.push(now); } else failed.push(x.row.email);
    }
    sentByAdmin.set(a.email, mine); memo = null;
    if (!sent.length) throw new Error('The reminder e-mails could not be sent. Please try again later.');
    return { sent, failed, skipped: p.skipped, correlationId: cid };
  });
  const skipOf = (o: unknown) => !!(o && typeof o === 'object' && (o as any).skipProtected === true);
  reg.register('workspaceSuspend', async (ctx, [token, emails, reason, ack, opts]) => setSuspended(ctx, token, emails, reason, ack, true, skipOf(opts)));
  reg.register('workspaceRestore', async (ctx, [token, emails, reason, opts]) => setSuspended(ctx, token, emails, reason, true, false, skipOf(opts)));
  /** v0.58.1 "Select all": every e-mail matching the current filters (the browser then works in batches of WORKSPACE_BULK_MAX). */
  reg.register('workspaceSelect', async (ctx, [token, query]) => {
    const { a, s } = await viewer(ctx, token, 'SELECT');
    needWrite(a);
    const hit = filterRows((await rows(ctx, s)).rows, cleanQuery(query));
    return { total: hit.length, emails: hit.slice(0, 3000).map((r) => r.email) };
  });
  reg.register('workspaceExport', async (ctx, [token, query]) => {
    const { a, s } = await viewer(ctx, token, 'EXPORT');
    needWrite(a);
    const q = cleanQuery(query), hit = filterRows((await rows(ctx, s)).rows, q);
    await audit(s, { admin: a.email, role: a.role, action: 'EXPORT', reason: JSON.stringify({ ...q, page: undefined, pageSize: undefined }).slice(0, 300), newStatus: String(hit.length) });
    const d = new Date(nowOf(s)).toISOString().slice(0, 10);
    return { fileName: 'APS-Google-Workspace-Users-' + d + '.csv', csv: csvOf(hit), count: hit.length };
  });
  reg.register('workspaceAudit', async (ctx, [token, filter]) => {
    const { s } = await viewer(ctx, token);
    const f: any = filter && typeof filter === 'object' ? filter : {};
    const str = (k: string, n: number) => (typeof f[k] === 'string' ? f[k].trim().slice(0, n) : '');
    const date = (k: string) => (/^\d{4}-\d{2}-\d{2}/.test(str(k, 30)) ? str(k, 30) : '');
    const action = str('action', 20).toUpperCase();
    return { rows: await s.store.audit({ action: /^[A-Z_]{3,20}$/.test(action) ? action : '', admin: str('admin', 120).toLowerCase(), target: str('target', 120).toLowerCase(),
      from: date('from'), to: date('to') ? date('to').slice(0, 10) + 'T23:59:59.999Z' : '', limit: Math.min(1000, Math.max(10, Math.floor(Number(f.limit) || 200))) }) };
  });
}
