/**
 * v0.27.0 — runs one save of a table owned by Azure SQL (src/db/tablesOwner.ts) with the copied Code.gs function, and the
 * signed forward-bridge port that mirrors the result to the Google Sheet (AzureBridge.gs r145: mirror / mirrorStatus /
 * mirrorRead). Kept apart from tablesOwner.ts so that module needs no app context (tests run it with fakes).
 */
import type { AppContext } from '../app/context';
import { gasRun } from '../api/endpoints/classes';
import { bridgeCall, type FetchLike } from '../live/liveSource';
import { decodeSheetGrid, TABLES, TABLES_NOT_READY, SETTINGS_SHEET, isSettingKey, settingsGridAfter, normGrid, type MirrorPort, type MirrorAnswer, type MirrorRequest, type SheetStatus } from './tablesOwner';
import { type OutMail, type TicketIo, READ_ONLY_MSG } from '../gas/runtime';
import { GmailSender, mailTokenProvider, testGuardSettings } from '../mail/gmailSender';

/** Entries of an allow-listed Script Property map that this save added or changed (Apps Script merges them into its own). */
export function changedEntries(before: string | null | undefined, after: string | null | undefined): Record<string, unknown> {
  if (after === null || after === undefined) return {};
  let a: Record<string, unknown> = {}, b: Record<string, unknown> = {};
  try { a = JSON.parse(after) || {}; } catch { return {}; }
  try { b = before ? JSON.parse(before) || {} : {}; } catch { b = {}; }
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(a)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = a[k];
  return out;
}

/** The Code.gs function `fn` for a session Azure has already verified, as an owned save. */
export async function runTableSave(ctx: AppContext, session: { email: string; role: string }, token: string, fn: string, args: unknown[]): Promise<unknown> {
  if (MAILING_FNS.indexOf(fn) > -1) return runTicketSave(ctx, session, token, fn, args); // v0.32.0 Tickets, v0.33.0 Leave
  const owner = ctx.tables!;
  const t = owner.tableForFn(fn);
  const value = await owner.save(fn, session.email, async (writable) => {
    const dirty: Record<string, unknown[][]> = {}; let tz = '';
    const props: Record<string, Record<string, unknown>> = {};
    let appends: Record<string, unknown[][]> = {};
    const live = await ctx.live.get();
    const value = await gasRun(ctx, session, (S) => S[fn](token, ...args), {
      writableSheets: writable, appendSheets: (t && t.appends) || undefined,
      captureMain: (books, writes, added) => {
        for (const wb of [books.main, books.attendance]) if (wb) { Object.assign(dirty, wb.dirtySheets()); tz = tz || wb.getSpreadsheetTimeZone(); }
        for (const p of (t && t.props) || []) { const e = changedEntries(live.script[p], writes[p]); if (Object.keys(e).length) props[p] = e; }
        appends = added || {};
        if (t && t.key === 'settings') { // v0.36.0: Script Property writes → the settings grid; a setting Azure does not own → Apps Script runs it
          const other = Object.keys(writes).filter((k) => !isSettingKey(k));
          if (other.length) throw new Error(READ_ONLY_MSG + ' (setting ' + other[0].slice(0, 60) + ' is not owned by Azure)');
          const cur = owner.gridOf('main', SETTINGS_SHEET);
          const next = settingsGridAfter(cur ? cur.values : null, writes, new Date().toISOString(), session.email);
          if (!cur || JSON.stringify(normGrid(next)) !== JSON.stringify(normGrid(cur.values))) dirty[SETTINGS_SHEET] = next;
          else delete dirty[SETTINGS_SHEET];
        }
      },
    });
    return { value, dirty, timeZone: tz, props, appends };
  });
  // v0.36.0: the next step after a new Announcement ID (posting it) still runs in Apps Script, which must know the ID — wait for the mirror
  if (fn === 'generateAnnouncementId' && !(await owner.landed('main', SETTINGS_SHEET, 8000))) console.warn('[Tables] generateAnnouncementId: the new ID has not reached Apps Script yet (mirror retried every 30 s).');
  // v0.28.0: Code.gs answers saveAccessControl with getAccessControl(); on Azure the switches it shows come from the data
  // source (read before the save), so the answer is built again now that Azure SQL has the change.
  if (fn === 'saveAccessControl' && value && typeof value === 'object') {
    const fresh = await gasRun(ctx, session, (S) => S.getAccessControl(token));
    return Object.assign(fresh, { saved: (value as { saved?: number }).saved });
  }
  return value;
}

