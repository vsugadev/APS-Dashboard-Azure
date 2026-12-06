/** v0.46.0 — Student Transcript: role scope (server-side), data from the Dashboard's own reads, one-page Letter PDF, e-mail to official addresses only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { Registry } from '../src/api/registry';
import { registerTranscript, type TranscriptService } from '../src/api/endpoints/transcript';
import { MemoryTranscriptStore, formatTranscriptId } from '../src/transcript/store';
import { attendanceFrom, performanceFrom, sectionOf, academicYearOf, type Transcript } from '../src/transcript/data';
import { transcriptPdf, transcriptFileName, pdfSafe, DEFAULT_STATEMENT } from '../src/transcript/pdf';
import { buildMime, type MailMessage } from '../src/mail/gmailSender';
import { testContext } from './helpers';

const D = '@avvaiyarpadasalai.org';
const ROWS = (email: string) => [1, 2, 3, 4, 5].map((i) => ({ role: 'STUDENT', email, date: '2026-11-0' + i, status: i === 2 ? 'ABSENT' : i === 3 ? 'PARTIAL' : 'PRESENT', overallPct: 83.4 }));
function setup(parents: string[] = ['amma@gmail.com']) {
  const ctx = testContext(); const reg = new Registry(); registerTranscript(reg);
  const asWho: string[] = [];
  const who = async (token: string) => (await ctx.sessions.get(token))!;
  reg.register('getAttendanceRecordsForViewer', async (_c, [t]) => { const s = await who(t as string); asWho.push('att:' + s.role + ':' + s.email); return s.role === 'student' ? ROWS(s.email) : []; });
  reg.register('getGradingData', async (_c, [t]) => { const s = await who(t as string); asWho.push('gr:' + s.role);
    return { students: [{ c: '101', u: 'u1', e: s.email }], work: [{ c: '101', id: 'w1', cat: 'HOMEWORK', max: 10 }, { c: '101', id: 'w2', cat: 'EXAMINATION', max: 50 }, { c: '101', id: 'w3', cat: 'QUIZ', max: 5 }],
      subs: [{ c: '101', w: 'w1', u: 'u1', g: 9 }, { c: '101', w: 'w2', u: 'u1', g: 40 }, { c: '101', w: 'w3', u: 'u1', g: '' }], carried: [{ e: s.email, cat: 'HOMEWORK', g: 7, max: 10 }] }; });
  reg.register('getTamilThadam', async () => ({ year: '2026-2027', points: 245, level: { en: 'Explorer' }, badgeCount: 3 }));
  const sent: MailMessage[] = [];
  const svc: TranscriptService = { store: new MemoryTranscriptStore(), parents: async () => (parents.length ? { emails: parents } : { emails: [], reason: 'student not found in Zoho' }), logo: async () => null,
    mail: { send: async (m) => { sent.push(m); return { ok: true, mode: 'LIVE' }; } }, now: () => new Date('2026-12-06T02:00:00Z') };
  ctx.transcript = svc;
  const as = (email: string, role: string) => ctx.sessions.create({ email, role });
  return { ctx, reg, svc, sent, as, asWho, store: svc.store as MemoryTranscriptStore };
}
const ok = (r: any) => { assert.ok(!('err' in r), JSON.stringify(r)); return r.ok; };

test('scope: student = self only (even when asking for another); teacher = own classes; HM/VP scope; BOD / Admin all; settings Admin only', async () => {
  const x = setup();
  const meena = await x.as('meena_aps5555' + D, 'student');
  const v = ok(await x.reg.call(x.ctx, 'transcriptView', [meena, 'devi_aps5557' + D]));
  assert.equal(v.transcript.student.email, 'meena_aps5555' + D, 'a student always gets their own transcript');
  assert.deepEqual(ok(await x.reg.call(x.ctx, 'transcriptSearch', [meena, 'devi'])).students.map((s: any) => s.email), ['meena_aps5555' + D], 'no search for students');
  const priya = await x.as('priya_aps8001' + D, 'teacher');
  assert.deepEqual(ok(await x.reg.call(x.ctx, 'transcriptSearch', [priya, ''])).students.map((s: any) => s.name).sort(), ['Arun', 'Meena']);
  assert.match((await x.reg.call(x.ctx, 'transcriptView', [priya, 'devi_aps5557' + D]) as any).err, /not available to you/);
  assert.ok(x.store.audits.some((a) => a.action === 'DENIED' && a.user === 'priya_aps8001' + D));
  const vp = await x.as('vp_aps7001' + D, 'teacher'); // class VP (Class Support) of 101 only
  assert.deepEqual(ok(await x.reg.call(x.ctx, 'transcriptSearch', [vp, ''])).students.map((s: any) => s.name).sort(), ['Arun', 'Meena']);
  for (const role of ['vcfo_amchsts_bod', 'admin', 'superadmin']) {
    const t = await x.as('boss' + D, role);
    assert.equal(ok(await x.reg.call(x.ctx, 'transcriptSearch', [t, ''])).total, 3, role + ' sees every student');
    assert.equal(ok(await x.reg.call(x.ctx, 'transcriptView', [t, 'devi_aps5557' + D])).transcript.student.name, 'Devi');
  }
  const bod = await x.as('bod' + D, 'vcfo_amchsts_bod');
  assert.match((await x.reg.call(x.ctx, 'transcriptSettingsSave', [bod, { principalName: 'X' }]) as any).err, /Only APS administrators/);
  assert.match((await x.reg.call(x.ctx, 'transcriptSettingsSave', [priya, { principalName: 'X' }]) as any).err, /Only APS administrators/);
  assert.equal(ok(await x.reg.call(x.ctx, 'transcriptStatus', [bod])).readOnly, true);
  assert.equal(ok(await x.reg.call(x.ctx, 'transcriptStatus', [meena])).canSearch, false);
  const nobody = await x.as('x' + D, 'none');
  assert.equal(ok(await x.reg.call(x.ctx, 'transcriptStatus', [nobody])).enabled, false);
  assert.ok((await x.reg.call(x.ctx, 'transcriptView', [nobody, 'meena_aps5555' + D]) as any).err);
});

test('data: read as the student (own rows); attendance with the official %; grades by category incl. carried; Tamil Thadam; stable Transcript ID', async () => {
  const x = setup(); const admin = await x.as('admin' + D, 'admin');
  const t: Transcript = ok(await x.reg.call(x.ctx, 'transcriptView', [admin, 'meena_aps5555' + D])).transcript;
  assert.ok(x.asWho.includes('att:student:meena_aps5555' + D), 'the reads run as the student');
  assert.deepEqual(t.attendance, { scheduled: 5, attended: 4, partial: 1, missed: 1, pct: 83.4, official: true });
  assert.deepEqual(t.performance!.rows, [{ area: 'Homework', graded: 2, avgPct: 80 }, { area: 'Examinations', graded: 1, avgPct: 80 }]);
  assert.equal(t.performance!.overallPct, 80, '(9+7+40)/(10+10+50)'); assert.equal(t.performance!.graded, 3, 'an ungraded quiz is not counted');
  assert.deepEqual(t.tamilThadam, { points: 245, level: 'Explorer', badges: 3 });
  assert.equal(t.academicYear, '2026-2027'); assert.equal(t.student.section, 'EF'); assert.equal(t.student.nilai, 'NILAI 3');
  assert.equal(t.issuedDate, 'December 5, 2026', 'the APS (New York) date, not UTC');
  const again: Transcript = ok(await x.reg.call(x.ctx, 'transcriptView', [admin, 'meena_aps5555' + D])).transcript;
  assert.equal(again.transcriptId, t.transcriptId); assert.match(t.transcriptId, /^APS-TR-2026-\d{6}$/);
  assert.equal(formatTranscriptId('2026-2027', 123), 'APS-TR-2026-000123');
  assert.equal(attendanceFrom([], 'a'), null); assert.equal(performanceFrom(null, 'a'), null);
  assert.equal(attendanceFrom([{ role: 'STUDENT', email: 'a', status: 'PRESENT' }, { role: 'STUDENT', email: 'a', status: 'ABSENT' }], 'a')!.pct, 50, 'no official % → attended / scheduled');
  assert.equal(sectionOf('NILAI 1 - EA | SAT 10:00 | AY26-27'), 'EA'); assert.equal(academicYearOf({}, 'X | Y | AY26-27'), '2026-2027'); assert.equal(academicYearOf({ APS_CLASSROOM_ROSTER_ACADEMIC_YEAR: '2027-2028' }, 'AY26-27'), '2027-2028');
});

test('PDF: US Letter portrait, exactly one page, even with a very long name and a signature; file name sanitized; audit DOWNLOAD / PRINT', async () => {
  const x = setup(); const admin = await x.as('admin' + D, 'admin');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  ok(await x.reg.call(x.ctx, 'transcriptSettingsSave', [admin, { principalName: 'Dr. Example Principal', signature: 'data:image/png;base64,' + png.toString('base64') }]));
  ok(await x.reg.call(x.ctx, 'transcriptSettingsSave', [admin, { logo: 'data:image/png;base64,' + png.toString('base64') }]));
  assert.ok(ok(await x.reg.call(x.ctx, 'transcriptSettingsGet', [admin])).logo.startsWith('data:image/png;base64,'), 'the APS logo is kept in the settings');
  const r = ok(await x.reg.call(x.ctx, 'transcriptPdf', [admin, 'meena_aps5555' + D, 'DOWNLOAD']));
  assert.ok(Buffer.from(r.base64, 'base64').toString('latin1').includes('/Subtype /Image'), 'logo and signature are drawn on the page');
  const doc = await PDFDocument.load(Buffer.from(r.base64, 'base64'));
  assert.equal(doc.getPageCount(), 1); assert.deepEqual(doc.getPage(0).getSize(), { width: 612, height: 792 });
  assert.equal(r.fileName, 'APS_Student_Transcript_Meena_2026_2027.pdf');
  const t: Transcript = { transcriptId: 'APS-TR-2026-000001', issuedDate: 'December 5, 2026', academicYear: '2026-2027', status: 'In Progress', unavailable: [],
    student: { name: 'Ä'.repeat(5) + ' Very Long Student Name '.repeat(6), email: 'x' + D, apsId: 'APS1', className: 'NILAI 8 - ZZ | SAT 10:00 - 11:30 AM EST | AY26-27', nilai: 'NILAI 8', section: 'ZZ' },
    attendance: { scheduled: 30, attended: 27, partial: 2, missed: 3, pct: 90, official: true },
    performance: { rows: ['Homework', 'Quizzes', 'Project Work', 'Examinations', 'Attendance Activities', 'Other', 'More'].map((a) => ({ area: a, graded: 12, avgPct: 91.5 })), overallPct: 91.5, graded: 84 },
    tamilThadam: { points: 999, level: 'Scholar', badges: 12 } };
  const big = await PDFDocument.load(await transcriptPdf(t, { orgName: 'Avvaiyar Padasalai', orgSubtitle: 'Tamil Virtual School', website: 'www.avvaiyarpadasalai.org', footer: 'Avvaiyar Padasalai Tamil Virtual School', principalName: 'P', principalTitle: 'Principal', statement: DEFAULT_STATEMENT + ' ' + DEFAULT_STATEMENT, signature: new Uint8Array(png) }));
  assert.equal(big.getPageCount(), 1, 'never a second page');
  assert.ok(!/[^\x20-\xff–—•]/.test(pdfSafe('Tamil தமிழ் — “x”')), 'only drawable characters');
  assert.ok(/^APS_Student_Transcript_[A-Za-z0-9_]+\.pdf$/.test(transcriptFileName(t)));
  ok(await x.reg.call(x.ctx, 'transcriptPdf', [admin, 'meena_aps5555' + D, 'PRINT']));
  assert.deepEqual(x.store.audits.filter((a) => a.action === 'DOWNLOAD' || a.action === 'PRINT').map((a) => a.action), ['DOWNLOAD', 'PRINT']);
  assert.match((await x.reg.call(x.ctx, 'transcriptSettingsSave', [admin, { signature: 'data:image/svg+xml;base64,PHN2Zz4=' }]) as any).err, /PNG or JPEG/);
});

test('e-mail: official parent / student addresses + up to 3 typed others (field `other` only); both; parent not on record; attachment; audit', async () => {
  const x = setup(); const priya = await x.as('priya_aps8001' + D, 'teacher');
  ok(await x.reg.call(x.ctx, 'transcriptEmail', [priya, 'meena_aps5555' + D, { parent: true, student: true, to: 'attacker@evil.com', email: 'attacker@evil.com' }]));
  assert.deepEqual(x.sent[0].to, ['meena_aps5555' + D, 'amma@gmail.com'], 'the extra address is ignored');
  assert.equal(x.sent[0].subject, 'Student Transcript – Meena – 2026–2027');
  assert.equal(x.sent[0].attachments![0].mimeType, 'application/pdf'); assert.match(x.sent[0].text, /Please retain this document/);
  const meena = await x.as('meena_aps5555' + D, 'student');
  ok(await x.reg.call(x.ctx, 'transcriptEmail', [meena, 'devi_aps5557' + D, { student: true }]));
  assert.deepEqual(x.sent[1].to, ['meena_aps5555' + D], 'a student can only send their OWN transcript');
  assert.deepEqual(x.store.audits.filter((a) => a.action.startsWith('EMAIL')).map((a) => a.action), ['EMAIL_BOTH', 'EMAIL_STUDENT']);
  // v0.46.1: up to 3 other addresses typed by the user; recipients shown in full
  ok(await x.reg.call(x.ctx, 'transcriptEmail', [priya, 'meena_aps5555' + D, { other: 'Counselor@School.org, dean@college.edu' }]));
  assert.deepEqual(x.sent[2].to, ['counselor@school.org', 'dean@college.edu']);
  assert.equal(x.store.audits.filter((a) => a.action.startsWith('EMAIL')).pop()!.action, 'EMAIL_OTHER');
  assert.match((await x.reg.call(x.ctx, 'transcriptEmail', [priya, 'meena_aps5555' + D, { other: 'a@b.co,c@d.co,e@f.co,g@h.co' }]) as any).err, /at most 3/);
  assert.match((await x.reg.call(x.ctx, 'transcriptEmail', [priya, 'meena_aps5555' + D, { other: 'Bad <x@y.co>' }]) as any).err, /not a valid/);
  const view = ok(await x.reg.call(x.ctx, 'transcriptView', [priya, 'meena_aps5555' + D]));
  assert.deepEqual(view.recipients.parent, ['amma@gmail.com']); assert.equal(view.recipients.student, 'meena_aps5555' + D);
  const y = setup([]); const t = await y.as('admin' + D, 'admin');
  assert.match((await y.reg.call(y.ctx, 'transcriptEmail', [t, 'meena_aps5555' + D, { parent: true }]) as any).err, /No parent e-mail is on record/);
  assert.match((await y.reg.call(y.ctx, 'transcriptEmail', [t, 'meena_aps5555' + D, {}]) as any).err, /Choose Parent Email/);
  // MIME with an attachment: multipart/mixed, the PDF part, the text part unchanged
  const mime = buildMime('donotreply' + D, 'Avvaiyar Padasalai', { to: ['a@b.c'], subject: 'S', text: 't', html: '<p>h</p>', attachments: [{ filename: 'A B.pdf', mimeType: 'application/pdf', base64: 'JVBERi0x' }] }, 'bnd');
  assert.match(mime, /Content-Type: multipart\/mixed; boundary="bnd"/); assert.match(mime, /Content-Disposition: attachment; filename="A_B.pdf"/); assert.match(mime, /multipart\/alternative; boundary="bnd_alt"/);
  assert.ok(!/multipart\/mixed/.test(buildMime('d' + D, 'X', { to: ['a@b.c'], subject: 'S', text: 't', html: 'h' }, 'b2')), 'without attachments the message is exactly as before');
});
