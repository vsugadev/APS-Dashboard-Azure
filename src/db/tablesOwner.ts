/**
 * v0.27.0 (Phase 5 step 2) — tables OWNED by Azure SQL, with the Google Sheet kept as a live backup copy.
 *
 * TABLES_OWNER (app setting; Apps Script Script Property of the same name) lists the tables:
 *   userRoles    Dashboard_User_Roles                     saveDashboardUserRole, deleteDashboardUserRole
 *   userCountry  USER_COUNTRY + USER_COUNTRY_AUDIT        recordViewerCountry, setMyDefaultCountry, setUserCountryByAdmin
 *   availability Teacher_Weekly_Availability              setTeacherAvailabilityStatus (+ Apps Script's realtime map)
 *   meetLinks    Course_Meet_Link_Map (attendance book)   saveCourseMeetLinkMapping
 *   v0.28.0: hmVp          Dashboard_HM_VP_Access + _Audit       saveHmVpAssignment, setHmVpAssignmentStatus, addDefaultHmVpAssignments
 *            accessControl Dashboard_Access_Control + Access_Control_Audit   saveAccessControl
 *            ctaSelection  Teacher_Availability_Selection        submitClassTeacherAvailability (the weekly Teacher Availability form)
 *
 * A save runs HERE: the Code.gs function itself (same checks, messages, audit rows), against writable copies of ONLY its
 * own sheets (every other sheet stays read-only — a save that would change anything else is refused). The changed sheets
 * are stored in dbo.owned_sheet with an optimistic version check (another instance saved first → reload and run again,
 * up to 3 times). The page gets its answer as soon as Azure SQL has it — no round trip to Apps Script.
 *
 * Then the change is MIRRORED to the Google Sheet through Apps Script (forward bridge action "mirror", AzureBridge.gs r145):
 * only the changed rows (or the whole sheet after a delete), in the background, retried until it lands. Apps Script keeps
 * reading its Sheet as before, so the Apps Script dashboard and every Code.gs job keep working — Code.gs stays the backup.
 *
 * Changes made in the Sheet itself (an Apps Script job such as the Meet link auto-map, a save made on the Apps Script
 * dashboard while Azure could not be reached, a manual edit) are found by the regular check (every TABLES_CHECK_SECONDS:
 * Apps Script reports each sheet's version and whether it changed since the last mirror). The Sheet's version is then
 * ADOPTED into Azure SQL when Azure has not changed meanwhile; otherwise the two are MERGED row by row (key columns,
 * newer "Updated At" wins; audit logs keep every row) and the result is mirrored back. Nothing is ever silently dropped.
 *
 * Database not ready / not reachable → the save is passed to Apps Script exactly as before v0.27.0 (writes.ts) and the
 * next check adopts it.
 */
import type { OwnedStore, OwnedSheet } from './sheetStore';
import { encodeGrid, decodeGrid, describeDbError } from './sheetStore';
import type { SheetSnapshot, WorkbookKey } from '../data/types';

export interface SheetDef { name: string; keyCols: number[] | null; atCol: number;  // keyCols null = append-only log
  /** v0.41.0: a FAMILY of sheets (e.g. the attendance week sheets AWKnnATT): every sheet whose name matches is owned; `name` is a label */
  pattern?: RegExp }
/** `appends`: audit logs that are NOT owned (written by Apps Script jobs too, or in another spreadsheet): the rows a save adds to
 *  them are sent with the mirror and appended by Apps Script once (v0.36.0). */
export interface TableDef { key: string; book: 'main' | 'attendance'; sheets: SheetDef[]; fns: string[]; props?: string[]; appends?: string[];
  /** v0.41.0: Script Properties a native job run of this table may set (sent with the mirror; AzureBridge.gs r156 keeps the SAME list) */
  scriptProps?: string[] }

/* v0.36.0 (Phase 6 step 1) — SETTINGS owned by Azure SQL. Apps Script keeps them as Script Properties; Azure keeps them as one
 * virtual sheet (Key | Value | Updated At | Updated By, sorted by key) so the same store / version / mirror / adopt / merge rules
 * apply. Only the keys below: settings that only a dashboard save writes (never a secret, never a job's state). AzureBridge.gs
 * r154 keeps the SAME lists and turns the grid into Script Properties. */
export const SETTINGS_SHEET = '__APS_SETTINGS__';
export const SETTINGS_HEADER = ['Key', 'Value', 'Updated At', 'Updated By'];
export const SETTINGS_KEYS = ['rosterHiddenStaffVisible_v1', 'TEACHER_APPRECIATION_EMAILS', 'MISSING_GRADING_CONFIG', 'SPECIAL_CLASSES_SHOW_COMPLETED',
  'SPECIAL_CLASSES_INTRO_TEXT', 'SPECIAL_CLASSES_EMPTY_TEXT', 'examAnnouncementSeq_v1'];