/** Signed forward-bridge calls to Apps Script for the mirror. */
export function bridgeMirror(url: string, secret: string, f: FetchLike = fetch as unknown as FetchLike): MirrorPort {
  const call = (p: Record<string, unknown>) => bridgeCall(url, secret, { v: 1, ...p }, f, Date.now, 150_000);
  return {
    send: async (req: MirrorRequest) => (await call({ action: 'mirror', ...req })) as MirrorAnswer,
    status: async (sheets) => (((await call({ action: 'mirrorStatus', sheets })) || {}).sheets || {}) as Record<string, SheetStatus>,
    read: async (sheet, book) => {
      const r = (await call({ action: 'mirrorRead', sheet, book })) || {};
      return { grid: decodeSheetGrid(r.grid), version: Number(r.version) || 0, hash: String(r.hash || ''), exists: !!r.exists };
    },
  };
}

/* ================= v0.32.0 (Phase 5 step 3): Tickets owned by Azure SQL ================= *
 * The same Code.gs save runs on Azure against writable copies of the five ticket sheets. Two things it does outside the sheets:
 *  - EMAIL (tkNotify_ → apsGmailSend_): queued in the run (runtime.ts) and SENT BY AZURE once the save is stored — never before,
 *    so a save that is re-run (another instance saved first) never sends a mail for a ticket that was not stored. A mail Azure
 *    cannot send gets an EMAIL_FAILED audit row (the EMAIL_SENT row the run wrote stays — the log is append-only) and the answer
 *    shows Code.gs's own "The email could not be sent; the ticket is saved." message.
 *  - ATTACHMENTS (tkSaveAttachments_ → Drive): when Code.gs reaches that point (after its own checks) Azure uploads the files
 *    through Apps Script (signed action tkAttach — the same Code.gs function, same type / size limits, same private folder) and
 *    runs the save again with the answer. Apps Script not reachable → the whole save goes to Apps Script, as before.
 * Needs AZURE_MAIL=on (ticket saves send email); otherwise they stay in Apps Script (TICKET_MAIL_OFF → fallback). */
export const TICKET_MAIL_OFF = 'TICKET_MAIL_OFF';
export const TICKET_FNS = (TABLES.find((t) => t.key === 'tickets') || { fns: [] as string[] }).fns;
const AUDIT_SHEET = 'APS_TICKET_AUDIT_LOG';
const MAIL_FAILED_TEXT = 'The email could not be sent; the ticket is saved. Admin has been notified in the audit log.';
const PROFILE_NAMES: Record<string, string> = { TICKETS: 'APS Dashboard Tickets', ATTENDANCE: 'APS Attendance' }; // Code.gs APS_MAIL_PROFILES_ display names

