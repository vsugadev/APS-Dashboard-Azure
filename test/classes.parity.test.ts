/**
 * Phase 2 step 1 parity: the Azure Classes view (getDashboardData) against Code.gs getDashboardData run in the
 * Apps Script mock on the same classes, for every role. Parts that are not on Azure yet are listed and skipped.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { buildClassesView, countryPreference, gasScopeFor, MAIN_SHEETS, ATTENDANCE_SHEETS } from '../src/api/endpoints/classes';
import { testContext, testConfig } from './helpers';
import { FixtureDataSource } from '../src/data/sources';
import { scriptSettingsFrom } from '../src/config';
import { FixtureLiveSource } from '../src/live/liveSource';
import { LIVE_KEYS, LIVE_PREFIXES, AZURE_SETTING_KEYS, NEVER_KEYS, NEVER_RE } from '../src/live/allowlist';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));
const have = fs.existsSync(path.join(GAS, 'test', 'coveragefixture.js'));
const J = (x: unknown) => JSON.parse(JSON.stringify(x));

// Top-level fields that come in later Phase 2 steps / Phase 3 (see CLASSES_NOT_YET and the header of classes.ts).
const SKIP_TOP = ['name']; // v0.23.2: assignMonAccess / examinationAccess / gradingAccess are compared with Code.gs too
const SKIP_COURSE = /^$/; // every card field is compared since step 2

/** Rows for the Sheets the copied Code.gs readers read, so every step-2 part has real data (dates as Date cells). */
function seedSheets(F: any) {
  const G = F.G, wb = F.env.wb, now = new Date();
  const ymd = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const day = (n: number) => new Date(now.getTime() + n * 86400000);
  const sheet = (name: string, header: string[]) => { const sh = wb.getSheetByName(name) || wb.insertSheet(name); sh.maxCols = Math.max(sh.maxCols || 26, header.length + 5); // the mock's new sheets have 26 columns; the real sheets have all header columns
    if (!sh.data.length || !sh.data[0] || !sh.data[0].length) sh.data[0] = header.slice(); return sh; };
  const row = (header: string[], o: Record<string, unknown>) => header.map((h) => (h in o ? o[h] : ''));
  const ids = J(G.readAllCoursesFromCache_()).map((c: any) => String(c.id));
  // Teacher availability: one "not available" with an arrangement, one confirmed (current week)
  const wk = G.getCurrentWeekId_(now);
  const av = sheet(G.TEACHER_AVAILABILITY_SHEET_NAME, ['Week ID', 'Teacher Email', 'Teacher Name', 'Course ID', 'Course Name', 'Section (Day/Time)', 'Availability Status', 'Alternative Arrangement', 'Updated At', 'Updated By Email', 'Updated By Name']);
  av.data.push([wk, 'x@a.org', 'X', Number(ids[0]), 'n', '', G.AVAILABILITY_STATUS.NOT_AVAILABLE, 'Sub: Kavitha', now, 'x@a.org', 'X'], [wk, 'y@a.org', 'Y', ids[1], 'n', '', G.AVAILABILITY_STATUS.CONFIRMED, '', now, '', '']);
  // WhatsApp link for one class (name matched like Code.gs)
  sheet(G.WHATSAPP_LINKS_SHEET_NAME, ['Class Name', 'Schedule (reference only)', 'WhatsApp Group Link']).data.push(['MUNMAZHALAI - EB | FRI 6:30 - 8:00 PM EST | AY26-27', '', ' https://chat.whatsapp.com/EBGROUP ']);
  // USER_COUNTRY: a teacher outside the USA
  sheet(G.UC_SHEET_, G.UC_HEADER_).data.push(row(G.UC_HEADER_, { Email: 'kavitha_aps8130@avvaiyarpadasalai.org', Country_Code: 'IN', Country_Name: 'India', Source: 'DEFAULT', Updated_At: now }));
  // Approved school leave covering today (Date cells) + a following one that extends the period
  const sl = sheet(G.SL_SHEET_, G.SL_HEADER_);
  sl.data.push(row(G.SL_HEADER_, { Leave_ID: 'SL-1', Leave_Title: 'Diwali break', Start_Date: day(-1), End_Date: day(1), Reason: 'Festival', Leave_Type: 'Festival Holiday', Status: 'APPROVED' }),
    row(G.SL_HEADER_, { Leave_ID: 'SL-2', Leave_Title: 'Extra day', Start_Date: ymd(day(2)), End_Date: ymd(day(2)), Status: 'APPROVED' }),
    row(G.SL_HEADER_, { Leave_ID: 'SL-3', Leave_Title: 'Draft', Start_Date: day(-1), End_Date: day(9), Status: 'DRAFT' }));
  // Temporary Class Coverage merged today (ends in 1 h) — original + destination banners
  sheet(G.TCC_SHEET_, G.TCC_HEADER_).data.push(row(G.TCC_HEADER_, { Merge_ID: 'M1', Original_Course_ID: ids[2], Original_Course_Name: 'Orig', Destination_Course_ID: ids[3], Destination_Course_Name: 'Dest',
    Session_Date: ymd(now), Session_Start: '6:30 PM', Session_End: '8:00 PM', Session_Start_ISO: day(-0.02).toISOString(), Session_End_ISO: new Date(now.getTime() + 3600000), Meet_URL: 'https://meet.google.com/aaa-bbbb-ccc', Announcement_Status: 'POSTED' }));
  // Temp Teacher active now (Date cells)
  sheet(G.TTM_SHEET_, G.TTM_HEADER_).data.push(row(G.TTM_HEADER_, { Assignment_ID: 'T1', Classroom_ID: ids[1], Temp_Teacher_Name: 'Temp T', Temp_Teacher_APSID: 'APS9999', Start_Date: day(-1), Removal_Date: day(5), Status: 'ACTIVE' }));
  const cache = F.env.ctx.CacheService.getScriptCache();
  ['aps_whatsapp_map_v1', G.SL_CACHE_KEY_, G.TCC_CACHE_KEY_, G.TTM_CARD_CACHE_, G.UC_CACHE_KEY_, G.CLASS_MEET_CACHE_KEY_].forEach((k: string) => cache.remove(k));
  G.SL_MEMO_ = { list: null, enabled: null, seen: {} }; G.UC_MEMO_ = null;
}
/** Phase 3 live data in Apps Script's stores, written with Code.gs's own helpers (same encoding as production):
 *  people online now, last login, an onboarded student, a cancelled class, one on-call teacher. */
function seedLive(F: any) {
  const G = F.G, now = new Date(), iso = now.toISOString();
  const ids = J(G.readAllCoursesFromCache_()).map((c: any) => String(c.id));
  const kav = 'kavitha_aps8130@avvaiyarpadasalai.org', stu = 'sa0_aps6650@avvaiyarpadasalai.org';
  G.apsBigSet_(G.PRESENCE_PROP_KEY, JSON.stringify({ [kav]: { lastSeen: iso, loginAt: iso }, [stu]: { lastSeen: iso, loginAt: iso } }));
  G.apsBigSet_(G.LAST_LOGIN_PROP_KEY, JSON.stringify({ [kav]: { gc: '2026-11-01T14:00:00.000Z', gm: null, db: iso }, [stu]: { db: '2026-11-09T22:00:00.000Z' } }));
  G.apsBigSet_(G.ONBOARDED_STUDENTS_PROP_KEY, JSON.stringify({ [stu]: '2026-10-01T12:00:00.000Z' }));
  const sp = G.PropertiesService.getScriptProperties();
  sp.setProperty(G.CLASS_STATUS_PROP_KEY, JSON.stringify({ [ids[4]]: { status: 'cancelled', updatedAt: iso, updatedBy: 'admin@aps.org' } }));
  sp.setProperty(G.ON_CALL_TEACHERS_PROP_KEY, JSON.stringify([{ email: kav, name: 'Kavitha', apsId: 'APS8130' }]));
}
/** Apps Script's live Script / User Properties as the bridge would send them (the mock's stores, allow-listed by
 *  FixtureLiveSource exactly like the real bridge). The App Service settings are only the plain APS_/TCC_… names. */
function liveFromMock(F: any) { return new FixtureLiveSource({ script: F.env.props, user: F.env.userProps }); }
/** The same Sheets as the Azure fixture data source sees them (both workbooks are the one mock workbook). */
function sheetsFromMock(F: any) {
  // The mock has ONE workbook for both spreadsheets: every sheet is visible in both (loaded on demand by the runner).
  const all: Record<string, unknown[][]> = {};
  for (const sh of F.env.wb.getSheets()) all[sh.name] = sh.data.map((r: unknown[]) => (r || []).slice());
  void MAIN_SHEETS; void ATTENDANCE_SHEETS;
  // Extra spreadsheets the copied code opens by ID (Special Classes, Zoho sync log) are the same mock workbook too.
  const out: Record<string, Record<string, unknown[][]>> = { main: all, attendance: all };
  for (const f of ['scSpreadsheetId_', 'zhSheetId_']) if (typeof F.G[f] === 'function') out['id:' + F.G[f]()] = all;
  return out;
}

export function loadFixture() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { setup } = require(path.join(GAS, 'test', 'coveragefixture.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try { return setup(); } finally { console.log = log; console.warn = warn; }
}

/** v0.8.2: the two runs (Apps Script copy, then Azure) happen a moment apart, so a "now" stamp may tick over a second
 *  (e.g. previewTeacherAppreciation .evaluatedAt) — equal when both are the same kind of time stamp within 5 seconds. */
function sameMoment(a: unknown, b: unknown): boolean {
  if (typeof a === 'string' && typeof b === 'string') {
    const re = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
    if (!re.test(a) || !re.test(b) || a.length !== b.length) return false;
    const ta = Date.parse(a.replace(' ', 'T')), tb = Date.parse(b.replace(' ', 'T'));
    return isFinite(ta) && isFinite(tb) && Math.abs(ta - tb) <= 5000;
  }
  return typeof a === 'number' && typeof b === 'number' && a > 1e12 && b > 1e12 && Math.abs(a - b) <= 5000; // epoch ms
}
function diffs(a: any, b: any, at = ''): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (sameMoment(a, b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) === !Array.isArray(b)) {
    const keys = Array.from(new Set(Object.keys(a).concat(Object.keys(b))));
    return keys.flatMap((k) => diffs(a[k], b[k], at + '.' + k));
  }
  return [at + ': azure=' + JSON.stringify(a)?.slice(0, 80) + ' gas=' + JSON.stringify(b)?.slice(0, 80)];
}

