/**
 * APS Dashboard on Azure — Phase 1 web server (Azure App Service, Node 22 LTS).
 *   GET  /            the dashboard page; also the Google sign-in callback (?code=&state=), as Code.gs doGet
 *   POST /api/run/:fn  the google.script.run replacement (see src/api/registry.ts)
 *   GET  /healthz     liveness for App Service health checks (no data, no secrets)
 *   GET  /dev/login   LOCAL DEVELOPMENT ONLY (DEV_LOGIN=1, refused in Azure)
 */
import express, { type Request, type Response, type NextFunction } from 'express';
import compression from 'compression';
import { responseCache } from './api/responseCache';
import { PerfMonitor } from './api/perf';
import { READS2 } from './api/endpoints/reads';
import { registerAttendanceInsights } from './api/endpoints/attendanceInsights';
import { registerTranscript } from './api/endpoints/transcript';
import { registerWorkspace } from './api/endpoints/workspace';
import { MssqlWorkspaceStore, MemoryWorkspaceStore } from './workspace/store';
import { googleDirectory } from './workspace/google';
import { zohoStudentIndex } from './workspace/zoho';
import { registerWeeklyConfirm } from './api/endpoints/weeklyConfirm';
import { registerAvailText } from './api/endpoints/availText';
import { registerLiveBoard } from './api/endpoints/liveBoard';
import { registerAttExport } from './api/endpoints/attExport';
import { registerContact } from './api/endpoints/contact';
import { webhookSignatureOk, whatsappMissing, sendWhatsAppAuthCode } from './whatsapp/core';
import { whatsappWebhook } from './whatsapp/webhook';
import { WhatsAppAuto } from './whatsapp/auto';
import { ContactService } from './contact/service';
import { MemoryContactStore, MssqlContactStore } from './contact/store';
import { ParticipationService } from './participation/service';
import { MssqlWaStore, MemoryWaStore } from './participation/store';
import { planWithScope } from './participation/plan';
import { OnCallLink } from './participation/onCallLink';
import { gasRun } from './api/endpoints/classes';
import { hmvpRows } from './auth/roles';
import { G as GC } from './gas/classes.generated';
import { registerCommunity } from './api/endpoints/community';
import { registerStudentSummary } from './api/endpoints/studentSummary';
import { registerManagementReports } from './api/endpoints/managementReports';
import { registerOnlineNow } from './api/endpoints/onlineNow';
import { MssqlCommunityStore, MemoryCommunityStore } from './community/store';
import { COMMUNITY_ART, AVVAIYAR_PORTRAIT_JPEG } from './community/art';
import { renderErrorPage, errorRef, kindForStatus, sanitizeForLog, ERRORS, type ErrorKind } from './web/errorPage';
import { BrandLogo } from './web/brand';
import { registerSmoke } from './api/endpoints/smoke';
import { MssqlTranscriptStore, MemoryTranscriptStore } from './transcript/store';
import { zohoParentFinder } from './transcript/parentEmail';
import { ATTENDANCE_READS, MAIN_SHEETS, ATTENDANCE_SHEETS } from './api/endpoints/classes';
import { LearnedPersistence, MssqlAppState, warmUp } from './gas/learnedStore';
import type { ApiGate } from './google/apiGate';
import * as path from 'path';
import { loadConfig, configProblems, configWarnings, type AppConfig } from './config';
import { FixtureDataSource, SheetsDataSource } from './data/sources';
import { LoopBusy } from './api/loopBusy';
import { bridgeUsable, bridgeCall, secretFingerprint, AppsScriptLiveSource, EmptyLiveSource, FixtureLiveSource } from './live/liveSource';
import { BridgeHeartbeat, NoopHeartbeat } from './live/heartbeat';
import { registerWrites } from './api/endpoints/writes';
import { mountReverseBridge } from './api/bridge';
import { mountAgentApi } from './api/agentApi';
import { registerSuga, sugaReady } from './api/endpoints/suga';
import { registerAttendanceSql } from './api/endpoints/attendanceSql';
import { AttendanceSql, MssqlAttStore } from './db/attendanceSql';
import { AttendanceOwnerSync, ownerDeps, ATT_JOB } from './db/attendanceOwner';
import { zohoProxyFor } from './zoho/zohoProxy';
import { NativeWriter, NATIVE_WRITES, bridgeJobWrites, freshSource } from './jobs/nativeWrite';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const APP_VERSION: string = (() => { try { return String(require(path.join(__dirname, '..', '..', 'package.json')).version || ''); } catch { return ''; } })();
import { DurableSessionStore, MssqlSessionDb } from './auth/sqlSessions';
import { ChatOwner, readChatSheet } from './db/chatOwner';
import { BridgeClassLive } from './live/classLive';
import { NativeClassLive, RoutedClassLive } from './live/nativeClassLive';
import { MssqlLiveMirror } from './db/liveMirror';
import { JobScheduler, MssqlJobStore, bridgeJobRunner, parseJobList } from './jobs/scheduler';
import { MssqlChatStore } from './db/chatStore';
import { DbBackedDataSource } from './db/dbData';
import { TablesOwner } from './db/tablesOwner';
import { bridgeMirror } from './db/tablesSave';
import { backgroundSource } from './data/background';
import { MssqlSheetStore } from './db/sheetStore';
import { startDatabase, startCopies } from './db/start';
import type { FetchLike } from './live/liveSource';
import { serviceAccountTokenProvider } from './google/serviceAccount';
import { MemorySessionStore } from './auth/sessions';
import { googleAuth, StateNonces } from './auth/google';
import { Registry } from './api/registry';
import { registerCore } from './api/endpoints/core';
import { registerClasses } from './api/endpoints/classes';
import { registerReads2, registerDeploymentInfo } from './api/endpoints/reads';
import { DashboardPage } from './web/render';
import { signInWithClaims, type AppContext, type SignInResult } from './app/context';
import { describeGoogleError } from './google/diagnose';
import { createMailSender, checkMail } from './mail/gmailSender';
import { registerParallelRun, MssqlFeedbackStore, readinessLines, type ReadinessFacts } from './parallel/parallelRun';
import { ShadowComparer, MssqlShadowStore, bridgeAppsScriptRunner } from './parallel/shadow';
import { TimedJobScheduler, bridgeScheduleSource, parseTimedList } from './jobs/timed';
import { NativeShadow, MssqlShadowRunStore, noteUserActivity } from './jobs/nativeShadow';
import { googleApiFetcher } from './jobs/nativeJobs';
import { parseNativeList } from './jobs/nativeJobs';
import { MailJobRunner, MssqlMailJobStore, liveMailJobDeps, parseMailJobList } from './mail/mailJobs';

/** v0.24.0 (performance #2): read screens Azure answers itself whose answers may be reused for PERF_CACHE_SECONDS.
 *  Not: the class cards (they also record "online now"), the realtime check, chat, anything passed through to Apps Script. */
/** v0.53.0 (performance): the slow read screens (measured: exam paper monitoring ~38 s, a teacher's grades ~10 s) shown at once from
 *  the person's last answer (≤ PERF_SWR_SECONDS old) while a fresh one is fetched. Never live class status (that stays live). */
