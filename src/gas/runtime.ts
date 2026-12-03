/**
 * READ-ONLY Apps Script runtime for the Code.gs reader functions copied into src/gas/scope.generated.ts.
 *
 *  - SpreadsheetApp-like workbooks are SNAPSHOTS of whole sheets read through the Sheets API before the call
 *    (getValues gives the same types Apps Script gives: numbers, strings, booleans, '' for empty, Date for cells
 *    formatted as a date / time — converted in the spreadsheet's own time zone).
 *  - An EXISTING sheet can never be changed (any write throws READ_ONLY). A sheet that does not exist yet behaves as
 *    Code.gs's "create it" path in memory only: it is empty for this request and nothing is written to Google.
 *  - CacheService: nothing cached here (the data source caches whole sheets for 60 s).
 *  - PropertiesService: Apps Script's live Script / User Properties (allow-listed, never secrets) under the plain App
 *    Service settings; a write stays in the request only (in memory, like a sheet created in memory).
 */
import { applyClassLive } from '../live/classLive';
import { Utilities } from './utilities';
import type { SheetGrid, WorkbookKey, ValuesRequest } from '../data/types';

/** Something the copied code asked for that is not in this request's snapshot yet. Recorded through `need` (so it is
 *  loaded even when Code.gs catches the error and falls back), then thrown; the runner loads it and runs again. */
export type NeedRequest = { kind: 'sheet'; book: WorkbookKey; sheet: string } | { kind: 'values'; book: WorkbookKey; req: ValuesRequest } | { kind: 'book'; book: WorkbookKey };
export class NeedData extends Error {
  constructor(public need: NeedRequest) { super('NEED_DATA: ' + (need.kind === 'sheet' ? need.sheet : need.kind)); }
}
export function valuesKey(r: ValuesRequest): string { return JSON.stringify([r.ranges, r.valueRenderOption || '', r.dateTimeRenderOption || '', r.majorDimension || '']); }

export const READ_ONLY_MSG = 'READ_ONLY: the Azure dashboard does not change Google Sheets yet.';