test('Classes view (getDashboardData) matches Code.gs for every role — cards, rosters, schedule/status, filters, order', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F);
  G.recordHeartbeat_ = () => {}; // Code.gs writes the viewer's heartbeat; Azure writes nothing yet (Phase 3 reads only)
  seedLive(F);
  G.getGoogleProfileName_ = () => null; // Admin Directory profile names: not on Azure (badge falls back like Code.gs)
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({
    superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT',
  });
  const seen = { avail: 0, alt: 0, wa: 0, meet: 0, flag: 0, covO: 0, covD: 0, ttm: 0, leave: 0, covAccess: 0, ttmAccess: 0, online: 0, lastLogin: 0, onboarded: 0, cancelled: 0, onCall: 0 };
  const viewers: [string, string][] = [['admin@aps.org', 'admin'], ['hm@aps.org', 'headmaster'], ['bod@aps.org', 'vcfo_amchsts_bod'], [F.vpEmail, 'teacher'],
    ['kavitha_aps8130@avvaiyarpadasalai.org', 'teacher'], ['sa0_aps6650@avvaiyarpadasalai.org', 'student'], ['someone@namaps.org', 'authorized']];
  let compared = 0;
  for (const [email, role] of viewers) {
    const courses = J(G.readAllCoursesFromCache_());
    const ctx = testContext({ cfg }); ctx.data = new FixtureDataSource({ courses, userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) }); ctx.live = liveFromMock(F);
    const now = new Date();
    const gas = J(G.getDashboardData(F.tok(email, role)));
    const az = J(await buildClassesView(ctx, { email, role }, J(courses), now));
    for (const k of SKIP_TOP) { delete gas[k]; delete az[k]; }
    if (az.schoolLeave && az.schoolLeave.isSchoolLeave) seen.leave++;
    if (az.onCallTeacher && az.onCallTeacherCount === 1) seen.onCall++;
    if (az.coverageAccess) seen.covAccess++; if (az.tempTeacherAccess) seen.ttmAccess++;
    for (const c of az.courses) {
      if (c.teacherAvailabilityStatus !== 'Not Set') seen.avail++; if (c.teacherAvailabilityAlt) seen.alt++; if (c.whatsappLink) seen.wa++; if (c.meetLink) seen.meet++;
      if (c.coverageToday && c.coverageToday.role === 'original') seen.covO++; if (c.coverageToday && c.coverageToday.role === 'destination') seen.covD++; if (c.tempTeacherNote) seen.ttm++;
      for (const p of (c.teachers || []).concat(c.students || [])) { if (p.countryFlag) seen.flag++; if (p.online) seen.online++; if (p.lastLoginAt) seen.lastLogin++; if (p.onboarded) seen.onboarded++; }
      if (c.classStatus === 'cancelled' && c.classStatusManual) seen.cancelled++;
    }
    assert.deepEqual(az.courses.map((c: any) => c.id), gas.courses.map((c: any) => c.id), role + ': same classes, same order');
    az.courses.forEach((c: any, i: number) => {
      const g = gas.courses[i];
      for (const k of Object.keys(g).concat(Object.keys(c))) if (SKIP_COURSE.test(k)) { delete g[k]; delete c[k]; }
      if (g.classMeetDetail) { for (const k of ['classStatus', 'classStatusLabel', 'classStatusColorCategory', 'classMeetDetail', 'liveBox']) { delete g[k]; delete c[k]; } } // live Meet status: Phase 3
      compared++;
    });
    const d = diffs(az, gas);
    assert.deepEqual(d, [], role + ' differences:\n' + d.slice(0, 15).join('\n'));
  }
  assert.ok(compared >= 20, 'compared ' + compared + ' class cards');
  // every step-2 part really had data on both sides (not just "empty = empty")
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, 'part exercised (step 2 / Phase 3 live data): ' + k);
});

test('getMyCountryPreference matches Code.gs (USER_COUNTRY row, no row, feature off) — never asks for a country', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F);
  const email = 'kavitha_aps8130@avvaiyarpadasalai.org', tok = F.tok(email, 'teacher');
  const scope = async (settings: Record<string, string>) => { const ctx = testContext({ cfg: testConfig({ scriptSettings: settings }) }); ctx.data = new FixtureDataSource({ sheets: sheetsFromMock(F) }); return gasScopeFor(ctx); };
  const on = J(countryPreference(await scope({}), email));
  assert.deepEqual(on, J(G.getMyCountryPreference(tok))); assert.equal(on.countryCode, 'IN', 'the USER_COUNTRY row is used');
  assert.deepEqual(J(countryPreference(await scope({}), 'nobody@avvaiyarpadasalai.org')), J(G.getMyCountryPreference(F.tok('nobody@avvaiyarpadasalai.org', 'teacher'))));
  G.PropertiesService.getScriptProperties().setProperty('APS_COUNTRY_FEATURE', 'off'); G.APS_REQ_MEMO_ = null;
  assert.deepEqual(J(countryPreference(await scope({ APS_COUNTRY_FEATURE: 'off' }), email)), J(G.getMyCountryPreference(tok)));
});

test('Teacher Availability view (getClassTeacherAvailabilityView) matches Code.gs — teacher form, Admin / HM / BOD report, refusals', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F);
  // this week's own selections (Teacher_Availability_Selection)
  const wk = G.getCurrentWeekId_(new Date()), H = J(G.CTA_SELECTION_HEADER_);
  const sel = F.env.wb.getSheetByName(G.CTA_SELECTION_SHEET_) || F.env.wb.insertSheet(G.CTA_SELECTION_SHEET_); sel.maxCols = 40;
  if (!sel.data.length || !sel.data[0] || !sel.data[0].length) sel.data[0] = H.slice();
  const now = new Date().toISOString();
  sel.data.push([wk, G.COURSE_NAME_SUFFIX, 'kavitha_aps8130@avvaiyarpadasalai.org', 'Kavitha Raman', 'APS8130', 'MUNMAZHALAI', 'FRI 6:30 - 8:00 PM EST', 'confirmed', now, now, 'kavitha_aps8130@avvaiyarpadasalai.org'],
    [wk, G.COURSE_NAME_SUFFIX, 'senthil_aps8131@avvaiyarpadasalai.org', 'Senthil Kumar', 'APS8131', '', '', 'not_available', now, now, 'senthil_aps8131@avvaiyarpadasalai.org']);
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT' });
  const reg = (await import('../src/server')).buildRegistry();
  const viewers: [string, string][] = [['kavitha_aps8130@avvaiyarpadasalai.org', 'teacher'], ['admin@aps.org', 'admin'], ['hm@aps.org', 'headmaster'], ['bod@aps.org', 'vcfo_amchsts_bod'], ['sa0_aps6650@avvaiyarpadasalai.org', 'student']];
  let reports = 0;
  for (const [email, role] of viewers) {
    const ctx = testContext({ cfg }); ctx.data = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) }); ctx.live = liveFromMock(F);
    const token = await ctx.sessions.create({ email, role });
    let gas: any; try { gas = J(G.getClassTeacherAvailabilityView(F.tok(email, role))); } catch (e) { gas = { err: (e as Error).message }; }
    const az: any = await reg.call(ctx, 'getClassTeacherAvailabilityView', [token]);
    if (gas.err) { assert.deepEqual(az, { err: gas.err }, role + ': same refusal'); continue; }
    assert.ok(az.ok, role + ': Azure answered ' + JSON.stringify(az));
    const a = az.ok;
    assert.equal(a.azureReadOnly, undefined, role + ': v0.23.2 — Save / test email buttons as Code.gs (they go through the bridge)');
    if (a.report) { delete a.report.generatedAt; delete gas.report.generatedAt; reports++; }
    const d = diffs(a, gas);
    assert.deepEqual(d, [], role + ' differences:\n' + d.slice(0, 15).join('\n'));
    if (role === 'teacher') assert.equal(a.mine && a.mine.status, 'confirmed', 'teacher sees own saved week');
  }
  assert.ok(reports >= 3, 'Admin / HM / BOD weekly report compared');
});

test('Active Directory (getDirectoryIndex) matches Code.gs — full tier (staff, teacher) and basic tier (student, authorized)', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F);
  seedLive(F); // Phase 3: online now / last login / onboarded come from Apps Script's stores (bridge snapshot)
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT' });
  const reg = (await import('../src/server')).buildRegistry();
  const viewers: [string, string][] = [['admin@aps.org', 'admin'], ['hm@aps.org', 'headmaster'], ['bod@aps.org', 'vcfo_amchsts_bod'], ['kavitha_aps8130@avvaiyarpadasalai.org', 'teacher'],
    ['sa0_aps6650@avvaiyarpadasalai.org', 'student'], ['someone@namaps.org', 'authorized']];
  const tiers: Record<string, number> = {}; let live = 0;
  for (const [email, role] of viewers) {
    const ctx = testContext({ cfg }); ctx.data = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) }); ctx.live = liveFromMock(F);
    const token = await ctx.sessions.create({ email, role });
    let gas: any; try { gas = J(G.getDirectoryIndex(F.tok(email, role))); } catch (e) { gas = { err: (e as Error).message }; }
    const az: any = await reg.call(ctx, 'getDirectoryIndex', [token]);
    if (gas.err) { assert.deepEqual(az, { err: gas.err }, role + ': same refusal'); continue; }
    assert.ok(az.ok, role + ': Azure answered ' + JSON.stringify(az));
    delete az.ok.builtAt; delete gas.builtAt;
    const d = diffs(az.ok, gas);
    assert.deepEqual(d, [], role + ' differences:\n' + d.slice(0, 15).join('\n'));
    tiers[gas.tier] = (tiers[gas.tier] || 0) + 1;
    for (const c of az.ok.classes) for (const p of (c.teachers || []).concat(c.students || [])) if (p.online || p.lastLoginAt) live++;
    if (gas.tier === 'basic') assert.ok(az.ok.classes.every((c: any) => c.students.every((p: any) => !p.email || p.email.toLowerCase() === email)), 'basic tier: no other student emails');
  }
  assert.ok(tiers.full >= 3 && tiers.basic >= 1, 'both tiers compared: ' + JSON.stringify(tiers));
  assert.ok(live > 0, 'live data (online / last login) appeared in the Directory');
});

