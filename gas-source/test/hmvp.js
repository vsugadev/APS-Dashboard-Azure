// r144: Admin Control → Head Master & Vice Principal Access — configurable HM / VP with class-group scope (node test/hmvp.js)
const assert = require('assert');
const { build } = require('./gradingfixture');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('ok  ' + n); } catch (e) { console.error('FAIL ' + n + '\n' + (e.stack || e)); process.exitCode = 1; } };
const J = x => JSON.parse(JSON.stringify(x));
const HM1 = 'hm.nilai1_aps9010@avvaiyarpadasalai.org', HM3 = 'hm.nilai3_aps9012@avvaiyarpadasalai.org', VPA = 'vp.arumbu_aps9003@avvaiyarpadasalai.org';
const TA = 'teachera_aps101@avvaiyarpadasalai.org', TB = 'teacherb_aps102@avvaiyarpadasalai.org', JOSHUA = 'joshua_aps3407@avvaiyarpadasalai.org';
function setup() {
  const F = build({ props: { ADMIN_EMAILS: '["admin@aps.org"]', SUPERADMIN_EMAILS: '["super@avvaiyarpadasalai.org"]', HEADMASTER_EMAILS: '["hm@aps.org", "hm.school_aps9000@avvaiyarpadasalai.org"]' } });
  const { env } = F;
  { const sh0 = env.wb.insertSheet('__p'); const P = Object.getPrototypeOf(sh0); P.clearContents = P.clearContents || function () { this.data = []; return this; }; P.autoResizeColumns = P.autoResizeColumns || function () { return this; }; delete env.wb.sheets.__p; }
  F.G.syncClassroomData();
  F.admin = F.tok('admin@aps.org', 'admin');
  return F;
}
const nilaiOf = (G, c) => G.extractNilaiFromCourseName_(c.name);
const err = (fn) => { try { fn(); } catch (e) { return String(e.message || e); } return ''; };
const row = (d, email) => d.assignments.find(a => a.email === email);

