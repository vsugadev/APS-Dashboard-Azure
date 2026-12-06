/**
 * v0.46.0 — the OFFICIAL parent e-mail for a transcript: read from Zoho CRM (Student Contacts — the school's record of families) by
 * Azure with the Key Vault Zoho credentials (v0.42.0). Never typed in by a user.
 *   module   Script Property ZOHO_STUDENT_MODULE, else the module labelled "Student Contacts" (as Code.gs zhMeta_)
 *   match    the student's APS e-mail in ZOHO_FIELD_STUDENT_EMAIL (default Student_APS_Email_Address), exactly ONE record
 *   parents  app setting TRANSCRIPT_PARENT_EMAIL_FIELDS (Zoho API names, comma list), else every e-mail field whose label names a
 *            parent / father / mother / guardian
 * Valid addresses only, never the student's own APS address; nothing found → the Parent option is not offered.
 */
import type { AppConfig } from '../config';
import { zohoProxyFor, type ZohoProxy } from '../zoho/zohoProxy';

const EMAIL = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/;
let meta: { at: number; module: string; key: string; parents: string[] } | null = null;

export interface ParentLookup { emails: string[]; reason?: string }
export type ParentFinder = (studentEmail: string) => Promise<ParentLookup>;

export function zohoParentFinder(cfg: AppConfig, proxy: ZohoProxy = zohoProxyFor(cfg), now: () => number = Date.now): ParentFinder {
  const settings = (cfg.scriptSettings || {}) as Record<string, string>;
  const loadMeta = async () => {
    if (meta && now() - meta.at < 6 * 3600_000) return meta;
    const want = String(settings.ZOHO_STUDENT_MODULE || '').trim();
    const mods = await proxy.request('get', '/settings/modules', null);
    const list = ((mods.body as any) || {}).modules || [];
    const mod = list.find((m: any) => want ? m.api_name === want : /^student\s*contacts?$/i.test(String(m.plural_label || '')) || /^student\s*contacts?$/i.test(String(m.singular_label || '')) || /^student_?contacts?$/i.test(String(m.api_name || '')));
    if (!mod) throw new Error('Student Contacts module not found in Zoho');
    const fr = await proxy.request('get', '/settings/fields?module=' + encodeURIComponent(mod.api_name), null);
    const fields: any[] = ((fr.body as any) || {}).fields || [];
    const configured = String(process.env.TRANSCRIPT_PARENT_EMAIL_FIELDS || '').split(/[\s,]+/).filter(Boolean);
    const parents = configured.length ? configured.filter((a) => fields.some((f) => f.api_name === a))
      : fields.filter((f) => /e-?mail/i.test(String(f.field_label || '')) && /(parent|father|mother|guardian)/i.test(String(f.field_label || ''))).map((f) => String(f.api_name));
    meta = { at: now(), module: String(mod.api_name), key: String(settings.ZOHO_FIELD_STUDENT_EMAIL || 'Student_APS_Email_Address'), parents };
    return meta;
  };
  return async (studentEmail: string) => {
    if (!proxy.configured()) return { emails: [], reason: 'Zoho is not set up on Azure' };
    try {
      const m = await loadMeta();
      if (!m.parents.length) return { emails: [], reason: 'no parent e-mail field in Zoho Student Contacts (set TRANSCRIPT_PARENT_EMAIL_FIELDS)' };
      const esc = (v: string) => v.replace(/([(),\\])/g, '\\$1');
      const r = await proxy.request('get', '/' + encodeURIComponent(m.module) + '/search?criteria=' + encodeURIComponent('(' + m.key + ':equals:' + esc(studentEmail) + ')'), null);
      const recs: any[] = r.code === 200 ? (((r.body as any) || {}).data || []) : [];
      if (r.code !== 200 && r.code !== 204) return { emails: [], reason: 'Zoho search failed (HTTP ' + r.code + ')' };
      if (recs.length !== 1) return { emails: [], reason: recs.length ? 'more than one Zoho record for this student' : 'student not found in Zoho' };
      const out: string[] = [];
      for (const f of m.parents) { const e = String(recs[0][f] || '').trim().toLowerCase(); if (EMAIL.test(e) && e !== studentEmail && out.indexOf(e) < 0) out.push(e); }
      return out.length ? { emails: out } : { emails: [], reason: 'no parent e-mail on the Zoho record' };
    } catch (e) { return { emails: [], reason: String((e as Error).message || e).slice(0, 120) }; }
  };
}
export const maskEmail = (e: string) => { const [u, d] = String(e).split('@'); return (u ? u.slice(0, 2) : '') + '•••@' + (d || ''); };
