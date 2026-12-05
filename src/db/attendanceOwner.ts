/**
 * v0.41.0 — step 3 of "Attendance owned by Azure SQL" (TABLES_OWNER=…,attendance on Azure AND in Apps Script r156).
 *
 * The attendance sync (Code.gs syncAttendanceForAllCourses_({ full: true }), the same code Apps Script runs) runs natively on Azure:
 *   - it reads the owned sheets (every AWKnnATT week sheet, Attendance_Summary, Attendance_Audit_Log, Course_Meet_Link_Detected) from
 *     Azure SQL and everything else as the dashboard does;
 *   - its result is STORED IN AZURE SQL FIRST (dbo.owned_sheet, version-checked), then mirrored to the Google Sheet (backup);
 *   - the Script Properties it keeps (last sync summary, finalized dates, diagnostics …) are sent to Apps Script with the mirror, so
 *     both dashboards show the same sync status.
 * When it runs: Azure's timetable slot of apsDailyAttendanceSync (instead of asking Apps Script), "Sync Attendance Now" on the Azure
 * dashboard (Admin / Super Admin), and when Apps Script's own triggers ask for it (reverse action attSync, r156). One run at a time.
 * The (slow) Google reads happen outside the table lock; an override saved meanwhile makes the run start again on the new data, so an
 * override is never overwritten.
 */
import type { AppContext } from '../app/context';
import type { TablesOwner } from './tablesOwner';
import { runNativeJob, type NativeRun, type NativeDeps } from '../jobs/nativeJobs';
import type { WorkbookKey } from '../data/types';
import { gasSettings } from '../api/endpoints/classes';

export const ATT_TABLE = 'attendance';
export const ATT_JOB = 'apsDailyAttendanceSync';

export interface OwnerRunInfo { at: string; reason: string; ok: boolean; ms: number; summary: string; weekSheets: string[]; notOwned: string[]; attempts: number; error?: string }

export class AttendanceOwnerSync {
  private current: Promise<OwnerRunInfo> | null = null;
  lastRun: OwnerRunInfo | null = null;
  /** the Code.gs answer of the last run (the summary "Sync Attendance Now" shows) */
  lastValue: unknown = null;
  constructor(private owner: TablesOwner, private deps: () => Promise<NativeDeps>,
    private log: (m: string) => void = console.log, private now: () => number = Date.now) {}

  /** Azure owns the attendance sheets and they are loaded. */
  ready(): boolean { return this.owner.ready.has(ATT_TABLE); }
  get running(): boolean { return !!this.current; }

  /** Runs the sync now (or joins the run that is going). Never throws. */
  run(reason: string): Promise<OwnerRunInfo> {
    if (this.current) return this.current;
    this.current = this.runOnce(reason).finally(() => { this.current = null; });
    return this.current;
  }

