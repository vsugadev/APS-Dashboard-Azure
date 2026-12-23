/**
 * Configuration — read once from environment variables (Azure App Service "App settings").
 *
 * Secrets (OAuth client secret, Google service-account key) are NEVER stored in code or in plain App settings:
 * in Azure they are Key Vault references, e.g.
 *   GOOGLE_OAUTH_CLIENT_SECRET = @Microsoft.KeyVault(SecretUri=https://<vault>.vault.azure.net/secrets/google-oauth-client-secret/)
 * App Service resolves them with the app's managed identity, so this code only ever sees process.env.
 *
 * Setting names match the current Apps Script Script Properties where one exists (SUPERADMIN_EMAILS, ADMIN_EMAILS,
 * HEADMASTER_EMAILS, VCFO_AMCHATS_BOD_EMAILS, ON_CALL_COORDINATOR_EMAILS, TARGET_SPREADSHEET_ID), so values can be
 * copied across one-to-one. Lists are JSON array text, exactly as in Script Properties.
 */
export interface AppConfig {
  env: 'production' | 'development' | 'test';
  port: number;
  publicBaseUrl: string;               // e.g. https://aps-dashboard.azurewebsites.net (no trailing slash) — the OAuth redirect URI
  oauthClientId: string;
  oauthClientSecret: string;           // Key Vault reference in Azure
  allowedDomains: string[];
  superadminEmails: string[];
  adminEmails: string[];
  headmasterEmails: string[];
  bodEmails: string[];
  onCallCoordinatorEmails: string[];
  sessionTtlSeconds: number;
  dataMode: 'sheets' | 'fixture';      // sheets = read the live Google Sheet through the Sheets API; fixture = local JSON (dev/tests)
  fixturePath: string;
  targetSpreadsheetId: string;
  serviceAccountJson: string;          // Key Vault reference in Azure (whole key JSON); empty until Phase 0 is done
  impersonateUser: string;             // Workspace account the service account acts as (domain-wide delegation)
  dashboardHtmlPath: string;           // Dashboard.html copied at deploy time
  rolePermissionsJson: string;         // optional copy of the Script Property dashboardRolePermissions_v1
  // Classes view (Phase 2) — same names as the Script Properties; all optional
  rosterHiddenStaffAdditionalEmails: string[]; // ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS
  gradingTeamEmails: string[];         // APS_GRADING_TEAM_EMAILS (grading@ is always included)
  classesAlwaysShowEmailsRaw: string | null; // APS_CLASSES_ALWAYS_SHOW_EMAILS (JSON array or list; unset = Code.gs default)
  dashboardEnvironment: string;        // APS_ENVIRONMENT (TESTING / LIVE)
  countryFeatureOn: boolean;
  attendanceSpreadsheetId: string;     // ATTENDANCE_SPREADSHEET_ID (Meet link map sheets) — Script Property of the same name
  scriptSettings: Record<string, string>; // other Code.gs settings the copied readers read (APS_*, TCC_*, TTM_*, CTA_*, ROSTER_*, ATTENDANCE_*, SPECIAL_CLASSES_*, ZOHO_SYNC_SPREADSHEET_ID) — never secrets           // APS_COUNTRY_FEATURE (default on, as Code.gs r120)
  appsScriptBridgeUrl: string;         // APPS_SCRIPT_BRIDGE_URL — the live Apps Script web app /exec address (Phase 3)
  appsScriptBridgeSecret: string;
  /** v0.37.0: Agent Suga read API (POST /api/agent) — Key Vault AGENT-SUGA-SECRET; empty = the endpoint is off. */
  agentSugaSecret: string;
  /** v0.42.0: Zoho CRM called by Azure (Key Vault references on the App Service). Never logged or sent to a browser. */
  zohoClientId: string; zohoClientSecret: string; zohoRefreshToken: string; zohoAccountsUrl: string; zohoApiDomain: string;
  /** v0.38.0: Agent Suga's address (https://aps-agent-suga.azurewebsites.net) — the chat panel shows only when this and the secret are set. */
  agentSugaUrl: string;
  heartbeatEnabled: boolean;
  writeThroughEnabled: boolean;
  sqlServer: string;                  // SQL_SERVER — Azure SQL server host (e.g. aps-dashboard-sql.database.windows.net); empty = no database (pilot)
  sqlDatabase: string;                // SQL_DATABASE — database name (free offer, serverless)
  sessionStore: 'sql' | 'memory';     // AZURE_SESSION_STORE — v0.15.0: 'sql' (default when SQL_SERVER + SQL_DATABASE are set) keeps sign-ins across restarts; 'memory' = as before
  scOwner: 'azure' | 'apps-script';
  chatOwner: 'azure' | 'apps-script';
  /** TABLES_OWNER — v0.27.0 (Phase 5 step 2): tables OWNED by Azure SQL, every save mirrored to the Google Sheet through Apps
   *  Script ('all' or a comma list of userRoles, userCountry, availability, meetLinks, hmVp, accessControl, ctaSelection). Empty = as before (Apps Script owns them). */
  tablesOwned: string[];
  nativeShadow: string;                // NATIVE_SHADOW — v0.29.0: daily syncs run natively on Azure in shadow mode (compare only): all | list of the 4 handlers
  nativeWrite: string;                 // NATIVE_WRITE — v0.43.0: daily syncs Azure runs AND writes (Apps Script r158 stores the result): all | apsDailyForceSync,classroomRosterAutoSync,apsDailyMeetLinkAutoMap
  nativeShadowOnStart: boolean;        // NATIVE_SHADOW_ON_START — v0.29.0: also run them once 3 minutes after a start
  tablesUnknown: string[];             // TABLES_OWNER names that are not tables (warned at start)
  tablesCheckSeconds: number;          // TABLES_CHECK_SECONDS — how often the Sheet copies are compared with Azure SQL (default 120, 30–3600)
  classLiveEnabled: boolean;
  /** v0.30.0: AZURE_CLASS_LIVE = on (Apps Script's answer) | compare | native (worked out on Azure) | off */
  classLiveMode: 'on' | 'compare' | 'native' | 'azure' | 'off'; // v0.64.0: azure = worked out on Azure only (Apps Script never asked)
  timedJobsOnAzure: string;           // AZURE_TIMED_JOBS — v0.23.0: fixed-time daily / weekly jobs on Azure's timetable (src/jobs/timed.ts)
  jobsOnAzure: string;                // AZURE_JOBS — v0.17.0: comma list of Apps Script job handlers run on Azure's timetable (src/jobs/scheduler.ts)          // AZURE_CLASS_LIVE (default on) — v0.17.0: live Google Meet class status from Apps Script // CHAT_OWNER — v0.16.0: 'azure' = Azure SQL OWNS the chat (dbo.chat_message); default apps-script   // SC_OWNER — v0.13.0 database stage 3: 'azure' = Azure SQL OWNS Special Classes (programs + audit); default apps-script
  dbSyncMinutes: number;
  dbCopyBooks: string[];               // DB_COPY — v0.18.0 (Phase 5): spreadsheets copied whole into Azure SQL and checked ('main', 'attendance')
  dbReadBooks: string[];               // DB_READS — of those, the ones whose reads come from the copy
  dbReadAfterSave: 'session' | 'all';
  theme: boolean;                      // AZURE_THEME — v0.25.0: APS visual theme (default on; 'off' = the page exactly as Apps Script serves it)  // DB_READ_AFTER_SAVE — v0.24.2: after a save only the saver reads Google ('session', default) or everyone ('all', before v0.24.2)
  dbCopyExclude: string;               // DB_COPY_EXCLUDE — tabs not copied (regular expression on the tab name)              // DB_SYNC_MINUTES — how often Special Classes are copied into the database (default 5, 1–60)       // AZURE_WRITE_THROUGH (default on; "off" = Saves answer "not on Azure yet") — write phase          // AZURE_HEARTBEAT (default on; "off" = never send heartbeats to Apps Script) — Phase 3 step 2      // APPS_SCRIPT_BRIDGE_SECRET — Key Vault reference; same value as Script Property AZURE_BRIDGE_SECRET
  mailEnabled: boolean;                // AZURE_MAIL — v0.19.0 (Phase 4 step 3): 'on' = Azure signs in as MAIL_FROM through the Gmail API (default off)
  mailFrom: string;                    // MAIL_FROM (default donotreply@avvaiyarpadasalai.org = Code.gs TICKET_MAIL_FROM default)
  mailDisplayName: string;             // MAIL_DISPLAY_NAME (default 'APS Dashboard Tickets', as Code.gs mail profile TICKETS)
  mailTestTo: string;
  perfSwrSeconds: number;              // PERF_SWR_SECONDS — v0.53.0: slow screens shown from the person's last answer this long while refreshed (default 300; 0 = off)
  perfCacheSeconds: number;            // PERF_CACHE_SECONDS — v0.24.0: reuse read-screen answers this long (default 30; 0 = off)
  shadowSample: number;                // SHADOW_SAMPLE — v0.22.0: percent of read-screen calls also run in Apps Script and compared (0 = off)
  shadowDailyCap: number;              // SHADOW_DAILY_CAP — at most this many comparisons per day (default 400)
  shadowIgnore: string;                // SHADOW_IGNORE — regular expression of result paths not compared (expected differences)
  smokeAccounts: string[];             // SMOKE_TEST_ACCOUNTS — v0.47.0 go-live smoke test: one APS test account per role (comma list)
  onlineNow: boolean;                  // ONLINE_NOW=on — v0.54.0 "online now" count by role in the header (Admin / Super Admin only)
  availNaEmail: boolean;               // APS_AVAILABILITY_NA_EMAIL (default on) — v0.61.0 e-mail the class's VP / HM when a class is marked Not Available (needs AZURE_MAIL=on)
  navV2: boolean;                      // NAV_V2=on — v0.60.0 compact header + grouped menus + phone menu (public/aps-nav.js); off = today's layout
  headerV2: boolean;                   // HEADER_V2=on — v0.54.0 one merged, redesigned header (Community & Culture inside it)
  errorNotices: boolean;               // ERROR_NOTICES=on — v0.51.0 branded error notices + client error log in the dashboard
  supportEmail: string;                // SUPPORT_EMAIL — shown on error pages (optional)
  supportUrl: string;                  // SUPPORT_URL — https link shown on error pages (optional)
  globalProcessing: boolean;           // GLOBAL_PROCESSING=on — v0.50.0 one 'please wait' overlay for long requests (Azure only)
  processingPortraitUrl: string;       // PROCESSING_PORTRAIT_URL — optional https image for that overlay (default: the APS Avvaiyar illustration)
  community: boolean;                  // COMMUNITY_ENABLED=on — v0.49.0 APS Community & Culture card (Azure only)
  /** v0.58.0 Google Workspace User Management (Azure only; WORKSPACE_ENABLED=on). Admin / Super Admin; BOD read-only only if WORKSPACE_BOD_VIEW=on. */
  workspace: WorkspaceConfig;
  /** v0.59.0 Weekly Availability Participation & Confirmation (Azure only; APS_AVAILABILITY_PARTICIPATION=on). */
  availability: AvailabilityConfig;
  /** v0.63.0 Availability Text Follow-up (Administration ▾): APS_AVAILABILITY_TEXT (default on with participation), APS_AVAILABILITY_TEXT_URL (link in the message). */
  availabilityText: { enabled: boolean; url: string };
  /** v0.66.0 WhatsApp reminder (Availability Text Follow-up ▸ WhatsApp): Meta WhatsApp Cloud API, sent by the SERVER only. The token is
   *  read from the app setting and kept in memory — never sent to a browser, never logged. */
  whatsapp: { token: string; phoneId: string; template: string; lang: string; testTo: string; apiVersion: string;
    /** v0.67.0 */ buttons: boolean; /** v0.67.2 Authentication template for WhatsApp number codes */ otpTemplate: string; auto: { dow: number; h: number; m: number; key: string }[]; verifyToken: string; appSecret: string };
  /** v0.64.0 On-Call link: APS_ONCALL_LINK (default on with Weekly Availability), APS_ONCALL_LINK_ACTOR (an Admin e-mail; default the first ADMIN_EMAILS), APS_ONCALL_LINK_MINUTES (default 5). */
  onCallLink: { enabled: boolean; actor: string; minutes: number };
  /** v0.65.0 Contact & Emergency Information (CONTACT_PROFILE=on). */
  contactProfile: import('./contact/service').ContactConfig;
  transcript: boolean;                 // TRANSCRIPT_ENABLED=on — v0.46.0 Student Transcript tab (Azure only)
  langToggle: boolean;                 // LANG_TOGGLE=on — v0.57.0 Tamil / English switch, Stage 1 (public/aps-lang.js + public/i18n/ta.json); off = page unchanged
  transcriptLogoUrl: string;           // TRANSCRIPT_LOGO_URL — the logo on the transcript (https)
  attReadsSql: boolean;                // ATT_READS_SQL=on — v0.44.0: attendance reads only from Azure SQL (wait, never the Google mirror) while TABLES_OWNER has attendance
  attSqlMinutes: number;               // ATT_SQL_MINUTES — v0.40.0: attendance week sheets imported into dbo.attendance_record and checked every N minutes (default 15; 0 = off)
  reconcileHours: number;              // RECONCILE_HOURS — v0.21.0: record-level reconciliation of the DB_COPY copies every N hours (default 6; 0 = off)
  reportProblems: boolean;             // REPORT_PROBLEMS — v0.25.2: 'on' = a small "Report a problem" button for every signed-in person (live; no test-run text)
  parallelRunOn: boolean;              // PARALLEL_RUN — v0.21.0: 'on' = test-run bar + "Report a difference" on every Azure page
  parallelRunUsers: string;            // PARALLEL_RUN_USERS — e-mails and/or role names allowed on Azure during the test run (empty = everyone)
  parallelRunOfficialUrl: string;      // PARALLEL_RUN_OFFICIAL_URL — the official dashboard linked from the bar (default: APPS_SCRIPT_BRIDGE_URL)
  mailJobs: string;                    // AZURE_MAIL_JOBS — v0.20.0: email jobs built and sent by Azure (src/mail/mailJobs.ts): MULTIPLE_CLASSROOM_REPORT
  mailJobsPreviewTo: string;           // MAIL_JOBS_PREVIEW_TO — one APS address: PREVIEW mode (Apps Script keeps sending; Azure sends a copy there weekly)                  // MAIL_TEST_TO — one APS address: a test email is sent at start-up (remove after the test)
  testEmail: { mode: string; redirectTo: string; dailyCap: string }; // TEST_EMAIL_MODE / TEST_EMAIL_REDIRECT_TO / TEST_EMAIL_DAILY_CAP (only with APS_ENVIRONMENT=TESTING)
  devLogin: boolean;                   // LOCAL ONLY — refused when running in Azure
  runningInAzure: boolean;
}

