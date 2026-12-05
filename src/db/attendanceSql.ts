/**
 * v0.40.0 — Attendance in Azure SQL, step 1 of "Attendance owned by Azure SQL" (implementation plan):
 *   every attendance WEEK SHEET (AWKnnATT in the attendance spreadsheet, Week 1 = 2026-09-11 onward) is imported into
 *   dbo.attendance_record — one row per class, date, person and role, the same key Code.gs uses (attRecordKey_) — and every
 *   week is CHECKED: the sheet's rows against the SQL rows (missing / different / extra).
 *
 * In this step the Google sheet is still the source of truth (Apps Script writes it). Each run, per week:
 *   read the sheet → compare with SQL → write only the differences (new rows, changed rows, rows no longer in the sheet) →
 *   read SQL back → MATCH only when every row is identical. The result per week is kept in dbo.attendance_week_check for
 *   the Admin panel (Attendance → "Attendance in Azure SQL"). A week sheet that disappeared is reported (NO_SHEET), never
 *   deleted from SQL. Nothing is ever written to Google.
 *
 * Runs every ATT_SQL_MINUTES (default 15, 0 = off; needs Azure SQL and ATTENDANCE_SPREADSHEET_ID), once at a time; an Admin
 * can start a run from the panel ("Check now").
 */
import { createHash } from 'crypto';
import type { DataSource } from '../data/types';

export const AWK_RE = /^AWK(\d{2,3})ATT$/;
const COLS = { date: 'Attendance Date', course: 'Course ID', email: 'Email', role: 'Role' };
const FALLBACK = { date: 0, course: 1, email: 12, role: 13 }; // Code.gs ATTENDANCE_COL_

export interface AttRow { key: string; week: string; courseId: string; date: string; email: string; role: string; cells: string[]; hash: string }
export interface WeekCheck {
  week: string; weekNo: number; checkedAt: string; status: 'MATCH' | 'MISMATCH' | 'NO_SHEET' | 'ERROR';
  sheetRows: number; sqlRows: number; added: number; changed: number; removed: number; missing: number; different: number; extra: number;
  duplicates: number; skipped: number; sample: string[]; error?: string;
}
export interface AttRun { at: string; ms: number; ok: boolean; weeks: number; matched: number; rows: number; written: number; error?: string }

/** One cell as text (stable across reads). */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v === true) return 'TRUE'; if (v === false) return 'FALSE';
  if (v instanceof Date) return v.toISOString();
  return String(v);
}
/** "Attendance Date" as yyyy-MM-dd whether the sheet gives text, an ISO time or a serial number. */
export function dateKey(v: unknown): string {
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 86_400_000)); return d.toISOString().slice(0, 10); }
  const s = cellText(v).trim();
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return m ? m[1] : s;
}
export const recordKey = (courseId: string, date: string, email: string, role: string) => courseId + '|' + date + '|' + email.trim().toLowerCase() + '|' + role;
const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');

/** The records of one week sheet. Duplicate keys: the first row wins (as Code.gs attReadSheetRecords_ / upsert do). */
export function parseWeekGrid(week: string, values: unknown[][]): { rows: AttRow[]; duplicates: number; skipped: number } {
  const head = (values[0] || []).map((h) => cellText(h).trim());
  const at = (name: string, fb: number) => { const i = head.indexOf(name); return i > -1 ? i : fb; };
  const ci = { date: at(COLS.date, FALLBACK.date), course: at(COLS.course, FALLBACK.course), email: at(COLS.email, FALLBACK.email), role: at(COLS.role, FALLBACK.role) };
  const seen = new Set<string>(); const rows: AttRow[] = []; let duplicates = 0, skipped = 0;
  for (let r = 1; r < values.length; r++) {
    const row = values[r] || [];
    const courseId = cellText(row[ci.course]).trim(), email = cellText(row[ci.email]).trim(), role = cellText(row[ci.role]).trim();
    if (!courseId && !email) continue; // empty row
    const date = dateKey(row[ci.date]);
    if (!courseId || !email || !role || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { skipped++; continue; }
    const key = recordKey(courseId, date, email, role);
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key);
    const cells = row.map((c, i) => (i === ci.date ? date : cellText(c)));
    while (cells.length && cells[cells.length - 1] === '') cells.pop();
    rows.push({ key, week, courseId, date, email: email.toLowerCase(), role, cells, hash: sha1(JSON.stringify(cells)) });
  }
  return { rows, duplicates, skipped };
}

