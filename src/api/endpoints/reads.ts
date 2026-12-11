/**
 * Phase 2 step 6 — the remaining READ-ONLY browser calls, each the copied Code.gs function with its own role checks
 * (tools/gen-gas-scope.js 'reads2'; chosen by dependency analysis: no Classroom, Drive, Zoho/HTTP, Gmail, triggers,
 * locks or Script Property writes). Run in the read-only runtime with on-demand sheet loading (src/gas/run.ts).
 * Buttons on these screens that SAVE / SEND / SYNC still call Apps Script-only functions → 'not on Azure yet'.
 */
import type { Registry } from '../registry';
import { requireSession } from '../../app/context';
import { gasRun } from './classes';

/** By tab (for docs and tests). */
export const READS2: Record<string, string[]> = {
  'Teacher Appreciation': [
    'exportTeacherAppreciation',
    'getAppreciationLetterAudit',
    'getTeacherAppreciationAdminReport',
    'getTeacherAppreciationEmailPreview',
    'getTeacherAppreciationHistory',
    'previewTeacherAppreciation'
  ],
  'Admin Control': [
    'exportUserCountry',
    'getAccessControlHistory',
    'getAuthorizedEmailsForGroupSync',
    'getCacheSheetUrl',
    'getCourseMeetLinkMappings',
    'getDashboardRolePermissions',
    'getDashboardUserRoles',
    'getHmVpAssignments', // v0.26.0 (r144): Head Master & Vice Principal Access — the copied Code.gs (Admin / Super Admin, read-only)
    'getRemovalContext',
    'getUserCountryAdmin'
  ],
  'Assignments / Grading help / Class change': [
    'getAdminAssignmentAuditLog',
    'getAdminClassroomAssignments',
    'getAssignmentHealthCard',
    'getAssignmentMonitoring',
    'getAssignmentMonitoringClass',
    'getAssignmentMonitoringHistory',
    'getClassChangeContext',
    'getClassChangeRequestsForApprover',
    'getGradeChangeApproverInfo',
    'getGradeChangeTimingOptions',
    'getMyClassChangeRequests',
    'previewMissingGrading'
  ],
  'Leave': [
    'getApplyLeaveData',
    'getSchoolLeaveAdminData',
    'getSchoolLeaveHistory'
  ],
  'General': [
    'getAuthenticatedAPSUser',
    'getCourseNameSuffix',
    'getKnowledgeBaseVideos',
    'getLastSyncError',
    'getLastSyncInfo',
    'getShowContactPhone',
    'getStudentLoginNoticeStatus'
  ],
  'Coverage': [
    'getClassCoverageHistory',
    'getClassCoverageTracking',
    'getCoverageBootstrap',
    'getCoveragePlan'
  ],
  'Examination': [
    'getExamQuestionPaperAuditLog',
    'getExamQuestionPaperMonitoring',
    'getExamQuestionPaperPublishPreview',
    'getExaminationHistory'
  ],
  'Reference letters': [
    'getMyReferenceLetterRequests',
    'getReferenceLetterAccessInfo',
    'getReferenceLetterRequestsForApprover'
  ],
  'Special Classes': [
    'getSpecialClassEnrollments',
    'getSpecialClasses',
    'getSpecialClassesAdmin'
  ],
  'Temp Teacher': [
    'getTempTeacherData'
  ],
  'Tickets': [
    'getTicket',
    'getTicketBootstrap',
    'getTicketReports',
    'getTicketSettings',
    'listTickets',
    'searchTicketStudents'
  ],
  'Zoho (status / history only)': [
    'getZohoSyncHistory',
    'getZohoSyncJob',
    'loadZohoSyncStudents'
  ],
  'Tamil Thadam': [
    'searchTamilThadamStudents',
    'getTamilThadam' // v0.31.0: was read through Apps Script
  ],
  'Kahoot Games': [
    'getKahootGames', // v0.56.0 (Apps Script r162): lessons + attempts from the main workbook copy
    'getKahootProgress' // v0.56.3 (r165): class overview + one student's progress, scoped by role
  ],
  // v0.31.0 (speed): screens that went to Apps Script although they need no Google service beyond the spreadsheets
  'Moved from Apps Script (v0.31.0)': [
    'getWeeklyPanelData',
    'getMyExamQuestionPapers',
    'resolveTicketStudent',
    'getAppreciationCertificateStudents',
    'getTeacherAppreciationTeachers',
    'exportExamQuestionPaperAudit'
  ],
  // v0.35.0: screens that READ Google Classroom / the directory, through the service account (read-only)
  'Classroom reads (v0.35.0)': [
    'getExaminationCourseOptions',
    'previewExaminationAnnouncement',
    'previewExaminationClasswork',
    'searchExaminationAnnouncement',
    'getAddStudentContext'
  ]
};

/** v0.31.0: Admin → deployment information. Code.gs answers its own constants + the Apps Script web app address
 *  (ScriptApp.getService().getUrl()), which is the bridge's /exec address — no Apps Script round trip needed. */
export function registerDeploymentInfo(reg: Registry): void {
  reg.register('getAdminWebAppDeploymentInfo', async (ctx, [token]) => {
    const s = await requireSession(ctx, token);
    return gasRun(ctx, { email: s.email, role: s.role }, (S) => {
      S.requireValidSession_(token);
      if (!S.isAdminRole_(s.role)) throw new Error('Only Admin users can view deployment information.');
      return { name: S.WEB_APP_DEPLOYMENT_NAME, dateTime: S.WEB_APP_DEPLOYMENT_DATETIME, environment: S.getDashboardEnvironment_(),
        url: /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(ctx.cfg.appsScriptBridgeUrl || '') ? ctx.cfg.appsScriptBridgeUrl : '' };
    }, { key: 'getAdminWebAppDeploymentInfo' });
  });
}

export function registerReads2(reg: Registry): void {
  for (const name of Object.values(READS2).flat()) {
    reg.register(name, async (ctx, [token, ...args]) => {
      const s = await requireSession(ctx, token);
      return gasRun(ctx, { email: s.email, role: s.role }, (S) => S[name](token, ...args), { key: name });
    });
  }
}