export interface WorkspaceConfig {
  enabled: boolean;          // WORKSPACE_ENABLED=on
  domains: string[];         // WORKSPACE_DOMAINS (comma list) — default: APS_ALLOWED_DOMAINS
  reminderOn: boolean;       // WORKSPACE_REMINDER_ENABLED (default on)
  inactiveDays: number;      // WORKSPACE_INACTIVE_DAYS (default 30): no sign-in for this many days = Inactive
  newDays: number;           // WORKSPACE_NEW_DAYS (default 14): created this recently and never signed in = New
  cooldownDays: number;      // WORKSPACE_REMINDER_COOLDOWN_DAYS (default 30): one reminder per person per this many days
  syncMinutes: number;       // WORKSPACE_SYNC_MINUTES (default 360): the Google user list is re-read when older than this
  adminSuspend: boolean;     // WORKSPACE_ADMIN_SUSPEND (default on): Admins may Suspend / Restore (Super Admin always may)
  bodView: boolean;          // WORKSPACE_BOD_VIEW (default off): BOD may view (read-only)
  bulkMax: number;           // WORKSPACE_BULK_MAX (default 25): accounts per request (Select all runs in batches of this size)
  reminderHourly: number;    // WORKSPACE_REMINDER_HOURLY (default 500): most reminder e-mails one admin may send per hour
  exclude: string[];         // WORKSPACE_EXCLUDE (comma list): never sent a reminder, never suspended from the Dashboard
}
export interface AvailabilityConfig {
  enabled: boolean;          // APS_AVAILABILITY_PARTICIPATION=on — the tab, the banner and the weekly records
  reminders: boolean;        // APS_AVAILABILITY_REMINDER_ENABLED=on — the 3 e-mails + the deadline notices (refused while Apps Script's APS_AVAIL_REMINDER_ENABLED is true)
  open: string;              // APS_AVAILABILITY_REMINDER_1_DAY      (default "TUE 19:00") — confirmation opens (first e-mail)
  friendly: string;          // APS_AVAILABILITY_REMINDER_2_DAY      (default "THU 19:00") — friendly reminder
  final: string;             // APS_AVAILABILITY_FINAL_REMINDER_DAY  (default "FRI 12:00") — final friendly reminder
  deadline: string;          // APS_AVAILABILITY_DEADLINE            (default "FRI 17:00") — after this: Needs Follow-up + HM / VP notice + admin summary
  thresholds: [number, number, number]; // APS_AVAILABILITY_PARTICIPATION_THRESHOLDS (default "100,90,75") — Excellent / Strong / Could Improve
  adminEmails: string[];     // APS_AVAILABILITY_ADMIN_EMAILS — who gets the weekly summary (empty = no summary e-mail)
  windowHours: number;       // APS_AVAILABILITY_SEND_WINDOW_HOURS (default 3): an e-mail is sent only this long after its time (no catch-up later)
}
export function availabilityConfigFrom(env: NodeJS.ProcessEnv): AvailabilityConfig {
  const slot = (v: unknown, d: string) => { const t = String(v || '').trim().toUpperCase().replace(/\s+/g, ' '); return /^(MON|TUE|WED|THU|FRI) ([01]?\d|2[0-3]):[0-5]\d$/.test(t) ? t : d; };
  const th = String(env.APS_AVAILABILITY_PARTICIPATION_THRESHOLDS || '').split(/[\s,;]+/).map(Number).filter((n) => isFinite(n) && n >= 0 && n <= 100);
  const t3: [number, number, number] = th.length === 3 && th[0] >= th[1] && th[1] >= th[2] ? [th[0], th[1], th[2]] : [100, 90, 75];
  return {
    enabled: onOff(env.APS_AVAILABILITY_PARTICIPATION, false), reminders: onOff(env.APS_AVAILABILITY_REMINDER_ENABLED, false),
    open: slot(env.APS_AVAILABILITY_REMINDER_1_DAY, 'TUE 19:00'), friendly: slot(env.APS_AVAILABILITY_REMINDER_2_DAY, 'THU 19:00'),
    final: slot(env.APS_AVAILABILITY_FINAL_REMINDER_DAY, 'FRI 12:00'), deadline: slot(env.APS_AVAILABILITY_DEADLINE, 'FRI 17:00'), thresholds: t3,
    adminEmails: String(env.APS_AVAILABILITY_ADMIN_EMAILS || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(x)).slice(0, 20),
    windowHours: intIn(env.APS_AVAILABILITY_SEND_WINDOW_HOURS, 3, 1, 12),
  };
}
/** v0.65.0 Contact & Emergency Information: CONTACT_PROFILE (off by default), CONTACT_PROFILE_DEADLINE (YYYY-MM-DD; after it "Remind me later" stops,
 *  except during the person's class time), CONTACT_REMIND_MAX (3), OTP_EXPIRATION_MINUTES (10), OTP_MAX_ATTEMPTS (5), OTP_RESEND_COOLDOWN_SECONDS (60),
 *  OTP_DAILY_MAX (5), GOOGLE_PLACES_API_KEY (address suggestions; Key Vault), CONTACT_CONSENT_VERSION, wording: CONTACT_NOTICE_TEXT,
 *  CONTACT_ADDRESS_TEXT, CONTACT_EMERGENCY_TEXT, WHATSAPP_CONSENT_TEXT, WHATSAPP_OPT_OUT_TEXT. */
