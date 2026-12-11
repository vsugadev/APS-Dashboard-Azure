/**
 * AzureBridge.gs — APS Classroom Dashboard r122 (r127: + the r123 Teacher Copy / Send to Student settings in the export list; r131: heartbeat action; r132: write-through of Admin settings saves; r133: read-through of the remaining read screens; r134: teacher class-card write-through + the REVERSE bridge for Special Classes owned by Azure SQL; r135: every remaining dashboard action + Promise results + large uploads; r136: chat owned by Azure SQL; r137: live Google Meet class status for Azure + jobs run on Azure's timetable; r138: + classMeetEndedMarkMap in the export list; r139: email jobs sent by Azure — action mailJob + SPECIAL_CLASS_COURSE_IDS / CLASSROOM_TYPE_OVERRIDES in the export list; r140: shadow comparison — the read screens Azure compares with this project during the parallel run; r141: the fixed-time daily / weekly jobs on Azure's timetable; r142: + the Tamil Thadam / quiz material / daily summary spreadsheet IDs in the export list; r143: + School Leave admin, Temp Teacher, Examination announcement / publish and letter actions in the call / read lists; r144: + Head Master & Vice Principal saves; r145: tables owned by Azure SQL with the Google Sheet kept as the live backup — actions mirror / mirrorStatus / mirrorRead + apsTablesForward_; r146: + Head Master & VP access, Access Control and the weekly Teacher Availability form as owned tables; r147: + the settings / state the daily syncs read, so Azure's native shadow runs see what Apps Script sees; r148: reverse-bridge text signed as pure ASCII; r149: + TAMIL_THADAM_CERTIFICATE_YEARS in the export list — screens moved to Azure; r150: Tickets as an owned table (by name only) + action tkAttach for their attachments; r151: Apply Leave as an owned table (by name only) + action lvAttendance for a student's attendance; r152: School Leave / parent feedback / Teacher Appreciation settings as owned tables + AZURE_PRIMARY=redirect; r153: five Classroom-reading screens answered by Azure; r154: settings (Script Properties) written only by six dashboard saves can be owned by Azure SQL — TABLES_OWNER=…,settings; r156: attendance owned by Azure SQL — TABLES_OWNER=…,attendance: week sheets as a sheet family, overrides saved on Azure, the sync run on Azure (apsAttendanceForward_ / reverse action attSync), its Script Properties mirrored here; r157: Zoho CRM requests made by Azure — ZOHO_VIA_AZURE=on, azureZohoFetch_ / reverse action zohoFetch; r158: daily syncs written by Azure — actions jobBase / jobApply, AZURE_JOB_WRITES_; r159: APS_SETTINGS_META moved to the second store, packed; r160: + New_Student_Email_Log in the roster job's write list). A separate file of the SAME Dashboard Apps Script project (globals are
 * shared across .gs files; it reuses the Parent Portal bridge helpers portalErr_ / portalHex_ and zhSafeErr_).
 * Kept out of Code.gs so adding / removing the Azure bridge never touches the main file.
 */
/* ==========================================================================
 *  r122 — ☁️ AZURE DASHBOARD LIVE-DATA BRIDGE (signed, READ-ONLY, server-to-server)
 * --------------------------------------------------------------------------
 *  The Azure version of the dashboard (strangler migration, Phase 3) reads the SAME live data this project keeps in
 *  Script / User Properties: online now (presenceMap), last login, onboarded students, manual class status + the
 *  started mark, on-call teachers, the Hide/Show staff toggle, sync status / diagnostics and the settings admins save
 *  from the dashboard. Apps Script stays production; this endpoint never changes anything.
 *   - Reached through the existing doPost (PortalBridge.gs) when the body has azure:1 — the Parent Portal path is
 *     unchanged. Body: { azure:1, p:<JSON string>, ts:<ms>, nonce:<uuid>, sig:hex(HMAC(AZURE_BRIDGE_SECRET, ts+'.'+nonce+'.'+p)) }.
 *     ts within 5 minutes; each nonce works once (CacheService, 10 min). Separate secret from the Portal: Script Property
 *     AZURE_BRIDGE_SECRET (at least 32 characters; the same value is in Azure Key Vault). Unset → NOT_CONFIGURED.
 *   - One action: liveSnapshot → { v:1, at, script:{…}, user:{…} } with ONLY the allow-listed keys below
 *     (exact names + per-person prefixes). Secrets / credentials are refused by name AND by pattern, whatever the lists
 *     say. Roles, role permissions, the environment label and spreadsheet IDs are Azure's own and are not sent.
 *   - The Azure app keeps the snapshot ~20 s and calls only while someone uses the Azure dashboard. Successful calls
 *     are not logged to Portal_Bridge_Log (no sheet write per call); failures go to the execution log (no values).
 *   - The lists are mirrored in the Azure project (src/live/allowlist.ts); its tests fail if they ever differ.
 *   - r131 — second action, heartbeat (the first write): { action:'heartbeat', v:1, emails:[…] } — people using the Azure
 *     dashboard (Azure sends the e-mail of its own signed-in sessions, batched every ~15 s) are recorded exactly like
 *     a visit here (recordHeartbeat_): "online now" (presenceMap) and Last Login → DB slot (lastLoginMap). Only
 *     APS-domain e-mails, at most 200 per call, one lock + one write per store per call.
 *   - r132 — third action, call (write phase step 1, Admin settings saves): { action:'call', v:1, fn, args, email } runs
 *     ONE of the Code.gs functions in AZURE_BRIDGE_CALLS_ for that person, exactly as if they had pressed Save here:
 *     Apps Script works out the person's role ITSELF from the e-mail (getViewerRoleForEmail_ — Azure's role is never
 *     used), makes a session that lives only for this call, and the function's own checks (Admin only, Access
 *     Control tab, read-only roles, validation, locks, audit with the person's e-mail) decide. Not in the list → refused.
 *     The list is mirrored in Azure (src/api/endpoints/writes.ts); its test fails if they differ.
 *   - r133 — the same call action also runs the read screens Azure cannot read itself yet (they need Classroom, Drive,
 *     Zoho, locks …): AZURE_BRIDGE_READS_. Same rules: role decided here, the function's own checks, nothing else.
 * ========================================================================== */
var AZURE_BRIDGE_LIVE_KEYS_ = [
  'APS_CLASSES_ALWAYS_SHOW_EMAILS', 'APS_CLASSES_PRIMARY_ONLY_PREFIXES', 'APS_CLASSROOM_ROSTER_ACADEMIC_YEAR',
  'APS_CLASSROOM_ROSTER_ENABLED', 'APS_CLASS_TEACHER_AVAILABILITY_ACADEMIC_YEAR', 'APS_AVAIL_REMINDER_ENABLED', 'APS_AVAIL_REMINDER_LAST',
  'APS_CLASS_TEACHER_AVAILABILITY_EMAIL_ENABLED', 'APS_CLASS_TEACHER_AVAILABILITY_EMAIL_TO',
  'APS_CLASS_TEACHER_AVAILABILITY_EXCLUDE_EMAILS', 'APS_CLASS_TEACHER_AVAILABILITY_EXCLUDE_PREFIXES',
  'APS_CLASS_TEACHER_AVAILABILITY_HOUR', 'APS_CLASS_TEACHER_AVAILABILITY_TIMEZONE', 'APS_COUNTRY_FEATURE',
  'APS_GOOGLE_REVIEW_URL', 'APS_LEAVE_MAX_DAYS', 'APS_LEAVE_MAX_PAST_DAYS', 'APS_SCHOOL_LEAVE_ENABLED',
  'ASSIGNMENT_MONITORING_CONFIG', 'CACHE_SHEET_ID', 'ATTENDANCE_EXCLUDED_EMAILS', 'ATTENDANCE_MAIL_ADMIN_CC', 'ATTENDANCE_MAIL_FROM',
  'ATTENDANCE_ON_CALL_PREFIXES', 'ATTENDANCE_WEEK1_START', 'CLASS_CONSOLIDATION_EXCLUDE_REGEX',
  'EXAM_QUESTION_PAPER_CLOSE_AT_CLASS_START', 'EXAM_QUESTION_PAPER_HM_CAN_MANAGE',
  'EXAM_QUESTION_PAPER_RELEASE_MINUTES', 'EXAM_QUESTION_PAPER_STUDENT_TEACHER_ACCESS',
  'EXAM_QP_TEACHER_COPY_OPEN_MINUTES', 'EXAM_QP_TEACHER_COPY_EMAIL_ENABLED', 'EXAM_QP_SEND_TO_STUDENT_OPEN_MINUTES', // r123 Admin settings
  'FINAL_APPROVER_EMAIL',
  'GRADES_DATA_GEN', 'GRADES_LAST_SYNC_JSON', 'GRADE_CHANGE_APPROVER_EMAILS', 'HIDDEN_TEACHER_EMAIL_PREFIXES',
  'MISSING_GRADING_CONFIG', 'REFERENCE_LETTER_APPROVER_EMAILS', 'REFERENCE_LETTER_FINAL_APPROVER_EMAIL',
  'ROSTER_DATA_GEN', 'SCHOOL_LEAVE_EMAIL_LISTS', 'SCHOOL_LEAVE_EMAIL_PROFILE', 'SPECIAL_CLASSES_EMPTY_TEXT',
  'SPECIAL_CLASSES_INTRO_TEXT', 'SPECIAL_CLASSES_SHEET_NAME', 'SPECIAL_CLASSES_SHOW_COMPLETED',
  'TCC_CLEANUP_GRACE_MINUTES', 'TEMP_TEACHER_REMOVAL_HOUR', 'TICKET_MAIL_ALLOW_MAILAPP_FALLBACK', 'TICKET_MAIL_FROM',
  'ZOHO_SYNC_JOB', 'attendanceLastSyncSummary_v1', 'attendanceSyncDiagnostic_v1', 'classStartedMarkMap', 'classMeetEndedMarkMap',
  'SPECIAL_CLASS_COURSE_IDS', 'CLASSROOM_TYPE_OVERRIDES', // r139: classroom types for the weekly Multiple Classrooms report built on Azure
  'TAMIL_THADAM_SPREADSHEET_ID', 'EXAM_QUIZ_MATERIAL_SHEET_ID', 'DAILY_SUMMARY_SPREADSHEET_ID', // r142: spreadsheet IDs (not secrets) read by screens Azure answers itself; the question paper IDs are Azure app settings (AZURE_BRIDGE_AZURE_SETTING_KEYS_)
  'TAMIL_THADAM_CERTIFICATE_YEARS', // r149: the Tamil Thadam screen is answered by Azure itself (v0.31.0)
  'AZURE_PRIMARY', // r152: Azure's readiness line shows whether this project sends people to Azure
  'TEACHER_APPRECIATION_EMAILS', 'examAnnouncementSeq_v1', // r154: settings Azure SQL can own (TABLES_OWNER=…,settings)
  'classStatusMap', 'lastLoginMap', 'lastSync', 'lastSyncError', 'onCallTeachers_v1', 'onboardedStudents',
  'presenceMap', 'rosterHiddenStaffVisible_v1', 'liveMap', 'teacherNotInClassMap', 'needsTechSupportMap',
  'teacherAvailabilityRealtimeMap', 'externalActivityRealtimeMap',
  // v0.29.0 / r147: settings + state the daily syncs read (native shadow runs on Azure)
  'ON_CALL_NAMED_TEACHER_EMAIL', 'ON_CALL_ADDITIONAL_NAMED_TEACHER_EMAILS', 'APS_DAILY_SYNC_ENABLED', 'APS_CLASS_SUPPORT_ENABLED', 'APS_CLASS_SUPPORT_ADD_TO_CLASSROOM', 'attendanceSheetLayout_v1', 'attendanceFinalizedThrough_v3', 'ATTENDANCE_PREVIOUS_WEEK_GRACE_HOURS', 'ROSTER_SYNC_RUNNING', 'ROSTER_LAST_SYNC_JSON', 'APS_GRADING_EXCLUDE_PREFIXES', 'ROSTER_DEFERRED', 'APS_CLASSROOM_ROSTER_INCLUDE_INVITATIONS', 'NEW_STUDENT_EMAIL_ENABLED', 'NEW_STUDENT_EMAIL_SINCE', 'GRADES_DEFERRED', 'APS_MEET_AUTOMAP_RETRY_DAYS', 'APS_MEET_AUTOMAP_NOTFOUND',
];
var AZURE_BRIDGE_LIVE_PREFIXES_ = ['GOOGLE_REVIEW_PROMPT_', 'apsStudentNoticeAccepted_v1:'];
var AZURE_BRIDGE_AZURE_SETTING_KEYS_ = [
  'SUPERADMIN_EMAILS', 'ADMIN_EMAILS', 'HEADMASTER_EMAILS', 'VCFO_AMCHATS_BOD_EMAILS', 'ON_CALL_COORDINATOR_EMAILS',
  'ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS', 'APS_GRADING_TEAM_EMAILS', 'dashboardRolePermissions_v1',
  'APS_ENVIRONMENT', 'TARGET_SPREADSHEET_ID', 'ATTENDANCE_SPREADSHEET_ID', 'SPECIAL_CLASSES_SPREADSHEET_ID',
  'ZOHO_SYNC_SPREADSHEET_ID', 'LIVE_QUESTION_PAPER_SPREADSHEET_ID', 'TEST_QUESTION_PAPER_SPREADSHEET_ID' // r142: TEST id is Azure's own too (environment separation)
];
var AZURE_BRIDGE_NEVER_KEYS_ = [
  'ATTENDANCE_OAUTH_CLIENT_ID', 'ATTENDANCE_OAUTH_CLIENT_SECRET', 'ATTENDANCE_REFRESH_TOKEN',
  'TICKET_MAIL_REFRESH_TOKEN', 'TICKET_MAIL_SERVICE_ACCOUNT_JSON', 'EXAM_QP_DOWNLOAD_KEY_SECRET',
  'PORTAL_SHARED_SECRET', 'AZURE_BRIDGE_SECRET'
];
var AZURE_BRIDGE_NEVER_RE_ = /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|SERVICE_ACCOUNT|API_KEY|CLIENT_ID|OAUTH|REFRESH|NONCE|SESSION/i;
var AZURE_BRIDGE_NONCE_PREFIX_ = 'aps_az_nonce_';
var AZURE_BRIDGE_MAX_SKEW_MS_ = 5 * 60 * 1000;
var AZURE_BRIDGE_MAX_P_ = 100000;       // r131: heartbeat batch; r132: a settings save (e.g. Assignment Monitoring config) — was 2000
var AZURE_BRIDGE_MAX_CALL_P_ = 25000000; // r135: a call may carry uploads (ticket attachments 3 × 5 MB, question paper PDF 15 MB, as base64)
var AZURE_BRIDGE_MAX_HEARTBEATS_ = 200;
/** r132 — the ONLY Code.gs functions Azure may run (Admin settings saves; synchronous; JSON in / out). */
var AZURE_BRIDGE_CALLS_ = [
  'saveAccessControl', 'saveAssignmentMonitoringConfig', 'saveMissingGradingConfig', 'saveMarkCompleteSettings',
  'saveTeacherAppreciationConfig', 'setTeacherAppreciationEmails', 'saveSpecialClassesSettings', 'saveTicketSettings',
  'setExamQuestionPaperDefaults', 'setExamQuestionPaperAutoEmail', 'setRosterHiddenStaffVisible',
  // r134: teacher class-card actions (Mark Live, Teacher NOT in Class, Needs Tech Support, availability, class status)
  'setLiveStatus', 'setTeacherNotInClassStage', 'setNeedsTechSupportStage', 'setTeacherAvailabilityStatus', 'setClassStatusManual',
  // r134: Special Classes programs — Apps Script writes its Sheet while Apps Script owns them (SPECIAL_CLASSES_OWNER not 'azure')
  'saveSpecialClass', 'setSpecialClassActive',
  // r135: every remaining dashboard action (requests, tickets, attendance, chat, exam papers, coverage, Classroom roster, Zoho, admin jobs)
  'acceptStudentLoginNotice', 'addSpecialClassEnrollments', 'addStudentToClassroom', 'addTicketParticipant', 'amAdminAction', 'applyCoverage',
  'assignStudentToClassroom', 'assignTicket', 'attachExamQuestionPaperLink', 'autoMapCourseMeetLinks', 'bulkOverrideAttendance',
  'cancelAddStudentRequest', 'cancelMyClassChangeRequest', 'cancelZohoSyncJob', 'createTempTeacherAssignment', 'createTicket',
  'deleteDashboardUserRole', 'downloadExamQuestionPaper', 'downloadExamQuestionPaperTeacherCopy', 'editAttendanceRecordStatus',
  'fetchExamQuestionPaperDownload', 'forceSyncAttendanceNow', 'forceSyncClassroomData', 'generateAnnouncementId', 'postChatMessage',
  'previewExamQuestionPaper', 'rebuildExamQuestionPaperSummary', 'recordGoogleReviewEvent', 'recordMeetJoinClick', 'recordViewerCountry',
  'refreshClassMeetLiveStatus', 'removeStudentFromClassroom', 'removeTicketParticipant', 'replyTicket', 'retryCoverage',
  'retryLeaveNotification', 'retryRemovalEmail', 'retryTeacherAppreciationFailed', 'runAuditArchiveNow', 'runSystemBackupNow',
  'runTeacherAppreciationNow', 'runTempDataCleanup', 'saveClassCoverage', 'saveCourseMeetLinkMapping', 'saveDashboardUserRole',
  'saveExamQuestionPaper', 'saveZohoFieldMapping', 'saveZohoSyncSchedule', 'sendExamQuestionPaperToAllEligible',
  'sendExamQuestionPaperToStudent', 'sendMissingGradingNow', 'sendWeeklyClassTeacherAvailabilityTestEmail', 'setExamQuestionPaperStatus',
  'setMyDefaultCountry', 'setUserCountryByAdmin', 'startZohoSyncJob', 'stepZohoSyncJob', 'submitAdminInitiatedReferenceLetter',
  'submitClassTeacherAvailability', 'submitGradeChangeRequest', 'submitLeaveRequest', 'submitParentFeedback',
  'submitReferenceLetterRequest', 'submitTimingChangeRequest', 'submitUserIdea', 'syncGrading', 'testZohoFieldMapping',
  'updateSpecialClassEnrollment', 'updateTicket',
  // r143: dashboard actions added after r135 (School Leave admin, Temp Teacher, Examination announcements / publish, letters)
  'approveSchoolLeave', 'cancelSchoolLeave', 'deleteSchoolLeaveDraft', 'saveSchoolLeave', 'sendSchoolLeaveNotification',
  'cancelTempTeacherAssignment', 'removeTempTeacherNow',
  'deleteExaminationAnnouncement', 'modifyExaminationAnnouncement', 'postExaminationAnnouncement', 'publishExaminationToCourses',
  'retryFailedExaminationPublish', 'generateAppreciationCertificate', 'generateTeacherAppreciationLetter',
  // r144: Admin Control → Head Master & Vice Principal Access (Admin / Super Admin; the role is decided here as for every call)
  'saveHmVpAssignment', 'setHmVpAssignmentStatus', 'addDefaultHmVpAssignments',
  // r162: 🎮 Kahoot Games — a student's attempt (written here) and the Admin import from the Nilai PDFs (Drive + pdf-lib)
  'recordKahootAttempt', 'importKahootGames',
  // r164: Report Kahoot Game Problem — a KAHOOT ticket (when Tickets are not owned by Azure SQL)
  'reportKahootProblem',
  // r166: Class Teacher Availability reminder — Admin switch and "send a test to me"
  'setAvailabilityReminderEnabled', 'sendAvailabilityReminderTest'
];
/** r133 — read screens that need Google services / locks Azure does not use yet (Phase 2 "still not on Azure"). */
var AZURE_BRIDGE_READS_ = [
  'checkZohoConnection', 'exportGrading', 'getAssignmentMonitoringAdmin', 'getExamQuestionPaperContext', 'getGradingData',
  'getMaintenanceStatus', 'getMeetPreviewData', 'getMissingGradingAdmin', 'getTeacherAppreciationData',
  'getTicketAttachment', 'getZohoFieldMapping', 'getZohoSyncStatus', 'previewZohoStudentSync',
  // r135
  'getChatMessages'
  // r153: getExaminationCourseOptions, previewExaminationAnnouncement, previewExaminationClasswork, searchExaminationAnnouncement and
  // getAddStudentContext read Classroom on Azure itself (v0.35.0, service account, read-only)
  // r149: exportExamQuestionPaperAudit, getAdminWebAppDeploymentInfo, getTamilThadam, getMyExamQuestionPapers, getWeeklyPanelData,
  // resolveTicketStudent, getAppreciationCertificateStudents, getTeacherAppreciationTeachers are answered by Azure itself (v0.31.0)
];
/** r135 — a function that answers with a Promise (PDF stamping: preview / download / send question paper): the call
 *  answers { pending: job } at once; Apps Script finishes the Promise in the same execution and keeps the result for
 *  10 minutes (CacheService, in 90 000-character pieces); Azure collects it with the signed action "result". */
