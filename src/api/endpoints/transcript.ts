/**
 * v0.46.0 — Student Transcript (Azure only; the Apps Script dashboard is unchanged). Off until app setting TRANSCRIPT_ENABLED=on.
 *   transcriptStatus(token)                         → who may do what (from the session)
 *   transcriptSearch(token, query)                  → students in the viewer's scope (server-side, ≤ 20)
 *   transcriptView(token, studentEmail)             → the transcript content + the official recipients (masked)     audit VIEW
 *   transcriptPdf(token, studentEmail, 'DOWNLOAD'|'PRINT') → { fileName, base64 } — one Letter page                audit DOWNLOAD / PRINT
 *   transcriptEmail(token, studentEmail, { parent, student, other }) → PDF attached: the official parent / student addresses, and (v0.46.1)
 *                                                   up to 3 other addresses typed by the user          audit EMAIL_PARENT / _STUDENT / _BOTH (+ _OTHER)
 *   transcriptSettingsGet / transcriptSettingsSave  → Admin / Super Admin only (Principal name, title, signature …)
 * Every call: session → role → student scope (src/transcript/scope.ts) → data. A student is always themselves; the student e-mail sent
 * by the browser is only a CHOICE inside the viewer's scope, never a permission.
 */
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import { authorizedStudent, searchStudents, TRANSCRIPT_ROLES, SETTINGS_ROLES, type Viewer } from '../../transcript/scope';
import { buildTranscript, academicYearOf, type Transcript } from '../../transcript/data';
import { transcriptPdf, transcriptFileName, DEFAULT_STATEMENT, type TranscriptLook } from '../../transcript/pdf';
import type { TranscriptStore } from '../../transcript/store';
import type { ParentFinder } from '../../transcript/parentEmail';
import type { MailMessage, SendResult } from '../../mail/gmailSender';

export interface TranscriptService {
  store: TranscriptStore; parents: ParentFinder; logo: () => Promise<Uint8Array | null>;
  mail: { send(m: MailMessage): Promise<SendResult> } | null; now?: () => Date;
}
const ROLE_LABEL: Record<string, string> = { student: 'Student', teacher: 'Teacher', headmaster: 'Head Master / VP', vcfo_amchsts_bod: 'BOD', admin: 'Admin', superadmin: 'Super Admin' };
const SIG_MAX = 300_000;
const sent = new Map<string, number[]>();
const EMAIL_RE = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}$/;
/** v0.46.1: other recipients — comma / space / semicolon separated, at most 3, each a plain valid address (no names, no line breaks). */
export function otherEmails(raw: unknown): string[] {
  if (raw === undefined || raw === null || raw === '') return [];
  const list = String(raw).split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (list.length > 3) throw new Error('Enter at most 3 other e-mail addresses.');
  for (const e of list) if (e.length > 120 || !EMAIL_RE.test(e)) throw new Error('"' + e.slice(0, 60) + '" is not a valid e-mail address.');
  return Array.from(new Set(list));
}

function svc(ctx: AppContext): TranscriptService {
  const s = ctx.transcript;
  if (!s) throw new Error('Student Transcript is not switched on.');
  return s;
}
async function viewerOf(ctx: AppContext, token: unknown): Promise<Viewer> {
  const s = await requireSession(ctx, token);
  if (TRANSCRIPT_ROLES.indexOf(s.role) < 0) throw new Error('Student Transcript is not available for your account.');
  return { email: s.email, role: s.role };
}
export async function lookOf(store: TranscriptStore, logo: Uint8Array | null): Promise<TranscriptLook> {
  const st = await store.getSettings();
  const sig = st.signature ? Buffer.from(st.signature, 'base64') : null;
  if (st.logo) logo = new Uint8Array(Buffer.from(st.logo, 'base64')); // v0.46.0: the logo uploaded in Transcript settings wins over the website logo
  return { orgName: st.orgName || 'Avvaiyar Padasalai', orgSubtitle: st.orgSubtitle || 'Tamil Virtual School', website: st.website || 'www.avvaiyarpadasalai.org',
    footer: st.footer || 'Avvaiyar Padasalai Tamil Virtual School', principalName: st.principalName || '', principalTitle: st.principalTitle || 'Principal',
    statement: st.statement || DEFAULT_STATEMENT, logo, signature: sig ? new Uint8Array(sig) : null };
}
async function load(ctx: AppContext, reg: Registry, token: string, studentEmail: unknown): Promise<{ v: Viewer; t: Transcript; s: TranscriptService }> {
  const s = svc(ctx), v = await viewerOf(ctx, token);
  const st = await authorizedStudent(ctx, v, studentEmail);
  if (!st) { await s.store.addAudit({ at: new Date().toISOString(), user: v.email, role: v.role, student: String(studentEmail || '').slice(0, 200), transcriptId: '', action: 'DENIED', recipients: '', status: 'not in scope' }).catch(() => undefined); throw new Error('That student is not available to you.'); }
  const now = s.now ? s.now() : new Date();
  const year = academicYearOf((ctx.cfg.scriptSettings || {}) as Record<string, string>, st.className) || String(now.getFullYear());
  const id = await s.store.transcriptId(st.email, year);
  const t = await buildTranscript(ctx, reg, v, token, st, id, now);
  return { v, t, s };
}
const audit = (s: TranscriptService, v: Viewer, t: Transcript, action: string, recipients = '', status = 'OK') =>
  s.store.addAudit({ at: new Date().toISOString(), user: v.email, role: v.role, student: t.student.email, transcriptId: t.transcriptId, action, recipients, status }).catch(() => undefined);

