/**
 * v0.26.0 (Apps Script r144) — Admin Control → Head Master & Vice Principal Access on Azure:
 * the Admin list (Dashboard_HM_VP_Access) gives the 'headmaster' role with a class-group scope; Azure's sign-in, Classes view,
 * hidden staff and every copied screen follow the same rules as Code.gs (parity against Code.gs run in the Apps Script mock).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { testContext, testConfig, D } from './helpers';
import { FixtureDataSource, parseHmVpRows } from '../src/data/sources';
import { signInWithClaims } from '../src/app/context';
import { getViewerRoleForEmail, roleFromListsAndHmVp, hmvpScope, hmvpFilterCourses, hmvpRoleLabel } from '../src/auth/roles';
import { buildClassesView, hiddenStaffSet, gasScopeFor } from '../src/api/endpoints/classes';
import { WRITE_THROUGH } from '../src/api/endpoints/writes';
import { READS2 } from '../src/api/endpoints/reads';
import { G } from '../src/gas/classes.generated';
import type { HmVpAssignment } from '../src/data/types';

const ROOT = path.join(__dirname, '..', '..');
const GAS = path.resolve(process.env.APS_GAS_PROJECT || path.join(ROOT, 'gas-source'));
const have = fs.existsSync(path.join(GAS, 'test', 'coveragefixture.js'));
const J = (x: unknown) => JSON.parse(JSON.stringify(x));
function loadFixture() { // same Apps Script mock school as test/classes.parity.test.ts
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { setup } = require(path.join(GAS, 'test', 'coveragefixture.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try { return setup(); } finally { console.log = log; console.warn = warn; }
}
const HM1 = 'hm.nilai1_aps9010' + D, VPA = 'vp.arumbu_aps9003' + D, OFF = 'hm.nilai3_aps9012' + D;
const ROWS = [
  ['HM-NILAI1', ' HM.Nilai1_aps9010@avvaiyarpadasalai.org ', 'HM', 'Nilai 1 Head Master', 'NILAI 1', 'TRUE'],
  ['VP-ARUMBU', VPA, 'vp', 'Arumbu Vice Principal', 'MUNMAZHALAI, MAZHALAI, NILAI 1', 'TRUE'],
  ['HM-NILAI3', OFF, 'HM', 'Nilai 3 Head Master', 'NILAI 3', 'FALSE'],
  ['HM-ALL', 'all.hm_aps9300' + D, 'HM', 'All', 'ALL', 'TRUE'],
  ['X', 'bad-row', 'BOSS', '', 'NILAI 9', 'TRUE'],
];
const hmvp: HmVpAssignment[] = parseHmVpRows(ROWS as string[][]);

test('Dashboard_HM_VP_Access rows are read with the Code.gs rules (lower-case email, HM / VP, class groups, Active)', () => {
  assert.deepEqual(hmvp.map((a) => [a.email, a.role, a.scope.join('|'), a.active]), [
    [HM1, 'HM', 'NILAI 1', true], [VPA, 'VP', 'MUNMAZHALAI|MAZHALAI|NILAI 1', true], [OFF, 'HM', 'NILAI 3', false], ['all.hm_aps9300' + D, 'HM', 'ALL', true]]);
  assert.deepEqual(G.hmvpParseScope_('nilai 1; Nilai1 | NILAI 10'), ['NILAI 1'], '"NILAI 10" never matches a real group; duplicates once');
  assert.deepEqual(G.hmvpParseScope_(['NILAI 6', 'NILAI 6', 'NILAI 6']), ['NILAI 6']);
  assert.deepEqual(G.hmvpParseScope_(['NILAI 2', 'All Classes']), ['ALL']);
});

test('roles: HM / VP from the list sit after HEADMASTER_EMAILS and before the On-Call Coordinator; a Teacher who is a VP gets the VP role', () => {
  const cfg = testConfig({ onCallCoordinatorEmails: ['tcs_coord_aps8112' + D, VPA] });
  assert.equal(getViewerRoleForEmail(cfg, HM1, [], {}, hmvp).role, 'headmaster');
  assert.equal(roleFromListsAndHmVp(cfg, VPA, hmvp), 'headmaster', 'VP before the On-Call Coordinator (Code.gs order)');
  assert.equal(roleFromListsAndHmVp(cfg, 'tcs_coord_aps8112' + D, hmvp), 'vcfo_amchsts_bod');
  assert.equal(roleFromListsAndHmVp(cfg, 'admin' + D, hmvp.concat([{ email: 'admin' + D, role: 'HM', displayName: '', scope: ['NILAI 1'], active: true }])), 'admin', 'Admin wins');
  assert.notEqual(getViewerRoleForEmail(cfg, OFF, [], {}, hmvp).role, 'headmaster', 'inactive = no HM role');
  const priyaVp = hmvp.concat([{ email: 'priya_aps8001' + D, role: 'VP', displayName: '', scope: ['NILAI 3'], active: true }]);
  const courses = testContext().data.readCourses();
  return courses.then((cs) => { assert.equal(getViewerRoleForEmail(cfg, 'priya_aps8001' + D, cs, {}, []).role, 'teacher'); assert.equal(getViewerRoleForEmail(cfg, 'priya_aps8001' + D, cs, {}, priyaVp).role, 'headmaster'); });
});

test('scope: only a Head Master IN the list is limited; HEADMASTER_EMAILS and other Head Masters keep every class; deactivated → none', () => {
  const cfg = testConfig();
  assert.deepEqual(hmvpScope(cfg, { email: HM1, role: 'headmaster' }, hmvp), ['NILAI 1']);
  assert.deepEqual(hmvpScope(cfg, { email: VPA, role: 'headmaster' }, hmvp), ['MUNMAZHALAI', 'MAZHALAI', 'NILAI 1']);
  assert.equal(hmvpScope(cfg, { email: 'all.hm_aps9300' + D, role: 'headmaster' }, hmvp), null, 'All Classes');
  assert.equal(hmvpScope(cfg, { email: 'hm' + D, role: 'headmaster' }, hmvp), null, 'school-wide (HEADMASTER_EMAILS)');
  assert.equal(hmvpScope(cfg, { email: 'other.hm' + D, role: 'headmaster' }, hmvp), null, 'User Roles / older sessions unchanged');
  assert.deepEqual(hmvpScope(cfg, { email: OFF, role: 'headmaster' }, hmvp), [], 'deactivated: no class until the next sign-in');
  assert.equal(hmvpScope(cfg, { email: HM1, role: 'teacher' }, hmvp), null);
  const cs = [{ name: 'NILAI 1 - EA | SAT | AY26-27' }, { name: 'NILAI 10 - X | SAT' }, { name: 'MUN MAZHALAI - A | FRI' }, { name: 'MAZHALAI - B | FRI' }, { name: 'NILAI 2 - A | FRI' }];
  assert.deepEqual(hmvpFilterCourses(['NILAI 1'], cs).map((c) => c.name), ['NILAI 1 - EA | SAT | AY26-27'], 'NILAI 1 never matches NILAI 10');
  assert.deepEqual(hmvpFilterCourses(['MAZHALAI'], cs).map((c) => c.name), ['MAZHALAI - B | FRI'], 'MAZHALAI never matches MUN MAZHALAI');
  assert.equal(hmvpRoleLabel(cfg, { email: VPA, role: 'headmaster' }, hmvp), 'Vice Principal');
  assert.equal(hmvpRoleLabel(cfg, { email: 'hm' + D, role: 'headmaster' }, hmvp), '');
});

test('Azure sign-in: an HM / VP from the list signs in as Head Master with the "Vice Principal" label and the class groups; hidden staff like HEADMASTER_EMAILS', async () => {
  const ctx = testContext();
  (ctx.data as any) = new FixtureDataSource({ courses: await ctx.data.readCourses(), userRoles: {}, accessOverrides: {}, hmvp });
  const r: any = await signInWithClaims(ctx, { email: VPA, email_verified: true });
  assert.equal(r.ok, true); assert.equal(r.user.role, 'headmaster'); assert.equal(r.user.roleLabel, 'Vice Principal'); assert.equal(r.user.hmVpScope, 'MUNMAZHALAI, MAZHALAI, NILAI 1');
  const off: any = await signInWithClaims(ctx, { email: OFF, email_verified: true }); assert.notEqual(off.ok && off.user.role, 'headmaster');
  const hm: any = await signInWithClaims(ctx, { email: 'hm' + D, email_verified: true }); assert.equal(hm.user.role, 'headmaster'); assert.equal(hm.user.roleLabel, ''); assert.equal(hm.user.hmVpScope, '');
  const set = hiddenStaffSet(ctx.cfg, hmvp); assert.ok(set[HM1] && set[VPA] && !set[OFF]);
  // no list (or the sheet cannot be read): exactly the old behaviour
  (ctx.data as any) = new FixtureDataSource({ courses: await ctx.data.readCourses() });
  assert.notEqual(((await signInWithClaims(ctx, { email: VPA, email_verified: true })) as any).user?.role, 'headmaster');
});

test('Azure answers the management screen with the copied Code.gs (Admin / Super Admin only); saves go through the bridge to Apps Script', async () => {
  for (const f of ['saveHmVpAssignment', 'setHmVpAssignmentStatus', 'addDefaultHmVpAssignments']) assert.ok(WRITE_THROUGH.includes(f), f);
  assert.ok(Object.values(READS2).flat().includes('getHmVpAssignments'));
  const reg = (await import('../src/server')).buildRegistry();
  const ctx = testContext();
  (ctx.data as any) = new FixtureDataSource({ courses: await ctx.data.readCourses(), sheets: { main: { [G.HMVP_SHEET_]: [G.HMVP_HEADER_.slice()].concat(ROWS.slice(0, 4)) } } as any });
  const admin = await ctx.sessions.create({ email: 'admin' + D, role: 'admin' });
  const a: any = await reg.call(ctx, 'getHmVpAssignments', [admin]);
  assert.ok(a.ok, JSON.stringify(a)); assert.equal(a.ok.counts.hm, 2); assert.equal(a.ok.counts.vp, 1); assert.equal(a.ok.counts.inactive, 1);
  assert.deepEqual(a.ok.scopeOptions, J(G.NILAI_FILTER_OPTIONS).slice(1));
  for (const [email, role] of [[VPA, 'headmaster'], ['priya_aps8001' + D, 'teacher'], ['meena_aps5555' + D, 'student'], ['hm' + D, 'headmaster']]) {
    const tk = await ctx.sessions.create({ email, role });
    const r: any = await reg.call(ctx, 'getHmVpAssignments', [tk]);
    assert.ok(r.err && /^Unauthorized/.test(r.err), role + ': ' + JSON.stringify(r));
  }
});

test('Classes view and copied screens match Code.gs for a limited HM, a VP, a deactivated HM and the school-wide HM (Apps Script mock)', { skip: !have && 'Apps Script fixture not found' }, async () => {
  const F = loadFixture(); const Gs = F.G;
  Gs.recordHeartbeat_ = () => {}; Gs.getGoogleProfileName_ = () => null;
  const courses = J(Gs.readAllCoursesFromCache_());
  const groups = Array.from(new Set(courses.map((c: any) => G.extractNilaiFromCourseName_(c.name)).filter(Boolean))) as string[];
  assert.ok(groups.length >= 3, 'fixture has several class groups: ' + groups.join(', '));
  const rows = [['HM-A', 'scoped.hm_aps9500' + D, 'HM', 'Scoped HM', groups[0], 'TRUE'], ['VP-B', 'scoped.vp_aps9501' + D, 'VP', 'Scoped VP', groups[1] + ', ' + groups[2], 'TRUE'],
    ['HM-C', 'off.hm_aps9502' + D, 'HM', 'Off', groups[0], 'FALSE']];
  const sh = F.env.wb.getSheetByName(Gs.HMVP_SHEET_) || F.env.wb.insertSheet(Gs.HMVP_SHEET_); sh.maxCols = 12; sh.data = [J(Gs.HMVP_HEADER_)].concat(rows);
  Gs.hmvpChanged_();
  const list = (k: string) => J(Gs.getConfigList_(k, []));
  const cfg = testConfig({ superadminEmails: list('SUPERADMIN_EMAILS'), adminEmails: J(Gs.ADMIN_EMAILS), headmasterEmails: J(Gs.HEADMASTER_EMAILS), bodEmails: list('VCFO_AMCHATS_BOD_EMAILS'),
    onCallCoordinatorEmails: list('ON_CALL_COORDINATOR_EMAILS'), rosterHiddenStaffAdditionalEmails: J(Gs.ROSTER_HIDDEN_STAFF_ADDITIONAL_EMAILS), gradingTeamEmails: J(Gs.APS_GRADING_TEAM_EMAILS_),
    attendanceSpreadsheetId: 'mock', targetSpreadsheetId: 'TGT' });
  const all: Record<string, unknown[][]> = {}; for (const s of F.env.wb.getSheets()) all[s.name] = s.data.map((r: unknown[]) => (r || []).slice());
  const data = () => new FixtureDataSource({ courses: J(courses), userRoles: {}, accessOverrides: {}, hmvp: parseHmVpRows(rows as string[][]), sheets: { main: all, attendance: all } as any });
  const viewers: [string, string, number | null][] = [['scoped.hm_aps9500' + D, 'headmaster', 1], ['scoped.vp_aps9501' + D, 'headmaster', 2], ['off.hm_aps9502' + D, 'headmaster', 0], ['hm@aps.org', 'headmaster', null]];
  for (const [email, role, nGroups] of viewers) {
    const gas = J(Gs.getDashboardData(F.tok(email, role)));
    const ctx = testContext({ cfg }); ctx.data = data();
    const az = J(await buildClassesView(ctx, { email, role }, J(courses), new Date()));
    assert.deepEqual(az.courses.map((c: any) => c.id), gas.courses.map((c: any) => c.id), email + ': same classes as Code.gs');
    assert.deepEqual([az.roleLabel, az.hmVpScope], [gas.roleLabel, gas.hmVpScope], email + ': same label / scope');
    const got = new Set(az.courses.map((c: any) => G.extractNilaiFromCourseName_(c.name)));
    if (nGroups === null) assert.equal(az.courses.length, courses.length, 'school-wide HM: every class'); else assert.equal(got.size, nGroups, email + ': ' + Array.from(got).join(', '));
    // the copied Code.gs screens on Azure use the same scope (central helper)
    const S = await gasScopeFor(ctx, { email, role });
    const ctxGas = J(Gs.getViewerContext_(J(courses), { email, role })).courses.map((c: any) => c.id);
    assert.deepEqual(J(S.getViewerContext_(J(courses), { email, role })).courses.map((c: any) => c.id), ctxGas, email + ': copied getViewerContext_');
  }
});
