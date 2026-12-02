/**
 * v0.27.0 — runs one save of a table owned by Azure SQL (src/db/tablesOwner.ts) with the copied Code.gs function, and the
 * signed forward-bridge port that mirrors the result to the Google Sheet (AzureBridge.gs r145: mirror / mirrorStatus /
 * mirrorRead). Kept apart from tablesOwner.ts so that module needs no app context (tests run it with fakes).
 */
import type { AppContext } from '../app/context';
import { gasRun } from '../api/endpoints/classes';
import { bridgeCall, type FetchLike } from '../live/liveSource';
import { decodeSheetGrid, type MirrorPort, type MirrorAnswer, type MirrorRequest, type SheetStatus } from './tablesOwner';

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
