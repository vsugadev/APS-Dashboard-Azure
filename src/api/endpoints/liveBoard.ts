/**
 * v0.67.0 LIVE CLASS BOARD (Azure only; Classes & Teaching ▾). One screen for class time: every class in session now (by its class
 * timing, e.g. "NILAI 1 - LD | SAT 12:00 - 1:30 PM EST" = Sat 12:00–1:30 PM ET), problems first:
 *   NO_TEACHER   the Primary Teacher (or today's On-Call Teacher) is not in the Meet 5 min after the start
 *   ENDED_EARLY  the Meet ended before the class end time
 *   NO_STUDENTS  teacher in, no student 10 min after the start
 *   UNKNOWN      Google does not show who is in this Meet
 * It only READS the one central Meet check (v0.65.1) — opening the board never asks Google again.
 *   liveBoardAccess(token)                     → { view, act }
 *   liveBoardNow(token)                        → classes + On-Call Teachers (their scope)
 *   liveBoardNotify(token, courseId, email)    → e-mails the class's Meet link to an On-Call Teacher's APS e-mail (Admin / HM / VP)
 * Who: Admin / Super Admin / BOD every class (BOD view only); HM / VP the classes of their Nilai. Role and scope from the server session.
 */
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import { hmvpRows, hmvpScope, BOD_ROLE } from '../../auth/roles';
import { normalizeEmail } from '../../lib/email';
import { G } from '../../gas/classes.generated';
import { gasRun } from './classes';
import { onCallTeachers } from '../../live/nativeClassLive';
import { NeedData } from '../../gas/runtime';
import { createMailSender } from '../../mail/gmailSender';
import { shortClass } from './availText';
import type { ClassLive } from '../../live/classLive';

const VIEW = ['admin', 'superadmin', 'headmaster', BOD_ROLE], ACT = ['admin', 'superadmin', 'headmaster'];
export const STATE_ORDER = ['NO_TEACHER', 'ENDED_EARLY', 'NO_STUDENTS', 'UNKNOWN', 'MANUAL', 'STARTING', 'OK'];
const sentAt = new Map<string, number>();

async function accessOf(ctx: AppContext, s: { email: string; role: string }): Promise<{ nilai: string[] | null; act: boolean } | null> {
  if (VIEW.indexOf(s.role) < 0) return null;
  if (s.role !== 'headmaster') return { nilai: null, act: ACT.indexOf(s.role) > -1 };
  const sc = hmvpScope(ctx.cfg, s, await hmvpRows(ctx.data));
  if (sc && !sc.length) return null;
  return { nilai: sc, act: true };
}
const etDate = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const hm = (t: number) => new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });

