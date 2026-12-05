/**
 * v0.45.0 — getAttendanceInsights(token, filters): attendance FACTS for Ask Suga's operational answers (Agent Suga v0.5.0).
 *
 * Runs the copied Code.gs getAttendanceRecordsForViewer AS THE SIGNED-IN PERSON (same role checks and scope: Admin / Super Admin /
 * BOD every class, a limited Head Master / VP only their class groups, a teacher only their students), then counts — so Agent Suga
 * never receives raw attendance rows, only small summaries, and never more than that person may see.
 *   filters { date?: 'YYYY-MM-DD' (one day), weekOf?: 'WK-YYYY-MM-DD' (default: the latest week with records), threshold?: number (default 4) }
 * Answer (all counts come from the records; nothing is guessed):
 *   weeks[]            every week with records (weekOf, weekNo, from, to)
 *   week / day         per class and date: conducted (anyone joined), teachers present / absent (+ override reason, substitute), students
 *                      present / partial / absent; totals
 *   students[]         students with ≥ threshold ABSENT classes this school year (name, e-mail, class, classes, absent, partial, %, last attended)
 *   teacherConcerns[]  teacher ABSENT rows of the week (or day): teacher, class, date, status, reason, substitute who joined (if any)
 * On-call accounts (tcs_ / tts_) are never listed as absent (they sit on many rosters); when they join a class they count as substitutes.
 */
import type { Registry } from '../registry';
import { requireSession } from '../../app/context';
import { gasRun } from './classes';

export const INSIGHT_ROLES = ['superadmin', 'admin', 'headmaster', 'vcfo_amchsts_bod', 'teacher'];
const ONCALL = /^(tcs|tts)_/i;
const MAX_LIST = 60;

export interface AttRow { date?: string; weekOf?: string; weekNo?: number | string; courseId?: string; className?: string; personName?: string; email?: string;
  role?: string; status?: string; activeMinutes?: number | string; overrideStatus?: string; overrideReason?: string }
type Session = { date: string; courseId: string; className: string; teachersPresent: string[]; teachersAbsent: { name: string; email: string; status: string; reason: string }[];
  substitutes: string[]; studentsPresent: number; studentsPartial: number; studentsAbsent: number; studentsTotal: number; conducted: boolean };

const lc = (s: unknown) => String(s || '').trim().toLowerCase();
const present = (r: AttRow) => (Number(r.activeMinutes) || 0) > 0 || r.status === 'PRESENT' || r.status === 'PARTIAL';

function sessionsOf(rows: AttRow[]): Session[] {
  const by = new Map<string, Session>();
  for (const r of rows) {
    const k = String(r.courseId) + '|' + String(r.date);
    let s = by.get(k);
    if (!s) { s = { date: String(r.date || ''), courseId: String(r.courseId || ''), className: String(r.className || ''), teachersPresent: [], teachersAbsent: [], substitutes: [], studentsPresent: 0, studentsPartial: 0, studentsAbsent: 0, studentsTotal: 0, conducted: false }; by.set(k, s); }
    const name = String(r.personName || r.email || ''), email = lc(r.email);
    if (present(r)) s.conducted = true;
    if (r.role === 'TEACHER') {
      if (ONCALL.test(email)) { if (present(r)) s.substitutes.push(name); continue; }
      if (r.status === 'ABSENT') s.teachersAbsent.push({ name, email, status: r.status, reason: String(r.overrideReason || '') });
      else s.teachersPresent.push(name);
    } else if (r.role === 'STUDENT') {
      s.studentsTotal++;
      if (r.status === 'ABSENT') s.studentsAbsent++; else if (r.status === 'PARTIAL') s.studentsPartial++; else s.studentsPresent++;
    }
  }
  // a class teacher who joined while another was absent is a substitute too
  for (const s of by.values()) if (s.teachersAbsent.length && s.teachersPresent.length) s.substitutes = s.substitutes.concat(s.teachersPresent);
  return Array.from(by.values()).sort((a, b) => a.date.localeCompare(b.date) || a.className.localeCompare(b.className));
}

function summary(sessions: Session[]) {
  const classes = new Set(sessions.map((s) => s.courseId));
  return { classes: classes.size, sessions: sessions.length, conducted: sessions.filter((s) => s.conducted).length, notConducted: sessions.filter((s) => !s.conducted).length,
    teacherAbsences: sessions.reduce((n, s) => n + s.teachersAbsent.length, 0), studentAbsences: sessions.reduce((n, s) => n + s.studentsAbsent, 0),
    studentRows: sessions.reduce((n, s) => n + s.studentsTotal, 0) };
}

