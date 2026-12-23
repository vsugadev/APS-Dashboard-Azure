/**
 * v0.65.0 Contact & Emergency Information (Azure only). The signed-in person's OWN contact profile: personal e-mail (verified with a
 * one-time code), mobile and WhatsApp (country code, international format), mailing address (picked from Google suggestions, or the
 * structured form), emergency contact(s), WhatsApp Opt In / Opt Out (consent log). Students do not keep a profile: they see whether
 * their FAMILY contact is on file with APS (Zoho), never the values. Every rule is checked here on the server.
 */
import { createHash, randomBytes, randomInt } from 'crypto';
import { parsePhoneNumberFromString, getCountries, getCountryCallingCode, type CountryCode } from 'libphonenumber-js/min';
import type { ContactStore, ContactRow } from './store';
import type { MailMessage, SendResult } from '../mail/gmailSender';

export interface Phone { country: string; number: string }
export interface Address { line1: string; line2: string; city: string; state: string; postalCode: string; country: string; formatted: string; placeId: string; source: 'google' | 'form' }
export interface Emergency { name: string; relationship: string; phone: Phone; email: string }
export interface ContactProfile {
  personalEmail: string; personalEmailVerifiedAt: string;
  mobile: Phone | null; whatsapp: Phone | null; whatsappSameAsMobile: boolean;
  whatsappOptIn: 'NOT_SET' | 'OPTED_IN' | 'OPTED_OUT'; whatsappOptInAt: string; whatsappOptOutAt: string; whatsappConsentVersion: string;
  address: Address | null; addressConfirmedAt: string;
  emergency: Emergency[];
  /** v0.67.2: staff (teacher / HM / VP / admin …) must Opt In and verify their WhatsApp number; students need not */
  staff?: boolean; whatsappVerifiedAt?: string; whatsappVerifiedNumber?: string;
  remindCount: number; firstPromptAt: string; bypassUntil: string; bypassBy: string;
}
export const SECTIONS = ['email', 'phones', 'address', 'emergency', 'whatsapp'] as const;
export type Section = typeof SECTIONS[number];
export const RELATIONSHIPS = ['Parent', 'Spouse', 'Child', 'Sibling', 'Relative', 'Friend', 'Guardian', 'Other'];

export interface ContactConfig {
  enabled: boolean; deadline: string; otpMinutes: number; otpMaxTries: number; otpCooldownSeconds: number; otpDailyMax: number;
  placesKey: string; consentVersion: string; remindMax: number;
  texts: { notice: string; address: string; emergency: string; whatsappIn: string; whatsappOut: string };
}
export const DEFAULT_TEXTS = {
  notice: 'Avvaiyar Padasalai (APS) uses the information on this page only for official APS communication: school announcements, class and schedule updates, important notices, mailing of books and learning materials, and contacting you or your emergency contact when needed. You can review and update your information at any time in My Contact Information.',
  address: 'Please search for and select your address from the suggestions so that books and APS materials reach you without delay. Add your apartment or unit number if you have one.',
  emergency: 'APS will contact this person only in an emergency, or if we cannot reach you about an urgent matter.',
  whatsappIn: 'Opt In — I agree to receive official APS messages (announcements, class updates and reminders) on WhatsApp at the number above. I can stop at any time by choosing Opt Out here.',
  whatsappOut: 'Opt Out — I do not want to receive APS messages on WhatsApp.',
};

