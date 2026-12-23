/**
 * v0.66.0 / v0.67.0 — WhatsApp Cloud API (Meta), SERVER ONLY. The access token and app secret are read from the Azure app settings
 * (Key Vault) and kept in memory: never sent to a browser, never written to a log or the audit (errors have "Bearer …" removed).
 */
import { createHmac, timingSafeEqual } from 'crypto';
import type { AppConfig } from '../config';

export type WaCfg = AppConfig['whatsapp'];
export type WaPost = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; json(): Promise<any> }>;
export let waPost: WaPost = (u, i) => fetch(u, i) as unknown as Promise<{ status: number; json(): Promise<any> }>;
export function setWaPost(f: WaPost): void { waPost = f; }

export function whatsappMissing(w: WaCfg): string[] {
  const m: string[] = [];
  if (!w.token) m.push('APS_WHATSAPP_ACCESS_TOKEN'); if (!w.phoneId) m.push('APS_WHATSAPP_PHONE_NUMBER_ID'); if (!w.template) m.push('APS_WHATSAPP_TEMPLATE');
  return m;
}
export const digitsOf = (x: string) => String(x || '').replace(/\D/g, '');
export const maskNo = (e164: string) => { const d = digitsOf(e164); return d.length > 4 ? '+' + d.slice(0, d.length > 11 ? d.length - 10 : 1) + ' ••• ' + d.slice(-4) : ''; };
/** Template parameters may not hold new lines, tabs or more than 4 spaces in a row (Meta rule). */
export const waParam = (x: string) => String(x || '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 900) || '-';

async function post(w: WaCfg, body: unknown): Promise<string> {
  const r = await waPost('https://graph.facebook.com/' + w.apiVersion + '/' + w.phoneId + '/messages',
    { method: 'POST', headers: { Authorization: 'Bearer ' + w.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let j: any = {}; try { j = await r.json(); } catch { j = {}; }
  if (r.status >= 200 && r.status < 300 && j && j.messages && j.messages[0] && j.messages[0].id) return String(j.messages[0].id);
  const e = (j && j.error) || {};
  throw new Error(('WhatsApp refused (' + r.status + (e.code ? ', code ' + e.code : '') + '): ' + String(e.message || e.error_user_msg || 'no reason given')).replace(/Bearer\s+\S+/g, 'Bearer •••').slice(0, 240));
}
/** One template message; `buttons` = the payloads of the template's quick-reply buttons (in order). Returns Meta's message id. */
export async function sendWhatsAppTemplate(w: WaCfg, to: string, params: string[], buttons: string[] = [], template = w.template): Promise<string> {
  const components: any[] = [{ type: 'body', parameters: params.map((t) => ({ type: 'text', text: waParam(t) })) }];
  buttons.forEach((p, i) => components.push({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload: p }] }));
  return post(w, { messaging_product: 'whatsapp', to: digitsOf(to), type: 'template', template: { name: template, language: { code: w.lang }, components } });
}
/** v0.67.2: a one-time code with an approved AUTHENTICATION template (body {{1}} = code; Copy code button carries the code too). */
export async function sendWhatsAppAuthCode(w: WaCfg, to: string, code: string): Promise<string> {
  return post(w, { messaging_product: 'whatsapp', to: digitsOf(to), type: 'template', template: { name: w.otpTemplate, language: { code: w.lang },
    components: [{ type: 'body', parameters: [{ type: 'text', text: code }] }, { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] }] } });
}
/** A plain reply — allowed (and free) only inside the 24 hours after the person wrote to the school's number. */
export async function sendWhatsAppText(w: WaCfg, to: string, text: string): Promise<string> {
  return post(w, { messaging_product: 'whatsapp', to: digitsOf(to), type: 'text', text: { preview_url: false, body: String(text).slice(0, 1000) } });
}

/* ───── button payloads: signed, so a reply can only answer for the teacher and week it was sent for ───── */
const keyOf = (w: WaCfg) => 'aps-wa-v1|' + (w.appSecret || w.token);
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
export function signPayload(w: WaCfg, kind: 'A' | 'N', weekId: string, email: string): string {
  const body = kind + '.' + weekId + '.' + b64(email);
  return 'APS1.' + body + '.' + createHmac('sha256', keyOf(w)).update(body).digest('base64url').slice(0, 22);
}
export function readPayload(w: WaCfg, payload: unknown): { kind: 'A' | 'N'; weekId: string; email: string } | null {
  const m = /^APS1\.([AN])\.([\w-]{1,40})\.([\w-]{1,300})\.([\w-]{22})$/.exec(String(payload || ''));
  if (!m) return null;
  const want = createHmac('sha256', keyOf(w)).update(m[1] + '.' + m[2] + '.' + m[3]).digest('base64url').slice(0, 22);
  if (want.length !== m[4].length || !timingSafeEqual(Buffer.from(want), Buffer.from(m[4]))) return null;
  let email = ''; try { email = Buffer.from(m[3], 'base64url').toString('utf8'); } catch { return null; }
  return { kind: m[1] as 'A' | 'N', weekId: m[2], email };
}
/** Meta signs every webhook call: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body). */
export function webhookSignatureOk(appSecret: string, raw: Buffer, header: unknown): boolean {
  if (!appSecret || !Buffer.isBuffer(raw)) return false;
  const got = String(header || '').replace(/^sha256=/, '');
  const want = createHmac('sha256', appSecret).update(raw).digest('hex');
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
