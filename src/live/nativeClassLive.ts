/**
 * v0.30.0 — LIVE GOOGLE MEET CLASS STATUS WORKED OUT ON AZURE (Phase 4 step 4).
 *
 * Until now Azure asked Apps Script for the RESULT (src/live/classLive.ts, bridge action "classLive"). Now Azure runs the SAME
 * Code.gs module itself — classMeetLiveSnapshot_ + classMeetApplyLive_ (copied word for word in src/gas/jobs.generated.ts) —
 * with the Google APIs through the service account (Meet audit log = Admin Reports, Meet REST spaces / participants,
 * Admin Directory for who a participant is). Exactly what AzureBridge.gs azureBridgeClassLive_ answers, per class:
 * { code, detail, inMeet }.
 *
 *  App setting AZURE_CLASS_LIVE:
 *   on (default) — Apps Script's answer, as before;
 *   compare      — Apps Script's answer is shown; Azure works it out too and compares (hourly "[Live] native vs Apps Script");
 *   native       — Azure's own answer is shown; Apps Script's answer is used only while Azure's cannot be worked out;
 *   azure        — v0.64.0: Azure's own answer only (Apps Script is never asked); "Teacher joined" = the class's PRIMARY TEACHER only;
 *                  v0.65.1: one central check on a timer (45 s in class time, 5 min otherwise) — screens only read its answer;
 *   off          — schedule-based status only.
 *
 *  State Code.gs keeps in Apps Script's cache / Script Properties lives here in memory:
 *   - the snapshot throttle (45 s in class time, 120 s around it — MEET_LIVE_REFRESH_SECONDS) and the refused Meet codes;
 *   - the "class started" / "class ended" marks: Apps Script's marks (live data) merged with Azure's own;
 *   - "Join to Google Meet" clicks made on the Azure dashboard (session e-mail, never the browser's; roster-checked by Code.gs
 *     rules at use). Clicks made on the Apps Script dashboard stay there — the Meet audit log and Meet REST are the main signals.
 *  Never writes anything: no Sheet, no Script Property, nothing in Google.
 */
import type { AppContext } from '../app/context';
import type { WorkbookKey } from '../data/types';
import type { AccessTokenProvider } from '../google/serviceAccount';
import { gasSettings } from '../api/endpoints/classes';
import { googleApiFetcher, runNativeBody, type NativeRun } from '../jobs/nativeJobs';
import type { ApiAnswer, ApiRequest } from '../gas/jobsRuntime';
import { NeedData } from '../gas/runtime';
import { CLASS_LIVE_TTL_MS, CLASS_LIVE_STALE_MAX_MS, CLASS_LIVE_WAIT_MS, type ClassLive, type ClassLiveEntry, type ClassLiveSource } from './classLive';

export type ClassLiveMode = 'on' | 'compare' | 'native' | 'azure' | 'off';
export function parseClassLiveMode(raw: unknown): ClassLiveMode {
  const v = String(raw === undefined || raw === null ? 'on' : raw).trim().toLowerCase();
  return v === 'off' ? 'off' : v === 'compare' ? 'compare' : v === 'native' ? 'native' : v === 'azure' ? 'azure' : 'on';
}

type Marks = Record<string, string>;
const DIRECTORY_KEEP_MS = 6 * 3600_000;

export interface NativeLiveDeps {
  /** v0.64.0: "Teacher joined" = the class's Primary Teacher only (other teachers / HM / VP on the class are not counted) */
  primaryOnly?: boolean;
  ctx: () => AppContext;
  tokens: AccessTokenProvider;
  fetchApi?: (r: ApiRequest) => Promise<ApiAnswer>;
  /** v0.65.2: the same call made AS a given Workspace user (the class's teacher, who owns the class's Meet); default: service account */
  fetchAs?: (r: ApiRequest, subject: string) => Promise<ApiAnswer>;
  now?: () => number;
  log?: (m: string) => void;
}

/** Works out the live status with the copied Code.gs module (one refresh at a time; the answer kept for 30 s). */
export class NativeClassLive implements ClassLiveSource {
  private last: ClassLive | null = null;
  private inflight: Promise<void> | null = null;
  private cache = new Map<string, { v: string; exp: number }>();
  private directory = new Map<string, { a: ApiAnswer; at: number }>();
  private started: Marks = {}; private ended: Marks = {};
  private joins = new Map<string, { e: string; at: number }[]>();
  private lastLog = 0;
  error = '';
  lastRun: Pick<NativeRun, 'passes' | 'apiCalls' | 'apiErrors' | 'ms'> | null = null;
  /** v0.65.2 Meet owner: Meet code → the class's teachers (Primary Teacher first); conference → Meet code; Meet code → who could read it */
  private meetTeachers = new Map<string, string[]>();
  private confCode = new Map<string, string>();
  private readAs = new Map<string, string>();
  ownerReads = { tried: 0, ok: 0 };
  constructor(private d: NativeLiveDeps) {}