var AZURE_BRIDGE_JOB_PREFIX_ = 'aps_az_job_';
var AZURE_BRIDGE_JOB_PIECE_ = 90000;
var AZURE_BRIDGE_JOB_MAX_PIECES_ = 300;   // ≈ 27 MB of answer text (a 15 MB PDF as base64 ≈ 20 MB)
var AZURE_BRIDGE_SESSION_SECONDS_ = 420;  // r135: long actions (backups, syncs, batch sends) still have their session

/** True only for an allow-listed, non-secret key. */
function azureBridgeAllowed_(key) {
  var k = String(key);
  if (AZURE_BRIDGE_NEVER_RE_.test(k) || AZURE_BRIDGE_NEVER_KEYS_.indexOf(k) > -1 || AZURE_BRIDGE_AZURE_SETTING_KEYS_.indexOf(k) > -1) return false;
  if (AZURE_BRIDGE_LIVE_KEYS_.indexOf(k) > -1) return true;
  return AZURE_BRIDGE_LIVE_PREFIXES_.some(function (p) { return k.indexOf(p) === 0; });
}

/** doPost route for azure:1 (PortalBridge.gs). Same answer shape as the Portal bridge: { ok, result } / { ok:false, code, message }. */
function azureBridgeDoPost_(body) {
  var out;
  try {
    var req = azureBridgeVerify_(body);
    if (req.action === 'liveSnapshot') out = { ok: true, result: azureBridgeLiveSnapshot_() };
    else if (req.action === 'heartbeat') out = { ok: true, result: azureBridgeHeartbeats_(req) }; // r131
    else if (req.action === 'call') out = { ok: true, result: azureBridgeCall_(req) }; // r132
    else if (req.action === 'result') out = { ok: true, result: azureBridgeJobResult_(req) }; // r135
    else if (req.action === 'job') out = { ok: true, result: azureBridgeRunJob_(req) }; // r137
    else if (req.action === 'classLive') out = { ok: true, result: azureBridgeClassLive_() }; // r137
    else if (req.action === 'tkAttach') out = { ok: true, result: azureBridgeTicketAttach_(req) }; // r150
    else if (req.action === 'lvAttendance') out = { ok: true, result: azureBridgeLeaveAttendance_(req) }; // r151
    else if (req.action === 'jobSchedule') out = { ok: true, result: azureBridgeJobSchedule_() }; // r141
    else if (req.action === 'mailJob') out = { ok: true, result: azureBridgeMailJob_(req) }; // r139: email jobs sent by Azure
    else if (req.action === 'chatChanged') { chatChanged_(); out = { ok: true, result: { changed: true } }; } // r136: a message was posted on Azure
    else if (req.action === 'mirror') out = { ok: true, result: azureBridgeMirror_(req) };             // r145: tables owned by Azure SQL
    else if (req.action === 'mirrorStatus') out = { ok: true, result: azureBridgeMirrorStatus_(req) };
    else if (req.action === 'mirrorRead') out = { ok: true, result: azureBridgeMirrorRead_(req) };
    else if (req.action === 'jobBase') out = { ok: true, result: azureBridgeJobBase_(req) };           // r158: daily syncs written by Azure
    else if (req.action === 'jobApply') out = { ok: true, result: azureBridgeJobApply_(req) };
    else throw portalErr_('BAD_REQUEST', 'Unknown action.');
  } catch (err) {
    out = { ok: false, code: err && err.portalCode || 'ERROR', message: err && err.portalCode ? String(err.message) : 'The APS Dashboard could not complete this request.' };
    console.error('[AzureBridge] ' + (err && err.portalCode ? 'refused: ' + err.portalCode : zhSafeErr_(err)));
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** Signature, freshness and single use — as portalVerify_, with the Azure secret. Returns the parsed { action }. */
function azureBridgeVerify_(body) {
  var secret = String(PropertiesService.getScriptProperties().getProperty('AZURE_BRIDGE_SECRET') || '');
  if (secret.length < 32) throw portalErr_('NOT_CONFIGURED', 'The Azure bridge is not configured on the Dashboard (AZURE_BRIDGE_SECRET).');
  var p = String(body.p || ''), ts = String(body.ts || ''), nonce = String(body.nonce || ''), sig = String(body.sig || '');
  if (p.length > AZURE_BRIDGE_MAX_CALL_P_ || !/^\d{12,14}$/.test(ts) || !/^[0-9a-f-]{36}$/i.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) throw portalErr_('BAD_REQUEST', 'Malformed request.');
  var expect = portalHex_(Utilities.computeHmacSha256Signature(ts + '.' + nonce + '.' + p, secret));
  var diff = expect.length ^ sig.length;
  for (var i = 0; i < expect.length && i < sig.length; i++) diff |= expect.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff !== 0) throw portalErr_('BAD_SIGNATURE', 'Request signature is not valid.');
  if (Math.abs(Date.now() - Number(ts)) > AZURE_BRIDGE_MAX_SKEW_MS_) throw portalErr_('STALE', 'Request expired.');
  var cache = CacheService.getScriptCache();
  if (cache.get(AZURE_BRIDGE_NONCE_PREFIX_ + nonce)) throw portalErr_('REPLAY', 'Request already used.');
  cache.put(AZURE_BRIDGE_NONCE_PREFIX_ + nonce, '1', 600);
  var req = JSON.parse(p);
  if (!req || typeof req.action !== 'string') throw portalErr_('BAD_REQUEST', 'Malformed request.');
  if (req.action !== 'call' && req.action !== 'mirror' && req.action !== 'jobApply' && p.length > AZURE_BRIDGE_MAX_P_) throw portalErr_('BAD_REQUEST', 'Malformed request.'); // r135: only a call may be large; r145: and a whole-sheet mirror
  return req;
}

/** The allow-listed Script Properties and User Properties (the deploying account's second store), as stored. */
function azureBridgeLiveSnapshot_() {
  function pick(all) {
    var o = {};
    Object.keys(all || {}).forEach(function (k) { if (typeof all[k] === 'string' && azureBridgeAllowed_(k)) o[k] = all[k]; });
    return o;
  }
  return {
    v: 1,
    at: new Date().toISOString(),
    script: pick(PropertiesService.getScriptProperties().getProperties()),
    user: pick(PropertiesService.getUserProperties().getProperties())
  };
}

/**
 * r131 — heartbeats from the Azure dashboard: the same records as recordHeartbeat_ (Code.gs) for a batch of people —
 * presenceMap (online now; login time kept within the online window; entries older than 24 h dropped) and the
 * Last Login DB slot (only moved forward). One script lock and one write per store for the whole batch; a busy lock
 * records nothing ({ busy:true }) and Azure sends the batch again. Only syntactically valid APS-domain e-mails.
 */
function azureBridgeHeartbeats_(req) {
  var list = Array.isArray(req.emails) ? req.emails.slice(0, AZURE_BRIDGE_MAX_HEARTBEATS_) : [];
  var seen = {}, emails = [];
  list.forEach(function (e) { var n = normalizeEmail_(String(e || '')); if (n && !seen[n] && isApsEmailAllowed_(n)) { seen[n] = true; emails.push(n); } });
  var ignored = list.length - emails.length;
  if (!emails.length) return { recorded: 0, ignored: ignored };
  var lock = LockService.getScriptLock(), locked = false;
  try { locked = lock.tryLock(5000); } catch (e) { locked = false; }
  if (!locked) return { recorded: 0, ignored: ignored, busy: true };
  try {
    var now = new Date(), iso = now.toISOString();
    var map = getPresenceMap_();
    emails.forEach(function (n) {
      var ex = map[n];
      var fresh = !ex || (now.getTime() - new Date(ex.lastSeen).getTime()) > PRESENCE_ONLINE_WINDOW_MINUTES * 60000;
      map[n] = { lastSeen: iso, loginAt: fresh ? iso : (ex.loginAt || iso) };
    });
    Object.keys(map).forEach(function (k) { if (!map[k] || (now.getTime() - new Date(map[k].lastSeen).getTime()) > 86400000) delete map[k]; });
    apsBigSetSafe_(PRESENCE_PROP_KEY, JSON.stringify(map), 'Online status');
    var raw = apsBigGet_(LAST_LOGIN_PROP_KEY), ll = raw ? JSON.parse(raw) : {}, changed = false;
    emails.forEach(function (n) {
      var rawEntry = ll[n], entry = normalizeLastLoginEntry_(rawEntry);
      var ch = JSON.stringify(rawEntry || null) !== JSON.stringify(entry);
      if (!entry.db || now.getTime() > new Date(entry.db).getTime()) { entry.db = iso; ch = true; }
      if (ch) { ll[n] = entry; changed = true; }
    });
    if (changed) apsBigSetSafe_(LAST_LOGIN_PROP_KEY, JSON.stringify(ll), 'Last login');
    return { recorded: emails.length, ignored: ignored };
  } finally {
    try { lock.releaseLock(); } catch (e2) { /* ignore */ }
  }
}

/**
 * r132 — runs one allow-listed Code.gs function for the person Azure signed in (write phase step 1). Returns
 * { value } or { error: <the function's own message> } (one line, no stack). The temporary session is removed after.
 */
/* r140 — parallel run: SHADOW COMPARISON. Azure answers these read screens itself; for a sample of real requests it also asks
 * this project for the same person and input ({ action:'call', shadow:true }) and compares the two answers. Only these
 * functions, only with shadow:true; the role is decided here as for every call. They have no side effects beyond what a
 * normal visit does (idempotent sheet creation, the attendance diagnostic). Mirrored in Azure src/parallel/shadow.ts (tested). */
var AZURE_BRIDGE_SHADOW_ = [
  'getAccessControl', 'getAccessControlHistory', 'getAdminAssignmentAuditLog', 'getAdminClassroomAssignments', 'getAppreciationLetterAudit',
  'getAssignmentHealthCard', 'getAssignmentMonitoring', 'getAssignmentMonitoringClass', 'getAssignmentMonitoringHistory', 'getAttendanceAuditLog',
  'getAttendanceCourseAwkMap', 'getAttendanceLastSyncInfo', 'getAttendanceRecordsForViewer', 'getAttendanceSyncDiagnostics', 'getAttendanceWeekOptions',
  'getAuthorizedEmailsForGroupSync', 'getCacheSheetUrl', 'getClassChangeContext', 'getClassChangeRequestsForApprover', 'getClassCoverageHistory',
  'getClassCoverageTracking', 'getCourseMeetLinkMappings', 'getCourseNameSuffix', 'getCoverageBootstrap', 'getCoveragePlan',
  'getDashboardUserRoles', 'getExamQuestionPaperAuditLog', 'getExamQuestionPaperPublishPreview', 'getExaminationHistory', 'getGradeChangeApproverInfo',
  'getGradeChangeTimingOptions', 'getKnowledgeBaseVideos', 'getLastSyncError', 'getLastSyncInfo', 'getMyClassChangeRequests',
  'getMyCountryPreference', 'getMyReferenceLetterRequests', 'getOnCallTeacherAttendance', 'getReferenceLetterAccessInfo', 'getReferenceLetterRequestsForApprover',
  'getRemovalContext', 'getSchoolLeaveAdminData', 'getSchoolLeaveHistory', 'getShowContactPhone', 'getSpecialClassEnrollments',
  'getSpecialClasses', 'getSpecialClassesAdmin', 'getStudentLoginNoticeStatus', 'getTeacherAppreciationAdminReport', 'getTeacherAppreciationEmailPreview',
  'getTeacherAppreciationHistory', 'getTicket', 'getTicketBootstrap', 'getTicketReports', 'getTicketSettings',
  'getUserCountryAdmin', 'getZohoSyncHistory', 'getZohoSyncJob', 'listTickets', 'previewMissingGrading',
  'previewTeacherAppreciation', 'searchTamilThadamStudents', 'searchTicketStudents'
];
function azureBridgeCall_(req) {
  var fn = String(req.fn || '');
  var g = globalThis;
  var shadowOk = req.shadow === true && AZURE_BRIDGE_SHADOW_.indexOf(fn) > -1; // r140
  if ((AZURE_BRIDGE_CALLS_.indexOf(fn) === -1 && AZURE_BRIDGE_READS_.indexOf(fn) === -1 && !shadowOk) || typeof g[fn] !== 'function') throw portalErr_('BAD_REQUEST', 'This function cannot be called from Azure.');
  var email = normalizeEmail_(String(req.email || ''));
  if (!email || !isApsEmailAllowed_(email)) throw portalErr_('BAD_REQUEST', 'Not an APS account.');
  var args = Array.isArray(req.args) ? req.args : [];
  if (args.length > 10) throw portalErr_('BAD_REQUEST', 'Too many arguments.');
  var viewer = getViewerRoleForEmail_(email, readAllCoursesFromCache_()); // the role is decided HERE, never by Azure
  if (!viewer || !viewer.role || viewer.role === 'none') return { error: 'You are not authorized to use the APS Dashboard.' };
  var cache = CacheService.getScriptCache(), tok = 'az_' + Utilities.getUuid().replace(/-/g, '');
  cache.put(SESSION_CACHE_PREFIX_ + tok, JSON.stringify({ email: viewer.email, role: viewer.role, issuedAt: Date.now(), via: 'azure' }), AZURE_BRIDGE_SESSION_SECONDS_);
  var later = false;
  try {
    var v = g[fn].apply(null, [tok].concat(args));
    if (v && typeof v.then === 'function') { // r135: finished later in this same execution; Azure collects it with "result"
      later = true;
      var job = Utilities.getUuid().replace(/-/g, '');
      azureBridgeJobPut_(job, { email: viewer.email, state: 'PENDING' });
      v.then(function (x) { azureBridgeJobPut_(job, { email: viewer.email, state: 'DONE', value: x === undefined ? null : x }); },
             function (e) { azureBridgeJobPut_(job, { email: viewer.email, state: 'DONE', error: azureBridgeSafeMsg_(e) }); })
       .then(function () { try { cache.remove(SESSION_CACHE_PREFIX_ + tok); } catch (eR) { /* expires */ } });
      return { pending: job };
    }
    return { value: v === undefined ? null : JSON.parse(JSON.stringify(v)) };
  } catch (e) {
    var m = azureBridgeSafeMsg_(e);
    console.warn('[AzureBridge] call ' + fn + ' refused: ' + m.slice(0, 120));
    return { error: m };
  } finally {
    if (!later) { try { cache.remove(SESSION_CACHE_PREFIX_ + tok); } catch (eR) { /* expires in 7 minutes */ } }
  }
}
function azureBridgeSafeMsg_(e) { return String(e && e.message || e).split('\n')[0].replace(/(Bearer\s+|token[=:]\s*|secret[=:]\s*)[^\s,)]+/gi, '$1[hidden]').slice(0, 300); }
/** r135: keeps a job's state / answer for 10 minutes, split into pieces (CacheService holds ≤ 100 KB per key). */
function azureBridgeJobPut_(job, rec) {
  var cache = CacheService.getScriptCache(), text = JSON.stringify(rec), n = Math.ceil(text.length / AZURE_BRIDGE_JOB_PIECE_) || 1;
  if (n > AZURE_BRIDGE_JOB_MAX_PIECES_) { text = JSON.stringify({ email: rec.email, state: 'DONE', error: 'This answer is too large to send to the Azure dashboard — please use the APS Dashboard for this action.' }); n = 1; }
  var put = {};
  for (var i = 0; i < n; i++) put[AZURE_BRIDGE_JOB_PREFIX_ + job + '_' + i] = text.slice(i * AZURE_BRIDGE_JOB_PIECE_, (i + 1) * AZURE_BRIDGE_JOB_PIECE_);
  put[AZURE_BRIDGE_JOB_PREFIX_ + job] = String(n);
  cache.putAll(put, 600);
}
/** r135 action "result": { job, email } → { pending: true } | { value } | { error }. Only the same person's job. */
function azureBridgeJobResult_(req) {
  var job = String(req.job || ''), email = normalizeEmail_(String(req.email || ''));
  if (!/^[0-9a-f]{32}$/.test(job) || !email) throw portalErr_('BAD_REQUEST', 'Malformed request.');
  var cache = CacheService.getScriptCache(), n = Number(cache.get(AZURE_BRIDGE_JOB_PREFIX_ + job) || 0);
  if (!n) return { error: 'This action is no longer available — please try again.' };
  var keys = []; for (var i = 0; i < n; i++) keys.push(AZURE_BRIDGE_JOB_PREFIX_ + job + '_' + i);
  var got = cache.getAll(keys), text = '';
  for (var k = 0; k < keys.length; k++) { if (typeof got[keys[k]] !== 'string') return { error: 'This action is no longer available — please try again.' }; text += got[keys[k]]; }
  var rec = JSON.parse(text);
  if (normalizeEmail_(rec.email) !== email) throw portalErr_('BAD_REQUEST', 'Not your request.');
  if (rec.state !== 'DONE') return { pending: true };
  cache.removeAll(keys.concat([AZURE_BRIDGE_JOB_PREFIX_ + job]));
  return typeof rec.error === 'string' ? { error: rec.error } : { value: rec.value === undefined ? null : JSON.parse(JSON.stringify(rec.value)) };
}

