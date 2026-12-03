/**
 * v0.27.0 — runs one save of a table owned by Azure SQL (src/db/tablesOwner.ts) with the copied Code.gs function, and the
 * signed forward-bridge port that mirrors the result to the Google Sheet (AzureBridge.gs r145: mirror / mirrorStatus /
 * mirrorRead). Kept apart from tablesOwner.ts so that module needs no app context (tests run it with fakes).
 */
import type { AppContext } from '../app/context';
import { gasRun } from '../api/endpoints/classes';
import { bridgeCall, type FetchLike } from '../live/liveSource';
import { decodeSheetGrid, TABLES, TABLES_NOT_READY, type MirrorPort, type MirrorAnswer, type MirrorRequest, type SheetStatus } from './tablesOwner';
import { NeedAttachments, type OutMail, type TicketIo } from '../gas/runtime';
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
  if (TICKET_FNS.indexOf(fn) > -1) return runTicketSave(ctx, session, token, fn, args);
  const owner = ctx.tables!;
  const t = owner.tableForFn(fn);
  const value = await owner.save(fn, session.email, async (writable) => {
    const dirty: Record<string, unknown[][]> = {}; let tz = '';
    const props: Record<string, Record<string, unknown>> = {};
    const live = await ctx.live.get();
    const value = await gasRun(ctx, session, (S) => S[fn](token, ...args), {
      writableSheets: writable,
      captureMain: (books, writes) => {
        for (const wb of [books.main, books.attendance]) if (wb) { Object.assign(dirty, wb.dirtySheets()); tz = tz || wb.getSpreadsheetTimeZone(); }
        for (const p of (t && t.props) || []) { const e = changedEntries(live.script[p], writes[p]); if (Object.keys(e).length) props[p] = e; }
      },
    });
    return { value, dirty, timeZone: tz, props };
  });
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
const PROFILE_NAMES: Record<string, string> = { TICKETS: 'APS Dashboard Tickets' };

export interface TicketPorts {
  send(from: string, displayName: string, m: OutMail['m']): Promise<{ ok: boolean; error?: string }>;
  upload(email: string, files: unknown[]): Promise<unknown[]>;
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
  const key = profile === 'TICKETS' ? 'TICKET_MAIL_FROM' : '';
  const v = String((key && (live.script[key] || ctx.cfg.scriptSettings[key])) || 'donotreply@avvaiyarpadasalai.org').trim().toLowerCase();
  return ctx.cfg.allowedDomains.indexOf(v.split('@')[1] || '') > -1 ? v : 'donotreply@avvaiyarpadasalai.org';
}

async function runTicketSave(ctx: AppContext, session: { email: string; role: string }, token: string, fn: string, args: unknown[]): Promise<unknown> {
  const owner = ctx.tables!;
  const ports = ticketPorts(ctx);
  if (!ports) throw new Error(TICKET_MAIL_OFF);
  let uploaded: unknown[] | null = null;
  let outbox: OutMail[] = [], sentRows: unknown[][] = [];
  const value = await owner.save(fn, session.email, async (writable) => {
    const before = new Set(((owner.gridOf('main', AUDIT_SHEET) || { values: [] }).values || []).slice(1).map((r) => String((r || [])[0])));
    for (;;) {
      const io: TicketIo = { outbox: [], uploaded };
      const dirty: Record<string, unknown[][]> = {}; let tz = '';
      try {
        const v = await gasRun(ctx, session, (S) => S[fn](token, ...JSON.parse(JSON.stringify(args))), {
          writableSheets: writable, ticketIo: io,
          captureMain: (books) => { for (const wb of [books.main, books.attendance]) if (wb) { Object.assign(dirty, wb.dirtySheets()); tz = tz || wb.getSpreadsheetTimeZone(); } },
        });
        outbox = io.outbox.slice();
        sentRows = ((dirty[AUDIT_SHEET] || []).slice(1) as unknown[][]).filter((r) => r && !before.has(String(r[0])) && String(r[3]) === 'EMAIL_SENT');
        return { value: v, dirty, timeZone: tz, props: {} };
      } catch (e) {
        if (e instanceof NeedAttachments && !uploaded) {
          try { uploaded = await ports.upload(session.email, e.files); }
          catch (u) { if (/^[A-Z_]{3,40}$/.test(String((u as Error).message)) || /fetch|network|timeout/i.test(String((u as Error).message))) { console.warn('[Tables] ' + fn + ': attachments could not be uploaded through Apps Script (' + String((u as Error).message).slice(0, 60) + ') — the save goes to Apps Script.'); throw new Error(TABLES_NOT_READY); } throw u; }
          continue; // the same save again, now with the uploaded files
        }
        throw e;
      }
    }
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
  console.warn('[Tables] ' + fn + ': ' + failed.length + ' of ' + outbox.length + ' ticket email(s) could not be sent from Azure (' + failed[0].error + ') — EMAIL_FAILED written to the ticket audit log.');
  if (sentRows.length === outbox.length) {
    await owner.save(fn, 'system', async (writable) => {
      const dirty: Record<string, unknown[][]> = {}; let tz = '';
      await gasRun(ctx, null, (S) => { for (const f of failed) { const r = sentRows[f.i]; S.tkAudit_({ Ticket_ID: String(r[1] || ''), Ticket_Number: String(r[2] || '') }, 'EMAIL_FAILED', '', String(r[5] || ''), { email: 'system', name: 'Email' }, 'Azure could not send it: ' + f.error); } }, {
        writableSheets: writable,
        captureMain: (books) => { for (const wb of [books.main, books.attendance]) if (wb) { Object.assign(dirty, wb.dirtySheets()); tz = tz || wb.getSpreadsheetTimeZone(); } },
      });
      return { value: null, dirty, timeZone: tz, props: {} };
    }).catch((e) => console.warn('[Tables] EMAIL_FAILED audit row not stored: ' + String((e as Error).message).slice(0, 80)));
  }
  return patchMailResults(value, failed.map((f) => outbox[f.i].m.to));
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