  /** v0.65.2: Google refuses a class's Meet participant list (403) when the Meet belongs to the TEACHER's account (Classroom Meet links
   *  are created by the teacher) — Apps Script can only show "Google Meet is running — Google does not show who is in this Meet".
   *  Azure's service account may act as that teacher (domain-wide delegation, read-only Meet scope), so the refused read is asked
   *  again as the class's Primary Teacher (then its other teachers, at most 3). Only Meet reads; nothing is changed. */
  private meetFetcher(base: (r: ApiRequest) => Promise<ApiAnswer>): (r: ApiRequest) => Promise<ApiAnswer> {
    const as = this.d.fetchAs || (this.d.fetchApi ? null : ((r: ApiRequest, subject: string) => googleApiFetcher((sc) => this.d.tokens(sc, subject))(r)));
    return async (r) => {
      const m = /^https:\/\/meet\.googleapis\.com\/v2\/(?:spaces\/([a-z]{3}-[a-z]{4}-[a-z]{3})|(conferenceRecords\/[^/?]+)\/participants)/i.exec(r.url);
      if (!m || !as) return base(r);
      const code = m[1] ? m[1].toLowerCase() : (this.confCode.get(m[2]) || '');
      const note = (a: ApiAnswer) => { const c = m[1] && a.ok && a.body && (a.body as any).activeConference && (a.body as any).activeConference.conferenceRecord; if (c) { this.confCode.set(String(c), code); if (this.confCode.size > 2000) this.confCode.clear(); } return a; };
      const known = code ? this.readAs.get(code) : '';
      if (known) { const a = await as(r, known); if (a.ok) return note(a); }
      const a = await base(r);
      if (a.ok || !code || [401, 403, 404].indexOf(a.status) < 0) return note(a);
      for (const t of (this.meetTeachers.get(code) || []).slice(0, 3)) {
        if (t === known) continue;
        this.ownerReads.tried++;
        const b = await as(r, t);
        if (b.ok) { this.ownerReads.ok++; this.readAs.set(code, t); return note(b); }
      }
      return a;
    };
  }
  private now(): number { return (this.d.now || Date.now)(); }

  /** A "Join to Google Meet" click on the Azure dashboard (email from the server session). Code.gs's rules decide at use. */
  noteJoin(email: string, courseId: unknown): void {
    const id = String(courseId || '').trim(), e = String(email || '').trim().toLowerCase();
    if (!/^[\w-]{1,40}$/.test(id) || !e) return;
    const t = this.now(), list = (this.joins.get(id) || []).filter((x) => t - x.at < DIRECTORY_KEEP_MS && x.e !== e);
    list.push({ e, at: t }); this.joins.set(id, list.slice(-300));
  }

  /** v0.65.1 CENTRAL SCHEDULER: ONE Google Meet check for the whole server on a timer — every 45 s while a class is in its Meet
   *  window, every 5 min otherwise. Screens (Classes cards, every browser's 45-second poll) only READ the latest answer, so many
   *  people watching never cause extra or duplicate Google calls. One check at a time (refresh() is single-flight). */
  private timer: ReturnType<typeof setTimeout> | null = null;
  scheduled = false;
  start(busyMs = 45_000, idleMs = 300_000): void {
    if (this.scheduled) return;
    this.scheduled = true;
    const tick = () => {
      void this.refresh().finally(() => {
        const busy = !!(this.diag && this.diag.classesInWindow > 0) || !!this.error;
        this.timer = setTimeout(tick, busy ? busyMs : idleMs); (this.timer as any).unref?.();
      });
    };
    this.timer = setTimeout(tick, 20_000); (this.timer as any).unref?.();
  }
  stop(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; this.scheduled = false; }

