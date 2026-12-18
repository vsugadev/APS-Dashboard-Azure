/**
 * v0.65.0 Contact & Emergency Information — records (Azure SQL; in memory for tests / local runs).
 *   dbo.contact_profile      one row per APS e-mail (the profile as JSON + status columns for the progress view)
 *   dbo.contact_consent_log  append-only WhatsApp Opt In / Opt Out history (wording version, source, time)
 *   dbo.contact_otp          the personal e-mail code: salted hash only, expiry, tries, sends (deleted when used)
 *   dbo.contact_audit        who changed which section, values MASKED
 */
import type * as sqlTypes from 'mssql';

export interface ContactRow { email: string; status: string; data: string; updatedAt: string; updatedBy: string }
export interface ConsentRow { at: string; email: string; channel: string; choice: string; version: string; source: string }
export interface OtpRow { email: string; target: string; salt: string; hash: string; expiresAt: number; tries: number; lastSentAt: number; day: string; sendsToday: number }
export interface AuditRow { at: string; email: string; event: string; section: string; detail: string; by: string; byRole: string }

export interface ContactStore {
  get(email: string): Promise<ContactRow | null>;
  save(r: ContactRow): Promise<void>;
  statuses(): Promise<{ email: string; status: string; updatedAt: string }[]>;
  addConsent(c: ConsentRow): Promise<void>;
  consents(email: string): Promise<ConsentRow[]>;
  getOtp(email: string): Promise<OtpRow | null>;
  saveOtp(o: OtpRow): Promise<void>;
  deleteOtp(email: string): Promise<void>;
  audit(a: AuditRow): Promise<void>;
  audits(email: string | null, limit: number): Promise<AuditRow[]>;
}

export class MemoryContactStore implements ContactStore {
  rows = new Map<string, ContactRow>(); consent: ConsentRow[] = []; otp = new Map<string, OtpRow>(); log: AuditRow[] = [];
  async get(e: string) { const r = this.rows.get(e); return r ? { ...r } : null; }
  async save(r: ContactRow) { this.rows.set(r.email, { ...r }); }
  async statuses() { return [...this.rows.values()].map((r) => ({ email: r.email, status: r.status, updatedAt: r.updatedAt })); }
  async addConsent(c: ConsentRow) { this.consent.push({ ...c }); }
  async consents(e: string) { return this.consent.filter((c) => c.email === e).map((c) => ({ ...c })).reverse(); }
  async getOtp(e: string) { const o = this.otp.get(e); return o ? { ...o } : null; }
  async saveOtp(o: OtpRow) { this.otp.set(o.email, { ...o }); }
  async deleteOtp(e: string) { this.otp.delete(e); }
  async audit(a: AuditRow) { this.log.push({ ...a }); }
  async audits(e: string | null, n: number) { return this.log.filter((a) => !e || a.email === e).slice(-n).reverse().map((a) => ({ ...a })); }
}

