/** v0.61.0 — "Not Available to Take Classes" e-mails the class's VP / HM: recipients, content, once per class + week + arrangement. */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { notifyNotAvailable, recipientsFor, buildNaMail, classWhen, resetAvailNotify } from '../src/mail/availNotify';
import { FixtureDataSource } from '../src/data/sources';
import { loadConfig } from '../src/config';
import type { MailMessage } from '../src/mail/gmailSender';
import { testContext, testConfig, D } from './helpers';

const NOW = Date.parse('2026-12-16T20:00:00Z'); // Wed → week of Fri Dec 18
const COURSE = {
  id: '501', name: 'NILAI 1 - ED | FRI 6:30 - 8:00 PM EST | AY26-27', section: 'Teacher: ILAKKIYA Rajesh 📞[6573336162] | HM: KALAIVANI 📞[5616953172]', link: 'https://classroom.google.com/c/abc',
  teachers: [{ email: 'ilakkiya_aps918' + D, name: 'Ilakkiya Rajesh', phone: '657-333-6162' }, { email: 'kalaivani_aps9010' + D, name: 'Kalaivani', supportRole: 'HM' }],
  students: [{ email: 's1_aps1844' + D }, { email: 's2_aps1834' + D }],
  classSupport: [{ email: 'ilakkiya_aps918' + D, member: true, roles: ['PRIMARY_TEACHER'] }, { email: 'kalaivani_aps9010' + D, member: true, roles: ['HM'] }, { email: 'premanath_aps9003' + D, member: true, roles: ['VP'] }],
};
const HMVP = [
  { email: 'kalaivani_aps9010' + D, role: 'HM' as const, displayName: 'Kalaivani', scope: ['NILAI 1', 'NILAI 2'], active: true },
  { email: 'nilai4hm_aps9020' + D, role: 'HM' as const, displayName: 'Rajathi', scope: ['NILAI 4'], active: true },
  { email: 'allvp_aps9030' + D, role: 'VP' as const, displayName: 'All VP', scope: ['ALL'], active: true },
  { email: 'old_aps9040' + D, role: 'VP' as const, displayName: 'Old', scope: ['NILAI 1'], active: false },
];
function setup(over: Record<string, unknown> = {}) {
  const ctx = testContext({ cfg: { ...testConfig(), publicBaseUrl: 'https://aps-dashboard-ap.azurewebsites.net', ...over } as any });
  ctx.data = new FixtureDataSource({ courses: [JSON.parse(JSON.stringify(COURSE))], hmvp: HMVP });
  const sent: MailMessage[] = []; let fail = false;
  const mail = { send: async (m: MailMessage) => { if (fail) return { ok: false, mode: 'LIVE' as const, error: 'boom' }; sent.push(m); return { ok: true, mode: 'LIVE' as const }; } };
  return { ctx, sent, mail, failNext: (v: boolean) => { fail = v; } };
}
beforeEach(() => resetAvailNotify());

test('setting APS_AVAILABILITY_NA_EMAIL: on unless set to off', () => {
  assert.equal(loadConfig({} as any).availNaEmail, true);
  assert.equal(loadConfig({ APS_AVAILABILITY_NA_EMAIL: 'off' } as any).availNaEmail, false);
});

test('recipients: VP / HM named on the class + active HM & VP Access for its Nilai (or ALL); no duplicates, no inactive, no other Nilai', () => {
  const r = recipientsFor(COURSE as any, HMVP).map((x) => x.email).sort();
  assert.deepEqual(r, ['allvp_aps9030' + D, 'kalaivani_aps9010' + D, 'premanath_aps9003' + D].sort());
});