  async peek(): Promise<ClassLive | null> {
    const t = this.now();
    if (this.scheduled) { // the scheduler keeps it fresh; a screen asks only when nothing is there yet
      if (!this.last) { const p = this.refresh(); await Promise.race([p, new Promise((r) => setTimeout(r, CLASS_LIVE_WAIT_MS))]); }
      return this.last && this.now() - this.last.at < CLASS_LIVE_STALE_MAX_MS ? this.last : null;
    }
    if (!(this.last && t - this.last.at < CLASS_LIVE_TTL_MS)) {
      const p = this.refresh();
      if (!this.last) await Promise.race([p, new Promise((r) => setTimeout(r, CLASS_LIVE_WAIT_MS))]);
    }
    return this.last && this.now() - this.last.at < CLASS_LIVE_STALE_MAX_MS ? this.last : null;
  }

  refresh(): Promise<void> {
    if (!this.inflight) {
      this.inflight = this.compute().then((r) => { this.last = r; this.error = ''; })
        .catch((e) => {
          this.error = String((e as Error).message || e).slice(0, 120);
          const t = this.now();
          if (t - this.lastLog > 300_000) { this.lastLog = t; (this.d.log || console.warn)('[Live] Azure could not work out the live Google Meet status (' + this.error + ').'); }
        })
        .finally(() => { this.inflight = null; });
    }
    return this.inflight;
  }

