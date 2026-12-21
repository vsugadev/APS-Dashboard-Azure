/** v0.66.0 — WhatsApp reminder (Availability Text Follow-up ▸ WhatsApp): the SERVER sends the approved template to the WhatsApp number
 *  in My Contact Information, Opt In only, in the person's scope, once per 20 h, test mode, the token never leaves the server. Data is fake. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Registry } from '../src/api/registry';
import { registerAvailText, setWaPost, waPost } from '../src/api/endpoints/availText';
import { ParticipationService } from '../src/participation/service';
import { MemoryWaStore } from '../src/participation/store';
import { ContactService, DEFAULT_TEXTS } from '../src/contact/service';
import { MemoryContactStore } from '../src/contact/store';
import { availabilityConfigFrom, loadConfig, scriptSettingsFrom, whatsappConfigFrom } from '../src/config';
import { FixtureDataSource } from '../src/data/sources';
import { G } from '../src/gas/classes.generated';
import type { PlanTeacher, WeekPlan } from '../src/participation/plan';
import { testContext, testConfig, testCourses, D } from './helpers';

const WK = 'WK-2026-12-18';
const cls = (id: string, name: string, status = 'pending') => ({ id, name, nilai: String(G.extractNilaiFromCourseName_(name) || ''), section: 'Teacher: X📞[+16035550100]', date: '2026-12-18', status, alternative: '', updatedAt: '', onLeave: false }) as any;
const TOKEN = 'EAAtestSECRETtoken123';
async function setup(env: Record<string, string>) {
  const teachers: PlanTeacher[] = [
    { email: 'priya_aps8001' + D, name: 'Priya R', classes: [cls('101', 'NILAI 3 - EF | FRI 6:30 - 8:00 PM EST | AY26-27')] },
    { email: 'kavi_aps8002' + D, name: 'Kavi S', classes: [cls('102', 'NILAI 1 - EA | SAT 10:00 - 11:30 AM EST | AY26-27')] },
    { email: 'tara_aps8003' + D, name: 'Tara B', classes: [cls('103', 'NILAI 1 - EB | SUN 10:00 - 11:30 AM EST | AY26-27')] },
  ] as any;
  const plan = async (weekId: string): Promise<WeekPlan> => ({ weekId, label: 'Week of Dec 17 - Dec 19, 2026', teachers: JSON.parse(JSON.stringify(weekId === WK ? teachers : [])), answered: 0, appsScriptReminderOn: false }) as any;
  const cfgA = availabilityConfigFrom({ APS_AVAILABILITY_PARTICIPATION: 'on' } as NodeJS.ProcessEnv);
  const base = loadConfig({ ...env } as any);
  const cfg = { ...testConfig(), availability: cfgA, availabilityText: base.availabilityText, whatsapp: base.whatsapp };
  const ctx = testContext({ cfg });
  ctx.data = new FixtureDataSource({ courses: testCourses(), hmvp: [{ email: 'vp_aps7001' + D, role: 'VP', displayName: 'VP Valli', scope: ['NILAI 3'], active: true }] });
  ctx.participation = new ParticipationService({ cfg: cfgA, store: new MemoryWaStore(), plan, hmvp: () => ctx.data.readHmVpAssignments!(), headmasterEmails: cfg.headmasterEmails, dashboardUrl: 'https://x', nilaiOf: (n: string) => String(G.extractNilaiFromCourseName_(n) || '') } as any);
  (ctx.participation as any).currentWeek = () => WK;
  const cstore = new MemoryContactStore();
  ctx.contact = new ContactService({ cfg: { enabled: true, deadline: '', remindMax: 3, otpMinutes: 10, otpMaxTries: 5, otpCooldownSeconds: 60, otpDailyMax: 5, placesKey: '', consentVersion: 'v1', texts: DEFAULT_TEXTS } as any, store: cstore, mail: null as any, fetch: null as any });
  const put = async (email: string, wa: string, opt: string) => ctx.contact!.put(email, { ...(await ctx.contact!.load(email)).p, whatsapp: { country: 'US', number: wa }, whatsappOptIn: opt } as any, email);
  await put('priya_aps8001' + D, '+16035551234', 'OPTED_IN');
  await put('kavi_aps8002' + D, '+919884034720', 'OPTED_OUT');
  const reg = new Registry(); registerAvailText(reg);
  return { ctx, reg, as: (email: string, role: string) => ctx.sessions.create({ email, role }) };
}
const ok = (r: any) => { assert.ok(!('err' in r), JSON.stringify(r)); return r.ok; };
const err = (r: any) => { assert.ok('err' in r, 'expected an error: ' + JSON.stringify(r)); return String(r.err); };

test('settings: token read from either name, never a Code.gs setting; missing settings → not set up', async () => {
  assert.equal(whatsappConfigFrom({ aps_whatsapp_access_token: TOKEN } as any).token, TOKEN);
  assert.equal(whatsappConfigFrom({ APS_WHATSAPP_ACCESS_TOKEN: TOKEN } as any).token, TOKEN);
  assert.ok(!('APS_WHATSAPP_ACCESS_TOKEN' in scriptSettingsFrom({ APS_WHATSAPP_ACCESS_TOKEN: TOKEN } as any)), 'never reaches Code.gs');
  const x = await setup({ APS_WHATSAPP_ACCESS_TOKEN: TOKEN });
  const admin = await x.as('admin' + D, 'admin');
  const r = ok(await x.reg.call(x.ctx, 'weeklyConfirmTextList', [admin]));
  assert.equal(r.whatsapp.ready, false); assert.deepEqual(r.whatsapp.missing, ['APS_WHATSAPP_PHONE_NUMBER_ID', 'APS_WHATSAPP_TEMPLATE']);
  assert.ok(!JSON.stringify(r).includes(TOKEN), 'the token never goes to the browser');
  assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmWhatsAppSend', [admin, ['priya_aps8001' + D]])), /not set up yet/);
});

test('send: Opt In only, masked numbers, template + parameters, audit, once per 20 h, BOD refused, test mode', async () => {
  const sent: any[] = []; const keep = waPost;
  setWaPost(async (url, init) => { sent.push({ url, init }); return { status: 200, json: async () => ({ messages: [{ id: 'wamid.ABC123' }] }) }; });
  try {
    const x = await setup({ APS_WHATSAPP_ACCESS_TOKEN: TOKEN, APS_WHATSAPP_PHONE_NUMBER_ID: '1234567890', APS_WHATSAPP_TEMPLATE: 'aps_weekly_availability' });
    const admin = await x.as('admin' + D, 'admin');
    let r = ok(await x.reg.call(x.ctx, 'weeklyConfirmTextList', [admin]));
    const all = r.usCa.concat(r.world), by = (e: string) => all.find((t: any) => t.email === e);
    assert.equal(by('priya_aps8001' + D).wa.state, 'ready'); assert.equal(by('priya_aps8001' + D).wa.masked, '+1 ••• 1234');
    assert.equal(by('kavi_aps8002' + D).wa.state, 'not_opted_in'); assert.equal(by('tara_aps8003' + D).wa.state, 'no_profile');
    assert.ok(!JSON.stringify(r).includes('6035551234'), 'full numbers are not shown');
    const out = ok(await x.reg.call(x.ctx, 'weeklyConfirmWhatsAppSend', [admin, ['priya_aps8001' + D, 'kavi_aps8002' + D, 'tara_aps8003' + D]]));
    assert.equal(out.sent, 1); assert.deepEqual(out.results.map((z: any) => z.result), ['sent', 'skipped', 'skipped']);
    assert.equal(sent.length, 1); assert.equal(sent[0].url, 'https://graph.facebook.com/v21.0/1234567890/messages');
    assert.equal(sent[0].init.headers.Authorization, 'Bearer ' + TOKEN);
    const body = JSON.parse(sent[0].init.body);
    assert.equal(body.to, '16035551234'); assert.equal(body.template.name, 'aps_weekly_availability'); assert.equal(body.template.language.code, 'en_US');
    assert.deepEqual(body.template.components[0].parameters.map((p: any) => p.text), ['Priya R', 'Dec 17–19', 'NILAI 3 - EF (Fri 6:30 PM ET)']);
    r = ok(await x.reg.call(x.ctx, 'weeklyConfirmTextList', [admin]));
    assert.equal(r.audit[0].action, 'WHATSAPP_SENT'); assert.match(r.audit[0].text, /to \+1 ••• 1234 · template aps_weekly_availability/); assert.ok(!JSON.stringify(r.audit).includes(TOKEN));
    const again = ok(await x.reg.call(x.ctx, 'weeklyConfirmWhatsAppSend', [admin, ['priya_aps8001' + D]]));
    assert.equal(again.sent, 0); assert.match(again.results[0].detail, /last 20 hours/); assert.equal(sent.length, 1);
    assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmWhatsAppSend', [await x.as('bod@amchats.org', 'vcfo_amchsts_bod'), ['priya_aps8001' + D]])), /only Admin/);
    assert.match(err(await x.reg.call(x.ctx, 'weeklyConfirmWhatsAppSend', [await x.as('priya_aps8001' + D, 'teacher'), ['priya_aps8001' + D]])), /for Admins/);
    // test mode: only the test number gets it
    const t = await setup({ APS_WHATSAPP_ACCESS_TOKEN: TOKEN, APS_WHATSAPP_PHONE_NUMBER_ID: '1234567890', APS_WHATSAPP_TEMPLATE: 'aps_weekly_availability', APS_WHATSAPP_TEST_TO: '+1 (603) 555-0199' });
    const o2 = ok(await t.reg.call(t.ctx, 'weeklyConfirmWhatsAppSend', [await t.as('admin' + D, 'admin'), ['priya_aps8001' + D]]));
    assert.equal(o2.test, true); assert.equal(JSON.parse(sent[1].init.body).to, '16035550199');
    // Meta refuses → recorded as failed, the reason shown, no token in it
    setWaPost(async () => ({ status: 400, json: async () => ({ error: { code: 132001, message: 'Template name does not exist in the translation' } }) }));
    const f = await setup({ APS_WHATSAPP_ACCESS_TOKEN: TOKEN, APS_WHATSAPP_PHONE_NUMBER_ID: '1234567890', APS_WHATSAPP_TEMPLATE: 'aps_weekly_availability' });
    const o3 = ok(await f.reg.call(f.ctx, 'weeklyConfirmWhatsAppSend', [await f.as('admin' + D, 'admin'), ['priya_aps8001' + D]]));
    assert.equal(o3.failed, 1); assert.match(o3.results[0].detail, /132001.*Template name does not exist/);
  } finally { setWaPost(keep); }
});

test('page: WhatsApp sub-tab, confirm before sending to all, no innerHTML / browser storage', () => {
  const js = readFileSync(join(__dirname, '..', '..', 'public', 'aps-avail-text.js'), 'utf8');
  assert.match(js, /💬 WhatsApp \(/); assert.match(js, /Yes, send/); assert.match(js, /weeklyConfirmWhatsAppSend/);
  assert.ok(!/innerHTML|localStorage|sessionStorage/.test(js));
});
