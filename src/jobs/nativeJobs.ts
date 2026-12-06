/**
 * v0.29.0 (Phase 4 step 3) — the four Code.gs DAILY SYNCS run natively on Azure, in SHADOW mode first.
 *
 *   apsDailyForceSync        → syncClassroomData_()                 class list (Classroom → the "Courses" cache sheet)
 *   apsDailyAttendanceSync   → syncAttendanceForAllCourses_({full})  attendance (Meet / Reports → attendance sheets)
 *   classroomRosterAutoSync  → gradingRunSync_('SCHEDULED', …)      roster + grades
 *   apsDailyMeetLinkAutoMap  → classMeetAutoMap_({budgetMs})         Meet links from the class stream
 *
 * The job bodies are the Code.gs functions themselves (src/gas/jobs.generated.ts), run in src/gas/jobsRuntime.ts with the
 * Google APIs through the service account (domain-wide delegation). SHADOW (NATIVE_SHADOW): after Apps Script has run the
 * job on Azure's timetable, Azure runs the same code against the same Google data and COMPARES its result with what Apps
 * Script wrote — sheets in memory only, no Classroom change, no mail, no trigger, nothing written to Google. The report says
 * which classes / rows match, what differs, and what Apps Script would have changed outside the sheets. When a job has
 * matched for a week, the next release lets Azure write its result (Apps Script stays the fallback).
 */
import type { SheetSnapshot, WorkbookKey, ValuesRequest } from '../data/types';
import type { LiveProps } from '../live/liveSource';
import { makeJobsScope } from '../gas/jobs.generated';
import { makeJobsRuntime, SnapWorkbook, apiKey, type ApiAnswer, type ApiRequest, type RecordedWrite } from '../gas/jobsRuntime';
import { valuesKey, type NeedRequest } from '../gas/runtime';
import { normGrid } from '../db/tablesOwner';
import { parseWeekGrid, AWK_RE, cellText } from '../db/attendanceSql';
import type { AccessTokenProvider } from '../google/serviceAccount';

export interface NativeJobSpec { entry: string; args: unknown[]; enabled: (S: any) => boolean }
export const NATIVE_JOBS: Record<string, NativeJobSpec> = {
  apsDailyForceSync: { entry: 'syncClassroomData_', args: [], enabled: (S) => !!S.apsDailySyncEnabled_() },
  apsDailyAttendanceSync: { entry: 'syncAttendanceForAllCourses_', args: [{ full: true }], enabled: (S) => !!S.apsDailySyncEnabled_() },
  classroomRosterAutoSync: { entry: 'gradingRunSync_', args: ['SCHEDULED', 'trigger', false], enabled: (S) => !!S.apsDailySyncEnabled_() && !!S.rosterEnabled_() },
  apsDailyMeetLinkAutoMap: { entry: 'classMeetAutoMap_', args: [{ budgetMs: 270000 }], enabled: (S) => !!S.apsDailySyncEnabled_() },
};
export function parseNativeList(raw: unknown): { on: string[]; unknown: string[] } {
  const parts = String(raw || '').split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  if (parts.some((p) => p.toLowerCase() === 'all')) return { on: Object.keys(NATIVE_JOBS), unknown: [] };
  return { on: parts.filter((p) => NATIVE_JOBS[p]), unknown: parts.filter((p) => !NATIVE_JOBS[p]) };
}

export interface NativeDeps {
  readSheets: (book: WorkbookKey, names: string[]) => Promise<SheetSnapshot>;
  readValues?: (book: WorkbookKey, req: ValuesRequest) => Promise<unknown>;
  fetchApi: (r: ApiRequest) => Promise<ApiAnswer>;
  settings: Record<string, string>;
  live: LiveProps;
  bookIds: Record<string, WorkbookKey>;
  maxPasses?: number;
  concurrency?: number;
  now?: () => number;
  /** v0.30.0: answers kept from earlier runs (e.g. directory look-ups) and a CacheService that lasts between runs */
  api?: Map<string, ApiAnswer>;
  cache?: Map<string, { v: string; exp: number }>;
  /** v0.30.0: the instant the run is for (default: now) */
  runAt?: number;
}
export interface NativeRun {
  job: string; ok: boolean; skipped?: boolean; error?: string; value?: unknown; ms: number; passes: number; apiCalls: number; apiErrors: number;
  dirty: Record<string, { book: WorkbookKey; grid: unknown[][] }>; scriptWrites: Record<string, string | null>; writes: RecordedWrite[]; logs?: string[];
}

