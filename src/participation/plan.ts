/**
 * v0.59.0 Weekly Availability Participation — who is expected to confirm in a week, read with the COPIED Code.gs readers (same rules
 * as the Class Teacher Availability report and the r166 reminder):
 *   classes  = ACTIVE Google Classrooms of the academic year (ctaAyMatch_), minus classes on an APS school leave that week (apsLeaveSkip_)
 *   teacher  = the class teacher of ctaBuildReport_ (Course Description PRIMARY_TEACHER, else the first eligible Classroom teacher)
 *   answer   = Teacher_Weekly_Availability (readTeacherAvailabilityMap_): confirmed / not_available / pending
 *   leave    = an APPROVED Apply-Leave (lvRows_) covering the class date → that class is not expected
 * Nothing is written here.
 */
import { NeedData } from '../gas/runtime';

export interface PlanClass { id: string; name: string; nilai: string; section: string; date: string; status: string; alternative: string; updatedAt: string; onLeave: boolean }
export interface PlanTeacher { email: string; name: string; classes: PlanClass[] }
export interface WeekPlan { weekId: string; label: string; teachers: PlanTeacher[]; answered: number; appsScriptReminderOn: boolean }

/** Runs with the Code.gs scope `S` (inside gasRun). */
export function planWithScope(S: any, weekId: string, allCourses: any[]): WeekPlan {
  const cfg = S.ctaConfig_();
  const norm = (e: unknown) => String(e || '').trim().toLowerCase();
  const courses: any[] = (allCourses || [])
    .filter((c: any) => S.ctaAyMatch_(c.name, cfg.academicYear) && (!c.courseState || c.courseState === 'ACTIVE'))
    .filter((c: any) => !S.apsLeaveSkip_('TEACHER_AVAILABILITY', S.apsClassDateInWeek_(weekId, S.examQpParseClassName_(c.name).dayOfWeek)));
  const roles = S.readConfiguredUserRoles_(), rule = S.ctaExcludeRule_(), map = S.readTeacherAvailabilityMap_() || {};
  const classTeacher = (c: any) => { // = ctaBuildReport_'s classTeacher(c)
    const p = S.primaryTeacherOf_(c);
    if (p && p.email && (p.apsRoles || []).indexOf('PRIMARY_TEACHER') > -1) return p;
    const list = (c.teachers || []).filter((t: any) => t.email && !t.supportRole && !S.ctaExcluded_(t.email, rule, roles));
    return list.filter((t: any) => !S.isHiddenTeacherName_(t.name, t.email))[0] || null;
  };
  const leave: Record<string, { start: string; end: string }[]> = {};
  for (const r of S.lvRows_() || []) {
    if (String(r.Status || '').toUpperCase() !== 'APPROVED') continue;
    (leave[norm(r.User_Email)] = leave[norm(r.User_Email)] || []).push({ start: String(r.Leave_Start_Date || '').slice(0, 10), end: String(r.Leave_End_Date || r.Leave_Start_Date || '').slice(0, 10) });
  }
  const byEmail: Record<string, PlanTeacher> = {};
  let answered = 0;
  for (const c of courses) {
    const t = classTeacher(c); const email = norm(t && t.email);
    if (!email) continue;
    const a = map[weekId + '|' + String(c.id)];
    const status = a ? String(a.status || 'pending') : 'pending';
    if (status !== 'pending') answered++;
    const parsed = S.examQpParseClassName_(c.name) || {};
    const date = S.apsClassDateInWeek_(weekId, parsed.dayOfWeek) || '';
    // v0.64.0: a class covered by an On-Call teacher this week ("Not Available → On-Call Assigned") counts like approved leave
    const onLeave = (!!date && (leave[email] || []).some((l) => l.start && l.start <= date && date <= (l.end || l.start))) || (status === 'not_available' && !!a && String(a.alternative || '') === 'on_call_assigned');
    const p = byEmail[email] || (byEmail[email] = { email, name: '', classes: [] });
    if (!p.name) { const n = String(t.name || '').trim(); p.name = n && norm(n) !== email ? n : (S.findDisplayName_(courses, email) || ''); if (!p.name || norm(p.name) === email) p.name = S.localPartOfEmail_(email); }
    p.classes.push({ id: String(c.id), name: String(c.name || ''), nilai: String(S.extractNilaiFromCourseName_(c.name) || ''), section: String(c.section || ''), date, status,
      alternative: a ? String(a.alternative || '') : '', updatedAt: a && a.updatedAt ? String(a.updatedAt instanceof Date ? a.updatedAt.toISOString() : a.updatedAt) : '', onLeave });
  }
  let arOn = false; try { arOn = !!S.arEnabled_(); } catch (e) { if (e instanceof NeedData) throw e; arOn = false; }
  const teachers = Object.keys(byEmail).map((k) => byEmail[k]).sort((x, y) => x.name.toLowerCase().localeCompare(y.name.toLowerCase()) || x.email.localeCompare(y.email));
  return { weekId, label: String(S.getWeekLabel_(weekId) || weekId), teachers, answered, appsScriptReminderOn: arOn };
}
