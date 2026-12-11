// r162: 🎮 Kahoot Games — server tests with the REAL pdf-lib bundle (PdfLib.gs) and real APS Nilai PDFs (node test/kahoot.js)
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const { makeContext } = require('./gasmock');
const J = x => JSON.parse(JSON.stringify(x));
const tests = []; const t = (name, fn) => tests.push([name, fn]);
function fixedDate(iso) { let NOW = new Date(iso).getTime(); class D extends Date { constructor(...a) { if (a.length === 0) super(NOW); else super(...a); } static now() { return NOW; } static set(i) { NOW = new Date(i).getTime(); } } return D; }
const D = fixedDate('2026-12-11T20:00:00Z'); // Fri 12/11/2026 3:00 PM EST
const env = makeContext({ Date: D, props: {} });
const PDF = n => Array.from(fs.readFileSync(__dirname + '/kahoot/' + n));
const drive = { N1: { name: 'APS_AssignmentLink_Nilai1.pdf', bytes: PDF('APS_AssignmentLink_Nilai1.pdf'), updated: '2026-09-20T10:00:00Z' },
  N3: { name: 'APS_AssignmentLink_Niali3.pdf', bytes: PDF('APS_AssignmentLink_Niali3.pdf'), updated: '2024-10-28T10:00:00Z' },
  MZ: { name: 'APS_AssignmentLink_Mazhalai.pdf', bytes: PDF('APS_AssignmentLink_Mazhalai.pdf'), updated: '2024-10-29T10:00:00Z' }, reads: 0 };
const ID = { N1: '1SDUB-zv0BXRLQA16a69c7x_ZufkF8uo-', N3: '1wdyyMARxRWF6GlBBxQAEbTyjV_pJFTr1', MZ: '1GucUdAtf01NGxXu-poAKPs01R0FdLfLV', BAD: '1bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', GONE: '1ggggggggggggggggggggggggggggggggg' };
const byId = { [ID.N1]: 'N1', [ID.N3]: 'N3', [ID.MZ]: 'MZ', [ID.BAD]: 'BAD' };
env.ctx.DriveApp = { getFileById: id => { const f = drive[byId[id]]; if (!f) throw new Error('No item with the given ID could be found. Access denied.');
  return { getName: () => f.name, getLastUpdated: () => new Date(f.updated), getBlob: () => ({ getBytes: () => { drive.reads++; return f.bytes.slice(); } }) }; } };
['Array', 'Object', 'String', 'Number', 'RegExp', 'Error', 'JSON', 'Math', 'parseInt', 'isFinite', 'encodeURIComponent'].forEach(k => delete env.ctx[k]);
vm.runInContext(fs.readFileSync(__dirname + '/../Code.gs', 'utf8') + '\n' + fs.readFileSync(__dirname + '/../PdfLib.gs', 'utf8'), env.ctx, { filename: 'Code.gs+PdfLib.gs' });
const G = env.ctx;
const DOM = '@avvaiyarpadasalai.org';
const COURSES = [
  { id: 'C1', name: 'NILAI 1 - EA | FRI 6:30 - 8:00 PM EST | AY26-27', teachers: [{ name: 'Teacher One', email: 'tone_aps801' + DOM }], students: [{ name: 'Migali R', email: 'migali_aps3427' + DOM }, { name: 'Kavin S', email: 'kavin_aps213' + DOM }] },
  { id: 'C3', name: 'NILAI 3 - EH | FRI 6:30 - 8:00 PM EST | AY26-27', teachers: [{ name: 'Teacher Three', email: 'tthree_aps803' + DOM }], students: [{ name: 'Nila P', email: 'nila_aps2356' + DOM }] },
  { id: 'CM', name: 'MAZHALAI - ED | FRI 6:30 - 8:00 PM EST | AY26-27', teachers: [{ name: 'Teacher M', email: 'tm_aps804' + DOM }], students: [{ name: 'Arun K', email: 'arun_aps1111' + DOM }] },
  { id: 'CT', name: 'THULIR - TA | SAT 12:00 - 1:30 PM EST | AY26-27', teachers: [{ name: 'Teacher T', email: 'tt_aps805' + DOM }], students: [{ name: 'Thulir Kid', email: 'thulir_aps1212' + DOM }] },
  { id: 'OLD', name: 'NILAI 3 - EA | FRI 6:30 - 8:00 PM EST | AY25-26', teachers: [], students: [{ name: 'Migali R', email: 'migali_aps3427' + DOM }] }
];
const cs = env.wb.insertSheet('Courses'); cs.data[0] = new Array(18).fill('h');
COURSES.forEach((c, i) => { const row = new Array(18).fill(''); row[0] = c.id; row[17] = JSON.stringify(c); cs.data[i + 1] = row; });
const tok = (email, role) => { const k = 'tok_' + email; env.cache['aps_sess_' + k] = JSON.stringify({ email, role }); return k; };
const T = { admin: tok('info' + DOM, 'admin'), sa: tok('sa' + DOM, 'superadmin'), hm: tok('hm_aps600' + DOM, 'headmaster'), t1: tok('tone_aps801' + DOM, 'teacher'), bod: tok('bod@amchats.org', 'vcfo_amchsts_bod'),
  migali: tok('migali_aps3427' + DOM, 'student'), kavin: tok('kavin_aps213' + DOM, 'student'), nila: tok('nila_aps2356' + DOM, 'student'), arun: tok('arun_aps1111' + DOM, 'student'), thulir: tok('thulir_aps1212' + DOM, 'student'), stranger: tok('nobody_aps9999' + DOM, 'student') };