export function contactConfigFrom(env: NodeJS.ProcessEnv): import('./contact/service').ContactConfig {
  const { DEFAULT_TEXTS } = require('./contact/service') as typeof import('./contact/service');
  const txt = (v: unknown, d: string) => { const t = String(v || '').trim(); return t && t.length <= 1200 ? t : d; };
  const dl = String(env.CONTACT_PROFILE_DEADLINE || '').trim();
  return { enabled: onOff(env.CONTACT_PROFILE, false), deadline: /^\d{4}-\d{2}-\d{2}$/.test(dl) ? dl : '', remindMax: intIn(env.CONTACT_REMIND_MAX, 3, 0, 20),
    otpMinutes: intIn(env.OTP_EXPIRATION_MINUTES, 10, 3, 30), otpMaxTries: intIn(env.OTP_MAX_ATTEMPTS, 5, 3, 10), otpCooldownSeconds: intIn(env.OTP_RESEND_COOLDOWN_SECONDS, 60, 30, 600),
    otpDailyMax: intIn(env.OTP_DAILY_MAX, 5, 1, 20), placesKey: String(env.GOOGLE_PLACES_API_KEY || '').trim(), consentVersion: txt(env.CONTACT_CONSENT_VERSION, 'v1-2026-12').slice(0, 40),
    texts: { notice: txt(env.CONTACT_NOTICE_TEXT, DEFAULT_TEXTS.notice), address: txt(env.CONTACT_ADDRESS_TEXT, DEFAULT_TEXTS.address), emergency: txt(env.CONTACT_EMERGENCY_TEXT, DEFAULT_TEXTS.emergency),
      whatsappIn: txt(env.WHATSAPP_CONSENT_TEXT, DEFAULT_TEXTS.whatsappIn), whatsappOut: txt(env.WHATSAPP_OPT_OUT_TEXT, DEFAULT_TEXTS.whatsappOut) } };
}
/** v0.66.0: APS_WHATSAPP_ACCESS_TOKEN (also read as aps_whatsapp_access_token), APS_WHATSAPP_PHONE_NUMBER_ID, APS_WHATSAPP_TEMPLATE,
 *  APS_WHATSAPP_TEMPLATE_LANG (en_US), APS_WHATSAPP_TEST_TO (+1…: every message goes ONLY to this number), APS_WHATSAPP_API_VERSION (v21.0). */
