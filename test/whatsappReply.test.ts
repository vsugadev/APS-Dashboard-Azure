/** v0.67.0 — WhatsApp ✅/❌ answers (webhook), scheduled reminders, signed payloads, Meta signature. Data is fake. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'crypto';
import { Registry } from '../src/api/registry';
import { registerAvailText } from '../src/api/endpoints/availText';
import { setWaPost, waPost, signPayload, readPayload, webhookSignatureOk } from '../src/whatsapp/core';
import { whatsappWebhook } from '../src/whatsapp/webhook';
import { WhatsAppAuto, etParts } from '../src/whatsapp/auto';
import { ParticipationService } from '../src/participation/service';
import { MemoryWaStore } from '../src/participation/store';
import { ContactService, DEFAULT_TEXTS } from '../src/contact/service';
import { MemoryContactStore } from '../src/contact/store';
import { availabilityConfigFrom, loadConfig, waSlots } from '../src/config';
import { FixtureDataSource } from '../src/data/sources';
import { G } from '../src/gas/classes.generated';
import { testContext, testConfig, testCourses, D } from './helpers';

const WK = 'WK-2026-12-18', TOKEN = 'EAAtestSECRETtoken123', APPSECRET = 'app-secret-xyz';
const cls = (id: string, name: string) => ({ id, name, nilai: String(G.extractNilaiFromCourseName_(name) || ''), section: '', date: '2026-12-18', status: 'pending', alternative: '', updatedAt: '', onLeave: false }) as any;
async function setup(env: Record<string, string> = {}) {
  const teachers = [{ email: 'priya_aps8001' + D, name: 'Priya R', classes: [cls('101', 'NILAI 3 - EF | FRI 6:30 - 8:00 PM EST | AY26-27'), cls('105', 'NILAI 3 - EG | SAT 6:30 - 8:00 PM EST | AY26-27')] },
    { email: 'kavi_aps8002' + D, name: 'Kavi S', classes: [cls('102', 'NILAI 1 - EA | SAT 10:00 - 11:30 AM EST | AY26-27')] }] as any[];
  const plan = async (weekId: string) => ({ weekId, label: 'Week of Dec 17 - Dec 19, 2026', teachers: JSON.parse(JSON.stringify(weekId === WK ? teachers : [])), answered: 0, appsScriptReminderOn: false }) as any;
  const cfgA = availabilityConfigFrom({ APS_AVAILABILITY_PARTICIPATION: 'on' } as NodeJS.ProcessEnv);
  const base = loadConfig({ APS_WHATSAPP_ACCESS_TOKEN: TOKEN, APS_WHATSAPP_PHONE_NUMBER_ID: '1491224414075091', APS_WHATSAPP_TEMPLATE: 'aps_weekly_availability_v3', APS_WHATSAPP_APP_SECRET: APPSECRET,
    APS_WHATSAPP_VERIFY_TOKEN: 'verify-me', APS_WHATSAPP_TEMPLATE_BUTTONS: 'on', ...env } as any);
  const cfg = { ...testConfig(), availability: cfgA, availabilityText: base.availabilityText, whatsapp: base.whatsapp };
  const ctx = testContext({ cfg });
  ctx.data = new FixtureDataSource({ courses: testCourses(), hmvp: [] });
  ctx.participation = new ParticipationService({ cfg: cfgA, store: new MemoryWaStore(), plan, hmvp: async () => [], headmasterEmails: [], dashboardUrl: 'https://x', nilaiOf: (n: string) => String(G.extractNilaiFromCourseName_(n) || '') } as any);
  (ctx.participation as any).currentWeek = () => WK;
  ctx.contact = new ContactService({ cfg: { enabled: true, deadline: '', remindMax: 3, otpMinutes: 10, otpMaxTries: 5, otpCooldownSeconds: 60, otpDailyMax: 5, placesKey: '', consentVersion: 'v1', texts: DEFAULT_TEXTS } as any, store: new MemoryContactStore(), mail: null as any, fetch: null as any });
  const put = async (email: string, wa: string, opt: string) => ctx.contact!.put(email, { ...(await ctx.contact!.load(email)).p, whatsapp: { country: 'US', number: wa }, whatsappOptIn: opt } as any, email);
  await put('priya_aps8001' + D, '+16035551234', 'OPTED_IN'); await put('kavi_aps8002' + D, '+16035559999', 'OPTED_IN');
  const reg = new Registry(); registerAvailText(reg);
  const saved: any[] = [];
  reg.register('setTeacherAvailabilityStatus', async (c, args) => { const s = await c.sessions.get(String(args[0])); saved.push({ who: s && s.email, role: s && s.role, args: args.slice(1) }); return { ok: true }; });
  return { ctx, reg, saved };
}
const metaMsg = (from: string, payload: string, id = 'wamid.' + Math.random()) => ({ entry: [{ changes: [{ value: { messages: [{ id, from, type: 'button', button: { payload, text: 'x' } }] } }] }] });

test('payload: signed per teacher + week; any change is refused; Meta signature check', async () => {
  const x = await setup(), w = x.ctx.cfg.whatsapp;
  const p = signPayload(w, 'A', WK, 'priya_aps8001' + D);
  assert.deepEqual(readPayload(w, p), { kind: 'A', weekId: WK, email: 'priya_aps8001' + D });
  assert.equal(readPayload(w, p.replace('.A.', '.N.')), null, 'Available cannot be turned into Not available');
  assert.equal(readPayload(w, signPayload({ ...w, appSecret: 'other' }, 'A', WK, 'priya_aps8001' + D)), null, 'another key');
  assert.ok(p.length <= 256, 'Meta payload limit');
  const raw = Buffer.from('{"a":1}'), sig = 'sha256=' + createHmac('sha256', APPSECRET).update(raw).digest('hex');
  assert.equal(webhookSignatureOk(APPSECRET, raw, sig), true); assert.equal(webhookSignatureOk(APPSECRET, Buffer.from('{"a":2}'), sig), false); assert.equal(webhookSignatureOk('', raw, sig), false);
});

test('reminder carries ✅ / ❌ buttons; a tap from the teacher\'s own number records it as their own answer and replies', async () => {
  const sent: any[] = [], keep = waPost;
  setWaPost(async (url, init) => { sent.push(JSON.parse(init.body)); return { status: 200, json: async () => ({ messages: [{ id: 'wamid.X' + sent.length }] }) }; });
  try {
    const x = await setup();
    const out = await (await import('../src/api/endpoints/availText')).sendReminders(x.ctx, ['priya_aps8001' + D], { email: 'admin' + D, role: 'admin' }, null, 'test');
    assert.equal(out.sent, 1);
    const btns = sent[0].template.components.filter((c: any) => c.type === 'button');
    assert.equal(btns.length, 2); assert.equal(btns[0].sub_type, 'quick_reply');
    const yes = btns[0].parameters[0].payload, no = btns[1].parameters[0].payload;
    // someone else's phone: ignored
    await whatsappWebhook(x.ctx, x.reg, metaMsg('16035550000', yes), () => {});
    assert.equal(x.saved.length, 0);
    // the teacher's own phone
    const logs: string[] = [];
    await whatsappWebhook(x.ctx, x.reg, metaMsg('16035551234', yes, 'wamid.1'), (m) => logs.push(m));
    assert.deepEqual(x.saved.map((s) => [s.who, s.role, s.args[0], s.args[1]]), [['priya_aps8001' + D, 'teacher', '101', 'confirmed'], ['priya_aps8001' + D, 'teacher', '105', 'confirmed']]);
    assert.equal(sent[1].type, 'text'); assert.equal(sent[1].to, '16035551234'); assert.match(sent[1].text.body, /Recorded: Available/);
    // Meta delivers the same message again: nothing new
    await whatsappWebhook(x.ctx, x.reg, metaMsg('16035551234', yes, 'wamid.1'), () => {});
    assert.equal(x.saved.length, 2);
    // Not available → Need HM Support
    const x2 = await setup();
    await whatsappWebhook(x2.ctx, x2.reg, metaMsg('16035551234', no), () => {});
    assert.deepEqual(x2.saved.map((s) => s.args.slice(1)), [['not_available', 'need_hm_support'], ['not_available', 'need_hm_support']]);
    assert.match(sent[sent.length - 1].text.body, /Not available.*Head Master will arrange/);
    // an old week's button
    const old = signPayload(x.ctx.cfg.whatsapp, 'A', 'WK-2026-12-11', 'kavi_aps8002' + D);
    await whatsappWebhook(x.ctx, x.reg, metaMsg('16035559999', old), () => {});
    assert.match(sent[sent.length - 1].text.body, /earlier week/); assert.equal(x.saved.length, 2);
  } finally { setWaPost(keep); }
});

test('schedule: "THU 11:00" runs once per week at the slot (ET), opted-in waiting teachers only', async () => {
  assert.deepEqual(waSlots('TUE 18:00, WED 6:00 PM, THU 11:00').map((x) => x.key), ['TUE 18:00', 'WED 18:00', 'THU 11:00'], 'the APS schedule');
  assert.deepEqual(waSlots('THU 11:00, fri 3:30 PM, bad'), [{ dow: 4, h: 11, m: 0, key: 'THU 11:00' }, { dow: 5, h: 15, m: 30, key: 'FRI 15:30' }]);
  const sent: any[] = [], keep = waPost;
  setWaPost(async (_u, init) => { sent.push(JSON.parse(init.body)); return { status: 200, json: async () => ({ messages: [{ id: 'wamid.S' + sent.length }] }) }; });
  try {
    const x = await setup({ APS_WHATSAPP_AUTO: 'THU 11:00' });
    const auto = new WhatsAppAuto(x.ctx, () => {});
    const thu1105 = Date.parse('2026-12-17T16:05:00Z'); // Thu 11:05 AM ET
    assert.equal(etParts(thu1105).dow, 4);
    assert.equal((await auto.tick(Date.parse('2026-12-17T15:55:00Z'))).ran, false, 'before the slot');
    const r = await auto.tick(thu1105);
    assert.equal(r.ran, true); assert.equal(r.sent, 2); assert.equal(sent.length, 2);
    assert.equal((await auto.tick(thu1105 + 10 * 60_000)).ran, false, 'once per slot per week');
    assert.equal((await auto.tick(Date.parse('2026-12-17T17:10:00Z'))).ran, false, 'more than an hour late: not run');
  } finally { setWaPost(keep); }
});
