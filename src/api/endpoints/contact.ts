/**
 * v0.65.0 Contact & Emergency Information (Azure only; shim allow-list contact*). The e-mail is ALWAYS the signed-in session's —
 * nobody can read or change another person's profile. v0.65.1: teachers AND students are asked (students: their family's details).
 *   contactStatus(token)                       → card + gate (what is missing, may the person skip, family status for students)
 *   contactGet(token)                          → own profile (values) + countries / relationships / wording
 *   contactSave(token, section, data)          → phones | address | emergency | whatsapp (each section saved on its own)
 *   contactCodeSend(token, email) / contactCodeVerify(token, code)   → personal e-mail one-time code
 *   contactAddressSuggest(token, text, country, session) / contactAddressPick(token, placeId, session)   → Google suggestions (server key)
 *   contactAddressConfirm(token, address)      → the picked (or typed) address, confirmed by the person
 *   contactRemindLater(token)                  → "Remind me later" (limited; not after the deadline)
 *   contactProgress(token)                     → Admin / Super Admin / BOD every teacher and student, HM / VP their Nilai: Complete / Incomplete ONLY
 *   contactBypass(token, email)                → Admin / Super Admin: 7-day bypass for one person (audited)
 */
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import { normalizeEmail } from '../../lib/email';
import { hmvpRows, hmvpScope, BOD_ROLE } from '../../auth/roles';
import { G } from '../../gas/classes.generated';
import { phoneFromSection } from './availText';
import { apsIdOf } from '../../participation/service';
import { ContactService, missingOf, waVerified, normalizePhone, addressFromForm, emergencyFrom, countryList, RELATIONSHIPS, prettyPhone, maskPhone, isEmail, type ContactProfile, type Address } from '../../contact/service';

type Who = { email: string; role: string };
const STAFF_VIEW = ['admin', 'superadmin', 'headmaster', BOD_ROLE];
const inFlight = new Set<string>();

function svc(ctx: AppContext): ContactService {
  if (!ctx.contact) throw new Error('Contact & Emergency Information is not switched on.');
  return ctx.contact;
}
const isStudent = (s: Who) => s.role === 'student';
const nameOf = (courses: any[], email: string) => {
  for (const c of courses) for (const p of [].concat(c.teachers || [], c.students || []) as any[]) if (normalizeEmail(p.email) === email && p.name) return String(G.teacherDisplayName_ ? G.teacherDisplayName_(p.name) : p.name);
  return email.split('@')[0];
};
/** Inside one of this person's classes right now (30 min before start → 15 min after end, ET): the gate never blocks then. */
export function inClassNow(courses: any[], email: string, now: Date): boolean {
  const et = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now), dow = G.easternDayOfWeek_(now);
  for (const c of courses) {
    const mine = [].concat(c.teachers || [], c.students || []).some((p: any) => normalizeEmail(p.email) === email); if (!mine) continue;
    const sc = G.parseCourseSchedule_(c.name); if (!sc || !sc.start || !sc.end || sc.dayOfWeek !== dow) continue;
    const st = G.easternWallTimeToDate_(et, sc.start.hour, sc.start.minute).getTime(), en = G.easternWallTimeToDate_(et, sc.end.hour, sc.end.minute).getTime();
    if (now.getTime() >= st - 30 * 60_000 && now.getTime() <= Math.max(en, st + 60 * 60_000) + 15 * 60_000) return true;
  }
  return false;
}
function summary(p: ContactProfile) {
  return {
    email: p.personalEmail ? { value: p.personalEmail, verified: !!p.personalEmailVerifiedAt } : null,
    mobile: p.mobile ? prettyPhone(p.mobile) : '', whatsapp: p.whatsapp ? prettyPhone(p.whatsapp) : '', whatsappSameAsMobile: p.whatsappSameAsMobile,
    whatsappOptIn: p.whatsappOptIn, whatsappVerified: waVerified(p), address: p.address && p.addressConfirmedAt ? p.address.formatted : '', addressSource: p.address ? p.address.source : '',
    emergency: p.emergency.map((e) => ({ name: e.name, relationship: e.relationship, phone: prettyPhone(e.phone), email: e.email })),
  };
}

