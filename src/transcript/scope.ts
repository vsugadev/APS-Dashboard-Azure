/**
 * v0.46.0 — WHO may see WHOSE transcript. Decided here, on the server, from the signed-in session only (never a role, e-mail or
 * student ID sent by the browser), with the Dashboard's existing rules:
 *   student       own record only
 *   teacher       students of classes they teach or support (userHasCourseAccess — the Dashboard's Teacher → Class → Student rule)
 *   headmaster    Head Master / Vice Principal: their class groups (hmvpScope / hmvpFilterCourses — HM & VP Access); all classes
 *                 for a Head Master on HEADMASTER_EMAILS or with "All classes"
 *   BOD           every student, read-only (no settings)
 *   admin / superadmin  every student + Transcript settings
 */
import type { AppContext } from '../app/context';
import type { Course } from '../data/types';
import { userHasCourseAccess, hmvpRows, hmvpScope, hmvpFilterCourses } from '../auth/roles';
import { G } from '../gas/classes.generated';
import { normalizeEmail } from '../lib/email';

export const TRANSCRIPT_ROLES = ['student', 'teacher', 'headmaster', 'vcfo_amchsts_bod', 'admin', 'superadmin'];
export const SETTINGS_ROLES = ['admin', 'superadmin'];
export interface ScopedStudent { email: string; name: string; apsId: string; courseId: string; className: string; nilai: string }
export interface Viewer { email: string; role: string }

/** The classes whose students this viewer may see (null = none). */
export async function scopedCourses(ctx: AppContext, v: Viewer): Promise<Course[]> {
  const courses = (await ctx.data.readCourses()) as Course[];
  const me = normalizeEmail(v.email);
  switch (v.role) {
    case 'admin': case 'superadmin': case 'vcfo_amchsts_bod': return courses;
    case 'headmaster': { const rows = await hmvpRows(ctx.data); return hmvpFilterCourses(hmvpScope(ctx.cfg, v as any, rows), courses); }
    case 'teacher': return courses.filter((c) => userHasCourseAccess(me, c));
    case 'student': return courses.filter((c) => (c.students || []).some((s) => normalizeEmail(s.email) === me));
    default: return [];
  }
}

export function studentsOf(courses: Course[], onlyEmail?: string): ScopedStudent[] {
  const out = new Map<string, ScopedStudent>();
  for (const c of courses) for (const s of (c.students || [])) {
    const e = normalizeEmail(s.email); if (!e || (onlyEmail && e !== onlyEmail)) continue;
    if (!out.has(e)) out.set(e, { email: e, name: String((s as any).name || e), apsId: String(G.extractAPSID_(e) || ''), courseId: String(c.id), className: String(c.name || ''), nilai: String(G.extractNilaiFromCourseName_(c.name) || '') });
  }
  return Array.from(out.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/** One student, only if this viewer may see them (else null — the caller answers "not available"). */
export async function authorizedStudent(ctx: AppContext, v: Viewer, studentEmail: unknown): Promise<ScopedStudent | null> {
  if (TRANSCRIPT_ROLES.indexOf(v.role) < 0) return null;
  const target = v.role === 'student' ? normalizeEmail(v.email) : normalizeEmail(studentEmail); // a student is ALWAYS themselves
  if (!target) return null;
  return studentsOf(await scopedCourses(ctx, v), target)[0] || null;
}

/** Server-side search inside the viewer's scope (name, APS ID or e-mail); at most `limit` results. */
export async function searchStudents(ctx: AppContext, v: Viewer, query: unknown, limit = 20): Promise<{ students: ScopedStudent[]; total: number }> {
  if (TRANSCRIPT_ROLES.indexOf(v.role) < 0) return { students: [], total: 0 };
  if (v.role === 'student') { const me = await authorizedStudent(ctx, v, v.email); return { students: me ? [me] : [], total: me ? 1 : 0 }; }
  const q = String(query || '').trim().toLowerCase().slice(0, 80);
  const all = studentsOf(await scopedCourses(ctx, v));
  const hit = q ? all.filter((s) => s.name.toLowerCase().includes(q) || s.email.includes(q) || s.apsId.toLowerCase().includes(q) || s.className.toLowerCase().includes(q)) : all;
  return { students: hit.slice(0, Math.max(1, Math.min(50, limit))), total: hit.length };
}
