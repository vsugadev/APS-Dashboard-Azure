/** v0.65.0 — Contact & Emergency Information: own profile only (session e-mail), e-mail code (hash only, expiry, tries, cooldown, daily cap),
 *  phones (country code, international format), Google address suggestions through the server, structured form, emergency contacts,
 *  WhatsApp consent log, soft gate, students asked too (v0.65.1), progress view (status only, HM their Nilai), bypass (Admin, audited). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Registry } from '../src/api/registry';
import { registerContact, inClassNow } from '../src/api/endpoints/contact';
import { ContactService, normalizePhone, addressFromForm, addressFromPlace, missingOf, emptyProfile, maskPhone, DEFAULT_TEXTS } from '../src/contact/service';
import { MemoryContactStore } from '../src/contact/store';
import { contactConfigFrom, loadConfig } from '../src/config';
import { FixtureDataSource } from '../src/data/sources';
import { DashboardPage } from '../src/web/render';
import type { MailMessage } from '../src/mail/gmailSender';
import { testContext, testConfig, testCourses, D } from './helpers';

function setup(env: Record<string, string> = {}, opt: { now?: number; family?: Map<string, string[]> | null; places?: boolean } = {}) {
  let now = opt.now || Date.parse('2026-12-16T15:00:00Z'); // a Wednesday, no class
  const cfgC = contactConfigFrom({ CONTACT_PROFILE: 'on', ...(opt.places ? { GOOGLE_PLACES_API_KEY: 'test-key-123' } : {}), ...env } as any);
  const ctx = testContext({ cfg: { ...testConfig(), contactProfile: cfgC } as any });
  ctx.data = new FixtureDataSource({ courses: testCourses(), hmvp: [{ email: 'vp_aps7001' + D, role: 'VP', displayName: 'VP Valli', scope: ['NILAI 3'], active: true }] });
  const store = new MemoryContactStore(), mails: MailMessage[] = [], fetched: { url: string; headers: Record<string, string>; body?: string }[] = [];
  ctx.contact = new ContactService({ cfg: cfgC, store, mail: { send: async (m) => { mails.push(m); return { ok: true, mode: 'LIVE' }; } }, now: () => now, log: () => undefined,
    familyIndex: async () => (opt.family === null ? null : { students: opt.family || new Map([['meena_aps5555' + D, ['mom@gmail.com']]]) }),
    fetch: async (url, init) => { fetched.push({ url, headers: init.headers, body: init.body });
      if (/:autocomplete$/.test(url)) return { status: 200, json: async () => ({ suggestions: [{ placePrediction: { placeId: 'ChIJabcdefghij123', text: { text: '123 Main St, Richmond, VA, USA' }, structuredFormat: { mainText: { text: '123 Main St' }, secondaryText: { text: 'Richmond, VA, USA' } } } }] }) };
      return { status: 200, json: async () => ({ id: 'ChIJabcdefghij123', formattedAddress: '123 Main St, Richmond, VA 23233, USA', addressComponents: [
        { longText: '123', shortText: '123', types: ['street_number'] }, { longText: 'Main Street', shortText: 'Main St', types: ['route'] }, { longText: 'Richmond', shortText: 'Richmond', types: ['locality', 'political'] },
        { longText: 'Virginia', shortText: 'VA', types: ['administrative_area_level_1'] }, { longText: '23233', shortText: '23233', types: ['postal_code'] }, { longText: 'United States', shortText: 'US', types: ['country'] }] }) }; } });
  const reg = new Registry(); registerContact(reg);
  return { ctx, reg, store, mails, fetched, as: (e: string, r: string) => ctx.sessions.create({ email: e, role: r }), at: (t: number) => { now = t; }, now: () => now };
}
const ok = (r: any) => { assert.ok(!('err' in r), JSON.stringify(r)); return r.ok; };
const err = (r: any) => { assert.ok('err' in r, 'expected an error: ' + JSON.stringify(r)); return String(r.err); };
const codeOf = (m: MailMessage) => /\b(\d{6})\b/.exec(m.text)![1];

test('phones, addresses, completeness (pure rules)', () => {
  assert.deepEqual(normalizePhone('US', '(804) 555-1234', 'mobile number'), { country: 'US', number: '+18045551234' });
  assert.deepEqual(normalizePhone('IN', '98840 34720', 'mobile number'), { country: 'IN', number: '+919884034720' });
  assert.throws(() => normalizePhone('', '8045551234', 'mobile number'), /country code/);
  assert.throws(() => normalizePhone('IN', '12345', 'mobile number'), /does not look right for IN \(\+91\)/);
  assert.equal(maskPhone({ country: 'US', number: '+18045551234' }), '+1 ••• 1234');
  const a = addressFromForm({ country: 'US', line1: '123 Main St', line2: 'Apt 4', city: 'Richmond', state: 'VA', postalCode: '23233' });
  assert.equal(a.formatted, '123 Main St, Apt 4, Richmond, VA 23233, US');
  assert.throws(() => addressFromForm({ country: 'US', line1: '1 A St', city: 'Xyz', state: 'VA', postalCode: '2323' }), /postal code/);
  assert.throws(() => addressFromForm({ country: 'CA', line1: '1 A St', city: 'Toronto', state: 'ON', postalCode: '12345' }), /postal code/);
  const g = addressFromPlace({ formattedAddress: 'f', addressComponents: [{ longText: '9', types: ['street_number'] }, { longText: 'Oak Rd', types: ['route'] }, { longText: 'Chennai', types: ['locality'] }, { shortText: 'TN', longText: 'Tamil Nadu', types: ['administrative_area_level_1'] }, { longText: '600001', types: ['postal_code'] }, { shortText: 'IN', types: ['country'] }] }, 'ChIJxxxxxxxxxx');
  assert.deepEqual([g.line1, g.city, g.state, g.postalCode, g.country, g.source], ['9 Oak Rd', 'Chennai', 'TN', '600001', 'IN', 'google']);
  assert.deepEqual(missingOf(emptyProfile()), ['email', 'mobile', 'whatsapp', 'address', 'whatsappChoice'], 'v0.67.2: emergency contact is not required');
  const staffOut = { ...emptyProfile(), staff: true, whatsapp: { country: 'US', number: '+18045551234' }, whatsappOptIn: 'OPTED_OUT' } as any;
  assert.ok(missingOf(staffOut).indexOf('whatsappChoice') > -1, 'staff must Opt In');
  assert.ok(missingOf({ ...staffOut, staff: false }).indexOf('whatsappChoice') < 0, 'a student may Opt Out');
  assert.ok(missingOf({ ...staffOut, whatsappOptIn: 'OPTED_IN' }, true).indexOf('whatsappVerify') > -1, 'staff verify the WhatsApp number when codes are set up');
  assert.ok(missingOf({ ...staffOut, whatsappOptIn: 'OPTED_IN', whatsappVerifiedAt: 'x', whatsappVerifiedNumber: '+18045551234' }, true).indexOf('whatsappVerify') < 0);
  assert.ok(missingOf({ ...staffOut, whatsappOptIn: 'OPTED_IN', whatsappVerifiedAt: 'x', whatsappVerifiedNumber: '+18045550000' }, true).indexOf('whatsappVerify') > -1, 'a changed number needs a new code');
  const tidy = addressFromForm({ country: 'US', line1: '1211 afternoon path', city: 'henrico', state: 'va', postalCode: '232331234' });
  assert.deepEqual([tidy.line1, tidy.city, tidy.state, tidy.postalCode], ['1211 Afternoon Path', 'Henrico', 'VA', '23233-1234']);
  assert.throws(() => addressFromForm({ country: 'US', line1: '124541 Addredd', city: 'Henrico', state: 'VA', postalCode: '232654' }), /postal code/, 'the recording: 6-digit ZIP refused');
  assert.equal(contactConfigFrom({} as any).enabled, false); assert.equal(contactConfigFrom({} as any).texts.notice, DEFAULT_TEXTS.notice);
  assert.equal(contactConfigFrom({ CONTACT_PROFILE_DEADLINE: 'next week' } as any).deadline, '');
});

test('e-mail code: only a salted hash is stored; wrong code, tries, expiry, cooldown, daily cap; verified e-mail; nothing in the audit', async () => {
  const x = setup(); const t = await x.as('priya_aps8001' + D, 'teacher');
  assert.match(err(await x.reg.call(x.ctx, 'contactCodeSend', [t, 'priya_aps8001' + D])), /not your APS e-mail/);
  ok({ ok: (await x.reg.call(x.ctx, 'contactCodeSend', [t, 'Priya.R@Gmail.com'])) });
  const code = codeOf(x.mails[0]); const row = (await x.store.getOtp('priya_aps8001' + D))!;
  assert.notEqual(row.hash, code); assert.ok(!JSON.stringify(row).includes(code), 'code never stored'); assert.ok(!x.mails[0].subject.includes(code), 'not in the subject');
  assert.match(err(await x.reg.call(x.ctx, 'contactCodeSend', [t, 'priya.r@gmail.com'])), /wait \d+ seconds/);
  assert.match(err(await x.reg.call(x.ctx, 'contactCodeVerify', [t, '000000' === code ? '111111' : '000000'])), /not right\. 4 tries left/);
  ok(await x.reg.call(x.ctx, 'contactCodeVerify', [t, code]));
  const p = JSON.parse((await x.store.get('priya_aps8001' + D))!.data);
  assert.equal(p.personalEmail, 'priya.r@gmail.com'); assert.ok(p.personalEmailVerifiedAt);
  assert.ok(!JSON.stringify(x.store.log).includes(code)); assert.ok(!JSON.stringify(x.store.log).includes('priya.r@gmail.com'), 'audit masks the e-mail');
  // expiry
  x.at(x.now() + 120_000); ok({ ok: await x.reg.call(x.ctx, 'contactCodeSend', [t, 'new@gmail.com']) });
  x.at(x.now() + 11 * 60_000); assert.match(err(await x.reg.call(x.ctx, 'contactCodeVerify', [t, codeOf(x.mails[1])])), /expired/);
  // too many tries
  x.at(x.now() + 120_000); await x.reg.call(x.ctx, 'contactCodeSend', [t, 'new@gmail.com']); const c3 = codeOf(x.mails[2]), wrong = c3 === '123456' ? '654321' : '123456';
  for (let i = 0; i < 4; i++) await x.reg.call(x.ctx, 'contactCodeVerify', [t, wrong]);
  assert.match(err(await x.reg.call(x.ctx, 'contactCodeVerify', [t, wrong])), /no tries are left/);
  assert.match(err(await x.reg.call(x.ctx, 'contactCodeVerify', [t, c3])), /Ask for a code first/);
  // daily cap (5 a day)
  for (let i = 0; i < 2; i++) { x.at(x.now() + 120_000); await x.reg.call(x.ctx, 'contactCodeSend', [t, 'new@gmail.com']); }
  x.at(x.now() + 120_000); assert.match(err(await x.reg.call(x.ctx, 'contactCodeSend', [t, 'new@gmail.com'])), /Too many codes today/);
});

test('sections: phones (same as mobile), emergency (second optional, e-mail optional), WhatsApp consent log; complete; own profile only', async () => {
  const x = setup({}, { places: true }); const e = 'priya_aps8001' + D, t = await x.as(e, 'teacher');
  ok(await x.reg.call(x.ctx, 'contactSave', [t, 'phones', { mobileCountry: 'US', mobile: '804 555 1234', whatsappSameAsMobile: true }]));
  assert.match(err(await x.reg.call(x.ctx, 'contactSave', [t, 'emergency', { contacts: [{ name: 'Raj', relationship: 'Spouse', country: 'IN', phone: '12345' }] }])), /does not look right for IN/);
  ok(await x.reg.call(x.ctx, 'contactSave', [t, 'emergency', { contacts: [{ name: 'Raj Kumar', relationship: 'Spouse', country: 'IN', phone: '98840 34720', email: '' }, { name: '', phone: '' }] }]));
  assert.match(err(await x.reg.call(x.ctx, 'contactSave', [t, 'whatsapp', { choice: 'MAYBE' }])), /Opt In or Opt Out/);
  ok(await x.reg.call(x.ctx, 'contactSave', [t, 'whatsapp', { choice: 'OPTED_IN' }]));
  assert.match(err(await x.reg.call(x.ctx, 'contactSave', [t, 'whatsapp', { choice: 'OPTED_OUT' }])), /Teachers and APS staff need WhatsApp Opt In/);
  assert.deepEqual(x.store.consent.map((c) => c.choice), ['OPTED_IN']); assert.equal(x.store.consent[0].version, 'v1-2026-12');
  // address: suggestions through the server (key never returned), picked address fetched again from Google on confirm, unit kept
  const sug = ok({ ok: await x.reg.call(x.ctx, 'contactAddressSuggest', [t, '123 Main', 'US', 'sess-1']) }) as any;
  assert.equal(sug.ok.list[0].placeId, 'ChIJabcdefghij123'); assert.ok(!JSON.stringify(sug).includes('test-key-123'));
  assert.equal(x.fetched[0].headers['X-Goog-Api-Key'], 'test-key-123'); assert.deepEqual(JSON.parse(x.fetched[0].body!).includedRegionCodes, ['us']);
  const conf = await x.reg.call(x.ctx, 'contactAddressConfirm', [t, { placeId: 'ChIJabcdefghij123', line2: 'Apt 4', city: 'FAKE CITY' }]); ok(conf);
  let p = JSON.parse((await x.store.get(e))!.data);
  assert.equal(p.address.city, 'Richmond', 'the browser cannot change a picked address'); assert.equal(p.address.line2, 'Apt 4'); assert.equal(p.address.postalCode, '23233');
  assert.ok(!JSON.stringify(x.store.log).includes('Main'), 'no full address in the audit');
  // e-mail → complete
  await x.reg.call(x.ctx, 'contactCodeSend', [t, 'p@gmail.com']); ok(await x.reg.call(x.ctx, 'contactCodeVerify', [t, codeOf(x.mails[0])]));
  const st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [t]) }) as any).ok;
  assert.equal(st.status, 'COMPLETE'); assert.deepEqual(st.missing, []); assert.equal(st.gate.show, false);
  // another person never sees it; the page cannot name another e-mail
  const k = await x.as('kavi_aps8002' + D, 'teacher');
  const other = (ok({ ok: await x.reg.call(x.ctx, 'contactGet', [k]) }) as any).ok;
  assert.equal(other.profile.mobile, null); assert.equal(other.apsEmail, 'kavi_aps8002' + D);
  p = JSON.parse((await x.store.get(e))!.data); assert.equal(p.mobile.number, '+18045551234');
});

test('soft gate: Remind me later until the deadline (3 times); after it no skipping — except during the person\'s class time; Admin 7-day bypass (audited)', async () => {
  const x = setup({ CONTACT_PROFILE_DEADLINE: '2026-12-31' }); const e = 'priya_aps8001' + D, t = await x.as(e, 'teacher');
  let st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [t]) }) as any).ok;
  assert.equal(st.gate.show, true); assert.equal(st.gate.canSkip, true); assert.equal(st.gate.remindLeft, 3);
  for (let i = 0; i < 3; i++) ok(await x.reg.call(x.ctx, 'contactRemindLater', [t]));
  assert.match(err(await x.reg.call(x.ctx, 'contactRemindLater', [t])), /used all reminders/);
  st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [t]) }) as any).ok; assert.equal(st.gate.canSkip, false);
  // Friday 6:45 PM ET = inside Priya's NILAI 3 class (FRI 6:30 - 8:00 PM) → never blocked
  x.at(Date.parse('2027-01-08T23:45:00Z'));
  st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [t]) }) as any).ok; assert.equal(st.gate.classNow, true); assert.equal(st.gate.canSkip, true);
  x.at(Date.parse('2027-01-06T15:00:00Z')); // after the deadline, no class
  st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [t]) }) as any).ok; assert.equal(st.gate.canSkip, false);
  assert.match(err(await x.reg.call(x.ctx, 'contactBypass', [await x.as('vp_aps7001' + D, 'headmaster'), e])), /Only an Admin/);
  ok(await x.reg.call(x.ctx, 'contactBypass', [await x.as('admin' + D, 'admin'), e]));
  st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [t]) }) as any).ok; assert.equal(st.gate.show, false);
  assert.ok(x.store.log.some((a) => a.event === 'GATE_BYPASS' && a.by === 'admin' + D));
  assert.equal(inClassNow(testCourses() as any, e, new Date('2027-01-08T23:45:00Z')), true);
  assert.equal(inClassNow(testCourses() as any, e, new Date('2027-01-09T23:45:00Z')), false);
});

test('v0.65.1 students: asked like teachers (own form + gate), family status kept; progress view lists teachers and students, status only, HM / VP their Nilai', async () => {
  const x = setup(); const s = await x.as('meena_aps5555' + D, 'student');
  let st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [s]) }) as any).ok;
  assert.equal(st.kind, 'staff'); assert.equal(st.student, true); assert.equal(st.gate.show, true, 'students get the prompt too'); assert.equal(st.family, 'unknown', 'first call starts the Zoho read');
  await new Promise((r) => setImmediate(r));
  st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [s]) }) as any).ok; assert.equal(st.family, 'on_file'); assert.ok(!JSON.stringify(st).includes('mom@'), 'no parent e-mail shown');
  const a = await x.as('arun_aps5556' + D, 'student'); assert.equal((ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [a]) }) as any).ok.family, 'needs_update');
  const g = (ok({ ok: await x.reg.call(x.ctx, 'contactGet', [s]) }) as any).ok; assert.equal(g.apsEmail, 'meena_aps5555' + D);
  ok({ ok: await x.reg.call(x.ctx, 'contactSave', [s, 'phones', { mobileCountry: 'US', mobile: '(415) 555-2671', whatsappSameAsMobile: true }]) });
  st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [s]) }) as any).ok; assert.ok(st.missing.indexOf('mobile') < 0, 'student saved own mobile');
  assert.match(err(await x.reg.call(x.ctx, 'contactProgress', [await x.as('priya_aps8001' + D, 'teacher')])), /for Admins/);
  const adm = (ok({ ok: await x.reg.call(x.ctx, 'contactProgress', [await x.as('admin' + D, 'admin')]) }) as any).ok;
  assert.ok(adm.rows.some((r: any) => r.email === 'priya_aps8001' + D && r.status === 'NOT_STARTED')); assert.ok(adm.rows.some((r: any) => r.role === 'Student'), 'students listed'); assert.equal(adm.canBypass, true);
  assert.ok(!JSON.stringify(adm).match(/\+1\d{10}|gmail/), 'status only, no contact values');
  const vp = (ok({ ok: await x.reg.call(x.ctx, 'contactProgress', [await x.as('vp_aps7001' + D, 'headmaster')]) }) as any).ok;
  assert.ok(vp.rows.every((r: any) => r.nilai.indexOf('NILAI 3') > -1), 'VP: NILAI 3 only'); assert.equal(vp.canBypass, false);
});

test('the page: script only with CONTACT_PROFILE; shim allows only contact* calls; no innerHTML / browser storage; menu item; switch off', async () => {
  const page = new DashboardPage(join(__dirname, '..', '..', 'public', 'Dashboard.html'));
  const v = { authUrl: 'https://accounts.google.com/x', token: null, user: null, error: null } as any;
  assert.ok(!page.render(v).includes('aps-contact.js')); assert.ok(page.render({ ...v, contact: true }).includes('<script src="/aps-contact.js" defer></script>'));
  const shim = readFileSync(join(__dirname, '..', '..', 'public', 'aps-gas-shim.js'), 'utf8'); assert.match(shim, /window\.apsContact = \{\s*call: function \(fn, args, onOk, onErr\) \{ if \(!\/\^contact\[A-Za-z\]\+\$\//);
  const js = readFileSync(join(__dirname, '..', '..', 'public', 'aps-contact.js'), 'utf8');
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|localStorage|sessionStorage|document\.write/);
  assert.match(readFileSync(join(__dirname, '..', '..', 'public', 'aps-nav.js'), 'utf8'), /\['tabContactStatus', 'Contact Information Status'\]/);
  assert.equal(loadConfig({} as any).contactProfile.enabled, false);
  const x = setup({ CONTACT_PROFILE: 'off' }); x.ctx.contact = undefined;
  assert.deepEqual(ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [await x.as('priya_aps8001' + D, 'teacher')]) }).ok, { enabled: false });
});

test('v0.67.2 WhatsApp number code (teachers / staff): sent on WhatsApp, hashed, verified; required only when set up', async () => {
  const x = setup(); const e = 'priya_aps8001' + D, t = await x.as(e, 'teacher');
  const sent: { to: string; code: string }[] = [];
  (x.ctx.contact as any).d.sendWaCode = async (to: string, code: string) => { sent.push({ to, code }); };
  ok(await x.reg.call(x.ctx, 'contactSave', [t, 'phones', { mobileCountry: 'US', mobile: '804 555 1234', whatsappSameAsMobile: true }]));
  ok(await x.reg.call(x.ctx, 'contactSave', [t, 'whatsapp', { choice: 'OPTED_IN' }]));
  let st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [t]) }) as any).ok;
  assert.ok(st.missing.indexOf('whatsappVerify') > -1); assert.equal(st.staff, true); assert.equal(st.waVerifyOn, true);
  const r = ok({ ok: await x.reg.call(x.ctx, 'contactWaCodeSend', [t]) }) as any;
  assert.equal(sent[0].to, '+18045551234'); assert.match(sent[0].code, /^\d{6}$/); assert.equal(r.ok.sentTo, '+1 ••• 1234');
  assert.ok(!JSON.stringify(x.store).includes(sent[0].code), 'only a hash is kept');
  assert.match(err(await x.reg.call(x.ctx, 'contactWaCodeVerify', [t, '000000' === sent[0].code ? '111111' : '000000'])), /not right/);
  ok(await x.reg.call(x.ctx, 'contactWaCodeVerify', [t, sent[0].code]));
  st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [t]) }) as any).ok;
  assert.ok(st.missing.indexOf('whatsappVerify') < 0); assert.equal(st.summary.whatsappVerified, true);
  // a new number → verify again
  ok(await x.reg.call(x.ctx, 'contactSave', [t, 'phones', { mobileCountry: 'US', mobile: '804 555 9999', whatsappSameAsMobile: true }]));
  st = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [t]) }) as any).ok;
  assert.ok(st.missing.indexOf('whatsappVerify') > -1);
  // a student: Opt Out allowed, no verification needed
  const s2 = await x.as('meena_aps5555' + D, 'student');
  ok(await x.reg.call(x.ctx, 'contactSave', [s2, 'phones', { mobileCountry: 'US', mobile: '804 555 2222', whatsappSameAsMobile: true }]));
  ok(await x.reg.call(x.ctx, 'contactSave', [s2, 'whatsapp', { choice: 'OPTED_OUT' }]));
  const ss = (ok({ ok: await x.reg.call(x.ctx, 'contactStatus', [s2]) }) as any).ok;
  assert.ok(ss.missing.indexOf('whatsappChoice') < 0 && ss.missing.indexOf('whatsappVerify') < 0);
});