// the school's Kahoot spreadsheet (same mock workbook): mapping tab + a few names
const map = env.wb.insertSheet('KAHOOT_GAME_APS_DASHBOARD');
map.data = [['NILAI', 'KAHOOT_LINK', 'GOOGLE_DRIVE_LINK'], ['NILAI 1', 'APS_AssignmentLink_Nilai1.pdf', 'https://drive.google.com/file/d/' + ID.N1 + '/view?usp=sharing'],
  ['NILAI 3', 'APS_AssignmentLink_Niali3.pdf', 'https://drive.google.com/file/d/' + ID.N3 + '/view?usp=sharing'], ['NILAI 4', 'APS_AssignmentLink_Nilai4.pdf', 'https://drive.google.com/file/d/' + ID.GONE + '/view?usp=sharing'],
  ['MAZHALAI', 'APS_AssignmentLink_Mazhalai.pdf', 'https://drive.google.com/file/d/' + ID.MZ + '/view?usp=sharing'], ['OTHER', 'APS_AssignmentLink_Mazhalai.pdf', 'https://drive.google.com/file/d/' + ID.MZ + '/view?usp=sharing']];
const names = env.wb.insertSheet('KAHOOT_GAME_LESSON_NAMES');
names.data = [['NILAI', 'ROW', 'LESSON_NO', 'LESSON_NAME', 'IMAGE', 'NOTE'], ['NILAI 1', 1, 1, 'உறவுகள்', '', ''], ['NILAI 1', 2, 2, 'காய்கறித் தோட்டம்', 'garden', ''], ['NILAI 1', 7, 7, 'வாகனங்கள் - 1', '', ''], ['NILAI 1', 8, 7, 'வாகனங்கள் - 2', '', ''],
  ['MAZHALAI', 1, 1, 'என் வீட்டில்', '', ''], ['NILAI 3', 22, 21, 'Extra lesson with no link yet', '', '']];
const rows = n => (env.wb.sheets[n] ? env.wb.sheets[n].data.slice(1).filter(r => r && r.some(x => x !== '' && x !== undefined)) : []);
const turnOnForStudents = () => { const sh = env.wb.insertSheet(G.AC_SHEET_); sh.data = [G.AC_HEADER_.slice(), ['student', 'kahootGames', 'Kahoot Games', 'TRUE', '', 'info' + DOM]]; delete env.cache[G.AC_CACHE_KEY_]; G.APS_REQ_MEMO_ && (G.APS_REQ_MEMO_.acOverrides = undefined); };
const memo = () => { try { vm.runInContext('if (typeof APS_REQ_MEMO_ === "object" && APS_REQ_MEMO_) { for (var k in APS_REQ_MEMO_) delete APS_REQ_MEMO_[k]; }', G); } catch (e) { /* none */ } };
const get = (tk, o) => { memo(); return J(G.getKahootGames(tk, o || {})); };
const rec = (tk, key) => { memo(); return J(G.recordKahootAttempt(tk, { key })); };