/* ==========================================================================
 *  r134 — REVERSE BRIDGE: Special Classes OWNED by Azure SQL (Azure database stage 3)
 * --------------------------------------------------------------------------
 *  Switch: Script Property SPECIAL_CLASSES_OWNER = azure (set it at the SAME time as the Azure app setting SC_OWNER=azure;
 *  see docs/DATABASE.md "Stage 3"). Unset / anything else → nothing here runs and Special Classes work exactly as before.
 *  When on, this dashboard's Special Classes screens read the programs from Azure (scRecords_ → scAzureOwnedRecords_)
 *  and + Add / Edit / Activate / Deactivate are saved by Azure (saveSpecialClass / setSpecialClassActive →
 *  scAzureOwnedSave_). One owner, so both dashboards always show the same records. The Google Sheet is no longer
 *  written for programs; it stays as the last copy before the switch (ONE_TIME_scCopyAzureToSheet puts Azure's back).
 *   - POST <AZURE_DASHBOARD_URL>/api/bridge  { gas:1, p, ts, nonce, sig } with
 *     sig = hex(HMAC-SHA256(AZURE_BRIDGE_SECRET, 'gas.' + ts + '.' + nonce + '.' + p)) — the same secret, a different
 *     signed text, so a request can never be replayed in the other direction.
 *   - Azure decides the person's role ITSELF from the e-mail (same rules as its sign-in); only the e-mail is sent.
 *   - Script Property AZURE_DASHBOARD_URL = https://<the Azure app>.azurewebsites.net (no trailing slash).
 *   - Loop guard: a save that ARRIVED from Azure (session via 'azure') is never sent back — the owners disagree, so it
 *     is refused with a clear message instead of writing the Sheet.
 * ========================================================================== */
var SC_AZURE_OWNER_PROP_ = 'SPECIAL_CLASSES_OWNER';
var SC_AZURE_CACHE_KEY_ = 'aps_special_classes_azure_v1';
var SC_AZURE_CACHE_SECONDS_ = 60;

