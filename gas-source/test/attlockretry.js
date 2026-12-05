// r155: the attendance sync retries a week sheet when the script lock is busy, logs "Recovered" / "Resolved", and never loses a week.
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const { makeContext } = require('./gasmock');
const { courses, audit } = require('./fixtures');
function fixedDate(iso) { const NOW = new Date(iso).getTime(); class D extends Date { constructor(...a){ if(a.length===0) super(NOW); else super(...a); } static now(){ return NOW; } } return D; }
const code = fs.readFileSync(__dirname + '/../Code.gs', 'utf8');
function boot(nowIso, prev) {
  const env = makeContext({ Date: fixedDate(nowIso), auditItems: audit, props: prev ? prev.props : undefined });
  vm.runInContext(code, env.ctx, { filename: 'Code.gs' });
  if (prev) { env.wb.sheets = prev.wb.sheets; Object.values(env.wb.sheets).forEach(s => s.wb = env.wb); Object.assign(env.cache, prev.cache); }
  return env;
}
function seedCourses(env) { const sh = env.wb.insertSheet('Courses'); sh.data[0] = new Array(18).fill('h'); courses.forEach((c,i)=>{ const row = new Array(18).fill(''); row[0]=c.id; row[17]=JSON.stringify(c); sh.data[i+1]=row; }); }
/** waitLock fails `n` times, only for the week-sheet write */
function busyLock(env, n) { const st = { left: n, calls: 0 }; env.ctx.LockService = { getScriptLock: () => ({ waitLock() { if (/upsertAttendanceRecordsForWeekSheet_/.test(new Error().stack)) { st.calls++; if (st.left > 0) { st.left--; throw new Error('Lock timeout: another process was holding the lock for too long.'); } } }, releaseLock() {}, tryLock() { return true; }, hasLock() { return true; } }) }; return st; }
const diag = env => JSON.parse(env.props['attendanceSyncDiagnostic_v1'] || '[]').map(x => x.message);
const pending = env => JSON.parse(env.props['attendanceSyncPendingSheets_v1'] || '{}');
let passed = 0; const t = (name, fn) => { fn(); passed++; console.log('PASS', name); };

// 1) busy twice → written on the 3rd attempt in the SAME run
let env = boot('2026-09-12T18:00:00Z'); seedCourses(env);
let lk = busyLock(env, 2);
let sum = env.ctx.syncAttendanceForAllCourses();
t('lock busy twice: week sheet written on attempt 3 in the same run', () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sum.weekSheetsWritten)), ['AWK01ATT']); assert.strictEqual(lk.calls, 3);
  assert.ok(env.wb.sheets['AWK01ATT'].data.slice(1).filter(r => r[0]).length > 0);
  assert.ok(diag(env).some(m => /^Recovered — week sheet AWK01ATT written on attempt 3/.test(m)), diag(env).join(' | '));
  assert.ok(!diag(env).some(m => /Attendance Sync Error/.test(m))); assert.deepStrictEqual(pending(env), {});
});

// 2) busy on every attempt → error + pending; the next run writes it → "Resolved"
env = boot('2026-09-19T18:00:00Z', env);
lk = busyLock(env, 99);
sum = env.ctx.syncAttendanceForAllCourses();
t('lock busy on all 3 attempts: error logged, sheet kept pending, nothing finalized', () => {
  assert.strictEqual(lk.calls, 3); assert.deepStrictEqual(JSON.parse(JSON.stringify(sum.weekSheetsWritten)), []);
  assert.ok(diag(env).some(m => /Attendance Sync Error — week sheet AWK02ATT could not be written \(after 3 attempts\): Lock timeout/.test(m)), diag(env).join(' | '));
  assert.ok(pending(env).AWK02ATT && pending(env).AWK02ATT.at);
});
env = boot('2026-09-19T20:00:00Z', env);
busyLock(env, 0);
sum = env.ctx.syncAttendanceForAllCourses();
t('next run writes the week and logs "Resolved"', () => {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sum.weekSheetsWritten)), ['AWK02ATT']);
  assert.ok(diag(env).some(m => /^Resolved — week sheet AWK02ATT is now written; the error logged at .* no longer applies\./.test(m)), diag(env).join(' | '));
  assert.deepStrictEqual(pending(env), {});
  assert.ok(env.wb.sheets['AWK01ATT'].data.slice(1).filter(r => r[0]).length > 0, 'week 1 still there');
});

// 3) a different error is NOT retried
env = boot('2026-09-26T18:00:00Z', env);
let calls = 0;
env.ctx.LockService = { getScriptLock: () => ({ waitLock() { if (/upsertAttendanceRecordsForWeekSheet_/.test(new Error().stack)) { calls++; throw new Error('Service Spreadsheets failed'); } }, releaseLock() {}, tryLock() { return true; } }) };
env.ctx.syncAttendanceForAllCourses();
t('other errors are not retried (one attempt)', () => { assert.strictEqual(calls, 1); assert.ok(pending(env).AWK03ATT); });
console.log('ALL ' + passed + ' ATTENDANCE LOCK RETRY TESTS PASSED');