export interface AttStore {
  ensure(): Promise<void>;
  /** key → hash of the rows stored for a week */
  weekHashes(week: string): Promise<Map<string, string>>;
  /** writes upserts and deletes for one week in one transaction */
  apply(week: string, upserts: AttRow[], deletes: string[]): Promise<void>;
  saveCheck(c: WeekCheck): Promise<void>;
  checks(): Promise<WeekCheck[]>;
  /** weeks that have rows in SQL */
  weeks(): Promise<string[]>;
}

/** In-memory store (tests, and a fallback that is never used in production). */
export class MemoryAttStore implements AttStore {
  rows = new Map<string, AttRow>(); saved = new Map<string, WeekCheck>(); failNext = '';
  async ensure() {}
  async weekHashes(week: string) { const m = new Map<string, string>(); for (const r of this.rows.values()) if (r.week === week) m.set(r.key, r.hash); return m; }
  async apply(week: string, upserts: AttRow[], deletes: string[]) {
    if (this.failNext) { const e = this.failNext; this.failNext = ''; throw new Error(e); }
    for (const k of deletes) { const r = this.rows.get(k); if (r && r.week === week) this.rows.delete(k); }
    for (const r of upserts) this.rows.set(r.key, r);
  }
  async saveCheck(c: WeekCheck) { this.saved.set(c.week, c); }
  async checks() { return Array.from(this.saved.values()); }
  async weeks() { return Array.from(new Set(Array.from(this.rows.values()).map((r) => r.week))); }
}