/** Two real weekly attendance sheets (AWKnnATT) + Attendance_Summary + Attendance_Audit_Log, some cells as Date cells. */
function seedAttendance(F: any) {
  const G = F.G, wb = F.env.wb, now = new Date();
  const week1 = G.getAttendanceWeek1Start_(), curId = G.getCurrentWeekId_(now), curNo = Math.max(2, G.attWeekNumberForWeekId_(curId, week1));
  const courses = J(G.readAllCoursesFromCache_());
  const mk = (name: string, header: string[]) => { const sh = wb.getSheetByName(name) || wb.insertSheet(name); sh.maxCols = header.length + 5; sh.data = [header.slice()]; return sh; };
  let n = 0;
  for (const weekNo of [curNo - 1, curNo]) {
    const weekId = G.attWeekIdForNumber_(weekNo, week1), date = weekId.slice(3);
    const sh = mk(G.formatAwkSheetName_(weekNo), J(G.ATTENDANCE_HEADER_ROW));
    for (const c of courses.slice(0, 4)) {
      const people = (c.teachers || []).map((t: any) => [t, 'TEACHER']).concat((c.students || []).slice(0, 4).map((p: any) => [p, 'STUDENT']));
      for (const [p, role] of people) {
        n++;
        const status = n % 5 === 0 ? 'ABSENT' : n % 7 === 0 ? 'LATE' : 'PRESENT';
        const row = G.attRecordToRow_({ date, courseId: String(c.id), className: c.name, level: '', section: '', day: 'FRI', schedStart: '6:30 PM', schedEnd: '8:00 PM', tz: 'EST', academicYear: 'AY26-27',
          personName: p.name, apsId: G.getAPSIdFromEmail(p.email), email: p.email, role, sessionCount: 1, sessionDetails: '', firstJoin: '6:31 PM', lastLeave: '7:58 PM',
          activeMinutes: status === 'ABSENT' ? 0 : 80, status, lastUpdated: '', autoStatus: status, overrideStatus: n % 11 === 0 ? 'EXCUSED' : '', overrideBy: n % 11 === 0 ? 'admin@aps.org' : '',
          overrideReason: n % 11 === 0 ? 'Leave' : '', weekOf: weekId, weekNo, callMinutes: 90, attendedPct: 89, autoScore: 100, score: 100, actualClassMinutes: 90, effectiveClassMinutes: 90 });
        if (n % 3 === 0) row[0] = new Date(date + 'T12:00:00Z'); // older rows were saved as Date cells
        sh.data.push(row);
      }
    }
  }
  const sum = mk(G.ATTENDANCE_SUMMARY_SHEET_NAME, J(G.ATTENDANCE_SUMMARY_HEADER_ROW));
  for (const c of courses.slice(0, 2)) for (const p of (c.students || []).slice(0, 3)) sum.data.push([String(c.id), c.name, p.name, p.email, 'STUDENT', 2, 160, 180, 180, 180, 88.9, now]);
  const aud = mk(G.ATTENDANCE_AUDIT_LOG_SHEET_NAME, J(G.ATTENDANCE_AUDIT_LOG_HEADER_ROW));
  aud.data.push([new Date(now.getTime() - 3600000), 'admin@aps.org', 'admin', String(courses[0].id), courses[0].name, curId.slice(3), 'Kid', 'kid_aps1@avvaiyarpadasalai.org', 'STUDENT', 'ABSENT', 'EXCUSED', 'Leave', 'OVERRIDE', 'ABSENT'],
    ['2026-11-01 10:00', 'hm@aps.org', 'headmaster', String(courses[1].id), courses[1].name, new Date('2026-10-30T12:00:00Z'), 'Kid2', 'kid_aps2@avvaiyarpadasalai.org', 'STUDENT', 'PRESENT', 'ABSENT', 'x', 'OVERRIDE', 'PRESENT']);
  return { curId, prevId: G.attWeekIdForNumber_(curNo - 1, week1), courseId: String(courses[0].id) };
}

test('Attendance tab reads (7 functions) match Code.gs for every role — weekly sheets loaded on demand, read-only', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F); const W = seedAttendance(F);
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT' });
  const reg = (await import('../src/server')).buildRegistry();
  const viewers: [string, string][] = [['admin@aps.org', 'admin'], ['hm@aps.org', 'headmaster'], ['bod@aps.org', 'vcfo_amchsts_bod'], [F.vpEmail, 'teacher'],
    ['kavitha_aps8130@avvaiyarpadasalai.org', 'teacher'], ['sa0_aps6650@avvaiyarpadasalai.org', 'student'], ['someone@namaps.org', 'authorized']];
  const calls: [string, unknown[]][] = [['getAttendanceWeekOptions', []], ['getAttendanceCourseAwkMap', []], ['getAttendanceRecordsForViewer', [{}]],
    ['getAttendanceRecordsForViewer', [{ weekOf: W.curId }]], ['getAttendanceRecordsForViewer', [{ weekOf: W.prevId, courseId: W.courseId }]], ['getAttendanceRecordsForViewer', [{ scope: 'mine' }]],
    ['getOnCallTeacherAttendance', [{ includeNotJoined: true }]], ['getAttendanceAuditLog', [{}]], ['getAttendanceSyncDiagnostics', []], ['getAttendanceLastSyncInfo', []]];
  let rows = 0, editableOnGas = 0, refusals = 0, awk = 0;
  for (const [email, role] of viewers) {
    for (const [fn, args] of calls) {
      const ctx = testContext({ cfg }); ctx.data = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) }); ctx.live = liveFromMock(F);
      const token = await ctx.sessions.create({ email, role });
      let gas: any; try { gas = J(G[fn](F.tok(email, role), ...J(args))); } catch (e) { gas = { err: (e as Error).message }; }
      const az: any = await reg.call(ctx, fn, [token, ...J(args)]);
      if (gas && gas.err) { assert.deepEqual(az, { err: gas.err }, role + ' ' + fn + ': same refusal'); refusals++; continue; }
      assert.ok('ok' in az, role + ' ' + fn + ': Azure answered ' + JSON.stringify(az).slice(0, 300));
      let a = az.ok;
      if (fn === 'getAttendanceRecordsForViewer') { for (const r of gas) { if (r.editable) editableOnGas++; } rows += a.length; } // v0.23.2: Override button as Code.gs
      if (fn === 'getAttendanceCourseAwkMap') awk += a.length;
    const d = diffs(a, gas);
      assert.deepEqual(d, [], role + ' ' + fn + ' ' + JSON.stringify(args) + ' differences:\n' + d.slice(0, 15).join('\n'));
      a = null;
    }
  }
  assert.ok(rows > 50 && editableOnGas > 0 && refusals > 0 && awk >= 2, JSON.stringify({ rows, editableOnGas, refusals, awk }));
});

test('Remaining read-only calls (Phase 2 step 6, 62 functions) match Code.gs for every role — same answer or same refusal', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F); seedAttendance(F);
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT' });
  // Real rows for the parts that live in their own sheets / spreadsheets (so "same" is never "empty = empty").
  const put = (name: string, rows: unknown[][]) => { const sh = F.env.wb.getSheetByName(name) || F.env.wb.insertSheet(name); sh.maxCols = Math.max(sh.maxCols || 26, rows[0].length); sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows); };
  const kav = 'kavitha_aps8130@avvaiyarpadasalai.org';
  const rl = (o: Record<string, string>) => G.REFERENCE_LETTER_FIELD_KEYS.map((k: string) => o[k] || '');
  put(G.REFERENCE_LETTER_SHEET_NAME, [G.REFERENCE_LETTER_COLUMNS,
    rl({ requestId: 'RL-0001', requestDateTime: '2026-10-01 09:00', teacherEmail: kav, teacherName: 'Kavitha', requestReason: 'Job application', requestStatus: 'PENDING_STAGE1', source: G.REFERENCE_LETTER_SOURCE.TEACHER_SELF, letterType: 'REFERENCE' }),
    rl({ requestId: 'RL-0002', requestDateTime: '2026-10-05 10:30', teacherEmail: kav, teacherName: 'Kavitha', requestReason: 'Visa', requestStatus: 'COMPLETED', source: G.REFERENCE_LETTER_SOURCE.TEACHER_SELF, letterType: 'REFERENCE' })]);
  put('APS_SPECIAL_CLASSES_LIVE', [['Title', 'Special Class ID', 'Audience', 'Mode', 'Registration Link', 'Status'],
    ['Tamil grammar camp', 'SC-2026-010', 'Students Only', 'Zoom Meeting', 'https://ok.example/x', 'Active'],
    ['Parents meet', 'SC-2026-011', 'All', 'Zoom Meeting', 'https://ok.example/y', 'Active']]);
  put(G.ZH_LOG_SHEET_, [G.ZH_LOG_HEADER_, G.ZH_LOG_HEADER_.map((h: string, i: number) => (i === 0 ? 'LOG-1' : i === 3 ? 'admin@aps.org' : i === 4 ? 'UPDATE' : 'v' + i))]);
  const { READS2 } = await import('../src/api/endpoints/reads');
  const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses')); P.getMaxRows = P.getMaxRows || function (this: any) { return Math.max(1000, this.data.length); }; // the mock lacks getMaxRows (real sheets have it)
  const reg = (await import('../src/server')).buildRegistry();
  G.getGoogleProfileName_ = () => null; G.apsDashboardUrl_ = () => 'https://www.avvaiyarpadasalai.org'; // same as the Azure runtime
  const viewers: [string, string][] = [['admin@aps.org', 'admin'], ['hm@aps.org', 'headmaster'], ['bod@aps.org', 'vcfo_amchsts_bod'], [F.vpEmail, 'teacher'],
    ['kavitha_aps8130@avvaiyarpadasalai.org', 'teacher'], ['sa0_aps6650@avvaiyarpadasalai.org', 'student']];
  const problems: string[] = []; let same = 0, refusals = 0, answers = 0;
  const { restFromMock } = await import('./jobsMock'); const googleFetch = restFromMock(G).fetchApi; // v0.35.0: Classroom reads answered by the same mock services
  for (const name of Object.values(READS2).flat()) for (const [email, role] of viewers) {
    const ctx = testContext({ cfg }); ctx.data = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) }); ctx.live = liveFromMock(F); ctx.googleFetch = googleFetch;
    const token = await ctx.sessions.create({ email, role });
    let gas: any; try { gas = J(G[name](F.tok(email, role))); } catch (e) { gas = { err: (e as Error).message }; }
    if (gas === undefined) gas = null;
    const az: any = await reg.call(ctx, name, [token]);
    const a = 'ok' in az ? (az.ok === undefined ? null : az.ok) : { err: az.err };
    // mailReady: Code.gs checks its mail credentials; they never leave Apps Script and Azure sends no email yet → false.
    if (gas && typeof gas === 'object' && 'mailReady' in gas && a && typeof a === 'object') { assert.equal(a.mailReady, false, name + ': no email on Azure'); a.mailReady = gas.mailReady; }
    if (name === 'getCacheSheetUrl' && gas === 'u' && typeof a === 'string' && /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[^/]+\/edit$/.test(a)) gas = a; // the mock's getUrl() is the literal 'u'
    // v0.35.0: the Examination previews give a random batch label (EXB<time>_<4 random>) that the page sends back with Publish for the audit
    // (examSafeBatchId_ only checks its format) — random on both sides, so compared by format
    for (const x of [a, gas]) if (x && typeof x === 'object' && typeof x.batchId === 'string' && /^EXB\d{14}_[A-Z0-9]{4}$/.test(x.batchId)) x.batchId = 'EXB_random';
    const d = diffs(a, gas);
    if (d.length) problems.push(role + ' ' + name + ': ' + d.slice(0, 3).join(' | '));
    else { same++; if (gas && gas.err) refusals++; else answers++; }
  }
  assert.deepEqual(problems, [], problems.length + ' differences:\n' + problems.slice(0, 40).join('\n'));
  { // v0.35.0: the Classroom-reading screens really answered from Classroom (REST through the service account), not by refusing
    const m = restFromMock(G); const ctx = testContext({ cfg }); ctx.data = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) }); ctx.live = liveFromMock(F); ctx.googleFetch = m.fetchApi;
    const r: any = await reg.call(ctx, 'getExaminationCourseOptions', [await ctx.sessions.create({ email: 'admin@aps.org', role: 'admin' })]);
    assert.ok(r.ok && JSON.stringify(r.ok).length > 50, 'exam course options for Admin: ' + JSON.stringify(r).slice(0, 200));
    assert.ok(m.calls.some((c) => /classroom\.googleapis\.com\/v1\/courses/.test(c.url)), 'Classroom read over REST');
    const t: any = await reg.call(ctx, 'getExaminationCourseOptions', [await ctx.sessions.create({ email: 'sa0_aps6650@avvaiyarpadasalai.org', role: 'student' })]);
    assert.ok(t.err, 'a student is refused, as in Code.gs');
  }
  // the seeded parts really came back through Azure (other spreadsheets opened read-only by ID)
  const one = async (name: string, email: string, role: string) => { const ctx = testContext({ cfg }); ctx.data = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) }); ctx.live = liveFromMock(F); return (await reg.call(ctx, name, [await ctx.sessions.create({ email, role })]) as any).ok; };
  assert.equal((await one('getMyReferenceLetterRequests', kav, 'teacher')).length, 2, 'reference letters');
  assert.ok((await one('getReferenceLetterRequestsForApprover', 'admin@aps.org', 'admin')).length >= 2, 'approver queue');
  assert.ok(JSON.stringify(await one('getSpecialClassesAdmin', 'admin@aps.org', 'admin')).includes('SC-2026-010'), 'special classes (own spreadsheet)');
  assert.ok(JSON.stringify(await one('getSpecialClasses', 'sa0_aps6650@avvaiyarpadasalai.org', 'student')).includes('Tamil grammar camp'), 'special classes for a student');
  assert.equal((await one('getZohoSyncHistory', 'admin@aps.org', 'admin'))[0]['Log ID'], 'LOG-1', 'Zoho sync log (own spreadsheet)');
  assert.ok(answers > 100 && refusals > 20, JSON.stringify({ same, answers, refusals }));
});