export const SWR_NAMES = ['getExamQuestionPaperMonitoring', 'getGradingData', 'getAssignmentMonitoring', 'getAssignmentHealthCard'];
export function cacheableNames(): string[] {
  return Array.from(new Set((Object.values(READS2).flat() as string[]).concat(ATTENDANCE_READS, ['getDirectoryIndex', 'getClassTeacherAvailabilityView', 'getAccessControl', 'getMyCountryPreference'])));
}

export function buildRegistry(fetchImpl?: FetchLike): Registry {
  const reg = new Registry();
  registerCore(reg);
  registerClasses(reg);
  registerReads2(reg);
  registerDeploymentInfo(reg); // v0.31.0
  registerWrites(reg, fetchImpl); // write phase step 1: Admin settings saves → Apps Script (signed bridge)
  registerParallelRun(reg); // v0.21.0: azureReportDifference (parallel run)
  registerAttendanceInsights(reg); // v0.45.0: Ask Suga operational answers
  registerTranscript(reg); // v0.46.0: Student Transcript
  registerWorkspace(reg); // v0.58.0: Google Workspace User Management
  registerWeeklyConfirm(reg); // v0.59.0: Weekly Availability Participation & Confirmation
  registerAvailText(reg); // v0.63.0: Availability Text Follow-up (Administration ▾)
  registerContact(reg); // v0.65.0: Contact & Emergency Information
  registerLiveBoard(reg); // v0.67.0: Live Class Board (Classes & Teaching ▾)
  registerAttExport(reg); // v0.67.3: Weekly Attendance export (PDF laid out on the server)
  registerSmoke(reg); // v0.47.0: go-live smoke test (Admin)
  registerCommunity(reg); // v0.49.0: Community & Culture card
  registerStudentSummary(reg); // v0.52.0: one student's grades + attendance for Ask Suga (staff)
  registerManagementReports(reg); // v0.52.0: continuous absence + Daily Class Summary report for Ask Suga
  registerOnlineNow(reg); // v0.54.0: online now by role (Admin / Super Admin)
  registerSuga(reg, fetchImpl); // v0.38.0: Agent Suga chat panel (sugaChat / sugaChatStatus)
  registerAttendanceSql(reg); // v0.40.0: attendance week sheets in Azure SQL (attendanceSqlStatus / attendanceSqlCheckNow, Admin only)
  return reg;
}

/** The bridge is used only with the real /exec address and a long enough secret (config warnings say why not). */
export { bridgeUsable };

export function createContext(cfg: AppConfig): AppContext {
  const sheetsData = cfg.dataMode === 'fixture' ? FixtureDataSource.fromFile(cfg.fixturePath) : new SheetsDataSource(cfg, serviceAccountTokenProvider(cfg));
  // Database pilot (v0.11.0): Special Classes read from Azure SQL when SQL_SERVER + SQL_DATABASE are set (else Google Sheets only).
  const data = cfg.dataMode === 'sheets' && cfg.sqlServer && cfg.sqlDatabase ? new DbBackedDataSource(sheetsData, new MssqlSheetStore(cfg.sqlServer, cfg.sqlDatabase)) : sheetsData;
  const live = cfg.dataMode === 'fixture' ? FixtureLiveSource.fromFile(cfg.fixturePath)
    : bridgeUsable(cfg) ? (data instanceof DbBackedDataSource
      ? new AppsScriptLiveSource(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret).useMirror(new MssqlLiveMirror(() => (data.storeRef() as unknown as MssqlSheetStore).connectPool())) // v0.17.0 settings copy
      : new AppsScriptLiveSource(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret)) : new EmptyLiveSource();
  const heartbeat = cfg.dataMode !== 'fixture' && cfg.heartbeatEnabled && bridgeUsable(cfg) ? new BridgeHeartbeat(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret) : new NoopHeartbeat();
  // Phase 3 step 1 (v0.15.0): sign-ins kept in Azure SQL (same connection pool) so restarts / deploys / a second instance keep them.
  const sessions = data instanceof DbBackedDataSource && cfg.sessionStore === 'sql'
    ? new DurableSessionStore(new MssqlSessionDb(() => (data.storeRef() as unknown as MssqlSheetStore).connectPool()), cfg.sessionTtlSeconds)
    : new MemorySessionStore(cfg.sessionTtlSeconds);
  // Phase 3 step 4 (v0.16.0): chat owned by Azure SQL; a post made here tells Apps Script (forward bridge "chatChanged").
  const chat = data instanceof DbBackedDataSource && cfg.chatOwner === 'azure'
    ? new ChatOwner(new MssqlChatStore(() => (data.storeRef() as unknown as MssqlSheetStore).connectPool()),
        async () => { if (bridgeUsable(cfg)) await bridgeCall(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret, { action: 'chatChanged', v: 1 }, fetch as unknown as FetchLike, Date.now, 15_000).catch((e: unknown) => console.warn('[Chat] Apps Script not told about the new message: ' + String((e as Error).message).slice(0, 40))); })
    : undefined;
  // v0.30.0: AZURE_CLASS_LIVE = on → Apps Script's answer; compare → also worked out on Azure and compared; native → Azure's own
  let ctxRef: AppContext | null = null;
  const appsLive = cfg.dataMode !== 'fixture' && cfg.classLiveEnabled && cfg.classLiveMode !== 'azure' && bridgeUsable(cfg) ? new BridgeClassLive(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret) : null;
  const nativeLive = cfg.dataMode !== 'fixture' && (cfg.classLiveMode === 'compare' || cfg.classLiveMode === 'native' || cfg.classLiveMode === 'azure') && cfg.serviceAccountJson
    ? new NativeClassLive({ ctx: () => ctxRef as AppContext, tokens: serviceAccountTokenProvider(cfg), primaryOnly: cfg.classLiveMode === 'azure' }) : null;
  const classLive = appsLive || nativeLive ? new RoutedClassLive(cfg.classLiveMode, appsLive, nativeLive) : undefined;
  const feedback = data instanceof DbBackedDataSource ? new MssqlFeedbackStore(() => (data.storeRef() as unknown as MssqlSheetStore).connectPool()) : undefined;
  // v0.27.0 (Phase 5 step 2): tables owned by Azure SQL; every save mirrored to the Google Sheet through Apps Script (backup)
  let tables: TablesOwner | undefined;
  if (cfg.tablesOwned.length && data instanceof DbBackedDataSource) {
    if (bridgeUsable(cfg)) { tables = new TablesOwner(data.storeRef() as unknown as import('./db/sheetStore').OwnedStore, bridgeMirror(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret), cfg.tablesOwned); data.tables = tables;
      // v0.44.0 — attendance step 4: attendance reads only from Azure SQL (ATT_READS_SQL=on); needs attendance in TABLES_OWNER
      if (cfg.attReadsSql) { data.attGuard = true; console.log(cfg.tablesOwned.indexOf('attendance') > -1 ? '[Attendance] reads only from Azure SQL (ATT_READS_SQL=on): never from the Google mirror; after a restart a read waits up to 20 s.' : '[Attendance] ATT_READS_SQL=on has no effect: attendance is not in TABLES_OWNER (step 3 first).'); }
    }
    else console.warn('[Tables] TABLES_OWNER is set but the Apps Script bridge is not — without it the Google Sheet backup could not be kept current, so Apps Script keeps owning these tables.');
  }
  const out: AppContext = { cfg, data, live, heartbeat, sessions, chat, classLive, feedback, tables, google: googleAuth(cfg), nonces: new StateNonces(600_000, Date.now, StateNonces.keyFromSecret(cfg.oauthClientSecret)) } as AppContext;
  if (cfg.dataMode !== 'fixture' && cfg.serviceAccountJson) out.googleFetch = googleApiFetcher(serviceAccountTokenProvider(cfg)); // v0.35.0: Classroom reads of the copied screens
  ctxRef = out;
  return out;
}