/** Pure: the facts from the records the person may see (tests call it directly). */
export function attendanceInsights(rows: AttRow[], filters: { date?: string; weekOf?: string; threshold?: number } = {}) {
  const threshold = Math.max(1, Math.min(50, Math.floor(Number(filters.threshold) || 4)));
  const weeksMap = new Map<string, { weekOf: string; weekNo: number; from: string; to: string }>();
  for (const r of rows) {
    const w = String(r.weekOf || ''); if (!w) continue;
    const x = weeksMap.get(w) || { weekOf: w, weekNo: Number(r.weekNo) || 0, from: String(r.date || ''), to: String(r.date || '') };
    if (r.date && String(r.date) < x.from) x.from = String(r.date); if (r.date && String(r.date) > x.to) x.to = String(r.date);
    weeksMap.set(w, x);
  }
  const weeks = Array.from(weeksMap.values()).sort((a, b) => b.weekOf.localeCompare(a.weekOf));
  const weekOf = /^WK-\d{4}-\d{2}-\d{2}$/.test(String(filters.weekOf || '')) && weeksMap.has(String(filters.weekOf)) ? String(filters.weekOf) : (weeks[0] ? weeks[0].weekOf : '');
  const weekSessions = sessionsOf(rows.filter((r) => r.weekOf === weekOf));
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(filters.date || '')) ? String(filters.date) : '';
  const daySessions = date ? sessionsOf(rows.filter((r) => r.date === date)) : [];
  // students over the whole school year
  const st = new Map<string, { name: string; email: string; classes: Set<string>; sessions: number; absent: number; partial: number; lastAttended: string }>();
  for (const r of rows) {
    if (r.role !== 'STUDENT') continue;
    const e = lc(r.email); if (!e) continue;
    const x = st.get(e) || { name: String(r.personName || e), email: e, classes: new Set<string>(), sessions: 0, absent: 0, partial: 0, lastAttended: '' };
    x.classes.add(String(r.className || '')); x.sessions++;
    if (r.status === 'ABSENT') x.absent++; else { if (r.status === 'PARTIAL') x.partial++; if (String(r.date || '') > x.lastAttended) x.lastAttended = String(r.date || ''); }
    st.set(e, x);
  }
  const atRisk = Array.from(st.values()).filter((x) => x.absent >= threshold).sort((a, b) => b.absent - a.absent || a.name.localeCompare(b.name));
  const concernSessions = date ? daySessions : weekSessions;
  const teacherConcerns = concernSessions.flatMap((s) => s.teachersAbsent.map((t) => ({ teacher: t.name, email: t.email, className: s.className, date: s.date, status: t.status,
    reason: t.reason, substitute: s.substitutes.join(', '), classConducted: s.conducted })));
  const slim = (s: Session) => ({ date: s.date, className: s.className, conducted: s.conducted, teachersPresent: s.teachersPresent, teachersAbsent: s.teachersAbsent.map((t) => t.name),
    substitutes: s.substitutes, studentsPresent: s.studentsPresent, studentsPartial: s.studentsPartial, studentsAbsent: s.studentsAbsent, studentsTotal: s.studentsTotal });
  return {
    threshold, weeks: weeks.slice(0, 60), schoolYear: summary(sessionsOf(rows)),
    week: weekOf ? { ...(weeksMap.get(weekOf) as { weekOf: string; weekNo: number; from: string; to: string }), totals: summary(weekSessions), sessions: weekSessions.slice(0, 400).map(slim) } : null,
    day: date ? { date, totals: summary(daySessions), sessions: daySessions.slice(0, 200).map(slim) } : null,
    students: atRisk.slice(0, MAX_LIST).map((x) => ({ name: x.name, email: x.email, className: Array.from(x.classes).filter(Boolean).join('; '), classes: x.sessions,
      absent: x.absent, partial: x.partial, attendancePct: x.sessions ? Math.round(((x.sessions - x.absent) / x.sessions) * 100) : 0, lastAttended: x.lastAttended })),
    studentsAtRisk: atRisk.length,
    teacherConcerns: teacherConcerns.slice(0, MAX_LIST), teacherConcernCount: teacherConcerns.length,
  };
}

export function registerAttendanceInsights(reg: Registry): void {
  reg.register('getAttendanceInsights', async (ctx, [token, filters]) => {
    const s = await requireSession(ctx, token);
    if (INSIGHT_ROLES.indexOf(s.role) < 0) throw new Error('Attendance insights are for APS staff only.');
    const f: any = filters && typeof filters === 'object' ? filters : {};
    // the whole school year, read once, exactly as this person's Attendance tab would read it (role checks + scope in the copied code)
    const rows = await gasRun(ctx, { email: s.email, role: s.role }, (S) => S.getAttendanceRecordsForViewer(token, {}), { key: 'getAttendanceRecordsForViewer' }) as AttRow[];
    return attendanceInsights(Array.isArray(rows) ? rows : [], { date: f.date, weekOf: f.weekOf, threshold: f.threshold });
  });
}