test('Phase 3: realtime poll (getRealtimeStatusSnapshot) matches Code.gs for every role — online, last login, class status, live flags', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F); seedLive(F);
  const ids = J(G.readAllCoursesFromCache_()).map((c: any) => String(c.id)), iso = new Date().toISOString();
  const sp = G.PropertiesService.getScriptProperties();
  sp.setProperty(G.LIVE_PROP_KEY, JSON.stringify({ [ids[0]]: { live: true, updatedAt: iso, updatedBy: 'admin@aps.org' } }));
  sp.setProperty(G.TEACHER_NOT_IN_CLASS_PROP_KEY, JSON.stringify({ [ids[1]]: { flagged: true, updatedAt: iso } }));
  sp.setProperty(G.NEEDS_TECH_SUPPORT_PROP_KEY, JSON.stringify({ [ids[2]]: { flagged: true, updatedAt: iso } }));
  G.chatVersion_ = () => ''; // chat is not on Azure: constant version (runtime) — same on both sides
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT' });
  const reg = (await import('../src/server')).buildRegistry();
  const viewers: [string, string][] = [['admin@aps.org', 'admin'], ['hm@aps.org', 'headmaster'], ['bod@aps.org', 'vcfo_amchsts_bod'], [F.vpEmail, 'teacher'],
    ['kavitha_aps8130@avvaiyarpadasalai.org', 'teacher'], ['sa0_aps6650@avvaiyarpadasalai.org', 'student'], ['someone@namaps.org', 'authorized']];
  const seen = { presence: 0, lastLogin: 0, classStatusManual: 0, live: 0, teacherNotInClass: 0, needsTechSupport: 0 };
  for (const [email, role] of viewers) {
    const ctx = testContext({ cfg }); ctx.data = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) }); ctx.live = liveFromMock(F);
    G.CacheService.getScriptCache().remove(G.APS_RT_RECENT_KEY_);
    let gas: any; try { gas = J(G.getRealtimeStatusSnapshot(F.tok(email, role))); } catch (e) { gas = { err: (e as Error).message }; }
    const az: any = await reg.call(ctx, 'getRealtimeStatusSnapshot', [await ctx.sessions.create({ email, role })]);
    if (gas.err) { assert.deepEqual(az, { err: gas.err }, role + ': same refusal'); continue; }
    const a = az.ok; delete a.serverTime; delete gas.serverTime;
    const d = diffs(a, gas);
    assert.deepEqual(d, [], role + ' differences:\n' + d.slice(0, 15).join('\n'));
    for (const k of Object.keys(seen) as (keyof typeof seen)[]) if (a[k] && Object.keys(a[k]).length) seen[k]++;
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, 'realtime part had data: ' + k);
});

test('Phase 3: every Script / User Property the copied Code.gs code read in these tests is classified (live, Azure setting or never sent)', async () => {
  const { PROPERTY_READS } = await import('../src/gas/runtime');
  assert.ok(PROPERTY_READS.size > 50, 'property reads were recorded: ' + PROPERTY_READS.size);
  const loose: string[] = [];
  for (const tagged of PROPERTY_READS) {
    const k = tagged.slice(2);
    if (k === '*') { loose.push(tagged + ' (getProperties: list the keys it needs instead)'); continue; }
    const known = LIVE_KEYS.includes(k) || LIVE_PREFIXES.some((p) => k.startsWith(p)) || AZURE_SETTING_KEYS.includes(k) || NEVER_KEYS.includes(k) || NEVER_RE.test(k);
    if (!known) loose.push(tagged);
  }
  assert.deepEqual(loose, [], 'add these to src/live/allowlist.ts AND AzureBridge.gs (or to the never lists)');
});

