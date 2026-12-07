/**
 * v0.47.0 — Go-live smoke test (Mon 12/7 of the go-live plan): Admin / Super Admin presses one button and Azure opens the main screens
 * AS EACH TEST ACCOUNT (app setting SMOKE_TEST_ACCOUNTS — a comma list of APS e-mails, one per role: student, teacher, HM / VP, BOD,
 * admin, super admin). The role of each account is decided by the Dashboard (resolveRole, as at sign-in), never typed in.
 * READ screens only (a save is never called — checked against the write list); each account gets a one-call session that is removed
 * right after. The answer is pass / fail / time per screen and nothing else (no data from the screens is returned or logged).
 *   must work   the screens that role uses every day — an error is a FAIL
 *   must refuse screens that role must NOT open — an answer is a FAIL (a security problem)
 */
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import { resolveRole } from '../bridge';
import { normalizeEmail, isApsEmailAllowed } from '../../lib/email';
import { WRITE_THROUGH } from './writes';

export const SMOKE_ROLES = ['admin', 'superadmin'];
type Check = [fn: string, args: unknown[]];
const COMMON: Check[] = [['getDashboardData', []], ['getChatMessages', []], ['transcriptStatus', []], ['communityCard', []]]; // v0.49.0: Community & Culture card (SKIPPED when switched off)
export const SMOKE_PLAN: Record<string, { work: Check[]; refuse: Check[] }> = {
  student: { work: [...COMMON, ['getAttendanceRecordsForViewer', [{}]], ['getTamilThadam', [{}]], ['getMyExamQuestionPapers', []], ['getGradingData', []]],
    refuse: [['getSchoolLeaveAdminData', []], ['getAttendanceInsights', [{}]], ['transcriptSettingsGet', []], ['attendanceSqlStatus', []], ['communitySettingsGet', []], ['getStudentSummary', [{ query: 'test' }]], ['getContinuousAbsence', [{}]], ['getDailySummaryReport', [{}]]] },
  teacher: { work: [...COMMON, ['getAttendanceWeekOptions', []], ['getAttendanceRecordsForViewer', [{}]], ['getGradingData', []], ['listTickets', [{}]], ['getApplyLeaveData', []], ['sugaChatStatus', []]],
    refuse: [['getSchoolLeaveAdminData', []], ['transcriptSettingsGet', []], ['communitySettingsGet', []], ['getDailySummaryReport', [{}]]] },
  headmaster: { work: [...COMMON, ['getAttendanceWeekOptions', []], ['getAttendanceRecordsForViewer', [{}]], ['getAttendanceInsights', [{}]], ['getAssignmentHealthCard', []], ['listTickets', [{}]]],
    refuse: [['transcriptSettingsGet', []], ['communitySettingsGet', []]] },
  vcfo_amchsts_bod: { work: [...COMMON, ['getAttendanceRecordsForViewer', [{}]], ['getAttendanceInsights', [{}]], ['getExaminationHistory', [{}]]],
    refuse: [['transcriptSettingsGet', []], ['transcriptSettingsSave', [{}]], ['communitySettingsGet', []]] },
  admin: { work: [...COMMON, ['getAttendanceRecordsForViewer', [{}]], ['getAttendanceInsights', [{}]], ['getSchoolLeaveAdminData', []], ['getExaminationHistory', [{}]],
    ['getExamQuestionPaperMonitoring', [{}]], ['listTickets', [{}]], ['attendanceSqlStatus', []], ['transcriptSettingsGet', []], ['communitySettingsGet', []]], refuse: [] },
};
SMOKE_PLAN.superadmin = SMOKE_PLAN.admin;
/** A refusal that is only "this feature is switched off here" is not a security answer — reported as SKIPPED, not PASS / FAIL. */
const OFF = /not switched on|not set up|not available for your account|turned off/i;

export interface SmokeRow { account: string; role: string; screen: string; expect: 'work' | 'refuse'; result: 'PASS' | 'FAIL' | 'SKIPPED'; ms: number; note: string }
const masked = (e: string) => e.replace(/^([^@]{2})[^@]*/, '$1•••');