export interface TicketPorts {
  send(from: string, displayName: string, m: OutMail['m']): Promise<{ ok: boolean; error?: string }>;
  upload(email: string, files: unknown[]): Promise<unknown[]>;
  /** tests only; production asks Apps Script (action lvAttendance) */
  leaveAttendance?(email: string, rec: Record<string, string>, actor: { email: string; role: string }): Promise<unknown>;
}
let portsOverride: TicketPorts | null = null;
/** tests: replace the mail / attachment ports */
export function setTicketPorts(p: TicketPorts | null): void { portsOverride = p; }
const senders = new Map<string, GmailSender>();
function ticketPorts(ctx: AppContext): TicketPorts | null {
  if (portsOverride) return portsOverride;
  const cfg = ctx.cfg;
  if (!cfg.mailEnabled || !cfg.serviceAccountJson) return null;
  return {
    send: async (from, name, m) => {
      let g = senders.get(from);
      if (!g) { g = new GmailSender(from, name, mailTokenProvider(cfg.serviceAccountJson, from), testGuardSettings(cfg)); senders.set(from, g); }
      const r = await g.send(m);
      return { ok: r.ok, error: r.error };
    },
    upload: async (email, files) => {
      const r: any = await bridgeCall(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret, { action: 'tkAttach', v: 1, email, files }, fetch as unknown as FetchLike, Date.now, 150_000);
      if (r && typeof r.error === 'string') throw new Error(r.error); // Code.gs's own message (file type / size / count)
      if (!r || !Array.isArray(r.files)) throw new Error('BAD_ANSWER');
      return r.files;
    },
  };
}

/** The mailbox a profile sends From — Code.gs apsMailFrom_ (Script Property, else its default); only an APS mailbox. */
export function ticketMailFrom(ctx: AppContext, live: { script: Record<string, string> }, profile: string): string {
  // Code.gs APS_MAIL_PROFILES_: TICKETS → TICKET_MAIL_FROM (donotreply@), ATTENDANCE → ATTENDANCE_MAIL_FROM (attendance@)
  const [key, dflt] = profile === 'ATTENDANCE' ? ['ATTENDANCE_MAIL_FROM', 'attendance@avvaiyarpadasalai.org'] : ['TICKET_MAIL_FROM', 'donotreply@avvaiyarpadasalai.org'];
  const v = String(live.script[key] || ctx.cfg.scriptSettings[key] || dflt).trim().toLowerCase();
  return ctx.cfg.allowedDomains.indexOf(v.split('@')[1] || '') > -1 ? v : dflt;
}

/** v0.33.0: what differs per mailing table — which new audit rows stand for a sent mail (in send order), how a mail Azure could not
 *  send is recorded (inside a second owned save), and how the answer shows it. */
