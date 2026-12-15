/**
 * v0.58.0 — Google Workspace User Management records in Azure SQL (tables created on first use):
 *   dbo.workspace_snapshot  the last Google user list read (one row, JSON) — the page reads this, not Google, on every click
 *   dbo.workspace_reminder  every reminder e-mail (who, to which personal address, when, result) — the cooldown is checked here
 *   dbo.workspace_audit     append-only: SYNC / VIEW_USER / REMINDER / SUSPEND / RESTORE / EXPORT / DENIED (never a token)
 *   dbo.workspace_contact   personal e-mail found for an account (Zoho, then Google recovery e-mail), kept 7 days
 * Memory version for tests and fixture runs.
 */
import type * as sqlTypes from 'mssql';

export interface WsUser {
  email: string; name: string; domain: string; suspended: boolean; suspensionReason: string; archived: boolean; isAdmin: boolean;
  created: string; lastLogin: string; orgUnit: string; recoveryEmail: string;
}
export interface WsSnapshot { at: string; users: WsUser[] }
export interface WsReminder { at: string; email: string; to: string; source: string; by: string; kind: string; status: string }
export interface WsAudit {
  at: string; admin: string; role: string; action: string; target: string; orgUnit: string; prevStatus: string; newStatus: string;
  reason: string; result: string; error: string; source: string; correlationId: string;
}
export interface WsContact { email: string; personal: string; source: string; at: string }
export interface WsAuditFilter { action?: string; admin?: string; target?: string; from?: string; to?: string; limit?: number }

export interface WorkspaceStore {
  getSnapshot(): Promise<WsSnapshot | null>;
  saveSnapshot(s: WsSnapshot): Promise<void>;
  addReminder(r: WsReminder): Promise<void>;
  lastReminders(): Promise<Map<string, string>>;           // email → last SENT sign-in reminder time (ISO); 'email|RECOVERY' → last recovery e-mail reminder (v0.58.1)
  reminders(email: string, limit: number): Promise<WsReminder[]>;
  addAudit(a: WsAudit): Promise<void>;
  audit(f: WsAuditFilter): Promise<WsAudit[]>;
  getContact(email: string): Promise<WsContact | null>;
  saveContact(c: WsContact): Promise<void>;
}

const cut = (v: unknown, n: number) => String(v === undefined || v === null ? '' : v).slice(0, n);
export function auditMatches(a: WsAudit, f: WsAuditFilter): boolean {
  if (f.action && a.action !== f.action) return false;
  if (f.admin && a.admin.indexOf(f.admin.toLowerCase()) < 0) return false;
  if (f.target && a.target.indexOf(f.target.toLowerCase()) < 0) return false;
  if (f.from && a.at < f.from) return false;
  if (f.to && a.at > f.to) return false;
  return true;
}

export class MemoryWorkspaceStore implements WorkspaceStore {
  snap: WsSnapshot | null = null; reminderRows: WsReminder[] = []; audits: WsAudit[] = []; contacts = new Map<string, WsContact>();
  async getSnapshot() { return this.snap ? { at: this.snap.at, users: this.snap.users.map((u) => ({ ...u })) } : null; }
  async saveSnapshot(s: WsSnapshot) { this.snap = { at: s.at, users: s.users.map((u) => ({ ...u })) }; }
  async addReminder(r: WsReminder) { this.reminderRows.push({ ...r }); }
  async lastReminders() { const m = new Map<string, string>(); for (const r of this.reminderRows) { const k = r.kind === 'RECOVERY' ? r.email + '|RECOVERY' : r.email; if (/^SENT/.test(r.status) && (!m.has(k) || m.get(k)! < r.at)) m.set(k, r.at); } return m; }
  async reminders(email: string, limit: number) { return this.reminderRows.filter((r) => r.email === email).slice(-limit).reverse(); }
  async addAudit(a: WsAudit) { this.audits.push({ ...a }); }
  async audit(f: WsAuditFilter) { return this.audits.filter((a) => auditMatches(a, f)).slice(-(f.limit || 200)).reverse(); }
  async getContact(email: string) { return this.contacts.get(email) || null; }
  async saveContact(c: WsContact) { this.contacts.set(c.email, { ...c }); }
}

