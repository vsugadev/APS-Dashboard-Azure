/**
 * v0.59.0 Weekly Availability Participation — records in Azure SQL (tables created on first use):
 *   dbo.wa_week   ONE row per teacher + week (unique): status, when / how confirmed, reminder stage, follow-up — the history
 *   dbo.wa_event  append-only audit; `dedupe` (unique when set) makes every automatic action happen once (emails, follow-ups)
 * Memory version for tests.
 */
import type * as sqlTypes from 'mssql';

export interface WaWeek {
  teacher: string; weekId: string; name: string; status: string; confirmedAt: string; confirmedBy: string; source: string; reason: string;
  reminderStage: number; lastReminderAt: string; followUpAt: string; classes: string; updatedAt: string;
}
export interface WaEvent {
  at: string; teacher: string; weekId: string; event: string; prevStatus: string; newStatus: string; actor: string; actorRole: string;
  source: string; reminderType: string; reason: string; result: string; error: string; dedupe: string | null;
}
export interface WaStore {
  getWeek(teacher: string, weekId: string): Promise<WaWeek | null>;
  weeksOf(weekId: string): Promise<WaWeek[]>;
  historyOf(teacher: string, fromWeek: string): Promise<WaWeek[]>;
  historyAll(fromWeek: string): Promise<WaWeek[]>;
  saveWeek(w: WaWeek): Promise<void>;
  /** Claims an automatic action once (false = already done / in progress). */
  claim(dedupe: string, e: WaEvent): Promise<boolean>;
  /** A claimed action failed: drop the claim (so a later run retries) and keep a FAILED row. */
  release(dedupe: string, failed: WaEvent): Promise<void>;
  addEvent(e: WaEvent): Promise<void>;
  events(f: { teacher?: string; weekId?: string; event?: string; limit?: number }): Promise<WaEvent[]>;
}

export class MemoryWaStore implements WaStore {
  rows = new Map<string, WaWeek>(); log: WaEvent[] = [];
  async getWeek(t: string, w: string) { const r = this.rows.get(t + '|' + w); return r ? { ...r } : null; }
  async weeksOf(w: string) { return [...this.rows.values()].filter((r) => r.weekId === w).map((r) => ({ ...r })); }
  async historyOf(t: string, from: string) { return [...this.rows.values()].filter((r) => r.teacher === t && r.weekId >= from).sort((a, b) => b.weekId.localeCompare(a.weekId)).map((r) => ({ ...r })); }
  async historyAll(from: string) { return [...this.rows.values()].filter((r) => r.weekId >= from).map((r) => ({ ...r })); }
  async saveWeek(w: WaWeek) { this.rows.set(w.teacher + '|' + w.weekId, { ...w }); }
  async claim(dedupe: string, e: WaEvent) { if (this.log.some((x) => x.dedupe === dedupe)) return false; this.log.push({ ...e, dedupe }); return true; }
  async release(dedupe: string, failed: WaEvent) { this.log = this.log.filter((x) => x.dedupe !== dedupe); this.log.push({ ...failed, dedupe: null }); }
  async addEvent(e: WaEvent) { this.log.push({ ...e, dedupe: null }); }
  async events(f: { teacher?: string; weekId?: string; event?: string; limit?: number }) {
    return this.log.filter((e) => (!f.teacher || e.teacher === f.teacher) && (!f.weekId || e.weekId === f.weekId) && (!f.event || e.event === f.event)).slice(-(f.limit || 200)).reverse().map((e) => ({ ...e }));
  }
}