interface MailingTable {
  auditSheet: string;
  isSentRow(r: unknown[]): boolean;
  correct(S: any, fn: string, failed: { row: unknown[]; error: string }[], before: Record<string, unknown[][]>): unknown;
  patch(fn: string, value: unknown, failedTo: string[][], corrected: unknown): unknown;
}
const fnsOf = (k: string) => (TABLES.find((t) => t.key === k) || { fns: [] as string[] }).fns;
export const MAILING_FNS = TICKET_FNS.concat(fnsOf('leave'), fnsOf('schoolLeave'));
const MAILING: Record<string, MailingTable> = {
  tickets: {
    auditSheet: AUDIT_SHEET,
    isSentRow: (r) => String(r[3]) === 'EMAIL_SENT',
    correct: (S, _fn, failed) => { for (const f of failed) S.tkAudit_({ Ticket_ID: String(f.row[1] || ''), Ticket_Number: String(f.row[2] || '') }, 'EMAIL_FAILED', '', String(f.row[5] || ''), { email: 'system', name: 'Email' }, 'Azure could not send it: ' + f.error); return null; },
    patch: (_fn, value, failedTo) => patchMailResults(value, failedTo),
  },
  // Leave: lvNotify_ keeps per-part results in Notification_Detail ("NOTICE=SENT; CONFIRM=SENT") and the Resend button sends only the parts
  // that are not SENT — so a part Azure could not send is marked FAILED in the leave row too (and Notification_Status recomputed as Code.gs does).
  leave: {
    auditSheet: 'APS_LEAVE_AUDIT',
    isSentRow: (r) => String(r[2]) === 'EMAIL_SENT',
    correct: (S, fn, failed) => {
      let last: any = null;
      for (const f of failed) {
        const id = String(f.row[1] || ''), key = String(f.row[9] || '').split(' · ')[0];
        const rec = (S.lvRows_() || []).filter((x: any) => x.Leave_ID === id)[0];
        if (!rec || !/^[A-Z_]+$/.test(key)) continue;
        const parts = String(rec.Notification_Detail || '').split(';').map((x: string) => x.trim()).filter(Boolean)
          .map((x: string) => (x === key + '=SENT' ? key + '=FAILED Azure could not send it: ' + f.error.slice(0, 100) : x));
        const sent = parts.filter((x: string) => /=SENT$/.test(x)).length;
        rec.Notification_Detail = parts.join('; ').slice(0, 1000);
        rec.Notification_Status = sent === parts.length ? 'SENT' : (sent ? 'PARTIAL' : 'FAILED');
        rec.Updated_At = S.rosterTs_(new Date());
        S.lvWrite_(rec);
        S.lvAudit_('EMAIL_FAILED', rec, { email: 'system', role: 'SYSTEM' }, 'FAILED', key + ' · Azure could not send it: ' + f.error);
        last = { leave: S.lvPublic_(rec, fn === 'retryLeaveNotification'), detail: rec.Notification_Detail, mailFail: S.LV_MSG_.mailFail };
      }
      return last;
    },
    patch: (fn, value, _failedTo, corrected) => {
      const c = corrected as { leave: unknown; detail: string; mailFail: string } | null;
      if (!c || !value || typeof value !== 'object') return value;
      const v = value as Record<string, unknown>;
      if (fn === 'submitLeaveRequest') { v.mailOk = false; v.message = c.mailFail; v.leave = c.leave; }
      else { v.ok = false; v.message = 'The notification could not be sent: ' + c.detail; v.leave = c.leave; }
      return v;
    },
  },
  // School Leave: slNotify_ writes one APS_SCHOOL_LEAVE_EMAIL_LOG row per mailing list (SENT / FAILED) and sets the leave's
  // Notification_Status from those rows; "Resend" sends to the lists without a SENT row. A list Azure could not send to: its row FAILED,
  // the status recomputed the way slNotify_ does, and Notified_Version / Notification_Sent_At back to before when not every list got it.
  schoolLeave: {
    auditSheet: 'APS_SCHOOL_LEAVE_EMAIL_LOG',
    isSentRow: (r) => String(r[5]) === 'SENT',
    correct: (S, _fn, failed, before) => {
      const esh = S.ctaSheet_(S.SL_EMAIL_SHEET_, S.SL_EMAIL_HEADER_), width = S.SL_EMAIL_HEADER_.length;
      const grid = esh.getLastRow() >= 2 ? esh.getRange(2, 1, esh.getLastRow() - 1, width).getValues() : [];
      const byLeave: Record<string, { ver: string; kind: string; failedNow: number }> = {};
      for (const f of failed) {
        const i = grid.findIndex((r: unknown[]) => String(r[0]) === String(f.row[0]));
        if (i < 0) continue;
        const row = grid[i].map(String); row[5] = 'FAILED'; row[6] = ('Azure could not send it: ' + f.error).slice(0, 400);
        esh.getRange(i + 2, 1, 1, width).setNumberFormat('@').setValues([row]); grid[i] = row;
        const id = String(f.row[1]); const b = byLeave[id] = byLeave[id] || { ver: String(f.row[8]), kind: String(f.row[9]), failedNow: 0 }; b.failedNow++;
      }
      const prev: Record<string, string[]> = {};
      for (const r of ((before.APS_SCHOOL_LEAVES || []) as unknown[][]).slice(1)) prev[String(r[0])] = (r || []).map((x) => String(x === null || x === undefined ? '' : x));
      let last: { status: string; failedNow: number } | null = null;
      for (const [id, b] of Object.entries(byLeave)) {
        const o = (S.slReadAll_() || []).filter((x: any) => x.Leave_ID === id)[0]; if (!o) continue;
        const lists: string[] = S.slLists_(), sent: Record<string, boolean> = {};
        for (const r of grid) if (String(r[1]) === id && String(r[5]) === 'SENT' && String(r[8]) === b.ver && String(r[9]) === b.kind) sent[String(r[2])] = true;
        const all = lists.every((l) => sent[l]), some = lists.some((l) => sent[l]);
        if (b.kind === 'ANNOUNCEMENT') {
          o.Notification_Status = all ? 'SENT' : (some ? 'PARTIAL' : 'FAILED');
          if (!all && prev[id]) { o.Notified_Version = prev[id][16] || ''; o.Notification_Sent_At = prev[id][14] || ''; }
        } else o.Notification_Status = all ? 'CANCELLATION_SENT' : 'CANCELLATION_' + (some ? 'PARTIAL' : 'FAILED');
        S.slWrite_(o);
        S.slAudit_(id, 'NOTIFICATION_' + (some ? 'PARTIAL' : 'FAILED'), b.kind + ' v' + b.ver, b.failedNow + ' list(s) Azure could not send to — use Resend', 'system');
        last = { status: o.Notification_Status, failedNow: b.failedNow };
      }
      return last;
    },
    patch: (_fn, value, _failedTo, corrected) => {
      const c = corrected as { status: string; failedNow: number } | null;
      if (!c) return value;
      const walk = (x: any): boolean => {
        if (!x || typeof x !== 'object') return false;
        if (typeof x.status === 'string' && typeof x.sent === 'number' && typeof x.failed === 'number' && Array.isArray(x.lists)) { x.status = c.status; x.sent = Math.max(0, x.sent - c.failedNow); x.failed += c.failedNow; return true; }
        return Object.values(x).some(walk);
      };
      walk(value);
      return value;
    },
  },
};