/** Runs one job natively (in memory). Never writes anything anywhere. */
export async function runNativeJob(job: string, d: NativeDeps): Promise<NativeRun> {
  const spec = NATIVE_JOBS[job]; if (!spec) throw new Error('Unknown native job: ' + job);
  return runNativeBody(job, (S) => (spec.enabled(S) ? S[spec.entry](...JSON.parse(JSON.stringify(spec.args))) : SKIP), d);
}
/** v0.30.0: the body answers SKIP when the job is switched off. */
export const SKIP = Symbol('skip');

/** Runs any body over the copied Code.gs scope with need-based passes (every Google GET fetched between passes). */
export async function runNativeBody(job: string, body: (S: any, rt: any) => unknown, d: NativeDeps): Promise<NativeRun> {
  const now = d.now || Date.now, t0 = now(), max = d.maxPasses || 80, conc = d.concurrency || 6;
  const loaded: Record<string, Set<string>> = { main: new Set(), attendance: new Set() };
  const api = d.api || new Map<string, ApiAnswer>(); const values: Record<string, unknown> = {};
  let apiCalls = 0, apiErrors = 0; const courseIds = new Set<string>();
  const idOf = (b: WorkbookKey) => Object.keys(d.bookIds).find((k) => d.bookIds[k] === b) || String(b);
  for (let pass = 1; pass <= max; pass++) {
    const pendingSheets: NeedRequest[] = [], pendingApi = new Map<string, ApiRequest>(), pendingValues: NeedRequest[] = [];
    const need = (n: NeedRequest) => { if (n.kind === 'sheet') pendingSheets.push(n); else if (n.kind === 'values') pendingValues.push(n); };
    const [m, a] = await Promise.all([d.readSheets('main', Array.from(loaded.main)), d.readSheets('attendance', Array.from(loaded.attendance)).catch(() => null)]);
    const main = new SnapWorkbook(idOf('main'), m.sheets, m.timeZone, m.titles, 'main', need, true);
    const att = a ? new SnapWorkbook(idOf('attendance'), a.sheets, a.timeZone, a.titles, 'attendance', need, true) : null;
    const writes: RecordedWrite[] = []; const logs: string[] = [];
    // v0.30.0: cache writes of a pass that still needed data are dropped (Code.gs may have caught the need and cached a
    // half-done answer); only the last, complete pass is kept
    const passCache = d.cache ? new Map(d.cache) : undefined;
    const rt = makeJobsRuntime({ logs, main, attendance: att, settings: d.settings, liveProps: { script: { ...d.live.script }, user: { ...d.live.user } }, session: null,
      values, bookIds: d.bookIds, need, extra: {}, extraIds: [], api, writes, runAt: d.runAt || t0, cache: passCache, needApi: (r) => { if (!pendingApi.has(apiKey(r))) pendingApi.set(apiKey(r), r); } });
    const S = makeJobsScope(rt);
    let value: unknown, error: unknown = null, skipped = false;
    try { value = await Promise.resolve(body(S, rt)); if (value === SKIP) { skipped = true; value = undefined; } } catch (e) { error = e; }
    if (!pendingSheets.length && !pendingApi.size && !pendingValues.length) {
      if (d.cache && passCache) { d.cache.clear(); for (const [k, v] of passCache) d.cache.set(k, v); }
      const dirty: NativeRun['dirty'] = {};
      for (const [book, wb] of [['main', main], ['attendance', att]] as [WorkbookKey, SnapWorkbook | null][]) if (wb) for (const [n, g] of Object.entries(wb.dirtySheets())) dirty[n] = { book, grid: g };
      return { job, ok: !error, skipped, error: error ? String((error as Error).message || error).slice(0, 300) : undefined, value: skipped ? undefined : value, ms: now() - t0, passes: pass, apiCalls, apiErrors,
        dirty, scriptWrites: (rt as any).__scriptPropWrites(), writes, logs };
    }
    let progressed = false;
    for (const n of pendingSheets) if (n.kind === 'sheet' && !loaded[n.book]?.has(n.sheet)) { (loaded[n.book] = loaded[n.book] || new Set()).add(n.sheet); progressed = true; }
    for (const n of pendingValues) if (n.kind === 'values' && d.readValues) { const k = n.book + ':' + valuesKey(n.req); if (!(k in values)) { values[k] = await d.readValues(n.book, n.req); progressed = true; } }
    // Sibling prefetch: Code.gs reads one class after another; a request for one class is made for every class seen in a
    // course list, so all classes load in the same pass (exactly the URL Code.gs builds, only the class id differs).
    for (const r of Array.from(pendingApi.values())) {
      const m = /^(https:\/\/classroom\.googleapis\.com\/v1\/courses\/)([^/?]+)(\/.*)$/.exec(r.url);
      if (!m || !courseIds.has(decodeURIComponent(m[2]))) continue;
      for (const id of courseIds) { const url = m[1] + encodeURIComponent(id) + m[3]; if (!pendingApi.has(url) && !api.has(url)) pendingApi.set(url, { ...r, url }); }
    }
    const list = Array.from(pendingApi.values()).filter((r) => !api.has(apiKey(r)));
    for (let i = 0; i < list.length; i += conc) {
      await Promise.all(list.slice(i, i + conc).map(async (r) => {
        const ans = await d.fetchApi(r); apiCalls++; if (!ans.ok) apiErrors++; api.set(apiKey(r), ans);
        const cs = ans.ok && ans.body && (ans.body as any).courses; if (Array.isArray(cs)) for (const c of cs) if (c && c.id) courseIds.add(String(c.id));
      }));
      progressed = true;
    }
    if (!progressed) return { job, ok: false, error: 'the job asked for the same data again (stopped)', ms: now() - t0, passes: pass, apiCalls, apiErrors, dirty: {}, scriptWrites: {}, writes: [] };
  }
  return { job, ok: false, error: 'too many passes (' + max + ')', ms: now() - t0, passes: max, apiCalls, apiErrors, dirty: {}, scriptWrites: {}, writes: [] };
}