const cut = (v: unknown, n: number) => String(v === undefined || v === null ? '' : v).slice(0, n);
export class MssqlWaStore implements WaStore {
  private ready: Promise<void> | null = null;
  constructor(private pool: () => Promise<sqlTypes.ConnectionPool>, private sql: typeof sqlTypes = require('mssql')) {}
  private async p(): Promise<sqlTypes.ConnectionPool> {
    const pool = await this.pool();
    if (!this.ready) this.ready = pool.request().query(
      "IF OBJECT_ID(N'dbo.wa_week', N'U') IS NULL CREATE TABLE dbo.wa_week (teacher NVARCHAR(200) NOT NULL, week_id NVARCHAR(20) NOT NULL, name NVARCHAR(200) NOT NULL, status NVARCHAR(30) NOT NULL, confirmed_at NVARCHAR(40) NOT NULL, confirmed_by NVARCHAR(200) NOT NULL, source NVARCHAR(30) NOT NULL, reason NVARCHAR(400) NOT NULL, reminder_stage INT NOT NULL, last_reminder_at NVARCHAR(40) NOT NULL, follow_up_at NVARCHAR(40) NOT NULL, classes NVARCHAR(1000) NOT NULL, updated_at NVARCHAR(40) NOT NULL, CONSTRAINT PK_wa_week PRIMARY KEY (teacher, week_id), INDEX IX_wa_week_week (week_id));" +
      "IF OBJECT_ID(N'dbo.wa_event', N'U') IS NULL CREATE TABLE dbo.wa_event (id BIGINT IDENTITY PRIMARY KEY, at NVARCHAR(40) NOT NULL, teacher NVARCHAR(200) NOT NULL, week_id NVARCHAR(20) NOT NULL, event NVARCHAR(40) NOT NULL, prev_status NVARCHAR(30) NOT NULL, new_status NVARCHAR(30) NOT NULL, actor NVARCHAR(200) NOT NULL, actor_role NVARCHAR(40) NOT NULL, source NVARCHAR(40) NOT NULL, reminder_type NVARCHAR(30) NOT NULL, reason NVARCHAR(400) NOT NULL, result NVARCHAR(20) NOT NULL, error NVARCHAR(300) NOT NULL, dedupe NVARCHAR(300) NULL, INDEX IX_wa_event_tw (teacher, week_id));" +
      "IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_wa_event_dedupe') CREATE UNIQUE INDEX UX_wa_event_dedupe ON dbo.wa_event (dedupe) WHERE dedupe IS NOT NULL;"
    ).then(() => undefined).catch((e) => { this.ready = null; throw e; });
    await this.ready; return pool;
  }
  private static W = 'teacher, week_id AS weekId, name, status, confirmed_at AS confirmedAt, confirmed_by AS confirmedBy, source, reason, reminder_stage AS reminderStage, last_reminder_at AS lastReminderAt, follow_up_at AS followUpAt, classes, updated_at AS updatedAt';
  private static E = 'at, teacher, week_id AS weekId, event, prev_status AS prevStatus, new_status AS newStatus, actor, actor_role AS actorRole, source, reminder_type AS reminderType, reason, result, error, dedupe';
  private w = (x: any): WaWeek => ({ ...x, reminderStage: Number(x.reminderStage) });
  async getWeek(t: string, wk: string) { const r = await (await this.p()).request().input('t', this.sql.NVarChar(200), t).input('w', this.sql.NVarChar(20), wk).query(`SELECT ${MssqlWaStore.W} FROM dbo.wa_week WHERE teacher = @t AND week_id = @w`); return r.recordset[0] ? this.w(r.recordset[0]) : null; }
  async weeksOf(wk: string) { const r = await (await this.p()).request().input('w', this.sql.NVarChar(20), wk).query(`SELECT ${MssqlWaStore.W} FROM dbo.wa_week WHERE week_id = @w`); return r.recordset.map(this.w); }
  async historyOf(t: string, from: string) { const r = await (await this.p()).request().input('t', this.sql.NVarChar(200), t).input('f', this.sql.NVarChar(20), from).query(`SELECT ${MssqlWaStore.W} FROM dbo.wa_week WHERE teacher = @t AND week_id >= @f ORDER BY week_id DESC`); return r.recordset.map(this.w); }
  async historyAll(from: string) { const r = await (await this.p()).request().input('f', this.sql.NVarChar(20), from).query(`SELECT ${MssqlWaStore.W} FROM dbo.wa_week WHERE week_id >= @f`); return r.recordset.map(this.w); }
  async saveWeek(x: WaWeek) {
    const q = (await this.p()).request(), S = this.sql.NVarChar;
    q.input('t', S(200), cut(x.teacher, 200)).input('w', S(20), cut(x.weekId, 20)).input('n', S(200), cut(x.name, 200)).input('s', S(30), cut(x.status, 30)).input('ca', S(40), cut(x.confirmedAt, 40))
      .input('cb', S(200), cut(x.confirmedBy, 200)).input('so', S(30), cut(x.source, 30)).input('re', S(400), cut(x.reason, 400)).input('rs', this.sql.Int, x.reminderStage || 0).input('lr', S(40), cut(x.lastReminderAt, 40))
      .input('fu', S(40), cut(x.followUpAt, 40)).input('cl', S(1000), cut(x.classes, 1000)).input('u', S(40), cut(x.updatedAt, 40));
    await q.query(`MERGE dbo.wa_week WITH (HOLDLOCK) AS t USING (SELECT @t AS teacher, @w AS week_id) AS s ON t.teacher = s.teacher AND t.week_id = s.week_id
      WHEN MATCHED THEN UPDATE SET name = @n, status = @s, confirmed_at = @ca, confirmed_by = @cb, source = @so, reason = @re, reminder_stage = @rs, last_reminder_at = @lr, follow_up_at = @fu, classes = @cl, updated_at = @u
      WHEN NOT MATCHED THEN INSERT (teacher, week_id, name, status, confirmed_at, confirmed_by, source, reason, reminder_stage, last_reminder_at, follow_up_at, classes, updated_at) VALUES (@t, @w, @n, @s, @ca, @cb, @so, @re, @rs, @lr, @fu, @cl, @u);`);
  }
  private bindE(q: sqlTypes.Request, e: WaEvent, dedupe: string | null) {
    const S = this.sql.NVarChar;
    return q.input('at', S(40), cut(e.at, 40)).input('t', S(200), cut(e.teacher, 200)).input('w', S(20), cut(e.weekId, 20)).input('ev', S(40), cut(e.event, 40)).input('ps', S(30), cut(e.prevStatus, 30))
      .input('ns', S(30), cut(e.newStatus, 30)).input('a', S(200), cut(e.actor, 200)).input('ar', S(40), cut(e.actorRole, 40)).input('so', S(40), cut(e.source, 40)).input('rt', S(30), cut(e.reminderType, 30))
      .input('re', S(400), cut(e.reason, 400)).input('r', S(20), cut(e.result, 20)).input('er', S(300), cut(e.error, 300)).input('d', S(300), dedupe === null ? null : cut(dedupe, 300));
  }
  private static INS = 'INSERT INTO dbo.wa_event (at, teacher, week_id, event, prev_status, new_status, actor, actor_role, source, reminder_type, reason, result, error, dedupe) VALUES (@at, @t, @w, @ev, @ps, @ns, @a, @ar, @so, @rt, @re, @r, @er, @d)';
  async claim(dedupe: string, e: WaEvent) {
    const r = await this.bindE((await this.p()).request(), e, dedupe).query(`IF NOT EXISTS (SELECT 1 FROM dbo.wa_event WITH (UPDLOCK, HOLDLOCK) WHERE dedupe = @d) BEGIN ${MssqlWaStore.INS}; SELECT 1 AS ok; END ELSE SELECT 0 AS ok;`);
    return !!(r.recordset[0] && Number(r.recordset[0].ok) === 1);
  }
  async release(dedupe: string, failed: WaEvent) {
    await this.bindE((await this.p()).request(), failed, null).input('dd', this.sql.NVarChar(300), dedupe).query(`DELETE FROM dbo.wa_event WHERE dedupe = @dd; ${MssqlWaStore.INS};`);
  }
  async addEvent(e: WaEvent) { await this.bindE((await this.p()).request(), e, null).query(MssqlWaStore.INS + ';'); }
  async events(f: { teacher?: string; weekId?: string; event?: string; limit?: number }) {
    const q = (await this.p()).request().input('n', this.sql.Int, Math.min(1000, f.limit || 200)), where: string[] = [];
    if (f.teacher) { q.input('t', this.sql.NVarChar(200), f.teacher); where.push('teacher = @t'); }
    if (f.weekId) { q.input('w', this.sql.NVarChar(20), f.weekId); where.push('week_id = @w'); }
    if (f.event) { q.input('e', this.sql.NVarChar(40), f.event); where.push('event = @e'); }
    const r = await q.query(`SELECT TOP (@n) ${MssqlWaStore.E} FROM dbo.wa_event${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC`);
    return r.recordset as WaEvent[];
  }
}
