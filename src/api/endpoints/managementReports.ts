/**
 * v0.52.0 — management reads for Ask Suga (Agent Suga v0.6.0). Read-only; nothing is sent, written or changed.
 *
 *   getContinuousAbsence(token, { moreThan })  students who have not attended their Tamil class for more than N consecutive class weeks.
 *        Runs the SAME Code.gs calculation as the Wednesday "Continuous Student Absence" check (saEvaluate_, r107: only classes that were
 *        held, cancelled classes and approved leave skipped, a missing row never counts as an absence), so Ask Suga and the admin e-mail
 *        always agree. The school's rule starts at more than 4 weeks; N below 4 is answered with the 4-week list. Kept to the classes the
 *        asker may see (a teacher: their classes; a limited Head Master / VP: their class groups; Admin / BOD: all).
 *        Staff only (Admin / Super Admin / BOD / Head Master / VP / teacher).
 *
 *   getDailySummaryReport(token, { date?, month? })  the "APS Daily Class Summary & Review — Management Report" (or the monthly one) as
 *        saved in the Daily Summary spreadsheet: the numbers, the summaries (positive / problems / management actions / improvement), the
 *        classes needing attention and the full Tamil report. Default: the latest daily report. The report goes to the board and admin, so
 *        this read is for Admin / Super Admin / BOD / Head Master / VP only.
 */
import type { Registry } from '../registry';
import { requireSession } from '../../app/context';
import { gasRun } from './classes';
import { scopedCourses } from '../../transcript/scope';

export const ABSENCE_ROLES = ['superadmin', 'admin', 'headmaster', 'vcfo_amchsts_bod', 'teacher'];
export const REPORT_ROLES = ['superadmin', 'admin', 'headmaster', 'vcfo_amchsts_bod'];
const SCHOOL_MIN_WEEKS = 4; // ABSENCE_CONFIG.ABSENCE_THRESHOLD_WEEKS in Code.gs: "more than 4"

/** Pure: keep the students over the asked number of weeks and in the asker's classes (all = no class filter). */
export function filterAbsence(q: any[], moreThan: number, courseIds: Set<string> | null) {
  const n = Math.max(SCHOOL_MIN_WEEKS, Math.min(52, Math.floor(Number(moreThan) || SCHOOL_MIN_WEEKS)));
  const list = (q || []).filter((s) => Number(s.weeksAbsent) > n && (!courseIds || String(s.courseIds || '').split(/\s*,\s*/).some((id) => courseIds.has(id))))
    .map((s) => ({ name: s.name, apsId: s.apsId, nilai: s.nilai, classes: s.classes, schedule: s.schedule, weeksAbsent: s.weeksAbsent, lastAttended: s.lastAttended || '',
      absenceStartWeek: s.absenceStartWeek, teachers: (s.teachers || []).map((t: any) => t.name || t.email).join(', '), hm: (s.hm || []).map((t: any) => t.name || t.email).join(', '),
      vp: (s.vp || []).map((t: any) => t.name || t.email).join(', ') }));
  return { moreThan: n, asked: Math.floor(Number(moreThan) || SCHOOL_MIN_WEEKS), schoolRule: SCHOOL_MIN_WEEKS, count: list.length, students: list.slice(0, 80) };
}

const REPORT_FIELDS = ['Report Date', 'Report Month', 'Day', 'Report Generated At', 'Class Count', 'Class Days', 'Class Sessions', 'Student Count', 'Students With Attendance Records', 'Students Present',
  'Attendance %', 'Teachers', 'Available Teachers', 'Not Available Teachers', 'Availability Not Set', 'Temporary Teacher Assignments', 'Classes With Coverage', 'Classes Without Coverage',
  'Technical Issues', 'Student Issues', 'Teacher Issues', 'Class Issues', 'Repeated Issues', 'Unresolved Issues', 'Positive Summary', 'Problem Summary', 'Management Action Summary', 'Improvement Summary', 'Attention Classes',
  'Availability Not Set Classes', 'Email Sent', 'Full Tamil Report'];