  private async runOnce(reason: string): Promise<OwnerRunInfo> {
    const t0 = this.now(), info: OwnerRunInfo = { at: new Date(t0).toISOString(), reason, ok: false, ms: 0, summary: '', weekSheets: [], notOwned: [], attempts: 0 };
    const table = this.owner.tables.find((t) => t.key === ATT_TABLE);
    try {
      if (!table || !this.ready()) throw new Error('attendance is not owned by Azure here (TABLES_OWNER=…,attendance) or not loaded yet');
      const native = async (): Promise<{ run: NativeRun; versions: Record<string, number> }> => {
        const versions: Record<string, number> = {};
        for (const n of this.owner.namesOf(table)) { const g = this.owner.gridOf('attendance', n); versions[n] = g ? g.version : 0; }
        const d = await this.deps();
        // a value Azure sent to Apps Script but that has not landed yet is what this run must see
        const live = { script: { ...d.live.script }, user: { ...d.live.user } };
        for (const [k, v] of Object.entries(this.owner.pendingScriptProps())) { if (v === null) delete live.script[k]; else live.script[k] = v; }
        info.attempts++;
        return { run: await runNativeJob(ATT_JOB, { ...d, live }), versions };
      };
      let pre = await native(); // the slow part (Google Meet / Classroom reads), outside the table lock
      let run = pre.run;
      if (run.skipped) { info.ok = true; info.summary = 'skipped — the daily syncs are switched off (APS_DAILY_SYNC_ENABLED)'; return info; }
      if (!run.ok) throw new Error('the sync failed: ' + run.error);
      await this.owner.saveTable(ATT_TABLE, 'attendanceSync', 'azure-sync', async () => {
        const moved = Object.keys(pre.versions).some((n) => { const g = this.owner.gridOf('attendance', n); return (g ? g.version : 0) !== pre.versions[n]; })
          || this.owner.namesOf(table).some((n) => !(n in pre.versions));
        if (moved) { pre = await native(); run = pre.run; if (!run.ok) throw new Error('the sync failed: ' + run.error); } // saved meanwhile (an override) — run again on it
        const dirty: Record<string, unknown[][]> = {};
        info.notOwned = [];
        for (const [n, x] of Object.entries(run.dirty)) {
          if (x.book === 'attendance' && this.owner.tableFor('attendance', n) === table) dirty[n] = x.grid;
          else info.notOwned.push(n);
        }
        return { value: run.value, dirty, timeZone: '', props: {} };
      });
      const sp = this.owner.queueScriptProps(table, run.scriptWrites || {});
      void this.owner.flush();
      const v: any = run.value || {};
      info.weekSheets = Array.isArray(v.weekSheetsWritten) ? v.weekSheetsWritten.map(String) : [];
      info.ok = true;
      info.summary = (v.coursesSynced !== undefined ? v.coursesSynced + ' class(es) synced, ' + (v.coursesFailed || 0) + ' failed' : 'done') +
        (info.weekSheets.length ? '; week sheets: ' + info.weekSheets.join(', ') : '; no week sheet changed') + (sp.length ? '; ' + sp.length + ' sync setting(s) sent to Apps Script' : '');
      if (info.notOwned.length) this.log('[Attendance] the sync also changed ' + info.notOwned.join(', ') + ' — not owned by Azure, not stored (Apps Script keeps them).');
      if (run.writes && run.writes.length) this.log('[Attendance] the sync would also make ' + run.writes.length + ' change(s) outside the sheets (' + Array.from(new Set(run.writes.map((w) => w.kind))).join(', ') + ') — not done on Azure.');
      this.lastValue = run.value;
      return info;
    } catch (e) {
      info.error = String((e as Error).message || e).slice(0, 300);
      info.summary = 'failed: ' + info.error;
      return info;
    } finally {
      info.ms = this.now() - t0;
      this.lastRun = info;
      this.log('[Attendance] sync on Azure (' + reason + '): ' + info.summary + ' (' + Math.round(info.ms / 1000) + ' s' + (info.attempts > 1 ? ', ' + info.attempts + ' runs — an override was saved meanwhile' : '') + ')');
    }
  }
}

/** The data the native run needs: the dashboard's data source (owned sheets from Azure SQL), Google APIs, settings, live properties. */
export function ownerDeps(ctx: AppContext, fetchApi: NativeDeps['fetchApi']): () => Promise<NativeDeps> {
  return async () => {
    const cfg = ctx.cfg, settings = gasSettings(cfg), bookIds: Record<string, WorkbookKey> = {};
    if (cfg.targetSpreadsheetId) bookIds[cfg.targetSpreadsheetId] = 'main';
    if (cfg.attendanceSpreadsheetId) bookIds[cfg.attendanceSpreadsheetId] = 'attendance';
    if (settings.TARGET_SPREADSHEET_ID) bookIds[settings.TARGET_SPREADSHEET_ID] = 'main';
    if (settings.ATTENDANCE_SPREADSHEET_ID) bookIds[settings.ATTENDANCE_SPREADSHEET_ID] = 'attendance';
    return { readSheets: (b, n) => ctx.data.readSheets(b, n), readValues: (b, r) => ctx.data.readValues(b, r), fetchApi, settings, live: await ctx.live.get(), bookIds };
  };
}