export const SETTINGS_PREFIXES = ['apsStudentNoticeAccepted_v1:'];
export function isSettingKey(k: string): boolean { return SETTINGS_KEYS.indexOf(k) > -1 || SETTINGS_PREFIXES.some((p) => k.indexOf(p) === 0 && k.length > p.length && k.length <= 200); }
/** Settings grid → { key: value } (rows with a known key only). */
export function settingsOf(grid: unknown[][] | null | undefined): Record<string, string> {
  const o: Record<string, string> = {};
  for (const r of (grid || []).slice(1)) { const k = normCell((r || [])[0]); if (k && isSettingKey(k)) o[k] = normCell((r || [])[1]); }
  return o;
}
/** Live properties as the copied Code.gs should see them: the settings Azure SQL owns replace Apps Script's copy (a key Azure
 *  deleted stays deleted even before the mirror lands). `owned` null = settings not owned → unchanged. */
export function overlaySettings<L extends { script: Record<string, string>; user: Record<string, string> }>(live: L, owned: Record<string, string> | null): L {
  if (!owned) return live;
  const script: Record<string, string> = {};
  for (const [k, v] of Object.entries(live.script || {})) if (!isSettingKey(k)) script[k] = v;
  return { ...live, script: Object.assign(script, owned) };
}
/** The settings grid after a save's Script Property writes (only changed values get a new time / name; sorted by key). */
export function settingsGridAfter(grid: unknown[][] | null | undefined, writes: Record<string, string | null>, at: string, by: string): unknown[][] {
  const rows = new Map<string, unknown[]>();
  for (const r of (grid || []).slice(1)) { const k = normCell((r || [])[0]); if (k) rows.set(k, (r || []).slice(0, 4)); }
  for (const [k, v] of Object.entries(writes)) {
    if (!isSettingKey(k)) continue;
    const cur = rows.get(k);
    if (v === null) { rows.delete(k); continue; }
    if (cur && normCell(cur[1]) === String(v)) continue;
    rows.set(k, [k, String(v), at, by]);
  }
  return ([SETTINGS_HEADER.slice()] as unknown[][]).concat(Array.from(rows.keys()).sort().map((k) => rows.get(k)!));
}

