/**
 * v0.46.0 — the transcript's CONTENT, read from the Dashboard's own (authoritative) screens — nothing is computed that APS does not
 * already record, and nothing missing is filled in:
 *   attendance     getAttendanceRecordsForViewer (the student's class sessions; the official overall % from Attendance_Summary)
 *   performance    getGradingData — Google Classroom grades by APS category (Homework, Quiz, Project Work, Examination, Attendance
 *                  activities) incl. grades carried over from an earlier class (Re-Map); average % = points earned / points possible.
 *                  APS has no letter grades, so none are shown.
 *   Tamil Thadam   getTamilThadam — points, level, badges
 *   class / year   the class list (Nilai, section, academic year from APS_CLASSROOM_ROSTER_ACADEMIC_YEAR or the class name)
 * Each read runs AS THE STUDENT (a one-call session, after scope.ts allowed the viewer) so it returns only that student's own rows;
 * if the student's own view is switched off for a screen, it runs as the viewer and keeps only that student's rows.
 */
import type { AppContext } from '../app/context';
import type { Registry } from '../api/registry';
import type { ScopedStudent, Viewer } from './scope';

export interface Transcript {
  transcriptId: string; issuedDate: string; academicYear: string; status: string;
  student: { name: string; email: string; apsId: string; className: string; nilai: string; section: string };
  attendance: { scheduled: number; attended: number; partial: number; missed: number; pct: number; official: boolean } | null;
  performance: { rows: { area: string; graded: number; avgPct: number }[]; overallPct: number | null; graded: number } | null;
  tamilThadam: { points: number; level: string; badges: number } | null;
  unavailable: string[];
}

const AREA: Record<string, string> = { HOMEWORK: 'Homework', QUIZ: 'Quizzes', 'PROJECT WORK': 'Project Work', EXAMINATION: 'Examinations', ATTENDANCE: 'Attendance Activities' };
const ORDER = ['HOMEWORK', 'QUIZ', 'PROJECT WORK', 'EXAMINATION', 'ATTENDANCE'];