export class SnapSheet {
  /** v0.13.0: `onDirty` — set for a sheet of a WRITABLE workbook (Special Classes owned by Azure SQL): any change marks it. */
  constructor(private name: string, private rows: unknown[][], private readOnly: boolean, private onDirty: ((name: string) => void) | null = null) {}
  /** Current grid (writable workbooks: what Azure stores after the call). */
  grid(): unknown[][] { return this.rows.map((r) => (r || []).slice()); }
  getName(): string { return this.name; }
  getLastRow(): number { let n = 0; this.rows.forEach((r, i) => { if (r && r.some((v) => v !== '' && v !== null && v !== undefined)) n = i + 1; }); return n; }
  getLastColumn(): number { let n = 0; for (const r of this.rows) (r || []).forEach((v, j) => { if (v !== '' && v !== null && v !== undefined && j + 1 > n) n = j + 1; }); return n; }
  getMaxRows(): number { return Math.max(1000, this.rows.length); }
  getMaxColumns(): number { return Math.max(26, ...this.rows.map((r) => (r || []).length)); }
  getDataRange(): SnapRange { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  getRange(row: number | string, col = 1, numRows = 1, numCols = 1): SnapRange {
    if (typeof row !== 'number') throw new Error('Azure runtime: A1 ranges are not supported (' + String(row) + ').');
    if (numRows < 1 || numCols < 1) throw new Error('The number of rows in the range must be at least 1.');
    return new SnapRange(this, row, col, numRows, numCols);
  }
  cell(r: number, c: number): unknown { const row = this.rows[r - 1]; const v = row ? row[c - 1] : ''; return v === undefined || v === null ? '' : v; }
  write(r: number, c: number, values: unknown[][]): void {
    if (this.readOnly) throw new Error(READ_ONLY_MSG);
    values.forEach((vr, i) => { const row = (this.rows[r - 1 + i] = this.rows[r - 1 + i] || []); vr.forEach((v, j) => { row[c - 1 + j] = v; }); });
    if (this.onDirty) this.onDirty(this.name);
  }
  guard(): this { if (this.readOnly) throw new Error(READ_ONLY_MSG); return this; }
  // formatting / structure calls: allowed only on an in-memory (new) sheet, where they do nothing
  setFrozenRows(): this { return this.guard(); }
  insertColumnsAfter(): this { return this.guard(); }
  appendRow(v: unknown[]): this { this.guard(); this.rows.push(v.slice()); if (this.onDirty) this.onDirty(this.name); return this; }
  /** v0.27.0 — writable (owned) sheets only: Code.gs deletes a row (User Roles remove, Country set to United States). */
  deleteRows(r: number, n = 1): this {
    if (this.readOnly) throw new Error(READ_ONLY_MSG);
    if (!(r >= 1) || !(n >= 1)) throw new Error('Those rows are out of bounds.');
    this.rows.splice(r - 1, n);
    if (this.onDirty) this.onDirty(this.name);
    return this;
  }
  deleteRow(r: number): this { return this.deleteRows(r, 1); }
  /** v0.29.0 (writable sheets of the native jobs): whole-sheet clear, as Code.gs's cache writers do before rewriting. */
  clearContents(): this { if (this.readOnly) throw new Error(READ_ONLY_MSG); this.rows = []; if (this.onDirty) this.onDirty(this.name); return this; }
  clear(): this { return this.clearContents(); }
  clearRange(r: number, c: number, nr: number, nc: number): void { if (this.readOnly) throw new Error(READ_ONLY_MSG); for (let i = 0; i < nr; i++) { const row = this.rows[r - 1 + i]; if (row) for (let j = 0; j < nc; j++) row[c - 1 + j] = ''; } if (this.onDirty) this.onDirty(this.name); }
  // layout-only calls (no cell value changes): allowed on writable sheets, nothing to do in memory
  insertRowsAfter(): this { return this.guard(); }
  insertRowsBefore(): this { return this.guard(); }
  insertColumnsBefore(): this { return this.guard(); }
  setColumnWidth(): this { return this.guard(); }
  setColumnWidths(): this { return this.guard(); }
  hideSheet(): this { return this.guard(); }
  setTabColor(): this { return this.guard(); }
  autoResizeColumns(): this { return this.guard(); }
}

export class SnapRange {
  constructor(private sh: SnapSheet, private r: number, private c: number, private nr: number, private nc: number) {}
  getValues(): unknown[][] {
    const out: unknown[][] = [];
    for (let i = 0; i < this.nr; i++) { const row: unknown[] = []; for (let j = 0; j < this.nc; j++) { const v = this.sh.cell(this.r + i, this.c + j); row.push(v instanceof Date ? new Date(v.getTime()) : v); } out.push(row); }
    return out;
  }
  getValue(): unknown { return this.getValues()[0][0]; }
  getDisplayValues(): string[][] { return this.getValues().map((r) => r.map((v) => (v instanceof Date ? v.toISOString() : String(v)))); }
  setValues(v: unknown[][]): this { this.sh.write(this.r, this.c, v); return this; }
  setValue(v: unknown): this { this.sh.write(this.r, this.c, [[v]]); return this; }
  setFontWeight(): this { this.sh.guard(); return this; }
  // Number format only (no value change): Code.gs re-applies it on every read as a self-heal (e.g. the reference-letter
  // date columns). Azure never sends it to Google — a no-op here, so the read continues exactly as Apps Script's.
  setNumberFormat(): this { return this; }
  setNumberFormats(): this { return this; }
  clearContent(): this { this.sh.clearRange(this.r, this.c, this.nr, this.nc); return this; }
  clear(): this { return this.clearContent(); }
  // v0.29.0: formatting only (no values) — nothing to do in memory
  setBackground(): this { return this; } setBackgrounds(): this { return this; } setFontColor(): this { return this; } setFontColors(): this { return this; }
  setFontWeights(): this { return this; } setWrap(): this { return this; } setHorizontalAlignment(): this { return this; } setVerticalAlignment(): this { return this; }
  setNote(): this { return this; } setDataValidation(): this { return this; } setFontStyle(): this { return this; } setBorder(): this { return this; }
  getNumRows(): number { return this.nr; } getNumColumns(): number { return this.nc; } getRow(): number { return this.r; } getColumn(): number { return this.c; }
}

export class SnapWorkbook {
  private sheets: Record<string, SnapSheet> = {};
  /** `titles` = every sheet that exists in Google. A sheet that exists but was not read into this snapshot throws, so a
   *  reader can never silently see an "empty" sheet; a sheet that does not exist is null (Code.gs "create it" path). */
  constructor(private id: string, grids: Record<string, SheetGrid | null>, private tz = 'America/New_York', private titles: string[] | null = null,
    private book: WorkbookKey = 'main', private need: ((n: NeedRequest) => void) | null = null, private writable: boolean | string[] = false,
    private appendOnly: string[] = []) {
    for (const [name, g] of Object.entries(grids)) if (g) {
      if (this.appendOnly.indexOf(name) > -1) this.base[name] = g.values.map((r) => r.slice());
      this.sheets[name] = new SnapSheet(name, g.values.map((r) => r.slice()), !this.canWrite(name), this.canWrite(name) ? this.mark : null);
    }
  }
  /** v0.27.0: a whole workbook (Special Classes) or only the listed sheets (tables owned by Azure SQL) may change.
   *  v0.36.0: an append-only log (`appendOnly`) may get new rows at the end — see appended(). */
  private canWrite(n: string): boolean { return this.writable === true || (Array.isArray(this.writable) && this.writable.indexOf(n) > -1) || this.appendOnly.indexOf(n) > -1; }
  private base: Record<string, unknown[][]> = {};
  /** v0.36.0: the rows the call added at the END of each append-only log (a sheet created in the call: all its rows, header
   *  included). Any change to a row that was already there → READ_ONLY (the save is passed to Apps Script). */
  appended(): Record<string, unknown[][]> {
    const out: Record<string, unknown[][]> = {};
    const norm = (r: unknown[] | undefined) => JSON.stringify((r || []).map((v) => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? '' : String(v))).join('\u0001').replace(/(\u0001)+$/, ''));
    for (const n of this.appendOnly) {
      if (!this.dirty.has(n) || !this.sheets[n]) continue;
      const g = this.sheets[n].grid(), b = this.base[n] || [];
      const lastBase = (() => { let k = 0; b.forEach((r, i) => { if (r && r.some((v) => v !== '' && v !== null && v !== undefined)) k = i + 1; }); return k; })();
      for (let i = 0; i < lastBase; i++) if (norm(g[i]) !== norm(b[i])) throw new Error(READ_ONLY_MSG + ' (' + n + ' row ' + (i + 1) + ')');
      const rows = g.slice(lastBase).filter((r) => r && r.some((v) => v !== '' && v !== null && v !== undefined));
      if (rows.length) out[n] = rows;
    }
    return out;
  }
  /** v0.13.0 — writable workbooks only: the sheets changed (or created) during the call, with their new grids. */
  private dirty = new Set<string>();
  private mark = (n: string) => { this.dirty.add(n); };
  dirtySheets(): Record<string, unknown[][]> { const o: Record<string, unknown[][]> = {}; for (const n of this.dirty) if (this.sheets[n]) o[n] = this.sheets[n].grid(); return o; }
  private missing(n: string): never {
    const req: NeedRequest = { kind: 'sheet', book: this.book, sheet: n };
    if (this.need) { this.need(req); throw new NeedData(req); }
    throw new Error('Azure runtime: sheet "' + n + '" exists but was not read for this request.');
  }
  getSheetByName(n: string): SnapSheet | null {
    if (this.sheets[n]) return this.sheets[n];
    if (this.titles && this.titles.indexOf(n) > -1) return this.missing(n); // exists in Google, not read yet → load and run again
    return null;
  }
  insertSheet(n: string): SnapSheet { const w = this.canWrite(n); if (w) this.dirty.add(n); return (this.sheets[n] = new SnapSheet(n, [], false, w ? this.mark : null)); } // read-only books / sheets: in memory only — never sent to Google
  /** Every sheet of the spreadsheet (as Apps Script): read ones as they are; the others by name only — reading their data
   *  asks for them to be loaded. */
  getSheets(): unknown[] {
    const names = (this.titles || []).concat(Object.keys(this.sheets).filter((n) => !(this.titles || []).includes(n)));
    return names.map((n) => this.sheets[n] || new Proxy({}, { get: (_t, prop) => (prop === 'getName' ? () => n : () => this.missing(n)) }));
  }
  getId(): string { return this.id; }
  getUrl(): string { return 'https://docs.google.com/spreadsheets/d/' + this.id + '/edit'; }
  getSpreadsheetTimeZone(): string { return this.tz; }
}