/** Sheet names = the Code.gs constants (test/tables.test.ts checks them against Code.gs). */
export const TABLES: TableDef[] = [
  { key: 'userRoles', book: 'main', sheets: [{ name: 'Dashboard_User_Roles', keyCols: [0], atCol: 3 }], fns: ['saveDashboardUserRole', 'deleteDashboardUserRole'] },
  { key: 'userCountry', book: 'main', sheets: [{ name: 'USER_COUNTRY', keyCols: [0], atCol: 8 }, { name: 'USER_COUNTRY_AUDIT', keyCols: null, atCol: 0 }],
    fns: ['recordViewerCountry', 'setMyDefaultCountry', 'setUserCountryByAdmin'] },
  { key: 'availability', book: 'main', sheets: [{ name: 'Teacher_Weekly_Availability', keyCols: [0, 3], atCol: 8 }], fns: ['setTeacherAvailabilityStatus'], props: ['teacherAvailabilityRealtimeMap'] },
  { key: 'meetLinks', book: 'attendance', sheets: [{ name: 'Course_Meet_Link_Map', keyCols: [0], atCol: 3 }], fns: ['saveCourseMeetLinkMapping'] },
  // v0.28.0 (Apps Script r146) — Phase 5 step 2b
  { key: 'hmVp', book: 'main', sheets: [{ name: 'Dashboard_HM_VP_Access', keyCols: [1], atCol: 8 }, { name: 'Dashboard_HM_VP_Audit', keyCols: null, atCol: 0 }],
    fns: ['saveHmVpAssignment', 'setHmVpAssignmentStatus', 'addDefaultHmVpAssignments'] },
  { key: 'accessControl', book: 'main', sheets: [{ name: 'Dashboard_Access_Control', keyCols: [0, 1], atCol: 4 }, { name: 'Access_Control_Audit', keyCols: null, atCol: 0 }], fns: ['saveAccessControl'] },
  { key: 'ctaSelection', book: 'main', sheets: [{ name: 'Teacher_Availability_Selection', keyCols: [0, 2], atCol: 9 }], fns: ['submitClassTeacherAvailability'] },
  // v0.32.0 (Apps Script r150) — Phase 5 step 3: Tickets. Saves also send the notification emails (from Azure, after the store) and
  // upload attachments to Drive (through Apps Script, action tkAttach). Switched on by name only (config OPT_IN_TABLES).
  { key: 'tickets', book: 'main', sheets: [{ name: 'APS_TICKETS', keyCols: [0], atCol: 25 }, { name: 'APS_TICKET_MESSAGES', keyCols: [0], atCol: 8 },
    { name: 'APS_TICKET_PARTICIPANTS', keyCols: [0, 2], atCol: 8 }, { name: 'APS_TICKET_AUDIT_LOG', keyCols: null, atCol: 0 }, { name: 'APS_TICKET_CONFIG', keyCols: [0], atCol: 3 }],
    fns: ['createTicket', 'replyTicket', 'updateTicket', 'assignTicket', 'addTicketParticipant', 'removeTicketParticipant', 'saveTicketSettings', 'reportKahootProblem'] }, // v0.56.2 (r164): Report Kahoot Game Problem = a KAHOOT ticket
  // v0.33.0 (Apps Script r151) — Phase 5 step 4: Apply Leave. Saves send email (from Azure, after the store); a student's captured attendance
  // is marked Excused in Apps Script (action lvAttendance — the attendance spreadsheet stays Apps Script's). By name only (OPT_IN_TABLES).
  { key: 'leave', book: 'main', sheets: [{ name: 'APS_LEAVE_REQUESTS', keyCols: [0], atCol: 18 }, { name: 'APS_LEAVE_AUDIT', keyCols: null, atCol: 0 }],
    fns: ['submitLeaveRequest', 'retryLeaveNotification'] },
  // v0.34.0 (Apps Script r152) — Phase 5 step 5: School Leave (Admin Control; announcement emails from Azure, by name only),
  // parent feedback (Teacher_Star_Points) and the Teacher Appreciation settings (with their audit)
  { key: 'schoolLeave', book: 'main', sheets: [{ name: 'APS_SCHOOL_LEAVES', keyCols: [0], atCol: 10 }, { name: 'APS_SCHOOL_LEAVE_AUDIT_LOG', keyCols: null, atCol: 0 },
    { name: 'APS_SCHOOL_LEAVE_EMAIL_LOG', keyCols: null, atCol: 0 }],
    fns: ['saveSchoolLeave', 'approveSchoolLeave', 'cancelSchoolLeave', 'sendSchoolLeaveNotification', 'deleteSchoolLeaveDraft'] },
  { key: 'feedback', book: 'main', sheets: [{ name: 'Teacher_Star_Points', keyCols: [0, 1, 5], atCol: 10 }], fns: ['submitParentFeedback'] },
  { key: 'appreciationConfig', book: 'main', sheets: [{ name: 'TEACHER_APPRECIATION_CONFIG', keyCols: [0], atCol: 2 }, { name: 'TEACHER_APPRECIATION_CONFIG_AUDIT', keyCols: null, atCol: 0 }],
    fns: ['saveTeacherAppreciationConfig'] },
  // v0.36.0 (Apps Script r154) — Phase 6 step 1: settings (Script Properties) written only by these dashboard saves. By name only
  // (OPT_IN_TABLES). Their audit rows go to logs Apps Script also writes, so they are appended there (`appends`).
  { key: 'settings', book: 'main', sheets: [{ name: SETTINGS_SHEET, keyCols: [0], atCol: 2 }],
    fns: ['setRosterHiddenStaffVisible', 'acceptStudentLoginNotice', 'setTeacherAppreciationEmails', 'saveMissingGradingConfig', 'saveSpecialClassesSettings', 'generateAnnouncementId'],
    appends: ['AM_Audit_Log', 'TEACHER_APPRECIATION_CONFIG_AUDIT', 'APS_SPECIAL_CLASSES_AUDIT'] },
  // v0.41.0 (Apps Script r156) — step 3 of "Attendance owned by Azure SQL": every attendance week sheet (AWKnnATT), the overall summary,
  // the override audit log and the detected Meet codes. By name only (OPT_IN_TABLES). Overrides are saved here; the attendance sync
  // runs natively on Azure (src/db/attendanceOwner.ts) and its result is stored here first, then mirrored to the Google Sheet.
  { key: 'attendance', book: 'attendance', sheets: [
    { name: 'Attendance_Summary', keyCols: [0, 3, 4], atCol: 11 },
    { name: 'Attendance_Audit_Log', keyCols: null, atCol: 0 },
    { name: 'Course_Meet_Link_Detected', keyCols: [0], atCol: 5 },
    { name: 'AWKnnATT', pattern: /^AWK\d{2,}ATT$/, keyCols: [1, 0, 12, 13], atCol: 20 }],
    fns: ['editAttendanceRecordStatus', 'bulkOverrideAttendance'],
    scriptProps: ['attendanceFinalizedThrough_v3', 'attendanceFullRefreshCursor_v1', 'attendanceSyncLastError', 'attendanceLastSyncSummary_v1',
      'attendanceSyncDiagnostic_v1', 'attendanceSyncPendingSheets_v1'] },
];
export const TABLE_FNS = TABLES.reduce((a, t) => a.concat(t.fns), [] as string[]);
/** v0.41.0: the SheetDef a sheet name belongs to in a table (a fixed name, or a member of a sheet family). */
export function defOf(t: TableDef, sheet: string): SheetDef | null { return t.sheets.find((s) => (s.pattern ? s.pattern.test(sheet) : s.name === sheet)) || null; }
export const TABLES_NOT_READY = 'TABLES_NOT_READY';
export const MIRROR_MAX_DELTA_ROWS = 300;
const MAX_TRIES = 3;

/* ---------------- grids: normalise, compare, diff, merge ---------------- */
export function normCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString();
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}
export function normRow(r: unknown[] | undefined): string[] {
  const out = (r || []).map(normCell);
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
}
export function normGrid(g: unknown[][]): string[][] {
  const out = (g || []).map(normRow);
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}
export function sameGrid(a: unknown[][], b: unknown[][]): boolean { return JSON.stringify(normGrid(a)) === JSON.stringify(normGrid(b)); }