const cut = (v: unknown, n: number) => String(v === undefined || v === null ? '' : v).slice(0, n);
export class MssqlContactStore implements ContactStore {
  private ready: Promise<void> | null = null;
  constructor(private pool: () => Promise<sqlTypes.ConnectionPool>, private sql: typeof sqlTypes = require('mssql')) {}
  private async p(): Promise<sqlTypes.ConnectionPool> {
    const pool = await this.pool();
    if (!this.ready) this.ready = pool.request().query(
      "IF OBJECT_ID(N'dbo.contact_profile', N'U') IS NULL CREATE TABLE dbo.contact_profile (email NVARCHAR(200) NOT NULL PRIMARY KEY, status NVARCHAR(30) NOT NULL, data NVARCHAR(MAX) NOT NULL, updated_at NVARCHAR(40) NOT NULL, updated_by NVARCHAR(200) NOT NULL);" +
      "IF OBJECT_ID(N'dbo.contact_consent_log', N'U') IS NULL CREATE TABLE dbo.contact_consent_log (id BIGINT IDENTITY PRIMARY KEY, at NVARCHAR(40) NOT NULL, email NVARCHAR(200) NOT NULL, channel NVARCHAR(20) NOT NULL, choice NVARCHAR(20) NOT NULL, version NVARCHAR(40) NOT NULL, source NVARCHAR(60) NOT NULL, INDEX IX_contact_consent_email (email));" +
      "IF OBJECT_ID(N'dbo.contact_otp', N'U') IS NULL CREATE TABLE dbo.contact_otp (email NVARCHAR(200) NOT NULL PRIMARY KEY, target NVARCHAR(200) NOT NULL, salt NVARCHAR(64) NOT NULL, hash NVARCHAR(128) NOT NULL, expires_at BIGINT NOT NULL, tries INT NOT NULL, last_sent_at BIGINT NOT NULL, day NVARCHAR(10) NOT NULL, sends_today INT NOT NULL);" +
      "IF OBJECT_ID(N'dbo.contact_audit', N'U') IS NULL CREATE TABLE dbo.contact_audit (id BIGINT IDENTITY PRIMARY KEY, at NVARCHAR(40) NOT NULL, email NVARCHAR(200) NOT NULL, event NVARCHAR(40) NOT NULL, section NVARCHAR(40) NOT NULL, detail NVARCHAR(400) NOT NULL, by_email NVARCHAR(200) NOT NULL, by_role NVARCHAR(40) NOT NULL, INDEX IX_contact_audit_email (email));"
    ).then(() => undefined).catch((e) => { this.ready = null; throw e; });
    await this.ready; return pool;
  }
  async get(e: string) {
    const r = await (await this.p()).request().input('e', this.sql.NVarChar(200), e).query('SELECT email, status, data, updated_at AS updatedAt, updated_by AS updatedBy FROM dbo.contact_profile WHERE email = @e');
    return (r.recordset[0] as ContactRow) || null;
  }
  async save(x: ContactRow) {
    const S = this.sql.NVarChar;
    await (await this.p()).request().input('e', S(200), cut(x.email, 200)).input('s', S(30), cut(x.status, 30)).input('d', this.sql.NVarChar(this.sql.MAX), x.data).input('u', S(40), cut(x.updatedAt, 40)).input('b', S(200), cut(x.updatedBy, 200))
      .query(`MERGE dbo.contact_profile WITH (HOLDLOCK) AS t USING (SELECT @e AS email) AS s ON t.email = s.email
        WHEN MATCHED THEN UPDATE SET status = @s, data = @d, updated_at = @u, updated_by = @b
        WHEN NOT MATCHED THEN INSERT (email, status, data, updated_at, updated_by) VALUES (@e, @s, @d, @u, @b);`);
  }
  async statuses() { const r = await (await this.p()).request().query('SELECT email, status, updated_at AS updatedAt FROM dbo.contact_profile'); return r.recordset as { email: string; status: string; updatedAt: string }[]; }
  async addConsent(c: ConsentRow) {
    const S = this.sql.NVarChar;
    await (await this.p()).request().input('a', S(40), cut(c.at, 40)).input('e', S(200), cut(c.email, 200)).input('c', S(20), cut(c.channel, 20)).input('ch', S(20), cut(c.choice, 20)).input('v', S(40), cut(c.version, 40)).input('s', S(60), cut(c.source, 60))
      .query('INSERT INTO dbo.contact_consent_log (at, email, channel, choice, version, source) VALUES (@a, @e, @c, @ch, @v, @s)');
  }
  async consents(e: string) { const r = await (await this.p()).request().input('e', this.sql.NVarChar(200), e).query('SELECT TOP 50 at, email, channel, choice, version, source FROM dbo.contact_consent_log WHERE email = @e ORDER BY id DESC'); return r.recordset as ConsentRow[]; }
  async getOtp(e: string) {
    const r = await (await this.p()).request().input('e', this.sql.NVarChar(200), e).query('SELECT email, target, salt, hash, expires_at AS expiresAt, tries, last_sent_at AS lastSentAt, day, sends_today AS sendsToday FROM dbo.contact_otp WHERE email = @e');
    const x = r.recordset[0]; return x ? { ...x, expiresAt: Number(x.expiresAt), tries: Number(x.tries), lastSentAt: Number(x.lastSentAt), sendsToday: Number(x.sendsToday) } as OtpRow : null;
  }
  async saveOtp(o: OtpRow) {
    const S = this.sql.NVarChar, B = this.sql.BigInt, I = this.sql.Int;
    await (await this.p()).request().input('e', S(200), o.email).input('t', S(200), cut(o.target, 200)).input('sa', S(64), o.salt).input('h', S(128), o.hash).input('x', B, o.expiresAt).input('tr', I, o.tries).input('l', B, o.lastSentAt).input('d', S(10), o.day).input('n', I, o.sendsToday)
      .query(`MERGE dbo.contact_otp WITH (HOLDLOCK) AS t USING (SELECT @e AS email) AS s ON t.email = s.email
        WHEN MATCHED THEN UPDATE SET target = @t, salt = @sa, hash = @h, expires_at = @x, tries = @tr, last_sent_at = @l, day = @d, sends_today = @n
        WHEN NOT MATCHED THEN INSERT (email, target, salt, hash, expires_at, tries, last_sent_at, day, sends_today) VALUES (@e, @t, @sa, @h, @x, @tr, @l, @d, @n);`);
  }
  async deleteOtp(e: string) { await (await this.p()).request().input('e', this.sql.NVarChar(200), e).query('DELETE FROM dbo.contact_otp WHERE email = @e'); }
  async audit(a: AuditRow) {
    const S = this.sql.NVarChar;
    await (await this.p()).request().input('a', S(40), cut(a.at, 40)).input('e', S(200), cut(a.email, 200)).input('ev', S(40), cut(a.event, 40)).input('s', S(40), cut(a.section, 40)).input('d', S(400), cut(a.detail, 400)).input('b', S(200), cut(a.by, 200)).input('r', S(40), cut(a.byRole, 40))
      .query('INSERT INTO dbo.contact_audit (at, email, event, section, detail, by_email, by_role) VALUES (@a, @e, @ev, @s, @d, @b, @r)');
  }
  async audits(e: string | null, n: number) {
    const q = (await this.p()).request().input('n', this.sql.Int, Math.min(500, n));
    if (e) q.input('e', this.sql.NVarChar(200), e);
    const r = await q.query(`SELECT TOP (@n) at, email, event, section, detail, by_email AS [by], by_role AS byRole FROM dbo.contact_audit${e ? ' WHERE email = @e' : ''} ORDER BY id DESC`);
    return r.recordset as AuditRow[];
  }
}
