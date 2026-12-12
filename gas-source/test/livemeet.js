// Live Class Status from Google Meet (r35) + GCM - Preview server endpoint (node test/livemeet.js)
const assert = require('assert');
const { build } = require('./gradingfixture');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('ok  ' + n); } catch (e) { console.error('FAIL ' + n + '\n' + (e.stack || e)); process.exitCode = 1; } };
const J = x => JSON.parse(JSON.stringify(x));
const RealDate = Date;
const setNow = (G, iso) => { const T = new RealDate(iso).getTime(); class D extends RealDate { constructor(...a) { if (a.length) super(...a); else super(T); } static now() { return T; } } G.Date = D; };
// Friday Oct 9 2026 (EDT, -04:00). N3EF = FRI 6:30 - 8:00 PM EST: TA (+ admin, support) / JOSHUA, RAJA.
const at = hm => '2026-10-09T' + hm + ':00-04:00';
const ms = hm => new RealDate(at(hm)).getTime();
const ended = (email, from, to, code) => ({ actor: { email }, id: { time: new RealDate(ms(to)).toISOString() },
  events: [{ name: 'call_ended', parameters: [{ name: 'meeting_code', value: code || 'AAABBBBCCC' }, { name: 'duration_seconds', intValue: String((ms(to) - ms(from)) / 1000) }, { name: 'organizer_email', value: 'teachera_aps101@avvaiyarpadasalai.org' }] }] });
const TA = 'teachera_aps101@avvaiyarpadasalai.org', JO = 'joshua_aps3407@avvaiyarpadasalai.org', RA = 'raja_aps1234@avvaiyarpadasalai.org';
function setup(audit) {
  const F = build(); const { G, env } = F;
  { const sh0 = env.wb.insertSheet('__p'); const P = Object.getPrototypeOf(sh0); P.clearContents = P.clearContents || function () { this.data = []; return this; }; P.autoResizeColumns = P.autoResizeColumns || function () { return this; }; delete env.wb.sheets.__p; }
  setNow(G, at('12:00')); G.syncClassroomData();
  env.ctx.AdminReports.Activities.list = (u, app, o) => { env.stats.reportsCalls++; const s = new RealDate(o.startTime).getTime(), e = o.endTime ? new RealDate(o.endTime).getTime() : Infinity;
    return { items: (F.audit || []).filter(it => { const x = new RealDate(it.id.time).getTime(); return x >= s && x <= e; }) }; };
  F.audit = audit || [];
  F.dash = (who, role, hm, opt) => { setNow(G, at(hm)); if (!opt || !opt.keepCache) delete env.cache['aps_class_meet_live_v1']; return J(G.getDashboardData(F.tok(who, role))); };
  F.card = (d, id) => d.courses.find(c => String(c.id) === String(id));
  return F;
}

t('not in the class window: Scheduled; Saturday class on Friday stays Scheduled', () => {
  const F = setup(); const d = F.dash('admin@aps.org', 'admin', '17:00');
  assert.strictEqual(F.card(d, F.ids.N3EF).classStatusLabel, 'Scheduled');
  assert.strictEqual(F.card(d, F.ids.N3EF).classMeetDetail, null);
  const d2 = F.dash('admin@aps.org', 'admin', '18:45');
  assert.strictEqual(F.card(d2, F.ids.N3EA).classStatusLabel, 'Scheduled');
});