test('Database pilot (v0.11.0): Special Classes served from the Azure SQL read copy give the SAME answer as Code.gs (Admin, student); Google Sheets not read for them', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F); seedAttendance(F);
  const put = (name: string, rows: unknown[][]) => { const sh = F.env.wb.getSheetByName(name) || F.env.wb.insertSheet(name); sh.maxCols = Math.max(sh.maxCols || 26, rows[0].length); sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows); };
  put('APS_SPECIAL_CLASSES_LIVE', [['Title', 'Special Class ID', 'Audience', 'Mode', 'Registration Link', 'Status'],
    ['Tamil grammar camp', 'SC-2026-010', 'Students Only', 'Zoom Meeting', 'https://ok.example/x', 'Active'],
    ['Parents meet', 'SC-2026-011', 'All', 'Zoom Meeting', 'https://ok.example/y', 'Active'],
    ['Old camp', 'SC-2025-001', 'All', 'Zoom Meeting', 'https://ok.example/z', 'Inactive']]);
  const { SC_ENROLLMENTS_SHEET, startDatabase } = await import('../src/db/start');
  assert.equal(SC_ENROLLMENTS_SHEET, G.SC_ENR_SHEET_, 'same enrollments sheet name as Code.gs');
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT' });
  const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses')); P.getMaxRows = P.getMaxRows || function (this: any) { return Math.max(1000, this.data.length); };
  const { MemorySheetStore } = await import('../src/db/sheetStore');
  const { DbBackedDataSource } = await import('../src/db/dbData');
  const innerData = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) });
  const scBook = 'id:' + G.scSpreadsheetId_(); let scReads = 0; const orig = innerData.readSheets.bind(innerData);
  (innerData as any).readSheets = async (b: any, n: string[]) => { if (b === scBook) scReads++; return orig(b, n); };
  const store = new MemorySheetStore(); const db = new DbBackedDataSource(innerData, store);
  const ctx = testContext({ cfg }); ctx.data = db; ctx.live = liveFromMock(F);
  const logs: string[] = [];
  const sync = await startDatabase(ctx, store, db, 3_600_000, (m) => logs.push(m));
  assert.ok(sync && sync.last && sync.last.ok, logs.join('\n')); sync!.stop();
  assert.equal(db.book, scBook); assert.match(logs.join('\n'), /Special Classes copied to Azure SQL — APS_SPECIAL_CLASSES_LIVE 4 rows/);
  const readsAfterCopy = scReads;
  const reg = (await import('../src/server')).buildRegistry();
  G.getGoogleProfileName_ = () => null; G.apsDashboardUrl_ = () => 'https://www.avvaiyarpadasalai.org';
  for (const [name, email, role] of [['getSpecialClasses', 'admin@aps.org', 'admin'], ['getSpecialClassesAdmin', 'admin@aps.org', 'admin'], ['getSpecialClasses', 'sa0_aps6650@avvaiyarpadasalai.org', 'student']] as [string, string, string][]) {
    let gas: any; try { gas = J(G[name](F.tok(email, role))); } catch (e) { gas = { err: (e as Error).message }; }
    const token = await ctx.sessions.create({ email, role });
    const az: any = await reg.call(ctx, name, [token]);
    const a = 'ok' in az ? az.ok : { err: az.err };
    assert.deepEqual(diffs(a, gas), [], role + ' ' + name);
    assert.ok(!gas.err, name + ' answered: ' + JSON.stringify(gas).slice(0, 120));
  }
  assert.equal(scReads, readsAfterCopy, 'no Google Sheets read for Special Classes after the copy');
  assert.ok(db.served >= 3, 'served from the database: ' + db.served);
});
test('Database stage 3 (v0.13.0): SC_OWNER=azure — saveSpecialClass / setSpecialClassActive run on Azure against Azure SQL and give the SAME answer as Code.gs; Google never written; versions + conflicts; reverse bridge', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F); seedAttendance(F);
  const put = (name: string, rows: unknown[][]) => { const sh = F.env.wb.getSheetByName(name) || F.env.wb.insertSheet(name); sh.maxCols = Math.max(sh.maxCols || 26, rows[0].length); sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows); };
  put('APS_SPECIAL_CLASSES_LIVE', [['Title', 'Special Class ID', 'Audience', 'Mode', 'Registration Link', 'Status'],
    ['Tamil grammar camp', 'SC-2026-010', 'Students Only', 'Zoom Meeting', 'https://ok.example/x', 'Active']]);
  const { startDatabase, SC_AUDIT_SHEET } = await import('../src/db/start');
  assert.equal(SC_AUDIT_SHEET, G.SC_AUDIT_SHEET_, 'same audit sheet name as Code.gs');
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT',
    scOwner: 'azure', appsScriptBridgeSecret: 'k'.repeat(64) });
  const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses')); P.getMaxRows = P.getMaxRows || function (this: any) { return Math.max(1000, this.data.length); };
  const { MemorySheetStore } = await import('../src/db/sheetStore');
  const { DbBackedDataSource } = await import('../src/db/dbData');
  const googleSheets = sheetsFromMock(F); const googleBefore = JSON.stringify(googleSheets);
  const innerData = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: googleSheets });
  const store = new MemorySheetStore(); const db = new DbBackedDataSource(innerData, store);
  const ctx = testContext({ cfg }); ctx.data = db; ctx.live = liveFromMock(F);
  const logs: string[] = [];
  const sync = await startDatabase(ctx, store, db, 3_600_000, (m) => logs.push(m)); sync && sync.stop();
  assert.ok(db.ownedReady, logs.join('\n')); assert.match(logs.join('\n'), /imported into Azure SQL and now OWNED there/);
  assert.deepEqual(Array.from(db.names), ['APS_SPECIAL_CLASSES_ENROLLMENTS'], 'the read copy keeps only the enrollments');
  const reg = (await import('../src/server')).buildRegistry();
  G.getGoogleProfileName_ = () => null; G.apsDashboardUrl_ = () => 'https://www.avvaiyarpadasalai.org';
  const admin = 'admin@aps.org';
  const strip = (o: any) => JSON.parse(JSON.stringify(o, (k, v) => (/^(updatedAt|createdAt|updatedDate|createdDate)$/.test(k) ? undefined : v)));
  const both = async (name: string, args: unknown[], email = admin, role = 'admin') => {
    let gas: any; try { gas = J(G[name](F.tok(email, role), ...J(args))); } catch (e) { gas = { err: (e as Error).message }; }
    const az: any = await reg.call(ctx, name, [await ctx.sessions.create({ email, role }), ...J(args)]);
    return { gas, az: 'ok' in az ? az.ok : { err: az.err } };
  };
  const data = { title: 'Kolam workshop', description: 'Saturday art', audience: 'ALL', mode: 'ZOOM', status: 'ACTIVE', link: 'https://ok.example/k', order: '3' };
  let r = await both('saveSpecialClass', [data]);
  assert.ok(!r.gas.err && !r.az.err, JSON.stringify(r).slice(0, 300));
  assert.equal(r.az.savedId, r.gas.savedId); assert.equal(r.az.action, 'CREATE_SPECIAL_CLASS');
  assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'create: same answer');
  r = await both('saveSpecialClass', [{ ...data, id: r.gas.savedId, title: 'Kolam workshop (Dec)', status: 'INACTIVE' }]);
  assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'edit: same answer');
  r = await both('setSpecialClassActive', ['SC-2026-010', false]);
  assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'deactivate: same answer');
  r = await both('saveSpecialClass', [{ ...data, title: '' }]);
  assert.equal(r.az.err, r.gas.err, 'validation message identical'); assert.match(String(r.az.err), /Title is required/);
  r = await both('saveSpecialClass', [data], 'bod@amchats.org', 'bod');
  assert.ok(r.az.err && r.gas.err, 'read-only role refused on both'); assert.equal(r.az.err, r.gas.err);
  const owned = await db.readOwned();
  assert.equal(owned['APS_SPECIAL_CLASSES_LIVE']!.version, 4, 'import + 3 saves');
  const audit = owned['APS_SPECIAL_CLASSES_AUDIT']!.values;
  assert.deepEqual(audit[0], J(G.SC_AUDIT_HEADER_)); assert.deepEqual(audit.slice(1).map((x) => x[1]), ['CREATE_SPECIAL_CLASS', 'UPDATE_SPECIAL_CLASS', 'DEACTIVATE_SPECIAL_CLASS', 'DEACTIVATE_SPECIAL_CLASS']);
  assert.ok(audit.slice(1).every((x) => x[4] === admin && x[5] === 'admin'), 'audited as the signed-in Admin');
  assert.equal(JSON.stringify(googleSheets), googleBefore, 'Google Sheets never written by Azure');
  const shown: any = await reg.call(ctx, 'getSpecialClassesAdmin', [await ctx.sessions.create({ email: admin, role: 'admin' })]);
  assert.ok(JSON.stringify(shown.ok).includes('Kolam workshop (Dec)'), 'reads come from the owned store');
  // conflict: someone else stored a newer version between the read and the write
  const { runOwnedSave, SC_CONFLICT_MSG } = await import('../src/db/scOwner');
  const realRead = db.readOwned.bind(db);
  (db as any).readOwned = async () => { const x = await realRead(); await store.putOwned(db.book, 'APS_SPECIAL_CLASSES_LIVE', x['APS_SPECIAL_CLASSES_LIVE']!.values, 'America/New_York', x['APS_SPECIAL_CLASSES_LIVE']!.version, 'other'); return x; };
  await assert.rejects(runOwnedSave(ctx, { email: admin, role: 'admin' }, await ctx.sessions.create({ email: admin, role: 'admin' }), 'setSpecialClassActive', ['SC-2026-010', true]), (e: Error) => e.message === SC_CONFLICT_MSG);
  (db as any).readOwned = realRead;

  // reverse bridge (Apps Script → Azure)
  const { handleReverse, NonceBook, signReverse } = await import('../src/api/bridge');
  const { decodeGrid } = await import('../src/db/sheetStore');
  const crypto = await import('crypto');
  const nonces = new NonceBook(); const sec = 'k'.repeat(64);
  const mk = (p: any, secret = sec, ts = String(Date.now())) => { const ps = JSON.stringify(p), nonce = crypto.randomUUID(); return { gas: 1, p: ps, ts, nonce, sig: signReverse(secret, ts, nonce, ps) }; };
  let a = await handleReverse(ctx, nonces, mk({ action: 'scGrid', v: 1 }));
  assert.equal(a.status, 200); const grid = decodeGrid((a.body.result as any).grid);
  assert.ok(JSON.stringify(grid).includes('Kolam workshop (Dec)')); assert.equal((a.body.result as any).version, 5);
  const { isApsEmailAllowed } = await import('../src/lib/email');
  const apsAdmin = 'scadmin@avvaiyarpadasalai.org';
  ctx.cfg = { ...cfg, adminEmails: cfg.adminEmails.concat([apsAdmin]) }; // Azure resolves the role from ITS lists
  assert.ok(isApsEmailAllowed(apsAdmin, cfg.allowedDomains));
  const body = mk({ action: 'call', v: 1, fn: 'setSpecialClassActive', args: ['SC-2026-010', true], email: apsAdmin });
  a = await handleReverse(ctx, nonces, body);
  assert.equal(a.body.ok, true, JSON.stringify(a.body)); assert.ok((a.body.result as any).value, 'Code.gs answer returned');
  assert.equal((await handleReverse(ctx, nonces, body)).body.code, 'REPLAY');
  assert.equal((await handleReverse(ctx, nonces, mk({ action: 'scGrid', v: 1 }, 'x'.repeat(64)))).body.code, 'BAD_SIGNATURE');
  assert.equal((await handleReverse(ctx, nonces, mk({ action: 'scGrid', v: 1 }, sec, String(Date.now() - 6 * 60_000)))).body.code, 'EXPIRED');
  assert.equal((await handleReverse(ctx, nonces, mk({ action: 'call', v: 1, fn: 'saveZohoSyncSchedule', args: [], email: admin }))).body.code, 'BAD_REQUEST', 'only the two owned saves (v0.28.0: saveAccessControl is an owned-table save now, refused NOT_OWNER unless TABLES_OWNER has it)');
  assert.equal((await handleReverse(ctx, nonces, mk({ action: 'call', v: 1, fn: 'saveSpecialClass', args: [data], email: 'x@evil.example' }))).body.code, 'BAD_REQUEST', 'non-APS e-mail refused');
  // an Azure→Apps Script signature can never be replayed to Azure (different signed text)
  const ps = JSON.stringify({ action: 'scGrid', v: 1 }), ts = String(Date.now()), nonce = crypto.randomUUID();
  const fwd = crypto.createHmac('sha256', sec).update(ts + '.' + nonce + '.' + ps).digest('hex');
  assert.equal((await handleReverse(ctx, nonces, { gas: 1, p: ps, ts, nonce, sig: fwd })).body.code, 'BAD_SIGNATURE');
  // a teacher (role from Azure's own rules, not the request) is refused with the Code.gs message
  const t = await handleReverse(ctx, nonces, mk({ action: 'call', v: 1, fn: 'saveSpecialClass', args: [data], email: 'sa0_aps6650@avvaiyarpadasalai.org' }));
  assert.ok((t.body.result as any).error, 'not an Admin → refused: ' + JSON.stringify(t.body));
  ctx.cfg = { ...cfg, scOwner: 'apps-script' };
  assert.equal((await handleReverse(ctx, nonces, mk({ action: 'scGrid', v: 1 }))).body.code, 'NOT_OWNER');
});

