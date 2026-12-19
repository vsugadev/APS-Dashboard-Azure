/**
 * v0.29.0 — runtime for the Code.gs DAILY SYNC jobs copied into src/gas/jobs.generated.ts (Phase 4 step 3).
 *
 * The copied job code is synchronous Apps Script; Google APIs are asynchronous HTTP. Same answer as the screens runtime
 * (src/gas/runtime.ts): a GET the code asks for that has not been fetched yet is RECORDED (`need`) and the run stops;
 * the runner (src/jobs/nativeJobs.ts) fetches every request recorded in that pass — in parallel — and runs the job again
 * from the start with the answers available. A per-course try/catch in Code.gs therefore lets one pass collect the
 * requests of ALL courses, so a sync needs only a handful of passes (pages + dependency depth).
 *
 * Google services provided (read):
 *   Classroom.*.list / get            classroom.googleapis.com/v1/…        (scopes: see SCOPES_FOR)
 *   AdminReports.Activities.list      admin.googleapis.com/admin/reports/v1/activity/users/{u}/applications/{app}
 *   AdminDirectory.Users.get          admin.googleapis.com/admin/directory/v1/users/{u}
 *   UrlFetchApp.fetch / fetchAll GET  meet.googleapis.com, classroom.googleapis.com, admin.googleapis.com only
 * Anything that would CHANGE something outside the run — Classroom create / patch / remove, mail, triggers, Drive / Docs,
 * a POST — is not executed: it is recorded in `writes` (the shadow report says what Apps Script would have done) and a
 * plausible answer is returned so the job continues exactly as far as Apps Script's would.
 * Sheets: every sheet of the two APS workbooks is writable IN MEMORY only; the runner compares or (later) writes back.
 */
import { randomUUID } from 'crypto';
import { makeRuntime, SnapWorkbook, NeedData, type RuntimeDeps } from './runtime';
import { Utilities } from './utilities';

export interface ApiRequest { service: 'classroom' | 'reports' | 'directory' | 'meet'; url: string; scopes: string[] }
export interface ApiAnswer { ok: boolean; status: number; body: unknown; error?: string }
export interface RecordedWrite { kind: string; detail: string; /** v0.46.2: the whole message for Mail (…) — so Azure can send it after a successful write */ mail?: { name: string; to: string[]; cc: string[]; bcc: string[]; replyTo: string; subject: string; html: string; text: string } }

export const CLASSROOM = 'https://classroom.googleapis.com/v1/';
export const SCOPE = {
  courses: 'https://www.googleapis.com/auth/classroom.courses.readonly',
  rosters: 'https://www.googleapis.com/auth/classroom.rosters.readonly',
  emails: 'https://www.googleapis.com/auth/classroom.profile.emails',
  coursework: 'https://www.googleapis.com/auth/classroom.coursework.students',
  materials: 'https://www.googleapis.com/auth/classroom.courseworkmaterials',
  announcements: 'https://www.googleapis.com/auth/classroom.announcements',
  topics: 'https://www.googleapis.com/auth/classroom.topics',
  reports: 'https://www.googleapis.com/auth/admin.reports.audit.readonly',
  directory: 'https://www.googleapis.com/auth/admin.directory.user.readonly',
  meet: 'https://www.googleapis.com/auth/meetings.space.readonly',
};
/** Apps Script advanced-service resource name → REST collection, and the scopes a read of it needs (only scopes granted
 *  in Domain-wide delegation; a token asked with one that is not granted fails as a whole). */
const COLLECTION: Record<string, { path: string; scopes: string[] }> = {
  Courses: { path: 'courses', scopes: [SCOPE.courses] },
  Students: { path: 'students', scopes: [SCOPE.rosters, SCOPE.emails] },
  Teachers: { path: 'teachers', scopes: [SCOPE.rosters, SCOPE.emails] },
  CourseWork: { path: 'courseWork', scopes: [SCOPE.coursework] },
  StudentSubmissions: { path: 'studentSubmissions', scopes: [SCOPE.coursework] },
  CourseWorkMaterials: { path: 'courseWorkMaterials', scopes: [SCOPE.materials] },
  Announcements: { path: 'announcements', scopes: [SCOPE.announcements] },
  Topics: { path: 'topics', scopes: [SCOPE.topics] },
  UserProfiles: { path: 'userProfiles', scopes: [SCOPE.rosters, SCOPE.emails] },
  Invitations: { path: 'invitations', scopes: [SCOPE.rosters] },
};