/** Changed rows from `before` to `after` as [rowNumber (1-based), row]; null = send the whole sheet (rows removed, or many). */
export function rowDelta(before: unknown[][], after: unknown[][], max = MIRROR_MAX_DELTA_ROWS): [number, unknown[]][] | null {
  const b = normGrid(before), a = normGrid(after);
  if (a.length < b.length) return null;
  const out: [number, unknown[]][] = [];
  for (let i = 0; i < a.length; i++) {
    if (JSON.stringify(a[i]) === JSON.stringify(b[i] || [])) continue;
    const width = Math.max((after[i] || []).length, (before[i] || []).length);
    const row = (after[i] || []).slice(); while (row.length < width) row.push('');
    out.push([i + 1, row]);
    if (out.length > max) return null;
  }
  return out;
}

/** Row-by-row merge when BOTH Azure SQL and the Sheet changed: Azure's rows, plus the Sheet's rows that Azure does not have
 *  (by key), and the Sheet's version of a row when its "Updated At" is newer. Append-only logs: every row of both. */
export function mergeGrids(sql: unknown[][], sheet: unknown[][], def: SheetDef): { grid: unknown[][]; added: number; replaced: number } {
  const out = sql.map((r) => (r || []).slice());
  if (!out.length) return { grid: sheet.map((r) => (r || []).slice()), added: Math.max(0, sheet.length - 1), replaced: 0 };
  let added = 0, replaced = 0;
  if (!def.keyCols) {
    const have = new Set(out.slice(1).map((r) => JSON.stringify(normRow(r))));
    for (const r of sheet.slice(1)) { const k = JSON.stringify(normRow(r)); if (!normRow(r).length || have.has(k)) continue; have.add(k); out.push((r || []).slice()); added++; }
    return { grid: out, added, replaced };
  }
  const keyOf = (r: unknown[]) => def.keyCols!.map((c) => normCell((r || [])[c]).trim().toLowerCase()).join('|');
  const at = new Map<string, number>();
  out.forEach((r, i) => { if (i > 0) { const k = keyOf(r); if (k.replace(/\|/g, '')) at.set(k, i); } });
  for (const r of sheet.slice(1)) {
    const k = keyOf(r); if (!k.replace(/\|/g, '')) continue;
    const i = at.get(k);
    if (i === undefined) { at.set(k, out.length); out.push((r || []).slice()); added++; continue; }
    const mine = normCell(out[i][def.atCol]), theirs = normCell((r || [])[def.atCol]);
    if (theirs > mine && JSON.stringify(normRow(r)) !== JSON.stringify(normRow(out[i]))) { out[i] = (r || []).slice(); replaced++; }
  }
  return { grid: out, added, replaced };
}

/* ---------------- the Apps Script side (AzureBridge.gs r145) ---------------- */
export interface MirrorAnswer { version: number; hash?: string; skipped?: boolean; needFull?: boolean; outsideChange?: boolean; stale?: boolean }
export interface MirrorRequest {
  sheet: string; book: 'main' | 'attendance'; version: number; mode: 'full' | 'delta' | 'ack';
  base?: number; baseHash?: string; grid?: string; rows?: string; props?: Record<string, Record<string, unknown>>;
  /** v0.36.0: rows to APPEND to a log Apps Script keeps (applied once, with this version). */
  appends?: { sheet: string; rows: string }[];
  /** v0.41.0: Script Properties to set (null = delete) — only the table's `scriptProps` (AzureBridge.gs r156 checks the same list). */
  scriptProps?: Record<string, string | null>;
}
export interface SheetStatus { version: number; changed: boolean; exists: boolean; hash: string }
export interface MirrorPort {
  send(req: MirrorRequest): Promise<MirrorAnswer>;
  status(sheets: { sheet: string; book: string }[]): Promise<Record<string, SheetStatus>>;
  read(sheet: string, book: string): Promise<{ grid: unknown[][]; version: number; hash: string; exists: boolean }>;
}

/** What one save run produced (src/db/tablesSave.ts runs the Code.gs function). */
export interface RunOutput { value: unknown; dirty: Record<string, unknown[][]>; timeZone: string; props: Record<string, Record<string, unknown>>; appends?: Record<string, unknown[][]> }

export class TablesOwner {
  readonly tables: TableDef[];
  readonly ready = new Set<string>();
  private cache = new Map<string, OwnedSheet>();                     // book \0 sheet
  private mirrored = new Map<string, { version: number; grid: unknown[][] | null; hash: string }>();
  private due = new Set<string>();                                   // sheets whose mirror is behind
  private pendingProps = new Map<string, Record<string, Record<string, unknown>>>();
  private pendingAppends = new Map<string, { sheet: string; rows: unknown[][] }[]>();
  private pendingScript = new Map<string, Record<string, string | null>>();      // v0.41.0: book \0 first sheet → Script Properties
  private dyn = new Map<string, Set<string>>();                                  // v0.41.0: table key → owned sheets of its sheet families
  private chains = new Map<string, Promise<unknown>>();
  private timers: NodeJS.Timeout[] = [];
  private mirroring = false;
  private lastFail = 0;
  private warned = new Set<string>();
  stats = { saves: 0, conflicts: 0, mirrors: 0, mirrorFails: 0, adopted: 0, merged: 0, fallbacks: 0 };
  onMirrored: ((sheet: string, withProps: boolean) => void) | null = null;

  constructor(private store: OwnedStore, private mirror: MirrorPort | null, keys: string[],
    private now: () => number = Date.now, private log: (m: string) => void = console.log) {
    this.tables = TABLES.filter((t) => keys.indexOf(t.key) > -1);
  }