export function emptyProfile(): ContactProfile {
  return { personalEmail: '', personalEmailVerifiedAt: '', mobile: null, whatsapp: null, whatsappSameAsMobile: false, whatsappOptIn: 'NOT_SET', whatsappOptInAt: '', whatsappOptOutAt: '',
    whatsappConsentVersion: '', address: null, addressConfirmedAt: '', emergency: [], remindCount: 0, firstPromptAt: '', bypassUntil: '', bypassBy: '' };
}
const EMAIL_RE = /^[^@\s,;<>"']{1,64}@[^@\s,;<>"']{1,190}\.[a-z]{2,24}$/i;
export const isEmail = (v: unknown) => EMAIL_RE.test(String(v || '').trim());
const clip = (v: unknown, n: number) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** Country picker: every country with its calling code (names are shown by the browser). */
export function countryList(): { code: string; dial: string }[] { return getCountries().map((c) => ({ code: c, dial: '+' + getCountryCallingCode(c) })); }
/** A phone number in a country → international format, or an error the person can act on. */
export function normalizePhone(country: unknown, raw: unknown, label: string): Phone {
  const c = String(country || '').toUpperCase(), r = String(raw || '').trim();
  if (!/^[A-Z]{2}$/.test(c) || getCountries().indexOf(c as CountryCode) < 0) throw new Error('Choose the country code for your ' + label + '.');
  if (!r) throw new Error('Enter your ' + label + '.');
  if (!/^[+\d\s().-]{4,25}$/.test(r)) throw new Error('Use only digits for your ' + label + '.');
  const p = parsePhoneNumberFromString(r, c as CountryCode);
  if (!p || !p.isValid()) throw new Error('The ' + label + ' does not look right for ' + c + ' (+' + getCountryCallingCode(c as CountryCode) + '). Please check the number.');
  return { country: p.country || c, number: p.number };
}
export function prettyPhone(p: Phone | null): string { if (!p) return ''; const x = parsePhoneNumberFromString(p.number); return x ? x.formatInternational() : p.number; }
export function maskPhone(p: Phone | null): string { if (!p) return ''; const x = parsePhoneNumberFromString(p.number), d = p.number.replace(/\D/g, ''); return '+' + (x ? x.countryCallingCode : '') + ' ••• ' + d.slice(-4); }
export function maskEmail(e: string): string { const [u, d] = String(e || '').split('@'); return u && d ? u.slice(0, 1) + '•••@' + d : ''; }

/** What is still missing (server-side; the only definition of "complete").
 *  v0.67.2: emergency contact is optional; staff must choose WhatsApp Opt In and (when WhatsApp codes are set up) verify the number. */
export function missingOf(p: ContactProfile, waVerifyOn = false): string[] {
  const m: string[] = [];
  if (!p.personalEmail || !p.personalEmailVerifiedAt) m.push('email');
  if (!p.mobile) m.push('mobile');
  if (!p.whatsapp) m.push('whatsapp');
  if (!p.address || !p.addressConfirmedAt) m.push('address');
  if (p.whatsappOptIn === 'NOT_SET' || (p.staff && p.whatsappOptIn !== 'OPTED_IN')) m.push('whatsappChoice');
  if (p.staff && waVerifyOn && p.whatsapp && !waVerified(p)) m.push('whatsappVerify');
  return m;
}
export const waVerified = (p: ContactProfile) => !!(p.whatsapp && p.whatsappVerifiedAt && p.whatsappVerifiedNumber === p.whatsapp.number);
export function statusOf(p: ContactProfile, started: boolean, pendingOtp: boolean, waVerifyOn = false): string {
  const m = missingOf(p, waVerifyOn);
  if (!m.length) return 'COMPLETE';
  if (pendingOtp) return 'PENDING_VERIFICATION';
  return started ? 'IN_PROGRESS' : 'NOT_STARTED';
}

export interface ContactDeps {
  /** v0.67.2: sends a 6-digit code to a WhatsApp number (approved Authentication template); null = WhatsApp codes not set up */
  sendWaCode?: ((toE164: string, code: string) => Promise<void>) | null;
  cfg: ContactConfig; store: ContactStore;
  mail: { send(m: MailMessage): Promise<SendResult> } | null;
  fetch?: (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; json(): Promise<any> }>;
  now?: () => number; log?: (m: string) => void;
  /** Students: APS e-mail → parent e-mails on file (Zoho Student Contacts); null when Zoho is not set up. */
  familyIndex?: () => Promise<{ students: Map<string, string[]> } | null>;
}

export class ContactService {
  private fam: { at: number; map: Map<string, string[]> | null } | null = null; private famLoading: Promise<void> | null = null;
  /** A student's family contact on file: 'on_file' (a parent e-mail is on file with APS) | 'needs_update' | 'unknown' (not known yet). */
  async family(email: string): Promise<'on_file' | 'needs_update' | 'unknown'> {
    const t = this.now();
    if ((!this.fam || t - this.fam.at > 6 * 3_600_000) && this.d.familyIndex && !this.famLoading) {
      this.famLoading = this.d.familyIndex().then((x) => { this.fam = { at: this.now(), map: x ? x.students : null }; }, (e) => { this.log('family contacts not read from Zoho: ' + String((e as Error).message).slice(0, 100)); this.fam = { at: this.now() - 5 * 3_600_000, map: null }; })
        .finally(() => { this.famLoading = null; });
    }
    if (!this.fam || !this.fam.map) return 'unknown';
    const ps = this.fam.map.get(email);
    return ps && ps.length ? 'on_file' : 'needs_update';
  }
  private limits = new Map<string, number[]>();
  constructor(public d: ContactDeps) {}
  now(): number { return this.d.now ? this.d.now() : Date.now(); }
  iso(): string { return new Date(this.now()).toISOString(); }
  log(m: string): void { (this.d.log || ((x: string) => console.log(x)))('[Contact] ' + m); }

  async load(email: string): Promise<{ p: ContactProfile; row: ContactRow | null }> {
    const row = await this.d.store.get(email);
    let p = emptyProfile();
    if (row) { try { p = { ...p, ...JSON.parse(row.data) }; } catch { /* corrupt row: start again */ } }
    return { p, row };
  }
  async put(email: string, p: ContactProfile, by: string): Promise<string> {
    const otp = await this.d.store.getOtp(email);
    const status = statusOf(p, true, !!(otp && otp.expiresAt > this.now()) && !p.personalEmailVerifiedAt, this.waVerifyOn());
    await this.d.store.save({ email, status, data: JSON.stringify(p), updatedAt: this.iso(), updatedBy: by });
    return status;
  }
  async audit(email: string, event: string, section: string, detail: string, by: string, byRole: string): Promise<void> {
    await this.d.store.audit({ at: this.iso(), email, event, section, detail: detail.slice(0, 400), by, byRole }).catch((e) => this.log('audit not written: ' + String((e as Error).message).slice(0, 80)));
  }
  /** At most `max` calls per person per hour (address search, codes). */
  allow(key: string, max: number): boolean {
    const t = this.now(), list = (this.limits.get(key) || []).filter((x) => t - x < 3_600_000);
    if (list.length >= max) { this.limits.set(key, list); return false; }
    list.push(t); this.limits.set(key, list); return true;
  }

  /* ───────── personal e-mail code ───────── */
  async sendCode(email: string, target: string, name: string): Promise<{ sentTo: string; expiresMinutes: number; cooldownSeconds: number }> {
    const to = String(target || '').trim().toLowerCase(), c = this.d.cfg;
    if (!isEmail(to)) throw new Error('Enter a valid personal e-mail address (for example name@gmail.com).');
    if (to === email) throw new Error('Use a personal e-mail, not your APS e-mail.');
    if (!this.d.mail) throw new Error('E-mail is not available on the APS Dashboard right now. Please try again later.');
    const t = this.now(), day = new Date(t).toISOString().slice(0, 10), cur = await this.d.store.getOtp(email);
    if (cur && t - cur.lastSentAt < c.otpCooldownSeconds * 1000) throw new Error('A code was sent a moment ago. Please wait ' + Math.ceil((c.otpCooldownSeconds * 1000 - (t - cur.lastSentAt)) / 1000) + ' seconds before asking for another.');
    const sends = cur && cur.day === day ? cur.sendsToday : 0;
    if (sends >= c.otpDailyMax) throw new Error('Too many codes today. Please try again tomorrow.');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0'), salt = randomBytes(16).toString('hex');
    await this.d.store.saveOtp({ email, target: to, salt, hash: hashCode(salt, code), expiresAt: t + c.otpMinutes * 60_000, tries: 0, lastSentAt: t, day, sendsToday: sends + 1 });
    const r = await this.d.mail.send(codeMail(to, name, code, c.otpMinutes));
    if (!r.ok) { const back = await this.d.store.getOtp(email); if (back) { back.hash = ''; back.salt = ''; back.expiresAt = 0; back.lastSentAt = cur ? cur.lastSentAt : 0; await this.d.store.saveOtp(back); } throw new Error('The code could not be e-mailed right now. Please try again in a minute.'); }
    return { sentTo: maskEmail(to), expiresMinutes: c.otpMinutes, cooldownSeconds: c.otpCooldownSeconds };
  }
  waVerifyOn(): boolean { return !!this.d.sendWaCode; }
  /** v0.67.2: a 6-digit code to the person's WhatsApp number (stored like the e-mail code, under "wa|" + e-mail). */
  async sendWhatsAppCode(email: string, number: string): Promise<{ sentTo: string; expiresMinutes: number; cooldownSeconds: number }> {
    if (!this.d.sendWaCode) throw new Error('WhatsApp codes are not set up on the APS Dashboard yet.');
    const key = 'wa|' + email, c = this.d.cfg, t = this.now(), day = new Date(t).toISOString().slice(0, 10), cur = await this.d.store.getOtp(key);
    if (cur && t - cur.lastSentAt < c.otpCooldownSeconds * 1000) throw new Error('A code was sent a moment ago. Please wait ' + Math.ceil((c.otpCooldownSeconds * 1000 - (t - cur.lastSentAt)) / 1000) + ' seconds before asking for another.');
    const sends = cur && cur.day === day ? cur.sendsToday : 0;
    if (sends >= c.otpDailyMax) throw new Error('Too many codes today. Please try again tomorrow.');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0'), salt = randomBytes(16).toString('hex');
    await this.d.store.saveOtp({ email: key, target: number, salt, hash: hashCode(salt, code), expiresAt: t + c.otpMinutes * 60_000, tries: 0, lastSentAt: t, day, sendsToday: sends + 1 });
    try { await this.d.sendWaCode(number, code); } catch (e) {
      const back = await this.d.store.getOtp(key); if (back) { back.hash = ''; back.salt = ''; back.expiresAt = 0; back.lastSentAt = cur ? cur.lastSentAt : 0; await this.d.store.saveOtp(back); }
      this.log('WhatsApp code not sent: ' + String((e as Error).message || e).slice(0, 160));
      throw new Error('The code could not be sent to WhatsApp. Check the number (Mobile & WhatsApp) and try again.');
    }
    return { sentTo: maskPhone({ country: '', number }), expiresMinutes: c.otpMinutes, cooldownSeconds: c.otpCooldownSeconds };
  }
  async verifyWhatsAppCode(email: string, code: unknown): Promise<string> { return this.verifyCode('wa|' + email, code); }
  /** Checks the code; on success the personal e-mail becomes the verified one. */
  async verifyCode(email: string, code: unknown): Promise<string> {
    const cur = await this.d.store.getOtp(email), c = this.d.cfg, t = this.now();
    if (!cur || !cur.hash) throw new Error('Ask for a code first.');
    const spent = async () => { cur.hash = ''; cur.salt = ''; cur.expiresAt = 0; await this.d.store.saveOtp(cur); }; // used / expired: the daily count is kept
    if (cur.expiresAt <= t) { await spent(); throw new Error('This code has expired. Please ask for a new one.'); }
    if (cur.tries >= c.otpMaxTries) { await spent(); throw new Error('Too many wrong tries. Please ask for a new code.'); }
    const v = String(code || '').replace(/\D/g, '');
    if (v.length !== 6 || hashCode(cur.salt, v) !== cur.hash) {
      cur.tries++; await this.d.store.saveOtp(cur);
      const left = c.otpMaxTries - cur.tries;
      if (left <= 0) { await spent(); throw new Error('That code is not right and no tries are left. Please ask for a new code.'); }
      throw new Error('That code is not right. ' + left + ' tr' + (left === 1 ? 'y' : 'ies') + ' left.');
    }
    const target = cur.target; await spent();
    return target;
  }

  /* ───────── Google address suggestions (server-side key; never sent to the browser) ───────── */
  placesOn(): boolean { return !!this.d.cfg.placesKey && !!this.d.fetch; }
  async suggest(input: unknown, country: unknown, session: unknown): Promise<{ placeId: string; main: string; secondary: string }[]> {
    const q = clip(input, 200), cc = String(country || '').toUpperCase(), s = String(session || '').replace(/[^\w-]/g, '').slice(0, 64);
    if (q.length < 3) return [];
    const body: Record<string, unknown> = { input: q, includedPrimaryTypes: ['street_address', 'premise', 'subpremise'], languageCode: 'en' };
    if (/^[A-Z]{2}$/.test(cc)) body.includedRegionCodes = [cc.toLowerCase()];
    if (s) body.sessionToken = s;
    const r = await this.d.fetch!('https://places.googleapis.com/v1/places:autocomplete', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': this.d.cfg.placesKey }, body: JSON.stringify(body) });
    if (r.status !== 200) { this.log('address suggestions not available (HTTP ' + r.status + ')'); throw new Error('Address search is not available right now. Please type your address in the form below.'); }
    const j = await r.json();
    return ((j && j.suggestions) || []).map((x: any) => x && x.placePrediction).filter(Boolean).slice(0, 6).map((p: any) => ({
      placeId: String(p.placeId || ''), main: String((p.structuredFormat && p.structuredFormat.mainText && p.structuredFormat.mainText.text) || (p.text && p.text.text) || ''),
      secondary: String((p.structuredFormat && p.structuredFormat.secondaryText && p.structuredFormat.secondaryText.text) || '') })).filter((x: any) => /^[\w-]{10,300}$/.test(x.placeId));
  }
  async details(placeId: unknown, session: unknown): Promise<Address> {
    const id = String(placeId || ''), s = String(session || '').replace(/[^\w-]/g, '').slice(0, 64);
    if (!/^[\w-]{10,300}$/.test(id)) throw new Error('Pick an address from the list.');
    const r = await this.d.fetch!('https://places.googleapis.com/v1/places/' + encodeURIComponent(id) + (s ? '?sessionToken=' + encodeURIComponent(s) : ''),
      { method: 'GET', headers: { 'X-Goog-Api-Key': this.d.cfg.placesKey, 'X-Goog-FieldMask': 'id,formattedAddress,addressComponents' } });
    if (r.status !== 200) { this.log('address details not available (HTTP ' + r.status + ')'); throw new Error('That address could not be loaded. Please try again, or type it in the form below.'); }
    return addressFromPlace(await r.json(), id);
  }
}

export function hashCode(salt: string, code: string): string { return createHash('sha256').update(salt + ':' + code).digest('hex'); }

/** Places API (New) place → the parts APS mails to. */
export function addressFromPlace(j: any, id: string): Address {
  const comps: any[] = (j && j.addressComponents) || [];
  const get = (type: string, short = false) => { const c = comps.find((x) => (x.types || []).indexOf(type) > -1); return c ? String((short ? c.shortText : c.longText) || '') : ''; };
  const line1 = [get('street_number'), get('route')].filter(Boolean).join(' ') || get('premise');
  return { line1, line2: get('subpremise'), city: get('locality') || get('postal_town') || get('sublocality') || get('administrative_area_level_2'),
    state: get('administrative_area_level_1', true), postalCode: [get('postal_code'), get('postal_code_suffix')].filter(Boolean).join('-'), country: get('country', true),
    formatted: String((j && j.formattedAddress) || ''), placeId: id, source: 'google' };
}
/** The structured form (no Google key / Google not answering): every part checked; US / Canada / India / UK postal formats. */
export function addressFromForm(x: any): Address {
  const a = { line1: clip(x && x.line1, 120), line2: clip(x && x.line2, 60), city: clip(x && x.city, 80), state: clip(x && x.state, 60), postalCode: clip(x && x.postalCode, 12).toUpperCase(), country: String((x && x.country) || '').toUpperCase(), formatted: '', placeId: '', source: 'form' as const };
  if (!/^[A-Z]{2}$/.test(a.country) || getCountries().indexOf(a.country as CountryCode) < 0) throw new Error('Choose your country.');
  if (a.line1.length < 3) throw new Error('Enter your street address.');
  if (a.city.length < 2) throw new Error('Enter your city.');
  if (a.country === 'US' && /^\d{9}$/.test(a.postalCode)) a.postalCode = a.postalCode.slice(0, 5) + '-' + a.postalCode.slice(5); // v0.67.2: ZIP+4 typed without the dash
  const POST: Record<string, RegExp> = { US: /^\d{5}(-\d{4})?$/, CA: /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/, IN: /^\d{6}$/, GB: /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/, AU: /^\d{4}$/ };
  if (POST[a.country] && !POST[a.country].test(a.postalCode)) throw new Error('The postal code does not look right for ' + a.country + '.');
  if (!POST[a.country] && a.postalCode.length < 2) throw new Error('Enter your postal code.');
  if (['US', 'CA', 'IN', 'AU'].indexOf(a.country) > -1 && a.state.length < 2) throw new Error('Enter your state / province.');
  // v0.67.2: tidy for mailing labels — "va" → "VA", "henrico" / "HENRICO" → "Henrico"
  if (a.state.length <= 3) a.state = a.state.toUpperCase();
  const tidy = (x: string) => (x === x.toLowerCase() || x === x.toUpperCase()) ? x.toLowerCase().replace(/(^|[\s\-'.])([a-z])/g, (_m, b, ch) => b + ch.toUpperCase()) : x;
  a.city = tidy(a.city); a.line1 = tidy(a.line1); a.line2 = a.line2 ? tidy(a.line2) : '';
  a.formatted = [a.line1, a.line2, a.city, [a.state, a.postalCode].filter(Boolean).join(' '), a.country].filter(Boolean).join(', ');
  return a;
}
export function emergencyFrom(x: any, own: string): Emergency {
  const e = { name: clip(x && x.name, 100), relationship: RELATIONSHIPS.indexOf(String(x && x.relationship)) > -1 ? String(x.relationship) : '', phone: null as unknown as Phone, email: String((x && x.email) || '').trim().toLowerCase() };
  if (e.name.length < 2) throw new Error('Enter your emergency contact\'s name.');
  if (!e.relationship) throw new Error('Choose how your emergency contact is related to you.');
  e.phone = normalizePhone(x && x.country, x && x.phone, 'emergency contact\'s phone number');
  if (e.email && !isEmail(e.email)) throw new Error('The emergency contact\'s e-mail does not look right (it is optional — you can leave it empty).');
  if (e.email && e.email === own) throw new Error('Enter your emergency contact\'s own e-mail, not yours.');
  return e;
}

const esc = (s: unknown) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);
export function codeMail(to: string, name: string, code: string, minutes: number): MailMessage {
  const html = '<!doctype html><html><body style="margin:0;background:#f6f1f2;font-family:Arial,Helvetica,sans-serif;color:#202124;"><div style="max-width:560px;margin:0 auto;padding:18px;">' +
    '<div style="background:#7a0019;color:#fff;border-radius:12px 12px 0 0;padding:14px 18px;font-size:18px;font-weight:700;">Your APS verification code</div>' +
    '<div style="background:#fff;border-radius:0 0 12px 12px;padding:18px;font-size:15px;line-height:1.55;"><p style="margin:0 0 12px;">Vanakkam ' + esc(name || '') + ',</p>' +
    '<p style="margin:0 0 12px;">Use this code to confirm this e-mail address in My Contact Information on the APS Dashboard:</p>' +
    '<p style="margin:0 0 12px;font-size:30px;font-weight:700;letter-spacing:6px;color:#7a0019;">' + esc(code) + '</p>' +
    '<p style="margin:0 0 12px;">The code expires in ' + minutes + ' minutes. APS will never ask you for this code by phone or message.</p>' +
    '<p style="margin:0;font-size:13px;color:#5f6368;">If you did not ask for this code, you can ignore this e-mail.</p>' +
    '<p style="font-size:14px;margin:16px 0 0;">With gratitude,<br><b>APS Tech Support Team</b><br>Avvaiyar Padasalai Tamil Virtual School</p></div></div></body></html>';
  const text = 'Vanakkam ' + (name || '') + ',\n\nYour APS verification code is ' + code + '\nIt expires in ' + minutes + ' minutes. APS will never ask you for this code by phone or message.\n\nIf you did not ask for this code, you can ignore this e-mail.\n\nWith gratitude,\nAPS Tech Support Team';
  return { to: [to], subject: 'Your APS verification code', html, text }; // the code is never in the subject (subjects appear in logs / previews)
}