/** Google REST GET with the service account (only the scopes the request needs); retried on 429 / 5xx. Never throws. */
export function googleApiFetcher(tokens: AccessTokenProvider, f: typeof fetch = fetch, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))): (r: ApiRequest) => Promise<ApiAnswer> {
  return async (r) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await f(r.url, { headers: { Authorization: 'Bearer ' + (await tokens(r.scopes)) } });
        const text = await res.text(); let body: any; try { body = text ? JSON.parse(text) : {}; } catch { body = text; }
        if (res.ok) return { ok: true, status: res.status, body };
        if ((res.status === 429 || res.status >= 500) && attempt < 3) { await sleep(1000 * attempt * attempt); continue; }
        return { ok: false, status: res.status, body, error: String((body && body.error && body.error.message) || ('HTTP ' + res.status)).slice(0, 200) };
      } catch (e) {
        if (attempt < 3) { await sleep(1000 * attempt); continue; }
        return { ok: false, status: 0, body: null, error: String((e as Error).message || e).slice(0, 200) };
      }
    }
  };
}

/* ---------------- shadow comparison ---------------- */
interface CourseKey { name: string; section: string; room: string; teachers: string[]; students: string[] }
function coursesFromCache(grid: unknown[][]): Map<string, CourseKey> {
  const out = new Map<string, CourseKey>();
  for (const r of (grid || []).slice(1)) {
    const j = r && r[17]; if (!j) continue;
    try {
      const c = JSON.parse(String(j));
      const em = (l: any[]) => (l || []).map((p) => String(p && p.email || '').toLowerCase()).filter(Boolean).sort();
      out.set(String(c.id), { name: String(c.name || ''), section: String(c.section || ''), room: String(c.room || ''), teachers: em(c.teachers), students: em(c.students) });
    } catch { /* a bad row is skipped, as Code.gs does */ }
  }
  return out;
}
/** Rows matched by the first column when it is a key on both sides (non-empty, no repeats, same header); else null. */
export function keyedCompare(a: string[][], b: string[][]): { common: number; onlyAzure: number; onlySheet: number; rowsDiffer: number; columns: string[] } | null {
  if (a.length < 2 || b.length < 2 || JSON.stringify(a[0]) !== JSON.stringify(b[0])) return null;
  const index = (g: string[][]) => { const m = new Map<string, string[]>(); for (const r of g.slice(1)) { const k = r[0] || ''; if (!k || m.has(k)) return null; m.set(k, r); } return m; };
  const A = index(a), B = index(b); if (!A || !B) return null;
  const head = a[0], cols = new Map<string, number>(); let common = 0, rowsDiffer = 0, onlyAzure = 0;
  for (const [k, x] of A) {
    const y = B.get(k); if (!y) { onlyAzure++; continue; }
    common++; let diff = false;
    for (let j = 0; j < Math.max(x.length, y.length); j++) if ((x[j] || '') !== (y[j] || '')) { diff = true; const c = head[j] || ('column ' + (j + 1)); cols.set(c, (cols.get(c) || 0) + 1); }
    if (diff) rowsDiffer++;
  }
  return { common, onlyAzure, onlySheet: B.size - common, rowsDiffer, columns: Array.from(cols.entries()).sort((p, q) => q[1] - p[1]).map(([c]) => c) };
}
/** v0.46.2: an e-mail shown with most of its name hidden (a•••@domain); other text cut to 40 characters. */
export function maskValue(v: unknown): string {
  return String(v === null || v === undefined ? '' : v).replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+)/g, '$1•••@$2').replace(/\s+/g, ' ').slice(0, 40);
}
/**
 * v0.46.2 — what the keyed compare found, shown so a difference can be judged from the log alone:
 *   examples   per differing column (top 6 columns), up to 2 rows: key → Azure value | Sheet value (e-mails partly hidden)
 *   groups     when the header has a class / course ID column: classes on Azure vs in the Sheet, and how many of the rows only on
 *              Azure belong to classes the Sheet has NO rows for (= Apps Script has not reached those classes yet) or to classes it has
 */