  private k(book: string, sheet: string): string { return book + '\u0000' + sheet; }
  tableForFn(fn: string): TableDef | null { return this.tables.find((t) => t.fns.indexOf(fn) > -1) || null; }
  tableFor(book: string, sheet: string): TableDef | null { return this.tables.find((t) => t.book === book && !!defOf(t, sheet)) || null; }
  /** v0.41.0: the table's sheets now — fixed names first, then the members of its sheet families (sorted). */
  namesOf(t: TableDef): string[] {
    const fixed = t.sheets.filter((s) => !s.pattern).map((s) => s.name);
    return fixed.concat(Array.from(this.dyn.get(t.key) || []).sort());
  }
  private noteName(t: TableDef, sheet: string): void { const d = defOf(t, sheet); if (d && d.pattern) { const set = this.dyn.get(t.key) || new Set<string>(); set.add(sheet); this.dyn.set(t.key, set); } }
  /** v0.41.0: Script Properties to send with the table's next mirror (only its `scriptProps`). */
  queueScriptProps(t: TableDef, writes: Record<string, string | null>): string[] {
    const ok = Object.keys(writes).filter((k) => (t.scriptProps || []).indexOf(k) > -1);
    if (!ok.length) return [];
    const names = this.namesOf(t); // sent with a sheet Azure SQL holds (a mirror needs one)
    const key = this.k(t.book, names.find((n) => this.cache.has(this.k(t.book, n))) || names[0]);
    const cur = this.pendingScript.get(key) || {};
    for (const k of ok) cur[k] = writes[k];
    this.pendingScript.set(key, cur);
    this.due.add(key);
    return ok;
  }
  /** v0.41.0: Script Properties sent to Apps Script but not landed yet (a run on Azure must see its own last values). */
  pendingScriptProps(): Record<string, string | null> { const o: Record<string, string | null> = {}; for (const v of this.pendingScript.values()) Object.assign(o, v); return o; }
  /** Azure SQL answers reads of this sheet (owned and imported). */
  serves(book: string, sheet: string): boolean { const t = this.tableFor(book, sheet); return !!t && this.ready.has(t.key); }
  gridOf(book: string, sheet: string): OwnedSheet | null { return this.cache.get(this.k(book, sheet)) || null; }
  /** Every sheet of a book that Azure SQL answers (owned and imported). */
  ownedSheets(book: string): string[] { return this.tables.filter((t) => t.book === book && this.ready.has(t.key)).flatMap((t) => this.namesOf(t)); }
  /** v0.36.0: the settings Azure SQL owns ({ key: value }), or null when the settings table is not owned / not ready. */
  settings(): Record<string, string> | null {
    const t = this.tables.find((x) => x.key === 'settings');
    if (!t || !this.ready.has(t.key)) return null;
    const g = this.cache.get(this.k('main', SETTINGS_SHEET));
    return g ? settingsOf(g.values) : null;
  }
  /** v0.36.0: waits (up to `ms`) until the sheet's mirror has landed in Apps Script; true = landed. */
  async landed(book: 'main' | 'attendance', sheet: string, ms: number): Promise<boolean> {
    const key = this.k(book, sheet), end = this.now() + ms;
    while (this.due.has(key)) {
      if (this.now() >= end) return false;
      await new Promise((r) => setTimeout(r, 150));
      if (!this.mirroring) void this.flush();
    }
    return true;
  }
  /** Sheets mirrored to Apps Script but not landed yet (shown in the log and the readiness block). */
  pending(): string[] { return Array.from(this.due); }