function scAzureOwner_() {
  try { return String(PropertiesService.getScriptProperties().getProperty(SC_AZURE_OWNER_PROP_) || '').trim().toLowerCase() === 'azure'; }
  catch (e) { return false; }
}
/** true when this session was made by azureBridgeCall_ (the request came FROM Azure). */
function scSessionViaAzure_(sessionToken) {
  try { var raw = CacheService.getScriptCache().get(SESSION_CACHE_PREFIX_ + String(sessionToken || '')); return !!raw && JSON.parse(raw).via === 'azure'; }
  catch (e) { return false; }
}
/** One signed call to Azure. Returns `result`; throws a short, safe message (never the secret or Azure's page). */
function azureReverseCall_(payload) {
  var props = PropertiesService.getScriptProperties();
  var secret = String(props.getProperty('AZURE_BRIDGE_SECRET') || ''), base = String(props.getProperty('AZURE_DASHBOARD_URL') || '').trim().replace(/\/+$/, '');
  if (secret.length < 32 || !/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(base)) { console.error('[AzureBridge] reverse: AZURE_BRIDGE_SECRET / AZURE_DASHBOARD_URL not set'); throw new Error(SC_UNAVAILABLE_MSG_); }
  // r148: every non-ASCII character as \uXXXX (same value after JSON.parse) — the signed text is pure ASCII, so the signature is the
  // same on both sides whatever character set is used (Tamil names in a saved row could break it)
  var p = JSON.stringify(payload).replace(/[\u007f-\uffff]/g, function (c) { return '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4); }), ts = String(Date.now()), nonce = Utilities.getUuid();
  var sig = portalHex_(Utilities.computeHmacSha256Signature('gas.' + ts + '.' + nonce + '.' + p, secret));
  var res, j;
  try {
    res = UrlFetchApp.fetch(base + '/api/bridge', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: false,
      payload: JSON.stringify({ gas: 1, p: p, ts: ts, nonce: nonce, sig: sig }) });
    j = JSON.parse(res.getContentText());
  } catch (e) { console.error('[AzureBridge] reverse ' + payload.action + ' failed: ' + zhSafeErr_(e)); throw new Error(SC_UNAVAILABLE_MSG_); }
  if (!j || j.ok !== true) { console.error('[AzureBridge] reverse ' + payload.action + ' refused: ' + String(j && j.code || ('HTTP ' + res.getResponseCode())).slice(0, 40)); throw new Error(SC_UNAVAILABLE_MSG_); }
  return j.result;
}
/**
 * r157 — Zoho CRM through Azure (Script Property ZOHO_VIA_AZURE=on, Azure v0.42.0). Code.gs zhFetch_ sends each Zoho CRM v3 request here;
 * the signed reverse action zohoFetch has Azure make it with the Zoho credentials in Azure Key Vault and returns { code, body, text }.
 * Azure accepts only the requests the Zoho CRM Sync screens make (reads, and updates of existing records). No token or secret is here.
 */
function azureZohoFetch_(method, path, payload) {
  try { return azureReverseCall_({ action: 'zohoFetch', v: 1, method: String(method || '').toLowerCase(), path: String(path || ''), payload: payload || null }); }
  catch (e) { throw new Error('Zoho could not be reached through the Azure dashboard (ZOHO_VIA_AZURE=on). Check that Azure is running and its ZOHO_* app settings are set, or remove ZOHO_VIA_AZURE to call Zoho from here.'); }
}
/* ==========================================================================
 *  r158 — DAILY SYNCS WRITTEN BY AZURE (Azure v0.43.0, NATIVE_WRITE)
 * --------------------------------------------------------------------------
 *  For a daily sync listed in Script Property APS_JOBS_ON_AZURE and in Azure's NATIVE_WRITE, Azure runs the job body itself (the same
 *  Code.gs code, its Google reads from Azure) and this project only STORES the result:
 *   - "jobBase": the fingerprint (APS_TBL hash) of each sheet the job may write, taken BEFORE Azure reads anything;
 *   - "jobApply": under the script lock, every sheet is checked against that fingerprint — any change since (a save, the live status, a
 *     manual edit) refuses the whole apply (stale: nothing written, Azure runs again or hands the job back to this project's trigger);
 *     otherwise the sheets are rewritten and the job's own Script Properties set (only the names below), and the caches refreshed.
 *  Only the sheets and Script Properties listed here, only for these jobs. A run that would change anything outside its sheets
 *  (a Classroom co-teacher, an email) is never applied: Azure hands that day's run to this project instead.
 * ========================================================================== */
var AZURE_JOB_WRITES_ = {
  apsDailyForceSync: { sheets: [{ book: 'main', name: 'Courses' }, { book: 'main', name: 'Class_Access_Map' }, { book: 'main', name: 'Class_Access_Audit' }],
    props: ['lastSync', 'lastSyncError', 'onCallTeachers_v1', 'meetPresenceDiagnostic'] },
  classroomRosterAutoSync: { sheets: [{ book: 'main', name: 'Roster_Classrooms' }, { book: 'main', name: 'Roster_Teachers' }, { book: 'main', name: 'Roster_Students' },
    { book: 'main', name: 'Roster_Sync_Log' }, { book: 'main', name: 'Grading_CourseWork' }, { book: 'main', name: 'Grading_Submissions' }, { book: 'main', name: 'AM_Unclassified_CourseWork' },
    { book: 'main', name: 'New_Student_Email_Log' }], // r160: the new-student e-mail log (Azure sends that e-mail after this write)
    props: ['ROSTER_DEFERRED', 'ROSTER_DATA_GEN', 'ROSTER_LAST_SYNC_JSON', 'GRADES_DEFERRED', 'GRADES_DATA_GEN', 'GRADES_LAST_SYNC_JSON', 'NEW_STUDENT_EMAIL_SINCE'] },
  apsDailyMeetLinkAutoMap: { sheets: [{ book: 'attendance', name: 'Course_Meet_Link_Map' }], props: ['APS_MEET_AUTOMAP_NOTFOUND'] }
};
function azureJobWriteSpec_(req) {
  var handler = String(req && req.handler || ''), spec = AZURE_JOB_WRITES_[handler];
  if (!spec) throw portalErr_('BAD_REQUEST', 'Not a job Azure may write.');
  if (!azureJobsOnAzure_()[handler]) throw portalErr_('NOT_ON_AZURE', handler + ' still runs on its Apps Script trigger (add it to Script Property APS_JOBS_ON_AZURE).');
  return { handler: handler, spec: spec };
}
function azureJobSheet_(book, name, create) {
  var ss = book === 'attendance' ? getAttendanceWorkbook_() : getWorkbook_();
  return ss.getSheetByName(name) || (create ? ss.insertSheet(name) : null);
}
/** Signed action "jobBase": { handler } → { sheets: { name: { hash, exists } } } — fingerprints only, no data. */
function azureBridgeJobBase_(req) {
  var j = azureJobWriteSpec_(req), out = {};
  j.spec.sheets.forEach(function (x) { var sh = azureJobSheet_(x.book, x.name, false); out[x.name] = { hash: apsTblHash_(apsTblGrid_(sh)), exists: !!sh }; });
  return { sheets: out };
}
/** Signed action "jobApply": { handler, runId, sheets: [{ book, name, baseHash, grid }], props: { name: value | null } }. */
function azureBridgeJobApply_(req) {
  var j = azureJobWriteSpec_(req);
  var sheets = Array.isArray(req.sheets) ? req.sheets : [], props = req.props && typeof req.props === 'object' ? req.props : {};
  var allowed = {}; j.spec.sheets.forEach(function (x) { allowed[x.book + '|' + x.name] = true; });
  sheets.forEach(function (x) { if (!x || !allowed[String(x.book) + '|' + String(x.name)]) throw portalErr_('BAD_REQUEST', 'Sheet not written by this job.'); });
  Object.keys(props).forEach(function (k) { if (j.spec.props.indexOf(k) === -1) throw portalErr_('BAD_REQUEST', 'Script Property not written by this job.'); });
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { stale: ['(busy)'] };
  try {
    var stale = [];
    sheets.forEach(function (x) { if (apsTblHash_(apsTblGrid_(azureJobSheet_(x.book, x.name, false))) !== String(x.baseHash || '')) stale.push(String(x.name)); });
    if (stale.length) return { stale: stale }; // changed since Azure read it — nothing written
    sheets.forEach(function (x) {
      var g = scAzureDecode_(String(x.grid || '[]'));
      if (!Array.isArray(g)) throw portalErr_('BAD_REQUEST', 'Malformed grid.');
      var width = g.reduce(function (m, row) { return Math.max(m, (row || []).length); }, 0);
      g = g.map(function (row) { var r = (row || []).slice(); while (r.length < width) r.push(''); return r; });
      var sh = azureJobSheet_(x.book, x.name, true);
      sh.clearContents();
      if (g.length && width) {
        if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
        if (sh.getMaxRows() < g.length) sh.insertRowsAfter(sh.getMaxRows(), g.length - sh.getMaxRows());
        sh.getRange(1, 1, g.length, width).setValues(g);
      }
    });
    var p = PropertiesService.getScriptProperties(), set = {}, n = 0;
    Object.keys(props).forEach(function (k) { if (props[k] === null || props[k] === undefined) p.deleteProperty(k); else { set[k] = String(props[k]).slice(0, 9000); n++; } });
    if (n) p.setProperties(set);
    try {
      if (j.handler === 'apsDailyForceSync' && typeof invalidateCoursesMemo_ === 'function') invalidateCoursesMemo_();
      if (j.handler === 'apsDailyMeetLinkAutoMap' && typeof classMeetLinksInvalidate_ === 'function') classMeetLinksInvalidate_();
    } catch (e) { /* caches expire by themselves */ }
    console.log('[AzureJobs] ' + j.handler + ' written by Azure (run ' + String(req.runId || '').slice(0, 40) + '): ' + sheets.map(function (x) { return x.name; }).join(', ') + (n ? '; ' + n + ' setting(s)' : ''));
    return { applied: sheets.map(function (x) { return x.name; }), props: Object.keys(props).length };
  } finally { lock.releaseLock(); }
}
/** Grid JSON from Azure: dates come as {"$d": iso}. */
function scAzureDecode_(txt) {
  return JSON.parse(txt, function (k, v) { return v && typeof v === 'object' && !Array.isArray(v) && typeof v.$d === 'string' && Object.keys(v).length === 1 ? new Date(v.$d) : v; });
}
/** scRecords_ when Azure owns the programs: the same parsing (scParseRow_) over Azure's grid; cached 60 s. */
function scAzureOwnedRecords_() {
  var cache = CacheService.getScriptCache();
  try { var hit = cache.get(SC_AZURE_CACHE_KEY_); if (hit) return JSON.parse(hit); } catch (e) { /* re-read */ }
  var r = azureReverseCall_({ action: 'scGrid', v: 1 });
  var values = scAzureDecode_(String(r.grid || '[]')), tz = String(r.timeZone || APS_TZ), out = [], seen = {};
  var header = (values[0] || []).map(function (h) { return String(h || '').trim(); }), map = {};
  header.forEach(function (h, i) {
    var n = scNorm_(h); if (!n) return;
    SC_FIELDS_.forEach(function (f) { if (map[f[0]] === undefined && (scNorm_(f[1]) === n || f[2].indexOf(n) > -1)) map[f[0]] = i; });
  });
  values.slice(1).forEach(function (row, i) {
    try {
      var padded = row.slice(); while (padded.length < header.length) padded.push('');
      var rec = scParseRow_(padded, map, tz, i + 2);
      if (!rec) return;
      if (seen[rec.id]) { console.warn('[SpecialClasses] row ' + (i + 2) + ' skipped: duplicate ID ' + rec.id); return; }
      seen[rec.id] = true; out.push(rec);
    } catch (eRow) { console.warn('[SpecialClasses] row ' + (i + 2) + ' skipped: ' + (eRow && eRow.message)); }
  });
  try { cache.put(SC_AZURE_CACHE_KEY_, JSON.stringify(out), SC_AZURE_CACHE_SECONDS_); } catch (e2) { /* too big — fine */ }
  return out;
}
/** saveSpecialClass / setSpecialClassActive when Azure owns the programs: Azure runs the same Code.gs function. */
function scAzureOwnedSave_(fn, sessionToken, args) {
  if (scSessionViaAzure_(sessionToken)) throw new Error('Special Classes owner settings disagree (Apps Script SPECIAL_CLASSES_OWNER=azure, but Azure SC_OWNER is not azure). Ask an Admin to set both the same — nothing was saved.');
  var s = requireValidSession_(sessionToken);
  var r = azureReverseCall_({ action: 'call', v: 1, fn: fn, args: args, email: s.email });
  try { CacheService.getScriptCache().removeAll([SC_AZURE_CACHE_KEY_, SC_CACHE_KEY_]); } catch (e) { /* expires in 60 s */ }
  if (r && typeof r.error === 'string') throw new Error(r.error);
  return r ? r.value : null;
}
/** Owner only (editor): roll-back helper — writes Azure's current programs into the Google Sheet (before switching
 *  SPECIAL_CLASSES_OWNER back), so no change made while Azure owned them is lost. Audit rows stay in Azure SQL. */
function ONE_TIME_scCopyAzureToSheet() {
  apsRequireOwnerOrTrigger_(null);
  var r = azureReverseCall_({ action: 'scGrid', v: 1 });
  var values = scAzureDecode_(String(r.grid || '[]'));
  if (!values.length) { console.log('Azure has no programs sheet — nothing copied.'); return { ok: false, rows: 0 }; }
  var width = values.reduce(function (m, row) { return Math.max(m, row.length); }, 0);
  values = values.map(function (row) { var x = row.slice(); while (x.length < width) x.push(''); return x; });
  var ss = openSpreadsheetByIdWithRetry_(scSpreadsheetId_(), '[SpecialClasses]'), name = scSheetName_(), sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clearContents();
  if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
  sh.getRange(1, 1, values.length, width).setValues(values);
  scInvalidate_();
  console.log('Copied ' + (values.length - 1) + ' Special Classes (Azure version ' + r.version + ') into ' + name + '. Now remove SPECIAL_CLASSES_OWNER here and SC_OWNER in Azure.');
  return { ok: true, rows: values.length - 1, version: r.version };
}

/* ==========================================================================
 *  r136 — CHAT OWNED BY AZURE SQL (Azure Phase 3 step 4)
 * --------------------------------------------------------------------------
 *  Switch: Script Property CHAT_OWNER = azure (together with the Azure app setting CHAT_OWNER=azure). Unset → nothing
 *  here runs; the chat works exactly as before (Dashboard_Chat_Window sheet).
 *  When on: getChatMessages / postChatMessage read and post through the reverse bridge (azureReverseCall_, r134) — the
 *  messages live in Azure SQL, so both dashboards show one conversation. The list is cached under the usual
 *  CHAT_CACHE_KEY_ (10 minutes) and chatChanged_() still mints the version the page reloads on: called after a post here,
 *  and by Azure (signed forward action "chatChanged") after a post made on Azure.
 *  Loop guard: a post that came FROM Azure (session via 'azure') is refused — the owners disagree.
 * ========================================================================== */
var CHAT_AZURE_OWNER_PROP_ = 'CHAT_OWNER';
function chatAzureOwner_() {
  try { return String(PropertiesService.getScriptProperties().getProperty(CHAT_AZURE_OWNER_PROP_) || '').trim().toLowerCase() === 'azure'; }
  catch (e) { return false; }
}
var CHAT_AZURE_UNAVAILABLE_MSG_ = 'The chat is not available right now. Please try again in a minute.';
function chatAzureCall_(payload) {
  try { return azureReverseCall_(payload); }
  catch (e) { throw new Error(CHAT_AZURE_UNAVAILABLE_MSG_); } // azureReverseCall_ already logged the short reason
}
/** getChatMessages when Azure owns the chat (the session was checked by the caller). */
function chatAzureList_(session) {
  var cache = CacheService.getScriptCache();
  try { var hit = cache.get(CHAT_CACHE_KEY_); if (hit) return JSON.parse(hit); } catch (e) { /* ask Azure */ }
  var v0 = chatVersion_();
  var r = chatAzureCall_({ action: 'chatList', v: 1, email: session.email });
  if (r && typeof r.error === 'string') throw new Error(r.error);
  var out = (r && Array.isArray(r.value)) ? r.value : [];
  try { var json = JSON.stringify(out); if (Utilities.newBlob(json).getBytes().length < 95000 && chatVersion_() === v0) cache.put(CHAT_CACHE_KEY_, json, 600); } catch (eP) { /* next call asks again */ }
  return out;
}
/** postChatMessage when Azure owns the chat: Azure checks the person, works out name / class and stores it. */
function chatAzurePost_(sessionToken, session, message) {
  if (scSessionViaAzure_(sessionToken)) throw new Error('Chat owner settings disagree (Apps Script CHAT_OWNER=azure, but Azure CHAT_OWNER is not azure). Ask an Admin to set both the same — nothing was posted.');
  var r = chatAzureCall_({ action: 'call', v: 1, fn: 'postChatMessage', args: [message], email: session.email });
  chatChanged_();
  if (r && typeof r.error === 'string') throw new Error(r.error);
  return (r && Array.isArray(r.value)) ? r.value : [];
}
/** Owner only (editor): roll-back helper — writes Azure's chat (last 10 days, newest 200) into the Dashboard_Chat_Window
 *  sheet before CHAT_OWNER is switched back, so recent messages are not lost. */
function ONE_TIME_chatCopyAzureToSheet() {
  apsRequireOwnerOrTrigger_(null);
  var me = normalizeEmail_(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail());
  var r = chatAzureCall_({ action: 'chatList', v: 1, email: me });
  var list = (r && Array.isArray(r.value)) ? r.value : [];
  var sheet = getOrCreateChatSheet_(), last = sheet.getLastRow();
  if (last > 1) sheet.getRange(2, 1, last - 1, Math.max(6, sheet.getLastColumn())).clearContent();
  if (list.length) sheet.getRange(2, 1, list.length, 6).setValues(list.map(function (m) { return [m.timestamp, m.email, m.role, m.name, m.message, m.className || '']; }));
  chatChanged_();
  console.log('Copied ' + list.length + ' chat message(s) from Azure into ' + CHAT_SHEET_NAME + '. Now remove CHAT_OWNER here and in Azure.');
  return { ok: true, messages: list.length };
}

/* ==========================================================================
 *  r137 — LIVE GOOGLE MEET CLASS STATUS FOR AZURE (action "classLive", read only)
 * --------------------------------------------------------------------------
 *  The live status needs the Meet audit log / Meet REST APIs this project already uses. Azure asks for the RESULT
 *  (once per ~30 s for the whole Azure app): for each class whose live status applies right now, the same
 *  { code, detail } classMeetApplyLive_ gives applyClassStatus_ here, plus who is in that class's Meet.
 *  Uses the cached snapshot (classMeetLiveSnapshot_ refreshes at most every 45–120 s, never forced) and COPIES of the
 *  started / ended marks: this action stores nothing itself (the snapshot keeps its own diagnostic, at most every
 *  5 minutes, exactly as on any dashboard visit).
 * ========================================================================== */
function azureBridgeClassLive_() {
  var courses = JSON.parse(JSON.stringify(readAllCoursesFromCache_() || [])), now = new Date(), props = PropertiesService.getScriptProperties();
  var snap = classMeetLiveSnapshot_(courses, now, false) || { at: 0, byCourse: {} };
  var started = {}, ended = {};
  try { started = JSON.parse(props.getProperty(CLASS_STARTED_MARK_PROP_KEY) || '{}'); } catch (e1) { started = {}; }
  try { ended = JSON.parse(props.getProperty(CLASS_MEET_ENDED_PROP_KEY) || '{}'); } catch (e2) { ended = {}; }
  var override = getClassStatusOverrideMap_(), cache = CacheService.getScriptCache(), out = {};
  courses.forEach(function (c) {
    var o = override[c.id];
    if (o && (o.status === 'cancelled' || o.status === 'rescheduled')) return; // manual status wins (Azure reads it too)
    var schedule = parseCourseSchedule_(c.name);
    if (!computeAutomaticClassStatus_(schedule, now, false).scheduledStartIso) return;
    var live = null;
    try { live = classMeetApplyLive_(c, schedule, now, snap, cache, started, ended); } catch (eOne) { live = null; }
    if (!live) return;
    var inMeet = [];
    (c.teachers || []).concat(c.students || []).forEach(function (p) { if (p && p.inMeet) inMeet.push({ e: normalizeEmail_(p.email), since: String(p.meetSince || '') }); });
    out[String(c.id)] = { code: live.code, detail: live.detail, inMeet: inMeet };
  });
  return { at: snap.at || 0, byCourse: out };
}

/* ==========================================================================
 *  r150 — TICKET ATTACHMENTS FOR AZURE (action "tkAttach")
 * --------------------------------------------------------------------------
 *  With Tickets owned by Azure SQL (TABLES_OWNER=all,tickets), the ticket save runs on Azure; only its attachments are stored here,
 *  in the same private Drive folder, by the same Code.gs function with the same checks (allowed types, 5 MB, at most N files).
 *  Azure asks only after the save's own checks have passed, for a person it has signed in (the e-mail comes from Azure's session,
 *  verified with the bridge signature). Answers { files: [{ id, name, size, mime }] } or { error } (Code.gs's message).
 * ========================================================================== */
function azureBridgeTicketAttach_(req) {
  if (apsTablesOwned_().indexOf('tickets') === -1) throw portalErr_('BAD_REQUEST', 'Tickets are not owned by Azure here (TABLES_OWNER).');
  var email = normalizeEmail_(req.email);
  if (!email || !isApsEmailAllowed_(email)) throw portalErr_('BAD_REQUEST', 'Not an APS account.');
  var files = Array.isArray(req.files) ? req.files : [];
  try { return { files: tkSaveAttachments_(files, { email: email }) }; }
  catch (e) { return { error: String(e && e.message || e).slice(0, 300) }; }
}

/* ==========================================================================
 *  r151 — A STUDENT LEAVE'S ATTENDANCE FOR AZURE (action "lvAttendance")
 * --------------------------------------------------------------------------
 *  With Apply Leave owned by Azure SQL (TABLES_OWNER=…,leave), the leave is saved on Azure; the attendance spreadsheet stays this
 *  project's, so the step that marks the student's already-captured classes "Excused" runs HERE — the same Code.gs function
 *  (lvApplyToCapturedAttendance_: a manual correction is never changed; only dates in the leave; audit log as before).
 *  Only for a student's own leave (the e-mail Azure signed in = the leave's student), with the same date rules as the form.
 * ========================================================================== */
function azureBridgeLeaveAttendance_(req) {
  if (apsTablesOwned_().indexOf('leave') === -1) throw portalErr_('BAD_REQUEST', 'Leave is not owned by Azure here (TABLES_OWNER).');
  var email = normalizeEmail_(req.email), r = req.rec || {};
  if (!email || !isApsEmailAllowed_(email)) throw portalErr_('BAD_REQUEST', 'Not an APS account.');
  var rec = { Leave_ID: String(r.Leave_ID || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60), Role: String(r.Role || ''), User_Email: normalizeEmail_(r.User_Email),
    Leave_Start_Date: String(r.Leave_Start_Date || ''), Leave_End_Date: String(r.Leave_End_Date || ''), Reason: String(r.Reason || '').slice(0, 1000) };
  if (rec.Role !== 'student' || rec.User_Email !== email || !/^LV-\d{8}-/.test(rec.Leave_ID) || !lvIsDate_(rec.Leave_Start_Date) || !lvIsDate_(rec.Leave_End_Date) ||
      rec.Leave_End_Date < rec.Leave_Start_Date || lvDays_(rec.Leave_Start_Date, rec.Leave_End_Date) + 1 > lvMaxSpanDays_()) throw portalErr_('BAD_REQUEST', 'Not a valid student leave.');
  return lvApplyToCapturedAttendance_(rec, { email: email, role: 'student' });
}

/* ==========================================================================
 *  r152 — AZURE IS THE PRIMARY DASHBOARD (Script Property AZURE_PRIMARY=redirect)
 * --------------------------------------------------------------------------
 *  Anyone who opens this web app gets a small page that sends them to the Azure dashboard (AZURE_DASHBOARD_URL), carrying a
 *  ticket link (?ticket=…). This project stays deployed and working as the BACKUP: "?stay=1" (link on the page) opens it as before,
 *  and a Google sign-in that is already under way (?code=…) always finishes here. Unset AZURE_PRIMARY = exactly as before.
 * ========================================================================== */
function apsAzurePrimaryPage_(e) {
  var p = (e && e.parameter) || {};
  if (p.code || p.error || p.stay === '1' || p.azureJob) return null;
  var props = PropertiesService.getScriptProperties();
  if (String(props.getProperty('AZURE_PRIMARY') || '').trim().toLowerCase() !== 'redirect') return null;
  var base = String(props.getProperty('AZURE_DASHBOARD_URL') || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(base)) return null; // not set: the dashboard opens here, as before
  var ticket = String(p.ticket || '').trim().toUpperCase(), q = /^APS-\d{8}-\d{4,6}$/.test(ticket) ? '?ticket=' + encodeURIComponent(ticket) : '';
  var to = base + '/' + q, stay = ScriptApp.getService().getUrl() + '?stay=1' + (q ? '&' + q.slice(1) : ''), e2 = htmlEscape_;
  var html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>APS Dashboard</title></head>' +
    '<body style="margin:0;font-family:Arial,Helvetica,sans-serif;background:#f4f7f8;color:#1f2a30;">' +
    '<div style="max-width:520px;margin:12vh auto 0;padding:28px 24px;background:#fff;border-radius:14px;box-shadow:0 2px 10px rgba(0,0,0,.08);text-align:center;">' +
    '<div style="font-size:20px;font-weight:700;margin-bottom:8px;">The APS Dashboard has moved</div>' +
    '<div style="font-size:15px;line-height:1.5;margin-bottom:22px;">Please use the new APS Dashboard. Your sign-in, classes and data are the same.</div>' +
    '<a href="' + e2(to) + '" target="_top" style="display:inline-block;background:#0b6e79;color:#fff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 26px;border-radius:10px;min-width:220px;">Open the APS Dashboard</a>' +
    '<div style="font-size:12px;color:#5f6b70;margin-top:22px;">Having trouble? <a href="' + e2(stay) + '" target="_top" style="color:#0b6e79;">Use the backup dashboard</a></div>' +
    '</div><script>try{window.top.location.replace(' + JSON.stringify(to) + ');}catch(x){}</script></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle('APS Dashboard').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* ==========================================================================
 *  r137 — JOBS ON AZURE'S TIMETABLE (Azure Phase 4 step 1)
 * --------------------------------------------------------------------------
 *  The five repeating jobs that decide for themselves what is due (every run is safe to repeat):
 *    apsWeeklyJobs (hourly — the 7 weekly jobs), amScheduler (hourly), processTemporaryTeacherAssignments (hourly),
 *    apsCoverageCleanup (30 min), processExamQuestionPaperAutoEmail (5 min).
 *  Switch, per job: Script Property APS_JOBS_ON_AZURE = comma list of those handler names, together with the Azure app
 *  setting AZURE_JOBS (same names). Then:
 *   - Azure calls the job here (signed action "job") on its timetable; the job runs exactly as from its trigger.
 *   - The Apps Script trigger of that job does nothing ("ON_AZURE") — no double run, nothing deleted.
 *   - Safety net: if Azure has not run a listed job for its fallback time (below), the Apps Script trigger runs it again
 *     (and logs why) — a job never stops because one side is misconfigured or down.
 *   - A job NOT listed here is refused when Azure asks (NOT_ON_AZURE) — Azure can never run a job Apps Script still runs.
 *  Runs answering with a Promise (the exam auto-email) are collected with the r135 "result" action.
 * ========================================================================== */
var AZURE_JOB_HANDLERS_ = { apsWeeklyJobs: 180, amScheduler: 180, processTemporaryTeacherAssignments: 180, apsCoverageCleanup: 90, processExamQuestionPaperAutoEmail: 30 }; // fallback minutes
var AZURE_JOB_LAST_PREFIX_ = 'APS_AZURE_JOB_LAST_';
var AZURE_JOB_RUN_ = null; // { handler, runId } — set ONLY while azureBridgeRunJob_ runs a job (after the signature check)
/* r141 — Phase 4 step 2: the FIXED-TIME jobs (daily at a configured hour / weekly windows) on Azure's timetable.
 * Azure asks for their schedule (action "jobSchedule": hour, minute, weekday, time zone — from the SAME settings that create
 * their triggers here — and whether the trigger is installed) and runs each one once per slot at that time (action "job").
 * The trigger here still fires as a safety net:
 *  - while Azure's timetable is alive (Azure ran any job in the last 30 minutes) it skips (ON_AZURE);
 *  - otherwise it runs the job itself and leaves a "taken over" mark, so Azure does not run the same slot again.
 * Listed in APS_JOBS_ON_AZURE like the interval jobs. Zoho's daily sync is not included (it continues itself in batches). */
var AZURE_TIMED_JOBS_ = {
  apsDailyForceSync: 'daily', apsDailyAttendanceSync: 'daily', classroomRosterAutoSync: 'daily', apsDailyMeetLinkAutoMap: 'daily',
  sendWeeklyClassTeacherAvailabilityReport: 'daily', apsAttQuzMarkCompleteDaily: 'daily',
  apsDailySummaryPrep: 'daily', apsDailySummaryReport: 'daily', apsMonthlySummaryReport: 'daily',
  apsPtaCoverageNotifyFriday: 'weekly', apsPtaCoverageNotifySaturday: 'weekly', apsPtaCoverageNotifySunday: 'weekly'
};
var AZURE_JOB_TAKEOVER_PREFIX_ = 'APS_AZURE_JOB_TAKEOVER_', AZURE_TIMETABLE_ALIVE_MS_ = 30 * 60000;
function azureJobKnown_(h) { return !!(AZURE_JOB_HANDLERS_[h] || AZURE_TIMED_JOBS_[h]); }
function azureJobsOnAzure_() {
  var o = {};
  try { String(PropertiesService.getScriptProperties().getProperty('APS_JOBS_ON_AZURE') || '').split(/[\s,]+/).forEach(function (h) { if (h && azureJobKnown_(h)) o[h] = true; }); } catch (e) { o = {}; }
  return o;
}
/** Azure's timetable is alive when it ran any job here in the last 30 minutes (the 5-minute exam job keeps this fresh). */
function azureTimetableAlive_() {
  var p = PropertiesService.getScriptProperties().getProperties(), now = Date.now();
  return Object.keys(p).some(function (k) { return k.indexOf(AZURE_JOB_LAST_PREFIX_) === 0 && now - Number(p[k] || 0) <= AZURE_TIMETABLE_ALIVE_MS_; });
}
/** Called first by apsRequireTriggerCall_: 'AZURE_RUN' = this is Azure's run; 'ON_AZURE' = the trigger should skip; '' = as before. */
function azureJobGate_(e, handler) {
  if (e && e.azureJob && AZURE_JOB_RUN_ && AZURE_JOB_RUN_.handler === handler && AZURE_JOB_RUN_.runId === e.azureJob) return 'AZURE_RUN';
  if (!azureJobKnown_(handler) || !(e && e.triggerUid) || !azureJobsOnAzure_()[handler]) return '';
  var uid = String(e.triggerUid), real = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === handler && String(t.getUniqueId()) === uid; });
  if (!real) return ''; // not its own trigger → the usual check refuses it
  var props = PropertiesService.getScriptProperties();
  if (AZURE_TIMED_JOBS_[handler]) { // r141
    if (azureTimetableAlive_()) return 'ON_AZURE';
    props.setProperty(AZURE_JOB_TAKEOVER_PREFIX_ + handler, String(Date.now()));
    console.warn('[AzureJobs] ' + handler + ' is set to run on Azure, but Azure\'s timetable has not run any job for 30 minutes — running it here (check the Azure log).');
    return '';
  }
  var last = Number(props.getProperty(AZURE_JOB_LAST_PREFIX_ + handler) || 0);
  if (Date.now() - last <= AZURE_JOB_HANDLERS_[handler] * 60000) return 'ON_AZURE';
  console.warn('[AzureJobs] ' + handler + ' is set to run on Azure, but Azure has not run it for ' + AZURE_JOB_HANDLERS_[handler] + ' minutes — running it here (check the Azure log / AZURE_JOBS).');
  return '';
}
/** r141: action "jobSchedule" — when each fixed-time job runs, from the same settings that create its trigger here. */
function azureBridgeJobSchedule_() {
  var installed = {}; ScriptApp.getProjectTriggers().forEach(function (t) { installed[t.getHandlerFunction()] = true; });
  var out = [], add = function (h, hour, minute, weekday, tz) { out.push({ handler: h, kind: AZURE_TIMED_JOBS_[h], hour: hour, minute: minute, weekday: weekday, tz: tz, installed: !!installed[h] }); };
  var dh = apsDailySyncHour_();
  APS_DAILY_SYNC_HANDLERS_.forEach(function (h) { if (AZURE_TIMED_JOBS_[h]) add(h, dh, 0, null, APS_TZ); });
  var cta = ctaConfig_(); add(CTA_HANDLER_, cta.hour, 0, null, cta.tz);
  add(MC_HANDLER_, mcConfig_().hour, 0, null, APS_TZ);
  add(DS_PREP_HANDLER_, DS_HOURS_.prep, 0, null, APS_TZ); add(DS_REPORT_HANDLER_, DS_HOURS_.report, 0, null, APS_TZ); add(DS_MONTHLY_HANDLER_, DS_HOURS_.monthly, 0, null, APS_TZ);
  Object.keys(PTA_WINDOWS_).forEach(function (k) { var w = PTA_WINDOWS_[k]; add(w.handler, w.hour, w.minute, w.dow, APS_TZ); });
  return { jobs: out, onAzure: Object.keys(azureJobsOnAzure_()) };
}
/** Signed action "job" { handler, runId }: runs one listed job exactly as its trigger would. */
function azureBridgeRunJob_(req) {
  var handler = String(req.handler || ''), runId = String(req.runId || ''), g = globalThis;
  if (!azureJobKnown_(handler) || typeof g[handler] !== 'function' || !/^[0-9a-f-]{8,64}$/i.test(runId)) throw portalErr_('BAD_REQUEST', 'This job cannot be run from Azure.');
  if (!azureJobsOnAzure_()[handler]) throw portalErr_('NOT_ON_AZURE', handler + ' still runs on its Apps Script trigger (add it to Script Property APS_JOBS_ON_AZURE).');
  if (AZURE_TIMED_JOBS_[handler]) { // r141: the trigger here already ran this slot (Azure's timetable was not alive) → never twice
    var took = Number(PropertiesService.getScriptProperties().getProperty(AZURE_JOB_TAKEOVER_PREFIX_ + handler) || 0);
    if (Date.now() - took <= (AZURE_TIMED_JOBS_[handler] === 'weekly' ? 6 * 1440 : 20 * 60) * 60000) return { value: JSON.stringify({ skipped: 'RAN_BY_TRIGGER' }) };
  }
  PropertiesService.getScriptProperties().setProperty(AZURE_JOB_LAST_PREFIX_ + handler, String(Date.now()));
  AZURE_JOB_RUN_ = { handler: handler, runId: runId };
  var started = Date.now();
  try {
    var v = g[handler]({ azureJob: runId });
    if (v && typeof v.then === 'function') {
      var job = Utilities.getUuid().replace(/-/g, '');
      azureBridgeJobPut_(job, { email: 'azure-job', state: 'PENDING' });
      v.then(function (x) { azureBridgeJobPut_(job, { email: 'azure-job', state: 'DONE', value: azureJobSummary_(x) }); },
             function (err) { azureBridgeJobPut_(job, { email: 'azure-job', state: 'DONE', error: azureBridgeSafeMsg_(err) }); });
      return { pending: job };
    }
    console.log('[AzureJobs] ' + handler + ' ran for Azure in ' + Math.round((Date.now() - started) / 1000) + ' s');
    return { value: azureJobSummary_(v) };
  } catch (e) {
    console.error('[AzureJobs] ' + handler + ' failed: ' + azureBridgeSafeMsg_(e));
    return { error: azureBridgeSafeMsg_(e) };
  } finally { AZURE_JOB_RUN_ = null; } // the gate is checked at the very start of the job, so the run is already allowed
}
/** A short, safe summary of what the job returned (counts / skipped reasons — never message bodies or lists of people). */
function azureJobSummary_(x) {
  try { var t = JSON.stringify(x === undefined ? null : x); return t.length > 2000 ? t.slice(0, 2000) + '…' : t; } catch (e) { return String(x).slice(0, 200); }
}

