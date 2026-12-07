/**
 * v0.52.0 — getStudentSummary(token, { query }): ONE student's current grades and attendance for Ask Suga ("what is student ADHIRAN
 * KARTHICK's current grade and attendance %?"), for staff only (Admin / Super Admin / BOD / Head Master / VP / teacher).
 *
 * Re-uses the Student Transcript code, so the numbers are the same as the transcript and the Dashboard:
 *   who may be seen   src/transcript/scope.ts — the students of the classes this person may see (a teacher: their own classes; a limited
 *                     Head Master / VP: their class groups; Admin / BOD: all). A name outside that scope is simply "not found".
 *   the numbers       src/transcript/data.ts buildTranscript — attendance (getAttendanceRecordsForViewer, official % when recorded),
 *                     Google Classroom grades by APS category (getGradingData, points earned / points possible), Tamil Thadam points.
 * The query may be a name (any order, any case, extra spaces), an APS ID (APS3133 / 3133) or an APS e-mail. Several matches → only their
 * names, APS IDs and classes are returned, so the person can choose (no grades for anyone until one student is chosen).
 */
import type { Registry } from '../registry';
import { requireSession } from '../../app/context';
import { scopedCourses, studentsOf, type ScopedStudent } from '../../transcript/scope';
import { buildTranscript } from '../../transcript/data';

export const STUDENT_SUMMARY_ROLES = ['superadmin', 'admin', 'headmaster', 'vcfo_amchsts_bod', 'teacher'];

/** Pure: the students matching the query (tests call it directly). */
export function matchStudents(all: ScopedStudent[], query: unknown): ScopedStudent[] {
  const q = String(query || '').toLowerCase().replace(/[^a-z0-9@._\s஀-௿-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!q) return [];
  const id = /\baps\s*-?\s*(\d{3,6})\b/.exec(q) || /^(\d{3,6})$/.exec(q);
  if (id) { const x = all.filter((s) => s.apsId.toLowerCase().replace(/[^0-9]/g, '') === id[1]); if (x.length) return dedupe(x); }
  if (q.includes('@')) { const x = all.filter((s) => s.email === q); if (x.length) return dedupe(x); }
  const tokens = q.split(' ').filter((t) => t.length > 1);
  if (!tokens.length) return [];
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9஀-௿]+/g, ' ');
  const exact = all.filter((s) => norm(s.name).trim() === tokens.join(' '));
  if (exact.length) return dedupe(exact);
  return dedupe(all.filter((s) => { const n = ' ' + norm(s.name) + ' '; return tokens.every((t) => n.includes(' ' + t) || n.includes(t)); }));
}
/** One entry per student (a student in two classes is still one student; the first class is kept). */
function dedupe(list: ScopedStudent[]): ScopedStudent[] { const m = new Map<string, ScopedStudent>(); for (const s of list) if (!m.has(s.email)) m.set(s.email, s); return Array.from(m.values()); }

export function registerStudentSummary(reg: Registry): void {
  reg.register('getStudentSummary', async (ctx, [token, opts]) => {
    const s = await requireSession(ctx, token);
    if (STUDENT_SUMMARY_ROLES.indexOf(s.role) < 0) throw new Error('Student summaries are for APS staff only.');
    const o: any = opts && typeof opts === 'object' ? opts : {};
    const viewer = { email: s.email, role: s.role };
    const hits = matchStudents(studentsOf(await scopedCourses(ctx, viewer)), o.query);
    if (!hits.length) return { found: 0 };
    if (hits.length > 1) return { found: hits.length, matches: hits.slice(0, 8).map((x) => ({ name: x.name, apsId: x.apsId, className: x.className })) };
    const t = await buildTranscript(ctx, reg, viewer, String(token), hits[0], '', new Date());
    return { found: 1, student: { name: t.student.name, apsId: t.student.apsId, className: t.student.className, nilai: t.student.nilai, section: t.student.section },
      attendance: t.attendance, performance: t.performance, tamilThadam: t.tamilThadam, unavailable: t.unavailable };
  });
}