  /** First start: tables not in Azure SQL yet are imported from Google once (the Sheet = the last copy before the switch). */
  async start(readGoogle: (book: WorkbookKey, names: string[]) => Promise<SheetSnapshot>, checkEveryMs: number): Promise<void> {
    try { await this.store.ensureOwnedSchema(); }
    catch (e) { this.log('[Tables] Azure SQL not reachable: ' + describeDbError(e) + ' — these saves keep running in Apps Script.'); return; }
    for (const t of this.tables) {
      try {
        if (t.sheets.some((s) => s.pattern)) { // v0.41.0: sheet families — the members in Azure SQL and in the Google spreadsheet
          const inSql = this.store.getOwnedVersions ? Object.keys(await this.store.getOwnedVersions(t.book)) : [];
          const inGoogle = (await readGoogle(t.book, [])).titles || [];
          for (const n of inSql.concat(inGoogle)) this.noteName(t, n);
        }
        const names = this.namesOf(t);
        const have = await this.store.getOwned(t.book, names);
        const missing = names.filter((n) => !have[n]);
        let imported = '';
        if (missing.length && t.key === 'settings') { // v0.36.0: the settings are Apps Script's Script Properties, read through the bridge
          if (!this.mirror) throw new Error('the Apps Script bridge is not set');
          const r = await this.mirror.read(SETTINGS_SHEET, 'main');
          const g = r.grid.length ? r.grid : [SETTINGS_HEADER.slice()];
          try { await this.store.putOwned('main', SETTINGS_SHEET, g, 'America/New_York', 0, 'import'); imported = SETTINGS_SHEET + ' ' + Math.max(0, g.length - 1) + ' settings'; }
          catch (e) { if (String((e as Error).message) !== 'CONFLICT') throw e; }
        } else if (missing.length) {
          const snap = await readGoogle(t.book, missing);
          for (const n of missing) {
            const g = snap.sheets[n];
            if (!g) continue; // not created yet — Code.gs creates it on the first save, then Azure SQL holds it
            try { await this.store.putOwned(t.book, n, g.values, snap.timeZone, 0, 'import'); imported += (imported ? ', ' : '') + n + ' ' + g.values.length + ' rows'; }
            catch (e) { if (String((e as Error).message) !== 'CONFLICT') throw e; } // another instance imported first
          }
        }
        const got = await this.store.getOwned(t.book, names);
        for (const n of names) if (got[n]) this.cache.set(this.k(t.book, n), got[n]!);
        this.ready.add(t.key);
        this.log('[Tables] ' + t.key + ' is OWNED by Azure SQL (TABLES_OWNER) — ' + (imported ? 'imported from Google: ' + imported + '; ' : '') +
          names.map((n) => n + ' v' + (got[n] ? got[n]!.version : 0)).join(', ') + '. Every save is mirrored to the Google Sheet (backup).');
      } catch (e) { this.log('[Tables] ' + t.key + ' could not be prepared: ' + describeDbError(e) + ' — its saves keep running in Apps Script until the next start.'); }
    }
    if (!this.ready.size) return;
    const refresh = setInterval(() => { void this.refresh().catch(() => undefined); }, 10_000); refresh.unref?.();
    const check = setInterval(() => { void this.check().catch((e) => this.log('[Tables] check failed: ' + String((e as Error).message).slice(0, 120))); }, checkEveryMs); check.unref?.();
    const retry = setInterval(() => { if (this.due.size) void this.flush(); }, 30_000); retry.unref?.();
    this.timers.push(refresh, check, retry);
    setTimeout(() => { void this.check().catch(() => undefined); }, 15_000).unref?.();
  }
  stop(): void { for (const t of this.timers) clearInterval(t); this.timers = []; }

  /** Another instance's saves: reload the sheets whose version moved (one small query per book). */
  async refresh(only?: TableDef): Promise<void> {
    if (!this.store.getOwnedVersions) return;
    const books = Array.from(new Set((only ? [only] : this.tables).filter((t) => this.ready.has(t.key)).map((t) => t.book)));
    for (const book of books) {
      const v = await this.store.getOwnedVersions(book);
      const tabs = (only ? [only] : this.tables).filter((t) => t.book === book && this.ready.has(t.key));
      for (const t of tabs) for (const n of Object.keys(v)) this.noteName(t, n); // v0.41.0: a new week sheet saved by another instance
      const stale = tabs.flatMap((t) => this.namesOf(t)).filter((n) => (v[n] || 0) !== ((this.cache.get(this.k(book, n)) || { version: 0 }).version));
      if (!stale.length) continue;
      const got = await this.store.getOwned(book, stale);
      for (const n of stale) if (got[n]) this.cache.set(this.k(book, n), got[n]!);
    }
  }

  private serial<T>(key: string, job: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(key) || Promise.resolve();
    const run = prev.then(job, job);
    this.chains.set(key, run.catch(() => undefined));
    return run;
  }