t('Admin adds the default APS list once (create-if-missing): 10 HM + 4 VP; a second run changes nothing; audited', () => {
  const F = setup(); const { G } = F;
  const r1 = J(G.addDefaultHmVpAssignments(F.admin));
  assert.strictEqual(r1.seeded.added, 14); assert.strictEqual(r1.counts.hm, 10); assert.strictEqual(r1.counts.vp, 4); assert.strictEqual(r1.counts.active, 14);
  const malar = row(r1, 'vp.malar_aps9006@avvaiyarpadasalai.org'); assert.deepStrictEqual(malar.scope, ['NILAI 6'], 'Nilai 6 once, not three times');
  assert.deepStrictEqual(row(r1, VPA).scope, ['MUNMAZHALAI', 'MAZHALAI', 'NILAI 1']);
  assert.deepStrictEqual(row(r1, 'vp.mottu_aps9004@avvaiyarpadasalai.org').scope, ['NILAI 2', 'NILAI 3']);
  assert.deepStrictEqual(row(r1, 'vp.mugai_aps9005@avvaiyarpadasalai.org').scope, ['NILAI 4', 'NILAI 5']);
  // an Admin edit is never overwritten by the default list
  G.saveHmVpAssignment(F.admin, { id: 'HM-NILAI7', email: 'hm.nilai7_aps9016@avvaiyarpadasalai.org', role: 'HM', displayName: 'Edited', scope: ['NILAI 7', 'NILAI 8'] });
  const r2 = J(G.addDefaultHmVpAssignments(F.admin));
  assert.strictEqual(r2.seeded.added, 0); assert.strictEqual(r2.seeded.skipped, 14); assert.strictEqual(r2.assignments.length, 14);
  assert.deepStrictEqual(row(r2, 'hm.nilai7_aps9016@avvaiyarpadasalai.org').scope, ['NILAI 7', 'NILAI 8']); assert.strictEqual(row(r2, 'hm.nilai7_aps9016@avvaiyarpadasalai.org').displayName, 'Edited');
  assert.strictEqual(r2.missingDefaults, 0);
  assert.ok(r2.audit.filter(a => a.Action === 'ADD_HM_VP').length === 14 && r2.audit.some(a => a.Action === 'UPDATE_HM_VP' && a.Previous_Scope === 'NILAI 7' && a.New_Scope === 'NILAI 7, NILAI 8' && a.Acting_User === 'admin@aps.org'));
  const sh = F.env.wb.getSheetByName('Dashboard_HM_VP_Access'); assert.ok(sh && sh.getLastRow() === 15, 'one row per assignment');
});
t('Head Master (Nilai 3): signs in as Head Master and sees ALL Nilai 3 classes and nothing else', () => {
  const F = setup(); const { G, ids } = F; G.addDefaultHmVpAssignments(F.admin);
  const s = J(G.establishSessionForVerifiedClaims_({ email: HM3 }));
  assert.strictEqual(s.ok, true); assert.strictEqual(s.user.role, 'headmaster'); assert.strictEqual(s.user.roleLabel, 'Head Master'); assert.strictEqual(s.user.hmVpScope, 'NILAI 3');
  const d = J(G.getDashboardData(F.tok(HM3, 'headmaster')));
  assert.ok(d.courses.length > 2); assert.ok(d.courses.every(c => nilaiOf(G, c) === 'NILAI 3'), d.courses.map(c => c.name).join(' / '));
  const got = d.courses.map(c => String(c.id)); assert.ok(got.includes(ids.N3EF) && got.includes(ids.N3EA)); assert.ok(!got.includes(ids.N4AB) && !got.includes(ids.MAZ));
  const all = J(G.getDashboardData(F.admin)).courses.filter(c => nilaiOf(G, c) === 'NILAI 3').length;
  assert.strictEqual(d.courses.length, all, 'every Nilai 3 class (all sections), not one class');
  assert.ok(err(() => G.getHmVpAssignments(F.tok(HM3, 'headmaster'))).indexOf('Unauthorized') === 0, 'cannot open the HM/VP configuration');
});
t('Vice Principal (Arumbu): Munmazhalai + Mazhalai + Nilai 1 only; never Nilai 2+', () => {
  const F = setup(); const { G, ids } = F; G.addDefaultHmVpAssignments(F.admin);
  const s = J(G.establishSessionForVerifiedClaims_({ email: VPA })); assert.strictEqual(s.user.role, 'headmaster'); assert.strictEqual(s.user.roleLabel, 'Vice Principal');
  const d = J(G.getDashboardData(F.tok(VPA, 'headmaster')));
  const groups = Array.from(new Set(d.courses.map(c => nilaiOf(G, c)))).sort();
  assert.deepStrictEqual(groups, ['MAZHALAI', 'NILAI 1']); assert.ok(d.courses.some(c => String(c.id) === ids.MAZ));
  assert.ok(!d.courses.some(c => /NILAI [2-8]/.test(nilaiOf(G, c))));
});
t('Teacher, Student, Admin and the school-wide Head Master (HEADMASTER_EMAILS) are unchanged', () => {
  const F = setup(); const { G, ids } = F;
  const before = { t: J(G.getDashboardData(F.tok(TA, 'teacher'))).courses.map(c => c.id).sort(), s: J(G.getDashboardData(F.tok(JOSHUA, 'student'))).courses.map(c => c.id).sort(),
    a: J(G.getDashboardData(F.admin)).courses.length, h: J(G.getDashboardData(F.tok('hm@aps.org', 'headmaster'))).courses.length };
  G.addDefaultHmVpAssignments(F.admin);
  assert.deepStrictEqual(J(G.getDashboardData(F.tok(TA, 'teacher'))).courses.map(c => c.id).sort(), before.t);
  assert.deepStrictEqual(J(G.getDashboardData(F.tok(JOSHUA, 'student'))).courses.map(c => c.id).sort(), before.s);
  assert.strictEqual(J(G.getDashboardData(F.admin)).courses.length, before.a);
  assert.strictEqual(J(G.getDashboardData(F.tok('hm@aps.org', 'headmaster'))).courses.length, before.h, 'school-wide HM keeps every class');
  assert.strictEqual(before.h, before.a);
  assert.strictEqual(J(G.establishSessionForVerifiedClaims_({ email: TA })).user.role, 'teacher');
  assert.ok(J(G.getDashboardData(F.tok(TA, 'teacher'))).courses.every(c => [ids.N3EF, ids.N3EA].includes(String(c.id))), 'teacher never gets all classes');
});
t('Security: Teacher, Student, HM and VP get "Unauthorized" from every HM/VP management call; Admin and Super Admin may manage', () => {
  const F = setup(); const { G } = F; G.addDefaultHmVpAssignments(F.admin);
  const form = { email: 'new.hm_aps9100@avvaiyarpadasalai.org', role: 'HM', displayName: 'New HM', scope: ['NILAI 2'] };
  [[TA, 'teacher'], [JOSHUA, 'student'], [HM3, 'headmaster'], [VPA, 'headmaster'], ['hm@aps.org', 'headmaster']].forEach(([e, r]) => {
    const tk = F.tok(e, r);
    for (const call of [() => G.saveHmVpAssignment(tk, form), () => G.setHmVpAssignmentStatus(tk, 'HM-NILAI1', false), () => G.addDefaultHmVpAssignments(tk), () => G.getHmVpAssignments(tk)])
      assert.ok(err(call).indexOf('Unauthorized') === 0, e + ' ' + err(call));
  });
  assert.strictEqual(J(G.getHmVpAssignments(F.admin)).assignments.length, 14, 'nothing changed');
  const sa = J(G.saveHmVpAssignment(F.tok('super@avvaiyarpadasalai.org', 'superadmin'), form));
  assert.ok(row(sa, form.email) && row(sa, form.email).active, 'Super Admin adds');
  assert.ok(err(() => G.getHmVpAssignments('nope')).indexOf('SESSION_EXPIRED') === 0);
});
t('Duplicates: the same APS account (any letter case / spaces) is refused; an inactive one must be edited / activated instead', () => {
  const F = setup(); const { G } = F; G.addDefaultHmVpAssignments(F.admin);
  assert.strictEqual(err(() => G.saveHmVpAssignment(F.admin, { email: HM1, role: 'HM', displayName: 'x', scope: ['NILAI 1'] })), 'This APS account already has an HM/VP assignment.');
  assert.strictEqual(err(() => G.saveHmVpAssignment(F.admin, { email: '  HM.NILAI1_APS9010@AvvaiyarPadasalai.org ', role: 'VP', displayName: 'x', scope: ['NILAI 1'] })), 'This APS account already has an HM/VP assignment.');
  G.setHmVpAssignmentStatus(F.admin, 'HM-NILAI1', false);
  assert.ok(/inactive HM\/VP assignment/.test(err(() => G.saveHmVpAssignment(F.admin, { email: HM1, role: 'HM', displayName: 'x', scope: ['NILAI 1'] }))));
  assert.strictEqual(J(G.getHmVpAssignments(F.admin)).assignments.filter(a => a.email === HM1).length, 1, 'no duplicate record');
});
t('Validation: email, APS domain, role, display name, scope; Admin / school-wide HM accounts refused', () => {
  const F = setup(); const { G } = F;
  const base = { email: 'x.hm_aps9200@avvaiyarpadasalai.org', role: 'HM', displayName: 'X', scope: ['NILAI 2'] };
  assert.ok(/valid APS email/.test(err(() => G.saveHmVpAssignment(F.admin, Object.assign({}, base, { email: 'not-an-email' })))));
  assert.ok(/valid APS email/.test(err(() => G.saveHmVpAssignment(F.admin, Object.assign({}, base, { email: 'someone@gmail.com' })))), 'non-APS email');
  assert.ok(/Choose the role/.test(err(() => G.saveHmVpAssignment(F.admin, Object.assign({}, base, { role: 'BOSS' })))));
  assert.ok(/display name/.test(err(() => G.saveHmVpAssignment(F.admin, Object.assign({}, base, { displayName: '  ' })))));
  assert.ok(/at least one class group/.test(err(() => G.saveHmVpAssignment(F.admin, Object.assign({}, base, { scope: [] })))));
  assert.ok(/at least one class group/.test(err(() => G.saveHmVpAssignment(F.admin, Object.assign({}, base, { scope: ['NILAI 10'] })))), 'unknown group never matches');
  assert.ok(/Admin \/ Super Admin/.test(err(() => G.saveHmVpAssignment(F.admin, Object.assign({}, base, { email: 'super@avvaiyarpadasalai.org' })))));
  assert.ok(/school-wide Head Master/.test(err(() => G.saveHmVpAssignment(F.admin, Object.assign({}, base, { email: 'HM.School_aps9000@avvaiyarpadasalai.org' })))));
  const ok = J(G.saveHmVpAssignment(F.admin, Object.assign({}, base, { email: 'X.HM_aps9200@avvaiyarpadasalai.org', role: 'Vice Principal', scope: ['nilai 2', 'NILAI 2', 'All Classes'] })));
  const r = row(ok, 'x.hm_aps9200@avvaiyarpadasalai.org'); assert.ok(r, 'stored lower-case'); assert.strictEqual(r.role, 'VP'); assert.deepStrictEqual(r.scope, ['ALL'], 'All Classes wins over single groups');
});
t('Scope edit: Nilai 1 → Nilai 1 + Nilai 2 → back to Nilai 1 is reflected at once (cache cleared on save)', () => {
  const F = setup(); const { G } = F; G.addDefaultHmVpAssignments(F.admin);
  const tk = F.tok(HM1, 'headmaster'), groups = () => Array.from(new Set(J(G.getDashboardData(tk)).courses.map(c => nilaiOf(G, c)))).sort();
  assert.deepStrictEqual(groups(), ['NILAI 1']);
  G.saveHmVpAssignment(F.admin, { id: 'HM-NILAI1', email: HM1, role: 'HM', displayName: 'Nilai 1 Head Master', scope: ['NILAI 1', 'NILAI 2'] });
  assert.deepStrictEqual(groups(), ['NILAI 1', 'NILAI 2']);
  G.saveHmVpAssignment(F.admin, { id: 'HM-NILAI1', email: HM1, role: 'HM', displayName: 'Nilai 1 Head Master', scope: ['NILAI 1'] });
  assert.deepStrictEqual(groups(), ['NILAI 1']);
});
t('Deactivate removes HM class access (record kept); Activate restores the same role and scope', () => {
  const F = setup(); const { G } = F; G.addDefaultHmVpAssignments(F.admin);
  const tk = F.tok(HM3, 'headmaster');
  const d0 = J(G.setHmVpAssignmentStatus(F.admin, 'HM-NILAI3', false));
  assert.strictEqual(row(d0, HM3).active, false); assert.strictEqual(d0.counts.active, 13); assert.ok(d0.audit.some(a => a.Action === 'DEACTIVATE_HM_VP' && a.Previous_Status === 'Active' && a.New_Status === 'Inactive'));
  assert.strictEqual(J(G.getDashboardData(tk)).courses.length, 0, 'an open session loses the HM classes at once');
  assert.ok(err(() => G.setTeacherNotInClassStage(tk, F.ids.N3EA, 'reported')).length > 0, 'and the HM actions');
  assert.notStrictEqual(J(G.establishSessionForVerifiedClaims_({ email: HM3 })).user && J(G.establishSessionForVerifiedClaims_({ email: HM3 })).user.role, 'headmaster', 'no HM role at the next sign-in');
  const d1 = J(G.setHmVpAssignmentStatus(F.admin, 'HM-NILAI3', true));
  assert.strictEqual(row(d1, HM3).active, true); assert.deepStrictEqual(row(d1, HM3).scope, ['NILAI 3']);
  assert.ok(J(G.getDashboardData(tk)).courses.length > 2 && J(G.getDashboardData(tk)).courses.every(c => nilaiOf(G, c) === 'NILAI 3'));
});
t('Server-side class checks: an HM / VP cannot act on a class outside their groups (direct call with another class id)', () => {
  const F = setup(); const { G, ids } = F; G.addDefaultHmVpAssignments(F.admin);
  const tk = F.tok(HM3, 'headmaster');
  assert.ok(/Only a student in this class/.test(err(() => G.setTeacherNotInClassStage(tk, ids.N4AB, 'reported'))), 'Nilai 4 class refused');
  const ok = J(G.setTeacherNotInClassStage(tk, ids.N3EA, 'reported')); assert.strictEqual(ok.stage, 'reported', 'own Nilai 3 class allowed');
  const courses = G.readAllCoursesFromCache_(), c = id => courses.find(x => String(x.id) === id);
  assert.strictEqual(G.isAdminOrHmForCourse_({ email: HM3, role: 'headmaster' }, c(ids.N3EF)), true);
  assert.strictEqual(G.isAdminOrHmForCourse_({ email: HM3, role: 'headmaster' }, c(ids.MAZ)), false);
  assert.strictEqual(G.isAdminOrHmForCourse_({ email: 'hm@aps.org', role: 'headmaster' }, c(ids.MAZ)), true, 'school-wide HM');
  assert.strictEqual(G.isAdminOrHmForCourse_({ email: 'admin@aps.org', role: 'admin' }, c(ids.MAZ)), true);
  const sc = J(G.apsViewerScope_({ email: HM3, role: 'headmaster' })); assert.strictEqual(sc.all, false); assert.ok(sc.ids.includes(ids.N3EA) && !sc.ids.includes(ids.MAZ), 'realtime status: own classes only');
  assert.strictEqual(J(G.apsViewerScope_({ email: 'hm@aps.org', role: 'headmaster' })).all, true);
});
t('Role priority: Teacher + VP → Vice Principal; "All Classes" scope sees every class; HM / VP are hidden staff like HEADMASTER_EMAILS', () => {
  const F = setup(); const { G } = F;
  assert.strictEqual(J(G.establishSessionForVerifiedClaims_({ email: TB })).user.role, 'teacher');
  G.saveHmVpAssignment(F.admin, { email: TB, role: 'VP', displayName: 'TB as VP', scope: ['MAZHALAI'] });
  const s = J(G.establishSessionForVerifiedClaims_({ email: TB })); assert.strictEqual(s.user.role, 'headmaster'); assert.strictEqual(s.user.roleLabel, 'Vice Principal');
  assert.ok(J(G.getDashboardData(F.tok(TB, 'headmaster'))).courses.every(c => nilaiOf(G, c) === 'MAZHALAI'), 'VP scope, not the teacher classes');
  G.saveHmVpAssignment(F.admin, { email: 'all.hm_aps9300@avvaiyarpadasalai.org', role: 'HM', displayName: 'All', scope: ['ALL'] });
  assert.strictEqual(J(G.getDashboardData(F.tok('all.hm_aps9300@avvaiyarpadasalai.org', 'headmaster'))).courses.length, J(G.getDashboardData(F.admin)).courses.length);
  G.addDefaultHmVpAssignments(F.admin);
  assert.strictEqual(G.isRosterHiddenStaffEmail_(HM3), true); assert.strictEqual(G.isRosterHiddenStaffEmail_(TA), false);
  G.setHmVpAssignmentStatus(F.admin, 'HM-NILAI3', false);
  assert.strictEqual(G.isRosterHiddenStaffEmail_(HM3), false, 'inactive → not hidden');
});
t('r176: Class_Access_Map — an active HM / VP with "All Classes" from Admin Control is school-wide (role VP / HM, ALL_CLASSES) like HEADMASTER_EMAILS; a limited VP is not', () => {
  const F = setup(); const { G } = F;
  const map = () => { const sh = F.env.wb.getSheetByName('Class_Access_Map'); return sh.getRange(2, 1, sh.getLastRow() - 1, 12).getValues(); };
  const rowsOf = e => map().filter(r => r[1] === e && r[9] === 'ACTIVE');
  assert.ok(rowsOf(TB).length > 0 && rowsOf(TB).every(r => r[3] === 'TEACHER' && r[8] === 'CLASS_TEACHER'), 'teacher before: own classes only');
  G.saveHmVpAssignment(F.admin, { email: TB, role: 'VP', displayName: 'School VP', scope: ['ALL'] });
  G.syncClassroomData();
  assert.ok(rowsOf(TB).length > 0 && rowsOf(TB).every(r => r[3] === 'VP' && r[8] === 'ALL_CLASSES'), JSON.stringify(rowsOf(TB).map(r => [r[3], r[8]])));
  G.saveHmVpAssignment(F.admin, { id: J(G.getHmVpAssignments(F.admin)).assignments.find(a => a.email === TB).id, email: TB, role: 'VP', displayName: 'Mazhalai VP', scope: ['MAZHALAI'] });
  G.syncClassroomData();
  assert.ok(rowsOf(TB).every(r => r[3] === 'TEACHER' && r[8] === 'CLASS_TEACHER'), 'limited VP: class rows as before');
  // HEADMASTER_EMAILS keeps HM / ALL_CLASSES (unchanged)
  assert.ok(map().filter(r => r[1] === 'hm@aps.org').every(r => r[3] === 'HM' && r[8] === 'ALL_CLASSES'));
});