/** Pure: the report row for a date / month (default: the latest), only the fields a reader needs (no recipients, no errors). */
export function pickReport(rows: Record<string, string>[], opts: { date?: string; month?: string }) {
  const monthly = /^\d{4}-\d{2}$/.test(String(opts.month || ''));
  const list = (rows || []).filter((r) => String(r['Report Type'] || '').toUpperCase() === (monthly ? 'MONTHLY' : 'DAILY'));
  const keyOf = (r: Record<string, string>) => String(monthly ? r['Report Month'] : r['Report Date'] || '').slice(0, monthly ? 7 : 10);
  const want = monthly ? String(opts.month) : /^\d{4}-\d{2}-\d{2}$/.test(String(opts.date || '')) ? String(opts.date) : '';
  const sorted = list.slice().sort((a, b) => keyOf(b).localeCompare(keyOf(a)));
  const r = want ? sorted.find((x) => keyOf(x) === want) : sorted[0];
  const available = sorted.slice(0, 10).map(keyOf);
  if (!r) return { found: false, type: monthly ? 'MONTHLY' : 'DAILY', asked: want, available };
  const out: Record<string, string> = {};
  for (const f of REPORT_FIELDS) if (r[f] !== undefined && r[f] !== '') out[f] = String(r[f]).slice(0, f === 'Full Tamil Report' ? 8000 : 1500);
  return { found: true, type: monthly ? 'MONTHLY' : 'DAILY', key: keyOf(r), report: out, available };
}

export function registerManagementReports(reg: Registry): void {
  reg.register('getContinuousAbsence', async (ctx, [token, opts]) => {
    const s = await requireSession(ctx, token);
    if (ABSENCE_ROLES.indexOf(s.role) < 0) throw new Error('This report is for APS staff only.');
    const o: any = opts && typeof opts === 'object' ? opts : {};
    const all = ['superadmin', 'admin', 'vcfo_amchsts_bod'].indexOf(s.role) > -1;
    const ids = all ? null : new Set((await scopedCourses(ctx, { email: s.email, role: s.role })).map((c) => String(c.id)));
    const r: any = await gasRun(ctx, { email: s.email, role: s.role }, (S) => S.saEvaluate_(new Date()), { key: 'saEvaluate_' });
    return { runDate: r && r.runDate, evaluated: r && r.evaluated, ...filterAbsence((r && r.qualifying) || [], o.moreThan, ids) };
  });
  reg.register('getDailySummaryReport', async (ctx, [token, opts]) => {
    const s = await requireSession(ctx, token);
    if (REPORT_ROLES.indexOf(s.role) < 0) throw new Error('The Daily Class Summary report is for APS management (Admin, BOD, Head Master / VP).');
    const o: any = opts && typeof opts === 'object' ? opts : {};
    const monthly = /^\d{4}-\d{2}$/.test(String(o.month || ''));
    let rows: Record<string, string>[];
    try {
      rows = await gasRun(ctx, { email: s.email, role: s.role }, (S) => {
        const id = String(S.PropertiesService.getScriptProperties().getProperty('DAILY_SUMMARY_SPREADSHEET_ID') || S.DS_SPREADSHEET_DEFAULT_ || '').trim();
        const sh = S.SpreadsheetApp.openById(id).getSheetByName(monthly ? S.DS_MONTHLY_TAB_ : S.DS_DAILY_TAB_);
        if (!sh || sh.getLastRow() < 2) return [];
        const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), head = v[0].map(String);
        return v.slice(1).map((row: unknown[]) => { const x: Record<string, string> = {}; head.forEach((h: string, i: number) => { const c = row[i]; x[h] = c instanceof Date ? c.toISOString().slice(0, 10) : String(c === null || c === undefined ? '' : c); }); return x; });
      }, { key: 'getDailySummaryReport' }) as Record<string, string>[];
    } catch (e) {
      const m = String((e as Error).message || e);
      return { found: false, unavailable: true, reason: /only opens the APS spreadsheets/i.test(m) ? 'Set the Script Property DAILY_SUMMARY_SPREADSHEET_ID (the Daily Summary spreadsheet ID) so Azure may read it.' : 'The Daily Summary spreadsheet could not be read.' };
    }
    return pickReport(Array.isArray(rows) ? rows : [], { date: o.date, month: o.month });
  });
}