/** Apps Script does one step for a save: the attachments (Drive) or a student's captured attendance (attendance spreadsheet). */
async function appsScriptStep(ctx: AppContext, ports: TicketPorts, email: string, need: NonNullable<TicketIo['need']>): Promise<unknown> {
  if (need.kind === 'attach') return ports.upload(email, need.files);
  if (ports.leaveAttendance) return ports.leaveAttendance(email, need.rec, need.actor);
  const r: any = await bridgeCall(ctx.cfg.appsScriptBridgeUrl, ctx.cfg.appsScriptBridgeSecret, { action: 'lvAttendance', v: 1, email, rec: need.rec, actor: need.actor }, fetch as unknown as FetchLike, Date.now, 150_000);
  if (!r || typeof r !== 'object') throw new Error('BAD_ANSWER');
  return r;
}

async function runTicketSave(ctx: AppContext, session: { email: string; role: string }, token: string, fn: string, args: unknown[]): Promise<unknown> {
  const owner = ctx.tables!;
  const t = owner.tableForFn(fn)!;
  const M = MAILING[t.key];
  const ports = ticketPorts(ctx);
  if (!ports) throw new Error(TICKET_MAIL_OFF);
  let uploaded: unknown[] | null = null, attendance: unknown | null = null;
  let outbox: OutMail[] = [], sentRows: unknown[][] = [], beforeGrids: Record<string, unknown[][]> = {};
  const value = await owner.save(fn, session.email, async (writable) => {
    const before = new Set(((owner.gridOf(t.book, M.auditSheet) || { values: [] }).values || []).slice(1).map((r) => JSON.stringify(r)));
    beforeGrids = {}; for (const s of t.sheets) beforeGrids[s.name] = ((owner.gridOf(t.book, s.name) || { values: [] }).values || []) as unknown[][];
    for (let step = 0; step < 4; step++) {
      const io: TicketIo = { outbox: [], uploaded, attendance, need: null };
      const dirty: Record<string, unknown[][]> = {}; let tz = '';
      let v: unknown, err: unknown = null;
      try {
        v = await gasRun(ctx, session, (S) => S[fn](token, ...JSON.parse(JSON.stringify(args))), {
          writableSheets: writable, ticketIo: io,
          captureMain: (books) => { for (const wb of [books.main, books.attendance]) if (wb) { Object.assign(dirty, wb.dirtySheets()); tz = tz || wb.getSpreadsheetTimeZone(); } },
        });
      } catch (e) { err = e; }
      const need = io.need;
      if (need && ((need.kind === 'attach' && !uploaded) || (need.kind === 'leaveAttendance' && !attendance))) {
        let got: unknown;
        try { got = await appsScriptStep(ctx, ports, session.email, need); }
        catch (u) {
          const m = String((u as Error).message);
          if (/^[A-Z_]{3,40}$/.test(m) || /fetch|network|timeout/i.test(m)) { console.warn('[Tables] ' + fn + ': Apps Script could not do its part (' + (need.kind === 'attach' ? 'attachments' : 'attendance') + ': ' + m.slice(0, 60) + ') — the save goes to Apps Script.'); throw new Error(TABLES_NOT_READY); }
          throw u; // Code.gs's own message (e.g. a file type it does not allow)
        }
        if (need.kind === 'attach') uploaded = got as unknown[]; else attendance = got;
        continue; // the same save again, with Apps Script's answer
      }
      if (err) throw err;
      outbox = io.outbox.slice();
      sentRows = ((dirty[M.auditSheet] || []).slice(1) as unknown[][]).filter((r) => r && !before.has(JSON.stringify(r)) && M.isSentRow(r));
      return { value: v, dirty, timeZone: tz, props: {} };
    }
    throw new Error('Azure runtime: the save asked Apps Script for the same step again.');
  });
  if (!outbox.length) return value;
  const live = await ctx.live.get();
  const failed: { i: number; error: string }[] = [];
  for (let i = 0; i < outbox.length; i++) {
    const o = outbox[i];
    let r: { ok: boolean; error?: string };
    try { r = await ports.send(ticketMailFrom(ctx, live, o.profile), PROFILE_NAMES[o.profile] || ctx.cfg.mailDisplayName, o.m); } catch (e) { r = { ok: false, error: String((e as Error).message || e) }; }
    if (!r.ok) failed.push({ i, error: String(r.error || 'send failed').slice(0, 200) });
  }
  if (!failed.length) return value;
  console.warn('[Tables] ' + fn + ': ' + failed.length + ' of ' + outbox.length + ' email(s) could not be sent from Azure (' + failed[0].error + ') — recorded as failed (' + t.key + ').');
  let corrected: unknown = null;
  if (sentRows.length === outbox.length) {
    await owner.save(fn, 'system', async (writable) => {
      const dirty: Record<string, unknown[][]> = {}; let tz = '';
      corrected = await gasRun(ctx, null, (S) => M.correct(S, fn, failed.map((f) => ({ row: sentRows[f.i], error: f.error })), beforeGrids), {
        writableSheets: writable,
        captureMain: (books) => { for (const wb of [books.main, books.attendance]) if (wb) { Object.assign(dirty, wb.dirtySheets()); tz = tz || wb.getSpreadsheetTimeZone(); } },
      });
      return { value: null, dirty, timeZone: tz, props: {} };
    }).catch((e) => console.warn('[Tables] the failed email could not be recorded: ' + String((e as Error).message).slice(0, 80)));
  } else console.warn('[Tables] ' + fn + ': ' + outbox.length + ' email(s) but ' + sentRows.length + ' EMAIL_SENT row(s) — failure not recorded in the sheet.');
  return M.patch(fn, value, failed.map((f) => outbox[f.i].m.to), corrected);
}

/** Code.gs tkNotify_ answers { ok, to, cc, error } per mail; a mail Azure could not send says so, with Code.gs's own words. */
export function patchMailResults(value: unknown, failedTo: string[][]): unknown {
  const keys = failedTo.map((t) => JSON.stringify(t));
  const walk = (x: any): void => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (x.ok === true && Array.isArray(x.to) && Array.isArray(x.cc)) { const k = keys.indexOf(JSON.stringify(x.to)); if (k > -1) { x.ok = false; x.error = MAIL_FAILED_TEXT; keys.splice(k, 1); } }
    for (const v of Object.values(x)) walk(v);
  };
  walk(value);
  return value;
}
