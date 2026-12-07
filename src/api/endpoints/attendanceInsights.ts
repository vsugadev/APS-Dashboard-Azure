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
 *   weekAbsentStudents[] v0.52.0: students marked ABSENT in the week (or day): name, e-mail, class, course id, date — for "how did this week's class go"
 *                      (Agent Suga v0.6.0 weekly review); sessions now also carry courseId so the review can join attendance with Google Classroom
 *   teacherTime        v0.52.0: per teacher over the school year — classes taught, how many were SHORTER than shortMinutes (default 90 = 1.5 h)
 *                      by the teacher's own minutes in Meet, average minutes, the scheduled length from the class name; and the short sessions
 *                      of the focus week ("Which teacher's class time is less than 1.5 hours?")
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
/** "FRI 6:30 - 8:00 PM EST" → 90 (minutes); null when the class name has no time range. */
export function scheduledMinutes(className: string): number | null {
  const m = /(\d{1,2}):(\d{2})\s*(AM|PM)?\s*-\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(String(className || ''));
  if (!m) return null;
  const end = (Number(m[4]) % 12) * 60 + Number(m[5]) + (/PM/i.test(m[6] || m[3] || '') ? 720 : 0);
  let start = (Number(m[1]) % 12) * 60 + Number(m[2]) + (/PM/i.test(m[3] || m[6] || '') ? 720 : 0);
  if (start > end) start -= 720; // "11:30 - 1:00 PM"
  const d = end - start; return d > 0 && d <= 300 ? d : null;
}

export function attendanceInsights(rows: AttRow[], filters: { date?: string; weekOf?: string; threshold?: number; shortMinutes?: number } = {}) {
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
  // v0.52.0: who was absent in the week (or day) — on-call accounts never listed
  const weekAbsent = rows.filter((r) => r.role === 'STUDENT' && r.status === 'ABSENT' && (date ? r.date === date : r.weekOf === weekOf) && !ONCALL.test(lc(r.email)))
    .map((r) => ({ name: String(r.personName || r.email || ''), email: lc(r.email), className: String(r.className || ''), courseId: String(r.courseId || ''), date: String(r.date || '') }))
    .sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name) || a.date.localeCompare(b.date));
  // v0.52.0: teacher time in class (the teacher's own Meet minutes; on-call accounts are substitutes, not counted here)
  const shortMinutes = Math.max(15, Math.min(240, Math.floor(Number(filters.shortMinutes) || 90)));
  const tt = new Map<string, { teacher: string; email: string; classes: Set<string>; scheduled: Set<number>; sessions: number; short: number; total: number }>();
  const weekShort: { teacher: string; className: string; date: string; minutes: number; scheduled: number | null }[] = [];
  for (const r of rows) {
    if (r.role !== 'TEACHER' || ONCALL.test(lc(r.email))) continue;
    const mins = Number(r.activeMinutes) || 0; if (mins <= 0) continue; // absent: counted under teacher attendance, not time
    const e = lc(r.email) || String(r.personName || ''), x = tt.get(e) || { teacher: String(r.personName || r.email || ''), email: lc(r.email), classes: new Set<string>(), scheduled: new Set<number>(), sessions: 0, short: 0, total: 0 };
    const sch = scheduledMinutes(String(r.className || ''));
    x.classes.add(String(r.className || '').split('|')[0].trim()); if (sch) x.scheduled.add(sch);
    x.sessions++; x.total += mins; if (mins < shortMinutes) x.short++;
    tt.set(e, x);
    if (mins < shortMinutes && (date ? r.date === date : r.weekOf === weekOf)) weekShort.push({ teacher: x.teacher, className: String(r.className || '').split('|')[0].trim(), date: String(r.date || ''), minutes: Math.round(mins), scheduled: sch });
  }
  const teacherTime = Array.from(tt.values()).map((x) => ({ teacher: x.teacher, email: x.email, classes: Array.from(x.classes).filter(Boolean).join('; '), scheduledMinutes: Array.from(x.scheduled),
    sessions: x.sessions, shortSessions: x.short, avgMinutes: x.sessions ? Math.round(x.total / x.sessions) : 0 }))
    .filter((x) => x.shortSessions > 0 || x.scheduledMinutes.some((m) => m < shortMinutes)).sort((a, b) => b.shortSessions - a.shortSessions || a.avgMinutes - b.avgMinutes);
  weekShort.sort((a, b) => a.minutes - b.minutes);
  const slim = (s: Session) => ({ date: s.date, courseId: s.courseId, className: s.className, conducted: s.conducted, teachersPresent: s.teachersPresent, teachersAbsent: s.teachersAbsent.map((t) => t.name),
    substitutes: s.substitutes, studentsPresent: s.studentsPresent, studentsPartial: s.studentsPartial, studentsAbsent: s.studentsAbsent, studentsTotal: s.studentsTotal });
  return {
    threshold, weeks: weeks.slice(0, 60), schoolYear: summary(sessionsOf(rows)),
    week: weekOf ? { ...(weeksMap.get(weekOf) as { weekOf: string; weekNo: number; from: string; to: string }), totals: summary(weekSessions), sessions: weekSessions.slice(0, 400).map(slim) } : null,
    day: date ? { date, totals: summary(daySessions), sessions: daySessions.slice(0, 200).map(slim) } : null,
    students: atRisk.slice(0, MAX_LIST).map((x) => ({ name: x.name, email: x.email, className: Array.from(x.classes).filter(Boolean).join('; '), classes: x.sessions,
      absent: x.absent, partial: x.partial, attendancePct: x.sessions ? Math.round(((x.sessions - x.absent) / x.sessions) * 100) : 0, lastAttended: x.lastAttended })),
    studentsAtRisk: atRisk.length,
    teacherConcerns: teacherConcerns.slice(0, MAX_LIST), teacherConcernCount: teacherConcerns.length,
    weekAbsentStudents: weekAbsent.slice(0, MAX_LIST * 2), weekAbsentCount: weekAbsent.length,
    shortMinutes, teacherTime: teacherTime.slice(0, MAX_LIST), weekShortSessions: weekShort.slice(0, MAX_LIST),
  };
}

export function registerAttendanceInsights(reg: Registry): void {
  reg.register('getAttendanceInsights', async (ctx, [token, filters]) => {
    const s = await requireSession(ctx, token);
    if (INSIGHT_ROLES.indexOf(s.role) < 0) throw new Error('Attendance insights are for APS staff only.');
    const f: any = filters && typeof filters === 'object' ? filters : {};
    // the whole school year, read once, exactly as this person's Attendance tab would read it (role checks + scope in the copied code)
    const rows = await gasRun(ctx, { email: s.email, role: s.role }, (S) => S.getAttendanceRecordsForViewer(token, {}), { key: 'getAttendanceRecordsForViewer' }) as AttRow[];
    return attendanceInsights(Array.isArray(rows) ? rows : [], { date: f.date, weekOf: f.weekOf, threshold: f.threshold, shortMinutes: f.shortMinutes });
  });
}
