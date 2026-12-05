/**
 * v0.40.0 — Attendance in Azure SQL (step 1 of "Attendance owned by Azure SQL"): the Admin panel's two calls.
 *   attendanceSqlStatus(token)    → { allowed:false } for everyone but Admin / Super Admin; otherwise the per-week check
 *   attendanceSqlCheckNow(token)  → starts an import + check now (one at a time)
 * The role comes from the server-side session (requireSession) — never from the browser.
 */
import type { Registry } from '../registry';
import { requireSession } from '../../app/context';

export const ATT_SQL_ROLES = ['admin', 'superadmin'];

export function registerAttendanceSql(reg: Registry): void {
  reg.register('attendanceSqlStatus', async (ctx, [token]) => {
    const s = await requireSession(ctx, token);
    if (ATT_SQL_ROLES.indexOf(s.role) < 0) return { allowed: false };
    if (!ctx.attSql) return { allowed: true, enabled: false };
    return { allowed: true, enabled: true, ...(await ctx.attSql.status()) };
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