/** Azure SQL store: dbo.attendance_record + dbo.attendance_week_check (created on first use). */
export class MssqlAttStore implements AttStore {
  private ready: Promise<void> | null = null;
  constructor(private pool: () => Promise<any>) {}
  ensure(): Promise<void> {
    if (!this.ready) {
      // one statement per batch: a table and its indexes are never compiled in the same batch
      const steps = [
        "IF OBJECT_ID(N'dbo.attendance_record', N'U') IS NULL CREATE TABLE dbo.attendance_record (rec_key NVARCHAR(400) NOT NULL PRIMARY KEY, " +
          "week_sheet NVARCHAR(16) NOT NULL, course_id NVARCHAR(40) NOT NULL, att_date CHAR(10) NOT NULL, email NVARCHAR(254) NOT NULL, role NVARCHAR(20) NOT NULL, " +
          "cells NVARCHAR(MAX) NOT NULL, row_hash CHAR(40) NOT NULL, updated_at DATETIME2(3) NOT NULL);",
        "IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_attendance_record_week') CREATE INDEX ix_attendance_record_week ON dbo.attendance_record (week_sheet);",
        "IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_attendance_record_course_date') CREATE INDEX ix_attendance_record_course_date ON dbo.attendance_record (course_id, att_date);",
        "IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_attendance_record_email') CREATE INDEX ix_attendance_record_email ON dbo.attendance_record (email);",
        "IF OBJECT_ID(N'dbo.attendance_week_check', N'U') IS NULL CREATE TABLE dbo.attendance_week_check (week_sheet NVARCHAR(16) NOT NULL PRIMARY KEY, " +
          "checked_at DATETIME2(3) NOT NULL, status NVARCHAR(12) NOT NULL, detail NVARCHAR(MAX) NOT NULL);",
      ];
      this.ready = this.pool().then(async (p) => { for (const q of steps) await p.request().query(q); });
      this.ready.catch(() => { this.ready = null; });
    }
    return this.ready;
  }
  async weekHashes(week: string): Promise<Map<string, string>> {
    await this.ensure(); const sql = require('mssql');
    const r = await (await this.pool()).request().input('w', sql.NVarChar(16), week).query('SELECT rec_key, row_hash FROM dbo.attendance_record WHERE week_sheet = @w;');
    const m = new Map<string, string>(); for (const x of r.recordset) m.set(x.rec_key, x.row_hash); return m;
  }
  async apply(week: string, upserts: AttRow[], deletes: string[]): Promise<void> {
    await this.ensure(); const sql = require('mssql');
    const p = await this.pool(); const tx = new sql.Transaction(p);
    await tx.begin();
    try {
      const gone = deletes.concat(upserts.map((u) => u.key));
      for (let i = 0; i < gone.length; i += 500) {
        const part = gone.slice(i, i + 500), rq = new sql.Request(tx).input('w', sql.NVarChar(16), week);
        part.forEach((k, j) => rq.input('k' + j, sql.NVarChar(400), k));
        await rq.query('DELETE FROM dbo.attendance_record WHERE week_sheet = @w AND rec_key IN (' + part.map((_k, j) => '@k' + j).join(',') + ');');
      }
      for (let i = 0; i < upserts.length; i += 200) {
        const part = upserts.slice(i, i + 200), rq = new sql.Request(tx);
        const vals = part.map((u, j) => {
          rq.input('k' + j, sql.NVarChar(400), u.key).input('w' + j, sql.NVarChar(16), u.week).input('c' + j, sql.NVarChar(40), u.courseId)
            .input('d' + j, sql.Char(10), u.date).input('e' + j, sql.NVarChar(254), u.email).input('r' + j, sql.NVarChar(20), u.role)
            .input('x' + j, sql.NVarChar(sql.MAX), JSON.stringify(u.cells)).input('h' + j, sql.Char(40), u.hash);
          return '(@k' + j + ',@w' + j + ',@c' + j + ',@d' + j + ',@e' + j + ',@r' + j + ',@x' + j + ',@h' + j + ',SYSUTCDATETIME())';
        });
        await rq.query('INSERT INTO dbo.attendance_record (rec_key, week_sheet, course_id, att_date, email, role, cells, row_hash, updated_at) VALUES ' + vals.join(',') + ';');
      }
      await tx.commit();
    } catch (e) { try { await tx.rollback(); } catch { /* already rolled back */ } throw e; }
  }
  async saveCheck(c: WeekCheck): Promise<void> {
    await this.ensure(); const sql = require('mssql');
    await (await this.pool()).request().input('w', sql.NVarChar(16), c.week).input('s', sql.NVarChar(12), c.status).input('d', sql.NVarChar(sql.MAX), JSON.stringify(c))
      .query('MERGE dbo.attendance_week_check AS t USING (SELECT @w AS week_sheet) AS s ON t.week_sheet = s.week_sheet ' +
        'WHEN MATCHED THEN UPDATE SET checked_at = SYSUTCDATETIME(), status = @s, detail = @d WHEN NOT MATCHED THEN INSERT (week_sheet, checked_at, status, detail) VALUES (@w, SYSUTCDATETIME(), @s, @d);');
  }
  async checks(): Promise<WeekCheck[]> {
    await this.ensure();
    const r = await (await this.pool()).request().query('SELECT detail FROM dbo.attendance_week_check;');
    const out: WeekCheck[] = []; for (const x of r.recordset) { try { out.push(JSON.parse(x.detail)); } catch { /* skip */ } } return out;
  }
  async weeks(): Promise<string[]> {
    await this.ensure();
    const r = await (await this.pool()).request().query('SELECT DISTINCT week_sheet FROM dbo.attendance_record;');
    return r.recordset.map((x: any) => String(x.week_sheet));
  }
}

const weekNo = (w: string) => { const m = AWK_RE.exec(w); return m ? Number(m[1]) : 0; };

/** Import + check of every week sheet. One run at a time. */
export class AttendanceSql {
  running = false; lastRun: AttRun | null = null; private timer: NodeJS.Timeout | null = null;
  constructor(private source: DataSource, public store: AttStore, private log: (m: string) => void = console.log, private now: () => number = Date.now) {}

