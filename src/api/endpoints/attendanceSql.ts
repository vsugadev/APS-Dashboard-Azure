/**
 * v0.40.0 — Attendance in Azure SQL (step 1 of "Attendance owned by Azure SQL"): the Admin panel's two calls.
 *   attendanceSqlStatus(token)    → { allowed:false } for everyone but Admin / Super Admin; otherwise the per-week check
 *   attendanceSqlCheckNow(token)  → starts an import + check now (one at a time)
 * The role comes from the server-side session (requireSession) — never from the browser.
 */
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';

export const ATT_SQL_ROLES = ['admin', 'superadmin'];
export const ATT_SHADOW_JOB = 'apsDailyAttendanceSync';

/** v0.41.0 — step 3: is attendance owned by Azure SQL, the last sync run on Azure, and mirrors not landed in the Google Sheet yet. */
export function ownerStatus(ctx: AppContext): { owned: boolean; ready: boolean; running: boolean; lastRun: unknown; pendingMirrors: number } {
  const o = ctx.attOwner;
  if (!o) return { owned: false, ready: false, running: false, lastRun: null, pendingMirrors: 0 };
  const pend = ctx.tables ? ctx.tables.pending().filter((k) => k.indexOf('attendance\u0000') === 0).length : 0;
  return { owned: true, ready: o.ready(), running: o.running, lastRun: o.lastRun, pendingMirrors: pend };
}

/**
 * v0.40.1 — step 2 gate: the native attendance sync's shadow runs (Azure runs the same Code.gs sync after Apps Script and compares the
 * week sheets row by row). `configured` = NATIVE_SHADOW lists apsDailyAttendanceSync; `streak` = matching runs in a row (newest first).
 */
export async function shadowStatus(ctx: AppContext): Promise<{ configured: boolean; runs: { at: string; verdict: string; summary: string }[]; streak: number; lastSevenMatch: number; error?: string }> {
  const ns = ctx.nativeShadow;
  if (!ns || !ns.covers(ATT_SHADOW_JOB)) return { configured: false, runs: [], streak: 0, lastSevenMatch: 0 };
  try {
    const rows = await ns.history(ATT_SHADOW_JOB, 14);
    const runs = rows.map((r) => ({ at: r.at, verdict: r.verdict, summary: r.summary.split('\n').filter((l) => /^AWK\d+ATT:|^native run failed|^no sheet changed/.test(l)).slice(0, 3).join(' · ').slice(0, 400) }));
    let streak = 0; for (const r of runs) { if (r.verdict === 'MATCH') streak++; else break; }
    return { configured: true, runs, streak, lastSevenMatch: runs.slice(0, 7).filter((r) => r.verdict === 'MATCH').length };
  } catch (e) {
    return { configured: true, runs: [], streak: 0, lastSevenMatch: 0, error: 'shadow results could not be read: ' + String((e as Error).message).slice(0, 120) };
  }
}

/** v0.44.0 — step 4: where attendance reads were answered since the app started, and whether the Azure-SQL-only guard is on. */
export function readsStatus(ctx: AppContext): { guard: boolean; owned: boolean; sql: number; google: number; waited: number; refused: number; since: string } | null {
  const d: any = ctx.data;
  if (!d || !d.attReads) return null;
  return { guard: !!d.attGuard, owned: !!(ctx.tables && ctx.tables.tables.some((t) => t.key === 'attendance')), ...d.attReads };
}

export function registerAttendanceSql(reg: Registry): void {
  reg.register('attendanceSqlStatus', async (ctx, [token]) => {
    const s = await requireSession(ctx, token);
    if (ATT_SQL_ROLES.indexOf(s.role) < 0) return { allowed: false };
    const shadow = await shadowStatus(ctx), owner = ownerStatus(ctx), reads = readsStatus(ctx);
    if (!ctx.attSql) return { allowed: true, enabled: false, shadow, owner, reads };
    return { allowed: true, enabled: true, ...(await ctx.attSql.status()), shadow, owner, reads };
  });
  reg.register('attendanceSqlCheckNow', async (ctx, [token]) => {
    const s = await requireSession(ctx, token);
    if (ATT_SQL_ROLES.indexOf(s.role) < 0) throw new Error('Only APS administrators can run this check.');
    if (!ctx.attSql) throw new Error('Attendance in Azure SQL is not switched on (ATT_SQL_MINUTES, Azure SQL, ATTENDANCE_SPREADSHEET_ID).');
    if (ctx.attSql.running) return { started: false, reason: 'A check is already running.' };
    void ctx.attSql.runOnce();
    return { started: true };
  });
}
