/**
 * v0.58.1 — Zoho CRM Student Contacts, read in bulk for Google Workspace User Management (one pass per sync, ~1 call per 200 students):
 *   which APS e-mails Zoho knows as students (so a student not in an ACTIVE Google Classroom class right now is not "No APS record"),
 *   and their family (parent) e-mail for reminder e-mails — the same module / fields as the Student Transcript parent lookup
 *   (ZOHO_STUDENT_MODULE, ZOHO_FIELD_STUDENT_EMAIL, TRANSCRIPT_PARENT_EMAIL_FIELDS). Read only.
 */
import type { AppConfig } from '../config';
import { zohoProxyFor, type ZohoProxy } from '../zoho/zohoProxy';

const EMAIL = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/;
export interface ZohoIndex { at: number; students: Map<string, string[]> } // APS e-mail → parent e-mails
export type ZohoIndexLoader = () => Promise<ZohoIndex | null>;

export function zohoStudentIndex(cfg: AppConfig, proxy: ZohoProxy = zohoProxyFor(cfg), maxPages = 60): ZohoIndexLoader {
  const settings = (cfg.scriptSettings || {}) as Record<string, string>;
  return async () => {
    if (!proxy.configured()) return null;
    const want = String(settings.ZOHO_STUDENT_MODULE || '').trim();
    const mods = await proxy.request('get', '/settings/modules', null);
    const list: any[] = ((mods.body as any) || {}).modules || [];
    const mod = list.find((m: any) => want ? m.api_name === want : /^student\s*contacts?$/i.test(String(m.plural_label || '')) || /^student\s*contacts?$/i.test(String(m.singular_label || '')) || /^student_?contacts?$/i.test(String(m.api_name || '')));
    if (!mod) throw new Error('Student Contacts module not found in Zoho');
    const fr = await proxy.request('get', '/settings/fields?module=' + encodeURIComponent(mod.api_name), null);
    const fields: any[] = ((fr.body as any) || {}).fields || [];
    const key = String(settings.ZOHO_FIELD_STUDENT_EMAIL || 'Student_APS_Email_Address');
    const configured = String(process.env.TRANSCRIPT_PARENT_EMAIL_FIELDS || '').split(/[\s,]+/).filter(Boolean);
    const parents = configured.length ? configured.filter((a) => fields.some((f) => f.api_name === a))
      : fields.filter((f) => /e-?mail/i.test(String(f.field_label || '')) && /(parent|father|mother|guardian)/i.test(String(f.field_label || ''))).map((f) => String(f.api_name));
    const want2 = [key].concat(parents).slice(0, 20).join(',');
    const students = new Map<string, string[]>();
    let token = '';
    for (let page = 1; page <= maxPages; page++) {
      const r = await proxy.request('get', '/' + encodeURIComponent(mod.api_name) + '?fields=' + encodeURIComponent(want2) + '&per_page=200' + (token ? '&page_token=' + encodeURIComponent(token) : '&page=' + page), null);
      if (r.code === 204) break;
      if (r.code !== 200) throw new Error('Zoho Student Contacts read failed (HTTP ' + r.code + ')');
      const b: any = r.body || {};
      for (const rec of b.data || []) {
        const e = String(rec[key] || '').trim().toLowerCase(); if (!EMAIL.test(e)) continue;
        const ps = students.get(e) || [];
        for (const f of parents) { const p = String(rec[f] || '').trim().toLowerCase(); if (EMAIL.test(p) && p !== e && ps.indexOf(p) < 0) ps.push(p); }
        students.set(e, ps);
      }
      const info = b.info || {};
      if (!info.more_records) break;
      token = String(info.next_page_token || '');
      if (!token && page * 200 >= 2000) break; // Zoho allows page numbers only up to 2,000 records without a page token
    }
    return { at: Date.now(), students };
  };
}