  /** Imports and checks one week (sheet = source of truth). */
  async syncWeek(week: string, values: unknown[][] | null): Promise<WeekCheck> {
    const base: WeekCheck = { week, weekNo: weekNo(week), checkedAt: new Date(this.now()).toISOString(), status: 'MATCH', sheetRows: 0, sqlRows: 0, added: 0, changed: 0, removed: 0, missing: 0, different: 0, extra: 0, duplicates: 0, skipped: 0, sample: [] };
    try {
      if (!values) { const h = await this.store.weekHashes(week); return { ...base, status: 'NO_SHEET', sqlRows: h.size }; }
      const p = parseWeekGrid(week, values);
      const before = await this.store.weekHashes(week);
      const upserts = p.rows.filter((r) => before.get(r.key) !== r.hash);
      const want = new Set(p.rows.map((r) => r.key));
      const deletes = Array.from(before.keys()).filter((k) => !want.has(k));
      const added = upserts.filter((r) => !before.has(r.key)).length;
      if (upserts.length || deletes.length) await this.store.apply(week, upserts, deletes);
      // read back and compare every row
      const after = await this.store.weekHashes(week);
      const missing: string[] = [], different: string[] = [];
      for (const r of p.rows) { const h = after.get(r.key); if (!h) missing.push(r.key); else if (h !== r.hash) different.push(r.key); }
      const extra = Array.from(after.keys()).filter((k) => !want.has(k));
      const ok = !missing.length && !different.length && !extra.length;
      return { ...base, status: ok ? 'MATCH' : 'MISMATCH', sheetRows: p.rows.length, sqlRows: after.size, added, changed: upserts.length - added, removed: deletes.length,
        missing: missing.length, different: different.length, extra: extra.length, duplicates: p.duplicates, skipped: p.skipped,
        sample: missing.concat(different, extra).slice(0, 5).map((k) => k.replace(/\|[^|]*@[^|]*\|/, '|…|')) }; // no e-mail addresses in the sample
    } catch (e) {
      return { ...base, status: 'ERROR', error: String((e as Error).message || e).slice(0, 300) };
    }
  }

  /** Reads every AWKnnATT sheet (5 at a time) and imports + checks it. Returns null when a run is already going. */
  async runOnce(): Promise<AttRun | null> {
    if (this.running) return null;
    this.running = true;
    const t0 = this.now();
    const run: AttRun = { at: new Date(t0).toISOString(), ms: 0, ok: false, weeks: 0, matched: 0, rows: 0, written: 0 };
    try {
      await this.store.ensure();
      const titles = (await this.source.readSheets('attendance', [])).titles || [];
      const weeks = titles.filter((n) => AWK_RE.test(n)).sort((a, b) => weekNo(a) - weekNo(b));
      const inSql = await this.store.weeks();
      for (let i = 0; i < weeks.length; i += 5) {
        const part = weeks.slice(i, i + 5);
        const snap = await this.source.readSheets('attendance', part);
        for (const w of part) {
          const g = snap.sheets[w];
          const c = await this.syncWeek(w, g ? g.values : null);
          await this.store.saveCheck(c);
          run.weeks++; if (c.status === 'MATCH') run.matched++; run.rows += c.sheetRows; run.written += c.added + c.changed + c.removed;
          await new Promise((r) => setImmediate(r));
        }
      }
      for (const w of inSql.filter((x) => weeks.indexOf(x) < 0)) { const c = await this.syncWeek(w, null); await this.store.saveCheck(c); run.weeks++; }
      run.ok = run.matched === weeks.length;
      if (!run.ok) run.error = (weeks.length - run.matched) + ' week(s) do not match';
    } catch (e) {
      run.error = String((e as Error).message || e).slice(0, 300);
    } finally {
      run.ms = this.now() - t0; this.running = false; this.lastRun = run;
    }
    this.log('[AttendanceSQL] ' + run.matched + ' of ' + run.weeks + ' week(s) match, ' + run.rows + ' row(s), ' + run.written + ' written, ' + Math.round(run.ms / 1000) + ' s' + (run.error ? ' — ' + run.error : ''));
    return run;
  }

  /** Background schedule: first run 2 minutes after start, then every `everyMs`. */
  start(everyMs: number): void {
    const t1 = setTimeout(() => void this.runOnce(), 120_000); (t1 as any).unref?.();
    this.timer = setInterval(() => void this.runOnce(), everyMs); (this.timer as any).unref?.();
  }

  /** What the Admin panel shows. */
  async status(): Promise<{ running: boolean; lastRun: AttRun | null; weeks: WeekCheck[]; totals: { weeks: number; matched: number; sheetRows: number; sqlRows: number } }> {
    const weeks = (await this.store.checks()).sort((a, b) => a.weekNo - b.weekNo || a.week.localeCompare(b.week));
    const totals = { weeks: weeks.length, matched: weeks.filter((w) => w.status === 'MATCH').length, sheetRows: weeks.reduce((n, w) => n + w.sheetRows, 0), sqlRows: weeks.reduce((n, w) => n + w.sqlRows, 0) };
    return { running: this.running, lastRun: this.lastRun, weeks, totals };
  }
}