/** Expected, harmless messages from the copied code (an optional Script Property not set; an audit row Azure does not
 *  write) — not repeated in the App Service log on every request. Never prints a stored value. */
function quiet(m: unknown): boolean { return /^\[Config\] Script Property "[^"]*" is not (set|valid)/.test(String(m)) || /audit not written: READ_ONLY/.test(String(m)) || /NEED_DATA/.test(String(m)) || /^\[Class Meet Live\] Live Meet status is not on Azure yet/.test(String(m)); } // NEED_DATA: Azure loads it and runs again

const noLock = { tryLock: () => true, waitLock: () => undefined, releaseLock: () => undefined, hasLock: () => true };
const noCache = { get: () => null, put: () => undefined, remove: () => undefined, getAll: () => ({}), putAll: () => undefined, removeAll: () => undefined };

export interface RuntimeDeps {
  main: SnapWorkbook;
  session?: { email: string; role: string } | null;   // the session Azure already checked
  courses?: () => unknown[];                           // readAllCoursesFromCache_ (a fresh copy each call)
  tabAllowedForSession?: (key: string) => boolean;
  attendance: SnapWorkbook | null;
  settings: Record<string, string>;
  /** Apps Script's live Script / User Properties (allow-listed snapshot from the Apps Script bridge — src/live). */
  liveProps?: { script: Record<string, string>; user: Record<string, string> };
  /** Sheets advanced service answers already fetched for this request (key = valuesKey), and which book each ID is. */
  values?: Record<string, unknown>;
  bookIds?: Record<string, WorkbookKey>;
  /** Other spreadsheets the copied code opens by ID (Special Classes, Zoho sync log): only the IDs in `extraIds`
   *  (computed by the copied code's own ID functions), opened on demand as read-only snapshots. */
  extraIds?: string[];
  extra?: Record<string, SnapWorkbook>;
  need?: (n: NeedRequest) => void;
  isRosterHiddenStaffEmail_: (email: unknown) => boolean;
  apsTabAllowed_: (role: string, key: string) => boolean;
  isOnCallCoordinatorEmail_: (email: unknown) => boolean;
  /** v0.16.0: the chat version when Azure SQL owns the chat (else '' — Code.gs's fallback). */
  chatVersion?: string;
  /** v0.17.0: live Google Meet status worked out by Apps Script (src/live/classLive.ts); null = schedule-based only. */
  classLive?: import('../live/classLive').ClassLive | null;
  /** v0.32.0: an owned ticket save — emails go to this outbox (sent by Azure after the store); attachments uploaded through Apps Script */
  ticketIo?: TicketIo;
  /** v0.32.0: the Apps Script web app address (the bridge's /exec URL) — ticket links in emails point to it, as from Apps Script */
  webAppUrl?: string;
  /** v0.35.0: Classroom / AdminDirectory / AdminReports READS through the service account (src/gas/jobsRuntime.ts googleReads) */
  googleServices?: Record<string, unknown> | null;
}