export function keyedDetail(a: string[][], b: string[][]): { examples: string[]; groups: string | null } {
  const head = a[0] || [], B = new Map<string, string[]>(); for (const r of b.slice(1)) B.set(r[0] || '', r);
  const per = new Map<number, string[]>(), counts = new Map<number, number>();
  for (const x of a.slice(1)) {
    const y = B.get(x[0] || ''); if (!y) continue;
    for (let j = 1; j < Math.max(x.length, y.length); j++) if ((x[j] || '') !== (y[j] || '')) {
      counts.set(j, (counts.get(j) || 0) + 1);
      const l = per.get(j) || []; if (l.length < 2) { l.push(maskValue(x[0]) + ' → Azure "' + maskValue(x[j]) + '" | Sheet "' + maskValue(y[j]) + '"'); per.set(j, l); }
    }
  }
  const examples = Array.from(counts.entries()).sort((p, q) => q[1] - p[1]).slice(0, 6).map(([j, n]) => (head[j] || 'column ' + (j + 1)) + ' (' + n + '): ' + (per.get(j) || []).join('; '));
  const gi = head.findIndex((h) => /^(course|class(room)?)[ _]?id$/i.test(String(h || '').trim()));
  let groups: string | null = null;
  if (gi > -1) {
    const ga = new Set(a.slice(1).map((r) => r[gi] || '')), gb = new Set(b.slice(1).map((r) => r[gi] || ''));
    let newClass = 0, knownClass = 0;
    for (const x of a.slice(1)) if (!B.has(x[0] || '')) { if (gb.has(x[gi] || '')) knownClass++; else newClass++; }
    groups = head[gi] + ': ' + ga.size + ' on Azure vs ' + gb.size + ' in the Sheet; rows only on Azure: ' + newClass + ' in classes the Sheet has no rows for, ' + knownClass + ' in classes the Sheet already has';
  }
  return { examples, groups };
}
/** v0.40.1: attendance week sheet columns that are only a time stamp of the write (never compared). */
export const ATT_IGNORED_COLS = ['Last Updated'];
/** v0.40.1: columns that decide a person's attendance (a difference here matters more than a timing detail). */
export const ATT_STATUS_COLS = ['Attendance Status', 'Auto Status', 'Override Status', 'Override By', 'Override At', 'Override Reason', 'Score', 'Auto Score', 'Attended %'];
export interface AttendanceCompare { common: number; onlyAzure: number; onlySheet: number; statusDiffer: number; otherDiffer: number; columns: string[]; sample: string[] }
/**
 * v0.40.1 (step 2 of "Attendance owned by Azure SQL"): an attendance week sheet (AWKnnATT) compared row by row with the Code.gs
 * record key (class | date | e-mail | role) — its first column is the date, shared by many rows, so the keyed compare above cannot
 * be used. Columns are matched by header name; "Last Updated" is ignored. The sample keys carry no e-mail address.
 */