const DOWS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
/** "THU 11:00, FRI 3:00 PM" → slots (Eastern Time). Bad parts are left out. */
export function waSlots(raw: string): { dow: number; h: number; m: number; key: string }[] {
  const out: { dow: number; h: number; m: number; key: string }[] = [];
  for (const part of String(raw || '').split(/[,;]+/)) {
    const x = /^\s*(SUN|MON|TUE|WED|THU|FRI|SAT)[A-Z]*\s+(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*$/i.exec(part); if (!x) continue;
    let h = Number(x[2]); const m = Number(x[3] || 0), ap = (x[4] || '').toUpperCase();
    if (ap === 'PM' && h < 12) h += 12; if (ap === 'AM' && h === 12) h = 0;
    if (h > 23 || m > 59) continue;
    const dow = DOWS.indexOf(x[1].slice(0, 3).toUpperCase());
    out.push({ dow, h, m, key: DOWS[dow] + ' ' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') });
  }
  return out.slice(0, 6);
}
export function whatsappConfigFrom(env: NodeJS.ProcessEnv) {
  const t = (v: unknown) => String(v === undefined || v === null ? '' : v).trim();
  const test = t(env.APS_WHATSAPP_TEST_TO).replace(/[^\d+]/g, '');
  return {
    token: t(env.APS_WHATSAPP_ACCESS_TOKEN || env.aps_whatsapp_access_token),
    phoneId: /^\d{5,30}$/.test(t(env.APS_WHATSAPP_PHONE_NUMBER_ID)) ? t(env.APS_WHATSAPP_PHONE_NUMBER_ID) : '',
    template: /^[a-z0-9_]{1,512}$/.test(t(env.APS_WHATSAPP_TEMPLATE)) ? t(env.APS_WHATSAPP_TEMPLATE) : '',
    lang: /^[a-z]{2,3}(_[A-Z]{2})?$/.test(t(env.APS_WHATSAPP_TEMPLATE_LANG)) ? t(env.APS_WHATSAPP_TEMPLATE_LANG) : 'en_US',
    testTo: /^\+\d{8,15}$/.test(test) ? test : '',
    apiVersion: /^v\d{1,3}\.\d$/.test(t(env.APS_WHATSAPP_API_VERSION)) ? t(env.APS_WHATSAPP_API_VERSION) : 'v21.0',
    // v0.67.0: the template has two quick-reply buttons (✅ Available / ❌ Not available) — the answer comes back through the webhook
    buttons: /^(on|true|1|yes)$/i.test(t(env.APS_WHATSAPP_TEMPLATE_BUTTONS)),
    // v0.67.2: approved AUTHENTICATION template (Meta's one-time-password type, with a Copy code button) for verifying WhatsApp numbers
    otpTemplate: /^[a-z0-9_]{1,512}$/.test(t(env.APS_WHATSAPP_OTP_TEMPLATE)) ? t(env.APS_WHATSAPP_OTP_TEMPLATE) : '',
    // v0.67.0: scheduled reminders, e.g. "THU 11:00" or "THU 11:00, FRI 15:00" (Eastern Time); empty = off
    auto: waSlots(t(env.APS_WHATSAPP_AUTO)),
    // v0.67.0 webhook (Meta → Azure): the verify token you type in Meta, and the Meta app secret that signs every call
    verifyToken: t(env.APS_WHATSAPP_VERIFY_TOKEN || env.aps_whatsapp_verify_token),
    appSecret: t(env.APS_WHATSAPP_APP_SECRET || env.aps_whatsapp_app_secret),
  };
}
const onOff = (v: unknown, dflt: boolean) => { const t = String(v === undefined ? '' : v).trim(); return t === '' ? dflt : /^(on|true|1|yes)$/i.test(t); };
const intIn = (v: unknown, dflt: number, lo: number, hi: number) => { const t = String(v === undefined ? '' : v).trim(); const n = Math.floor(Number(t)); return t === '' || !isFinite(n) ? dflt : Math.min(hi, Math.max(lo, n)); };
export function workspaceConfigFrom(env: NodeJS.ProcessEnv, allowedDomains: string[]): WorkspaceConfig {
  const list = (v: unknown) => String(v || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const doms = list(env.WORKSPACE_DOMAINS).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
  return {
    enabled: onOff(env.WORKSPACE_ENABLED, false), domains: doms.length ? doms : allowedDomains.slice(),
    reminderOn: onOff(env.WORKSPACE_REMINDER_ENABLED, true), inactiveDays: intIn(env.WORKSPACE_INACTIVE_DAYS, 30, 7, 365), newDays: intIn(env.WORKSPACE_NEW_DAYS, 14, 1, 90),
    cooldownDays: intIn(env.WORKSPACE_REMINDER_COOLDOWN_DAYS, 30, 1, 365), syncMinutes: intIn(env.WORKSPACE_SYNC_MINUTES, 360, 15, 10080),
    adminSuspend: onOff(env.WORKSPACE_ADMIN_SUSPEND, true), bodView: onOff(env.WORKSPACE_BOD_VIEW, false), bulkMax: intIn(env.WORKSPACE_BULK_MAX, 25, 1, 100), reminderHourly: intIn(env.WORKSPACE_REMINDER_HOURLY, 500, 10, 2000),
    exclude: list(env.WORKSPACE_EXCLUDE).filter((e) => e.indexOf('@') > 0),
  };
}
const DEFAULT_ALLOWED_DOMAINS = ['avvaiyarpadasalai.org', 'amchats.org', 'namaps.org', 'apsamerica.org'];

export function parseList(raw: string | undefined, name: string, fallback: string[] = []): string[] {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback.slice();
  const text = String(raw).replace(/^\uFEFF/, '').trim();
  try {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) throw new Error('not a list');
    return parsed.map((x) => String(x));
  } catch { /* v0.15.1: maybe a list copied from a .gs file — see below */ }
  const js = jsStyleList(text);
  if (js) {
    console.warn(`[Config] "${name}" is written with single quotes (as in a .gs file) — read ${js.length} entries. Tip: store it as JSON with double quotes, e.g. ["a@x.org","b@x.org"].`);
    return js;
  }
  // Same behaviour as getConfigList_: warn and use the fallback — never print the value (not even part of it).
  console.error(`[Config] "${name}" is not a list Azure can read — it must look like ["a@x.org","b@x.org"] (double quotes). Using the fallback (${fallback.length} entries), so these people do not get this role on Azure.`);
  return fallback.slice();
}

/** v0.15.1: a list pasted from a .gs file — ['a@x.org', 'b@x.org',] with single or double quotes, line breaks, a trailing
 *  comma and // comments. Plain quoted strings only; anything else (code, concatenation, variables) → null. */
export function jsStyleList(text: string): string[] | null {
  const body = text.replace(/^\s*\/\/.*$/gm, '').trim().replace(/;\s*$/, '');
  if (!/^\[[\s\S]*\]$/.test(body)) return null;
  const out: string[] = [];
  const re = /\s*(?:'([^'\\\n]*)'|"([^"\\\n]*)")\s*(?:,|(?=\]$))/y;
  const inner = body.slice(1, -1).replace(/\/\/[^\n]*/g, '');
  const src = inner.trim() + ']';
  let i = 0;
  re.lastIndex = 0;
  while (i < src.length - 1) {
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) return null;
    out.push(m[1] !== undefined ? m[1] : m[2]);
    i = re.lastIndex;
    while (i < src.length - 1 && /\s/.test(src[i])) i++;
  }
  return out;
}

/** A Key Vault reference App Service could not resolve stays as the literal "@Microsoft.KeyVault(...)" text —
 *  treat it as not set (and say which setting), never as a value. */
function resolved(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const v = env[name];
  if (v && /^@Microsoft\.KeyVault\(/i.test(v.trim())) { console.warn(`[Config] ${name}: Key Vault reference not resolved yet — treated as not set.`); return undefined; }
  return v;
}

/** Plain Code.gs settings (same names as the Script Properties) for the read-only runtime. Anything that could be a
 *  secret is never included, whatever its prefix. */
export function scriptSettingsFrom(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    // v0.23.4: + the Exam Question Paper spreadsheet IDs (Azure's own app settings — AZURE_SETTING_KEYS — so a TEST app reads the TEST sheet)
    if (v === undefined || !(/^(APS_|TCC_|TTM_|CTA_|ROSTER_|ATTENDANCE_|SPECIAL_CLASSES_)/.test(k) || k === 'ZOHO_SYNC_SPREADSHEET_ID' || k === 'LIVE_QUESTION_PAPER_SPREADSHEET_ID' || k === 'TEST_QUESTION_PAPER_SPREADSHEET_ID') || /SECRET|TOKEN|PASSWORD|KEY|JSON|CREDENTIAL/i.test(k)) continue;
    out[k] = String(v);
  }
  return out;
}

export function loadConfig(envIn: NodeJS.ProcessEnv = process.env): AppConfig {
  const env: NodeJS.ProcessEnv = {};
  // App Service also exposes every setting a second time as APPSETTING_<name>; only the real names are read.
  for (const k of Object.keys(envIn)) if (!k.startsWith('APPSETTING_')) env[k] = resolved(envIn, k);
  const runningInAzure = !!envIn.WEBSITE_SITE_NAME; // set by Azure App Service on every app
  const nodeEnv = (env.NODE_ENV === 'production' || env.NODE_ENV === 'test') ? env.NODE_ENV : 'development';
  const cfg: AppConfig = {
    env: runningInAzure ? 'production' : nodeEnv,
    port: Number(env.PORT || 8080),
    publicBaseUrl: String(env.PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
    oauthClientId: String(env.GOOGLE_OAUTH_CLIENT_ID || ''),
    oauthClientSecret: String(env.GOOGLE_OAUTH_CLIENT_SECRET || ''),
    allowedDomains: parseList(env.APS_ALLOWED_DOMAINS, 'APS_ALLOWED_DOMAINS', DEFAULT_ALLOWED_DOMAINS).map((d) => d.trim().toLowerCase()),
    superadminEmails: parseList(env.SUPERADMIN_EMAILS, 'SUPERADMIN_EMAILS'),
    adminEmails: parseList(env.ADMIN_EMAILS, 'ADMIN_EMAILS'),
    headmasterEmails: parseList(env.HEADMASTER_EMAILS, 'HEADMASTER_EMAILS'),
    bodEmails: parseList(env.VCFO_AMCHATS_BOD_EMAILS, 'VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: parseList(env.ON_CALL_COORDINATOR_EMAILS, 'ON_CALL_COORDINATOR_EMAILS'),
    sessionTtlSeconds: Number(env.SESSION_TTL_SECONDS || 21600), // 6 hours, as SESSION_TTL_SECONDS in Code.gs
    dataMode: env.APS_DATA_MODE === 'fixture' ? 'fixture' : 'sheets',
    fixturePath: String(env.APS_FIXTURE_PATH || 'local-data/fixture.json'),
    targetSpreadsheetId: String(env.TARGET_SPREADSHEET_ID || ''),
    serviceAccountJson: String(env.GOOGLE_SERVICE_ACCOUNT_JSON || ''),
    impersonateUser: String(env.GOOGLE_IMPERSONATE_USER || ''),
    dashboardHtmlPath: String(env.DASHBOARD_HTML_PATH || 'public/Dashboard.html'),
    rolePermissionsJson: String(env.ROLE_PERMISSIONS_JSON || ''),
    rosterHiddenStaffAdditionalEmails: parseList(env.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS, 'ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS'),
    gradingTeamEmails: parseList(env.APS_GRADING_TEAM_EMAILS, 'APS_GRADING_TEAM_EMAILS'),
    classesAlwaysShowEmailsRaw: env.APS_CLASSES_ALWAYS_SHOW_EMAILS === undefined ? null : String(env.APS_CLASSES_ALWAYS_SHOW_EMAILS),
    dashboardEnvironment: String(env.APS_ENVIRONMENT || ''),
    countryFeatureOn: String(env.APS_COUNTRY_FEATURE || 'on').trim().toLowerCase() !== 'off',
    attendanceSpreadsheetId: String(env.ATTENDANCE_SPREADSHEET_ID || ''),
    scriptSettings: scriptSettingsFrom(env),
    appsScriptBridgeUrl: String(env.APPS_SCRIPT_BRIDGE_URL || '').trim(),
    appsScriptBridgeSecret: String(env.APPS_SCRIPT_BRIDGE_SECRET || '').trim(),
    agentSugaSecret: String(env.AGENT_SUGA_SECRET || '').trim(),
    zohoClientId: String(env.ZOHO_CLIENT_ID || '').trim(), zohoClientSecret: String(env.ZOHO_CLIENT_SECRET || '').trim(), zohoRefreshToken: String(env.ZOHO_REFRESH_TOKEN || '').trim(),
    zohoAccountsUrl: String(env.ZOHO_ACCOUNTS_URL || 'https://accounts.zoho.com').trim().replace(/\/+$/, ''), zohoApiDomain: String(env.ZOHO_API_DOMAIN || 'https://www.zohoapis.com').trim().replace(/\/+$/, ''),
    agentSugaUrl: String(env.AGENT_SUGA_URL || '').trim().replace(/\/+$/, ''),
    heartbeatEnabled: String(env.AZURE_HEARTBEAT || 'on').trim().toLowerCase() !== 'off',
    writeThroughEnabled: String(env.AZURE_WRITE_THROUGH || 'on').trim().toLowerCase() !== 'off',
    sqlServer: String(env.SQL_SERVER || '').trim().replace(/^tcp:/i, '').replace(/,1433$/, ''),
    sqlDatabase: String(env.SQL_DATABASE || '').trim(),
    dbSyncMinutes: Math.min(60, Math.max(1, Math.floor(Number(env.DB_SYNC_MINUTES) || 5))),
    dbCopyBooks: String(env.DB_COPY || '').toLowerCase().split(/[\s,]+/).filter((b) => b === 'main' || b === 'attendance'),
    theme: String(env.AZURE_THEME || '').trim().toLowerCase() !== 'off',
    dbReadAfterSave: String(env.DB_READ_AFTER_SAVE || '').trim().toLowerCase() === 'all' ? 'all' : 'session',
    dbReadBooks: String(env.DB_READS || '').toLowerCase().split(/[\s,]+/).filter((b) => b === 'main' || b === 'attendance'),
    dbCopyExclude: String(env.DB_COPY_EXCLUDE || '').trim(), // v0.8.3: a space / line break pasted into Key Vault never breaks the signature
    sessionStore: String(env.AZURE_SESSION_STORE || '').trim().toLowerCase() === 'memory' ? 'memory' : 'sql',
    jobsOnAzure: String(env.AZURE_JOBS || '').trim(),
    timedJobsOnAzure: String(env.AZURE_TIMED_JOBS || '').trim(),
    classLiveEnabled: String(env.AZURE_CLASS_LIVE || 'on').trim().toLowerCase() !== 'off',
    classLiveMode: (['compare', 'native', 'azure', 'off'].indexOf(String(env.AZURE_CLASS_LIVE || 'on').trim().toLowerCase()) > -1 ? String(env.AZURE_CLASS_LIVE).trim().toLowerCase() : 'on') as 'on' | 'compare' | 'native' | 'azure' | 'off',
    chatOwner: String(env.CHAT_OWNER || '').trim().toLowerCase() === 'azure' ? 'azure' : 'apps-script',
    scOwner: String(env.SC_OWNER || '').trim().toLowerCase() === 'azure' ? 'azure' : 'apps-script',
    nativeShadow: String(env.NATIVE_SHADOW || '').trim(),
    nativeWrite: String(env.NATIVE_WRITE || '').trim(),
    nativeShadowOnStart: String(env.NATIVE_SHADOW_ON_START || '').trim().toLowerCase() === 'on',
    tablesOwned: parseTablesOwner(env.TABLES_OWNER),
    tablesUnknown: String(env.TABLES_OWNER || '').split(',').map((x) => x.trim()).filter((x) => x && x.toLowerCase() !== 'all' && TABLE_KEYS.indexOf(x) < 0),
    tablesCheckSeconds: Math.min(3600, Math.max(30, Number(env.TABLES_CHECK_SECONDS) || 300)), // v0.29.1: was 120 (each check hashes the sheets in Apps Script)
    mailEnabled: String(env.AZURE_MAIL || '').trim().toLowerCase() === 'on',
    mailFrom: String(env.MAIL_FROM || 'donotreply@avvaiyarpadasalai.org').trim().toLowerCase(),
    mailDisplayName: String(env.MAIL_DISPLAY_NAME || 'APS Dashboard Tickets').trim(),
    mailTestTo: String(env.MAIL_TEST_TO || '').trim().toLowerCase(),
    perfSwrSeconds: env.PERF_SWR_SECONDS === undefined || String(env.PERF_SWR_SECONDS).trim() === '' ? 300 : Math.min(1800, Math.max(0, Math.floor(Number(env.PERF_SWR_SECONDS) || 0))),
    perfCacheSeconds: env.PERF_CACHE_SECONDS === undefined || String(env.PERF_CACHE_SECONDS).trim() === '' ? 30 : Math.min(300, Math.max(0, Math.floor(Number(env.PERF_CACHE_SECONDS) || 0))),
    shadowSample: Math.min(100, Math.max(0, Math.floor(Number(env.SHADOW_SAMPLE) || 0))),
    shadowDailyCap: Math.min(5000, Math.max(1, Math.floor(Number(env.SHADOW_DAILY_CAP) || 400))),
    shadowIgnore: String(env.SHADOW_IGNORE || '').trim(),
    smokeAccounts: String(env.SMOKE_TEST_ACCOUNTS || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+$/.test(x)).slice(0, 12),
    onlineNow: /^(on|true|1|yes)$/i.test(String(env.ONLINE_NOW || '').trim()),
    availNaEmail: !/^(off|false|0|no)$/i.test(String(env.APS_AVAILABILITY_NA_EMAIL || '').trim()),
    contactProfile: contactConfigFrom(env),
    onCallLink: { enabled: !/^(off|false|0|no)$/i.test(String(env.APS_ONCALL_LINK || '').trim()),
      actor: /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(String(env.APS_ONCALL_LINK_ACTOR || '').trim()) ? String(env.APS_ONCALL_LINK_ACTOR).trim().toLowerCase() : '',
      minutes: Math.min(60, Math.max(2, Math.floor(Number(env.APS_ONCALL_LINK_MINUTES) || 5))) },
    whatsapp: whatsappConfigFrom(env),
    availabilityText: { enabled: !/^(off|false|0|no)$/i.test(String(env.APS_AVAILABILITY_TEXT || '').trim()),
      url: /^https:\/\/[^\s"'<>]+$/.test(String(env.APS_AVAILABILITY_TEXT_URL || '').trim()) ? String(env.APS_AVAILABILITY_TEXT_URL).trim() : 'https://www.namaps.org/dashboard' },
    navV2: /^(on|true|1|yes)$/i.test(String(env.NAV_V2 || '').trim()),
    headerV2: /^(on|true|1|yes)$/i.test(String(env.HEADER_V2 || '').trim()),
    errorNotices: /^(on|true|1|yes)$/i.test(String(env.ERROR_NOTICES || '').trim()),
    supportEmail: /^[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}$/.test(String(env.SUPPORT_EMAIL || '').trim()) ? String(env.SUPPORT_EMAIL).trim() : '',
    supportUrl: /^https:\/\/[^\s"'<>]{1,300}$/.test(String(env.SUPPORT_URL || '').trim()) ? String(env.SUPPORT_URL).trim() : '',
    globalProcessing: /^(on|true|1|yes)$/i.test(String(env.GLOBAL_PROCESSING || '').trim()),
    processingPortraitUrl: /^https:\/\/[^\s"'<>]{1,400}$/.test(String(env.PROCESSING_PORTRAIT_URL || '').trim()) ? String(env.PROCESSING_PORTRAIT_URL).trim() : '',
    community: /^(on|true|1|yes)$/i.test(String(env.COMMUNITY_ENABLED || '').trim()),
    workspace: workspaceConfigFrom(env, parseList(env.APS_ALLOWED_DOMAINS, 'APS_ALLOWED_DOMAINS', DEFAULT_ALLOWED_DOMAINS).map((d) => d.trim().toLowerCase())),
    availability: availabilityConfigFrom(env),
    transcript: /^(on|true|1|yes)$/i.test(String(env.TRANSCRIPT_ENABLED || '').trim()),
    langToggle: /^(on|true|1|yes)$/i.test(String(env.LANG_TOGGLE || '').trim()),
    transcriptLogoUrl: /^https:\/\/[^\s"'<>]+$/.test(String(env.TRANSCRIPT_LOGO_URL || '').trim()) ? String(env.TRANSCRIPT_LOGO_URL).trim() : 'https://www.avvaiyarpadasalai.org/media/aps-logo.jpg',
    attReadsSql: /^(on|true|1|yes)$/i.test(String(env.ATT_READS_SQL || '').trim()),
    attSqlMinutes: env.ATT_SQL_MINUTES === undefined || String(env.ATT_SQL_MINUTES).trim() === '' ? 15 : Math.min(1440, Math.max(0, Math.floor(Number(env.ATT_SQL_MINUTES) || 0))),
    reconcileHours: env.RECONCILE_HOURS === undefined || String(env.RECONCILE_HOURS).trim() === '' ? 6 : Math.min(168, Math.max(0, Math.floor(Number(env.RECONCILE_HOURS) || 0))),
    reportProblems: String(env.REPORT_PROBLEMS || '').trim().toLowerCase() === 'on',
    parallelRunOn: String(env.PARALLEL_RUN || '').trim().toLowerCase() === 'on',
    parallelRunUsers: String(env.PARALLEL_RUN_USERS || '').trim(),
    parallelRunOfficialUrl: String(env.PARALLEL_RUN_OFFICIAL_URL || '').trim(),
    mailJobs: String(env.AZURE_MAIL_JOBS || '').trim(),
    mailJobsPreviewTo: String(env.MAIL_JOBS_PREVIEW_TO || '').trim().toLowerCase(),
    testEmail: { mode: String(env.TEST_EMAIL_MODE || ''), redirectTo: String(env.TEST_EMAIL_REDIRECT_TO || ''), dailyCap: String(env.TEST_EMAIL_DAILY_CAP || '') },
    devLogin: env.DEV_LOGIN === '1',
    runningInAzure,
  };
  return cfg;
}

/** Problems that must stop the app from starting. Secrets are named, never printed. */
export function configProblems(cfg: AppConfig): string[] {
  const p: string[] = [];
  if (cfg.devLogin && (cfg.runningInAzure || cfg.env === 'production')) p.push('DEV_LOGIN must never be enabled in Azure / production.');
  if (cfg.env === 'production') {
    if (!cfg.publicBaseUrl.startsWith('https://')) p.push('PUBLIC_BASE_URL must be the https:// address of the app.');
    if (!cfg.oauthClientId) p.push('GOOGLE_OAUTH_CLIENT_ID is not set.');
    if (!cfg.oauthClientSecret) p.push('GOOGLE_OAUTH_CLIENT_SECRET is not set (Key Vault reference).');
    if (cfg.dataMode === 'fixture') p.push('APS_DATA_MODE=fixture is for local development only.');
  }
  return p;
}

/** Not fatal: the app starts, Admin / Super Admin / HM / BOD (named in the role lists) can sign in, and anything that
 *  needs the Google Sheet answers with a clear message until Phase 0 (service account) is finished. */
export function configWarnings(cfg: AppConfig): string[] {
  const w: string[] = [];
  if (cfg.dataMode === 'sheets' && cfg.env !== 'test') {
    if (!cfg.targetSpreadsheetId) w.push('TARGET_SPREADSHEET_ID is not set.');
    if (!cfg.serviceAccountJson) w.push('GOOGLE_SERVICE_ACCOUNT_JSON is not set — Google Sheet data is unavailable until the service account exists (Phase 0).');
    if (!cfg.impersonateUser) w.push('GOOGLE_IMPERSONATE_USER is not set.');
    if (cfg.chatOwner === 'azure' && !(cfg.sqlServer && cfg.sqlDatabase)) w.push('CHAT_OWNER=azure needs SQL_SERVER + SQL_DATABASE — the chat shows "not available" until the database is set.');
    if (cfg.scOwner === 'azure' && !(cfg.sqlServer && cfg.sqlDatabase)) w.push('SC_OWNER=azure needs SQL_SERVER + SQL_DATABASE — Special Classes saves are refused until the database is set.');
    if (cfg.tablesOwned.length && !(cfg.sqlServer && cfg.sqlDatabase)) w.push('TABLES_OWNER is set but SQL_SERVER + SQL_DATABASE are not — those saves keep running in Apps Script.');
    if (cfg.tablesUnknown.length) w.push('TABLES_OWNER names not known (ignored): ' + cfg.tablesUnknown.join(', ') + ' — use all, or ' + TABLE_KEYS.join(', ') + '.');
    if (cfg.mailEnabled && !cfg.allowedDomains.includes(cfg.mailFrom.split('@')[1] || '')) w.push('MAIL_FROM must be a mailbox in your Workspace domain (APS_ALLOWED_DOMAINS) — Azure email stays off.');
    if (cfg.mailJobs && !cfg.mailEnabled) w.push('AZURE_MAIL_JOBS is set but AZURE_MAIL is not "on" — no email job runs on Azure (Apps Script keeps sending).');
    if (cfg.mailJobsPreviewTo && !cfg.allowedDomains.includes(cfg.mailJobsPreviewTo.split('@')[1] || '')) w.push('MAIL_JOBS_PREVIEW_TO must be one APS address — no email job runs on Azure until it is fixed or removed.');
    if (!cfg.mailEnabled && cfg.mailTestTo) w.push('MAIL_TEST_TO is set but AZURE_MAIL is not "on" — no test email is sent.');
    if (!cfg.scriptSettings.LIVE_QUESTION_PAPER_SPREADSHEET_ID) w.push('LIVE_QUESTION_PAPER_SPREADSHEET_ID is not set — Examination → Exam Question Paper shows "not configured" on Azure (same value as the Apps Script Script Property).');
    if (!cfg.appsScriptBridgeUrl || !cfg.appsScriptBridgeSecret) w.push('APPS_SCRIPT_BRIDGE_URL / APPS_SCRIPT_BRIDGE_SECRET not set — live data (online now, last login, class status, on-call banner) stays empty (Phase 3).');
    else if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(cfg.appsScriptBridgeUrl)) w.push('APPS_SCRIPT_BRIDGE_URL must be the Apps Script web app address (https://script.google.com/macros/s/…/exec).');
    else if (cfg.appsScriptBridgeSecret.length < 32) w.push('APPS_SCRIPT_BRIDGE_SECRET is shorter than 32 characters — the bridge is not used.');
  }
  return w;
}

/** v0.27.0: the tables Azure SQL can own (src/db/tablesOwner.ts TABLES — same keys, tested). */
export const TABLE_KEYS = ['userRoles', 'userCountry', 'availability', 'meetLinks', 'hmVp', 'accessControl', 'ctaSelection', 'tickets', 'leave', 'schoolLeave', 'feedback', 'appreciationConfig', 'settings', 'attendance'];
/** v0.32.0: tables whose saves also send email — switched on only by name (TABLES_OWNER=all,tickets), never by 'all' alone. */
export const OPT_IN_TABLES = ['tickets', 'leave', 'schoolLeave', 'settings', 'attendance']; // v0.41.0: attendance by name only
export function parseTablesOwner(raw: unknown): string[] {
  const parts = String(raw || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (parts.some((x) => x.toLowerCase() === 'all')) return TABLE_KEYS.filter((k) => OPT_IN_TABLES.indexOf(k) < 0 || parts.indexOf(k) > -1);
  return TABLE_KEYS.filter((k) => parts.indexOf(k) > -1);
}
