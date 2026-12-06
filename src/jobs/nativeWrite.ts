/**
 * v0.43.0 (Apps Script r158) — the daily syncs WRITTEN by Azure (NATIVE_WRITE), after their shadow runs (v0.29.0) matched.
 *
 *   apsDailyForceSync        class list    → Courses, Class_Access_Map, Class_Access_Audit + lastSync / lastSyncError / onCallTeachers_v1 / meetPresenceDiagnostic
 *   classroomRosterAutoSync  roster+grades → Roster_* (4), Grading_CourseWork, Grading_Submissions, AM_Unclassified_CourseWork + the roster / grades markers
 *   apsDailyMeetLinkAutoMap  Meet links    → Course_Meet_Link_Map (owned by Azure SQL when TABLES_OWNER has meetLinks) + APS_MEET_AUTOMAP_NOTFOUND
 *
 * At the job's slot on Azure's timetable, instead of asking Apps Script to run the job:
 *   1. fingerprints of the job's sheets are taken in Apps Script ("jobBase") BEFORE anything is read;
 *   2. the same Code.gs job runs here (src/jobs/nativeJobs.ts) on FRESH Google data (never the database copy) — owned sheets from Azure SQL;
 *   3. the result is sent to Apps Script ("jobApply"): it writes only if no sheet changed since step 1 (a save, the live status, a manual
 *      edit → stale: nothing written, run once more, then hand the job to Apps Script); owned sheets are stored in Azure SQL first.
 * A run that would change anything outside its sheets (a Classroom co-teacher, an email) or touch a sheet not listed is not applied:
 * that day's run is handed to Apps Script, exactly as before. The lists are the SAME as AzureBridge.gs AZURE_JOB_WRITES_ (test).
 */
import { createHash, randomUUID } from 'crypto';
import type { DataSource, SheetSnapshot, WorkbookKey, ValuesRequest } from '../data/types';
import type { TablesOwner } from '../db/tablesOwner';
import { encodeGrid } from '../db/sheetStore';
import { runNativeJob, type NativeDeps, type NativeRun } from './nativeJobs';
import { bridgeCall, type FetchLike } from '../live/liveSource';
import type { MailMessage, SendResult } from '../mail/gmailSender';

export interface JobWriteSpec { sheets: { book: 'main' | 'attendance'; name: string }[]; props: string[]; /** v0.46.2: e-mails Azure may send for this job (after a successful write) */ mails?: string[] }
export const NATIVE_WRITES: Record<string, JobWriteSpec> = {
  apsDailyForceSync: { sheets: [{ book: 'main', name: 'Courses' }, { book: 'main', name: 'Class_Access_Map' }, { book: 'main', name: 'Class_Access_Audit' }],
    props: ['lastSync', 'lastSyncError', 'onCallTeachers_v1', 'meetPresenceDiagnostic'] },
  classroomRosterAutoSync: { sheets: [{ book: 'main', name: 'Roster_Classrooms' }, { book: 'main', name: 'Roster_Teachers' }, { book: 'main', name: 'Roster_Students' },
    { book: 'main', name: 'Roster_Sync_Log' }, { book: 'main', name: 'Grading_CourseWork' }, { book: 'main', name: 'Grading_Submissions' }, { book: 'main', name: 'AM_Unclassified_CourseWork' },
    { book: 'main', name: 'New_Student_Email_Log' }], // v0.46.2 (r160): the new-student e-mail log
    props: ['ROSTER_DEFERRED', 'ROSTER_DATA_GEN', 'ROSTER_LAST_SYNC_JSON', 'GRADES_DEFERRED', 'GRADES_DATA_GEN', 'GRADES_LAST_SYNC_JSON', 'NEW_STUDENT_EMAIL_SINCE'],
    mails: ['Mail (TICKETS)'] }, // v0.46.2: the new-student e-mail, sent by Azure (From donotreply@) only after the write landed
  apsDailyMeetLinkAutoMap: { sheets: [{ book: 'attendance', name: 'Course_Meet_Link_Map' }], props: ['APS_MEET_AUTOMAP_NOTFOUND'] },
};