test('Phase 3 step 4 (v0.16.0): CHAT_OWNER=azure — posts stored in Azure SQL carry the SAME name / class name / role as Code.gs; the list has the same shape; the sheet is copied once; reverse bridge chatList / postChatMessage', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F); seedAttendance(F);
  const C = await import('../src/db/chatOwner');
  assert.equal(C.CHAT_SHEET_NAME, G.CHAT_SHEET_NAME); assert.equal(C.CHAT_MAX_MESSAGE_LENGTH, G.CHAT_MAX_MESSAGE_LENGTH);
  assert.equal(C.CHAT_HISTORY_LIMIT, G.CHAT_HISTORY_LIMIT); assert.equal(C.CHAT_RETENTION_DAYS, G.CHAT_RETENTION_DAYS);
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT',
    chatOwner: 'azure', appsScriptBridgeSecret: 'k'.repeat(64) });
  const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses')); P.getMaxRows = P.getMaxRows || function (this: any) { return Math.max(1000, this.data.length); };
  P.deleteRows = P.deleteRows || function (this: any, start: number, n: number) { this.data.splice(start - 1, n); return this; }; // Code.gs prunes old chat rows
  // an old message (11 days) and a recent one already in the sheet → only the recent one is copied
  G.getOrCreateChatSheet_().appendRow([new Date(Date.now() - 11 * 86400000).toISOString(), 'old@aps.org', 'admin', 'Admin · old', 'too old', '']);
  G.getOrCreateChatSheet_().appendRow([new Date(Date.now() - 3600000).toISOString(), 'admin@aps.org', 'admin', 'Admin · admin', 'வணக்கம் from the sheet', '']);
  const { MemoryChatStore } = await import('../src/db/chatStore');
  const store = new MemoryChatStore();
  const ctx = testContext({ cfg }); ctx.data = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) }); ctx.live = liveFromMock(F);
  let told = 0; const logs: string[] = [];
  ctx.chat = new C.ChatOwner(store, async () => { told++; }, Date.now, (m) => logs.push(m));
  assert.equal(await ctx.chat.start(() => C.readChatSheet(ctx), 3_600_000), true); ctx.chat.stop();
  assert.match(logs.join('\n'), /OWNED by Azure SQL .* 1 message\(s\) of the last 10 days copied/);
  const reg = (await import('../src/server')).buildRegistry();
  G.getGoogleProfileName_ = () => null;
  const v0 = ctx.chat.version();
  // the same post through Code.gs (sheet) and through Azure (owned) → identical fields except the time
  for (const [email, role] of [['admin@aps.org', 'admin'], ['sa0_aps6650@avvaiyarpadasalai.org', 'student']] as [string, string][]) {
    const text = '  Class at 6:30 today — ' + role + '  ';
    const gas = J(G.postChatMessage(F.tok(email, role), text));
    const az: any = await reg.call(ctx, 'postChatMessage', [await ctx.sessions.create({ email, role }), text]);
    assert.ok(az.ok, JSON.stringify(az));
    const strip = (m: any) => ({ email: m.email, role: m.role, name: m.name, message: m.message, className: m.className });
    assert.deepEqual(strip(az.ok[az.ok.length - 1]), strip(gas[gas.length - 1]), role + ': same name / class / trimmed message');
    assert.deepEqual(Object.keys(az.ok[0]).sort(), Object.keys(gas[0]).sort(), 'same fields');
  }
  assert.notEqual(ctx.chat.version(), v0, 'version changed → open pages reload the chat'); assert.equal(told, 2, 'Apps Script told after each post');
  const shown: any = await reg.call(ctx, 'getChatMessages', [await ctx.sessions.create({ email: 'admin@aps.org', role: 'admin' })]);
  assert.deepEqual(shown.ok.map((m: any) => m.message), ['வணக்கம் from the sheet', 'Class at 6:30 today — admin', 'Class at 6:30 today — student']);
  // same refusals as Code.gs
  const tk = await ctx.sessions.create({ email: 'admin@aps.org', role: 'admin' });
  assert.equal(((await reg.call(ctx, 'postChatMessage', [tk, '   '])) as any).err, 'Message is empty.');
  const long: any = await reg.call(ctx, 'postChatMessage', [tk, 'x'.repeat(2500)]); assert.equal(long.ok[long.ok.length - 1].message.length, 2000);
  // the realtime snapshot carries Azure's chat version (Code.gs reads chatVersion_)
  const snap: any = await reg.call(ctx, 'getRealtimeStatusSnapshot', [tk]);
  assert.ok(snap.ok, JSON.stringify(snap).slice(0, 200)); assert.equal(snap.ok.chatVersion, ctx.chat.version());
  // reverse bridge
  const { handleReverse, NonceBook, signReverse } = await import('../src/api/bridge');
  const crypto = await import('crypto'); const nonces = new NonceBook(); const sec = 'k'.repeat(64);
  const mk = (p: any) => { const ps = JSON.stringify(p), ts = String(Date.now()), nonce = crypto.randomUUID(); return { gas: 1, p: ps, ts, nonce, sig: signReverse(sec, ts, nonce, ps) }; };
  const apsAdmin = 'chatadmin@avvaiyarpadasalai.org'; ctx.cfg = { ...cfg, adminEmails: cfg.adminEmails.concat([apsAdmin]) };
  const r1 = await handleReverse(ctx, nonces, mk({ action: 'chatList', v: 1, email: apsAdmin }));
  assert.equal((r1.body.result as any).value.length, 4);
  const r2 = await handleReverse(ctx, nonces, mk({ action: 'call', v: 1, fn: 'postChatMessage', args: ['from Apps Script'], email: apsAdmin }));
  const posted = (r2.body.result as any).value; assert.equal(posted[posted.length - 1].message, 'from Apps Script'); assert.equal(posted[posted.length - 1].name, 'Admin · chatadmin');
  assert.equal((await handleReverse(ctx, nonces, mk({ action: 'chatList', v: 1, email: 'x@evil.example' }))).body.code, 'BAD_REQUEST');
  ctx.cfg = { ...cfg, chatOwner: 'apps-script' };
  assert.equal((await handleReverse(ctx, nonces, mk({ action: 'chatList', v: 1, email: apsAdmin }))).body.code, 'NOT_OWNER');
  ctx.cfg = { ...cfg }; // still owner for Special Classes? no — SC unaffected:
  assert.equal((await handleReverse(ctx, nonces, mk({ action: 'scGrid', v: 1 }))).body.code, 'NOT_OWNER', 'Special Classes ownership is separate');
});

test('Phase 5 step 1 (v0.18.0): with DB_READS, screens answered from the Azure SQL copy of the spreadsheets are IDENTICAL to Google Sheets (Directory, Classes); a save sends reads back to Google until a fresh copy is made', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F); seedLive(F);
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT',
    dbCopyBooks: ['main', 'attendance'], dbReadBooks: ['main', 'attendance'], dbCopyExclude: '^__' });
  const { MemorySheetStore } = await import('../src/db/sheetStore');
  const { DbBackedDataSource } = await import('../src/db/dbData');
  const { startCopies } = await import('../src/db/start');
  const reg = (await import('../src/server')).buildRegistry();
  const plain = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) });
  const inner = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) });
  let googleReads = 0; const orig = inner.readSheets.bind(inner);
  (inner as any).readSheets = async (b: any, n: string[]) => { if (n.length && (b === 'main' || b === 'attendance')) googleReads++; return orig(b, n); }; // the copied books only
  const store = new MemorySheetStore(); const db = new DbBackedDataSource(inner, store);
  const ctxDb = testContext({ cfg }); ctxDb.data = db; ctxDb.live = liveFromMock(F);
  const ctxPlain = testContext({ cfg }); ctxPlain.data = plain; ctxPlain.live = liveFromMock(F);
  const logs: string[] = [];
  const syncs = await startCopies(ctxDb, store, db, 3_600_000, (m) => logs.push(m)); syncs.forEach((s) => s.stop());
  assert.equal(syncs.length, 2); assert.ok(syncs.every((s) => s.last && s.last.ok), logs.join('\n'));
  assert.match(logs.join('\n'), /Spreadsheet "main" copied to Azure SQL — \d+ sheets, \d+ rows; checked identical/);
  const report = await store.syncReport!('2000-01-01');
  assert.ok(report.length >= 10 && report.every((r) => r.copies === 1 && r.mismatches === 0), 'every tab checked once, no mismatch');
  for (const [name, email, role] of [['getDirectoryIndex', 'admin@aps.org', 'admin'], ['getDirectoryIndex', 'kavitha_aps8130@avvaiyarpadasalai.org', 'teacher'], ['getDashboardData', 'admin@aps.org', 'admin'], ['getDashboardData', 'sa0_aps6650@avvaiyarpadasalai.org', 'student']] as [string, string, string][]) {
    const before = googleReads;
    const a: any = await reg.call(ctxDb, name, [await ctxDb.sessions.create({ email, role })]);
    const b: any = await reg.call(ctxPlain, name, [await ctxPlain.sessions.create({ email, role })]);
    assert.ok(a.ok && b.ok, name + ': ' + JSON.stringify(a).slice(0, 150));
    const strip = (x: any) => JSON.parse(JSON.stringify(x, (k, v) => (/^(builtAt|generatedAt|serverNow|asOf)$/.test(k) ? undefined : v)));
    assert.deepEqual(diffs(strip(a.ok), strip(b.ok)), [], role + ' ' + name + ': copy = Google');
    assert.equal(googleReads, before, name + ': no Google Sheets read — answered from the copy');
  }
  // a save → reads go to Google until a copy that started after the save has finished
  db.invalidate();
  const t0 = googleReads; await reg.call(ctxDb, 'getDirectoryIndex', [await ctxDb.sessions.create({ email: 'admin@aps.org', role: 'admin' })]);
  assert.ok(googleReads > t0, 'dirty → Google');
  await new Promise((r) => setTimeout(r, 30)); await Promise.all(syncs.map((s) => s.runOnce()));
  const t1 = googleReads; await reg.call(ctxDb, 'getDirectoryIndex', [await ctxDb.sessions.create({ email: 'admin@aps.org', role: 'admin' })]);
  assert.equal(googleReads, t1, 'fresh copy → from the copy again');
  // DB_READS off for a book → always Google, but still copied and checked
  db.copies.get('main')!.reads = false;
  const t2 = googleReads; await reg.call(ctxDb, 'getDirectoryIndex', [await ctxDb.sessions.create({ email: 'admin@aps.org', role: 'admin' })]); assert.ok(googleReads > t2);
});