export interface BoardClass {
  id: string; name: string; short: string; nilai: string; startMs: number; endMs: number; time: string; state: string; minutes: number;
  primary: { name: string; email: string } | null; onCall: { name: string; email: string }[]; teacherIn: boolean; studentsIn: number; studentsTotal: number;
  text: string; manual: string; meetLink: string; classroomLink: string;
}
/** Pure over the copied Code.gs scope: the classes in session (15 min before start → 15 min after end) and their live state. */
export function boardWithScope(S: any, courses: any[], live: ClassLive | null, now: number, nilai: string[] | null): { classes: BoardClass[]; onCallList: { name: string; email: string }[]; liveAt: number } {
  const date = etDate(now), dow = G.easternDayOfWeek_(new Date(now)), n = (e: unknown) => normalizeEmail(e);
  let override: Record<string, any> = {}; try { override = S.getClassStatusOverrideMap_() || {}; } catch (e) { if (e instanceof NeedData) throw e; }
  const temps = onCallTeachers(S, new Date(now));
  const list = JSON.parse(JSON.stringify(courses || [])).filter((c: any) => !c.courseState || c.courseState === 'ACTIVE');
  try { S.applyMeetLinks_(list); } catch (e) { if (e instanceof NeedData) throw e; }
  const out: BoardClass[] = [];
  for (const c of list) {
    const sc = G.parseCourseSchedule_(c.name); if (!sc || !sc.start || !sc.end || sc.dayOfWeek !== dow) continue;
    const st = G.easternWallTimeToDate_(date, sc.start.hour, sc.start.minute).getTime(), en = G.easternWallTimeToDate_(date, sc.end.hour, sc.end.minute).getTime();
    if (now < st - 15 * 60_000 || now > en + 15 * 60_000) continue;
    const nl = String(G.extractNilaiFromCourseName_(c.name) || '');
    if (nilai && nilai.indexOf(nl) < 0) continue;
    let p: any = null; try { p = S.primaryTeacherOf_(c); } catch (e) { if (e instanceof NeedData) throw e; }
    const tmp = temps.get(String(c.id)) || [], x = live ? live.byCourse[String(c.id)] : undefined;
    const inSet = new Set((x ? x.inMeet : []).map((y) => n(y.e)));
    const teacherIn = !!(p && inSet.has(n(p.email))) || tmp.some((t) => inSet.has(t.email));
    const studentsIn = (c.students || []).filter((s: any) => inSet.has(n(s.email))).length;
    const o = override[c.id], manual = o && (o.status === 'cancelled' || o.status === 'rescheduled') ? String(o.status) : '';
    const minutes = Math.floor((now - st) / 60_000), detail: any = x ? x.detail || {} : {};
    const unknown = !x || (!!detail.statusUnknown && !teacherIn && !studentsIn);
    const state = manual ? 'MANUAL' : now < st ? 'STARTING' : x && x.code === 'completed' && now < en ? 'ENDED_EARLY' : unknown ? 'UNKNOWN'
      : !teacherIn && minutes >= 5 ? 'NO_TEACHER' : teacherIn && studentsIn === 0 && minutes >= 10 ? 'NO_STUDENTS' : 'OK';
    out.push({ id: String(c.id), name: String(c.name), short: shortClass(c.name), nilai: nl, startMs: st, endMs: en, time: hm(st) + ' – ' + hm(en) + ' ET', state, minutes,
      primary: p ? { name: String(p.name || p.email), email: n(p.email) } : null, onCall: tmp, teacherIn, studentsIn, studentsTotal: (c.students || []).length,
      text: String(detail.text || (x ? '' : 'Live Google Meet status not available yet')), manual,
      meetLink: /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(String(c.meetLink || '')) ? String(c.meetLink) : '',
      classroomLink: /^https:\/\/classroom\.google\.com\//.test(String(c.link || c.alternateLink || '')) ? String(c.link || c.alternateLink) : '' });
  }
  out.sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) || a.startMs - b.startMs || a.name.localeCompare(b.name));
  let tcs: { name: string; email: string }[] = []; try { tcs = (S.ttmTcsList_() || []).map((t: any) => ({ name: String(t.name || t.email), email: n(t.email) })); } catch (e) { if (e instanceof NeedData) throw e; }
  return { classes: out, onCallList: tcs, liveAt: live ? live.at : 0 };
}

export function coverMail(to: { name: string; email: string }, c: BoardClass, by: { name: string; email: string }) {
  const esc = (x: string) => String(x).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[ch]);
  const subject = 'Please cover now: ' + c.short;
  const text = 'Vanakkam ' + to.name + ',\n\n' + c.short + ' (' + c.time + ') needs a teacher now.\n\nJoin the class Google Meet: ' + (c.meetLink || '(no Meet link — open the class in Google Classroom)') +
    (c.classroomLink ? '\nGoogle Classroom: ' + c.classroomLink : '') + '\n\nIf you cannot join, please reply to this e-mail at once so we can ask someone else.\n\nThank you,\n' + by.name + ' (' + by.email + ')\nAvvaiyar Padasalai';
  const html = '<p>Vanakkam ' + esc(to.name) + ',</p><p><b>' + esc(c.short) + '</b> (' + esc(c.time) + ') needs a teacher <b>now</b>.</p>' +
    (c.meetLink ? '<p><a href="' + esc(c.meetLink) + '" style="background:#7a0019;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:bold">Join the class Google Meet</a></p>' : '<p>No Meet link on record — please open the class in Google Classroom.</p>') +
    (c.classroomLink ? '<p><a href="' + esc(c.classroomLink) + '">Open the class in Google Classroom</a></p>' : '') +
    '<p>If you cannot join, please reply to this e-mail at once so we can ask someone else.</p><p>Thank you,<br>' + esc(by.name) + ' (' + esc(by.email) + ')<br>Avvaiyar Padasalai</p>';
  return { to: [to.email], replyTo: by.email, subject, text, html };
}