  /** One refresh: the same steps as AzureBridge.gs azureBridgeClassLive_, over the copied Code.gs scope. */
  async compute(): Promise<ClassLive> {
    const ctx = this.d.ctx(), cfg = ctx.cfg, at = this.now();
    const settings = gasSettings(cfg), bookIds: Record<string, WorkbookKey> = {};
    if (cfg.targetSpreadsheetId) bookIds[cfg.targetSpreadsheetId] = 'main';
    if (cfg.attendanceSpreadsheetId) bookIds[cfg.attendanceSpreadsheetId] = 'attendance';
    if (settings.TARGET_SPREADSHEET_ID) bookIds[settings.TARGET_SPREADSHEET_ID] = 'main';
    if (settings.ATTENDANCE_SPREADSHEET_ID) bookIds[settings.ATTENDANCE_SPREADSHEET_ID] = 'attendance';
    const live = await ctx.live.get();
    const api = new Map<string, ApiAnswer>();
    for (const [k, x] of this.directory) { if (at - x.at < DIRECTORY_KEEP_MS) api.set(k, x.a); else this.directory.delete(k); }
    const appsStarted = parseMarks(live.script.classStartedMarkMap), appsEnded = parseMarks(live.script.classMeetEndedMarkMap);
    let marks: { started: Marks; ended: Marks } = { started: {}, ended: {} };
    const run = await runNativeBody('classLive', (S, rt) => {
      const courses = JSON.parse(JSON.stringify(S.readAllCoursesFromCache_() || []));
      const teachersOf = new Map<string, string[]>(); // v0.65.2: Primary Teacher first, then the other Classroom teachers (Meet owner candidates)
      for (const c of courses) {
        let p: any = null; try { p = S.primaryTeacherOf_(c); } catch (e) { if (e instanceof NeedData) throw e; p = null; }
        const list = [p && p.email].concat((c.teachers || []).map((t: any) => t && t.email)).map((e: unknown) => S.normalizeEmail_(e)).filter((e: string) => !!e);
        teachersOf.set(String(c.id), list.filter((e: string, i: number) => list.indexOf(e) === i));
      }
      const now = new rt.Date();
      const temps = this.d.primaryOnly ? onCallTeachers(S, now) : new Map<string, { email: string; name: string }[]>();
      if (this.d.primaryOnly) primaryOnly(S, courses, temps); // v0.64.0 (AZURE_CLASS_LIVE=azure): only the Primary Teacher (v0.65.2: + today's On-Call Teacher) counts as "teacher joined"
      this.putJoins(S, rt, courses, now);
      const snap = S.classMeetLiveSnapshot_(courses, now, false) || { at: 0, byCourse: {} };
      for (const c of courses) { // classMeetLiveSnapshot_ filled in each class's Meet link (applyMeetLinks_)
        const mc = String(c.meetLink || '').match(/^https:\/\/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})$/i);
        if (mc && teachersOf.get(String(c.id))) this.meetTeachers.set(mc[1].toLowerCase(), teachersOf.get(String(c.id))!);
      }
      const started: Marks = { ...appsStarted, ...this.started }, ended: Marks = { ...appsEnded, ...this.ended };
      const override = S.getClassStatusOverrideMap_() || {}, cache = rt.CacheService.getScriptCache(), out: Record<string, ClassLiveEntry> = {};
      for (const c of courses) {
        const o = override[c.id];
        if (o && (o.status === 'cancelled' || o.status === 'rescheduled')) continue; // manual status wins
        const schedule = S.parseCourseSchedule_(c.name);
        if (!S.computeAutomaticClassStatus_(schedule, now, false).scheduledStartIso) continue;
        let r: any = null;
        try { r = S.classMeetApplyLive_(c, schedule, now, snap, cache, started, ended); } catch (e) { if (e instanceof NeedData) throw e; r = null; } // as Code.gs: one class never stops the rest
        if (!r) continue;
        const inMeet: ClassLiveEntry['inMeet'] = [];
        const tmp = temps.get(String(c.id)) || [];
        for (const p of ([] as any[]).concat(c.teachers || [], c.students || [])) if (p && p.inMeet) {
          const e = S.normalizeEmail_(p.email), t = tmp.filter((x) => x.email === e)[0];
          inMeet.push(t ? { e, since: String(p.meetSince || ''), temp: t.name } : { e, since: String(p.meetSince || '') });
        }
        out[String(c.id)] = { code: r.code, detail: r.detail, inMeet };
      }
      delete started.__changed; delete ended.__changed;
      marks = { started, ended };
      return { at: snap.at || 0, byCourse: out };
    }, { readSheets: (b, n) => ctx.data.readSheets(b, n), readValues: (b, r) => ctx.data.readValues(b, r), fetchApi: this.meetFetcher(this.d.fetchApi || googleApiFetcher(this.d.tokens)),
      settings, live, bookIds, api, cache: this.cache, runAt: at, maxPasses: 40 }); // v0.64.0: was 12 — busy Friday / Saturday evenings needed more ("too many passes (12)" in the 12/11–12/12 log)
    this.lastRun = { passes: run.passes, apiCalls: run.apiCalls, apiErrors: run.apiErrors, ms: run.ms };
    if (!run.ok) throw new Error((run.error || 'failed') + ' (' + run.passes + ' passes, ' + run.apiCalls + ' Google calls)');
    this.noteDiag(run, at);
    for (const [k, a] of api) if (a.ok && /^https:\/\/admin\.googleapis\.com\/admin\/directory\//.test(k) && !this.directory.has(k)) this.directory.set(k, { a, at });
    // Azure's own marks: only those for an occurrence Apps Script has not marked the same way (kept 2 days)
    this.started = ownMarks(marks.started, appsStarted, at); this.ended = ownMarks(marks.ended, appsEnded, at);
    const v = run.value as { at: number; byCourse: Record<string, ClassLiveEntry> };
    return { at, byCourse: v.byCourse };
  }

  /** v0.65.1: Code.gs's own Meet-check diagnostic (the same one Apps Script shows on GCM – Preview), written to the log at most
   *  every 10 minutes while a class is in its Meet window — so "Teacher: not known" can be explained from the Azure log. */
  diag: Record<string, any> | null = null;
  private lastDiagLog = 0;
  private noteDiag(run: NativeRun, at: number): void {
    let g: any = null;
    for (const v of Object.values(run.scriptWrites || {})) { if (!v) continue; try { const o = JSON.parse(v); if (o && typeof o === 'object' && 'classesInWindow' in o) g = o; } catch { /* not the diagnostic */ } }
    if (!g) return;
    this.diag = g;
    if (!g.classesInWindow || at - this.lastDiagLog < 600_000) return;
    this.lastDiagLog = at;
    (this.d.log || console.log)(liveDiagLine(g, run) + (this.ownerReads.tried ? ' Read as the class teacher (Meet owner): ' + this.ownerReads.ok + ' of ' + this.ownerReads.tried + ' refused reads.' : ''));
    this.ownerReads = { tried: 0, ok: 0 };
  }

  /** Join clicks → Code.gs's cache entries (only the class's own teacher / students, only inside the class window). */
  private putJoins(S: any, rt: any, courses: any[], now: Date): void {
    if (!this.joins.size) return;
    const cache = rt.CacheService.getScriptCache(), byId: Record<string, any> = {};
    for (const c of courses) byId[String(c.id)] = c;
    for (const [id, list] of this.joins) {
      const c = byId[id]; if (!c) continue;
      const occ = S.classMeetOccurrence_(S.parseCourseSchedule_(c.name), now); if (!occ) continue;
      const rows = list.filter((x) => x.at >= occ.winStartMs && x.at <= occ.hardStopMs).map((x) => ({ e: x.e, r: S.classMeetRoleOf_(c, x.e), at: x.at, o: occ.startIso })).filter((x) => x.r);
      if (rows.length) cache.put(S.CLASS_MEET_JOIN_CACHE_PREFIX_ + id, JSON.stringify(rows), 21600);
    }
  }
}