/* ==========================================================================
 *  r139 — EMAIL JOBS SENT BY AZURE (Phase 4 step 4)
 *  Azure builds the email with the SAME Code.gs functions (copied word for word) and sends it From donotreply@ itself.
 *  Apps Script stays the record keeper, so the dashboard shows the same audit rows and a job can never be sent twice:
 *   { action:'mailJob', v:1, op:'check',  job, period }  → { sent, offHere }   sent = this period's email is already
 *        recorded here; offHere = the job is switched off in apsWeeklyJobs (Azure sends ONLY when it is — one owner).
 *   { action:'mailJob', v:1, op:'record', job, period, sent, students, review, error, at } → writes what admcRun_ writes:
 *        the "last sent" Script Property (only when sent) and the audit row (Requested_By "Azure weekly job").
 *        The recipient in the row is Apps Script's own admin@ setting, never taken from the request. A repeated
 *        record for the same period and result writes nothing (Azure may retry after a timeout).
 *  Jobs: MULTIPLE_CLASSROOM_REPORT only. Switch: Apps Script removeMultipleClassroomReportTrigger() (switches the job off
 *  here), then Azure AZURE_MAIL_JOBS. Back: createMultipleClassroomReportTrigger() — Apps Script sends it again.
 * ========================================================================== */