/** Start-up self-check of the Apps Script live-data bridge (Phase 3): key counts only, never names' values. */
export async function checkLiveBridge(ctx: AppContext, log: (m: string) => void = console.log): Promise<boolean> {
  if (ctx.cfg.dataMode === 'fixture') return true;
  if (!bridgeUsable(ctx.cfg)) { log('[Live] Apps Script bridge not configured — live data (online now, last login, class status, on-call banner) is empty.'); return false; }
  const s = await ctx.live.get(); const st = ctx.live.status();
  if (st.ok) log(`[Live] Apps Script bridge OK — ${Object.keys(s.script).length} Script + ${Object.keys(s.user).length} User Properties (allow-listed).`);
  else log('[Live] Apps Script bridge FAILED: ' + (st.error || 'unknown') + ' — see the guide, section Logs.');
  // v0.8.3: BAD_SIGNATURE = the two copies of the secret differ — log length + fingerprint (never the value) to compare
  // with Apps Script ONE_TIME_azureBridgeFingerprint.
  if (!st.ok && /BAD_SIGNATURE/.test(st.error || '')) log(`[Live] Azure's secret: ${ctx.cfg.appsScriptBridgeSecret.length} characters, fingerprint ${secretFingerprint(ctx.cfg.appsScriptBridgeSecret)} — run ONE_TIME_azureBridgeFingerprint in Apps Script: both must be the same, else put the Apps Script value into Key Vault (New Version).`);
  return st.ok;
}

/** Start-up self-check: one read of the class list, so the log says at once whether Google access works and, if not,
 *  what to fix — instead of waiting for someone's sign-in to fail. Never blocks start-up; never logs data or keys. */
export async function checkGoogleAccess(ctx: AppContext, log: (m: string) => void = console.log): Promise<boolean> {
  if (ctx.cfg.dataMode !== 'sheets') return true;
  try {
    const courses = await ctx.data.readCourses();
    log(`[Google] Sheet check OK — ${courses.length} classes readable.`);
    return true;
  } catch (e) {
    log('[Google] Sheet check FAILED: ' + describeGoogleError(e));
    return false;
  }
}