t('Access Control: kahootGames row — on for every role incl. students (r164); switched off → the server refuses', async () => {
  const item = J(G.AC_CATALOG_).find(x => x.key === 'kahootGames'); assert.strictEqual(item.cells, 'AYYYYYY');
  assert.strictEqual(G.apsTabAllowed_('student', 'kahootGames'), true, 'students see it by default');
  const sh = env.wb.insertSheet(G.AC_SHEET_); sh.data = [G.AC_HEADER_.slice(), ['student', 'kahootGames', 'Kahoot Games', 'FALSE', '', 'info' + DOM]]; delete env.cache[G.AC_CACHE_KEY_];
  assert.throws(() => G.getKahootGames(T.migali, {}), /ACCESS_OFF/);
  assert.throws(() => G.recordKahootAttempt(T.migali, { key: 'NILAI 1|1' }), /ACCESS_OFF/);
  assert.throws(() => G.reportKahootProblem(T.migali, { key: 'NILAI 1|1', description: 'The link does not open.' }), /ACCESS_OFF/);
  sh.data = [G.AC_HEADER_.slice()]; delete env.cache[G.AC_CACHE_KEY_];
  assert.strictEqual(get(T.t1).ok, true, 'teacher sees it by default');
});
t('before any import: a calm message, no error', async () => {
  const d = get(T.admin); assert.strictEqual(d.available, false); assert.match(d.message, /temporarily unavailable/); assert.deepStrictEqual(d.importStatus, []);
});
t('import: Admin / Super Admin only', async () => {
  for (const tk of [T.hm, T.t1, T.bod]) assert.throws(() => G.importKahootGames(tk, {}), /Only Admin \/ Super Admin/);
});
t('import reads each PDF once (OTHER shares Mazhalai), row = link in PDF order, names applied, missing PDF reported', async () => {
  const r = J(await G.importKahootGames(T.admin, {}));
  assert.strictEqual(r.ok, true); assert.strictEqual(drive.reads, 3, 'Nilai 1, Nilai 3, Mazhalai — OTHER reuses the Mazhalai PDF');
  const s = Object.fromEntries(r.summary.map(x => [x.nilai, x]));
  assert.deepStrictEqual([s['NILAI 1'].rows, s['NILAI 1'].links, s['NILAI 3'].links, s.MAZHALAI.links, s.OTHER.links], [21, 21, 21, 20, 20]);
  assert.strictEqual(s['NILAI 4'].status, 'PDF_UNAVAILABLE');
  assert.strictEqual(s['NILAI 3'].rows, 22, 'a named row beyond the last link is listed as NO_LINK');
  const L = rows('KAHOOT_GAME_LESSONS'), H = G.KG_LESSON_HEADER_, col = h => H.indexOf(h);
  const n1 = L.filter(x => x[col('Nilai')] === 'NILAI 1');
  assert.strictEqual(n1.length, 21);
  assert.strictEqual(n1[0][col('Kahoot_URL')], 'https://kahoot.it/challenge/003180877?challenge-id=6aae1113-5edf-40db-9315-aa99aca4e446_1730140827030', 'row 1 = lesson 1 exact PDF link');
  assert.strictEqual(n1[1][col('Kahoot_URL')], 'https://kahoot.it/challenge/004520405?challenge-id=6aae1113-5edf-40db-9315-aa99aca4e446_1730141149465', 'row 2 = lesson 2');
  assert.strictEqual(n1[6][col('Kahoot_URL')], 'https://kahoot.it/challenge/008919706?challenge-id=6aae1113-5edf-40db-9315-aa99aca4e446_1730141285406', 'row 7 = lesson 7 part 1');
  assert.strictEqual(n1[7][col('Kahoot_URL')], 'https://kahoot.it/challenge/004757474?challenge-id=6aae1113-5edf-40db-9315-aa99aca4e446_1730141252196', 'row 8 = lesson 7 part 2');
  assert.strictEqual(n1[20][col('Kahoot_URL')], 'https://kahoot.it/challenge/004881570?challenge-id=6aae1113-5edf-40db-9315-aa99aca4e446_1789948494547', 'row 21 = lesson 20');
  assert.deepStrictEqual([n1[6][col('Lesson_Key')], n1[6][col('Lesson_No')], n1[6][col('Lesson_Name')], n1[7][col('Lesson_No')], n1[7][col('Lesson_Name')]], ['NILAI 1|7', '7', 'வாகனங்கள் - 1', '7', 'வாகனங்கள் - 2']);
  const other = L.filter(x => x[col('Nilai')] === 'OTHER'); assert.strictEqual(other[0][col('Lesson_Name')], 'என் வீட்டில்', 'OTHER uses the Mazhalai names');
  const nn = rows('KAHOOT_GAME_LESSON_NAMES');
  assert.ok(nn.some(x => x[0] === 'NILAI 1' && x[1] === 21) && !nn.some(x => x[0] === 'OTHER'), 'empty name rows added for new PDF rows (not for OTHER)');
  assert.ok(nn.filter(x => x[0] === 'NILAI 1' && x[1] === 7).length === 1, 'existing names never duplicated');
});
t('re-import: unchanged PDFs are not read again; force reads them; a changed PDF is read', async () => {
  drive.reads = 0; J(await G.importKahootGames(T.admin, {})); assert.strictEqual(drive.reads, 0, 'Drive says unchanged');
  J(await G.importKahootGames(T.sa, { force: true })); assert.strictEqual(drive.reads, 3);
  drive.reads = 0; drive.N3.updated = '2026-12-01T10:00:00Z'; J(await G.importKahootGames(T.admin, {})); assert.strictEqual(drive.reads, 1);
});
t('a row with two different links or a non-Kahoot link is never guessed — that lesson is unavailable', async () => {
  vm.runInContext(`var __bad; (async function(){ var L=examQpLoadPdfLib_(), d=await L.PDFDocument.create(), p=d.addPage([792,612]), c=d.context;
    var link=function(y,url,x){ return c.register(c.obj({ Type:'Annot', Subtype:'Link', Rect:[x||100,y,x?x+80:300,y+18], A:{ S:'URI', URI:L.PDFString.of(url) } })); };
    p.node.set(L.PDFName.of('Annots'), c.obj([ link(500,'https://kahoot.it/challenge/111'), link(470,'https://evil.example.com/x'), link(440,'https://kahoot.it/challenge/333'), link(440,'https://kahoot.it/challenge/444', 320) ]));
    __bad = await d.saveAsBase64(); })();`, G);
  await new Promise(r => setTimeout(r, 300));
  drive.BAD = { name: 'Bad.pdf', bytes: Array.from(Buffer.from(G.__bad, 'base64')), updated: '2026-12-11T10:00:00Z' };
  map.data.push(['NILAI 8', 'Bad.pdf', 'https://drive.google.com/file/d/' + ID.BAD + '/view']);
  const r = J(await G.importKahootGames(T.admin, {})), s8 = r.summary.find(x => x.nilai === 'NILAI 8');
  assert.deepStrictEqual([s8.rows, s8.links, s8.problems, s8.status], [3, 1, 2, 'NEEDS_ATTENTION']);
  const L = rows('KAHOOT_GAME_LESSONS').filter(x => x[1] === 'NILAI 8'); assert.deepStrictEqual(L.map(x => [x[2], x[6], x[7], x[8]]),
    [[1, 'https://kahoot.it/challenge/111', 'OK', ''], [2, '', 'LINK_PROBLEM', 'NOT_A_KAHOOT_LINK'], [3, '', 'LINK_PROBLEM', 'TWO_LINKS_ONE_ROW']]);
});
t('student: own Nilai only (server-side), Kahoot name = APS ID from the e-mail, every lesson in PDF order', async () => {
  turnOnForStudents();
  const d = get(T.migali);
  assert.deepStrictEqual([d.student, d.nilai, d.nilaiLabel, d.kahootName, d.className, d.lessons.length], [true, 'NILAI 1', 'நிலை 1', 'APS3427', 'NILAI 1 - EA', 21]);
  assert.deepStrictEqual(d.nilaiOptions.map(x => x.nilai), ['NILAI 1'], 'last year\'s NILAI 3 class (AY25-26) does not count');
  assert.strictEqual(get(T.kavin).kahootName, 'APS213'); assert.strictEqual(get(T.nila).kahootName, 'APS2356');
  assert.deepStrictEqual([d.lessons[1].label, d.lessons[1].image, d.lessons[6].label, d.lessons[7].label], ['நிலை 1 : பாடம் 2 : காய்கறித் தோட்டம்', 'garden', 'நிலை 1 : பாடம் 7 : வாகனங்கள் - 1', 'நிலை 1 : பாடம் 7 : வாகனங்கள் - 2']);
  assert.notStrictEqual(d.lessons[6].url, d.lessons[7].url, 'lesson 7 part 1 and part 2 are two games');
  const hack = get(T.migali, { nilai: 'NILAI 3' }); assert.strictEqual(hack.nilai, 'NILAI 1', '?nilai=NILAI 3 is ignored for a student');
  assert.ok(!JSON.stringify(hack).includes('Niali3'), 'no other Nilai data in the answer');
  assert.strictEqual(get(T.nila).nilai, 'NILAI 3'); assert.strictEqual(get(T.arun).nilai, 'MAZHALAI');
  assert.strictEqual(get(T.thulir).nilai, 'OTHER', 'a Nilai with no PDF row uses OTHER');
  const none = get(T.stranger); assert.deepStrictEqual([none.lessons.length, none.message], [0, 'Kahoot Games open when you are in an active APS class.']);
  assert.strictEqual(get(T.nila).lessons.find(l => l.row === 22).available, false, 'NO_LINK lesson shown as unavailable');
});
t('attempts: ★ first, ★★ another day, ★★★ third day; same day no star; every Continue = a numbered attempt (Kahoot name APSID_n); Thadam points', async () => {
  const k = 'NILAI 1|2';
  assert.strictEqual(J(G.getKahootGames(T.migali, {})).lessons.find(l => l.key === k).nextNo, 1, 'first Kahoot name: APS3427_1');
  let r = rec(T.migali, k); assert.deepStrictEqual([r.recorded, r.star, r.points, r.lesson.attempts, r.lesson.stars, r.kahootName, r.lesson.nextNo], [true, 1, 5, 1, 1, 'APS3427_1', 2]);
  r = rec(T.migali, k); assert.deepStrictEqual([r.recorded, r.star, r.lesson.attempts, r.kahootName], [true, 0, 2, 'APS3427_2'], 'r165: a quick replay is its own attempt (a new Kahoot name), never a new star');
  D.set('2026-12-11T20:10:00Z'); r = rec(T.migali, k); assert.deepStrictEqual([r.recorded, r.star, r.lesson.attempts, r.lesson.stars], [true, 0, 3, 1], 'same day: an attempt, no new star');
  D.set('2026-12-12T15:00:00Z'); r = rec(T.migali, k); assert.deepStrictEqual([r.star, r.points, r.lesson.stars], [2, 3, 2]);
  D.set('2026-12-13T15:00:00Z'); r = rec(T.migali, k); assert.deepStrictEqual([r.star, r.points, r.lesson.stars], [3, 2, 3]);
  // "Nickname already taken" → the student moved to a higher number: recorded as used, and the next name continues after it
  D.set('2026-12-14T15:00:00Z'); r = J(G.recordKahootAttempt(T.migali, { key: k, nameNo: 8 })); assert.deepStrictEqual([r.star, r.lesson.attempts, r.lesson.stars, r.kahootName, r.lesson.nextNo], [0, 6, 3, 'APS3427_8', 9], 'max ★★★');
  assert.strictEqual(J(G.recordKahootAttempt(T.migali, { key: k, nameNo: 999 })).kahootName, 'APS3427_9', 'an out-of-range number is ignored');
  assert.strictEqual(J(G.recordKahootAttempt(T.migali, { key: k, nameNo: 'x' })).kahootName, 'APS3427_10');
  const A = rows('KAHOOT_ATTEMPTS'), H = G.KG_ATTEMPT_HEADER_;
  assert.strictEqual(A.length, 8); assert.deepStrictEqual(A.map(x => x[H.indexOf('Star')]), [1, 0, 0, 2, 3, 0, 0, 0]);
  assert.deepStrictEqual(A.map(x => Number(x[H.indexOf('Attempt_No')])), [1, 2, 3, 4, 5, 8, 9, 10], 'Attempt_No = the number in the Kahoot name');
  assert.deepStrictEqual([A[0][H.indexOf('APSID')], String(A[0][H.indexOf('Date_Time')]), A[0][H.indexOf('Lesson_Label')], A[0][H.indexOf('Class_Name')]], ['APS3427', '2026-12-11 15:00:00', 'நிலை 1 : பாடம் 2 : காய்கறித் தோட்டம்', 'NILAI 1 - EA | FRI 6:30 - 8:00 PM EST | AY26-27']);
  // the Day column may come back as a Date (Sheets converts date-like text); stars are counted from Date_Time, never from it
  const d = get(T.migali); assert.deepStrictEqual([d.totals.played, d.totals.stars, d.totals.points], [1, 3, 10]);
  assert.deepStrictEqual([d.lessons[1].attempts, d.lessons[1].stars, d.lessons[1].last], [8, 3, '2026-12-14 10:00']);
});
t('attempts are refused for another Nilai, a missing link or a made-up key; staff previews are not recorded', async () => {
  assert.throws(() => rec(T.migali, 'NILAI 3|1'), /currently unavailable/);
  assert.throws(() => rec(T.nila, 'NILAI 3|22'), /currently unavailable/, 'NO_LINK lesson');
  assert.throws(() => rec(T.migali, 'NILAI 1|999'), /currently unavailable/);
  assert.throws(() => rec(T.migali, "x'; DROP"), /currently unavailable/);
  const before = rows('KAHOOT_ATTEMPTS').length;
  assert.deepStrictEqual(rec(T.t1, 'NILAI 1|1'), { ok: true, recorded: false, preview: true }); assert.strictEqual(rows('KAHOOT_ATTEMPTS').length, before);
});
t('Tamil Thadam: each star is an activity (+5 / +3 / +2), Kahoot badges defined and earned', async () => {
  memo(); delete env.cache['td_v1_migali_aps3427' + DOM + '_' + G.tdCurrentAy_()];
  const td = J(G.getTamilThadam(T.migali, {}));
  const k = (td.recent || td.activities || []).concat(td.thisWeek || []).filter(a => /Kahoot/.test(JSON.stringify(a)));
  assert.ok(k.length >= 1, 'Kahoot activities listed');
  const b = td.badges.find(x => x.id === 'KAHOOT_STARTER'); assert.ok(b && b.earned, 'Kahoot Starter earned');
  assert.ok(td.badges.some(x => x.id === 'KAHOOT_CHAMPION' && !x.earned));
  const sh = env.wb.sheets[G.TD_BADGE_SHEET_]; if (sh) assert.ok(sh.data.some(r => r[0] === 'KAHOOT_EXPLORER'), 'new default badges appended to an already-seeded sheet');
});
t('staff: preview any Nilai, progress only for their classes; HM / Admin see the classes of that Nilai', async () => {
  const t1 = get(T.t1); assert.deepStrictEqual([t1.student, t1.nilai, t1.classes.map(c => c.courseId), !!t1.kahootName], [false, 'NILAI 1', ['C1'], false]);
  const p = t1.progress.find(x => x.apsId === 'APS3427'); assert.strictEqual(p.stars[1], 3); assert.strictEqual(p.played, 1);
  const t1n3 = get(T.t1, { nilai: 'NILAI 3' }); assert.deepStrictEqual([t1n3.nilai, t1n3.lessons.length, t1n3.classes.length], ['NILAI 3', 22, 0], 'teacher can preview NILAI 3 but sees no NILAI 3 progress');
  const a = get(T.admin, { nilai: 'NILAI 3' }); assert.deepStrictEqual(a.classes.map(c => c.courseId), ['C3']);
  assert.ok(a.importStatus.find(x => x.nilai === 'NILAI 4').pdfDown);
  assert.deepStrictEqual(get(T.bod).classes.map(c => c.courseId), ['C1'], 'r165: BOD sees every class (here the NILAI 1 class)');
});
t('Azure copy: getKahootGames and kgStarActivities_ need no Google service (sheets only)', async () => {
  const src = fs.readFileSync(__dirname + '/../Code.gs', 'utf8');
  const body = n => { const i = src.indexOf('function ' + n + '('); return src.slice(i, src.indexOf('\n}\n', i)); };
  ['getKahootGames', 'kgLessons_', 'kgAttemptRows_', 'kgStatsFor_', 'kgStarActivities_', 'kgStudentNilai_', 'kgStaffCourses_'].forEach(n => assert.ok(!/DriveApp|UrlFetchApp|Classroom\./.test(body(n)), n));
});