t('window open, nobody seen: "not started" ONLY when the live Meet check can see the class; otherwise "status not available" (r65)', () => {
  // no live Meet access (no mapped code / Meet REST refused) and no audit rows: the dashboard cannot tell
  let F = setup(); let c = F.card(F.dash('admin@aps.org', 'admin', '18:45'), F.ids.N3EF);
  assert.strictEqual(c.classStatus, 'yet_to_start');
  assert.strictEqual(c.classMeetDetail.text, 'Live Google Meet status not available for this class');
  assert.strictEqual(c.classMeetDetail.statusUnknown, true); assert.strictEqual(c.classMeetDetail.liveKnown, false);
  // before the class time: still "not started yet"
  F = setup(); c = F.card(F.dash('admin@aps.org', 'admin', '18:10'), F.ids.N3EF);
  assert.strictEqual(c.classStatus, 'scheduled'); assert.strictEqual(c.classMeetDetail.text, 'Google Meet not started yet'); assert.ok(!c.classMeetDetail.statusUnknown);
  // Meet REST can see the space and there is NO active conference → really "not started"
  F = setup(); const { G, env } = F;
  setNow(G, at('12:00')); G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  let conf = false;
  env.ctx.UrlFetchApp.fetchAll = reqs => reqs.map(r => /\/spaces\/abc-defg-hij$/.test(r.url)
    ? { getResponseCode: () => 200, getContentText: () => JSON.stringify(conf ? { name: 'spaces/x', activeConference: { conferenceRecord: 'conferenceRecords/c9' } } : { name: 'spaces/x' }) }
    : /conferenceRecords\/c9\/participants/.test(r.url) ? { getResponseCode: () => 200, getContentText: () => JSON.stringify({ participants: [{ anonymousUser: { displayName: 'Guest' } }] }) }
    : { getResponseCode: () => 403, getContentText: () => 'denied' });
  c = F.card(F.dash('admin@aps.org', 'admin', '18:45'), F.ids.N3EF);
  assert.strictEqual(c.classMeetDetail.text, 'Google Meet not started yet'); assert.strictEqual(c.classMeetDetail.liveKnown, true); assert.ok(!c.classMeetDetail.statusUnknown);
  // conference running but nobody identifiable (anonymous / not signed in) → "running", not "not started"
  conf = true;
  c = F.card(F.dash('admin@aps.org', 'admin', '18:48'), F.ids.N3EF);
  // r171: Google says the Meet is running in class time and nobody in it matches the roster (a guest) -> Class Started, people "not known"
  assert.strictEqual(c.classStatusLabel, 'Class Started');
  assert.strictEqual(c.classMeetDetail.text, 'Google Meet is running — class started (Google does not show who is in this Meet)'); assert.strictEqual(c.classMeetDetail.statusUnknown, true);
  assert.strictEqual(G.apsClassLiveBox_(c).tone, 'unknown', 'grey, never a false red');
  // MEET_RUNNING_COUNTS_AS_STARTED=false: the r167 wording, still Yet to Start
  F = setup(); { const G3 = F.G, e3 = F.env; setNow(G3, at('12:00')); G3.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
    e3.props.MEET_RUNNING_COUNTS_AS_STARTED = 'false'; e3.ctx.UrlFetchApp.fetchAll = env.ctx.UrlFetchApp.fetchAll;
    c = F.card(F.dash('admin@aps.org', 'admin', '18:48'), F.ids.N3EF);
    assert.strictEqual(c.classStatus, 'yet_to_start'); assert.strictEqual(c.classMeetDetail.text, 'Google Meet is running — 1 in the call, not matched to this class roster'); }
});