/** Query string the way Apps Script sends advanced-service options (arrays repeated, undefined left out). */
export function queryString(o: unknown): string {
  if (!o || typeof o !== 'object') return '';
  const parts: string[] = [];
  for (const k of Object.keys(o as Record<string, unknown>).sort()) {
    const v = (o as Record<string, unknown>)[k];
    if (v === undefined || v === null || v === '') continue;
    for (const x of Array.isArray(v) ? v : [v]) parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(x)));
  }
  return parts.length ? '?' + parts.join('&') : '';
}
export function apiKey(r: ApiRequest): string { return r.url; }
const seg = (x: unknown) => encodeURIComponent(String(x));

/** A Date whose "now" is fixed for the whole run: the job runs again from the start after each data load, and Code.gs
 *  builds time windows from "now" (Reports startTime …) — every pass must ask for exactly the same requests. */
export function frozenDate(at: number): DateConstructor {
  const Real = Date;
  class RunDate extends Real {
    constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(at); }
    static now(): number { return at; }
  }
  return RunDate as unknown as DateConstructor;
}

export interface JobsRuntimeDeps extends Omit<RuntimeDeps, 'isRosterHiddenStaffEmail_' | 'apsTabAllowed_' | 'isOnCallCoordinatorEmail_'> {
  api: Map<string, ApiAnswer>;
  writes: RecordedWrite[];
  needApi: (r: ApiRequest) => void;
  runAt: number;
  logs?: string[];
  /** v0.30.0: a CacheService that lasts between runs (live Meet status: the snapshot throttle, refused Meet codes, Join clicks) */
  cache?: Map<string, { v: string; exp: number }>;
}

/** Apps Script CacheService over a Map (expiry in real time; max 6 h like Apps Script). */
export function mapCache(m: Map<string, { v: string; exp: number }>, now: () => number = Date.now) {
  const get = (k: string) => { const x = m.get(String(k)); if (!x) return null; if (x.exp <= now()) { m.delete(String(k)); return null; } return x.v; };
  const put = (k: string, v: unknown, sec?: number) => { m.set(String(k), { v: String(v), exp: now() + Math.min(21600, Math.max(1, Number(sec) || 600)) * 1000 }); };
  return { get, put, remove: (k: string) => { m.delete(String(k)); }, getAll: (ks: string[]) => { const o: Record<string, string> = {}; for (const k of ks || []) { const v = get(k); if (v !== null) o[k] = v; } return o; },
    putAll: (o: Record<string, unknown>, sec?: number) => { for (const k of Object.keys(o || {})) put(k, o[k], sec); }, removeAll: (ks: string[]) => { for (const k of ks || []) m.delete(String(k)); } };
}

/** v0.35.0: the Google READ layer, shared by the native jobs and the screens that read Classroom — Classroom.<A>.<B>.list / get, Admin
 *  Reports, Admin Directory as REST with the service account. A GET is answered from an earlier pass, else asked for (NeedData) and the
 *  run starts again with the answer. A change (create / patch / remove …) goes to `onWrite` (jobs: recorded; screens: refused). */
export function googleReads(api: Map<string, ApiAnswer>, needApi: (r: ApiRequest) => void, onWrite: (kind: string, args: unknown[]) => unknown) {
  const get = (r: ApiRequest, label: string): any => {
    const a = api.get(apiKey(r));
    if (!a) { needApi(r); throw new NeedData({ kind: 'book', book: ('api:' + r.url) as never }); }
    if (!a.ok) throw new Error('API call to ' + label + ' failed with error: ' + (a.error || ('HTTP ' + a.status)));
    return JSON.parse(JSON.stringify(a.body === undefined ? {} : a.body));
  };
  const classroomNode = (chain: string[]): any => new Proxy(function () { /* node */ }, {
    get: (_t, prop: string) => {
      if (COLLECTION[prop]) return classroomNode(chain.concat(prop));
      const depth = chain.length;
      const label = 'classroom.' + chain.map((c) => COLLECTION[c].path).join('.') + '.' + prop;
      const path = (ids: unknown[], withLast: boolean) => chain.map((c, i) => COLLECTION[c].path + (i < depth - 1 || withLast ? '/' + seg(ids[i]) : '')).join('/');
      const scopes = COLLECTION[chain[depth - 1]].scopes;
      if (prop === 'list') return (...a: unknown[]) => get({ service: 'classroom', url: CLASSROOM + path(a, false) + queryString(a[depth - 1]), scopes }, label);
      if (prop === 'get') return (...a: unknown[]) => get({ service: 'classroom', url: CLASSROOM + path(a, true), scopes }, label);
      return (...a: unknown[]) => onWrite('Classroom ' + chain.join('.') + '.' + prop, a);
    },
  });
  const services = {
    Classroom: classroomNode([]),
    AdminReports: { Activities: { list: (userKey: string, app: string, o: unknown) => get({ service: 'reports', url: 'https://admin.googleapis.com/admin/reports/v1/activity/users/' + seg(userKey) + '/applications/' + seg(app) + queryString(o), scopes: [SCOPE.reports] }, 'reports.activities.list') } },
    AdminDirectory: { Users: { get: (userKey: string, o: unknown) => get({ service: 'directory', url: 'https://admin.googleapis.com/admin/directory/v1/users/' + seg(userKey) + queryString(o), scopes: [SCOPE.directory] }, 'directory.users.get') } },
  };
  return { get, classroomNode, services };
}