export function createApp(ctx: AppContext, page: DashboardPage | null, reg: Registry = buildRegistry()): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(compression({ threshold: 1024 })); // v0.24.0 (performance #3): gzip / brotli — the page 1.4 MB → ~250 KB
  app.set('trust proxy', 1); // App Service front end
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api/')) noteUserActivity(); // v0.29.1: heavy background work waits for a quiet moment
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://namaps.org https://*.namaps.org");
    if (ctx.cfg.env === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });

  // v0.67.0 WhatsApp webhook (Meta → Azure): GET = Meta's one-time check (APS_WHATSAPP_VERIFY_TOKEN); POST = signed events
  // (X-Hub-Signature-256 with APS_WHATSAPP_APP_SECRET, checked on the raw body before anything is read). Teachers' ✅ / ❌ answers.
  app.get('/webhooks/whatsapp', (req: Request, res: Response) => {
    const w = ctx.cfg.whatsapp, q = req.query as Record<string, unknown>;
    if (w.verifyToken && q['hub.mode'] === 'subscribe' && String(q['hub.verify_token'] || '') === w.verifyToken) { res.type('text/plain').send(String(q['hub.challenge'] || '').slice(0, 200)); return; }
    res.sendStatus(403);
  });
  app.post('/webhooks/whatsapp', express.raw({ type: '*/*', limit: '1mb' }), (req: Request, res: Response) => {
    const w = ctx.cfg.whatsapp;
    if (!webhookSignatureOk(w.appSecret, req.body as Buffer, req.get('x-hub-signature-256'))) { res.sendStatus(401); return; }
    res.sendStatus(200); // Meta wants a quick answer; the work happens after
    let body: unknown = null; try { body = JSON.parse((req.body as Buffer).toString('utf8')); } catch { return; }
    void whatsappWebhook(ctx, reg, body).catch((e) => console.warn('[WhatsApp] webhook failed: ' + String((e as Error).message || e).slice(0, 160)));
  });

  // v0.17.1: the running version, so a wrong deployment is seen at once (https://<app>/healthz)
  app.get('/healthz', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ ok: true, phase: 1, version: APP_VERSION, contact: !!ctx.contact }); }); // v0.65.1: contact = Contact & Emergency Information is on (no values)
  // v0.49.1: Community & Culture pictures served from the code (src/community/art.ts) — before the static folder, so an old
  // public/community/*.svg copy is never used. Fixed names only; plain SVG; the browser may keep them a day.
  const avvaiyarJpeg = Buffer.from(AVVAIYAR_PORTRAIT_JPEG, 'base64'); // v0.51.1: the APS-supplied Avvaiyar portrait
  app.get('/community/avvaiyar.jpg', (_req, res) => { res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'public, max-age=86400'); res.send(avvaiyarJpeg); });
  app.get('/community/:name.svg', (req: Request, res: Response, next: NextFunction) => {
    const svg = Object.prototype.hasOwnProperty.call(COMMUNITY_ART, req.params.name) ? COMMUNITY_ART[req.params.name] : '';
    if (!svg) return next();
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8'); res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox"); res.send(svg);
  });
  // v0.51.0 branded error pages: the official logo, /error/<code> (preview + the page Azure's own error pages point to)
  const publicDir = path.join(__dirname, '..', '..', 'public');
  const brand = new BrandLogo(publicDir, ctx.cfg.transcriptLogoUrl);
  app.get('/brand/aps-logo', async (_req, res) => {
    const l = await brand.get();
    if (!l) { res.status(404).end(); return; }
    res.setHeader('Content-Type', l.type); res.setHeader('Cache-Control', 'public, max-age=86400'); res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.send(l.body);
  });
  const errorPage = (kind: ErrorKind, ref?: string) => renderErrorPage(kind, { ref, supportEmail: ctx.cfg.supportEmail, supportUrl: ctx.cfg.supportUrl });
  app.get('/error/:code', (req, res) => {
    const k = (Object.prototype.hasOwnProperty.call(ERRORS, req.params.code) ? req.params.code : '404') as ErrorKind;
    res.setHeader('Cache-Control', 'no-store'); res.status(ERRORS[k].status || 200).type('html').send(errorPage(k));
  });
  // v0.51.0 ErrorLoggingService (server side): the dashboard reports a failure with its reference ID; logged sanitized, rate-limited
  const clientErrHits = new Map<string, { n: number; at: number }>();
  app.post('/api/client-error', express.json({ limit: '8kb' }), (req, res) => {
    const ip = String(req.ip || ''), t = Date.now(), h = clientErrHits.get(ip);
    if (h && t - h.at < 60_000 && h.n >= 30) { res.status(429).end(); return; }
    clientErrHits.set(ip, h && t - h.at < 60_000 ? { n: h.n + 1, at: h.at } : { n: 1, at: t });
    if (clientErrHits.size > 5000) clientErrHits.clear();
    const b: any = req.body && typeof req.body === 'object' ? req.body : {};
    const ref = /^APS-ERR-\d{8}-[A-Z0-9]{6,10}$/.test(String(b.ref || '')) ? String(b.ref) : errorRef();
    console.warn('[ClientError] ref=' + ref + ' kind=' + sanitizeForLog(b.kind).slice(0, 20) + ' status=' + (Number(b.status) || 0) + ' call=' + sanitizeForLog(b.fn).replace(/[^A-Za-z0-9_]/g, '').slice(0, 60)
      + ' page=' + sanitizeForLog(b.page).slice(0, 60) + ' msg=' + sanitizeForLog(b.message).slice(0, 200));
    res.status(204).end();
  });
  app.use(express.static(path.join(__dirname, '..', '..', 'public'), { index: false, maxAge: '1h', etag: true })); // v0.24.0 (performance #4)

  const TICKET_RE = /^APS-\d{8}-\d{4,6}$/;
  const sendPage = (res: Response, result: SignInResult | null, ticket: string | null = null) => {
    if (!page) { res.status(503).send('Dashboard page not deployed.'); return; }
    let authUrl = '#';
    try { authUrl = ctx.google.authUrl(ctx.nonces.issue(ticket)); } catch (e) { authUrl = '#'; }
    const boot = result && result.ok ? { token: result.token, user: result.user, error: null }
      : { token: null, user: null, error: result ? { code: result.code, ...(result.message ? { message: result.message } : {}) } : null };
    res.setHeader('Cache-Control', 'no-store');
    const parallel = ctx.cfg.parallelRunOn ? { officialUrl: ctx.cfg.parallelRunOfficialUrl || ctx.cfg.appsScriptBridgeUrl }
      : ctx.cfg.reportProblems ? { officialUrl: '', mode: 'live' as const } : null; // v0.25.2: live "Report a problem"
    res.type('html').send(page.render({ authUrl, ...boot, ticket, parallel, suga: sugaReady(ctx), attSql: !!ctx.attSql, transcript: !!ctx.transcript, workspace: !!ctx.workspace, weeklyConfirm: !!ctx.participation, availText: !!ctx.participation && ctx.cfg.availabilityText.enabled, contact: !!ctx.contact, liveBoard: true, attExport: true, nav: ctx.cfg.navV2, assetTag: APP_VERSION, lang: !!ctx.cfg.langToggle, community: !!ctx.community, processing: ctx.cfg.globalProcessing ? { portrait: ctx.cfg.processingPortraitUrl } : null, errors: ctx.cfg.errorNotices, header: (ctx.cfg.headerV2 || ctx.cfg.onlineNow) ? { hero: ctx.cfg.headerV2, online: ctx.cfg.onlineNow } : null, smoke: ctx.cfg.smokeAccounts.length > 0 })); // v0.38.0: chat panel script; v0.40.0: attendance SQL panel
  };

  app.get('/', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const tk = String(req.query.ticket || '').trim().toUpperCase();
    let ticket: string | null = TICKET_RE.test(tk) ? tk : null;
    if (code) {
      let result: SignInResult;
      try {
        const st = ctx.nonces.take(typeof req.query.state === 'string' ? req.query.state : '');
        if (st.ticket) ticket = st.ticket;
        // v0.23.5: a genuine sign-in link that only went stale (the page stayed open > 10 min, a reload, the back button, a
        // restart during a deploy) restarts the Google sign-in ONCE with a fresh link instead of showing a warning. Google
        // usually completes it at once (already signed in). A second failure, or a link that is not ours, shows the message.
        if (!st.ok && (st.reason === 'expired' || st.reason === 'used') && !st.again) {
          let to = '#';
          try { to = ctx.google.authUrl(ctx.nonces.issue(ticket, true)); } catch { to = '#'; }
          if (to !== '#') { res.setHeader('Cache-Control', 'no-store'); res.redirect(302, to); return; }
        }
        if (!st.ok) {
          result = { ok: false, code: 'invalid_token', message: 'This sign-in link has expired. Please sign in again.' };
        } else {
          result = await signInWithClaims(ctx, await ctx.google.exchangeAndVerify(code));
        }
      } catch (e) {
        result = { ok: false, code: 'invalid_token', message: String((e as Error).message || e).slice(0, 300) };
      }
      sendPage(res, result, ticket);
      return;
    }
    sendPage(res, oauthError ? { ok: false, code: 'cancelled' } : null, ticket);
  });

  if (ctx.cfg.devLogin && !ctx.cfg.runningInAzure && ctx.cfg.env !== 'production') {
    app.get('/dev/login', async (req, res) => {
      const email = String(req.query.email || '');
      const result = await signInWithClaims(ctx, { email, email_verified: true });
      sendPage(res, result);
    });
  }

  mountReverseBridge(app, ctx); // v0.13.0: Apps Script → Azure (Special Classes owned by Azure SQL)
  mountAgentApi(app, ctx, reg); // v0.37.0: Agent Suga reads (AGENT_SUGA_SECRET; off when not set)

  app.post('/api/run/:fn', express.json({ limit: '25mb' }) /* v0.14.0: uploads go through */, async (req, res, next) => {
    try {
      const out = await reg.call(ctx, req.params.fn, req.body && req.body.args);
      res.setHeader('Cache-Control', 'no-store');
      res.json(out);
    } catch (e) { next(e); } // v0.51.0: never an unhandled rejection — the GlobalErrorHandler answers with a reference ID
  });

  // v0.51.0 NotFoundPageComponent: unknown addresses get the branded 404 page (API callers get JSON)
  app.use((req: Request, res: Response) => {
    if (req.path.startsWith('/api/')) { res.status(404).json({ err: 'Not found.' }); return; }
    if (req.method === 'GET' && req.accepts(['html', 'json']) === 'html') { res.setHeader('Cache-Control', 'no-store'); res.status(404).type('html').send(errorPage('404')); return; }
    res.status(404).type('text').send('Not found.');
  });

  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    // v0.23.1: the browser closed / left the page while sending (body parser 'request.aborted') — nothing failed on the server
    if ((err as { type?: string }).type === 'request.aborted' || /request aborted/i.test(String(err && err.message))) {
      console.log('[Server] the browser stopped sending a request before it finished (page closed or reloaded) — ' + String(req.path).slice(0, 60) + '; nothing was run.');
      if (!res.headersSent) res.status(400).end();
      return;
    }
    // v0.51.0 GlobalErrorHandler: one reference ID, a sanitized log line (never the stack, tokens or settings), a branded page
    // for page requests and the same JSON shape as before for API calls (4xx: 'Bad request.' as before).
    const raw = Number((err as { status?: number; statusCode?: number }).status || (err as { statusCode?: number }).statusCode || 0);
    const status = raw >= 400 && raw < 600 ? raw : (err as { type?: string }).type ? 400 : 500;
    const ref = errorRef();
    console.error('[Error] ref=' + ref + ' status=' + status + ' ' + req.method + ' ' + sanitizeForLog(req.path).slice(0, 80) + ' — ' + sanitizeForLog(err && err.message));
    if (res.headersSent) return;
    if (req.path.startsWith('/api/') || req.accepts(['json', 'html']) !== 'html') {
      res.status(status).json(status < 500 ? { err: status === 413 ? 'The upload is too large.' : 'Bad request.' } /* same answer as before; the ref is in the log */ : { err: 'Something went wrong on the server. Please try again. (Reference ' + ref + ')', ref });
      return;
    }
    res.setHeader('Cache-Control', 'no-store'); res.status(status).type('html').send(errorPage(kindForStatus(status), ref));
  });
  return app;
}