var AZURE_MAIL_JOBS_ = { MULTIPLE_CLASSROOM_REPORT: { lastProp: 'MULTI_CLASSROOM_REPORT_LAST_WEEK' } };
var AZURE_MAIL_RECORDED_PREFIX_ = 'APS_AZURE_MAIL_RECORDED_';
function azureBridgeMailJob_(req) {
  var id = String(req.job || ''), period = String(req.period || ''), op = String(req.op || ''), j = AZURE_MAIL_JOBS_[id];
  if (!j || !/^\d{4}-\d{2}-\d{2}$/.test(period) || (op !== 'check' && op !== 'record')) throw portalErr_('BAD_REQUEST', 'This email job cannot be handled from Azure.');
  var props = PropertiesService.getScriptProperties();
  if (op === 'check') return { sent: props.getProperty(j.lastProp) === period, offHere: !!wjOff_()[id] };
  var sent = req.sent === true, key = AZURE_MAIL_RECORDED_PREFIX_ + id, mark = period + (sent ? ':SENT' : ':FAILED:' + String(Number(req.at) || ''));
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw portalErr_('BUSY', 'The Dashboard is busy — try again.');
  try {
    if (props.getProperty(key) === mark) return { recorded: true, again: true };
    var now = new Date(Number(req.at) || Date.now()), n = Math.max(0, Math.floor(Number(req.students) || 0)), rv = Math.max(0, Math.floor(Number(req.review) || 0));
    var admin = attMailAdminCc_(), err = String(req.error || '').replace(/[\r\n]+/g, ' ').slice(0, 300);
    if (sent) props.setProperty(j.lastProp, period);
    var rec = { Request_ID: 'WMC-' + period + '-' + Utilities.formatDate(now, APS_TZ, 'HHmmss'), Requested_At: now.toISOString(), Requested_By: 'Azure weekly job', Requested_By_Role: 'System',
      Action: ADS_ACTIONS_.WEEKLY, Existing_Classroom_Count: String(n), Source: 'Weekly job on Azure (Monday, ' + APS_TZ + ')', Email_Status: sent ? 'EMAIL_SENT' : 'EMAIL_FAILED', Email_Recipients: admin,
      Error: sent ? '' : 'Email: ' + err, _countAfter: n };
    adsFinish_(rec, sent ? 'SUCCESS' : 'FAILED', n + ' student(s) in multiple classrooms; ' + rv + ' require review (Regular + Regular). ' + (sent ? 'Emailed to ' + admin + ' by Azure.' : 'Email could not be sent by Azure.') + ' No student was removed.');
    props.setProperty(key, mark);
    console.log('[AzureMailJobs] ' + id + ' ' + period + ' recorded (' + (sent ? 'sent' : 'failed') + ' by Azure)');
    return { recorded: true };
  } finally { lock.releaseLock(); }
}

/* ==========================================================================
 *  r145 — TABLES OWNED BY AZURE SQL, THE GOOGLE SHEET KEPT AS THE LIVE BACKUP (Azure v0.27.0, Phase 5 step 2)
 * --------------------------------------------------------------------------
 *  Switch: Script Property TABLES_OWNER = all, or a comma list of userRoles, userCountry, availability, meetLinks (r146: + hmVp,
 *  accessControl, ctaSelection) —
 *  together with the Azure app setting of the same name. Unset → nothing here changes behaviour.
 *   - Azure runs these saves itself (the same Code.gs functions) and stores them in Azure SQL. Every change is then
 *     MIRRORED into the Sheet below (signed action "mirror": the changed rows, or the whole sheet after a delete), so this
 *     project keeps reading its own Sheets — the Apps Script dashboard and every job work exactly as before.
 *   - Saves made on THIS dashboard for an owned table are sent to Azure (apsTablesForward_, reverse bridge). If Azure
 *     cannot be reached (or says it is not the owner / not ready), the save is made here in the Sheet as before — Code.gs
 *     is the backup — and Azure copies it into Azure SQL at its next check.
 *   - Each sheet keeps the version it holds (APS_TBL_V_<sheet>) and a fingerprint of its content after the last mirror
 *     (APS_TBL_H_<sheet>, SHA-256 of the normalised cells — no data). "mirrorStatus" tells Azure whether the Sheet changed
 *     since (a job such as the Meet link auto-map, a save here while Azure was away, a manual edit): Azure then reads it
 *     ("mirrorRead") and adopts or merges it. A mirror never overwrites such a change: it is refused (outsideChange)
 *     until Azure has taken the change in.
 *   - Script lock around every write; only the sheets listed below; the bridge signature / freshness / single-use checks.
 * ========================================================================== */
var APS_TABLES_OWNER_PROP_ = 'TABLES_OWNER';
// Same as Azure src/db/tablesOwner.ts TABLES (sheet names = the Code.gs constants).
var APS_TABLES_ = {
  userRoles: { book: 'main', sheets: ['Dashboard_User_Roles'], fns: ['saveDashboardUserRole', 'deleteDashboardUserRole'] },
  userCountry: { book: 'main', sheets: ['USER_COUNTRY', 'USER_COUNTRY_AUDIT'], fns: ['recordViewerCountry', 'setMyDefaultCountry', 'setUserCountryByAdmin'] },
  availability: { book: 'main', sheets: ['Teacher_Weekly_Availability'], fns: ['setTeacherAvailabilityStatus'], props: ['teacherAvailabilityRealtimeMap'] },
  meetLinks: { book: 'attendance', sheets: ['Course_Meet_Link_Map'], fns: ['saveCourseMeetLinkMapping'] },
  // r146 (Azure v0.28.0)
  hmVp: { book: 'main', sheets: ['Dashboard_HM_VP_Access', 'Dashboard_HM_VP_Audit'], fns: ['saveHmVpAssignment', 'setHmVpAssignmentStatus', 'addDefaultHmVpAssignments'] },
  accessControl: { book: 'main', sheets: ['Dashboard_Access_Control', 'Access_Control_Audit'], fns: ['saveAccessControl'] },
  ctaSelection: { book: 'main', sheets: ['Teacher_Availability_Selection'], fns: ['submitClassTeacherAvailability'] },
  // r150 (Azure v0.32.0): Tickets — owned only when named (TABLES_OWNER=all,tickets); saves send email, attachments go to Drive here
  tickets: { book: 'main', sheets: ['APS_TICKETS', 'APS_TICKET_MESSAGES', 'APS_TICKET_PARTICIPANTS', 'APS_TICKET_AUDIT_LOG', 'APS_TICKET_CONFIG'],
    fns: ['createTicket', 'replyTicket', 'updateTicket', 'assignTicket', 'addTicketParticipant', 'removeTicketParticipant', 'saveTicketSettings', 'reportKahootProblem'], optIn: true }, // r164: + reportKahootProblem (a KAHOOT ticket)
  // r151 (Azure v0.33.0): Apply Leave — owned only when named (TABLES_OWNER=all,tickets,leave); a student's attendance is marked here (lvAttendance)
  leave: { book: 'main', sheets: ['APS_LEAVE_REQUESTS', 'APS_LEAVE_AUDIT'], fns: ['submitLeaveRequest', 'retryLeaveNotification'], optIn: true },
  // r152 (Azure v0.34.0): School Leave (announcement emails — by name only), parent feedback, Teacher Appreciation settings
  schoolLeave: { book: 'main', sheets: ['APS_SCHOOL_LEAVES', 'APS_SCHOOL_LEAVE_AUDIT_LOG', 'APS_SCHOOL_LEAVE_EMAIL_LOG'],
    fns: ['saveSchoolLeave', 'approveSchoolLeave', 'cancelSchoolLeave', 'sendSchoolLeaveNotification', 'deleteSchoolLeaveDraft'], optIn: true },
  feedback: { book: 'main', sheets: ['Teacher_Star_Points'], fns: ['submitParentFeedback'] },
  appreciationConfig: { book: 'main', sheets: ['TEACHER_APPRECIATION_CONFIG', 'TEACHER_APPRECIATION_CONFIG_AUDIT'], fns: ['saveTeacherAppreciationConfig'] },
  // r154 (Azure v0.36.0): settings (Script Properties) written only by these saves — by name only; their audit rows are appended here
  settings: { book: 'main', sheets: ['__APS_SETTINGS__'],
    fns: ['setRosterHiddenStaffVisible', 'acceptStudentLoginNotice', 'setTeacherAppreciationEmails', 'saveMissingGradingConfig', 'saveSpecialClassesSettings', 'generateAnnouncementId'],
    optIn: true, appends: ['AM_Audit_Log', 'TEACHER_APPRECIATION_CONFIG_AUDIT', 'APS_SPECIAL_CLASSES_AUDIT'] },
  // r156 (Azure v0.41.0): attendance — every week sheet (AWKnnATT), the overall summary, the override audit log and the detected Meet codes.
  // By name only (TABLES_OWNER=…,attendance). Overrides are saved on Azure; the sync runs on Azure (apsAttendanceForward_) and is mirrored here;
  // the sync's Script Properties come with the mirror (scriptProps, this list only).
  attendance: { book: 'attendance', sheets: ['Attendance_Summary', 'Attendance_Audit_Log', 'Course_Meet_Link_Detected'],
    families: { AWKnnATT: '^AWK\\d{2,}ATT$' },
    fns: ['editAttendanceRecordStatus', 'bulkOverrideAttendance'], optIn: true,
    scriptProps: ['attendanceFinalizedThrough_v3', 'attendanceFullRefreshCursor_v1', 'attendanceSyncLastError', 'attendanceLastSyncSummary_v1',
      'attendanceSyncDiagnostic_v1', 'attendanceSyncPendingSheets_v1'] }
};
var APS_TBL_V_ = 'APS_TBL_V_', APS_TBL_H_ = 'APS_TBL_H_';