/** v0.64.0: each class keeps only its Primary Teacher (Code.gs primaryTeacherOf_: Course Description PRIMARY_TEACHER, else the first
 *  eligible Classroom teacher) as "teacher" for the live Meet status. A class without one is left as it is (nothing is guessed). */
export function primaryOnly(S: any, courses: any[], temps: Map<string, { email: string; name: string }[]> = new Map()): void {
  for (const c of courses) {
    let p: any = null; try { p = S.primaryTeacherOf_(c); } catch (e) { if (e instanceof NeedData) throw e; p = null; }
    const e = p && p.email ? S.normalizeEmail_(p.email) : '';
    const tmp = temps.get(String(c.id)) || []; // v0.65.2: this week's On-Call (Temp) Teacher counts as the class teacher too
    if (!e && !tmp.length) continue;
    const keep = e ? (c.teachers || []).filter((t: any) => S.normalizeEmail_(t.email) === e) : [];
    const list = e ? (keep.length ? keep : [{ email: p.email, name: p.name || '' }]) : [];
    for (const t of tmp) if (!list.some((x: any) => S.normalizeEmail_(x.email) === t.email)) list.push({ email: t.email, name: t.name });
    c.teachers = list;
  }
}

/** v0.65.2: On-Call (Temp) Teachers working today (Temp Teacher sheet, Code.gs ttmRows_: SCHEDULED / ACTIVE, Start_Date ≤ today ≤ Removal_Date). */
export function onCallTeachers(S: any, now: Date): Map<string, { email: string; name: string }[]> {
  const out = new Map<string, { email: string; name: string }[]>();
  let rows: any[] = []; try { rows = S.ttmRows_() || []; } catch (e) { if (e instanceof NeedData) throw e; rows = []; }
  const today = S.ttmToday_(now);
  for (const r of rows) {
    if (['SCHEDULED', 'ACTIVE'].indexOf(String(r.Status)) < 0 || !(String(r.Start_Date) <= today && today <= String(r.Removal_Date))) continue;
    const email = S.normalizeEmail_(r.Temp_Teacher_Email); if (!email) continue;
    const id = String(r.Classroom_ID), list = out.get(id) || [];
    list.push({ email, name: String(r.Temp_Teacher_Name || email.split('@')[0]) }); out.set(id, list);
  }
  return out;
}

/** One log line from Code.gs's Meet diagnostic (no e-mails, no tokens — Code.gs already strips "Bearer …"). */
export function liveDiagLine(g: any, run?: Pick<NativeRun, 'passes' | 'apiCalls' | 'apiErrors' | 'ms'>): string {
  const r = g.rest || {}, p = g.part || {}, cut = (x: unknown) => String(x || '').replace(/[\w.+-]+@[\w.-]+/g, '•@•').slice(0, 160);
  return '[Live] Azure Meet check: ' + g.classesInWindow + ' class(es) in session · Meet readable ' + (r.ok || 0) + ' · refused ' + (r.noAccess || 0) +
    (r.lastError ? ' (' + cut(r.lastError) + ')' : '') + ' · running ' + (r.live || 0) + ' · started, not re-checked ' + (r.settled || 0) +
    ' · in-call lists ' + (p.calls || 0) + (p.failed ? ' (' + p.failed + ' not readable' + (p.lastError ? ': ' + cut(p.lastError) : '') + ')' : '') +
    ' · people ' + (p.people || 0) + ' (by e-mail ' + (p.byEmail || 0) + ', by name ' + (p.byName || 0) + ', not matched ' + (p.notMatched || 0) + ')' +
    ' · audit log ' + cut(g.audit || '—') + (g.error ? ' · error ' + cut(g.error) : '') +
    (run ? ' · ' + run.passes + ' passes, ' + run.apiCalls + ' Google calls (' + run.apiErrors + ' failed), ' + Math.round(run.ms / 100) / 10 + ' s' : '') + '.';
}