test('v0.27.0 tables owned by Azure SQL (TABLES_OWNER=all): the Code.gs saves run on Azure with the SAME answers and the SAME resulting sheets as Code.gs; Google untouched; mirrored Sheet == Azure SQL; fallback + reverse bridge', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F); seedAttendance(F);
  const put = (name: string, rows: unknown[][]) => { const sh = F.env.wb.getSheetByName(name) || F.env.wb.insertSheet(name); sh.maxCols = Math.max(sh.maxCols || 26, rows[0].length); sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows); };
  put(G.USER_ROLE_SHEET_NAME, [['Email', 'Role', 'Active', 'Updated At', 'Updated By'], ['old_aps1@avvaiyarpadasalai.org', 'teacher', true, '2026-11-01T00:00:00.000Z', 'admin@aps.org']]);
  put(G.ATTENDANCE_MEET_LINK_MAP_SHEET_NAME, [['Course ID', 'Course Name', 'Meet Code', 'Updated At', 'Updated By', 'Source', 'Join Link']]);
  const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses'));
  P.getMaxRows = P.getMaxRows || function (this: any) { return Math.max(1000, this.data.length); };
  P.deleteRows = P.deleteRows || function (this: any, r: number, n: number) { this.data.splice(r - 1, n); return this; };
  P.deleteRow = P.deleteRow || function (this: any, r: number) { this.data.splice(r - 1, 1); return this; };
  const R = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses').getRange(1, 1, 1, 1)); R.getValue = R.getValue || function (this: any) { return this.getValues()[0][0]; };
  const list = (k: string) => J(G.getConfigList_(k, []));
  const superadmin = list('SUPERADMIN_EMAILS')[0] || 'super@aps.org';
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS').length ? list('SUPERADMIN_EMAILS') : [superadmin], adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT',
    tablesOwned: ['userRoles', 'userCountry', 'availability', 'meetLinks'], appsScriptBridgeSecret: 'k'.repeat(64) });
  if (!list('SUPERADMIN_EMAILS').length) G.SUPERADMIN_EMAILS = [superadmin];
  const { MemorySheetStore } = await import('../src/db/sheetStore');
  const { DbBackedDataSource } = await import('../src/db/dbData');
  const { TablesOwner, sameGrid, TABLES } = await import('../src/db/tablesOwner');
  const { FakeSheets } = await import('./tablesFake');
  const googleSheets = sheetsFromMock(F); const googleBefore = JSON.stringify(googleSheets);
  const innerData = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: googleSheets });
  const store = new MemorySheetStore(); const db = new DbBackedDataSource(innerData, store);
  const fake = new FakeSheets();
  for (const t of TABLES) for (const s of t.sheets) { const sh = F.env.wb.getSheetByName(s.name); if (sh) fake.seed(s.name, J(sh.data)); }
  const owner = new TablesOwner(store, fake, cfg.tablesOwned, Date.now, () => undefined);
  db.tables = owner;
  const ctx = testContext({ cfg }); ctx.data = db; ctx.live = liveFromMock(F); ctx.tables = owner;
  await owner.start((b, n) => innerData.readSheets(b, n), 3_600_000); owner.stop();
  assert.deepEqual(Array.from(owner.ready).sort(), ['availability', 'meetLinks', 'userCountry', 'userRoles']);
  await owner.check();
  const reg = (await import('../src/server')).buildRegistry();
  G.getGoogleProfileName_ = () => null;
  const strip = (o: any) => JSON.parse(JSON.stringify(o, (k, v) => (/^(updatedAt|generatedAt|createdAt)$/.test(k) ? undefined : v)));
  const both = async (name: string, args: unknown[], email: string, role: string) => {
    let gas: any; try { gas = J(G[name](F.tok(email, role), ...J(args))); } catch (e) { gas = { err: (e as Error).message }; }
    const az: any = await reg.call(ctx, name, [await ctx.sessions.create({ email, role }), ...J(args)]);
    return { gas, az: 'ok' in az ? az.ok : { err: az.err } };
  };
  /** The sheet as Code.gs left it in Apps Script vs Azure SQL — time stamp columns blanked (the two runs are a moment apart). */
  const sameSheet = (name: string, stampCols: number[]) => {
    const blank = (g: unknown[][]) => g.map((r, i) => (i === 0 ? r : (r || []).map((v, j) => (stampCols.includes(j) ? '' : v))));
    const gas = blank(J(F.env.wb.getSheetByName(name).data)), az = blank(owner.gridOf(name === G.ATTENDANCE_MEET_LINK_MAP_SHEET_NAME ? 'attendance' : 'main', name)!.values);
    assert.ok(sameGrid(az, gas), name + ' differs:\nazure ' + JSON.stringify(az).slice(0, 600) + '\ngas   ' + JSON.stringify(gas).slice(0, 600));
  };
  // ---- User Roles (Super Admin) ----
  let r = await both('saveDashboardUserRole', ['new_aps2@avvaiyarpadasalai.org', 'teacher', true], superadmin, 'superadmin');
  assert.ok(!r.gas.err && !r.az.err, JSON.stringify(r).slice(0, 300));
  assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'save role: same answer');
  sameSheet(G.USER_ROLE_SHEET_NAME, [3]);
  assert.equal((await db.readConfiguredUserRoles())['new_aps2@avvaiyarpadasalai.org'], 'teacher', 'sign-in roles come from Azure SQL at once');
  r = await both('saveDashboardUserRole', ['bad-email', 'teacher', true], superadmin, 'superadmin');
  assert.equal(r.az.err, r.gas.err, 'validation message identical'); assert.match(String(r.az.err), /valid APS email/);
  r = await both('saveDashboardUserRole', ['x_aps3@avvaiyarpadasalai.org', 'teacher', true], 'admin@aps.org', 'admin');
  assert.ok(r.az.err && r.az.err === r.gas.err, 'only Super Admin: ' + JSON.stringify(r));
  r = await both('deleteDashboardUserRole', ['old_aps1@avvaiyarpadasalai.org'], superadmin, 'superadmin');
  assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'delete role: same answer');
  sameSheet(G.USER_ROLE_SHEET_NAME, [3]);
  // ---- Country (own default; Admin; browser detection) ----
  const kav = 'kavitha_aps8130@avvaiyarpadasalai.org';
  G.UC_MEMO_ = null;
  r = await both('setMyDefaultCountry', ['CA', 'Canada'], kav, 'teacher');
  assert.ok(!r.az.err, JSON.stringify(r.az)); assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'own country: same answer');
  r = await both('setUserCountryByAdmin', ['sa0_aps6650@avvaiyarpadasalai.org', 'GB', 'United Kingdom'], 'admin@aps.org', 'admin');
  assert.ok(!r.az.err, JSON.stringify(r.az)); assert.deepEqual(diffs(strip(r.az.admin ? { ...r.az, admin: { ...r.az.admin, rows: r.az.admin.rows.map((x: any) => ({ ...x, updatedAt: '' })) } } : r.az), strip(r.gas.admin ? { ...r.gas, admin: { ...r.gas.admin, rows: r.gas.admin.rows.map((x: any) => ({ ...x, updatedAt: '' })) } } : r.gas)), [], 'admin country: same answer');
  await both('recordViewerCountry', ['FR', 'France'], 'teacher_new_aps7@avvaiyarpadasalai.org', 'teacher');
  sameSheet(G.UC_SHEET_, [7, 8]);
  sameSheet(G.UC_AUDIT_SHEET_, [0]);
  // ---- Teacher availability (teacher of the class) ----
  const course = J(G.readAllCoursesFromCache_()).find((c: any) => (c.teachers || []).some((t: any) => t.email === kav));
  r = await both('setTeacherAvailabilityStatus', [course.id, G.AVAILABILITY_STATUS.CONFIRMED, ''], kav, 'teacher');
  assert.equal(r.az.err, r.gas.err, 'school leave this week (seeded): the teacher gets the same Code.gs answer'); if (r.gas.err) assert.match(String(r.az.err), /school leave/); // the seeded leave covers today ±1 day: on a weekend the 'current week' may already be the next one (no refusal on either side)
  r = await both('setTeacherAvailabilityStatus', [course.id, G.AVAILABILITY_STATUS.NOT_AVAILABLE, Object.keys(J(G.AVAILABILITY_ALTERNATIVE_LABELS))[0]], 'admin@aps.org', 'admin');
  assert.ok(!r.az.err, JSON.stringify(r.az)); assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'availability: same answer');
  sameSheet(G.TEACHER_AVAILABILITY_SHEET_NAME, [8]);
  r = await both('setTeacherAvailabilityStatus', [course.id, 'MAYBE', ''], 'admin@aps.org', 'admin');
  assert.equal(r.az.err, r.gas.err, 'unknown status: same message');
  // ---- Meet link mapping (Admin) ----
  r = await both('saveCourseMeetLinkMapping', [course.id, 'https://meet.google.com/abc-defg-hij', course.name], 'admin@aps.org', 'admin');
  assert.ok(!r.az.err, JSON.stringify(r.az)); assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'meet link: same answer');
  sameSheet(G.ATTENDANCE_MEET_LINK_MAP_SHEET_NAME, [3]);
  // ---- Google never written by Azure; the mirrored Sheets == Azure SQL; the realtime entry handed to Apps Script ----
  assert.equal(JSON.stringify(googleSheets), googleBefore, 'Google Sheets never written by Azure directly');
  await owner.flush();
  assert.deepEqual(owner.pending(), []);
  for (const t of TABLES) for (const s of t.sheets) {
    const g = owner.gridOf(t.book, s.name); if (!g) continue;
    assert.ok(sameGrid(fake.sheets.get(s.name)!.grid, g.values), s.name + ': mirrored Sheet == Azure SQL');
  }
  const av = fake.calls.filter((c) => c.sheet === G.TEACHER_AVAILABILITY_SHEET_NAME && c.props);
  assert.ok(av.length && Object.keys(av[0].props!.teacherAvailabilityRealtimeMap).some((k) => k.endsWith('|' + course.id)), 'realtime entry sent to Apps Script');
  // ---- database down → passed to Apps Script (here: no bridge → the usual "not on Azure yet") ----
  store.failNext = true;
  const fb: any = await reg.call(ctx, 'saveDashboardUserRole', [await ctx.sessions.create({ email: superadmin, role: 'superadmin' }), 'z_aps9@avvaiyarpadasalai.org', 'teacher', true]);
  assert.match(String(fb.err), /NOT_ON_AZURE|not on Azure/i, 'fell through to the Apps Script path: ' + JSON.stringify(fb));
  // ---- reverse bridge: a save made on the Apps Script dashboard ----
  const { handleReverse, NonceBook, signReverse } = await import('../src/api/bridge');
  const crypto = await import('crypto');
  const nonces = new NonceBook(); const sec = 'k'.repeat(64);
  const mk = (p: any) => { const ps = JSON.stringify(p), ts = String(Date.now()), nonce = crypto.randomUUID(); return { gas: 1, p: ps, ts, nonce, sig: signReverse(sec, ts, nonce, ps) }; };
  const apsSuper = 'owner_aps1@avvaiyarpadasalai.org';
  ctx.cfg = { ...cfg, superadminEmails: cfg.superadminEmails.concat([apsSuper]) };
  G.SUPERADMIN_EMAILS = J(G.SUPERADMIN_EMAILS).concat([apsSuper]);
  let a = await handleReverse(ctx, nonces, mk({ action: 'call', v: 1, fn: 'saveDashboardUserRole', args: ['rev_aps4@avvaiyarpadasalai.org', 'student', true], email: apsSuper }));
  assert.equal(a.body.ok, true, JSON.stringify(a.body)); assert.ok(!(a.body.result as any).error, JSON.stringify(a.body));
  assert.equal((await db.readConfiguredUserRoles())['rev_aps4@avvaiyarpadasalai.org'], 'student');
  a = await handleReverse(ctx, nonces, mk({ action: 'call', v: 1, fn: 'saveDashboardUserRole', args: ['x_aps5@avvaiyarpadasalai.org', 'teacher', true], email: 'kavitha_aps8130@avvaiyarpadasalai.org' }));
  assert.match(String((a.body.result as any).error), /Super Admin/i, 'Azure decides the role itself — a teacher is refused with the Code.gs message');
  const saved = ctx.tables; ctx.tables = undefined;
  assert.equal((await handleReverse(ctx, nonces, mk({ action: 'call', v: 1, fn: 'saveDashboardUserRole', args: [], email: apsSuper }))).body.code, 'NOT_OWNER', 'not owned on Azure → Apps Script saves it itself');
  ctx.tables = saved;
});