export function compareAttendanceWeek(name: string, azure: unknown[][], sheet: unknown[][]): AttendanceCompare {
  const pa = parseWeekGrid(name, azure), pb = parseWeekGrid(name, sheet);
  const ha = (azure[0] || []).map((h) => cellText(h).trim()), hb = (sheet[0] || []).map((h) => cellText(h).trim());
  const B = new Map(pb.rows.map((r) => [r.key, r]));
  const cols = new Map<string, number>(); const sample: string[] = [];
  let common = 0, onlyAzure = 0, statusDiffer = 0, otherDiffer = 0;
  const mask = (k: string) => k.replace(/\|[^|]*@[^|]*\|/, '|…|');
  const names = Array.from(new Set(ha.concat(hb))).filter((h) => h && ATT_IGNORED_COLS.indexOf(h) < 0);
  for (const a of pa.rows) {
    const b = B.get(a.key);
    if (!b) { onlyAzure++; if (sample.length < 5) sample.push('only on Azure: ' + mask(a.key)); continue; }
    common++;
    let status = false, other = false;
    for (const h of names) {
      const x = ha.indexOf(h) > -1 ? a.cells[ha.indexOf(h)] || '' : '', y = hb.indexOf(h) > -1 ? b.cells[hb.indexOf(h)] || '' : '';
      if (x === y) continue;
      cols.set(h, (cols.get(h) || 0) + 1);
      if (ATT_STATUS_COLS.indexOf(h) > -1) status = true; else other = true;
    }
    if (status) { statusDiffer++; if (sample.length < 5) sample.push('status differs: ' + mask(a.key)); } else if (other) otherDiffer++;
  }
  const onlySheet = pb.rows.filter((r) => !pa.rows.some((x) => x.key === r.key)).length;
  for (const r of pb.rows) if (sample.length < 5 && !pa.rows.some((x) => x.key === r.key)) sample.push('only in the Sheet: ' + mask(r.key));
  return { common, onlyAzure, onlySheet, statusDiffer, otherDiffer, columns: Array.from(cols.entries()).sort((p, q) => q[1] - p[1]).map(([c]) => c), sample };
}
export interface ShadowReport { job: string; verdict: 'MATCH' | 'DIFFERENT' | 'FAILED' | 'SKIPPED'; lines: string[]; detail: Record<string, unknown> }