  /** One owned save. `run` executes the Code.gs function against the current grids (it reads them through the data source,
   *  which answers owned sheets from this cache) and returns the changed sheets. Throws TABLES_NOT_READY → caller falls back. */
  async save(fn: string, by: string, run: (writable: { main?: string[]; attendance?: string[] }) => Promise<RunOutput>): Promise<unknown> {
    const t = this.tableForFn(fn);
    if (!t || !this.ready.has(t.key)) throw new Error(TABLES_NOT_READY);
    return this.saveIn(t, fn, by, run);
  }
  /** v0.41.0: a run that is not a dashboard save (the attendance sync on Azure) — same store / retry / mirror rules. */
  async saveTable(key: string, label: string, by: string, run: (writable: { main?: string[]; attendance?: string[] }) => Promise<RunOutput>): Promise<unknown> {
    const t = this.tables.find((x) => x.key === key);
    if (!t || !this.ready.has(t.key)) throw new Error(TABLES_NOT_READY);
    return this.saveIn(t, label, by, run);
  }
  private saveIn(t: TableDef, fn: string, by: string, run: (writable: { main?: string[]; attendance?: string[] }) => Promise<RunOutput>): Promise<unknown> {
    return this.serial(t.key, async () => {
      const writable = { [t.book]: this.namesOf(t) };
      for (let attempt = 1; ; attempt++) {
        try { await this.refresh(t); } catch (e) { this.log('[Tables] ' + fn + ': Azure SQL not reachable (' + describeDbError(e) + ') — passed to Apps Script.'); throw new Error(TABLES_NOT_READY); }
        const out = await run(writable); // Code.gs messages (validation, permissions) are thrown from here unchanged
        const appends = Object.entries(out.appends || {}).filter(([n, rows]) => (t.appends || []).includes(n) && rows.length);
        if (appends.length && !t.sheets.some((s) => out.dirty[s.name])) { // v0.36.0: audit rows only — a new version carries them (applied once)
          const first = this.cache.get(this.k(t.book, t.sheets[0].name));
          out.dirty[t.sheets[0].name] = first ? first.values.map((r) => r.slice()) : (t.key === 'settings' ? [SETTINGS_HEADER.slice()] : []);
        }
        for (const n of Object.keys(out.dirty)) this.noteName(t, n); // v0.41.0: a new week sheet joins its family
        const names = this.namesOf(t).filter((n) => out.dirty[n]);
        try {
          for (const n of names) {
            const cur = this.cache.get(this.k(t.book, n));
            const v = await this.store.putOwned(t.book, n, out.dirty[n], cur ? cur.timeZone : (out.timeZone || 'America/New_York'), cur ? cur.version : 0, by);
            this.cache.set(this.k(t.book, n), { values: out.dirty[n], timeZone: cur ? cur.timeZone : (out.timeZone || 'America/New_York'), version: v, updatedAt: this.now(), updatedBy: by });
            this.due.add(this.k(t.book, n));
          }
        } catch (e) {
          if (String((e as Error).message) === 'CONFLICT' && attempt < MAX_TRIES) { this.stats.conflicts++; continue; } // another instance saved first — run again on its data
          if (String((e as Error).message) === 'CONFLICT') throw new Error('Someone else saved at the same moment — please try again.');
          this.log('[Tables] ' + fn + ' not stored: ' + describeDbError(e) + ' — passed to Apps Script.');
          throw new Error(TABLES_NOT_READY);
        }
        if (appends.length) {
          const sheetKey = this.k(t.book, t.sheets[0].name);
          this.pendingAppends.set(sheetKey, (this.pendingAppends.get(sheetKey) || []).concat(appends.map(([sheet, rows]) => ({ sheet, rows }))));
          this.due.add(sheetKey);
        }
        for (const [prop, entries] of Object.entries(out.props || {})) {
          if (!(t.props || []).includes(prop) || !Object.keys(entries).length) continue;
          const sheetKey = this.k(t.book, t.sheets[0].name);
          const p = this.pendingProps.get(sheetKey) || {};
          p[prop] = { ...(p[prop] || {}), ...entries };
          this.pendingProps.set(sheetKey, p);
          this.due.add(sheetKey);
        }
        this.stats.saves++;
        if (names.length || this.due.size) void this.flush();
        return out.value;
      }
    });
  }

  /** Sends every mirror that is behind (one at a time; a failure is retried every 30 s). */
  async flush(): Promise<void> {
    if (this.mirroring || !this.mirror) return;
    this.mirroring = true;
    try {
      for (const key of Array.from(this.due)) {
        const [book, sheet] = key.split('\u0000') as ['main' | 'attendance', string];
        try { if (await this.mirrorOne(book, sheet)) this.due.delete(key); }
        catch (e) {
          this.stats.mirrorFails++;
          const t = this.now();
          if (t - this.lastFail > 300_000) { this.lastFail = t; this.log('[Tables] mirror of ' + sheet + ' to the Google Sheet not landed yet: ' + String((e as Error).message).slice(0, 80) + ' — retried every 30 s (Azure SQL already has the change).'); }
          break; // Apps Script not answering — try the rest later
        }
      }
    } finally { this.mirroring = false; }
  }

  /** true = landed (or nothing to do); false = wait for the next check (the Sheet changed outside Azure). */
  private async mirrorOne(book: 'main' | 'attendance', sheet: string, force = false): Promise<boolean> {
    const key = this.k(book, sheet), cur = this.cache.get(key);
    const props = this.pendingProps.get(key), apps = this.pendingAppends.get(key), sprops = this.pendingScript.get(key);
    if (!cur) { this.pendingProps.delete(key); this.pendingAppends.delete(key); this.pendingScript.delete(key); return true; }
    const m = this.mirrored.get(key);
    if (!force && m && m.version >= cur.version && !props && !apps && !sprops) return true;
    const delta = m && m.grid && m.version > 0 ? rowDelta(m.grid, cur.values) : null;
    const req: MirrorRequest = delta
      ? { sheet, book, version: cur.version, mode: 'delta', base: m!.version, baseHash: m!.hash || undefined, rows: encodeGrid(delta as unknown as unknown[][]) }
      : { sheet, book, version: cur.version, mode: 'full', baseHash: m && m.hash ? m.hash : undefined, grid: encodeGrid(cur.values) };
    if (props) req.props = props;
    const appends = apps ? apps.map((x) => ({ sheet: x.sheet, rows: encodeGrid(x.rows) })) : undefined;
    if (appends) req.appends = appends;
    if (sprops) req.scriptProps = sprops;
    let a = await this.mirror!.send(req);
    if (a.needFull && req.mode === 'delta') a = await this.mirror!.send({ sheet, book, version: cur.version, mode: 'full', baseHash: m && m.hash ? m.hash : undefined, grid: encodeGrid(cur.values), props, appends, scriptProps: sprops });
    if (a.outsideChange) { this.log('[Tables] ' + sheet + ' was changed in the Google Sheet since the last mirror — the next check adopts or merges it (nothing overwritten).'); setTimeout(() => { void this.check().catch(() => undefined); }, 2000).unref?.(); return false; }
    if (a.needFull) return false;
    this.pendingProps.delete(key);
    if (sprops && this.pendingScript.get(key) === sprops) this.pendingScript.delete(key);
    if (apps) { const left = (this.pendingAppends.get(key) || []).slice(apps.length); if (left.length) this.pendingAppends.set(key, left); else this.pendingAppends.delete(key); }
    this.mirrored.set(key, { version: Math.max(a.version || 0, cur.version), grid: cur.values, hash: a.hash || '' });
    this.stats.mirrors++;
    this.onMirrored?.(sheet, !!props || sheet === SETTINGS_SHEET);
    return true;
  }