export interface JobWritePort {
  base(handler: string): Promise<Record<string, { hash: string; exists: boolean }>>;
  apply(req: { handler: string; runId: string; sheets: { book: string; name: string; baseHash: string; grid: string }[]; props: Record<string, string | null> }): Promise<{ applied?: string[]; stale?: string[] }>;
}
export function bridgeJobWrites(url: string, secret: string, f: FetchLike = fetch as unknown as FetchLike): JobWritePort {
  return {
    base: async (handler) => (((await bridgeCall(url, secret, { action: 'jobBase', v: 1, handler }, f, Date.now, 60_000)) || {}).sheets || {}),
    apply: async (req) => ((await bridgeCall(url, secret, { action: 'jobApply', v: 1, ...req }, f, Date.now, 300_000)) || {}),
  };
}

/** Owned sheets from Azure SQL, everything else FRESH from Google (never the database copy — the base fingerprints are current). */
export function freshSource(google: DataSource, owner: TablesOwner | null): Pick<DataSource, 'readSheets' | 'readValues'> {
  const owns = (b: WorkbookKey, n: string) => !!owner && (b === 'main' || b === 'attendance') && owner.serves(b, n);
  return {
    async readSheets(book: WorkbookKey, names: string[]): Promise<SheetSnapshot> {
      const snap = await google.readSheets(book, names.filter((n) => !owns(book, n)));
      if (!owner || (book !== 'main' && book !== 'attendance')) return snap;
      for (const n of names) if (owns(book, n)) { const g = owner.gridOf(book, n); snap.sheets[n] = g ? { values: g.values.map((r) => r.slice()) } : null; }
      const own = owner.ownedSheets(book).filter((n) => owner.gridOf(book, n));
      snap.titles = (snap.titles || []).filter((n) => !owns(book, n)).concat(own);
      return snap;
    },
    readValues: (book: WorkbookKey, req: ValuesRequest) => google.readValues(book, req),
  };
}

export interface WriteResult { ok: boolean; handedToAppsScript: boolean; summary: string; attempts: number }

export class NativeWriter {
  running = new Set<string>();
  last: Record<string, WriteResult & { at: string }> = {};
  constructor(private port: JobWritePort, private owner: TablesOwner | null, private deps: () => Promise<NativeDeps>, private log: (m: string) => void = console.log,
    private runner: (h: string, d: NativeDeps) => Promise<NativeRun> = runNativeJob,
    /** v0.46.2: Azure's mail sender (AZURE_MAIL) — null: a run that must send e-mail is handed to Apps Script */ private mail: { send(m: MailMessage): Promise<SendResult> } | null = null) {}

  /** One run of `handler`. handedToAppsScript = the caller asks Apps Script to run the job instead (as before). Never throws. */
  async run(handler: string): Promise<WriteResult> {
    const spec = NATIVE_WRITES[handler];
    const hand = (why: string, attempts = 0): WriteResult => ({ ok: false, handedToAppsScript: true, summary: why, attempts });
    if (!spec) return hand('not a job Azure writes');
    if (this.running.has(handler)) return hand('already running on Azure');
    this.running.add(handler);
    let res: WriteResult = hand('not run');
    try {
      for (let attempt = 1; attempt <= 2; attempt++) {
        res = await this.once(handler, spec, attempt);
        if (!res.handedToAppsScript || !/^stale/.test(res.summary) || attempt === 2) break;
        this.log('[NativeWrite] ' + handler + ': ' + res.summary + ' — running once more on fresh data.');
      }
    } catch (e) { res = hand('failed on Azure: ' + String((e as Error).message || e).slice(0, 200)); }
    finally { this.running.delete(handler); }
    this.last[handler] = { ...res, at: new Date().toISOString() };
    this.log('[NativeWrite] ' + handler + ': ' + (res.handedToAppsScript ? 'handed to Apps Script — ' : 'written by Azure — ') + res.summary);
    return res;
  }