/** Compares a native run with the sheets as Apps Script left them. */
export function compareShadow(run: NativeRun, google: Record<string, unknown[][] | null>): ShadowReport {
  const lines: string[] = [], detail: Record<string, unknown> = {};
  if (run.skipped) return { job: run.job, verdict: 'SKIPPED', lines: ['the job is switched off in the Apps Script settings (same as Apps Script)'], detail };
  if (!run.ok) return { job: run.job, verdict: 'FAILED', lines: ['native run failed: ' + run.error], detail };
  let different = false;
  for (const [name, d] of Object.entries(run.dirty)) {
    const g = google[name] || [];
    if (name === 'Courses' || (d.grid[0] && String(d.grid[0][17]) === 'Detail JSON')) {
      const az = coursesFromCache(d.grid), gs = coursesFromCache(g);
      const missing = Array.from(gs.keys()).filter((k) => !az.has(k)), extra = Array.from(az.keys()).filter((k) => !gs.has(k));
      const changed: string[] = []; let explained = 0;
      // co-teachers the class Room field asks for (Classroom Teachers.create): done by Apps Script, only recorded here —
      // a teacher list that differs ONLY by those is expected (Apps Script also skips a failed add for 6 hours)
      const adds: Record<string, Set<string>> = {};
      for (const w of run.writes) if (w.kind === 'Classroom Courses.Teachers.create') { try { const a = JSON.parse(w.detail); (adds[String(a[1])] = adds[String(a[1])] || new Set()).add(String(a[0].userId).toLowerCase()); } catch { /* not parsable */ } }
      for (const [id, c] of az) {
        const o = gs.get(id); if (!o || JSON.stringify(o) === JSON.stringify(c)) continue;
        const fields = ['name', 'section', 'room', 'teachers', 'students'].filter((f) => JSON.stringify((o as any)[f]) !== JSON.stringify((c as any)[f]));
        const onlyAdds = fields.length === 1 && fields[0] === 'teachers' && adds[id] && c.teachers.filter((e) => !o.teachers.includes(e)).every((e) => adds[id].has(e)) && o.teachers.every((e) => c.teachers.includes(e));
        if (onlyAdds) { explained++; continue; }
        changed.push(id + ' (' + fields.join(', ') + ')');
      }
      detail[name] = { azureClasses: az.size, appsScriptClasses: gs.size, missing, extra, changed, explainedByCoTeacherAdds: explained };
      const same = !missing.length && !extra.length && !changed.length;
      if (explained) lines.push(name + ': ' + explained + ' class(es) differ only by the co-teacher that Apps Script adds from the Room field (not done by the shadow run) — expected');
      if (!same) different = true;
      lines.push(name + ': ' + az.size + ' classes on Azure vs ' + gs.size + ' in the Sheet — ' + (same ? 'every class, teacher and student list IDENTICAL'
        : (missing.length ? missing.length + ' missing on Azure (' + missing.slice(0, 5).join(', ') + ') ' : '') + (extra.length ? extra.length + ' extra on Azure (' + extra.slice(0, 5).join(', ') + ') ' : '') + (changed.length ? changed.length + ' different: ' + changed.slice(0, 5).join('; ') : '')));
      continue;
    }
    if (AWK_RE.test(name)) { // v0.40.1: attendance week sheet — rows keyed by class | date | e-mail | role
      const c = compareAttendanceWeek(name, d.grid, g);
      detail[name] = { attendance: true, ...c };
      const same = !c.onlyAzure && !c.onlySheet && !c.statusDiffer && !c.otherDiffer;
      if (!same) different = true;
      lines.push(name + ': ' + (c.common + c.onlyAzure) + ' attendance rows on Azure vs ' + (c.common + c.onlySheet) + ' in the Sheet — ' + (same ? 'every row IDENTICAL (Last Updated ignored)' : [
        c.statusDiffer ? c.statusDiffer + ' row(s) with a different attendance status / score' : '',
        c.otherDiffer ? c.otherDiffer + ' row(s) with different timing details only' + (c.columns.length ? ' (' + c.columns.filter((x) => ATT_STATUS_COLS.indexOf(x) < 0).slice(0, 4).join(', ') + ')' : '') : '',
        c.onlyAzure ? c.onlyAzure + ' only on Azure' : '', c.onlySheet ? c.onlySheet + ' only in the Sheet' : ''].filter(Boolean).join('; ')));
      continue;
    }
    const a = normGrid(d.grid), b = normGrid(g);
    const k = keyedCompare(a, b);
    if (k) { // v0.29.1: rows matched by their key (first column) — "Azure did more" is told apart from "rows differ"
      detail[name] = { azureRows: a.length, sheetRows: b.length, keyed: true, ...k };
      const same = !k.onlyAzure && !k.onlySheet && !k.rowsDiffer;
      if (!same) different = true;
      lines.push(name + ': ' + a.length + ' rows on Azure vs ' + b.length + ' in the Sheet — ' + (same ? 'IDENTICAL' : [
        k.common + ' row(s) in both' + (k.rowsDiffer ? ' (' + k.rowsDiffer + ' with different values' + (k.columns.length ? ': ' + k.columns.slice(0, 4).join(', ') : '') + ')' : ', same values'),
        k.onlyAzure ? k.onlyAzure + ' only on Azure' : '', k.onlySheet ? k.onlySheet + ' only in the Sheet' : ''].filter(Boolean).join('; ')));
      if (k.onlyAzure && !k.onlySheet && !lines.some((l) => l.startsWith('note:'))) lines.push('note: rows only on Azure are expected when Apps Script stopped at its 6-minute limit and left the rest of the classrooms for its next run (Azure has no such limit and does all of them in one run)');
      if (!same) { // v0.46.2: examples + classes, so the difference can be judged from the log
        const x = keyedDetail(a, b);
        if (x.groups) lines.push('  ' + name + ' — ' + x.groups);
        for (const e of x.examples) lines.push('  ' + name + ' · ' + e);
        (detail[name] as any).examples = x.examples; (detail[name] as any).groups = x.groups;
      }
      continue;
    }
    let cells = 0; for (let i = 0; i < Math.max(a.length, b.length); i++) { const x = a[i] || [], y = b[i] || []; for (let j = 0; j < Math.max(x.length, y.length); j++) if ((x[j] || '') !== (y[j] || '')) cells++; }
    detail[name] = { azureRows: a.length, sheetRows: b.length, differentCells: cells };
    if (cells) different = true;
    lines.push(name + ': ' + a.length + ' rows on Azure vs ' + b.length + ' in the Sheet — ' + (cells ? cells + ' cell(s) differ (time stamps and live data change between the two runs)' : 'IDENTICAL'));
  }
  if (!Object.keys(run.dirty).length) lines.push('no sheet changed');
  const outside = run.writes.reduce((m, w) => { m[w.kind] = (m[w.kind] || 0) + 1; return m; }, {} as Record<string, number>);
  if (Object.keys(outside).length) lines.push('Apps Script would also: ' + Object.entries(outside).map(([k, n]) => n + '× ' + k).join(', ') + ' (not done by the shadow run)');
  detail.outside = run.writes.slice(0, 50);
  if (run.logs && run.logs.length) { detail.jobLog = run.logs.slice(0, 50); lines.push('job log (last pass): ' + run.logs.length + ' line(s), e.g. ' + run.logs[0].slice(0, 140)); }
  lines.push(run.passes + ' passes, ' + run.apiCalls + ' Google API calls' + (run.apiErrors ? ' (' + run.apiErrors + ' failed)' : '') + ', ' + Math.round(run.ms / 1000) + ' s');
  return { job: run.job, verdict: different ? 'DIFFERENT' : 'MATCH', lines, detail };
}