export function registerLiveBoard(reg: Registry): void {
  reg.register('liveBoardAccess', async (ctx, [token]) => {
    const s = await requireSession(ctx, token), a = await accessOf(ctx, s);
    return { view: !!a, act: !!(a && a.act) };
  });

  reg.register('liveBoardNow', async (ctx, [token]) => {
    const s = await requireSession(ctx, token), a = await accessOf(ctx, s);
    if (!a) throw new Error('The Live Class Board is for Admins, Head Masters, Vice Principals and BOD.');
    const courses = await ctx.data.readCourses(), live = ctx.classLive ? await ctx.classLive.peek() : null, now = Date.now();
    const b = await gasRun(ctx, null, (S) => boardWithScope(S, courses as any[], live, now, a.nilai), { key: 'liveBoard' });
    return { ...b, now, act: a.act, scope: a.nilai ? a.nilai.join(', ') : 'All', mail: !!createMailSender(ctx.cfg), liveOn: !!ctx.classLive };
  });

  reg.register('liveBoardNotify', async (ctx, [token, courseIdIn, emailIn]) => {
    const s = await requireSession(ctx, token), a = await accessOf(ctx, s);
    if (!a || !a.act) throw new Error(a ? 'BOD can view the board; only Admin, Head Masters and Vice Principals can ask an On-Call Teacher.' : 'The Live Class Board is for Admins, Head Masters, Vice Principals and BOD.');
    const mail = createMailSender(ctx.cfg, 'Avvaiyar Padasalai'); if (!mail) throw new Error('E-mail from Azure is off (AZURE_MAIL) — the On-Call Teacher cannot be e-mailed.');
    const courseId = String(courseIdIn || ''), email = normalizeEmail(emailIn);
    const courses = await ctx.data.readCourses(), live = ctx.classLive ? await ctx.classLive.peek() : null, now = Date.now();
    const b = await gasRun(ctx, null, (S) => boardWithScope(S, courses as any[], live, now, a.nilai), { key: 'liveBoard' });
    const c = b.classes.find((x) => x.id === courseId); if (!c) throw new Error('That class is not in session now (or not in your classes).');
    const t = b.onCallList.find((x) => x.email === email); if (!t) throw new Error('Choose a teacher from the On-Call Teachers list.');
    const k = courseId + '|' + email; if (now - (sentAt.get(k) || 0) < 10 * 60_000) throw new Error('Already sent to ' + t.name + ' for this class in the last 10 minutes.');
    sentAt.set(k, now);
    const by = { name: s.email.split('@')[0], email: normalizeEmail(s.email) };
    const r = await mail.send(coverMail(t, c, by)).catch((e) => ({ ok: false, error: String((e as Error).message || e) } as any));
    if (!r || !r.ok) { sentAt.delete(k); throw new Error('The e-mail could not be sent: ' + String((r && r.error) || 'unknown').slice(0, 160)); }
    const p = ctx.participation;
    if (p) await p.d.store.addEvent(p.event({ teacher: email, weekId: p.currentWeek(), event: 'COVER_REQUEST_SENT', prevStatus: '', newStatus: '', actor: by.email, actorRole: s.role,
      source: 'Live Class Board', reminderType: 'EMAIL', reason: c.short + ' · Meet link e-mailed to ' + email })).catch(() => undefined);
    console.log('[LiveBoard] ' + by.email + ' e-mailed the Meet link of ' + c.short + ' to On-Call Teacher ' + email + '.');
    return { ok: true, name: t.name, email, cls: c.short };
  });
}