test('the e-mail has everything needed to arrange an alternative teacher', () => {
  const to = recipientsFor(COURSE as any, HMVP);
  const m = buildNaMail({ course: COURSE as any, weekId: 'WK-2026-12-18', alternative: 'need_hm_support', actor: { email: 'ilakkiya_aps918' + D, role: 'teacher' }, at: new Date(NOW) }, to, 'https://aps.example');
  assert.match(m.subject, /^Action needed: arrange an alternative teacher · NILAI 1 - ED \| FRI 6:30 - 8:00 PM EST \| AY26-27 · Fri, Dec 18, 2026$/);
  for (const s of ['Fri, Dec 18, 2026 · 6:30 - 8:00 PM ET', 'Week of Dec 18 - Dec 20, 2026', 'Ilakkiya Rajesh · ilakkiya_aps918' + D + ' · 657-333-6162', 'Not Available to Take Classes',
    'Need HM Support (no alternative teacher yet)', 'the class teacher', 'Students: 2', 'Contacts (Google Classroom): Teacher: ILAKKIYA Rajesh', 'https://classroom.google.com/c/abc', 'Temporary Class Coverage', 'Sub-Teacher Arranged'])
    assert.ok(m.text.includes(s), 'text has: ' + s);
  assert.deepEqual(m.cc, ['ilakkiya_aps918' + D]); assert.equal(m.replyTo, 'ilakkiya_aps918' + D);
  assert.ok(!/<script/i.test(m.html));
  const fyi = buildNaMail({ course: COURSE as any, weekId: 'WK-2026-12-18', alternative: 'parent_teacher_arranged', actor: { email: 'ilakkiya_aps918' + D, role: 'teacher' }, at: new Date(NOW) }, to, '');
  assert.match(fyi.subject, /^For your information: teacher not available, Parent Teacher Arranged · /);
  assert.ok(!fyi.text.includes('How to arrange'));
  assert.deepEqual(classWhen('MAZHALAI - CB | SAT 12:00 - 1:30 PM EST | AY26-27', 'WK-2026-12-18'), { date: 'Sat, Dec 19, 2026', time: '12:00 - 1:30 PM ET' });
});

test('sent after a Not Available save only; once per class + week + arrangement; a new arrangement sends again; a failed e-mail is tried next time', async () => {
  const x = setup(), who = { email: 'ilakkiya_aps918' + D, role: 'teacher' }, now = () => NOW;
  assert.equal(await notifyNotAvailable(x.ctx, who, ['501', 'confirmed', ''], { mail: x.mail, now }), 'not-na');
  x.failNext(true);
  assert.equal(await notifyNotAvailable(x.ctx, who, ['501', 'not_available', 'need_hm_support'], { mail: x.mail, now }), 'failed');
  x.failNext(false);
  assert.equal(await notifyNotAvailable(x.ctx, who, ['501', 'not_available', 'need_hm_support'], { mail: x.mail, now }), 'sent');
  assert.equal(await notifyNotAvailable(x.ctx, who, ['501', 'not_available', 'need_hm_support'], { mail: x.mail, now }), 'already');
  assert.equal(await notifyNotAvailable(x.ctx, who, ['501', 'not_available', 'parent_teacher_arranged'], { mail: x.mail, now }), 'sent');
  assert.equal(x.sent.length, 2);
  assert.deepEqual(x.sent[0].to.slice().sort(), ['allvp_aps9030' + D, 'kalaivani_aps9010' + D, 'premanath_aps9003' + D].sort());
});

test('the person who pressed the button is not e-mailed; e-mail off / switch off / unknown class send nothing and never throw', async () => {
  const x = setup(), now = () => NOW;
  assert.equal(await notifyNotAvailable(x.ctx, { email: 'kalaivani_aps9010' + D, role: 'headmaster' }, ['501', 'not_available', ''], { mail: x.mail, now }), 'sent');
  assert.ok(x.sent[0].to.indexOf('kalaivani_aps9010' + D) < 0);
  assert.equal(await notifyNotAvailable(x.ctx, { email: 'a' + D, role: 'admin' }, ['999', 'not_available', ''], { mail: x.mail, now }), 'no-course');
  assert.equal(await notifyNotAvailable(setup().ctx, { email: 'a' + D, role: 'admin' }, ['501', 'not_available', 'sub_teacher_arranged'], { mail: null, now }), 'mail-off');
  assert.equal(await notifyNotAvailable(setup({ availNaEmail: false }).ctx, { email: 'a' + D, role: 'admin' }, ['501', 'not_available', ''], { mail: x.mail, now }), 'off');
});

test('wired after the existing save (table path and Apps Script path), never before it', () => {
  const w = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'api', 'endpoints', 'writes.ts'), 'utf8');
  assert.match(w, /if \(name === 'setTeacherAvailabilityStatus'\) \{ if \(ctx\.participation\) ctx\.participation\.forget\(\); if \(!system\) void notifyNotAvailable\(ctx, s, args\.slice\(1\)\); \}/); // v0.62.0 banner refresh; v0.64.0 no e-mail for the On-Call link's own saves
  assert.match(w, /responseCache\.clear\(\); return saved\(v\); \}/);
  assert.match(w, /return saved\(r \? r\.value : null\);/);
});