/** The table keys this project says Azure owns (TABLES_OWNER). */
function apsTablesOwned_() {
  var raw = '';
  try { raw = String(PropertiesService.getScriptProperties().getProperty(APS_TABLES_OWNER_PROP_) || ''); } catch (e) { return []; }
  var parts = raw.split(',').map(function (x) { return x.trim(); }).filter(String);
  if (parts.some(function (x) { return x.toLowerCase() === 'all'; })) return Object.keys(APS_TABLES_).filter(function (k) { return !APS_TABLES_[k].optIn || parts.indexOf(k) > -1; }); // r150: optIn tables only by name
  return Object.keys(APS_TABLES_).filter(function (k) { return parts.indexOf(k) > -1; });
}
function apsTableOfFn_(fn) { var key = null; Object.keys(APS_TABLES_).forEach(function (k) { if (APS_TABLES_[k].fns.indexOf(fn) > -1) key = k; }); return key; }
function apsTableOfSheet_(name) {
  var key = null;
  Object.keys(APS_TABLES_).forEach(function (k) {
    var t = APS_TABLES_[k];
    if (t.sheets.indexOf(name) > -1) key = k;
    else if (t.families) Object.keys(t.families).forEach(function (f) { if (new RegExp(t.families[f]).test(String(name))) key = k; }); // r156: sheet families
  });
  return key;
}
/** r156: Script Properties a native run on Azure set (only the table's own scriptProps list); null = delete. */
function apsTblApplyScriptProps_(key, sp) {
  var allowed = (APS_TABLES_[key] && APS_TABLES_[key].scriptProps) || [];
  if (!sp || typeof sp !== 'object' || !allowed.length) return;
  var props = PropertiesService.getScriptProperties(), set = {}, n = 0;
  Object.keys(sp).forEach(function (k) {
    if (allowed.indexOf(k) === -1) return;
    var v = sp[k];
    if (v === null || v === undefined) props.deleteProperty(k); else { set[k] = String(v).slice(0, 9000); n++; }
  });
  if (n) props.setProperties(set);
}
/**
 * r156: called first by Code.gs syncAttendanceForAllCourses_. With attendance owned by Azure SQL the sync runs on Azure (signed reverse
 * action attSync — Azure starts it and answers at once). null = run it here as before: attendance is not owned, or Azure cannot be
 * reached / is not the owner (Azure merges what this run writes into Azure SQL at its next check).
 */
function apsAttendanceForward_(reason) {
  if (apsTablesOwned_().indexOf('attendance') === -1) return null;
  try {
    var r = azureReverseCall_({ action: 'attSync', v: 1, reason: String(reason || 'trigger').slice(0, 60) });
    if (r && r.value) return { value: { mode: 'ON_AZURE', azure: r.value, note: 'The attendance sync runs on Azure (Azure SQL owns attendance). Open the Azure dashboard to see the result.' } };
  } catch (e) { console.warn('[Attendance] Azure did not take the sync (' + String(e && e.message || e).slice(0, 80) + ') — it runs here; Azure merges the result at its next check.'); }
  return null;
}
function apsTblSheet_(name, create) {
  var t = APS_TABLES_[apsTableOfSheet_(name)];
  var ss = t.book === 'attendance' ? getAttendanceWorkbook_() : getWorkbook_();
  return ss.getSheetByName(name) || (create ? ss.insertSheet(name) : null);
}
function apsTblGrid_(sh) {
  if (!sh) return [];
  var r = sh.getLastRow(), c = sh.getLastColumn();
  return r && c ? sh.getRange(1, 1, r, c).getValues() : [];
}
/** Same normalisation as Azure normCell (dates as ISO text, TRUE / FALSE, '' for empty, trailing blanks dropped). */
function apsTblNorm_(values) {
  var out = (values || []).map(function (row) {
    var r = (row || []).map(function (v) {
      if (v === null || v === undefined) return '';
      if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString();
      if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
      return String(v);
    });
    while (r.length && r[r.length - 1] === '') r.pop();
    return r;
  });
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}
function apsTblHash_(values) { return portalHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(apsTblNorm_(values)), Utilities.Charset.UTF_8)); }
function apsTblEncode_(values) { return JSON.stringify(values, function (k, v) { var raw = this[k]; return raw instanceof Date ? { $d: raw.toISOString() } : v; }); }
function apsTblState_(name) {
  var p = PropertiesService.getScriptProperties();
  return { v: Number(p.getProperty(APS_TBL_V_ + name) || 0) || 0, h: String(p.getProperty(APS_TBL_H_ + name) || '') };
}
/** This project's own caches of a sheet, after Azure changed it. */
function apsTblInvalidate_(name) {
  try {
    if (name === 'Dashboard_User_Roles') CacheService.getScriptCache().remove(USER_ROLE_CACHE_KEY);
    if (name === 'USER_COUNTRY') ucInvalidate_();
    if (name === 'Course_Meet_Link_Map') classMeetLinksInvalidate_();
    if (name === 'Dashboard_HM_VP_Access') hmvpChanged_();                                   // r146
    if (name === 'Dashboard_Access_Control') CacheService.getScriptCache().remove(AC_CACHE_KEY_);
    if (name === 'APS_SCHOOL_LEAVES') slInvalidate_();                                       // r152
  } catch (e) { /* the caches expire by themselves */ }
}
/** Azure's entries of an allow-listed Script Property map, merged into this project's (e.g. the availability realtime map). */
function apsTblApplyProps_(key, props) {
  if (!props || key !== 'availability' || !props.teacherAvailabilityRealtimeMap) return;
  var entries = props.teacherAvailabilityRealtimeMap, map = apsAvailRealtimePrune_(getRealtimeAvailabilityMap_(), getCurrentWeekId_()), n = 0;
  Object.keys(entries).slice(0, 500).forEach(function (k) {
    var e = entries[k];
    if (!/^[^|]{1,40}\|[^|]{1,80}$/.test(k) || !e || typeof e !== 'object') return;
    map[k] = { weekId: String(e.weekId || ''), courseId: String(e.courseId || ''), status: String(e.status || ''), alternative: String(e.alternative || ''),
      updatedAt: String(e.updatedAt || ''), updatedByName: String(e.updatedByName || '').slice(0, 120) };
    n++;
  });
  if (n) PropertiesService.getScriptProperties().setProperty(TEACHER_AVAILABILITY_REALTIME_PROP_KEY, JSON.stringify(map));
}

/* r154 — SETTINGS owned by Azure SQL (TABLES_OWNER=…,settings). Azure keeps them as one virtual sheet (Key | Value | Updated At |
 * Updated By, sorted by key); here they stay Script Properties, so Code.gs and every job read them as before. Only the keys below
 * (the same lists as Azure src/db/tablesOwner.ts) — settings that only a dashboard save writes; never a secret. When / by whom
 * each was last set by Azure is kept in APS_SETTINGS_META (with a fingerprint of the value): a value changed here since shows
 * as "LOCAL", so Azure adopts it (or, changed on both sides, takes the newer). */
var APS_SETTINGS_SHEET_ = '__APS_SETTINGS__', APS_SETTINGS_META_ = 'APS_SETTINGS_META';
var APS_SETTINGS_KEYS_ = ['rosterHiddenStaffVisible_v1', 'TEACHER_APPRECIATION_EMAILS', 'MISSING_GRADING_CONFIG', 'SPECIAL_CLASSES_SHOW_COMPLETED',
  'SPECIAL_CLASSES_INTRO_TEXT', 'SPECIAL_CLASSES_EMPTY_TEXT', 'examAnnouncementSeq_v1'];
var APS_SETTINGS_PREFIXES_ = ['apsStudentNoticeAccepted_v1:'];
function apsIsSettingKey_(k) {
  k = String(k || '');
  if (!k || /SECRET|TOKEN|PASSWORD|PRIVATE|CREDENTIAL|API_KEY|OAUTH|REFRESH/i.test(k)) return false;
  return APS_SETTINGS_KEYS_.indexOf(k) > -1 || APS_SETTINGS_PREFIXES_.some(function (p) { return k.indexOf(p) === 0 && k.length > p.length && k.length <= 200; });
}
function apsSetFp_(v) { return portalHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(v), Utilities.Charset.UTF_8)).slice(0, 16); }
/* r159 — APS_SETTINGS_META moved out of Script Properties (it had grown to ~223 KB of the 500 KB limit: one entry per student notice
 * acceptance). It now lives in the SECOND store (apsBigStore_, as presence / last login) in a packed form: student-notice keys are kept
 * without their common prefix, "Updated By" is left out when it is the student's own e-mail (already in the key) and an ISO time is
 * kept as a base-36 number — all lossless, so the settings grid (and its fingerprint) is exactly the same as before. The old copy in
 * Script Properties is moved on first read (or by ONE_TIME_moveSettingsMeta). */