export function nyLongDate(d: Date): string { return d.toLocaleDateString('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'long', day: 'numeric' }); }
export function sectionOf(className: string): string { const m = /^[^|]*?-\s*([^|]+?)\s*\|/.exec(className || ''); return m ? m[1].trim() : ''; }
export function academicYearOf(settings: Record<string, string>, className: string): string {
  const s = /^(\d{4})\s*-\s*(\d{4})$/.exec(String(settings.APS_CLASSROOM_ROSTER_ACADEMIC_YEAR || '').trim()); if (s) return s[1] + '-' + s[2];
  const m = /AY(\d{2})-(\d{2})\s*$/i.exec(className || ''); return m ? '20' + m[1] + '-20' + m[2] : '';
}

/** Attendance from the student's own rows (status as recorded, overrides included). */
export function attendanceFrom(rows: any[], email: string): Transcript['attendance'] {
  const mine = (rows || []).filter((r) => r && r.role === 'STUDENT' && String(r.email || '').toLowerCase() === email);
  if (!mine.length) return null;
  const missed = mine.filter((r) => r.status === 'ABSENT').length, partial = mine.filter((r) => r.status === 'PARTIAL').length;
  const official = mine.map((r) => r.overallPct).find((x) => typeof x === 'number' && isFinite(x) && x > 0);
  const attended = mine.length - missed;
  return { scheduled: mine.length, attended, partial, missed, pct: official !== undefined ? Math.round(Number(official) * 10) / 10 : Math.round((attended / mine.length) * 1000) / 10, official: official !== undefined };
}

/** Grades by category from getGradingData (student's own subs + carried grades). */
export function performanceFrom(g: any, email: string): Transcript['performance'] {
  if (!g || !Array.isArray(g.work)) return null;
  const users = new Set((g.students || []).filter((s: any) => String(s.e || '').toLowerCase() === email).map((s: any) => String(s.u)));
  const work = new Map<string, any>(); for (const w of g.work) work.set(String(w.c) + '|' + String(w.id), w);
  const acc = new Map<string, { pts: number; max: number; n: number }>();
  const add = (cat: string, pts: number, max: number) => { if (!(max > 0) || !isFinite(pts)) return; const a = acc.get(cat) || { pts: 0, max: 0, n: 0 }; a.pts += pts; a.max += max; a.n++; acc.set(cat, a); };
  for (const s of (g.subs || [])) {
    if (!users.has(String(s.u))) continue;
    const w = work.get(String(s.c) + '|' + String(s.w)); if (!w || s.g === '' || s.g === null || s.g === undefined) continue;
    add(String(w.cat), Number(s.g), Number(w.max));
  }
  for (const c of (g.carried || [])) if (String(c.e || '').toLowerCase() === email && c.g !== '' && c.g !== null && c.g !== undefined) add(String(c.cat), Number(c.g), Number(c.max));
  const rows = ORDER.filter((k) => acc.has(k)).map((k) => ({ area: AREA[k] || k, graded: acc.get(k)!.n, avgPct: Math.round((acc.get(k)!.pts / acc.get(k)!.max) * 1000) / 10 }));
  for (const [k, a] of acc) if (ORDER.indexOf(k) < 0) rows.push({ area: AREA[k] || k, graded: a.n, avgPct: Math.round((a.pts / a.max) * 1000) / 10 });
  const tot = Array.from(acc.values()).reduce((x, a) => ({ pts: x.pts + a.pts, max: x.max + a.max, n: x.n + a.n }), { pts: 0, max: 0, n: 0 });
  return { rows, overallPct: tot.max > 0 ? Math.round((tot.pts / tot.max) * 1000) / 10 : null, graded: tot.n };
}

async function asStudentThenViewer(ctx: AppContext, reg: Registry, student: ScopedStudent, viewerToken: string, fn: string, argsStudent: unknown[], argsViewer: unknown[]): Promise<any> {
  const t = await ctx.sessions.create({ email: student.email, role: 'student' });
  try { const r = await reg.call(ctx, fn, [t, ...argsStudent]); if (!('err' in r)) return r.ok; } finally { await ctx.sessions.remove(t); }
  const r2 = await reg.call(ctx, fn, [viewerToken, ...argsViewer]);
  if ('err' in r2) throw new Error(String(r2.err).slice(0, 160));
  return r2.ok;
}

export async function buildTranscript(ctx: AppContext, reg: Registry, viewer: Viewer, viewerToken: string, student: ScopedStudent, transcriptId: string, now: Date): Promise<Transcript> {
  const unavailable: string[] = [];
  const [att, grades, td] = await Promise.all([
    asStudentThenViewer(ctx, reg, student, viewerToken, 'getAttendanceRecordsForViewer', [{}], [{}]).catch(() => { unavailable.push('attendance'); return null; }),
    asStudentThenViewer(ctx, reg, student, viewerToken, 'getGradingData', [], []).catch(() => { unavailable.push('grades'); return null; }),
    asStudentThenViewer(ctx, reg, student, viewerToken, 'getTamilThadam', [{}], [{ studentEmail: student.email }]).catch(() => { unavailable.push('Tamil Thadam'); return null; }),
  ]);
  const settings = (ctx.cfg.scriptSettings || {}) as Record<string, string>;
  const year = academicYearOf(settings, student.className) || (td && /^\d{4}-\d{4}$/.test(String(td.year || '')) ? String(td.year) : ''); // the same year as the Transcript ID
  const lvl = td && td.level ? String(td.level.en || td.level.name || td.level.label || '') : '';
  return {
    transcriptId, issuedDate: nyLongDate(now), academicYear: year, status: 'In Progress — enrolled for the ' + (year ? year.replace('-', '–') : 'current') + ' academic year',
    student: { name: student.name, email: student.email, apsId: student.apsId, className: student.className, nilai: student.nilai, section: sectionOf(student.className) },
    attendance: att ? attendanceFrom(Array.isArray(att) ? att : [], student.email) : null,
    performance: grades ? performanceFrom(grades, student.email) : null,
    tamilThadam: td && typeof td.points === 'number' ? { points: td.points, level: lvl, badges: Number(td.badgeCount) || 0 } : null,
    unavailable,
  };
}