if (require.main === module) {
  const cfg = loadConfig();
  const problems = configProblems(cfg);
  if (problems.length) {
    console.error('[Config] cannot start:\n - ' + problems.join('\n - '));
    process.exit(1);
  }
  for (const w of configWarnings(cfg)) console.warn('[Config] ' + w);
  const page = new DashboardPage(path.resolve(cfg.dashboardHtmlPath), { theme: cfg.theme }); // v0.25.0 APS theme
  const ctx = createContext(cfg);
  if (ctx.live instanceof AppsScriptLiveSource) ctx.live.startWarm(); // v0.62.0: live snapshot kept fresh in the background while people use the dashboard
  const reg = buildRegistry();
  let copySyncs: { takeStats(): string }[] = []; // v0.24.2: copy timings for the hourly [Perf] line
  { // v0.24.0: performance — reused answers (#2) + measurement (#7)
    responseCache.ttlMs = cfg.perfCacheSeconds * 1000;
    if (cfg.perfCacheSeconds > 0) { reg.cache = responseCache; for (const n of cacheableNames()) reg.cacheable.add(n); }
    responseCache.swrMaxMs = cfg.perfSwrSeconds * 1000; // v0.53.0
    if (cfg.perfSwrSeconds > 0) { reg.cache = responseCache; for (const n of SWR_NAMES) if (reg.has(n)) reg.swrNames.add(n); }
    const perf = new PerfMonitor(); perf.start();
    const busy = new LoopBusy(); busy.start(); // v0.62.0
    { // v0.24.1: the hourly line also says how many Google Sheets calls were made for people vs background, and how long people waited
      const inner = ctx.data instanceof DbBackedDataSource ? ctx.data.innerSource() : ctx.data;
      const gate = (inner as unknown as { gate?: ApiGate }).gate;
      perf.extra = () => [gate && typeof gate.takeStats === 'function' ? gate.takeStats() : '', copySyncs.length ? 'database copies: ' + copySyncs.map((c) => c.takeStats()).join('; ') : '',
        busy.takeStats(), (() => { const m = process.memoryUsage(); return 'memory: ' + Math.round(m.rss / 1048576) + ' MB in use, JavaScript heap ' + Math.round(m.heapUsed / 1048576) + ' MB'; })()].filter(Boolean).join(' | '); // v0.29.1: memory (the container was "Killed" twice)
    }
    reg.addObserver((_c, name, _a, out, ms, cached, info) => perf.record(name, ms, !('err' in out), !!cached, () => { // v0.24.2: where the time went (only for slow calls)
      let kb = 0; try { kb = Math.round(JSON.stringify(out).length / 1024); } catch { /* size unknown */ }
      const live = info && info.liveMs ? ', waiting for Apps Script ' + (info.liveMs / 1000).toFixed(1) + ' s' : ''; // v0.62.0
      return 'waiting for data ' + ((info ? info.dataMs : 0) / 1000).toFixed(1) + ' s' + live + ', ' + (info ? info.runs : 0) + ' run(s), answer ' + kb + ' KB, server busy ' + (busy.maxMs(ms) / 1000).toFixed(1) + ' s';
    }));
    console.log('[Perf] measuring every screen ([Perf] hourly summary); answers reused ' + (cfg.perfCacheSeconds > 0 ? cfg.perfCacheSeconds + ' s for ' + reg.cacheable.size + ' read screens' : 'OFF (PERF_CACHE_SECONDS=0)') + '; slow screens shown at once and refreshed in the background ' + (cfg.perfSwrSeconds > 0 ? '(≤ ' + cfg.perfSwrSeconds + ' s old, ' + reg.swrNames.size + ' screens)' : 'OFF (PERF_SWR_SECONDS=0)') + '; responses compressed.');
  }
  if (cfg.shadowSample > 0 && bridgeUsable(cfg) && ctx.data instanceof DbBackedDataSource) { // v0.22.0: shadow comparison (parallel run)
    const db = ctx.data; let ignore: RegExp | null = null;
    try { ignore = cfg.shadowIgnore ? new RegExp(cfg.shadowIgnore) : null; } catch { console.warn('[Shadow] SHADOW_IGNORE is not a valid pattern — nothing ignored.'); }
    const sc = new ShadowComparer(reg, bridgeAppsScriptRunner(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret), new MssqlShadowStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()),
      { samplePct: cfg.shadowSample, dailyCap: cfg.shadowDailyCap, ignore });
    reg.addObserver(sc.observe); sc.start();
  } else if (cfg.shadowSample > 0) console.warn('[Shadow] SHADOW_SAMPLE is set but the Apps Script bridge or Azure SQL is not — no comparison.');
  const app = createApp(ctx, page, reg);
  app.listen(cfg.port, () => {
    console.log(`[Server] APS Dashboard (Azure) v${APP_VERSION} listening on ${cfg.port} — data: ${cfg.dataMode}`);
    { const z = zohoProxyFor(cfg); console.log('[Zoho] Zoho CRM on Azure: ' + z.describe() + (z.configured() ? ' — the Zoho CRM Sync screens use it when Apps Script has ZOHO_VIA_AZURE=on (r157).' : ' — set ZOHO_CLIENT_ID / ZOHO_CLIENT_SECRET / ZOHO_REFRESH_TOKEN (Key Vault) to use it.')); } // v0.42.0
    const facts: ReadinessFacts = { googleOk: null, bridgeOk: false, sessionsSql: ctx.sessions instanceof DurableSessionStore, chatReady: null, classLiveError: null,
      jobs: [], timedJobs: [], mailOk: null, mailJobs: [], mailJobsPreview: !!cfg.mailJobsPreviewTo, dbCopy: cfg.dbCopyBooks, dbReads: cfg.dbReadBooks, feedbackReady: !!ctx.feedback };
    void checkGoogleAccess(ctx).then((ok) => { facts.googleOk = ok; });
    void checkLiveBridge(ctx).then((ok) => { facts.bridgeOk = ok; });
    const primary = () => { void ctx.live.get().then((l) => { facts.azurePrimary = String(l.script.AZURE_PRIMARY || '').trim().toLowerCase(); }).catch(() => undefined); };
    primary(); setInterval(primary, 3_600_000).unref?.(); // v0.34.0: Apps Script's AZURE_PRIMARY for the readiness block
    if (ctx.classLive instanceof RoutedClassLive) { // v0.30.0
      const rl = ctx.classLive;
      if (rl.native && (rl.mode === 'azure' || rl.mode === 'native')) { rl.native.start(); console.log('[Live] one central Google Meet check for the whole server (every 45 s while a class is in its Meet window, every 5 min otherwise); screens only read its answer.'); } // v0.65.1
      if (rl.mode === 'azure') console.log('[Live] live Google Meet class status: worked out on AZURE ONLY (Meet audit log + Meet REST, service account) — Apps Script is not asked; "Teacher joined" = the class\'s Primary Teacher only' + (rl.native ? '.' : ' — NOT POSSIBLE: GOOGLE_SERVICE_ACCOUNT_JSON is not set (cards use the schedule-based status).'));
      if (rl.mode === 'compare' || rl.mode === 'native') {
        console.log('[Live] live Google Meet class status: ' + (rl.mode === 'native' ? 'worked out on Azure (Meet audit log + Meet REST, service account); Apps Script\'s answer only while Azure\'s is not available'
          : 'Apps Script\'s answer is shown; Azure works it out too and compares (hourly "[Live] native vs Apps Script" line)') + (rl.native ? '.' : ' — NOT POSSIBLE: GOOGLE_SERVICE_ACCOUNT_JSON is not set.'));
        setInterval(() => rl.hourly(), 3_600_000).unref?.();
      }
    }
    { // v0.21.0: parallel-run readiness — one block ~90 s after start, then daily
      const report = () => {
        facts.chatReady = ctx.chat ? ctx.chat.ready : null;
        facts.tablesOwned = ctx.tables ? cfg.tablesOwned : []; // v0.34.0
        facts.classLiveError = ctx.classLive ? ((ctx.classLive as unknown as { error?: string }).error || null) : 'not configured';
        console.log('[ParallelRun] readiness (v' + APP_VERSION + '):\n  ' + readinessLines(cfg, facts).join('\n  '));
      };
      setTimeout(report, 90_000).unref?.(); setInterval(report, 86_400_000).unref?.();
    }
    { // Phase 4 step 3 (v0.19.0): email From donotreply@ sent by Azure (AZURE_MAIL=on) — sign-in check + optional test email
      const mail = createMailSender(cfg);
      if (mail) void checkMail(mail, cfg, APP_VERSION).then((ok) => { facts.mailOk = ok; });
      // Phase 4 step 4 (v0.20.0): email jobs built and sent by Azure (AZURE_MAIL_JOBS; preview with MAIL_JOBS_PREVIEW_TO)
      const mj = parseMailJobList(cfg.mailJobs);
      if (mj.unknown.length) console.warn('[MailJobs] AZURE_MAIL_JOBS names not known (ignored): ' + mj.unknown.join(', '));
      const previewOk = !cfg.mailJobsPreviewTo || cfg.allowedDomains.includes(cfg.mailJobsPreviewTo.split('@')[1] || '');
      if (mj.on.length && mail && previewOk && ctx.data instanceof DbBackedDataSource && bridgeUsable(cfg)) {
        const db = ctx.data;
        facts.mailJobs = mj.on;
        new MailJobRunner(mj.on, new MssqlMailJobStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()), mail, liveMailJobDeps(ctx), cfg.mailJobsPreviewTo).start();
      } else if (mj.on.length) console.warn('[MailJobs] AZURE_MAIL_JOBS is set but ' + (!mail ? 'AZURE_MAIL is not on' : !previewOk ? 'MAIL_JOBS_PREVIEW_TO is not an APS address' : 'Azure SQL or the Apps Script bridge is not set') + ' — Apps Script keeps sending.');
    }
    { // v0.46.0 Student Transcript (TRANSCRIPT_ENABLED=on): records in Azure SQL, parent e-mail from Zoho, PDF e-mailed From donotreply@
      if (cfg.transcript) {
        const db = ctx.data instanceof DbBackedDataSource ? ctx.data : null;
        let logo: Promise<Uint8Array | null> | null = null;
        ctx.transcript = {
          store: db ? new MssqlTranscriptStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()) : new MemoryTranscriptStore(),
          parents: zohoParentFinder(cfg), mail: createMailSender(cfg, 'Avvaiyar Padasalai'),
          logo: () => (logo = logo || fetch(cfg.transcriptLogoUrl, { signal: AbortSignal.timeout(15000) }).then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null)).catch(() => null).then((b) => { if (!b) logo = null; return b; })),
        };
        console.log('[Transcript] Student Transcript tab on' + (db ? '' : ' (records in memory — no Azure SQL)') + (ctx.transcript.mail ? '' : ' — e-mail off (AZURE_MAIL)') + '.');
      }
    }
    if (cfg.workspace.enabled) { // v0.58.0 Google Workspace User Management (WORKSPACE_ENABLED=on): Admin / Super Admin; records in Azure SQL
      const db = ctx.data instanceof DbBackedDataSource ? ctx.data : null;
      ctx.workspace = {
        store: db ? new MssqlWorkspaceStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()) : new MemoryWorkspaceStore(),
        directory: googleDirectory(serviceAccountTokenProvider(cfg)), parents: zohoParentFinder(cfg), zoho: zohoStudentIndex(cfg), mail: createMailSender(cfg, 'Avvaiyar Padasalai'),
      };
      console.log('[Workspace] Google Workspace User Management on (' + cfg.workspace.domains.join(', ') + ')' + (db ? '' : ' (records in memory — no Azure SQL)') + (ctx.workspace.mail ? '' : ' — reminder e-mail off (AZURE_MAIL)') + '.');
    }
    if (cfg.availability.enabled) { // v0.59.0 Weekly Availability Participation & Confirmation (APS_AVAILABILITY_PARTICIPATION=on); records in Azure SQL
      const db = ctx.data instanceof DbBackedDataSource ? ctx.data : null;
      const p = new ParticipationService({
        cfg: cfg.availability, store: db ? new MssqlWaStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()) : new MemoryWaStore(),
        plan: async (weekId) => { const courses = await ctx.data.readCourses(); return gasRun(ctx, null, (S) => planWithScope(S, weekId, courses), { key: 'weeklyConfirmPlan' }); }, // v0.62.0: learned preload (1 run, was 2)
        mail: createMailSender(cfg, 'Avvaiyar Padasalai'), hmvp: () => hmvpRows(ctx.data), headmasterEmails: cfg.headmasterEmails.map((e) => e.toLowerCase()),
        dashboardUrl: cfg.publicBaseUrl, nilaiOf: (n) => String(GC.extractNilaiFromCourseName_(n) || ''),
      });
      ctx.participation = p;
      let running = false;
      const tick = () => { if (running) return; running = true; void p.tick().then((r) => { if (r.did.some((d) => /^(OPEN|FRIENDLY|FINAL|hm|admin|backfill)/.test(d))) p.log(r.weekId + ': ' + r.did.join(', ')); }, (e) => p.log('scheduled run failed: ' + String((e as Error).message).slice(0, 160))).finally(() => { running = false; }); };
      setTimeout(tick, 120_000).unref?.(); setInterval(tick, 5 * 60_000).unref?.();
      if (cfg.onCallLink.enabled) { // v0.64.0 On-Call link: Temp Teacher → availability "On-Call Assigned" + Class Coverage Tracking for every Not Available class
        const link = new OnCallLink(ctx, reg); ctx.onCall = link;
        const run = () => { void link.run().then((r) => { if (r.failed) console.warn('[OnCall] ' + r.failed + ' change(s) not saved this run (tried again next run).'); }, (e) => console.warn('[OnCall] run failed: ' + String((e as Error).message).slice(0, 160))); };
        setTimeout(run, 150_000).unref?.(); setInterval(run, cfg.onCallLink.minutes * 60_000).unref?.();
        console.log('[OnCall] On-Call link on — every ' + cfg.onCallLink.minutes + ' min and after each Temp Teacher / availability save (Class Teacher Availability + Class Coverage Tracking).');
      }
      console.log('[WeeklyConfirm] Weekly Availability on' + (db ? '' : ' (records in memory — no Azure SQL)') + ' — e-mails ' + (cfg.availability.reminders ? (p.d.mail ? 'ON (' + cfg.availability.open + ' / ' + cfg.availability.friendly + ' / ' + cfg.availability.final + ', deadline ' + cfg.availability.deadline + ' ET; skipped while Apps Script APS_AVAIL_REMINDER_ENABLED is true)' : 'off (AZURE_MAIL)') : 'off (APS_AVAILABILITY_REMINDER_ENABLED)') + '.');
    }
    if (ctx.participation && cfg.whatsapp.auto.length) new WhatsAppAuto(ctx).start(); // v0.67.0 scheduled WhatsApp reminders (APS_WHATSAPP_AUTO)
    if (cfg.contactProfile.enabled) { // v0.65.0 Contact & Emergency Information (CONTACT_PROFILE=on): own profile, e-mail code, Google address suggestions, soft gate
      const db = ctx.data instanceof DbBackedDataSource ? ctx.data : null;
      ctx.contact = new ContactService({ cfg: cfg.contactProfile, store: db ? new MssqlContactStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()) : new MemoryContactStore(),
        mail: createMailSender(cfg, 'Avvaiyar Padasalai'), fetch: (u, i) => fetch(u, i as RequestInit) as unknown as Promise<{ status: number; json(): Promise<any> }>, familyIndex: zohoStudentIndex(cfg),
        sendWaCode: !whatsappMissing(cfg.whatsapp).filter((m) => m !== 'APS_WHATSAPP_TEMPLATE').length && cfg.whatsapp.otpTemplate ? async (to, code) => { await sendWhatsAppAuthCode(cfg.whatsapp, to, code); } : null }); // v0.67.2 WhatsApp number codes
      console.log('[Contact] Contact & Emergency Information on' + (db ? '' : ' (records in memory — no Azure SQL)') + ' — e-mail code ' + (ctx.contact.d.mail ? 'on' : 'OFF (AZURE_MAIL)') + ', WhatsApp number codes ' + (ctx.contact.waVerifyOn() ? 'on' : 'off (APS_WHATSAPP_OTP_TEMPLATE)') + ', address suggestions ' + (cfg.contactProfile.placesKey ? 'on (Google Places)' : 'off (no GOOGLE_PLACES_API_KEY — structured form)') + (cfg.contactProfile.deadline ? ', deadline ' + cfg.contactProfile.deadline : ', no deadline (Remind me later always allowed)') + '.');
    }
    else { const raw = String(process.env.CONTACT_PROFILE === undefined ? '' : process.env.CONTACT_PROFILE).trim(); console.log('[Contact] Contact & Emergency Information off — CONTACT_PROFILE ' + (raw ? 'is set but not "on" (' + raw.length + ' characters)' : 'is not set on this app') + '.'); } // v0.65.1: shows why it is off
    if (cfg.community) { // v0.49.0 Community & Culture card (COMMUNITY_ENABLED=on): settings in Azure SQL, Thirukkural from the internal library
      const db = ctx.data instanceof DbBackedDataSource ? ctx.data : null;
      ctx.community = { store: db ? new MssqlCommunityStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()) : new MemoryCommunityStore() };
      console.log('[Community] Community & Culture card on' + (db ? '' : ' (settings in memory — no Azure SQL)') + '.');
    }
    if (ctx.sessions instanceof DurableSessionStore) { ctx.sessions.start(); console.log('[Sessions] sign-ins are kept in Azure SQL (dbo.app_session) — restarts and deploys no longer sign people out.'); }
    if (ctx.chat) void ctx.chat.start(() => readChatSheet(ctx));
    if (ctx.tables && ctx.data instanceof DbBackedDataSource) { // v0.27.0
      const db = ctx.data, owner = ctx.tables;
      owner.onMirrored = (_sheet, withProps) => { if (withProps) ctx.live.invalidate?.(); responseCache.clear(); };
      void owner.start((book, names) => backgroundSource(db.innerSource()).readSheets(book, names), cfg.tablesCheckSeconds * 1000);
      // v0.41.0: attendance owned by Azure SQL (TABLES_OWNER=…,attendance) — the attendance sync runs here and is stored here first
      if (owner.tables.some((t) => t.key === 'attendance')) {
        ctx.attOwner = new AttendanceOwnerSync(owner, ownerDeps(ctx, googleApiFetcher(serviceAccountTokenProvider(cfg))));
        console.log('[Attendance] attendance is OWNED by Azure SQL (TABLES_OWNER=…,attendance): the sync runs on Azure and is mirrored to the Google Sheet; overrides are saved here.');
      }
      setInterval(() => { const st = owner.stats; if (st.saves || st.mirrorFails || st.fallbacks || st.adopted || st.merged) console.log('[Tables] last hour: ' + st.saves + ' save(s) in Azure SQL, ' + st.mirrors + ' mirrored to the Sheets' + (st.mirrorFails ? ', ' + st.mirrorFails + ' mirror retries' : '') + (st.conflicts ? ', ' + st.conflicts + ' re-run(s) after another instance saved' : '') + (st.fallbacks ? ', ' + st.fallbacks + ' passed to Apps Script' : '') + (st.adopted ? ', ' + st.adopted + ' Sheet change(s) adopted' : '') + (st.merged ? ', ' + st.merged + ' merged' : '') + (owner.pending().length ? '; mirror pending: ' + owner.pending().length : '') + '.'); owner.stats = { saves: 0, conflicts: 0, mirrors: 0, mirrorFails: 0, adopted: 0, merged: 0, fallbacks: 0 }; }, 3_600_000).unref?.();
    }
    { // Phase 4 step 1 (v0.17.0): repeating jobs on Azure's timetable (AZURE_JOBS + Apps Script APS_JOBS_ON_AZURE)
      const jobs = parseJobList(cfg.jobsOnAzure);
      if (jobs.unknown.length) console.warn('[Jobs] AZURE_JOBS names not known (ignored): ' + jobs.unknown.join(', '));
      if (jobs.on.length && ctx.data instanceof DbBackedDataSource && bridgeUsable(cfg)) {
        const db = ctx.data;
        facts.jobs = jobs.on;
        new JobScheduler(jobs.on, new MssqlJobStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()), bridgeJobRunner(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret)).start();
      } else if (jobs.on.length) console.warn('[Jobs] AZURE_JOBS is set but Azure SQL or the Apps Script bridge is not — no job runs on Azure (Apps Script keeps running them).');
      // Phase 4 step 2 (v0.23.0): fixed-time daily / weekly jobs (AZURE_TIMED_JOBS + Apps Script APS_JOBS_ON_AZURE; times from Apps Script)
      const timed = parseTimedList(cfg.timedJobsOnAzure);
      if (timed.unknown.length) console.warn('[Jobs] AZURE_TIMED_JOBS names not known (ignored): ' + timed.unknown.join(', '));
      if (timed.on.length && ctx.data instanceof DbBackedDataSource && bridgeUsable(cfg)) {
        const db = ctx.data;
        facts.timedJobs = timed.on;
        const viaBridge = bridgeJobRunner(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret);
        // v0.41.0: with attendance owned by Azure SQL the attendance sync slot runs HERE (stored in Azure SQL first), not in Apps Script
        // v0.43.0 (r158): daily syncs Azure runs AND writes (NATIVE_WRITE); a run Azure cannot apply is handed to Apps Script as before
        const nw = String(cfg.nativeWrite || '').split(/[\s,]+/).filter(Boolean);
        const writeJobs = nw.some((x) => x.toLowerCase() === 'all') ? Object.keys(NATIVE_WRITES) : nw.filter((x) => NATIVE_WRITES[x]);
        if (nw.filter((x) => x.toLowerCase() !== 'all' && !NATIVE_WRITES[x]).length) console.warn('[NativeWrite] NATIVE_WRITE names not known (ignored): ' + nw.filter((x) => x.toLowerCase() !== 'all' && !NATIVE_WRITES[x]).join(', '));
        const fetchApi = googleApiFetcher(serviceAccountTokenProvider(cfg));
        const fresh = freshSource(backgroundSource(db.innerSource()), ctx.tables || null);
        const writer = writeJobs.length ? new NativeWriter(bridgeJobWrites(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret), ctx.tables || null,
          async () => ({ ...(await ownerDeps(ctx, fetchApi)()), readSheets: fresh.readSheets, readValues: fresh.readValues }), console.log, undefined, createMailSender(cfg)) : null; // v0.46.2: + e-mail (AZURE_MAIL)
        if (writer) { ctx.nativeWriter = writer; console.log('[NativeWrite] daily syncs run AND written by Azure at their slot: ' + writeJobs.join(', ') + ' (a run Azure cannot apply is handed to Apps Script).'); }
        const runner = async (handler: string, runId: string) => {
          if (handler === ATT_JOB && ctx.attOwner && ctx.attOwner.ready()) { const r = await ctx.attOwner.run('timetable'); return { ok: r.ok, summary: 'on Azure: ' + r.summary }; }
          if (writer && writeJobs.indexOf(handler) > -1) {
            const r = await writer.run(handler);
            if (!r.handedToAppsScript) { responseCache.clear(); db.invalidate(); return { ok: r.ok, summary: 'written by Azure: ' + r.summary }; }
            const b = await viaBridge(handler, runId);
            return { ok: b.ok, summary: 'Apps Script (' + r.summary.slice(0, 200) + '): ' + b.summary };
          }
          return viaBridge(handler, runId);
        };
        const timedSched = new TimedJobScheduler(timed.on, new MssqlJobStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()), runner,
          bridgeScheduleSource(cfg.appsScriptBridgeUrl, cfg.appsScriptBridgeSecret));
        // v0.29.0 (Phase 4 step 3): the daily syncs run natively on Azure in SHADOW mode after Apps Script's run (compare only)
        const native = parseNativeList(cfg.nativeShadow);
        if (native.unknown.length) console.warn('[NativeJobs] NATIVE_SHADOW names not known (ignored): ' + native.unknown.join(', '));
        if (native.on.length) {
          const ns = new NativeShadow(ctx, native.on, serviceAccountTokenProvider(cfg), new MssqlShadowRunStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()));
          ctx.nativeShadow = ns; // v0.40.1: the attendance panel shows the shadow results (step 2 gate)
          timedSched.onRan = (h, ok) => ns.afterAppsScript(h, ok);
          void ns.start(cfg.nativeShadowOnStart);
        }
        timedSched.start();
      } else if (timed.on.length) console.warn('[Jobs] AZURE_TIMED_JOBS is set but Azure SQL or the Apps Script bridge is not — Apps Script keeps running them.');
    }
    if (ctx.data instanceof DbBackedDataSource) { // v0.24.1: remembered screen needs survive restarts + one background warm-up
      const db = ctx.data;
      db.afterSave = cfg.dbReadAfterSave; // v0.24.2
      const lp = new LearnedPersistence(new MssqlAppState(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()));
      void lp.load().then(() => { lp.start(); setTimeout(() => { void warmUp(ctx, { main: MAIN_SHEETS, attendance: ATTENDANCE_SHEETS }); }, 20_000).unref?.(); });
    }
    if (ctx.data instanceof DbBackedDataSource) { const db = ctx.data; void startDatabase(ctx, db.storeRef(), db, cfg.dbSyncMinutes * 60_000).catch(() => null).then(() => startCopies(ctx, db.storeRef(), db, cfg.dbSyncMinutes * 60_000)).then((x) => { copySyncs = x; }); }
    // v0.40.0: every attendance week sheet imported into dbo.attendance_record and checked (ATT_SQL_MINUTES; 0 = off)
    if (ctx.data instanceof DbBackedDataSource && cfg.attSqlMinutes > 0 && cfg.attendanceSpreadsheetId) {
      const db = ctx.data;
      const google = backgroundSource(db.innerSource());
      // v0.41.0: once Azure SQL owns attendance, the week sheets are read from Azure SQL (Google holds only the mirror)
      const attSource = { readSheets: (b: any, n: string[]) => (ctx.attOwner && ctx.attOwner.ready() ? db : google).readSheets(b, n) } as unknown as typeof google;
      const job = new AttendanceSql(attSource, new MssqlAttStore(() => (db.storeRef() as unknown as MssqlSheetStore).connectPool()));
      ctx.attSql = job;
      job.start(cfg.attSqlMinutes * 60_000);
      console.log('[AttendanceSQL] attendance week sheets imported into Azure SQL and checked every ' + cfg.attSqlMinutes + ' min (first run in 2 min).');
    }
  });
}