export async function runSmoke(ctx: AppContext, reg: Registry, accounts: string[], now: () => number = Date.now): Promise<{ rows: SmokeRow[]; summary: string }> {
  const rows: SmokeRow[] = [];
  for (const raw of accounts.slice(0, 12)) {
    const email = normalizeEmail(raw);
    if (!email || !isApsEmailAllowed(email, ctx.cfg.allowedDomains)) { rows.push({ account: masked(String(raw)), role: '-', screen: '-', expect: 'work', result: 'FAIL', ms: 0, note: 'not an APS e-mail' }); continue; }
    const r0 = await resolveRole(ctx, email), role = String(r0 || '');
    const plan = r0 ? SMOKE_PLAN[role] : null;
    if (!plan) { rows.push({ account: masked(email), role: role || '?', screen: '-', expect: 'work', result: 'FAIL', ms: 0, note: 'no smoke plan for this role (or the role could not be read)' }); continue; }
    for (const [expect, list] of [['work', plan.work], ['refuse', plan.refuse]] as const) for (const [fn, args] of list) {
      if (WRITE_THROUGH.indexOf(fn) > -1 && fn !== 'transcriptSettingsSave') continue; // never a save (the one save listed is a must-refuse check for BOD)
      if (!reg.has(fn)) { rows.push({ account: masked(email), role, screen: fn, expect, result: 'SKIPPED', ms: 0, note: 'not on this Azure version' }); continue; }
      const token = await ctx.sessions.create({ email, role });
      const t0 = now();
      let ok = false, note = '';
      try {
        const r = await reg.call(ctx, fn, [token, ...args]); ok = !('err' in r); note = 'err' in r ? String(r.err).slice(0, 140) : '';
        // a screen that answers { allowed: false } / { enabled: false } refused this person (as attendanceSqlStatus, transcriptStatus do)
        const v: any = 'err' in r ? null : r.ok;
        if (ok && v && typeof v === 'object' && (v.allowed === false || v.enabled === false)) { ok = false; note = expect === 'work' ? 'answered "not allowed / not switched on" for this role' : 'refused (allowed: false)'; if (expect === 'work' && v.enabled === false) note = 'not switched on here'; }
      }
      catch (e) { note = String((e as Error).message || e).slice(0, 140); }
      finally { await ctx.sessions.remove(token); }
      const ms = now() - t0;
      const off = !ok && OFF.test(note);
      const result: SmokeRow['result'] = off ? 'SKIPPED' : expect === 'work' ? (ok ? 'PASS' : 'FAIL') : (ok ? 'FAIL' : 'PASS');
      rows.push({ account: masked(email), role, screen: fn, expect, result, ms, note: result === 'FAIL' && expect === 'refuse' ? 'SECURITY: this role could open it' : note });
    }
  }
  const n = (r: string) => rows.filter((x) => x.result === r).length;
  return { rows, summary: n('PASS') + ' passed, ' + n('FAIL') + ' failed, ' + n('SKIPPED') + ' skipped' };
}

export function registerSmoke(reg: Registry): void {
  reg.register('smokeTestStatus', async (ctx, [token]) => {
    const s = await requireSession(ctx, token);
    if (SMOKE_ROLES.indexOf(s.role) < 0) return { allowed: false };
    return { allowed: true, accounts: (ctx.cfg.smokeAccounts || []).length };
  });
  reg.register('smokeTestRun', async (ctx, [token]) => {
    const s = await requireSession(ctx, token);
    if (SMOKE_ROLES.indexOf(s.role) < 0) throw new Error('Only APS administrators can run the smoke test.');
    const list = ctx.cfg.smokeAccounts || [];
    if (!list.length) throw new Error('Set the app setting SMOKE_TEST_ACCOUNTS (one APS test account per role, comma separated).');
    const r = await runSmoke(ctx, reg, list);
    console.log('[Smoke] go-live smoke test by ' + s.role + ': ' + r.summary + (r.rows.some((x) => x.result === 'FAIL') ? ' — failed: ' + r.rows.filter((x) => x.result === 'FAIL').map((x) => x.role + '/' + x.screen).slice(0, 10).join(', ') : ''));
    return r;
  });
}