export interface OutMail { profile: string; m: { to: string[]; cc: string[]; bcc: string[]; replyTo: string; subject: string; html: string; text: string } }
/** v0.32.0 / v0.33.0: an owned save that also mails (Tickets, Leave). `need` = Code.gs reached a step done in Apps Script (attachments to
 *  Drive, a student's captured attendance) — Azure does it through the bridge and runs the save again with `uploaded` / `attendance`. */
export interface TicketIo { outbox: OutMail[]; uploaded: unknown[] | null; attendance?: unknown | null; need?: { kind: 'attach'; files: unknown[] } | { kind: 'leaveAttendance'; rec: Record<string, string>; actor: { email: string; role: string } } | null }
/** v0.32.0: Code.gs reached the point where it saves attachments; Azure uploads them through Apps Script and runs the save again. */
export class NeedAttachments extends Error { constructor(public files: unknown[]) { super('NEED_ATTACHMENTS'); } }
/** A Google service Azure cannot reach here (no service account): any use fails with a clear message, caught by Code.gs's own catch. */
const unavailable = (name: string): any => new Proxy(function () { /* node */ }, { get: () => unavailable(name), apply: () => { throw new Error('Azure runtime: ' + name + ' is not available (GOOGLE_SERVICE_ACCOUNT_JSON / GOOGLE_IMPERSONATE_USER not set).'); } });
const addrs = (v: unknown): string[] => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x || '').trim()).filter(Boolean);