var APS_SET_PREFIX_ = 'apsStudentNoticeAccepted_v1:';
function apsSetEmailOf_(k) { var r = String(k).slice(APS_SET_PREFIX_.length), i = r.lastIndexOf('_'); return i > 0 ? r.slice(0, i) : ''; }
function apsSetAtPack_(at) { at = String(at || ''); if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(at)) { var t = new Date(at).getTime(); if (isFinite(t) && new Date(t).toISOString() === at) return '~' + t.toString(36); } return at; }
function apsSetAtUnpack_(a) { a = String(a || ''); return /^~[0-9a-z]+$/.test(a) ? new Date(parseInt(a.slice(1), 36)).toISOString() : a; }
function apsSetMetaPack_(meta) {
  var out = { v: 2, s: {}, n: {} };
  Object.keys(meta || {}).forEach(function (k) {
    var m = meta[k] || [];
    if (k.indexOf(APS_SET_PREFIX_) === 0) { var by = String(m[1] || ''); out.n[k.slice(APS_SET_PREFIX_.length)] = [apsSetAtPack_(m[0]), by === apsSetEmailOf_(k) && by ? '' : (by || '-'), String(m[2] || '')]; }
    else out.s[k] = [String(m[0] || ''), String(m[1] || ''), String(m[2] || '')];
  });
  return out;
}
function apsSetMetaUnpack_(p) {
  if (!p || p.v !== 2) return p || {}; // v1 (plain) as stored before r159
  var meta = {};
  Object.keys(p.s || {}).forEach(function (k) { meta[k] = p.s[k]; });
  Object.keys(p.n || {}).forEach(function (r) { var k = APS_SET_PREFIX_ + r, m = p.n[r] || []; meta[k] = [apsSetAtUnpack_(m[0]), m[1] === '' ? apsSetEmailOf_(k) : m[1] === '-' ? '' : String(m[1]), String(m[2] || '')]; });
  return meta;
}
function apsSetSaveMeta_(props, meta) {
  apsBigStore_().setProperty(APS_SETTINGS_META_, JSON.stringify(apsSetMetaPack_(meta)));
  if (props.getProperty(APS_SETTINGS_META_) !== null) props.deleteProperty(APS_SETTINGS_META_);
}
function apsSetMeta_(props) {
  try {
    var raw = apsBigStore_().getProperty(APS_SETTINGS_META_);
    if (raw) return apsSetMetaUnpack_(JSON.parse(raw)) || {};
    var old = props.getProperty(APS_SETTINGS_META_);
    if (!old) return {};
    var meta = JSON.parse(old) || {};
    apsSetSaveMeta_(props, meta); // r159: move the old copy out of Script Properties
    return meta;
  } catch (e) { return {}; }
}
/** r159 — editor: move APS_SETTINGS_META to the second store now (logs sizes only, never values). */
function ONE_TIME_moveSettingsMeta() {
  apsRequireOwnerOrTrigger_(null);
  var props = PropertiesService.getScriptProperties(), before = props.getProperty(APS_SETTINGS_META_);
  var meta = apsSetMeta_(props), packed = apsBigStore_().getProperty(APS_SETTINGS_META_) || '';
  console.log('[Settings] APS_SETTINGS_META: ' + Object.keys(meta).length + ' entries; Script Properties ' + (before ? Math.round(before.length / 1024) + ' KB → removed' : 'already empty') +
    '; second store ' + Math.round(packed.length / 1024) + ' KB.');
  return { entries: Object.keys(meta).length, removedKb: before ? Math.round(before.length / 1024) : 0, secondStoreKb: Math.round(packed.length / 1024) };
}
/** The settings as Azure's grid. */
function apsSetGrid_() {
  var props = PropertiesService.getScriptProperties(), all = props.getProperties(), meta = apsSetMeta_(props);
  var rows = Object.keys(all).filter(apsIsSettingKey_).sort().map(function (k) {
    var m = meta[k], v = String(all[k]);
    return m && m[2] === apsSetFp_(v) ? [k, v, String(m[0] || ''), String(m[1] || '')] : [k, v, 'LOCAL', 'Apps Script'];
  });
  return [['Key', 'Value', 'Updated At', 'Updated By']].concat(rows);
}
/** Azure's grid → Script Properties (only the setting keys; a setting not in the grid is removed). */
function apsSetApply_(g) {
  if ((g || []).length > 2001) throw portalErr_('BAD_REQUEST', 'Too many settings.');
  var props = PropertiesService.getScriptProperties(), all = props.getProperties(), meta = {}, want = {}, set = {};
  (g || []).slice(1).forEach(function (r) {
    var k = String(r && r[0] || '');
    if (!apsIsSettingKey_(k)) return;
    var v = String(r[1] === null || r[1] === undefined ? '' : r[1]);
    if (v.length > 9000) throw portalErr_('BAD_REQUEST', 'Setting too large.');
    want[k] = v; meta[k] = [String(r[2] || ''), String(r[3] || '').slice(0, 120), apsSetFp_(v)];
    if (all[k] !== v) set[k] = v;
  });
  var oldSeq = all.examAnnouncementSeq_v1;
  if (Object.keys(set).length) props.setProperties(set);
  Object.keys(all).forEach(function (k) { if (apsIsSettingKey_(k) && !Object.prototype.hasOwnProperty.call(want, k)) props.deleteProperty(k); });
  apsSetSaveMeta_(props, meta); // r159: in the second store (packed), no longer in Script Properties
  if (set.examAnnouncementSeq_v1) apsSetAnnouncementIds_(oldSeq, set.examAnnouncementSeq_v1);
}
/** IDs Azure issued (generateAnnouncementId) are known here too, so posting / changing those announcements here accepts them. */
function apsSetAnnouncementIds_(before, after) {
  try {
    var a = JSON.parse(after || '{}') || {}, b = {}; try { b = JSON.parse(before || '{}') || {}; } catch (e0) { b = {}; }
    var to = Math.floor(Number(a.seq) || 0), from = b.date === a.date ? Math.floor(Number(b.seq) || 0) + 1 : 1;
    if (!/^\d{8}$/.test(String(a.date || '')) || to < 1) return;
    var cache = CacheService.getScriptCache(), put = {};
    for (var i = Math.max(from, to - 49); i <= to; i++) put['examAnnKnown_' + EXAMINATION_CONFIG.ANNOUNCEMENT_ID_PREFIX + a.date + '_' + ('000' + i).slice(-4)] = '1';
    cache.putAll(put, 21600);
  } catch (e) { /* the audit rows still identify a posted announcement */ }
}
/** Audit rows a save on Azure added to a log kept here (applied once, with the mirror version that carries them). */
function apsTblApplyAppends_(key, appends) {
  var allowed = (APS_TABLES_[key] && APS_TABLES_[key].appends) || [];
  (Array.isArray(appends) ? appends : []).slice(0, 20).forEach(function (a) {
    var name = String(a && a.sheet || '');
    if (allowed.indexOf(name) === -1) return;
    var rows = scAzureDecode_(String(a.rows || '[]'));
    if (!Array.isArray(rows) || !rows.length || rows.length > 200) return;
    var sh = apsAppendSheet_(name); if (!sh) return;
    var head = sh.getLastRow() ? sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0] : [];
    var same = function (r) { return JSON.stringify(apsTblNorm_([r])) === JSON.stringify(apsTblNorm_([head])); };
    rows = rows.filter(function (r) { return Array.isArray(r) && !same(r); });
    if (!rows.length) return;
    var width = rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
    rows = rows.map(function (r) { var x = r.slice(); while (x.length < width) x.push(''); return x; });
    if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, width).setNumberFormat('@').setValues(rows);
  });
}
function apsAppendSheet_(name) {
  if (name === AM_AUDIT_SHEET_) return ctaSheet_(AM_AUDIT_SHEET_, AM_AUDIT_HEADER_);
  if (name === TA_CONFIG_AUDIT_SHEET_) return taSheet_(TA_CONFIG_AUDIT_SHEET_, TA_CONFIG_AUDIT_HEADER_);
  if (name === SC_AUDIT_SHEET_) {
    var ss = scSheet_(false).ss, sh = ss.getSheetByName(SC_AUDIT_SHEET_);
    if (!sh) { sh = ss.insertSheet(SC_AUDIT_SHEET_); sh.getRange(1, 1, 1, SC_AUDIT_HEADER_.length).setValues([SC_AUDIT_HEADER_]).setFontWeight('bold'); sh.setFrozenRows(1); }
    return sh;
  }
  return null;
}
/** The settings part of "mirror" (inside the script lock). */
function apsSetMirror_(req, st, version, mode) {
  var props = PropertiesService.getScriptProperties(), curHash = apsTblHash_(apsSetGrid_());
  var baseOk = req.baseHash ? curHash === String(req.baseHash) : (!st.h || curHash === st.h);
  if (!baseOk) return { version: st.v, outsideChange: true, stale: true };
  var vh = function (v, h) { var o = {}; o[APS_TBL_V_ + APS_SETTINGS_SHEET_] = String(v); o[APS_TBL_H_ + APS_SETTINGS_SHEET_] = h; props.setProperties(o); };
  if (mode === 'ack') { if (version >= st.v) vh(version, curHash); return { version: Math.max(version, st.v), hash: curHash }; }
  if (mode === 'delta') return { version: st.v, needFull: true };
  var g = scAzureDecode_(String(req.grid || '[]'));
  if (!Array.isArray(g)) throw portalErr_('BAD_REQUEST', 'Malformed grid.');
  apsSetApply_(g);
  apsTblApplyAppends_('settings', req.appends);
  var newHash = apsTblHash_(apsSetGrid_());
  vh(version, newHash);
  return { version: version, hash: newHash };
}

/** Signed action "mirror": { sheet, book, version, mode: full | delta | ack, base?, baseHash?, grid? | rows?, props? }. */
function azureBridgeMirror_(req) {
  var name = String(req.sheet || ''), key = apsTableOfSheet_(name);
  if (!key || (req.book && String(req.book) !== APS_TABLES_[key].book)) throw portalErr_('BAD_REQUEST', 'Not an owned table sheet.');
  var mode = String(req.mode || ''); if (['full', 'delta', 'ack'].indexOf(mode) === -1) throw portalErr_('BAD_REQUEST', 'Unknown mirror mode.');
  var version = Math.floor(Number(req.version) || 0);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw portalErr_('BUSY', 'Another update is running.');
  try {
    var st = apsTblState_(name), props = PropertiesService.getScriptProperties();
    if (mode !== 'ack' && version <= st.v) { // already has this version (a retry) — only the realtime entries, if any
      apsTblApplyProps_(key, req.props);
      apsTblApplyScriptProps_(key, req.scriptProps); // r156
      return { version: st.v, hash: st.h, skipped: true };
    }
    if (key === 'settings') return apsSetMirror_(req, st, version, mode); // r154
    var sh = apsTblSheet_(name, mode !== 'ack');
    var curHash = apsTblHash_(apsTblGrid_(sh));
    var baseOk = req.baseHash ? curHash === String(req.baseHash) : (!st.h || curHash === st.h);
    if (!baseOk) return { version: st.v, outsideChange: true, stale: true }; // the Sheet changed outside Azure — never overwritten
    if (mode === 'ack') {
      if (version >= st.v) props.setProperties((function () { var o = {}; o[APS_TBL_V_ + name] = String(version); o[APS_TBL_H_ + name] = curHash; return o; })());
      return { version: Math.max(version, st.v), hash: curHash };
    }
    if (mode === 'delta') {
      if (Math.floor(Number(req.base) || 0) !== st.v) return { version: st.v, needFull: true };
      var rows = scAzureDecode_(String(req.rows || '[]'));
      if (!Array.isArray(rows) || rows.length > 1000) throw portalErr_('BAD_REQUEST', 'Malformed rows.');
      rows.forEach(function (x) {
        var r = Math.floor(Number(x && x[0]) || 0), vals = x && x[1];
        if (r >= 1 && Array.isArray(vals) && vals.length) {
          if (sh.getMaxColumns() < vals.length) sh.insertColumnsAfter(sh.getMaxColumns(), vals.length - sh.getMaxColumns());
          if (sh.getMaxRows() < r) sh.insertRowsAfter(sh.getMaxRows(), r - sh.getMaxRows());
          if (key === 'attendance') sh.getRange(r, 1, 1, vals.length).setNumberFormat('@'); // r156: text, as Code.gs attWriteTextRows_ writes (long class IDs)
          sh.getRange(r, 1, 1, vals.length).setValues([vals]);
        }
      });
    } else {
      var g = scAzureDecode_(String(req.grid || '[]'));
      if (!Array.isArray(g)) throw portalErr_('BAD_REQUEST', 'Malformed grid.');
      var width = g.reduce(function (m, row) { return Math.max(m, (row || []).length); }, 0);
      g = g.map(function (row) { var x = (row || []).slice(); while (x.length < width) x.push(''); return x; });
      sh.clearContents();
      if (g.length && width) {
        if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
        if (sh.getMaxRows() < g.length) sh.insertRowsAfter(sh.getMaxRows(), g.length - sh.getMaxRows());
        if (key === 'attendance') sh.getRange(1, 1, g.length, width).setNumberFormat('@'); // r156: text, as Code.gs attWriteTextRows_ writes (long class IDs)
        sh.getRange(1, 1, g.length, width).setValues(g);
      }
    }
    apsTblApplyProps_(key, req.props);
    apsTblApplyAppends_(key, req.appends); // r154
    apsTblApplyScriptProps_(key, req.scriptProps); // r156
    var newHash = apsTblHash_(apsTblGrid_(sh));
    props.setProperties((function () { var o = {}; o[APS_TBL_V_ + name] = String(version); o[APS_TBL_H_ + name] = newHash; return o; })());
    apsTblInvalidate_(name);
    return { version: version, hash: newHash };
  } finally { lock.releaseLock(); }
}
/** Signed action "mirrorStatus": { sheets: [{ sheet, book }] } → { sheets: { name: { version, hash, exists, changed } } }. */
function azureBridgeMirrorStatus_(req) {
  var out = {};
  (Array.isArray(req.sheets) ? req.sheets : []).slice(0, 20).forEach(function (x) {
    var name = String(x && x.sheet || '');
    if (!apsTableOfSheet_(name)) return;
    if (name === APS_SETTINGS_SHEET_) { var s0 = apsTblState_(name), h0 = apsTblHash_(apsSetGrid_()); out[name] = { version: s0.v, hash: h0, exists: true, changed: !s0.h || h0 !== s0.h }; return; } // r154
    var sh = apsTblSheet_(name, false), st = apsTblState_(name), h = apsTblHash_(apsTblGrid_(sh));
    out[name] = { version: st.v, hash: h, exists: !!sh, changed: !st.h || h !== st.h };
  });
  return { sheets: out };
}
/** Signed action "mirrorRead": { sheet, book } → the Sheet now (Azure adopts / merges a change made outside it). */
function azureBridgeMirrorRead_(req) {
  var name = String(req.sheet || '');
  if (!apsTableOfSheet_(name)) throw portalErr_('BAD_REQUEST', 'Not an owned table sheet.');
  if (name === APS_SETTINGS_SHEET_) { var g = apsSetGrid_(), s0 = apsTblState_(name); return { grid: apsTblEncode_(g), version: s0.v, hash: apsTblHash_(g), exists: true }; } // r154
  var sh = apsTblSheet_(name, false), values = apsTblGrid_(sh), st = apsTblState_(name);
  return { grid: apsTblEncode_(values), version: st.v, hash: apsTblHash_(values), exists: !!sh };
}

/**
 * Called first by the owned-table save functions in Code.gs. When Azure owns the table, the save is made by Azure (the same
 * Code.gs function) and its answer returned here ({ value }). null = save it here in the Sheet as before: the table is not
 * owned, the request came FROM Azure (its database was not ready), or Azure could not be reached — Azure then copies the
 * change into Azure SQL at its next check. Code.gs's own messages from Azure (validation, permissions) are thrown unchanged.
 */
function apsTablesForward_(fn, sessionToken, args) {
  var key = apsTableOfFn_(fn);
  if (!key || apsTablesOwned_().indexOf(key) === -1) return null;
  if (scSessionViaAzure_(sessionToken)) return null;
  // r150: a ticket save with attachments stays here (the files go to this project's Drive folder); Azure copies the rows at its next check
  var in1 = args && args[1];
  if (in1 && typeof in1 === 'object' && Array.isArray(in1.attachments) && in1.attachments.length) return null;
  var s = requireValidSession_(sessionToken), r;
  try { r = azureReverseCall_({ action: 'call', v: 1, fn: fn, args: Array.prototype.slice.call(args || [], 1), email: s.email }); }
  catch (e) { console.warn('[Tables] ' + fn + ': Azure did not take it (not reachable, or TABLES_OWNER not set there) — saved in the Sheet here; Azure copies it at its next check.'); return null; }
  if (r && typeof r.error === 'string') throw new Error(r.error);
  return { value: r ? r.value : null };
}

/** Owner only (editor): each owned sheet's version, whether it changed since the last mirror, and the switch. Shows no data. */
function ONE_TIME_tablesStatus() {
  apsRequireOwnerOrTrigger_(null);
  var owned = apsTablesOwned_(), lines = ['TABLES_OWNER here: ' + (owned.join(', ') || '(not set — Apps Script owns every table)')];
  Object.keys(APS_TABLES_).forEach(function (k) {
    APS_TABLES_[k].sheets.forEach(function (name) {
      if (name === APS_SETTINGS_SHEET_) { var s0 = apsTblState_(name), g0 = apsSetGrid_(), h0 = apsTblHash_(g0); lines.push(k + ': ' + (g0.length - 1) + ' settings, mirrored version ' + s0.v + (s0.h ? (h0 === s0.h ? ', unchanged since the last mirror' : ', CHANGED here since the last mirror (Azure adopts it at its next check)') : ', never mirrored')); return; } // r154
      var sh = apsTblSheet_(name, false), st = apsTblState_(name), h = apsTblHash_(apsTblGrid_(sh));
      lines.push(k + ' / ' + name + ': ' + (sh ? (sh.getLastRow() + ' rows') : 'no sheet') + ', mirrored version ' + st.v + (st.h ? (h === st.h ? ', unchanged since the last mirror' : ', CHANGED here since the last mirror (Azure adopts it at its next check)') : ', never mirrored'));
    });
  });
  console.log(lines.join('\n'));
  return lines;
}

