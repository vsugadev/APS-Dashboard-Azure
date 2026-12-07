/**
 * v0.49.0 — APS Community & Culture settings in Azure SQL (created on first use):
 *   dbo.community_setting  one row per key (social links, review link, Thirukkural options, sections on/off) — Admin / Super Admin only
 *   dbo.community_audit    every settings save: who, role, which keys (never values of anything secret — there are none here)
 * Memory version for tests and fixture runs.
 */
import type * as sqlTypes from 'mssql';

export interface CommunityAudit { at: string; user: string; role: string; keys: string }
export interface CommunityStore {
  getSettings(): Promise<Record<string, string>>;
  saveSettings(values: Record<string, string | null>, by: string): Promise<void>;
  addAudit(a: CommunityAudit): Promise<void>;
  recentAudit(limit: number): Promise<CommunityAudit[]>;
}

export class MemoryCommunityStore implements CommunityStore {
  settings: Record<string, string> = {}; audits: CommunityAudit[] = [];
  async getSettings() { return { ...this.settings }; }
  async saveSettings(values: Record<string, string | null>) { for (const [k, v] of Object.entries(values)) { if (v === null) delete this.settings[k]; else this.settings[k] = v; } }
  async addAudit(a: CommunityAudit) { this.audits.push(a); }
  async recentAudit(limit: number) { return this.audits.slice(-limit).reverse(); }
}

export class MssqlCommunityStore implements CommunityStore {
  private ready: Promise<void> | null = null;
  constructor(private pool: () => Promise<sqlTypes.ConnectionPool>, private sql: typeof sqlTypes = require('mssql')) {}
  private async p(): Promise<sqlTypes.ConnectionPool> {
    const pool = await this.pool();
    if (!this.ready) this.ready = pool.request().query(
      "IF OBJECT_ID(N'dbo.community_setting', N'U') IS NULL CREATE TABLE dbo.community_setting (k NVARCHAR(60) NOT NULL PRIMARY KEY, v NVARCHAR(2000) NOT NULL, updated_by NVARCHAR(200) NOT NULL, updated_at DATETIME2(3) NOT NULL);" +
      "IF OBJECT_ID(N'dbo.community_audit', N'U') IS NULL CREATE TABLE dbo.community_audit (id BIGINT IDENTITY PRIMARY KEY, at DATETIME2(3) NOT NULL, usr NVARCHAR(200) NOT NULL, role NVARCHAR(40) NOT NULL, keys_changed NVARCHAR(1000) NOT NULL);"
    ).then(() => undefined).catch((e) => { this.ready = null; throw e; });
    await this.ready;
    return pool;
  }
  async getSettings() {
    const r = await (await this.p()).request().query('SELECT k, v FROM dbo.community_setting;');
    const o: Record<string, string> = {}; for (const x of r.recordset) o[String(x.k)] = String(x.v); return o;
  }
  async saveSettings(values: Record<string, string | null>, by: string) {
    const pool = await this.p();
    for (const [k, v] of Object.entries(values)) {
      const q = pool.request().input('k', this.sql.NVarChar(60), k);
      if (v === null) { await q.query('DELETE FROM dbo.community_setting WHERE k = @k;'); continue; }
      await q.input('v', this.sql.NVarChar(2000), v).input('b', this.sql.NVarChar(200), by).input('at', this.sql.DateTime2(3), new Date())
        .query('MERGE dbo.community_setting WITH (HOLDLOCK) AS t USING (SELECT @k AS k) AS s ON t.k = s.k WHEN MATCHED THEN UPDATE SET v = @v, updated_by = @b, updated_at = @at WHEN NOT MATCHED THEN INSERT (k, v, updated_by, updated_at) VALUES (@k, @v, @b, @at);');
    }
  }
  async addAudit(a: CommunityAudit) {
    await (await this.p()).request().input('at', this.sql.DateTime2(3), new Date(a.at)).input('u', this.sql.NVarChar(200), a.user).input('r', this.sql.NVarChar(40), a.role.slice(0, 40)).input('k', this.sql.NVarChar(1000), a.keys.slice(0, 1000))
      .query('INSERT INTO dbo.community_audit (at, usr, role, keys_changed) VALUES (@at, @u, @r, @k);');
  }
  async recentAudit(limit: number) {
    const r = await (await this.p()).request().input('n', this.sql.Int, Math.min(200, limit)).query('SELECT TOP (@n) at, usr, role, keys_changed FROM dbo.community_audit ORDER BY id DESC;');
    return r.recordset.map((x: any) => ({ at: new Date(x.at).toISOString(), user: x.usr, role: x.role, keys: x.keys_changed }));
  }
}
