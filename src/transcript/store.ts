/**
 * v0.46.0 — Student Transcript records in Azure SQL (created on first use):
 *   dbo.transcript_setting  Admin / Super Admin settings (Principal name / title / signature image, footer …), one row per key
 *   dbo.transcript_id       ONE stable Transcript ID per student per academic year (APS-TR-<year>-<6 digits>, from an IDENTITY)
 *   dbo.transcript_audit    every VIEW / DOWNLOAD / PRINT / EMAIL_* (who, role, student, transcript ID, recipients, result) — never a token
 * Memory version for tests and fixture runs.
 */
import type * as sqlTypes from 'mssql';

export interface TranscriptAudit { at: string; user: string; role: string; student: string; transcriptId: string; action: string; recipients: string; status: string }
export interface TranscriptStore {
  getSettings(): Promise<Record<string, string>>;
  saveSettings(values: Record<string, string | null>, by: string): Promise<void>;
  transcriptId(studentEmail: string, year: string): Promise<string>;
  addAudit(a: TranscriptAudit): Promise<void>;
  recentAudit(limit: number): Promise<TranscriptAudit[]>;
}

const yearDigits = (year: string) => (/^(\d{4})/.exec(year) || [])[1] || String(new Date().getFullYear());
export const formatTranscriptId = (year: string, n: number) => 'APS-TR-' + yearDigits(year) + '-' + String(n).padStart(6, '0');

export class MemoryTranscriptStore implements TranscriptStore {
  settings: Record<string, string> = {}; ids = new Map<string, number>(); audits: TranscriptAudit[] = []; private next = 1;
  async getSettings() { return { ...this.settings }; }
  async saveSettings(values: Record<string, string | null>) { for (const [k, v] of Object.entries(values)) { if (v === null) delete this.settings[k]; else this.settings[k] = v; } }
  async transcriptId(studentEmail: string, year: string) {
    const k = studentEmail.toLowerCase() + '|' + year;
    if (!this.ids.has(k)) this.ids.set(k, this.next++);
    return formatTranscriptId(year, this.ids.get(k)!);
  }
  async addAudit(a: TranscriptAudit) { this.audits.push(a); }
  async recentAudit(limit: number) { return this.audits.slice(-limit).reverse(); }
}

export class MssqlTranscriptStore implements TranscriptStore {
  private ready: Promise<void> | null = null;
  constructor(private pool: () => Promise<sqlTypes.ConnectionPool>, private sql: typeof sqlTypes = require('mssql')) {}
  private async p(): Promise<sqlTypes.ConnectionPool> {
    const pool = await this.pool();
    if (!this.ready) this.ready = pool.request().query(
      "IF OBJECT_ID(N'dbo.transcript_setting', N'U') IS NULL CREATE TABLE dbo.transcript_setting (k NVARCHAR(60) NOT NULL PRIMARY KEY, v NVARCHAR(MAX) NOT NULL, updated_by NVARCHAR(200) NOT NULL, updated_at DATETIME2(3) NOT NULL);" +
      "IF OBJECT_ID(N'dbo.transcript_id', N'U') IS NULL CREATE TABLE dbo.transcript_id (n INT IDENTITY(1,1) PRIMARY KEY, student NVARCHAR(200) NOT NULL, ay NVARCHAR(20) NOT NULL, created_at DATETIME2(3) NOT NULL, CONSTRAINT UQ_transcript_id UNIQUE (student, ay));" +
      "IF OBJECT_ID(N'dbo.transcript_audit', N'U') IS NULL CREATE TABLE dbo.transcript_audit (id BIGINT IDENTITY PRIMARY KEY, at DATETIME2(3) NOT NULL, usr NVARCHAR(200) NOT NULL, role NVARCHAR(40) NOT NULL, student NVARCHAR(200) NOT NULL, transcript_id NVARCHAR(40) NOT NULL, action NVARCHAR(30) NOT NULL, recipients NVARCHAR(500) NOT NULL, status NVARCHAR(200) NOT NULL);"
    ).then(() => undefined).catch((e) => { this.ready = null; throw e; });
    await this.ready;
    return pool;
  }
  async getSettings() {
    const r = await (await this.p()).request().query('SELECT k, v FROM dbo.transcript_setting;');
    const o: Record<string, string> = {}; for (const x of r.recordset) o[String(x.k)] = String(x.v); return o;
  }
  async saveSettings(values: Record<string, string | null>, by: string) {
    const pool = await this.p();
    for (const [k, v] of Object.entries(values)) {
      const q = pool.request().input('k', this.sql.NVarChar(60), k);
      if (v === null) { await q.query('DELETE FROM dbo.transcript_setting WHERE k = @k;'); continue; }
      await q.input('v', this.sql.NVarChar(this.sql.MAX), v).input('b', this.sql.NVarChar(200), by).input('at', this.sql.DateTime2(3), new Date())
        .query('MERGE dbo.transcript_setting WITH (HOLDLOCK) AS t USING (SELECT @k AS k) AS s ON t.k = s.k WHEN MATCHED THEN UPDATE SET v = @v, updated_by = @b, updated_at = @at WHEN NOT MATCHED THEN INSERT (k, v, updated_by, updated_at) VALUES (@k, @v, @b, @at);');
    }
  }
  async transcriptId(studentEmail: string, year: string) {
    const r = await (await this.p()).request().input('s', this.sql.NVarChar(200), studentEmail.toLowerCase()).input('a', this.sql.NVarChar(20), year).input('at', this.sql.DateTime2(3), new Date())
      .query('IF NOT EXISTS (SELECT 1 FROM dbo.transcript_id WITH (UPDLOCK, HOLDLOCK) WHERE student = @s AND ay = @a) INSERT INTO dbo.transcript_id (student, ay, created_at) VALUES (@s, @a, @at); SELECT n FROM dbo.transcript_id WHERE student = @s AND ay = @a;');
    return formatTranscriptId(year, Number(r.recordset[0].n));
  }
  async addAudit(a: TranscriptAudit) {
    await (await this.p()).request().input('at', this.sql.DateTime2(3), new Date(a.at)).input('u', this.sql.NVarChar(200), a.user).input('r', this.sql.NVarChar(40), a.role.slice(0, 40))
      .input('s', this.sql.NVarChar(200), a.student).input('t', this.sql.NVarChar(40), a.transcriptId).input('ac', this.sql.NVarChar(30), a.action).input('rc', this.sql.NVarChar(500), a.recipients.slice(0, 500)).input('st', this.sql.NVarChar(200), a.status.slice(0, 200))
      .query('INSERT INTO dbo.transcript_audit (at, usr, role, student, transcript_id, action, recipients, status) VALUES (@at, @u, @r, @s, @t, @ac, @rc, @st);');
  }
  async recentAudit(limit: number) {
    const r = await (await this.p()).request().input('n', this.sql.Int, Math.min(500, limit)).query('SELECT TOP (@n) at, usr, role, student, transcript_id, action, recipients, status FROM dbo.transcript_audit ORDER BY id DESC;');
    return r.recordset.map((x: any) => ({ at: new Date(x.at).toISOString(), user: x.usr, role: x.role, student: x.student, transcriptId: x.transcript_id, action: x.action, recipients: x.recipients, status: x.status }));
  }
}