export function makeJobsRuntime(d: JobsRuntimeDeps): Record<string, unknown> {
  const base = makeRuntime({ ...d, isRosterHiddenStaffEmail_: () => false, apsTabAllowed_: () => true, isOnCallCoordinatorEmail_: () => false } as RuntimeDeps);
  const record = (kind: string, detail: string) => { if (d.writes.length < 2000) d.writes.push({ kind, detail: detail.slice(0, 300) }); };
  const { get, classroomNode } = googleReads(d.api, d.needApi, (kind, a) => {
    record(kind, JSON.stringify(a).slice(0, 300));
    return kind.endsWith('.remove') ? {} : Object.assign({ id: 'not-created-on-azure' }, (a[0] && typeof a[0] === 'object') ? a[0] : {});
  });
  const fetchGet = (url: string, opt: any): any => {
    const method = String((opt && opt.method) || 'get').toLowerCase();
    const u = String(url);
    const service = /^https:\/\/meet\.googleapis\.com\//.test(u) ? 'meet' : /^https:\/\/classroom\.googleapis\.com\//.test(u) ? 'classroom'
      : /^https:\/\/admin\.googleapis\.com\/admin\/reports\//.test(u) ? 'reports' : /^https:\/\/admin\.googleapis\.com\/admin\/directory\//.test(u) ? 'directory' : '';
    if (method !== 'get' || !service) { record('UrlFetchApp ' + method.toUpperCase(), u.split('?')[0]); return response(200, '{}'); }
    const scopes = service === 'meet' ? [SCOPE.meet] : service === 'reports' ? [SCOPE.reports] : service === 'directory' ? [SCOPE.directory] : [SCOPE.courses];
    const a = d.api.get(u);
    if (!a) { d.needApi({ service: service as ApiRequest['service'], url: u, scopes }); throw new NeedData({ kind: 'book', book: ('api:' + u) as never }); }
    // v0.65.1: a call that never reached Google (e.g. the service account may not use this scope) keeps its reason, so Code.gs's
    // Meet diagnostic says WHY ("HTTP 0 …: unauthorized_client …") instead of an empty body
    const body = a.body === undefined || a.body === null || a.body === '' ? (a.ok ? {} : { error: { message: String(a.error || 'no answer') } }) : a.body;
    const r = response(a.status, JSON.stringify(body));
    if (!a.ok && !(opt && opt.muteHttpExceptions)) throw new Error('Request failed for ' + u.split('?')[0] + ' returned code ' + a.status);
    return r;
  };
  const response = (code: number, text: string) => ({ getResponseCode: () => code, getContentText: () => text, getHeaders: () => ({}), getBlob: () => ({ getDataAsString: () => text }) });
  const triggerBuilder: any = new Proxy({}, { get: (_t, p) => (p === 'create' ? () => { record('ScriptApp.newTrigger', 'trigger not created on Azure'); return { getUniqueId: () => 'azure' }; } : () => triggerBuilder) });
  return Object.assign(base, {
    Date: frozenDate(d.runAt),
    ...(d.cache ? { CacheService: { getScriptCache: () => mapCache(d.cache!), getUserCache: () => mapCache(d.cache!), getDocumentCache: () => mapCache(d.cache!) } } : {}),
    Classroom: classroomNode([]),
    AdminReports: { Activities: { list: (userKey: string, app: string, o: unknown) => get({ service: 'reports', url: 'https://admin.googleapis.com/admin/reports/v1/activity/users/' + seg(userKey) + '/applications/' + seg(app) + queryString(o), scopes: [SCOPE.reports] }, 'reports.activities.list') } },
    AdminDirectory: { Users: { get: (userKey: string, o: unknown) => get({ service: 'directory', url: 'https://admin.googleapis.com/admin/directory/v1/users/' + seg(userKey) + queryString(o), scopes: [SCOPE.directory] }, 'directory.users.get') } },
    // v0.65.1: fetchAll asks for EVERY missing URL of the batch, then stops the pass once — before, each missing URL cost a whole
    // pass (30 classes' Meet spaces = 30 passes), so on a busy Friday / Saturday the live Meet check ran out of passes
    // ("too many passes") and every Classes card showed "Teacher: not known · Students: not known".
    UrlFetchApp: { fetch: fetchGet, fetchAll: (reqs: any[]) => {
      const list = (reqs || []).map((q) => ({ u: typeof q === 'string' ? q : q.url, q }));
      let missing: NeedData | null = null;
      for (const x of list) { try { fetchGet(x.u, x.q); } catch (e) { if (e instanceof NeedData) missing = missing || e; } }
      if (missing) throw missing;
      return list.map((x) => fetchGet(x.u, x.q));
    } },
    ScriptApp: { getOAuthToken: () => 'azure-service-account', getProjectTriggers: () => [], deleteTrigger: () => record('ScriptApp.deleteTrigger', ''), newTrigger: () => triggerBuilder,
      getService: () => ({ getUrl: () => '' }), AuthMode: {}, WeekDay: {} },
    MailApp: { sendEmail: (...a: any[]) => { record('Mail', String((a[0] && a[0].to) || a[0] || '') + ' — ' + String((a[0] && a[0].subject) || a[1] || '')); }, getRemainingDailyQuota: () => 1000 },
    // v0.29.1: Code.gs's own Gmail API sender — the shadow run records the email (Apps Script sends it); mail credentials stay in Apps Script
    apsGmailSend_: (name: string, m: any) => {
      record('Mail (' + String(name) + ')', [].concat((m && m.to) || []).join(', ') + ' — ' + String((m && m.subject) || ''));
      const last = d.writes[d.writes.length - 1], list = (x: unknown) => ([] as unknown[]).concat(x || []).map(String).filter(Boolean);
      if (last && m) last.mail = { name: String(name), to: list(m.to), cc: list(m.cc), bcc: list(m.bcc), replyTo: String(m.replyTo || ''), subject: String(m.subject || ''), html: String(m.html || m.htmlBody || ''), text: String(m.text || m.body || '') };
      return { ok: true, mode: 'AZURE_SHADOW' };
    },
    GmailApp: { sendEmail: (...a: any[]) => { record('Mail', String(a[0] || '') + ' — ' + String(a[1] || '')); } },
    DriveApp: new Proxy({}, { get: () => () => { throw new Error('Azure runtime: Drive is not used by the daily syncs on Azure yet.'); } }),
    DocumentApp: new Proxy({}, { get: () => () => { throw new Error('Azure runtime: Docs is not used by the daily syncs on Azure yet.'); } }),
    Drive: new Proxy({}, { get: () => new Proxy({}, { get: () => () => { throw new Error('Azure runtime: Drive is not used by the daily syncs on Azure yet.'); } }) }),
    Utilities: Object.assign({}, Utilities, { getUuid: () => randomUUID(), sleep: () => undefined }),
    // v0.29.1: the job's own log lines are kept for the report (each pass runs the job again — never repeated in the log)
    console: { log: () => undefined, info: () => undefined, warn: (m: unknown) => { if (d.logs && d.logs.length < 200) d.logs.push(String(m).slice(0, 200)); }, error: (m: unknown) => { if (d.logs && d.logs.length < 200) d.logs.push(String(m).slice(0, 200)); } },
    Logger: { log: () => undefined },
    HtmlService: { createHtmlOutput: () => ({}) }, ContentService: { createTextOutput: () => ({}) },
    People: {}, Gmail: {}, Calendar: {}, XmlService: {}, Charts: {}, Maps: {},
    Session: { getActiveUser: () => ({ getEmail: () => '' }), getEffectiveUser: () => ({ getEmail: () => '' }), getScriptTimeZone: () => 'America/New_York' },
  });
}
export { SnapWorkbook };