test('v0.28.0 tables owned by Azure SQL (hmVp, accessControl, ctaSelection): the Code.gs saves run on Azure with the SAME answers and resulting sheets as Code.gs; Azure\'s own HM/VP and Access Control reads follow at once', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F); seedAttendance(F);
  const P = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses'));
  P.getMaxRows = P.getMaxRows || function (this: any) { return Math.max(1000, this.data.length); };
  P.clearContents = P.clearContents || function (this: any) { this.data = []; return this; };
  const R = Object.getPrototypeOf(F.env.wb.getSheetByName('Courses').getRange(1, 1, 1, 1)); R.getValue = R.getValue || function (this: any) { return this.getValues()[0][0]; };
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(G.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(G.APS_GRADING_TEAM_EMAILS_),
    scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT',
    tablesOwned: ['hmVp', 'accessControl', 'ctaSelection'], appsScriptBridgeSecret: 'k'.repeat(64) });
  const { MemorySheetStore } = await import('../src/db/sheetStore');
  const { DbBackedDataSource } = await import('../src/db/dbData');
  const { TablesOwner, sameGrid, TABLES } = await import('../src/db/tablesOwner');
  const { FakeSheets } = await import('./tablesFake');
  const googleSheets = sheetsFromMock(F); const googleBefore = JSON.stringify(googleSheets);
  const innerData = new FixtureDataSource({ courses: J(G.readAllCoursesFromCache_()), userRoles: {}, accessOverrides: {}, sheets: googleSheets });
  const store = new MemorySheetStore(); const db = new DbBackedDataSource(innerData, store);
  const fake = new FakeSheets();
  for (const t of TABLES) for (const s of t.sheets) { const sh = F.env.wb.getSheetByName(s.name); if (sh) fake.seed(s.name, J(sh.data)); }
  const owner = new TablesOwner(store, fake, cfg.tablesOwned, Date.now, () => undefined);
  db.tables = owner;
  const ctx = testContext({ cfg }); ctx.data = db; ctx.live = liveFromMock(F); ctx.tables = owner;
  await owner.start((b, n) => innerData.readSheets(b, n), 3_600_000); owner.stop();
  assert.deepEqual(Array.from(owner.ready).sort(), ['accessControl', 'ctaSelection', 'hmVp']);
  const reg = (await import('../src/server')).buildRegistry();
  G.getGoogleProfileName_ = () => null;
  const strip = (o: any) => JSON.parse(JSON.stringify(o, (k, v) => (/^(updatedAt|generatedAt|createdAt|at)$/.test(k) ? undefined : v)));
  const both = async (name: string, args: unknown[], email: string, role: string) => {
    let gas: any; try { gas = J(G[name](F.tok(email, role), ...J(args))); } catch (e) { gas = { err: (e as Error).message }; }
    const az: any = await reg.call(ctx, name, [await ctx.sessions.create({ email, role }), ...J(args)]);
    return { gas, az: 'ok' in az ? az.ok : { err: az.err } };
  };
  const sameSheet = (name: string, stampCols: number[]) => {
    const blank = (g: unknown[][]) => g.map((r, i) => (i === 0 ? r : (r || []).map((v, j) => (stampCols.includes(j) ? '' : v))));
    const gas = blank(J(F.env.wb.getSheetByName(name).data)), az = blank(owner.gridOf('main', name)!.values);
    assert.ok(sameGrid(az, gas), name + ' differs:\nazure ' + JSON.stringify(az).slice(0, 700) + '\ngas   ' + JSON.stringify(gas).slice(0, 700));
  };
  const admin = 'admin@aps.org';
  // ---- Head Master & Vice Principal access ----
  let r = await both('addDefaultHmVpAssignments', [], admin, 'admin');
  assert.ok(!r.az.err && !r.gas.err, JSON.stringify(r).slice(0, 300)); assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'defaults: same answer');
  r = await both('setHmVpAssignmentStatus', ['HM-NILAI3', false], admin, 'admin');
  assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'deactivate: same answer');
  r = await both('saveHmVpAssignment', [{ id: 'VP-MUGAI', email: 'vp.mugai_aps9005@avvaiyarpadasalai.org', role: 'VP', displayName: 'Mugai VP (edited)', scope: ['NILAI 4', 'NILAI 5', 'NILAI 6'] }], admin, 'admin');
  assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'edit: same answer');
  r = await both('saveHmVpAssignment', [{ email: 'hm.nilai1_aps9010@avvaiyarpadasalai.org', role: 'HM', displayName: 'dup', scope: ['NILAI 1'] }], admin, 'admin');
  assert.equal(r.az.err, r.gas.err, 'duplicate: same message'); assert.match(String(r.az.err), /already has an HM\/VP assignment/);
  r = await both('saveHmVpAssignment', [{ email: 'x_aps1@avvaiyarpadasalai.org', role: 'HM', displayName: 'x', scope: ['NILAI 1'] }], 'kavitha_aps8130@avvaiyarpadasalai.org', 'teacher');
  assert.ok(r.az.err && r.az.err === r.gas.err, 'only Admin: ' + JSON.stringify(r));
  sameSheet('Dashboard_HM_VP_Access', [6, 8]);
  sameSheet('Dashboard_HM_VP_Audit', [0]);
  const hm = await db.readHmVpAssignments!();
  assert.equal(hm.length, 14); assert.equal(hm.find((a) => a.email === 'hm.nilai3_aps9012@avvaiyarpadasalai.org')!.active, false, 'Azure sign-in sees the change at once');
  assert.deepEqual(hm.find((a) => a.email === 'vp.mugai_aps9005@avvaiyarpadasalai.org')!.scope, ['NILAI 4', 'NILAI 5', 'NILAI 6']);
  // ---- Access Control ----
  const item = J(G.AC_CATALOG_).find((it: any) => G.acCell_(it, 'teacher') === 'Y' && G.acCell_(it, 'student') === 'Y');
  assert.ok(item, 'a tab Admin can switch for teachers');
  r = await both('saveAccessControl', [[{ role: 'teacher', key: item.key, visible: false }]], admin, 'admin');
  assert.ok(!r.az.err, JSON.stringify(r.az).slice(0, 300)); assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'access control: same answer');
  assert.equal(r.az.saved, 1);
  r = await both('saveAccessControl', [[{ role: 'teacher', key: 'no.such.tab', visible: false }]], admin, 'admin');
  assert.equal(r.az.err, r.gas.err, 'unknown tab: same message');
  sameSheet('Dashboard_Access_Control', [4]);
  sameSheet('Access_Control_Audit', [0]);
  assert.equal((await db.readAccessOverrides()).teacher![item.key], false, 'Azure enforces the switch at once (no 60-second wait)');
  // ---- weekly Teacher Availability form (teacher) ----
  const kav = 'kavitha_aps8130@avvaiyarpadasalai.org';
  const payload = { status: G.AVAILABILITY_STATUS.CONFIRMED, nilai: [J(G.ctaNilaiOptions_())[0]], times: [J(G.ctaTimeOptions_())[0]] };
  r = await both('submitClassTeacherAvailability', [payload], kav, 'teacher');
  assert.ok(!r.az.err, JSON.stringify(r)); assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'CTA form: same answer');
  r = await both('submitClassTeacherAvailability', [{ ...payload, status: G.AVAILABILITY_STATUS.NOT_AVAILABLE }], kav, 'teacher');
  assert.deepEqual(diffs(strip(r.az), strip(r.gas)), [], 'CTA form update: same answer');
  r = await both('submitClassTeacherAvailability', [{ status: 'x' }], kav, 'teacher');
  assert.equal(r.az.err, r.gas.err, 'CTA validation: same message');
  sameSheet('Teacher_Availability_Selection', [8, 9]);
  // ---- Google untouched; mirrored Sheets == Azure SQL ----
  assert.equal(JSON.stringify(googleSheets), googleBefore, 'Google Sheets never written by Azure directly');
  await owner.flush(); assert.deepEqual(owner.pending(), []);
  for (const t of TABLES) for (const s of t.sheets) { const g = owner.gridOf(t.book, s.name); if (g && owner.ready.has(t.key)) assert.ok(sameGrid(fake.sheets.get(s.name)!.grid, g.values), s.name + ': mirrored Sheet == Azure SQL'); }
});

test('v0.59.0 Weekly Availability planner (copied Code.gs) agrees with ctaBuildReport_: same class teacher, same open / answered classes', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const G = F.G;
  seedSheets(F);
  const now = new Date('2026-12-10T17:00:00Z'), wk = G.getCurrentWeekId_(now); // v0.63.1: a fixed school week, so the result does not depend on the day the tests run (on Fri 12/18 the list came out empty)
  const rep = J(G.ctaBuildReport_(now));
  const list = (k: string) => J(G.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(G.ADMIN_EMAILS), headmasterEmails: J(G.HEADMASTER_EMAILS), scriptSettings: scriptSettingsFrom(J(G.PropertiesService.getScriptProperties().getProperties())), attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT' });
  const ctx = testContext({ cfg }); const courses = J(G.readAllCoursesFromCache_());
  ctx.data = new FixtureDataSource({ courses, userRoles: {}, accessOverrides: {}, sheets: sheetsFromMock(F) }); ctx.live = liveFromMock(F);
  const { gasRun } = await import('../src/api/endpoints/classes');
  const { planWithScope } = await import('../src/participation/plan');
  const plan = await gasRun(ctx, null, (S: any) => planWithScope(S, wk, courses));
  assert.equal(plan.weekId, wk); assert.equal(plan.label, G.getWeekLabel_(wk));
  // every class Code.gs lists as "Not Set" / "Not Available" (with its class teacher) is in the plan with the same teacher and answer
  const az = new Map<string, string>(); for (const t of plan.teachers) for (const c of t.classes) az.set(c.name, t.email + '|' + c.status);
  let compared = 0;
  for (const a of rep.attention) {
    if (!a.email) continue;
    compared++;
    assert.equal(az.get(a.classroom), a.email + '|' + (a.status === 'Not Set' ? 'pending' : 'not_available'), a.classroom);
  }
  assert.ok(compared > 0, 'some classes compared');
  // and the plan has no class Code.gs leaves out (only ACTIVE classes of the year that are not on a school leave)
  const total = rep.gradeLevel.reduce((n: number, g: any) => n + g.classes, 0);
  assert.ok(plan.teachers.reduce((n, t) => n + t.classes.length, 0) <= total + 0, 'no extra classes');
  assert.equal(plan.appsScriptReminderOn, !!G.arEnabled_());
});