/** Every property key the copied code asked for in this process ('S:' Script, 'U:' User) — tests use it to prove each
 *  key is either a plain setting, in the live-data allow-list, or deliberately never exported (secrets). */
export const PROPERTY_READS = new Set<string>();

export function makeRuntime(d: RuntimeDeps): Record<string, unknown> {
  if (d.ticketIo) d.ticketIo.outbox.length = 0; // v0.32.0: one runtime per pass — only the last, complete pass's emails are kept
  // Script Properties = Apps Script's live Script Properties (allow-listed snapshot, Phase 3) under the plain App Service
  // settings (a setting set on Azure wins). User Properties = the deploying account's User Properties (Apps Script's
  // second store: presence / last login / onboarded …), allow-listed. A write by the copied code (best-effort caches
  // such as the onboarded list or the class "started" mark) stays in THIS request only — never sent anywhere.
  const live = d.liveProps || { script: {}, user: {} };
  const store = (base: () => Record<string, string>, tag: string) => {
    const writes: Record<string, string | null> = {};
    const get = (k: string): string | null => {
      PROPERTY_READS.add(tag + k);
      if (Object.prototype.hasOwnProperty.call(writes, k)) return writes[k];
      const b = base();
      return Object.prototype.hasOwnProperty.call(b, k) ? b[k] : null;
    };
    const all = () => { const o: Record<string, string> = { ...base() }; for (const [k, v] of Object.entries(writes)) { if (v === null) delete o[k]; else o[k] = v; } return o; };
    const api: any = {
      __writes: writes,
      getProperty: get,
      getProperties: () => { PROPERTY_READS.add(tag + '*'); return all(); },
      getKeys: () => { PROPERTY_READS.add(tag + '*'); return Object.keys(all()); },
      setProperty: (k: string, v: unknown) => { writes[String(k)] = String(v); return api; },
      setProperties: (o: Record<string, unknown>) => { for (const [k, v] of Object.entries(o || {})) writes[k] = String(v); return api; },
      deleteProperty: (k: string) => { writes[String(k)] = null; return api; },
    };
    return api;
  };
  const props = store(() => ({ ...live.script, ...d.settings }), 'S:');
  const userProps = store(() => ({ ...live.user }), 'U:');
  const rtSelf: any = {};
  return Object.assign(rtSelf, {
    // openById: the two APS spreadsheets, plus the extra ones the copied code computes (read-only snapshots).
    SpreadsheetApp: { openById: (id: string) => {
      const book = d.bookIds && d.bookIds[String(id)];
      if (book === 'main') return d.main;
      if (book === 'attendance' && d.attendance) return d.attendance;
      const k = String(id);
      if (d.extraIds && d.extraIds.indexOf(k) > -1) {
        if (d.extra && d.extra[k]) return d.extra[k];
        const n: NeedRequest = { kind: 'book', book: ('id:' + k) as WorkbookKey };
        if (d.need) d.need(n);
        throw new NeedData(n);
      }
      throw new Error('Azure runtime: SpreadsheetApp.openById only opens the APS spreadsheets.');
    } },
    // Sheets advanced service (read only): Values.batchGet with the same options Code.gs passes, answered from the real
    // Sheets API values:batchGet — only for the APS spreadsheets (and the extra ones above).
    Sheets: { Spreadsheets: { Values: { batchGet: (id: string, o: ValuesRequest) => {
      const book = (d.bookIds && d.bookIds[String(id)]) || (d.extraIds && d.extraIds.indexOf(String(id)) > -1 ? ('id:' + String(id)) as WorkbookKey : undefined);
      if (!book) throw new Error('Azure runtime: Sheets.batchGet only reads the APS spreadsheets.');
      const req: ValuesRequest = { ranges: (o.ranges || []).map(String), valueRenderOption: o.valueRenderOption, dateTimeRenderOption: o.dateTimeRenderOption, majorDimension: o.majorDimension };
      const hit = d.values && d.values[book + ':' + valuesKey(req)];
      if (hit) return JSON.parse(JSON.stringify(hit));
      const n: NeedRequest = { kind: 'values', book, req };
      if (d.need) d.need(n);
      throw new NeedData(n);
    } } } },
    CacheService: { getScriptCache: () => noCache, getUserCache: () => noCache },
    PropertiesService: { getScriptProperties: () => props, getUserProperties: () => userProps },
    /** v0.27.0: the Script Property writes of this run (tables owned by Azure SQL hand the allow-listed ones to Apps Script). */
    __scriptPropWrites: (): Record<string, string | null> => ({ ...props.__writes }),
    Utilities,
    Session: { getActiveUser: () => ({ getEmail: () => '' }), getEffectiveUser: () => ({ getEmail: () => '' }) },
    console: { log: () => undefined, info: () => undefined, warn: (m: unknown) => quiet(m) || console.warn('[Gas] ' + String(m).slice(0, 200)), error: (m: unknown) => quiet(m) || console.error('[Gas] ' + String(m).slice(0, 200)) },
    getWorkbook_: () => d.main,
    getAttendanceWorkbook_: () => { if (!d.attendance) throw new Error('Could not open the Attendance data right now.'); return d.attendance; },
    isRosterHiddenStaffEmail_: d.isRosterHiddenStaffEmail_,
    apsTabAllowed_: d.apsTabAllowed_,
    isOnCallCoordinatorEmail_: d.isOnCallCoordinatorEmail_,
    // Session / tab checks: Azure has already verified the token server-side (requireSession); the copied code gets that
    // same session, and its Access Control check uses the same switches.
    requireValidSession_: () => { if (!d.session) throw new Error('SESSION_EXPIRED: please sign in again.'); return { email: d.session.email, role: d.session.role }; },
    apsRequireTabForToken_: (_t: unknown, key: string) => {
      if (!d.session) throw new Error('SESSION_EXPIRED: please sign in again.');
      if (d.tabAllowedForSession && !d.tabAllowedForSession(key)) throw new Error('ACCESS_OFF: This section has been turned off for your role by the APS administrator.');
      return { email: d.session.email, role: d.session.role };
    },
    readAllCoursesFromCache_: () => (d.courses ? d.courses() : []),
    // Google profile names need the Admin Directory API (scope not approved yet) → none, as Code.gs when a lookup fails.
    getGoogleProfileName_: () => null,
    // Links in previews point to the LIVE dashboard (Apps Script) until cut-over: APS_DASHBOARD_URL, else Code.gs's fallback.
    apsDashboardUrl_: () => (d.settings.APS_DASHBOARD_URL || 'https://www.avvaiyarpadasalai.org'),
    // Live Google Meet status (Code.gs fetches it with the Meet / Reports APIs under a script lock and keeps it in
    // Apps Script's cache) is not on Azure yet: these throw, Code.gs's own catch then uses the schedule-based status.
    // v0.17.0: when Apps Script's answer is available (classLive), applyClassStatus_ uses it exactly where Code.gs uses its own.
    // Without it (AZURE_CLASS_LIVE=off, Apps Script not answering): Code.gs's own classMeetApplyLive_ (copied as
    // classMeetApplyLiveCopied_) on an EMPTY snapshot — the same "Live Google Meet status not available" Apps Script shows
    // when its own Meet check cannot see a class (v0.18.0; before, Azure fell back to the schedule and said "Teacher not in Meet").
    classMeetLiveSnapshot_: () => ({ at: d.classLive ? d.classLive.at : 0, byCourse: {} }),
    classMeetApplyLive_: (...a: unknown[]) => (d.classLive ? applyClassLive(d.classLive, a[0]) : (rtSelf.__copied ? rtSelf.__copied.classMeetApplyLive_(...a) : null)),
    // Chat is not on Azure yet: a constant version (Code.gs's own fallback value) so the realtime poll never asks the page
    // to reload a chat it cannot load here.
    chatVersion_: () => d.chatVersion || '', // v0.16.0: the real version when Azure SQL owns the chat (src/db/chatOwner.ts)
    // v0.13.0: Code.gs takes the script lock around a Special Classes save. On Azure the save endpoint already runs one
    // save at a time (src/db/scOwner.ts) and the database refuses a stale write (version check), so the lock is a formality.
    LockService: { getScriptLock: () => noLock, getDocumentLock: () => noLock, getUserLock: () => noLock },
    // r125 (Apps Script): staff see the Download Key of a student who was EMAILED the paper. It is an HMAC with the Apps Script
    // secret EXAM_QP_DOWNLOAD_KEY_SECRET, which never leaves Apps Script (NEVER list) — Azure shows no key for those students
    // (keys of Dashboard downloads come from the download log and still show). Never a guessed or wrong key.
    examQpDownloadKey_: () => '',
    // v0.35.0: Google Classroom / directory READS (list / get) for the screens that need them; a change is refused (READ_ONLY)
    Classroom: (d.googleServices && d.googleServices.Classroom) || unavailable('Classroom'),
    AdminDirectory: (d.googleServices && d.googleServices.AdminDirectory) || unavailable('AdminDirectory'),
    AdminReports: (d.googleServices && d.googleServices.AdminReports) || unavailable('AdminReports'),
    // v0.32.0 Tickets owned by Azure SQL (src/db/tablesSave.ts): the email Code.gs sends goes to the outbox — Azure sends it after the
    // save is stored (and records EMAIL_FAILED if it cannot). Anywhere else Azure sends no email from a copied screen.
    apsGmailSend_: (name: unknown, m: any) => {
      if (!d.ticketIo) return { ok: false, mode: 'NOT_CONFIGURED', error: 'Email is not sent from this screen on Azure.' };
      const mail = { to: addrs(m && m.to), cc: addrs(m && m.cc), bcc: addrs(m && m.bcc), replyTo: String((m && m.replyTo) || ''), subject: String((m && m.subject) || ''), html: String((m && m.html) || ''), text: String((m && m.text) || '') };
      d.ticketIo.outbox.push({ profile: String(name), m: mail });
      return { ok: true, mode: 'AZURE' };
    },
    tkSaveAttachments_: (list: unknown) => {
      const files = Array.isArray(list) ? list : [];
      if (!files.length) return [];
      if (d.ticketIo && d.ticketIo.uploaded) return JSON.parse(JSON.stringify(d.ticketIo.uploaded));
      if (d.ticketIo) { d.ticketIo.need = { kind: 'attach', files }; throw new NeedAttachments(files); }
      throw new Error(READ_ONLY_MSG);
    },
    // v0.33.0 Leave owned by Azure SQL: a student's captured attendance (attendance spreadsheet, owned by Apps Script) is marked Excused
    // in Apps Script (signed action lvAttendance) — Code.gs catches errors of this step itself, so the need is also flagged.
    lvApplyToCapturedAttendance_: (rec: any, actor: any) => {
      if (d.ticketIo && d.ticketIo.attendance) return JSON.parse(JSON.stringify(d.ticketIo.attendance));
      if (d.ticketIo) {
        const pick = (k: string) => String((rec && rec[k]) || '');
        d.ticketIo.need = { kind: 'leaveAttendance', rec: { Leave_ID: pick('Leave_ID'), Role: pick('Role'), User_Email: pick('User_Email'), Leave_Start_Date: pick('Leave_Start_Date'), Leave_End_Date: pick('Leave_End_Date'), Reason: pick('Reason') },
          actor: { email: String((actor && actor.email) || ''), role: String((actor && actor.role) || '') } };
        throw new Error('NEED_LEAVE_ATTENDANCE');
      }
      throw new Error(READ_ONLY_MSG);
    },
    tkTicketUrl_: (t: any) => (d.webAppUrl || '') + '?ticket=' + encodeURIComponent(String((t && t.Ticket_Number) || '')),
  });
}

/** Sheets API serial date/time (days since 1899-12-30, wall time of the spreadsheet's time zone) → instant. */
export function serialToDate(serial: number, tz: string): Date {
  const wallMs = Math.round((serial - 25569) * 86400000); // the wall time, written as if it were UTC
  let guess = wallMs;
  for (let i = 0; i < 2; i++) {
    const off = Utilities.formatDate(new Date(guess), tz, 'XXX');
    const m = /^([+-])(\d{2}):(\d{2})$/.exec(off);
    const offMs = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000 : 0;
    guess = wallMs - offMs;
  }
  return new Date(guess);
}

/** Instant → Sheets serial date/time in the spreadsheet's time zone (the inverse of serialToDate). */
export function dateToSerial(d: Date, tz: string): number {
  const off = Utilities.formatDate(d, tz, 'XXX');
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(off);
  const offMs = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000 : 0;
  return (d.getTime() + offMs) / 86400000 + 25569;
}