export function registerTranscript(reg: Registry): void {
  reg.register('transcriptStatus', async (ctx, [token]) => {
    const s = await requireSession(ctx, token);
    const on = !!ctx.transcript && TRANSCRIPT_ROLES.indexOf(s.role) > -1;
    if (!on) return { enabled: false };
    const st: Record<string, string> = await ctx.transcript!.store.getSettings().catch(() => ({}));
    if (st.enabled === 'off' && SETTINGS_ROLES.indexOf(s.role) < 0) return { enabled: false };
    return { enabled: true, role: s.role, roleLabel: ROLE_LABEL[s.role] || s.role, canSearch: s.role !== 'student', canSettings: SETTINGS_ROLES.indexOf(s.role) > -1,
      readOnly: s.role === 'vcfo_amchsts_bod', self: s.role === 'student' ? s.email : '', switchedOff: st.enabled === 'off' };
  });
  reg.register('transcriptSearch', async (ctx, [token, query]) => {
    svc(ctx); const v = await viewerOf(ctx, token);
    const r = await searchStudents(ctx, v, query, 20);
    return { total: r.total, students: r.students.map((x) => ({ email: x.email, name: x.name, apsId: x.apsId, className: x.className.split('|')[0].trim() })) };
  });
  reg.register('transcriptView', async (ctx, [token, studentEmail]) => {
    const { v, t, s } = await load(ctx, reg, String(token), studentEmail);
    const p = await s.parents(t.student.email);
    await audit(s, v, t, 'VIEW');
    // v0.46.1: shown in full (the viewer is already allowed to see this student)
    return { transcript: t, recipients: { parent: p.emails, parentReason: p.emails.length ? '' : (p.reason || 'not on record'), student: t.student.email }, mailOn: !!s.mail };
  });
  reg.register('transcriptPdf', async (ctx, [token, studentEmail, action]) => {
    const { v, t, s } = await load(ctx, reg, String(token), studentEmail);
    const bytes = await transcriptPdf(t, await lookOf(s.store, await s.logo().catch(() => null)));
    await audit(s, v, t, action === 'PRINT' ? 'PRINT' : 'DOWNLOAD');
    return { fileName: transcriptFileName(t), base64: Buffer.from(bytes).toString('base64'), transcriptId: t.transcriptId };
  });
  reg.register('transcriptEmail', async (ctx, [token, studentEmail, opts]) => {
    const o: any = opts && typeof opts === 'object' ? opts : {};
    const wantParent = o.parent === true, wantStudent = o.student === true;
    // v0.46.1: up to 3 other addresses typed by the user (e.g. the student's school counselor) — checked, audited in full
    const other = otherEmails(o.other);
    if (!wantParent && !wantStudent && !other.length) throw new Error('Choose Parent Email, Student APS Email or enter another e-mail address.');
    const { v, t, s } = await load(ctx, reg, String(token), studentEmail);
    if (!s.mail) throw new Error('E-mail from the Azure Dashboard is not switched on (AZURE_MAIL).');
    const now = Date.now(), mine = (sent.get(v.email) || []).filter((x) => now - x < 3600_000);
    if (mine.length >= 20) throw new Error('Too many transcript e-mails in the last hour. Please try again later.');
    const to: string[] = [];
    if (wantStudent) to.push(t.student.email);
    if (wantParent) { const p = await s.parents(t.student.email); if (!p.emails.length) throw new Error('No parent e-mail is on record for this student (' + (p.reason || 'not found') + ').'); to.push(...p.emails); }
    for (const e of other) if (to.indexOf(e) < 0) to.push(e);
    const action = (wantParent && wantStudent ? 'EMAIL_BOTH' : wantParent ? 'EMAIL_PARENT' : wantStudent ? 'EMAIL_STUDENT' : 'EMAIL') + (other.length ? '_OTHER' : '');
    const look = await lookOf(s.store, await s.logo().catch(() => null));
    const pdf = await transcriptPdf(t, look);
    const ay = t.academicYear ? t.academicYear.replace('-', '–') : '';
    const esc = (x: string) => x.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const lines = ['Dear Parent/Student,', 'Please find attached the official Student Transcript issued by ' + look.footer + ' for the academic year ' + ay + '.',
      'The transcript summarizes the student\'s academic record maintained by APS, including attendance and academic performance information.',
      'Please retain this document for your academic records and school credit evaluation.', 'Transcript ID: ' + t.transcriptId];
    const r = await s.mail.send({ to, subject: 'Student Transcript – ' + t.student.name + ' – ' + ay,
      text: lines.join('\n\n') + '\n\nRegards,\n\n' + look.footer + '\n' + look.website,
      html: '<div style="font-family:Georgia,serif;font-size:14px;color:#202124;line-height:1.5">' + lines.map((l) => '<p>' + esc(l) + '</p>').join('') + '<p>Regards,<br><br><b>' + esc(look.footer) + '</b><br>' + esc(look.website) + '</p></div>',
      attachments: [{ filename: transcriptFileName(t), mimeType: 'application/pdf', base64: Buffer.from(pdf).toString('base64') }] });
    mine.push(now); sent.set(v.email, mine);
    await audit(s, v, t, action, to.join(','), r.ok ? 'SENT' + (r.mode !== 'LIVE' ? ' (' + r.mode + ')' : '') : 'FAILED: ' + (r.error || r.mode));
    if (!r.ok) throw new Error('The transcript e-mail could not be sent. Please try again later.');
    return { sent: to, mode: r.mode, transcriptId: t.transcriptId };
  });
  reg.register('transcriptSettingsGet', async (ctx, [token]) => {
    const s = svc(ctx), v = await viewerOf(ctx, token);
    if (SETTINGS_ROLES.indexOf(v.role) < 0) throw new Error('Only APS administrators can change transcript settings.');
    const st = await s.store.getSettings();
    return { enabled: st.enabled !== 'off', principalName: st.principalName || '', principalTitle: st.principalTitle || 'Principal', orgName: st.orgName || 'Avvaiyar Padasalai',
      orgSubtitle: st.orgSubtitle || 'Tamil Virtual School', website: st.website || 'www.avvaiyarpadasalai.org', footer: st.footer || 'Avvaiyar Padasalai Tamil Virtual School',
      statement: st.statement || DEFAULT_STATEMENT, signature: st.signature ? 'data:' + (st.signatureType || 'image/png') + ';base64,' + st.signature : '',
      logo: st.logo ? 'data:' + (st.logoType || 'image/png') + ';base64,' + st.logo : '', audit: await s.store.recentAudit(40).catch(() => []) };
  });
  reg.register('transcriptSettingsSave', async (ctx, [token, values]) => {
    const s = svc(ctx), v = await viewerOf(ctx, token);
    if (SETTINGS_ROLES.indexOf(v.role) < 0) throw new Error('Only APS administrators can change transcript settings.');
    const x: any = values && typeof values === 'object' ? values : {};
    const out: Record<string, string | null> = {};
    const txt = (k: string, max: number) => { if (typeof x[k] === 'string') out[k] = x[k].replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max) || null; };
    txt('principalName', 80); txt('principalTitle', 80); txt('orgName', 80); txt('orgSubtitle', 80); txt('website', 80); txt('footer', 120); txt('statement', 600);
    if (typeof x.enabled === 'boolean') out.enabled = x.enabled ? 'on' : 'off';
    const image = (key: 'signature' | 'logo', label: string, max: number) => {
      if (x['remove' + key[0].toUpperCase() + key.slice(1)] === true) { out[key] = null; out[key + 'Type'] = null; return; }
      if (typeof x[key] !== 'string' || !x[key]) return;
      const m = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/.exec(x[key]);
      if (!m) throw new Error('The ' + label + ' must be a PNG or JPEG image.');
      const b = Buffer.from(m[2], 'base64');
      if (b.length > max) throw new Error('The ' + label + ' image must be smaller than ' + Math.round(max / 1000) + ' KB.');
      const png = b[0] === 0x89 && b[1] === 0x50, jpg = b[0] === 0xff && b[1] === 0xd8;
      if (!(png || jpg)) throw new Error('The ' + label + ' must be a PNG or JPEG image.');
      out[key] = b.toString('base64'); out[key + 'Type'] = png ? 'image/png' : 'image/jpeg';
    };
    image('signature', 'signature', SIG_MAX); image('logo', 'logo', 500_000);
    await s.store.saveSettings(out, v.email);
    await s.store.addAudit({ at: new Date().toISOString(), user: v.email, role: v.role, student: '', transcriptId: '', action: 'SETTINGS', recipients: '', status: Object.keys(out).join(',') }).catch(() => undefined);
    return { saved: Object.keys(out) };
  });
}