  private async once(handler: string, spec: JobWriteSpec, attempt: number): Promise<WriteResult> {
    const hand = (why: string): WriteResult => ({ ok: false, handedToAppsScript: true, summary: why, attempts: attempt });
    const ownedTable = (b: string, n: string) => (this.owner && (b === 'main' || b === 'attendance') && this.owner.serves(b, n) ? this.owner.tableFor(b, n) : null);
    const viaApps = spec.sheets.filter((s) => !ownedTable(s.book, s.name));
    // 1. fingerprints BEFORE any read (owned sheets: their Azure SQL versions)
    const base = viaApps.length ? await this.port.base(handler) : {};
    const versions: Record<string, number> = {};
    for (const s of spec.sheets) if (ownedTable(s.book, s.name)) { const g = this.owner!.gridOf(s.book, s.name); versions[s.name] = g ? g.version : 0; }
    // 2. the job itself
    const run: NativeRun = await this.runner(handler, await this.deps());
    if (run.skipped) return { ok: true, handedToAppsScript: false, summary: 'skipped — switched off in the Apps Script settings (as Apps Script would)', attempts: attempt };
    if (!run.ok) return hand('the run failed on Azure: ' + run.error);
    // v0.46.2: e-mails this job may send are sent by Azure AFTER the write landed; anything else outside the sheets → Apps Script
    const mails = run.writes.filter((w) => (spec.mails || []).indexOf(w.kind) > -1 && w.mail && w.mail.to.length);
    const other = run.writes.filter((w) => mails.indexOf(w) < 0);
    if (other.length) return hand('this run needs changes outside its sheets (' + Array.from(new Set(other.map((w) => w.kind))).join(', ') + ') — Apps Script makes them');
    if (mails.length && !this.mail) return hand('this run sends ' + mails.length + ' e-mail(s) and e-mail from Azure is off (AZURE_MAIL) — Apps Script sends them');
    const listed = new Set(spec.sheets.map((s) => s.name));
    const extra = Object.keys(run.dirty).filter((n) => !listed.has(n));
    if (extra.length) return hand('the run also changed ' + extra.join(', ') + ' (not in its list)');
    const props: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(run.scriptWrites || {})) if (spec.props.indexOf(k) > -1) props[k] = v;
    // 3a. owned sheets → Azure SQL first (only if nobody saved them meanwhile)
    const ownedDirty = Object.entries(run.dirty).filter(([n, d]) => ownedTable(d.book, n));
    for (const [n, d] of ownedDirty) {
      const t = ownedTable(d.book, n)!;
      try {
        await this.owner!.saveTable(t.key, handler, 'azure-job', async () => {
          const g = this.owner!.gridOf(d.book, n);
          if ((g ? g.version : 0) !== versions[n]) throw new Error('STALE');
          return { value: null, dirty: { [n]: d.grid }, timeZone: '', props: {} };
        });
      } catch (e) {
        if (String((e as Error).message) === 'STALE') return hand('stale: ' + n + ' was saved in Azure SQL while the job ran');
        throw e;
      }
    }
    // 3b. the rest → Apps Script, all-or-nothing against the fingerprints
    const sheets = Object.entries(run.dirty).filter(([n, d]) => !ownedTable(d.book, n))
      .map(([n, d]) => ({ book: d.book as string, name: n, baseHash: (base[n] || { hash: '' }).hash, grid: encodeGrid(d.grid) }));
    if (sheets.length || Object.keys(props).length) {
      const a = await this.port.apply({ handler, runId: randomUUID(), sheets, props });
      if (a.stale && a.stale.length) return hand('stale: ' + a.stale.join(', ') + ' changed while the job ran — nothing written');
    }
    let sentOk = 0; const failed: string[] = [];
    for (const w of mails) { // the write landed (log rows say "sent"): now send, exactly the message Code.gs built
      const m = w.mail!;
      const r = await this.mail!.send({ to: m.to, cc: m.cc, bcc: m.bcc, replyTo: m.replyTo || undefined, subject: m.subject, html: m.html, text: m.text }).catch((e) => ({ ok: false, mode: 'LIVE' as const, error: String((e as Error).message || e) }));
      if (r.ok) sentOk++; else failed.push(m.subject.slice(0, 80) + ' (' + (r.error || r.mode) + ')');
    }
    if (failed.length) this.log('[NativeWrite] ' + handler + ': ' + failed.length + ' e-mail(s) NOT sent — please resend from the dashboard: ' + failed.slice(0, 5).join('; '));
    const v: any = run.value;
    const what = (Object.keys(run.dirty).length ? Object.keys(run.dirty).join(', ') : 'no sheet changed') + (mails.length ? '; ' + sentOk + ' of ' + mails.length + ' e-mail(s) sent by Azure' : '');
    return { ok: true, handedToAppsScript: false, attempts: attempt,
      summary: what + (Object.keys(props).length ? '; ' + Object.keys(props).length + ' setting(s)' : '') + ' (' + run.passes + ' passes, ' + run.apiCalls + ' Google calls, ' + Math.round(run.ms / 1000) + ' s)' +
        (v && typeof v === 'object' && v.error ? ' — job said: ' + String(v.error).slice(0, 120) : '') };
  }
}

/** Fingerprint as AzureBridge.gs apsTblHash_ (tests only — Azure never needs to compute it). */
export const sha256Hex = (s: string) => createHash('sha256').update(s).digest('hex');
