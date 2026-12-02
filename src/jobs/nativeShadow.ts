/**
 * v0.29.0 — schedules the SHADOW runs of the native daily syncs (src/jobs/nativeJobs.ts) and keeps their reports.
 *
 *  NATIVE_SHADOW = all | apsDailyForceSync,apsDailyAttendanceSync,classroomRosterAutoSync,apsDailyMeetLinkAutoMap
 *  - after Apps Script has run the job on Azure's timetable (AZURE_TIMED_JOBS), Azure waits a minute, runs the same Code.gs
 *    job natively against the same Google data — in memory — and compares the result with what Apps Script wrote;
 *  - NATIVE_SHADOW_ON_START=on: also once, 3 minutes after a start (to see a report without waiting a day);
 *  - report: one [NativeJobs] log block + a row in dbo.native_job_run (verdict, summary, detail JSON).
 *  Never writes Google, never changes Classroom, never sends mail. Start-up also checks which Google scopes the service
 *  account really has (a token per scope group; no data read) and logs the missing ones.
 */
import type { AppContext } from '../app/context';
import type { WorkbookKey } from '../data/types';
import { gasSettings } from '../api/endpoints/classes';
import { backgroundSource } from '../data/background';
import { DbBackedDataSource } from '../db/dbData';
import type { AccessTokenProvider } from '../google/serviceAccount';
import { SCOPE } from '../gas/jobsRuntime';
import { runNativeJob, compareShadow, googleApiFetcher, NATIVE_JOBS, type ShadowReport } from './nativeJobs';

export interface ShadowStore { save(r: ShadowReport, ms: number): Promise<void> }
export class MssqlShadowRunStore implements ShadowStore {
  private ready: Promise<void> | null = null;
  constructor(private pool: () => Promise<any>) {}
  async save(r: ShadowReport, ms: number): Promise<void> {
    const p = await this.pool();
    if (!this.ready) { this.ready = p.request().query("IF OBJECT_ID(N'dbo.native_job_run', N'U') IS NULL CREATE TABLE dbo.native_job_run (id INT IDENTITY(1,1) PRIMARY KEY, job NVARCHAR(80) NOT NULL, mode NVARCHAR(10) NOT NULL, run_at DATETIME2(3) NOT NULL, ms INT NOT NULL, verdict NVARCHAR(20) NOT NULL, summary NVARCHAR(4000) NOT NULL, detail NVARCHAR(MAX) NULL);").then(() => undefined); this.ready!.catch(() => { this.ready = null; }); }
    await this.ready;
    const sql = require('mssql');
    await p.request().input('job', sql.NVarChar(80), r.job).input('ms', sql.Int, Math.round(ms)).input('v', sql.NVarChar(20), r.verdict)
      .input('s', sql.NVarChar(4000), r.lines.join('\n').slice(0, 4000)).input('d', sql.NVarChar(sql.MAX), JSON.stringify(r.detail).slice(0, 1_000_000))
      .query("INSERT INTO dbo.native_job_run (job, mode, run_at, ms, verdict, summary, detail) VALUES (@job, 'shadow', SYSUTCDATETIME(), @ms, @v, @s, @d);");
  }
}

/** Which scope groups the service account really has (one token per group; nothing is read). */
export async function checkScopes(tokens: AccessTokenProvider): Promise<{ ok: string[]; missing: string[] }> {
  const ok: string[] = [], missing: string[] = [];
  for (const [name, s] of Object.entries(SCOPE)) {
    try { await tokens([s]); ok.push(name); } catch { missing.push(name + ' (' + s.split('/auth/')[1] + ')'); }
  }
  return { ok, missing };
}

export class NativeShadow {
  private running = new Set<string>();
  constructor(private ctx: AppContext, private jobs: string[], private tokens: AccessTokenProvider, private store: ShadowStore | null,
    private log: (m: string) => void = console.log, private fetchApi: ((r: import('../gas/jobsRuntime').ApiRequest) => Promise<import('../gas/jobsRuntime').ApiAnswer>) | null = null) {}

  /** Called by the fixed-time scheduler after Apps Script ran the job. */
  afterAppsScript(handler: string, ok: boolean): void {
    if (!ok || !this.jobs.includes(handler)) return;
    setTimeout(() => { void this.run(handler); }, 60_000).unref?.();
  }

  async run(job: string): Promise<ShadowReport | null> {
    if (this.running.has(job) || !NATIVE_JOBS[job]) return null;
    this.running.add(job);
    const t0 = Date.now();
    try {
      const cfg = this.ctx.cfg, data = this.ctx.data;
      const google = data instanceof DbBackedDataSource ? backgroundSource(data.innerSource()) : data; // Google itself, not the copy
      const bookIds: Record<string, WorkbookKey> = {};
      const settings = gasSettings(cfg);
      if (cfg.targetSpreadsheetId) bookIds[cfg.targetSpreadsheetId] = 'main';
      if (cfg.attendanceSpreadsheetId) bookIds[cfg.attendanceSpreadsheetId] = 'attendance';
      if (settings.TARGET_SPREADSHEET_ID) bookIds[settings.TARGET_SPREADSHEET_ID] = 'main';
      if (settings.ATTENDANCE_SPREADSHEET_ID) bookIds[settings.ATTENDANCE_SPREADSHEET_ID] = 'attendance';
      const run = await runNativeJob(job, { readSheets: (b, n) => google.readSheets(b, n), readValues: (b, r) => google.readValues(b, r), fetchApi: this.fetchApi || googleApiFetcher(this.tokens),
        settings, live: await this.ctx.live.get(), bookIds });
      // what Apps Script left in the same sheets, read now
      const names = Object.entries(run.dirty);
      const sheets: Record<string, unknown[][] | null> = {};
      for (const book of ['main', 'attendance'] as WorkbookKey[]) {
        const want = names.filter(([, d]) => d.book === book).map(([n]) => n);
        if (!want.length) continue;
        const snap = await google.readSheets(book, want);
        for (const n of want) sheets[n] = snap.sheets[n] ? snap.sheets[n]!.values : null;
      }
      const rep = compareShadow(run, sheets);
      this.log('[NativeJobs] shadow ' + job + ': ' + rep.verdict + '\n  ' + rep.lines.join('\n  '));
      if (this.store) await this.store.save(rep, Date.now() - t0).catch((e) => this.log('[NativeJobs] report not stored in Azure SQL: ' + String((e as Error).message).slice(0, 80)));
      return rep;
    } catch (e) {
      this.log('[NativeJobs] shadow ' + job + ' could not run: ' + String((e as Error).message).slice(0, 200));
      return null;
    } finally { this.running.delete(job); }
  }

  async start(onStart: boolean): Promise<void> {
    const sc = await checkScopes(this.tokens).catch(() => ({ ok: [], missing: ['(could not check)'] }));
    this.log('[NativeJobs] shadow runs for: ' + this.jobs.join(', ') + ' (after Apps Script runs them on Azure\'s timetable). Google scopes granted: ' + (sc.ok.join(', ') || 'none') +
      (sc.missing.length ? ' — MISSING: ' + sc.missing.join(', ') + ' (Google Admin console → Domain-wide delegation; until then those API calls fail and the report says so)' : '.'));
    if (onStart) setTimeout(() => { void (async () => { for (const j of this.jobs) await this.run(j); })(); }, 180_000).unref?.();
  }
}