export function registerContact(reg: Registry): void {
  reg.register('contactStatus', async (ctx, [token]) => {
    const c = ctx.contact; if (!c) return { enabled: false };
    const s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    const student = isStudent(s), family = student ? await c.family(email) : undefined; // v0.65.1: students fill in their own (family) contact form too
    const { p, row } = await c.load(email); p.staff = !student;
    const missing = missingOf(p, c.waVerifyOn()), cfg = c.d.cfg, now = c.now();
    if (row && (missing.length === 0) !== (row.status === 'COMPLETE')) await c.put(email, p, email); // v0.67.2: rules changed → refresh the stored status
    const deadlinePassed = !!cfg.deadline && now >= Date.parse(cfg.deadline + 'T23:59:59-05:00');
    const bypass = !!p.bypassUntil && Date.parse(p.bypassUntil) > now;
    const courses = missing.length ? await ctx.data.readCourses() : [];
    const classNow = missing.length ? inClassNow(courses, email, new Date(now)) : false;
    // soft gate: "Remind me later" until the deadline (at most remindMax times); never blocking during the person's class time
    const canSkip = classNow || !cfg.deadline || (!deadlinePassed && p.remindCount < cfg.remindMax);
    return {
      enabled: true, kind: 'staff', student, family, role: s.role, status: row ? row.status : 'NOT_STARTED', missing, summary: summary(p),
      gate: { show: missing.length > 0 && !bypass, canSkip, deadline: cfg.deadline, classNow, remindLeft: cfg.deadline ? Math.max(0, cfg.remindMax - p.remindCount) : null },
      progress: STAFF_VIEW.indexOf(s.role) > -1, texts: cfg.texts, staff: !student, waVerifyOn: c.waVerifyOn(),
    };
  });

  reg.register('contactGet', async (ctx, [token]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    const { p } = await c.load(email), courses = await ctx.data.readCourses(); p.staff = !isStudent(s);
    let suggestMobile = '';
    if (!p.mobile) for (const co of courses as any[]) { // a teacher's own class section ("Teacher: Name📞[+1…]") — only a suggestion
      const only = (co.teachers || []).length === 1 && normalizeEmail((co.teachers || [])[0].email) === email;
      const prim = (co.classSupport || []).some((x: any) => normalizeEmail(x.email) === email && (x.roles || []).indexOf('PRIMARY_TEACHER') > -1);
      if (only || prim) { const x = phoneFromSection(co.section); if (x.phone) { suggestMobile = x.phone; break; } }
    }
    return { profile: { personalEmail: p.personalEmail, personalEmailVerified: !!p.personalEmailVerifiedAt, mobile: p.mobile, whatsapp: p.whatsapp, whatsappSameAsMobile: p.whatsappSameAsMobile,
      whatsappOptIn: p.whatsappOptIn, address: p.address, addressConfirmed: !!p.addressConfirmedAt, emergency: p.emergency }, missing: missingOf(p),
      name: nameOf(courses as any[], email), apsEmail: email, suggestMobile, countries: countryList(), relationships: RELATIONSHIPS, texts: c.d.cfg.texts, places: c.placesOn(), staff: !isStudent(s), waVerifyOn: c.waVerifyOn(), whatsappVerified: waVerified(p) };
  });

  reg.register('contactSave', async (ctx, [token, section, data]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    const key = 'save|' + email; if (inFlight.has(key)) throw new Error('Already being saved — please wait a moment.'); inFlight.add(key);
    try {
      const { p } = await c.load(email), d = (data && typeof data === 'object' ? data : {}) as Record<string, any>; p.staff = !isStudent(s);
      let detail = '';
      if (section === 'phones') {
        p.mobile = normalizePhone(d.mobileCountry, d.mobile, 'mobile number');
        p.whatsappSameAsMobile = !!d.whatsappSameAsMobile;
        p.whatsapp = p.whatsappSameAsMobile ? { ...p.mobile } : normalizePhone(d.whatsappCountry, d.whatsapp, 'WhatsApp number');
        if (!p.whatsapp || p.whatsappVerifiedNumber !== p.whatsapp.number) { p.whatsappVerifiedAt = ''; p.whatsappVerifiedNumber = ''; } // a new number needs a new code
        detail = 'mobile ' + maskPhone(p.mobile) + ', WhatsApp ' + maskPhone(p.whatsapp);
      } else if (section === 'emergency') {
        const list = (Array.isArray(d.contacts) ? d.contacts : []).slice(0, 2);
        if (!list.length) throw new Error('Add at least one emergency contact.');
        const out = [emergencyFrom(list[0], p.personalEmail)];
        const second = list[1];
        if (second && (String(second.name || '').trim() || String(second.phone || '').trim())) out.push(emergencyFrom(second, p.personalEmail));
        p.emergency = out; detail = out.length + ' contact(s): ' + out.map((e) => e.relationship + ' ' + maskPhone(e.phone)).join(', ');
      } else if (section === 'whatsapp') {
        const choice = String(d.choice || '');
        if (choice !== 'OPTED_IN' && choice !== 'OPTED_OUT') throw new Error('Choose Opt In or Opt Out for WhatsApp.');
        if (!p.whatsapp) throw new Error('Add your WhatsApp number first (Mobile & WhatsApp).');
        if (choice === 'OPTED_OUT' && !isStudent(s)) throw new Error('Teachers and APS staff need WhatsApp Opt In — important APS notifications (class changes, availability, coverage) are sent on WhatsApp.');
        if (p.whatsappOptIn !== choice) {
          const at = c.iso();
          p.whatsappOptIn = choice; p.whatsappConsentVersion = c.d.cfg.consentVersion;
          if (choice === 'OPTED_IN') p.whatsappOptInAt = at; else p.whatsappOptOutAt = at;
          await c.d.store.addConsent({ at, email, channel: 'WHATSAPP', choice, version: c.d.cfg.consentVersion, source: 'APS Dashboard (Azure) · My Contact Information' });
          await c.audit(email, choice === 'OPTED_IN' ? 'WHATSAPP_OPT_IN' : 'WHATSAPP_OPT_OUT', 'whatsapp', 'consent ' + c.d.cfg.consentVersion + ' for ' + maskPhone(p.whatsapp), email, s.role);
        }
        detail = choice;
      } else throw new Error('Unknown section.');
      const first = !(await c.d.store.get(email));
      const status = await c.put(email, p, email);
      if (section !== 'whatsapp') await c.audit(email, first ? 'CONTACT_PROFILE_CREATED' : 'CONTACT_PROFILE_UPDATED', String(section), detail, email, s.role);
      return { ok: true, status, missing: missingOf(p), summary: summary(p), name: nameOf(await ctx.data.readCourses() as any[], email) };
    } finally { inFlight.delete(key); }
  });

  reg.register('contactCodeSend', async (ctx, [token, target]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    if (!c.allow('code|' + email, 10)) throw new Error('Too many requests. Please try again in an hour.');
    const r = await c.sendCode(email, String(target || ''), nameOf(await ctx.data.readCourses() as any[], email));
    await c.audit(email, 'PERSONAL_EMAIL_OTP_SENT', 'email', 'to ' + r.sentTo, email, s.role);
    const { p } = await c.load(email); p.staff = !isStudent(s); await c.put(email, p, email); // status → Pending Verification
    return r;
  });

  reg.register('contactCodeVerify', async (ctx, [token, code]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    if (!c.allow('verify|' + email, 30)) throw new Error('Too many tries. Please try again in an hour.');
    const verified = await c.verifyCode(email, code);
    const { p } = await c.load(email); p.staff = !isStudent(s);
    p.personalEmail = verified; p.personalEmailVerifiedAt = c.iso();
    const status = await c.put(email, p, email);
    await c.audit(email, 'PERSONAL_EMAIL_VERIFIED', 'email', verified.slice(0, 1) + '•••@' + verified.split('@')[1], email, s.role);
    return { ok: true, status, missing: missingOf(p), summary: summary(p), name: nameOf(await ctx.data.readCourses() as any[], email) };
  });

  // v0.67.2: verify the WhatsApp number with a 6-digit code sent ON WhatsApp (required for teachers / staff when set up)
  reg.register('contactWaCodeSend', async (ctx, [token]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    if (!c.allow('wacode|' + email, 10)) throw new Error('Too many codes. Please try again in an hour.');
    const { p } = await c.load(email);
    if (!p.whatsapp) throw new Error('Save your WhatsApp number first (Mobile & WhatsApp).');
    if (waVerified(p)) return { ok: true, already: true };
    const r = await c.sendWhatsAppCode(email, p.whatsapp.number);
    await c.audit(email, 'WHATSAPP_OTP_SENT', 'whatsapp', 'to ' + maskPhone(p.whatsapp), email, s.role);
    return { ok: true, ...r };
  });
  reg.register('contactWaCodeVerify', async (ctx, [token, code]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    if (!c.allow('waverify|' + email, 30)) throw new Error('Too many tries. Please try again in an hour.');
    const number = await c.verifyWhatsAppCode(email, code);
    const { p } = await c.load(email); p.staff = !isStudent(s);
    if (!p.whatsapp || p.whatsapp.number !== number) throw new Error('Your WhatsApp number changed — please ask for a new code.');
    p.whatsappVerifiedAt = c.iso(); p.whatsappVerifiedNumber = number;
    const status = await c.put(email, p, email);
    await c.audit(email, 'WHATSAPP_VERIFIED', 'whatsapp', maskPhone(p.whatsapp), email, s.role);
    return { ok: true, status, missing: missingOf(p, c.waVerifyOn()), summary: summary(p), name: nameOf(await ctx.data.readCourses() as any[], email) };
  });

  reg.register('contactAddressSuggest', async (ctx, [token, text, country, session]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    if (!c.placesOn()) return { off: true, list: [] };
    if (!c.allow('places|' + email, 120)) throw new Error('Too many searches. Please type your address in the form below.');
    return { off: false, list: await c.suggest(text, country, session) };
  });
  reg.register('contactAddressPick', async (ctx, [token, placeId, session]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    if (!c.placesOn()) throw new Error('Address search is not switched on. Please use the form.');
    if (!c.allow('place|' + email, 40)) throw new Error('Too many searches. Please type your address in the form below.');
    return c.details(placeId, session); // shown to the person to CONFIRM — nothing saved yet
  });
  reg.register('contactAddressConfirm', async (ctx, [token, addr]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    const a = (addr && typeof addr === 'object' ? addr : {}) as Record<string, any>;
    let out: Address;
    if (a.placeId && c.placesOn()) { // a picked address is fetched again from Google (never trusted from the browser); only the unit is the person's
      out = await c.details(a.placeId, '');
      const unit = String(a.line2 || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60);
      if (unit) { out.line2 = unit; out.formatted = out.formatted.replace(/^([^,]+)/, '$1, ' + unit); }
      if (!out.line1 || !out.city || !out.country) throw new Error('That suggestion is not a full street address. Please pick your exact address.');
    } else out = addressFromForm(a);
    const { p } = await c.load(email); p.staff = !isStudent(s);
    p.address = out; p.addressConfirmedAt = c.iso();
    const status = await c.put(email, p, email);
    await c.audit(email, 'ADDRESS_CONFIRMED', 'address', (out.source === 'google' ? 'picked from Google suggestions' : 'typed in the form') + ' · ' + out.city.slice(0, 1) + '••• ' + out.country, email, s.role);
    return { ok: true, status, missing: missingOf(p), summary: summary(p), name: nameOf(await ctx.data.readCourses() as any[], email) };
  });

  reg.register('contactRemindLater', async (ctx, [token]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(s.email);
    const { p } = await c.load(email), cfg = c.d.cfg, now = c.now(); p.staff = !isStudent(s);
    const deadlinePassed = !!cfg.deadline && now >= Date.parse(cfg.deadline + 'T23:59:59-05:00');
    const classNow = inClassNow(await ctx.data.readCourses() as any[], email, new Date(now));
    if (!classNow && deadlinePassed) throw new Error('The date to complete your contact information has passed — please complete it now.');
    if (!classNow && cfg.deadline && p.remindCount >= cfg.remindMax) throw new Error('Please complete your contact information now (you have used all reminders).');
    if (!classNow) { p.remindCount++; p.firstPromptAt = p.firstPromptAt || c.iso(); await c.put(email, p, email); }
    return { ok: true, left: cfg.deadline ? Math.max(0, cfg.remindMax - p.remindCount) : null };
  });

  reg.register('contactProgress', async (ctx, [token]) => {
    const c = svc(ctx), s = await requireSession(ctx, token);
    if (STAFF_VIEW.indexOf(s.role) < 0) throw new Error('This view is for Admins, Head Masters, Vice Principals and BOD.');
    const hm = await hmvpRows(ctx.data), scope = s.role === 'headmaster' ? hmvpScope(ctx.cfg, s, hm) : null;
    const courses = (await ctx.data.readCourses()) as any[], people = new Map<string, { name: string; role: string; nilai: Set<string> }>();
    const add = (e: string, name: string, role: string, nilai: string) => { const k = normalizeEmail(e); if (!isEmail(k)) return; const x = people.get(k) || { name, role, nilai: new Set<string>() }; if (nilai) x.nilai.add(nilai); if (!x.name && name) x.name = name; people.set(k, x); };
    for (const co of courses) {
      if (co.courseState && co.courseState !== 'ACTIVE') continue;
      const n = String(G.extractNilaiFromCourseName_(co.name) || '');
      if (scope && n && scope.indexOf(n) < 0) continue;
      for (const t of co.teachers || []) add(t.email, String(t.name || ''), 'Teacher', n);
      for (const t of co.students || []) add(t.email, String(t.name || ''), 'Student', n); // v0.65.1
    }
    if (!scope) { for (const a of hm) if (a.active) add(a.email, a.displayName, a.role === 'VP' ? 'Vice Principal' : 'Head Master', ''); for (const e of ctx.cfg.adminEmails) add(e, '', 'Admin', ''); }
    const st = new Map((await c.d.store.statuses()).map((x) => [x.email, x]));
    const rows = [...people.entries()].map(([e, x]) => ({ email: e, apsId: apsIdOf(e), name: x.name || e.split('@')[0], role: x.role, nilai: [...x.nilai].sort(), status: st.get(e) ? st.get(e)!.status : 'NOT_STARTED', updatedAt: st.get(e) ? st.get(e)!.updatedAt : '' }))
      .sort((a, b) => (a.status === 'COMPLETE' ? 1 : 0) - (b.status === 'COMPLETE' ? 1 : 0) || a.name.localeCompare(b.name));
    const done = rows.filter((r) => r.status === 'COMPLETE').length;
    return { rows, total: rows.length, complete: done, scope: scope ? scope.join(', ') : 'All', canBypass: s.role === 'admin' || s.role === 'superadmin', deadline: c.d.cfg.deadline };
  });

  reg.register('contactBypass', async (ctx, [token, target]) => {
    const c = svc(ctx), s = await requireSession(ctx, token), email = normalizeEmail(target);
    if (s.role !== 'admin' && s.role !== 'superadmin') throw new Error('Only an Admin or Super Admin can give a bypass.');
    if (!isEmail(email)) throw new Error('Choose a person.');
    const { p } = await c.load(email);
    p.bypassUntil = new Date(c.now() + 7 * 86_400_000).toISOString(); p.bypassBy = normalizeEmail(s.email);
    await c.put(email, p, normalizeEmail(s.email));
    await c.audit(email, 'GATE_BYPASS', 'gate', '7 days, until ' + p.bypassUntil.slice(0, 10), normalizeEmail(s.email), s.role);
    return { ok: true, until: p.bypassUntil };
  });
}