t('r167: running Meet whose people Google cannot resolve to an e-mail -> matched by display name to the roster -> Class Started', () => {
  const F = setup(); const { G, env } = F;
  setNow(G, at('12:00'));
  G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  env.ctx.AdminDirectory.Users.get = () => { throw new Error('Resource Not Found: userKey'); };
  let partCode = 200;
  const iso = hm => new RealDate(ms(hm)).toISOString();
  env.ctx.UrlFetchApp.fetchAll = reqs => reqs.map(r => {
    if (/\/spaces\/abc-defg-hij$/.test(r.url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ name: 'spaces/x', activeConference: { conferenceRecord: 'conferenceRecords/c5' } }) };
    if (/conferenceRecords\/c5\/participants/.test(r.url)) return { getResponseCode: () => partCode, getContentText: () => partCode === 200 ? JSON.stringify({ participants: [
      { signedinUser: { user: 'users/X1', displayName: 'TEACHER  A' }, earliestStartTime: iso('18:31') },
      { signedinUser: { user: 'users/X2', displayName: 'joshua kumar' }, earliestStartTime: iso('18:32') },
      { anonymousUser: { displayName: 'Raja' }, earliestStartTime: iso('18:33') },
      { anonymousUser: { displayName: 'Somebody Else' }, earliestStartTime: iso('18:33') }] }) : '{"error":{"message":"The caller does not have permission"}}' };
    return { getResponseCode: () => 403, getContentText: () => 'denied' }; });
  let c = F.card(F.dash('admin@aps.org', 'admin', '18:45'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started', c.classMeetDetail && c.classMeetDetail.text);
  assert.ok(c.classMeetDetail.sources.indexOf('Google Meet (live, by name)') > -1, JSON.stringify(c.classMeetDetail.sources));
  assert.ok(c.teachers.find(x => x.email === TA).inMeet, 'teacher lit');
  assert.ok(c.students.find(x => x.email === JO).inMeet && c.students.find(x => x.email === RA).inMeet, 'students lit');
  assert.strictEqual(c.classMeetDetail.studentsJoined, 2);
  let dg = JSON.parse(env.props.getProperty ? env.props.getProperty('classMeetLiveDiagnostic') : G.PropertiesService.getScriptProperties().getProperty('classMeetLiveDiagnostic'));
  assert.deepStrictEqual(J(dg.part), { calls: 1, failed: 0, people: 4, byEmail: 0, byName: 3, notMatched: 1, lastError: '' });
  // the participant list itself refused: say so, and record why
  const F2 = setup(); const G2 = F2.G, e2 = F2.env;
  setNow(G2, at('12:00'));
  G2.saveCourseMeetLinkMapping(F2.tok('admin@aps.org', 'admin'), F2.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  e2.ctx.UrlFetchApp.fetchAll = env.ctx.UrlFetchApp.fetchAll; partCode = 403;
  c = F2.card(F2.dash('admin@aps.org', 'admin', '18:45'), F2.ids.N3EF);
  // r171: list refused but the Meet is running in class time -> Class Started (grey people box), reason recorded
  assert.strictEqual(c.classStatusLabel, 'Class Started');
  assert.strictEqual(c.classMeetDetail.text, 'Google Meet is running — class started (Google does not show who is in this Meet)');
  dg = JSON.parse(G2.PropertiesService.getScriptProperties().getProperty('classMeetLiveDiagnostic'));
  assert.strictEqual(dg.part.failed, 1); assert.ok(/^HTTP 403 for abc-defg-hij: .*caller does not have permission/.test(dg.part.lastError), dg.part.lastError);
});

t('r167: a display name shared by two roster people is never guessed', () => {
  const F = setup(); const { G } = F;
  const c = { teachers: [{ name: 'Raja', email: TA }], students: [{ name: 'RAJA', email: RA }, { name: 'Joshua Kumar', email: JO }] };
  assert.strictEqual(G.classMeetNameMatch_(c, 'raja'), '');
  assert.strictEqual(G.classMeetNameMatch_(c, ' Joshua   KUMAR '), JO);
  assert.strictEqual(G.classMeetNameMatch_(c, 'Jo'), '');
  assert.strictEqual(G.classMeetNameMatch_(c, ''), '');
  // r168: Meet shows "Visali S [TCS]" / "APS - Name" while the roster has the clean name
  const c2 = { teachers: [{ name: 'Visali S', email: TA }], students: [{ name: 'Joshua Kumar', email: JO }] };
  assert.strictEqual(G.classMeetNameMatch_(c2, 'Visali S [TCS]'), TA);
  assert.strictEqual(G.classMeetNameMatch_(c2, 'Visali S - TTS'), TA);
  assert.strictEqual(G.classMeetNameMatch_(c2, 'APS - Joshua Kumar'), JO);
});

t('r171: name match drops "(Teacher Role)" and a role after " - "; an HM / VP account counts only as the class teacher with the same name', () => {
  const F = setup(); const { G } = F;
  const c = { teachers: [{ name: 'Kalaivani Ganapathi (Teacher Role)', email: TA }], students: [{ name: 'Joshua Kumar', email: JO }] };
  assert.strictEqual(G.classMeetNameMatch_(c, 'Kalaivani Ganapathi'), TA);
  assert.strictEqual(G.classMeetNameMatch_(c, 'APS - Kalaivani Ganapathi - Headmaster Nilai 1', true), TA);
  assert.strictEqual(G.classMeetNameMatch_(c, 'APS - Joshua Kumar - Vice Principal', true), '', 'teachers only');
  assert.strictEqual(G.classMeetNameMatch_(c, 'APS - Premananth Ramasamy - Vice Principal', true), '');
});

t('r171: a refused participant list (403) is not asked again for 30 min; the class still shows Class Started', () => {
  const F = setup(); const { G, env } = F;
  env.props.MEET_SKIP_STARTED_CLASSES = 'false'; // count every check
  setNow(G, at('12:00')); G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  let parts = 0;
  env.ctx.UrlFetchApp.fetchAll = reqs => reqs.map(r => {
    if (/\/spaces\/abc-defg-hij$/.test(r.url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ name: 'spaces/x', activeConference: { conferenceRecord: 'conferenceRecords/c4' } }) };
    if (/conferenceRecords\/c4\/participants/.test(r.url)) { parts++; return { getResponseCode: () => 403, getContentText: () => '{"error":{"message":"The caller does not have permission"}}' }; }
    return { getResponseCode: () => 403, getContentText: () => 'denied' }; });
  let c = F.card(F.dash('admin@aps.org', 'admin', '18:35'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started'); assert.strictEqual(parts, 1);
  for (const hm of ['18:40', '18:50', '19:00']) { c = F.card(F.dash('admin@aps.org', 'admin', hm), F.ids.N3EF); assert.strictEqual(c.classStatusLabel, 'Class Started', hm); }
  assert.strictEqual(parts, 1, 'not asked again within 30 min');
  F.card(F.dash('admin@aps.org', 'admin', '19:06'), F.ids.N3EF);
  assert.strictEqual(parts, 2, 'asked again after 30 min');
});

t('r172: running Meet with an EMPTY participant list -> Class Started; a settled class stays Class Started when the started mark was not saved', () => {
  const F = setup(); const { G, env } = F;
  setNow(G, at('12:00')); G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  let spaces = 0;
  env.ctx.UrlFetchApp.fetchAll = reqs => reqs.map(r => {
    if (/\/spaces\/abc-defg-hij$/.test(r.url)) { spaces++; return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ name: 'spaces/x', activeConference: { conferenceRecord: 'conferenceRecords/c3' } }) }; }
    if (/conferenceRecords\/c3\/participants/.test(r.url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({}) };
    return { getResponseCode: () => 403, getContentText: () => 'denied' }; });
  let c = F.card(F.dash('admin@aps.org', 'admin', '18:40'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started', c.classMeetDetail && c.classMeetDetail.text);
  assert.strictEqual(c.classMeetDetail.text, 'Google Meet is running — class started (Google does not show who is in this Meet)');
  // the caller did not keep the started mark (e.g. a preview path) -> the settled class must still be Class Started
  for (const hm of ['18:42', '18:44', '18:46']) {
    delete env.props.classStartedMarkMap;
    c = F.card(F.dash('admin@aps.org', 'admin', hm), F.ids.N3EF);
    assert.strictEqual(c.classStatusLabel, 'Class Started', hm + ': ' + (c.classMeetDetail && c.classMeetDetail.text));
    assert.ok(!/status not available/.test(c.classMeetDetail.text), c.classMeetDetail.text);
  }
});

t('r168: a Meet user id found once is remembered (6 h) — the next check does not ask the Directory again', () => {
  const F = setup(); const { G, env } = F;
  setNow(G, at('12:00'));
  G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  let dir = 0; env.ctx.AdminDirectory.Users.get = id => { dir++; return { primaryEmail: { TA: TA, UJ: JO }[id] }; };
  env.ctx.UrlFetchApp.fetchAll = reqs => reqs.map(r => {
    if (/\/spaces\/abc-defg-hij$/.test(r.url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ name: 'spaces/x', activeConference: { conferenceRecord: 'conferenceRecords/c7' } }) };
    if (/conferenceRecords\/c7\/participants/.test(r.url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ participants: [
      { signedinUser: { user: 'users/TA' }, earliestStartTime: new RealDate(ms('18:31')).toISOString() }, { signedinUser: { user: 'users/UJ' }, earliestStartTime: new RealDate(ms('18:32')).toISOString() }] }) };
    return { getResponseCode: () => 403, getContentText: () => 'denied' }; });
  let c = F.card(F.dash('admin@aps.org', 'admin', '18:40'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started'); assert.ok(dir >= 2); const first = dir;
  c = F.card(F.dash('admin@aps.org', 'admin', '18:42'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started'); assert.ok(dir - first <= first - 2, 'no new Directory lookups for the Meet people (' + first + ' -> ' + dir + ')');
});

t('r169: once Class Started, the teacher / students seen stay in Meet for that class — a later check that sees nobody never turns it red', () => {
  const F = setup(); const { G, env } = F;
  setNow(G, at('12:00'));
  G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  env.ctx.AdminDirectory.Users.get = id => ({ primaryEmail: { TA: TA, UJ: JO }[id] });
  let mode = 'people';
  env.ctx.UrlFetchApp.fetchAll = reqs => reqs.map(r => {
    if (/\/spaces\/abc-defg-hij$/.test(r.url)) return { getResponseCode: () => mode === 'down' ? 500 : 200, getContentText: () => JSON.stringify(mode === 'over' ? { name: 'spaces/x' } : { name: 'spaces/x', activeConference: { conferenceRecord: 'conferenceRecords/c8' } }) };
    if (/conferenceRecords\/c8\/participants/.test(r.url)) return { getResponseCode: () => mode === 'refused' ? 403 : 200, getContentText: () => JSON.stringify(mode === 'people' ? { participants: [
      { signedinUser: { user: 'users/TA' }, earliestStartTime: new RealDate(ms('18:28')).toISOString() }, { signedinUser: { user: 'users/UJ' }, earliestStartTime: new RealDate(ms('18:29')).toISOString() }] } : { participants: [] }) };
    return { getResponseCode: () => 403, getContentText: () => 'denied' }; });
  const box = c => G.apsClassLiveBox_(c);
  let c = F.card(F.dash('admin@aps.org', 'admin', '18:35'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started'); assert.strictEqual(box(c).tone, 'ok');
  for (const [m, hm] of [['refused', '18:40'], ['people0', '18:45'], ['down', '18:50']]) {
    mode = m; c = F.card(F.dash('admin@aps.org', 'admin', hm), F.ids.N3EF);
    assert.strictEqual(c.classStatusLabel, 'Class Started', m);
    assert.ok(c.teachers.find(x => x.email === TA).inMeet && c.students.find(x => x.email === JO).inMeet, m + ': still in Meet');
    assert.strictEqual(box(c).tone, 'ok', m + ': ' + box(c).line1); assert.ok(/Teacher in Meet · 👥 1 of/.test(box(c).line1), box(c).line1);
    assert.ok(/^Teacher joined 6:28 PM · 1 student joined$/.test(c.classMeetDetail.text), c.classMeetDetail.text);
  }
  // the Meet really ended (Google: no active conference) -> Class Ended, nobody lit
  mode = 'over'; c = F.card(F.dash('admin@aps.org', 'admin', '19:00'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Ended'); assert.ok(!c.teachers.find(x => x.email === TA).inMeet);
});

t('r170: a started class with its teacher seen is not re-checked with Google in class time (no participant / Directory / audit call; one light Meet check per 10 min), stays green; from the end time checked as before', () => {
  const F = setup(); const { G, env } = F;
  setNow(G, at('12:00'));
  G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  let dir = 0, spaces = 0, parts = 0, audit = 0, running = true;
  env.ctx.AdminDirectory.Users.get = id => { if (id === 'TA' || id === 'UJ') dir++; return { primaryEmail: { TA: TA, UJ: JO }[id] }; };
  const list0 = env.ctx.AdminReports.Activities.list; env.ctx.AdminReports.Activities.list = (...x) => { audit++; return list0(...x); };
  const fetcher = reqs => reqs.map(r => {
    if (/\/spaces\/abc-defg-hij$/.test(r.url)) { spaces++; return { getResponseCode: () => 200, getContentText: () => JSON.stringify(running ? { name: 'spaces/x', activeConference: { conferenceRecord: 'conferenceRecords/c6' } } : { name: 'spaces/x' }) }; }
    if (/conferenceRecords\/c6\/participants/.test(r.url)) { parts++; return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ participants: [
      { signedinUser: { user: 'users/TA' }, earliestStartTime: new RealDate(ms('18:28')).toISOString() }, { signedinUser: { user: 'users/UJ' }, earliestStartTime: new RealDate(ms('18:29')).toISOString() }] }) }; }
    return { getResponseCode: () => 403, getContentText: () => 'denied' }; });
  env.ctx.UrlFetchApp.fetchAll = fetcher;
  let c = F.card(F.dash('admin@aps.org', 'admin', '18:35'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started');
  const s0 = spaces, p0 = parts, d0 = dir, a0 = audit;
  for (const hm of ['18:36', '18:38', '18:41', '18:44', '18:47', '18:50', '18:53', '18:56', '18:59']) {
    c = F.card(F.dash('admin@aps.org', 'admin', hm), F.ids.N3EF);
    assert.strictEqual(c.classStatusLabel, 'Class Started', hm); assert.strictEqual(G.apsClassLiveBox_(c).tone, 'ok', hm);
    assert.ok(c.teachers.find(x => x.email === TA).inMeet && c.students.find(x => x.email === JO).inMeet, hm);
  }
  assert.strictEqual(parts, p0, 'no participant list for the started class'); assert.strictEqual(dir, d0, 'no Directory lookup');
  assert.ok(spaces - s0 <= 2, 'at most one light Meet check per 10 min: ' + (spaces - s0)); // before r170: 9 spaces + 9 participant calls
  const dg = JSON.parse(G.PropertiesService.getScriptProperties().getProperty('classMeetLiveDiagnostic'));
  assert.strictEqual(dg.rest.settled, 1); // (the audit-log query is skipped only when EVERY class in its window is settled — this fixture has 112)
  // teacher ends the Meet early: the next light check (<= 10 min) sees it -> Class Ended
  running = false;
  c = F.card(F.dash('admin@aps.org', 'admin', '19:15'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Ended', c.classMeetDetail && c.classMeetDetail.text);
  // MEET_SKIP_STARTED_CLASSES=false: every check as before
  const F2 = setup(); const G2 = F2.G; G2.PropertiesService.getScriptProperties().setProperty('MEET_SKIP_STARTED_CLASSES', 'false');
  setNow(G2, at('12:00')); G2.saveCourseMeetLinkMapping(F2.tok('admin@aps.org', 'admin'), F2.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  F2.env.ctx.AdminDirectory.Users.get = env.ctx.AdminDirectory.Users.get; F2.env.ctx.UrlFetchApp.fetchAll = fetcher; running = true;
  F2.card(F2.dash('admin@aps.org', 'admin', '18:35'), F2.ids.N3EF); const p1 = parts;
  F2.card(F2.dash('admin@aps.org', 'admin', '18:40'), F2.ids.N3EF);
  assert.ok(parts > p1, 'MEET_SKIP_STARTED_CLASSES=false: re-checked');
});

t('teacher + student joined BEFORE the scheduled start -> Class Started (was stuck on Scheduled)', () => {
  const F = setup([ended(JO, '18:12', '18:20')]);
  F.G.recordMeetJoinClick(F.tok(TA, 'teacher'), F.ids.N3EF); // needs the clock inside the window
  setNow(F.G, at('18:15')); assert.strictEqual(F.G.recordMeetJoinClick(F.tok(TA, 'teacher'), F.ids.N3EF).recorded, true);
  const c = F.card(F.dash('admin@aps.org', 'admin', '18:22'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started');
  assert.ok(/^Teacher joined 6:15 PM · 1 student joined$/.test(c.classMeetDetail.text), c.classMeetDetail.text);
  assert.deepStrictEqual(c.classMeetDetail.sources.sort(), ['Dashboard Join', 'Meet audit log']);
  assert.ok(c.teachers.find(x => x.email === TA).inMeet && c.students.find(x => x.email === JO).inMeet && !c.students.find(x => x.email === RA).inMeet);
});

t('teacher only -> waiting for students (not Started); students only -> waiting for the teacher', () => {
  const F = setup([ended(TA, '18:31', '18:40')]);
  let c = F.card(F.dash('admin@aps.org', 'admin', '18:45'), F.ids.N3EF);
  assert.strictEqual(c.classStatus, 'yet_to_start'); assert.ok(/teacher joined 6:31 PM, waiting for students/.test(c.classMeetDetail.text), c.classMeetDetail.text);
  F.audit = [ended(JO, '18:31', '18:40'), ended(RA, '18:33', '18:41')];
  c = F.card(F.dash('admin@aps.org', 'admin', '18:46'), F.ids.N3EF);
  assert.strictEqual(c.classStatus, 'yet_to_start'); assert.strictEqual(c.classMeetDetail.text, '2 students in Meet — waiting for the teacher');
});

t('support / admin / HM accounts never count as the class teacher or students', () => {
  const F = setup([ended('support@avvaiyarpadasalai.org', '18:31', '18:40'), ended('admin@aps.org', '18:31', '18:41'), ended(JO, '18:31', '18:42')]);
  setNow(F.G, at('18:40'));
  assert.strictEqual(F.G.recordMeetJoinClick(F.tok('admin@aps.org', 'admin'), F.ids.N3EF).recorded, false);
  assert.strictEqual(F.G.recordMeetJoinClick(F.tok('meena_aps5555@avvaiyarpadasalai.org', 'student'), F.ids.N3EF).recorded, false, 'not on this roster');
  const c = F.card(F.dash('admin@aps.org', 'admin', '18:50'), F.ids.N3EF);
  assert.strictEqual(c.classStatus, 'yet_to_start');
});

t('started, then quiet after the scheduled end -> Class Ended (sticky); still active after end -> stays Started', () => {
  const F = setup([ended(TA, '18:29', '19:58'), ended(JO, '18:30', '19:57')]);
  let c = F.card(F.dash('admin@aps.org', 'admin', '19:59'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started');
  c = F.card(F.dash('admin@aps.org', 'admin', '20:05'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started', 'within the 10-minute grace');
  F.audit.push(ended(RA, '19:50', '20:06'));
  c = F.card(F.dash('admin@aps.org', 'admin', '20:12'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started', 'activity at 8:06 keeps it running');
  c = F.card(F.dash('admin@aps.org', 'admin', '20:17'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Ended'); assert.ok(/^Class ended around 8:06 PM$/.test(c.classMeetDetail.text), c.classMeetDetail.text);
  F.audit.push(ended(RA, '20:10', '20:18'));
  c = F.card(F.dash('admin@aps.org', 'admin', '20:20'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Ended', 'ended is sticky for the occurrence');
  assert.ok(!c.teachers.some(x => x.inMeet && x.email === TA));
});

t('never started and the class time passed -> Class Ended with "No Google Meet activity"', () => {
  const F = setup(); const c = F.card(F.dash('admin@aps.org', 'admin', '20:15'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Ended'); assert.strictEqual(c.classMeetDetail.text, 'No Google Meet activity was detected for this class today');
});

t('Google Meet REST (live): active conference with teacher + student -> Started; conference over -> Ended early', () => {
  const F = setup(); const { G, env } = F;
  setNow(G, at('12:00'));
  G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  let live = true; let fetches = 0;
  env.ctx.AdminDirectory.Users.get = id => ({ primaryEmail: { TA: TA, UJ: JO }[id] });
  env.ctx.UrlFetchApp.fetchAll = reqs => reqs.map(r => { fetches++;
    if (/\/spaces\/abc-defg-hij$/.test(r.url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify(live ? { name: 'spaces/x', activeConference: { conferenceRecord: 'conferenceRecords/c1' } } : { name: 'spaces/x' }) };
    if (/conferenceRecords\/c1\/participants/.test(r.url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ participants: [
      { signedinUser: { user: 'users/TA' }, earliestStartTime: new RealDate(ms('18:27')).toISOString() }, { signedinUser: { user: 'users/UJ' }, earliestStartTime: new RealDate(ms('18:29')).toISOString() }] }) };
    return { getResponseCode: () => 403, getContentText: () => 'denied' }; });
  let c = F.card(F.dash('admin@aps.org', 'admin', '18:35'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Started');
  assert.strictEqual(c.classMeetDetail.liveNow, true); assert.ok(c.classMeetDetail.sources.indexOf('Google Meet (live)') > -1);
  assert.ok(c.teachers.find(x => x.email === TA).inMeet);
  live = false;
  c = F.card(F.dash('admin@aps.org', 'admin', '19:10'), F.ids.N3EF);
  assert.strictEqual(c.classStatusLabel, 'Class Ended', 'teacher closed the Meet early');
  assert.ok(fetches > 0);
});

t('Meet REST refusal is re-checked after 45 s (r65; was 6 h), only for refused codes; success clears it; the audit log still works', () => {
  const F = setup([ended(TA, '18:29', '18:40'), ended(JO, '18:30', '18:41')]); const { G, env } = F;
  setNow(G, at('12:00')); G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  env.props.MEET_SKIP_STARTED_CLASSES = 'false'; // r170: this test is about re-checking refused codes, so started classes are re-checked too
  let fetches = 0, allow = false;
  env.ctx.UrlFetchApp.fetchAll = reqs => reqs.map(r => { if (/\/spaces\//.test(r.url)) fetches++;
    return allow && /\/spaces\/abc-defg-hij$/.test(r.url) ? { getResponseCode: () => 200, getContentText: () => JSON.stringify({ name: 'spaces/x' }) }
      : { getResponseCode: () => 403, getContentText: () => '{"error":{"code":403,"message":"The caller does not have permission"}}' }; });
  assert.strictEqual(F.card(F.dash('admin@aps.org', 'admin', '18:45'), F.ids.N3EF).classStatusLabel, 'Class Started', 'audit log still works');
  let dg = JSON.parse(env.props.classMeetLiveDiagnostic);
  assert.strictEqual(dg.rest.noAccess, 1); assert.strictEqual(dg.rest.retrySeconds, 45);
  assert.ok(/^HTTP 403 for abc-defg-hij: .*caller does not have permission/.test(dg.rest.lastError), dg.rest.lastError);
  const tk = F.tok('admin@aps.org', 'admin');
  setNow(G, '2026-10-09T18:45:30-04:00'); const n = fetches; G.refreshClassMeetLiveStatus(tk);
  assert.strictEqual(fetches, n, 'within 45 s: not re-checked'); assert.strictEqual(JSON.parse(env.props.classMeetLiveDiagnostic).rest.skipped, 1);
  setNow(G, '2026-10-09T18:45:50-04:00'); G.refreshClassMeetLiveStatus(tk);
  assert.strictEqual(fetches, n + 1, 'after 45 s: re-checked');
  allow = true; setNow(G, '2026-10-09T18:46:40-04:00'); G.refreshClassMeetLiveStatus(tk);
  dg = JSON.parse(env.props.classMeetLiveDiagnostic); assert.strictEqual(dg.rest.ok, 1); assert.strictEqual(dg.rest.noAccess, 0);
  setNow(G, '2026-10-09T18:46:50-04:00'); const n2 = fetches; G.refreshClassMeetLiveStatus(tk);
  assert.strictEqual(fetches, n2 + 1, 'readable code checked every refresh');
  env.props.MEET_REST_RETRY_SECONDS = '300'; allow = false; setNow(G, '2026-10-09T18:47:00-04:00'); G.refreshClassMeetLiveStatus(tk);
  setNow(G, '2026-10-09T18:48:00-04:00'); const n3 = fetches; G.refreshClassMeetLiveStatus(tk);
  assert.strictEqual(fetches, n3, 'MEET_REST_RETRY_SECONDS is configurable');
});

t('45-second live check only during class time (start → end); before start / after end: no Meet calls, 120 s cadence', () => {
  const F = setup(); const { G, env } = F;
  setNow(G, at('12:00')); G.saveCourseMeetLinkMapping(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'https://meet.google.com/abc-defg-hij', 'N3EF');
  let spaces = 0; env.ctx.UrlFetchApp.fetchAll = reqs => reqs.map(r => { if (/\/spaces\//.test(r.url)) spaces++; return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ name: 'spaces/x' }) }; });
  F.dash('admin@aps.org', 'admin', '18:15'); // FRI 6:30 class: inside the early window, before class time
  let dg = JSON.parse(env.props.classMeetLiveDiagnostic);
  assert.strictEqual(spaces, 0, 'no Meet call before class time'); assert.strictEqual(dg.refreshSeconds, 120); assert.ok(dg.rest.outsideClassTime >= 1);
  F.dash('admin@aps.org', 'admin', '18:31');
  dg = JSON.parse(env.props.classMeetLiveDiagnostic);
  assert.strictEqual(spaces, 1, 'class time: checked'); assert.strictEqual(dg.refreshSeconds, 45);
  F.dash('admin@aps.org', 'admin', '20:10'); // after 8:00 PM end, still in the late window
  dg = JSON.parse(env.props.classMeetLiveDiagnostic);
  assert.strictEqual(spaces, 1, 'no Meet call for this class after its class time'); assert.ok(dg.rest.outsideClassTime >= 1);
  assert.strictEqual(dg.refreshSeconds, 45, 'the FRI 7:30 - 9:00 PM class is still in class time, so the cadence stays 45 s');
});

t('diagnostic: written even when no class is in its Meet window (throttled), and returned to GCM - Preview (Admin)', () => {
  const F = setup(); const { G, env } = F;
  delete env.props.classMeetLiveDiagnostic; F.dash('admin@aps.org', 'admin', '15:00');
  const dg = JSON.parse(env.props.classMeetLiveDiagnostic);
  assert.strictEqual(dg.classesInWindow, 0); assert.ok(/No class is inside its Google Meet window/.test(dg.note));
  env.props.classMeetLiveDiagnostic = 'x'; F.dash('admin@aps.org', 'admin', '15:01', { keepCache: true });
  assert.strictEqual(env.props.classMeetLiveDiagnostic, 'x', 'not rewritten on every request');
  env.props.classMeetLiveDiagnostic = JSON.stringify({ at: 'a', classesInWindow: 3, rest: { ok: 1, noAccess: 2 } });
  setNow(G, at('15:02')); const g = J(G.getMeetPreviewData(F.tok('admin@aps.org', 'admin')));
  assert.deepStrictEqual(g.liveDiag, { at: 'a', classesInWindow: 3, rest: { ok: 1, noAccess: 2 } });
});

t('refresh is throttled (one live check per 45 s — r65, was 2 min — shared by every viewer; MEET_LIVE_REFRESH_SECONDS overrides)', () => {
  const F = setup([ended(TA, '18:29', '18:40')]); const { env, G } = F;
  const dashAt = (who, role, iso) => { setNow(G, iso); return J(G.getDashboardData(F.tok(who, role))); };
  F.dash('admin@aps.org', 'admin', '18:45'); const n = env.stats.reportsCalls;
  dashAt(JO, 'student', '2026-10-09T18:45:20-04:00');
  dashAt(TA, 'teacher', '2026-10-09T18:45:40-04:00');
  assert.strictEqual(env.stats.reportsCalls, n, 'within 45 s: one shared check');
  dashAt('admin@aps.org', 'admin', '2026-10-09T18:45:50-04:00');
  assert.strictEqual(env.stats.reportsCalls, n + 1, 'after 45 s: refreshed');
  env.props.MEET_LIVE_REFRESH_SECONDS = '120';
  dashAt('admin@aps.org', 'admin', '2026-10-09T18:47:00-04:00');
  assert.strictEqual(env.stats.reportsCalls, n + 1, 'configurable');
  dashAt('admin@aps.org', 'admin', '2026-10-09T18:47:50-04:00'); assert.strictEqual(env.stats.reportsCalls, n + 2, '120 s later');
  env.props.MEET_LIVE_REFRESH_SECONDS = '5'; dashAt('admin@aps.org', 'admin', '2026-10-09T18:48:05-04:00');
  assert.strictEqual(env.stats.reportsCalls, n + 2, 'never below 30 s');
});

t('join click outside the class window is ignored; manual Cancel still wins over live status', () => {
  const F = setup([ended(TA, '18:29', '18:40'), ended(JO, '18:30', '18:41')]);
  setNow(F.G, at('15:00')); assert.strictEqual(F.G.recordMeetJoinClick(F.tok(TA, 'teacher'), F.ids.N3EF).recorded, false);
  setNow(F.G, at('18:00')); F.G.setClassStatusManual(F.tok('admin@aps.org', 'admin'), F.ids.N3EF, 'cancel');
  assert.strictEqual(F.card(F.dash('admin@aps.org', 'admin', '18:45'), F.ids.N3EF).classStatusLabel, 'Class Cancelled');
});

t('GCM - Preview: Admin / Super Admin only; HM, VP-teacher, Teacher, Student, BOD rejected on a direct call', () => {
  const F = setup(); const { G } = F;
  setNow(G, at('18:45'));
  assert.ok(Array.isArray(G.getMeetPreviewData(F.tok('admin@aps.org', 'admin')).items));
  assert.ok(Array.isArray(G.getMeetPreviewData(F.tok('sa@aps.org', 'superadmin')).items));
  [['hm@aps.org', 'headmaster'], [TA, 'teacher'], [JO, 'student'], ['bod@aps.org', 'vcfo_amchsts_bod'], ['x@aps.org', 'authorized']].forEach(([e, r]) =>
    assert.throws(() => G.getMeetPreviewData(F.tok(e, r)), /Access denied/, r));
  assert.throws(() => G.getMeetPreviewData('bogus'));
});

t('GCM - Preview: AY26-27 only, no Classroom API calls, LIVE first, Primary Teacher + live text reused', () => {
  const F = setup([ended(TA, '18:29', '18:40'), ended(JO, '18:30', '18:41')]); const { G, cls } = F;
  setNow(G, at('18:45')); delete F.env.cache['aps_class_meet_live_v1'];
  const before = J(cls.calls);
  const d = J(G.getMeetPreviewData(F.tok('admin@aps.org', 'admin')));
  assert.deepStrictEqual(J(cls.calls), before, 'cache only');
  assert.ok(!d.items.some(x => x.id === '9999'), 'AY25-26 excluded');
  assert.strictEqual(d.items[0].status, 'LIVE');
  const n3 = d.items.find(x => String(x.id) === F.ids.N3EF);
  assert.strictEqual(n3.status, 'LIVE'); assert.strictEqual(n3.classStatusLabel, 'Class Started'); assert.ok(/Teacher joined/.test(n3.meetDetail));
  const ranks = { LIVE: 0, UPCOMING: 1, COMPLETED: 2, RESCHEDULED: 3, CANCELLED: 3 };
  for (let i = 1; i < d.items.length; i++) assert.ok(ranks[d.items[i - 1].status] <= ranks[d.items[i].status], 'sorted by status');
  assert.ok(!JSON.stringify(d).includes('@'), 'no email addresses in the GCM payload');
});

console.log(pass + ' passed');