  /** The regular comparison with the Sheets (TABLES_CHECK_SECONDS). */
  async check(): Promise<void> {
    if (!this.mirror) return;
    await this.refresh().catch(() => undefined);
    const list = this.tables.filter((t) => this.ready.has(t.key)).flatMap((t) => this.namesOf(t).map((n) => ({ t, s: { ...defOf(t, n)!, name: n } })));
    if (!list.length) return;
    const st: Record<string, SheetStatus> = {};
    for (let i = 0; i < list.length; i += 20) Object.assign(st, await this.mirror.status(list.slice(i, i + 20).map((x) => ({ sheet: x.s.name, book: x.t.book })))); // Apps Script answers 20 at a time
    for (const { t, s } of list) {
      const key = this.k(t.book, s.name), cur = this.cache.get(key), a = st[s.name];
      if (!a) continue;
      const sqlV = cur ? cur.version : 0;
      if (a.version > sqlV) { if (!this.warned.has(key)) { this.warned.add(key); this.log('[Tables] ' + s.name + ': the Sheet says version ' + a.version + ' but Azure SQL has ' + sqlV + ' — left alone; check dbo.owned_sheet (was the database restored?).'); } continue; }
      if (!a.changed) {
        if (a.version === sqlV) { const m = this.mirrored.get(key); if (!m || m.version !== sqlV) this.mirrored.set(key, { version: sqlV, grid: cur ? cur.values : null, hash: a.hash }); }
        else if (cur) { this.due.add(key); if (!this.mirrored.has(key)) this.mirrored.set(key, { version: a.version, grid: null, hash: a.hash }); }
        continue;
      }
      if (!a.exists) { if (cur) this.due.add(key); continue; } // created on Azure, not in the Sheet yet → the mirror creates it
      // changed in the Sheet since the last mirror (job, Apps Script dashboard while Azure was away, manual edit)
      const r = await this.mirror.read(s.name, t.book);
      if (cur && sameGrid(cur.values, r.grid)) {
        const ack = await this.mirror.send({ sheet: s.name, book: t.book, version: sqlV, mode: 'ack', baseHash: r.hash });
        if (!ack.stale && !ack.outsideChange) this.mirrored.set(key, { version: sqlV, grid: cur.values, hash: ack.hash || r.hash });
        continue;
      }
      const adopt = !cur || a.version === sqlV || (sqlV === 1 && cur.updatedBy === 'import');
      const merged = adopt ? null : mergeGrids(cur!.values, r.grid, s);
      const next = adopt ? r.grid : merged!.grid;
      if (!adopt && cur && sameGrid(next, cur.values)) { // v0.29.1: the Sheet only lacks Azure's newer rows → nothing to store, just mirror
        this.mirrored.set(key, { version: a.version, grid: r.grid, hash: r.hash }); this.due.add(key); continue;
      }
      let v: number;
      try { v = await this.store.putOwned(t.book, s.name, next, cur ? cur.timeZone : 'America/New_York', sqlV, adopt ? 'sheet' : 'sheet+azure'); }
      catch (e) { if (String((e as Error).message) === 'CONFLICT') continue; throw e; } // saved meanwhile — next check
      this.cache.set(key, { values: next, timeZone: cur ? cur.timeZone : 'America/New_York', version: v, updatedAt: this.now(), updatedBy: adopt ? 'sheet' : 'sheet+azure' });
      if (adopt) {
        this.stats.adopted++;
        const ack = await this.mirror.send({ sheet: s.name, book: t.book, version: v, mode: 'ack', baseHash: r.hash });
        this.mirrored.set(key, { version: v, grid: next, hash: ack.hash || r.hash });
        if (ack.stale || ack.outsideChange) this.mirrored.set(key, { version: a.version, grid: r.grid, hash: r.hash });
        this.log('[Tables] ' + s.name + ': a change made in the Google Sheet was ADOPTED into Azure SQL (v' + v + ').');
      } else {
        this.stats.merged++;
        this.mirrored.set(key, { version: a.version, grid: r.grid, hash: r.hash });
        this.due.add(key);
        this.log('[Tables] ' + s.name + ': changed in BOTH the Google Sheet and Azure SQL — MERGED (v' + v + ': ' + merged!.added + ' row(s) added from the Sheet, ' + merged!.replaced + ' newer row(s) taken from the Sheet); the result is mirrored back.');
      }
    }
    if (this.due.size) await this.flush();
  }
}

/** Apps Script's grid text (dates as {"$d": iso}) → cells. */
export function decodeSheetGrid(txt: unknown): unknown[][] { const g = decodeGrid(String(txt || '[]')); return Array.isArray(g) ? g : []; }