export class MssqlWorkspaceStore implements WorkspaceStore {
  private ready: Promise<void> | null = null;
  constructor(private pool: () => Promise<sqlTypes.ConnectionPool>, private sql: typeof sqlTypes = require('mssql')) {}
  private async p(): Promise<sqlTypes.ConnectionPool> {
    const pool = await this.pool();
    if (!this.ready) this.ready = pool.request().query(
      "IF OBJECT_ID(N'dbo.workspace_snapshot', N'U') IS NULL CREATE TABLE dbo.workspace_snapshot (id INT NOT NULL PRIMARY KEY, at DATETIME2(3) NOT NULL, users NVARCHAR(MAX) NOT NULL);" +
      "IF OBJECT_ID(N'dbo.workspace_reminder', N'U') IS NULL CREATE TABLE dbo.workspace_reminder (id BIGINT IDENTITY PRIMARY KEY, at DATETIME2(3) NOT NULL, email NVARCHAR(200) NOT NULL, sent_to NVARCHAR(200) NOT NULL, source NVARCHAR(20) NOT NULL, by_admin NVARCHAR(200) NOT NULL, kind NVARCHAR(20) NOT NULL, status NVARCHAR(200) NOT NULL, INDEX IX_workspace_reminder_email (email));" +
      "IF OBJECT_ID(N'dbo.workspace_audit', N'U') IS NULL CREATE TABLE dbo.workspace_audit (id BIGINT IDENTITY PRIMARY KEY, at DATETIME2(3) NOT NULL, admin NVARCHAR(200) NOT NULL, role NVARCHAR(40) NOT NULL, action NVARCHAR(20) NOT NULL, target NVARCHAR(200) NOT NULL, org_unit NVARCHAR(200) NOT NULL, prev_status NVARCHAR(40) NOT NULL, new_status NVARCHAR(40) NOT NULL, reason NVARCHAR(400) NOT NULL, result NVARCHAR(20) NOT NULL, error NVARCHAR(300) NOT NULL, source NVARCHAR(40) NOT NULL, correlation_id NVARCHAR(40) NOT NULL);" +
      "IF OBJECT_ID(N'dbo.workspace_contact', N'U') IS NULL CREATE TABLE dbo.workspace_contact (email NVARCHAR(200) NOT NULL PRIMARY KEY, personal NVARCHAR(200) NOT NULL, source NVARCHAR(20) NOT NULL, at DATETIME2(3) NOT NULL);"
    ).then(() => undefined).catch((e) => { this.ready = null; throw e; });
    await this.ready;
    return pool;
  }
  async getSnapshot() {
    const r = await (await this.p()).request().query('SELECT at, users FROM dbo.workspace_snapshot WHERE id = 1;');
    if (!r.recordset.length) return null;
    try { return { at: new Date(r.recordset[0].at).toISOString(), users: JSON.parse(String(r.recordset[0].users)) as WsUser[] }; } catch { return null; }
  }
  async saveSnapshot(s: WsSnapshot) {
    await (await this.p()).request().input('at', this.sql.DateTime2(3), new Date(s.at)).input('u', this.sql.NVarChar(this.sql.MAX), JSON.stringify(s.users))
      .query('MERGE dbo.workspace_snapshot WITH (HOLDLOCK) AS t USING (SELECT 1 AS id) AS s ON t.id = s.id WHEN MATCHED THEN UPDATE SET at = @at, users = @u WHEN NOT MATCHED THEN INSERT (id, at, users) VALUES (1, @at, @u);');
  }
  async addReminder(x: WsReminder) {
    await (await this.p()).request().input('at', this.sql.DateTime2(3), new Date(x.at)).input('e', this.sql.NVarChar(200), cut(x.email, 200)).input('t', this.sql.NVarChar(200), cut(x.to, 200))
      .input('s', this.sql.NVarChar(20), cut(x.source, 20)).input('b', this.sql.NVarChar(200), cut(x.by, 200)).input('k', this.sql.NVarChar(20), cut(x.kind, 20)).input('st', this.sql.NVarChar(200), cut(x.status, 200))
      .query('INSERT INTO dbo.workspace_reminder (at, email, sent_to, source, by_admin, kind, status) VALUES (@at, @e, @t, @s, @b, @k, @st);');
  }
  async lastReminders() {
    const r = await (await this.p()).request().query("SELECT email, CASE WHEN kind = 'RECOVERY' THEN 1 ELSE 0 END AS rec, MAX(at) AS at FROM dbo.workspace_reminder WHERE status LIKE 'SENT%' GROUP BY email, CASE WHEN kind = 'RECOVERY' THEN 1 ELSE 0 END;");
    const m = new Map<string, string>(); for (const x of r.recordset) m.set(String(x.email) + (Number(x.rec) ? '|RECOVERY' : ''), new Date(x.at).toISOString()); return m;
  }
  async reminders(email: string, limit: number) {
    const r = await (await this.p()).request().input('e', this.sql.NVarChar(200), email).input('n', this.sql.Int, Math.min(100, limit))
      .query('SELECT TOP (@n) at, email, sent_to, source, by_admin, kind, status FROM dbo.workspace_reminder WHERE email = @e ORDER BY id DESC;');
    return r.recordset.map((x: any) => ({ at: new Date(x.at).toISOString(), email: x.email, to: x.sent_to, source: x.source, by: x.by_admin, kind: x.kind, status: x.status }));
  }
  async addAudit(a: WsAudit) {
    const q = (await this.p()).request();
    q.input('at', this.sql.DateTime2(3), new Date(a.at)).input('ad', this.sql.NVarChar(200), cut(a.admin, 200)).input('r', this.sql.NVarChar(40), cut(a.role, 40)).input('ac', this.sql.NVarChar(20), cut(a.action, 20))
      .input('t', this.sql.NVarChar(200), cut(a.target, 200)).input('o', this.sql.NVarChar(200), cut(a.orgUnit, 200)).input('ps', this.sql.NVarChar(40), cut(a.prevStatus, 40)).input('ns', this.sql.NVarChar(40), cut(a.newStatus, 40))
      .input('re', this.sql.NVarChar(400), cut(a.reason, 400)).input('rs', this.sql.NVarChar(20), cut(a.result, 20)).input('er', this.sql.NVarChar(300), cut(a.error, 300)).input('s', this.sql.NVarChar(40), cut(a.source, 40)).input('c', this.sql.NVarChar(40), cut(a.correlationId, 40));
    await q.query('INSERT INTO dbo.workspace_audit (at, admin, role, action, target, org_unit, prev_status, new_status, reason, result, error, source, correlation_id) VALUES (@at, @ad, @r, @ac, @t, @o, @ps, @ns, @re, @rs, @er, @s, @c);');
  }
  async audit(f: WsAuditFilter) {
    const q = (await this.p()).request().input('n', this.sql.Int, Math.min(1000, f.limit || 200));
    const where: string[] = [];
    if (f.action) { q.input('ac', this.sql.NVarChar(20), f.action); where.push('action = @ac'); }
    if (f.admin) { q.input('ad', this.sql.NVarChar(200), '%' + f.admin.toLowerCase() + '%'); where.push('admin LIKE @ad'); }
    if (f.target) { q.input('t', this.sql.NVarChar(200), '%' + f.target.toLowerCase() + '%'); where.push('target LIKE @t'); }
    if (f.from) { q.input('f', this.sql.DateTime2(3), new Date(f.from)); where.push('at >= @f'); }
    if (f.to) { q.input('to', this.sql.DateTime2(3), new Date(f.to)); where.push('at <= @to'); }
    const r = await q.query('SELECT TOP (@n) * FROM dbo.workspace_audit' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY id DESC;');
    return r.recordset.map((x: any) => ({ at: new Date(x.at).toISOString(), admin: x.admin, role: x.role, action: x.action, target: x.target, orgUnit: x.org_unit, prevStatus: x.prev_status,
      newStatus: x.new_status, reason: x.reason, result: x.result, error: x.error, source: x.source, correlationId: x.correlation_id }));
  }
  async getContact(email: string) {
    const r = await (await this.p()).request().input('e', this.sql.NVarChar(200), email).query('SELECT email, personal, source, at FROM dbo.workspace_contact WHERE email = @e;');
    const x = r.recordset[0]; return x ? { email: x.email, personal: x.personal, source: x.source, at: new Date(x.at).toISOString() } : null;
  }
  async saveContact(c: WsContact) {
    await (await this.p()).request().input('e', this.sql.NVarChar(200), cut(c.email, 200)).input('p', this.sql.NVarChar(200), cut(c.personal, 200)).input('s', this.sql.NVarChar(20), cut(c.source, 20)).input('at', this.sql.DateTime2(3), new Date(c.at))
      .query('MERGE dbo.workspace_contact WITH (HOLDLOCK) AS t USING (SELECT @e AS email) AS s ON t.email = s.email WHEN MATCHED THEN UPDATE SET personal = @p, source = @s, at = @at WHEN NOT MATCHED THEN INSERT (email, personal, source, at) VALUES (@e, @p, @s, @at);');
  }
}
