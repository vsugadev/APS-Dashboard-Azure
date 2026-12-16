/**
 * v0.59.0 Weekly Availability Participation — the ONE place for APS weeks and dates (America/New_York, never the browser).
 *   Week ID  = Code.gs getCurrentWeekId_: "WK-<Friday>" — Fri/Sat/Sun belong to the Friday that started their block, Mon–Thu roll
 *              forward to the upcoming Friday (same as Class Teacher Availability).
 *   Schedule = the confirmation opening email, friendly reminder, final reminder and the deadline, each "DAY HH:MM" (Mon–Fri of the
 *              week before / on its Friday), from app settings.
 */
export const APS_TZ = 'America/New_York';
const DAY_TO_FRIDAY: Record<string, number> = { MON: -4, TUE: -3, WED: -2, THU: -1, FRI: 0 };

/** Wall-clock parts of `d` in APS time. */
export function etParts(d: Date): { y: number; m: number; day: number; hh: number; mm: number; dow: number; ymd: string } {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: APS_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const p: Record<string, string> = {}; for (const x of f.formatToParts(d)) p[x.type] = x.value;
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday);
  const y = Number(p.year), m = Number(p.month), day = Number(p.day);
  return { y, m, day, hh: Number(p.hour) % 24, mm: Number(p.minute), dow, ymd: p.year + '-' + p.month + '-' + p.day };
}
/** The instant of an APS wall-clock time (handles EST / EDT). */
export function etDate(ymd: string, hh: number, mm: number): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  for (const off of [5, 4]) { // EST first, then EDT
    const t = new Date(Date.UTC(y, m - 1, d, hh + off, mm));
    const p = etParts(t); if (p.ymd === ymd && p.hh === hh && p.mm === mm) return t;
  }
  return new Date(Date.UTC(y, m - 1, d, hh + 5, mm));
}
export function addDays(ymd: string, n: number): string { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }

/** Code.gs getCurrentWeekId_ (same offsets). */
export function weekIdFor(now: Date): string {
  const p = etParts(now), off = [-2, 4, 3, 2, 1, 0, -1][p.dow];
  return 'WK-' + addDays(p.ymd, off);
}
export const fridayOf = (weekId: string) => String(weekId).replace(/^WK-/, '');
export function previousWeekId(weekId: string, n = 1): string { return 'WK-' + addDays(fridayOf(weekId), -7 * n); }
/** Code.gs getWeekLabel_: "Week of Dec 18 - Dec 20, 2026" (Friday–Sunday). */
export function weekLabel(weekId: string): string {
  const m = /^WK-(\d{4})-(\d{2})-(\d{2})$/.exec(String(weekId || '')); if (!m) return String(weekId || '');
  const fmt = (ymd: string) => { const [y, mo, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, d, 12)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); };
  const f = fridayOf(weekId); return 'Week of ' + fmt(f) + ' - ' + fmt(addDays(f, 2)) + ', ' + m[1];
}
/** "TUE 19:00" → { day, hh, mm } (Mon–Fri only); null when not valid. */
export function parseSlot(v: unknown): { day: string; hh: number; mm: number } | null {
  const m = /^(MON|TUE|WED|THU|FRI)\s+(\d{1,2}):(\d{2})$/i.exec(String(v || '').trim());
  if (!m) return null; const hh = Number(m[2]), mm = Number(m[3]);
  return hh < 24 && mm < 60 ? { day: m[1].toUpperCase(), hh, mm } : null;
}
export interface WeekSchedule { weekId: string; label: string; open: Date; friendly: Date; final: Date; deadline: Date }
export interface ScheduleConfig { open: string; friendly: string; final: string; deadline: string }
export const DEFAULT_SCHEDULE: ScheduleConfig = { open: 'TUE 19:00', friendly: 'THU 19:00', final: 'FRI 12:00', deadline: 'FRI 17:00' };
export function weekSchedule(weekId: string, c: ScheduleConfig = DEFAULT_SCHEDULE): WeekSchedule {
  const f = fridayOf(weekId);
  const at = (v: string, dflt: string) => { const s = parseSlot(v) || parseSlot(dflt)!; return etDate(addDays(f, DAY_TO_FRIDAY[s.day]), s.hh, s.mm); };
  return { weekId, label: weekLabel(weekId), open: at(c.open, DEFAULT_SCHEDULE.open), friendly: at(c.friendly, DEFAULT_SCHEDULE.friendly), final: at(c.final, DEFAULT_SCHEDULE.final), deadline: at(c.deadline, DEFAULT_SCHEDULE.deadline) };
}
/** "Fri, Dec 18 · 5:00 PM EST" (APS display convention). */
export function etText(d: Date): string {
  return d.toLocaleString('en-US', { timeZone: APS_TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(',', '').replace(/, (\d)/, ' · $1') + ' EST';
}