t('r162 fix: blank lesson names are filled from the built-in list (typed names / pictures kept); import time shown in APS time', async () => {
  const sh = env.wb.getSheetByName('KAHOOT_GAME_LESSON_NAMES');
  sh.data = sh.data.filter((r, i) => i === 0 || !(r[0] === 'NILAI 1' && Number(r[1]) === 3)).concat([['NILAI 1', 3, '', '', '', '']]); // a blank row, as the first import leaves it
  sh.data = sh.data.map((r, i) => (i && r[0] === 'NILAI 1' && Number(r[1]) === 1) ? ['NILAI 1', 1, 1, 'உறவுகள் (typed)', 'family', 'teacher'] : r);
  const r = J(await G.importKahootGames(T.admin, {}));
  assert.ok(r.ok && /filled from the built-in list/.test(r.message), r.message);
  const rows = sh.data.slice(1), row = (n, k) => rows.find(x => x[0] === n && Number(x[1]) === k);
  assert.strictEqual(row('NILAI 1', 3)[3], 'வகுப்புக்கு வந்தேன்!'); assert.match(row('NILAI 1', 3)[5], /Built-in name/);
  assert.deepStrictEqual(row('NILAI 1', 1).slice(3), ['உறவுகள் (typed)', 'family', 'teacher'], 'typed name, picture and note kept');
  assert.strictEqual(row('NILAI 1', 2)[4], 'garden');
  const g = J(G.getKahootGames(T.admin, { nilai: 'NILAI 1' }));
  assert.strictEqual(g.lessons.find(l => l.row === 3).name, 'வகுப்புக்கு வந்தேன்!'); assert.strictEqual(g.lessons.find(l => l.row === 1).name, 'உறவுகள் (typed)');
  assert.ok(g.lessons.every(l => l.name), 'every Nilai 1 lesson has a name now');
  // Sheets turns the Imported_At text into a Date cell — the page still gets APS-time text, not "Thu Dec 10 2026 … GMT+0000"
  const ls = env.wb.getSheetByName('KAHOOT_GAME_LESSONS'), col = G.KG_LESSON_HEADER_.indexOf('Imported_At');
  ls.data.slice(1).forEach(x => { x[col] = new Date('2026-12-10T21:32:46Z'); }); env.ctx.CacheService.getScriptCache().remove('kg_lessons_v1');
  assert.strictEqual(J(G.getKahootGames(T.admin, { nilai: 'NILAI 1' })).importedAt, '2026-12-10 16:32:46');
});
t('r164: Report Kahoot Game Problem → a KAHOOT ticket built from server data (student: own Nilai; staff: from preview)', async () => {
  const tk = () => (env.wb.getSheetByName('APS_TICKETS') ? env.wb.getSheetByName('APS_TICKETS').data : []);
  const before = tk().length, mails0 = env.stats.mails.length;
  // a student, own Nilai; a URL sent by the browser is ignored — the link comes from the imported lesson
  const r = J(G.reportKahootProblem(T.migali, { key: 'NILAI 1|2', reason: 'The link does not open', description: 'The link does not open.', url: 'https://evil.example/x', requestId: 'kgp-test-1' }));
  assert.ok(r.ok && /^APS-\d{8}-\d{4}$/.test(r.ticketNumber), JSON.stringify(r));
  const head = tk()[0], row = tk()[tk().length - 1], col = n => row[head.indexOf(n)];
  assert.strictEqual(tk().length, before + (before ? 1 : 2));
  assert.strictEqual(col('Type'), 'KAHOOT');
  assert.strictEqual(col('Subject'), 'APS Dashboard – Kahoot Game Problem Report – Nilai 1 – Lesson 2');
  const body = String(col('Description'));
  ['Nilai: நிலை 1 (NILAI 1)', 'Lesson Number: 2', 'Lesson Name: காய்கறித் தோட்டம்', 'Reporting User Email: migali_aps3427@avvaiyarpadasalai.org', 'Student APS ID: APS3427',
    'Academic Year: AY26-27', 'Class: NILAI 1 - EA', 'Source PDF: APS_AssignmentLink_Nilai1.pdf', 'Problem: The link does not open', 'Problem Description:\nThe link does not open.']
    .forEach(x => assert.ok(body.includes(x), 'body has ' + x + '\n' + body));
  assert.match(body, /Kahoot Game URL: https:\/\/kahoot\.it\/challenge\//); assert.ok(!body.includes('evil.example'), 'browser URL ignored');
  assert.match(body, /Reported Date: 12\/14\/2026 /); // server clock (the mock's hh / z formatting is simplified)
  const asg = String(col('Assigned_To'));
  assert.ok(asg.includes('games_aps9020@avvaiyarpadasalai.org') && asg.includes('games@avvaiyarpadasalai.org'), 'both Games mailboxes: ' + asg);
  assert.strictEqual(col('Student_Email'), 'migali_aps3427@avvaiyarpadasalai.org'); assert.match(String(col('Assignment_Flags')), /Primary Teacher not found/, 'the KAHOOT Teacher / HM / VP chain is tried for a student (this fixture has no teacher in the Course Description)');
  assert.ok(r.email && [].concat(r.email.to || []).join(',').includes('games@avvaiyarpadasalai.org'), 'the standard ticket email is addressed to the Games team: ' + JSON.stringify(r.email));
  // the same request again (double click) → the same ticket, not a second one
  const again = J(G.reportKahootProblem(T.migali, { key: 'NILAI 1|2', reason: 'The link does not open', description: 'The link does not open.', requestId: 'kgp-test-1' }));
  assert.ok(again.duplicate && again.ticketNumber === r.ticketNumber); assert.strictEqual(tk().length, before + (before ? 1 : 2));
  // refused: another Nilai, a made-up key, no description
  assert.throws(() => G.reportKahootProblem(T.migali, { key: 'NILAI 3|1', description: 'The link does not open.' }), /unavailable/);
  assert.throws(() => G.reportKahootProblem(T.migali, { key: 'NILAI 1|99', description: 'The link does not open.' }), /unavailable/);
  assert.throws(() => G.reportKahootProblem(T.migali, { key: 'NILAI 1|3', description: '  ' }), /describe the Kahoot Game problem/);
  // staff from preview: any Nilai, no student → department only (no Teacher / HM / VP flag), no APS ID line
  const st = J(G.reportKahootProblem(T.t1, { key: 'NILAI 3|5', reason: 'Challenge has ended', description: 'Challenge has ended for this game.' }));
  assert.ok(st.ok, JSON.stringify(st));
  const srow = tk()[tk().length - 1], scol = n => srow[head.indexOf(n)];
  assert.strictEqual(scol('Subject'), 'APS Dashboard – Kahoot Game Problem Report – Nilai 3 – Lesson 5');
  assert.deepStrictEqual(String(scol('Assigned_To')).split('; ').sort(), ['games@avvaiyarpadasalai.org', 'games_aps9020@avvaiyarpadasalai.org']);
  assert.strictEqual(String(scol('Assignment_Flags')), '');
  assert.ok(!String(scol('Description')).includes('Student APS ID') && /Reported by staff \(teacher\)/.test(scol('Description')));
  // a lesson without a working link can still be reported (unavailable card)
  const nl = J(G.reportKahootProblem(T.nila, { key: 'NILAI 3|22', reason: 'Other', description: 'There is no game for this lesson.' }));
  assert.ok(nl.ok); assert.match(String(tk()[tk().length - 1][head.indexOf('Description')]), /Kahoot Game URL: \(no working link — no link in the PDF\)/);
  // the Tickets tab is not needed — only Kahoot Games
  assert.strictEqual(typeof G.tkCreateCore_, 'function');
});
t('r164 fix: the very first import into an EMPTY names tab already shows the built-in names', async () => {
  const sh = env.wb.getSheetByName('KAHOOT_GAME_LESSON_NAMES'), keep = sh.data; sh.data = [G.KG_NAMES_HEADER_.slice()];
  try {
    J(await G.importKahootGames(T.admin, { force: true }));
    const g = J(G.getKahootGames(T.admin, { nilai: 'NILAI 1' }));
    assert.strictEqual(g.lessons.find(l => l.row === 2).name, 'காய்கறித் தோட்டம்'); assert.ok(g.lessons.every(l => l.name), 'every lesson named after one import');
  } finally { sh.data = keep; await G.importKahootGames(T.admin, { force: true }); }
});
t('r165: Kahoot progress by role — student own; teacher own classes; HM/VP their classes; Admin / Super Admin / BOD every class; refusals', async () => {
  const P = (tk, o) => J(G.getKahootProgress(tk, o || {}));
  // student: own progress only — another student's email is ignored
  const me = P(T.migali, { studentEmail: 'nila_aps2356' + DOM });
  assert.strictEqual(me.student.apsId, 'APS3427'); assert.strictEqual(me.student.className, 'NILAI 1 - EA');
  const l2 = me.lessons.find(l => l.key === 'NILAI 1|2'); assert.strictEqual(l2.stars, 3); assert.ok(l2.attempts >= 3 && l2.days >= 3 && /^\d{4}-\d{2}-\d{2}/.test(l2.first) && l2.last >= l2.first, JSON.stringify(l2));
  assert.strictEqual(me.totals.lessons, me.lessons.length); assert.ok(me.totals.stars >= 3 && me.totals.points >= 10);
  assert.ok(!('classes' in me), 'no class overview for students');
  // teacher: own classes only
  const t1 = P(T.t1); assert.strictEqual(t1.scope, 'OWN'); assert.deepStrictEqual(t1.classes.map(c => c.courseId), ['C1']);
  const c1 = t1.classes[0]; assert.strictEqual(c1.students, 2); assert.ok(c1.active >= 1 && c1.stars >= 3 && c1.lessons === 21, JSON.stringify(c1));
  assert.strictEqual(P(T.t1, { studentEmail: 'kavin_aps213' + DOM }).student.apsId, 'APS213', 'a student of their class');
  assert.throws(() => G.getKahootProgress(T.t1, { studentEmail: 'nila_aps2356' + DOM }), /not in your classes/, 'another class\'s student is refused');
  // Admin / Super Admin / BOD: every active-AY class (not the old AY25-26 class)
  for (const k of ['admin', 'sa', 'bod']) { const r = P(T[k]); assert.strictEqual(r.scope, 'ALL', k); assert.deepStrictEqual(r.classes.map(c => c.courseId).sort(), ['C1', 'C3', 'CM', 'CT'], k); }
  assert.strictEqual(P(T.bod, { studentEmail: 'nila_aps2356' + DOM }).student.className, 'NILAI 3 - EH', 'BOD can open any student');
  // HM / VP with Head Master & VP Access limited to NILAI 3
  const hv = env.wb.insertSheet(G.HMVP_SHEET_); hv.data = [J(G.HMVP_HEADER_), ['HM-1', 'hm_aps600' + DOM, 'HM', 'HM', 'NILAI 3', true, '', '', '', '']]; env.ctx.CacheService.getScriptCache().remove(G.HMVP_CACHE_KEY_);
  const hm = P(T.hm); assert.strictEqual(hm.scope, 'HMVP'); assert.deepStrictEqual(hm.classes.map(c => c.courseId), ['C3']);
  assert.throws(() => G.getKahootProgress(T.hm, { studentEmail: 'migali_aps3427' + DOM }), /not in your classes/);
  hv.data = [J(G.HMVP_HEADER_)]; env.ctx.CacheService.getScriptCache().remove(G.HMVP_CACHE_KEY_);
  // class progress rows carry the student's email (to open their progress) — staff, own scope only
  assert.ok(get(T.t1).progress.every(p => /@avvaiyarpadasalai\.org$/.test(p.email)));
});
(async () => {
  let pass = 0;
  for (const [n, f] of tests) { try { await f(); pass++; console.log('ok  ' + n); } catch (e) { console.error('FAIL ' + n + '\n' + (e && e.stack || e)); process.exitCode = 1; } }
  console.log(pass + ' passed');
})();