function parseMarks(raw: unknown): Marks {
  try { const o = JSON.parse(String(raw || '{}')); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}
function ownMarks(all: Marks, apps: Marks, now: number): Marks {
  const out: Marks = {}, cut = now - 2 * 86400_000;
  for (const k of Object.keys(all)) if (k !== '__changed' && all[k] !== apps[k] && Date.parse(all[k]) > cut) out[k] = all[k];
  return out;
}

/* ---------------- compare (AZURE_CLASS_LIVE=compare) ---------------- */
export interface LiveCompareStats { checks: number; sameStatus: number; samePeople: number; onlyApps: number; onlyAzure: number; examples: string[]; azureFailed: number }
export function compareLive(apps: ClassLive, az: ClassLive, s: LiveCompareStats): void {
  const ids = new Set([...Object.keys(apps.byCourse), ...Object.keys(az.byCourse)]);
  for (const id of ids) {
    const a = apps.byCourse[id], b = az.byCourse[id];
    s.checks++;
    if (!a) { s.onlyAzure++; note(s, id + ': only Azure has a live status (' + b.code + ')'); continue; }
    if (!b) { s.onlyApps++; note(s, id + ': only Apps Script has a live status (' + a.code + ')'); continue; }
    const same = a.code === b.code && String(a.detail.text || '') === String(b.detail.text || '');
    if (same) s.sameStatus++; else note(s, id + ': Apps Script "' + (a.detail.text || a.code) + '" vs Azure "' + (b.detail.text || b.code) + '"');
    const pa = a.inMeet.map((x) => x.e).sort().join(','), pb = b.inMeet.map((x) => x.e).sort().join(',');
    if (pa === pb) s.samePeople++; else note(s, id + ': in Meet — Apps Script ' + a.inMeet.length + ', Azure ' + b.inMeet.length);
  }
}
function note(s: LiveCompareStats, m: string): void { if (s.examples.length < 5 && !s.examples.includes(m)) s.examples.push(m); }
export function emptyStats(): LiveCompareStats { return { checks: 0, sameStatus: 0, samePeople: 0, onlyApps: 0, onlyAzure: 0, examples: [], azureFailed: 0 }; }
export function statsLine(s: LiveCompareStats): string {
  const pct = (n: number) => (s.checks ? Math.round((100 * n) / s.checks) : 100) + '%';
  return '[Live] native vs Apps Script, last hour: ' + s.checks + ' class check(s) — same status ' + pct(s.sameStatus) + ', same people in Meet ' + pct(s.samePeople) +
    (s.onlyApps ? ', ' + s.onlyApps + ' only on Apps Script' : '') + (s.onlyAzure ? ', ' + s.onlyAzure + ' only on Azure' : '') + (s.azureFailed ? ', Azure could not work it out ' + s.azureFailed + '×' : '') +
    (s.examples.length ? '. e.g. ' + s.examples.join(' | ') : '') + ' (the two sides refresh at different moments — a class that just changed can differ for a minute)';
}

/** The source the dashboard uses, by mode. */
export class RoutedClassLive implements ClassLiveSource {
  stats = emptyStats();
  private lastCompared = 0;
  constructor(public mode: ClassLiveMode, public apps: (ClassLiveSource & { error?: string }) | null, public native: NativeClassLive | null,
    private now: () => number = Date.now, private log: (m: string) => void = console.log) {}
  get error(): string {
    if (this.mode === 'azure') return this.native ? this.native.error : 'not set up';
    if (this.mode === 'native') return this.native && this.native.error && !(this.apps && !this.apps.error) ? this.native.error : '';
    return (this.apps && this.apps.error) || '';
  }
  noteJoin(email: string, courseId: unknown): void { this.native?.noteJoin(email, courseId); }

  async peek(): Promise<ClassLive | null> {
    if (this.mode === 'azure') return this.native ? this.native.peek() : null; // v0.64.0: Azure only
    if (this.mode === 'native' && this.native) {
      const mine = await this.native.peek();
      if (mine) return mine;
      return this.apps ? this.apps.peek() : null; // Azure could not work it out: Apps Script's answer, as before
    }
    const a = this.apps ? await this.apps.peek() : null;
    if (this.mode === 'compare' && this.native) {
      void this.native.peek().then((b) => {
        const t = this.now();
        if (!a || t - this.lastCompared < 60_000) return; // at most one comparison a minute
        this.lastCompared = t;
        if (!b) { this.stats.azureFailed++; return; }
        compareLive(a, b, this.stats);
      }).catch(() => { this.stats.azureFailed++; });
    }
    return a;
  }

  /** hourly summary (compare mode); nothing when no class was in its Meet window */
  hourly(): void {
    if (this.mode !== 'compare') return;
    if (this.stats.checks || this.stats.azureFailed) this.log(statsLine(this.stats));
    this.stats = emptyStats();
  }
}