t('Access Control: the new sub-tab is in the catalogue (Admin switchable, Super Admin always on); switching it off for Admin closes the server calls', () => {
  const F = setup(); const { G } = F;
  const item = G.AC_CATALOG_.find(i => i.key === 'adminControl.hmVp'); assert.ok(item); assert.strictEqual(item.parent, 'adminControl'); assert.strictEqual(item.cells, 'AYLLLLL');
  assert.strictEqual(G.apsTabAllowed_('admin', 'adminControl.hmVp'), true);
  G.saveAccessControl(F.tok('super@avvaiyarpadasalai.org', 'superadmin'), [{ role: 'admin', key: 'adminControl.hmVp', visible: false }]);
  assert.ok(/ACCESS_OFF/.test(err(() => G.getHmVpAssignments(F.admin))));
  assert.ok(Array.isArray(J(G.getHmVpAssignments(F.tok('super@avvaiyarpadasalai.org', 'superadmin'))).assignments), 'Super Admin always');
});
t('Every module uses the same scope: coverage, coverage tracking, temp teacher, tickets, assignment monitoring, exam papers, Meet link mapping', () => {
  const F = setup(); const { G, ids } = F; G.addDefaultHmVpAssignments(F.admin);
  const tk = F.tok(HM3, 'headmaster'), v = { email: HM3, role: 'headmaster' }, only3 = (list) => list.length > 0 && list.every(id => { const c = G.readAllCoursesFromCache_().find(x => String(x.id) === String(id)); return c && nilaiOf(G, c) === 'NILAI 3'; });
  const tcc = G.tccViewer_(tk); assert.strictEqual(tcc.all, false); assert.ok(only3(Object.keys(tcc.supported))); assert.strictEqual(G.tccCanUseOriginal_(tcc, ids.MAZ), false); assert.strictEqual(G.tccCanUseOriginal_(tcc, ids.N3EA), true);
  assert.strictEqual(tcc.roleLabel, 'Head Master');
  const cct = G.cctViewer_(tk); assert.strictEqual(cct.all, false); assert.ok(only3(cct.courses.map(c => c.id)));
  const ttm = G.ttmViewer_(tk); assert.strictEqual(ttm.all, false); assert.ok(only3(ttm.classes.map(c => c.id))); assert.strictEqual(ttm.anyEmail, true);
  const tkt = G.tkStudentScope_(v, G.readAllCoursesFromCache_()); assert.ok(only3(tkt.courses.map(c => c.id)));
  try { const am = G.amViewer_(tk); assert.ok(!am.all && only3(Object.keys(am.ids))); } catch (e) { assert.ok(/ACCESS_OFF|turned off|switched off|not available/i.test(String(e.message)), 'Assignment Monitoring off in the fixture: ' + e.message); }
  F.env.ctx.PropertiesService.getScriptProperties().setProperty('EXAM_QUESTION_PAPER_STUDENT_TEACHER_ACCESS', 'true');
  const qv = G.examQpViewer_(tk); assert.deepStrictEqual(J(qv.hmScope), ['NILAI 3']);
  const courses = G.readAllCoursesFromCache_(), c = id => courses.find(x => String(x.id) === id);
  assert.strictEqual(G.examQpStaffAccess_(qv, { Course_ID: ids.MAZ }, c(ids.MAZ)), null); assert.ok(G.examQpStaffAccess_(qv, { Course_ID: ids.N3EA }, c(ids.N3EA)));
  G.saveCourseMeetLinkMapping(F.admin, ids.N3EA, 'abc-defg-hij', 'n3'); G.saveCourseMeetLinkMapping(F.admin, ids.MAZ, 'xyz-abcd-efg', 'maz');
  const maps = J(G.getCourseMeetLinkMappings(tk)).map(m => m.courseId); assert.ok(maps.includes(ids.N3EA) && !maps.includes(ids.MAZ));
  assert.ok(/not in your Head Master/.test(err(() => G.saveCourseMeetLinkMapping(tk, ids.MAZ, 'aaa-bbbb-ccc', 'maz'))));
  // school-wide HM: unchanged (every class)
  const wide = G.tccViewer_(F.tok('hm@aps.org', 'headmaster')); assert.strictEqual(wide.all, true); assert.strictEqual(G.ttmViewer_(F.tok('hm@aps.org', 'headmaster')).all, true);
});
console.log(pass + ' passed' + (process.exitCode ? '' : ' — ALL HM/VP TESTS PASSED'));
