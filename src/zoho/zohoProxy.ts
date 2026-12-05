/**
 * v0.42.0 — Zoho CRM is called by AZURE, with the Key Vault credentials of the APS Dashboard App Service (ZOHO_CLIENT_ID /
 * ZOHO_CLIENT_SECRET / ZOHO_REFRESH_TOKEN, optional ZOHO_ACCOUNTS_URL / ZOHO_API_DOMAIN for the data centre). The client is the Parent
 * Portal's (refresh-token grant, token in memory, one refresh on a 401, secrets scrubbed from every message, data-centre allow-list).
 *
 * The Zoho CRM Sync screens (Code.gs zh*) keep running where they run today; with Apps Script Script Property ZOHO_VIA_AZURE=on (r157)
 * EVERY Zoho request they make is sent to Azure (signed reverse action zohoFetch) and Azure makes it. So the Zoho credentials live in
 * Azure Key Vault only, and the Script Properties ZOHO_CLIENT_SECRET / ZOHO_REFRESH_TOKEN can be removed from Apps Script.
 *
 * Only the requests Code.gs makes are accepted (CRM API v3, as Code.gs builds them):
 *   GET  /settings/modules · /settings/fields?module=M · /M?… (records, by ids, pages) · /M/search?…
 *   PUT  /M   with { data: [ ≤ 100 records, each with an id ] }  — updates only: no create, no delete, no settings change
 */
type Fetch = typeof fetch;
export interface ZohoCreds { clientId: string; clientSecret: string; refreshToken: string; accountsUrl: string; apiDomain: string }
export class ZohoError extends Error { constructor(public code: string, message: string) { super(message); } }

const ACCOUNTS_RE = /^https:\/\/accounts\.zoho\.(com|eu|in|com\.au|jp|ca|com\.cn|sa|uk)$/;
const API_RE = /^https:\/\/www\.zohoapis\.(com|eu|in|com\.au|jp|ca|com\.cn|sa|uk)$/;
export const zohoDomainsValid = (c: Pick<ZohoCreds, 'accountsUrl' | 'apiDomain'>) => ACCOUNTS_RE.test(c.accountsUrl) && API_RE.test(c.apiDomain);
export function scrub(s: string, c: ZohoCreds): string {
  return [c.clientSecret, c.refreshToken, c.clientId].filter((x) => x && x.length > 6).reduce((t, x) => t.split(x).join('***'), String(s))
    .replace(/(Zoho-oauthtoken|Bearer)\s+[\w.-]+/gi, '$1 ***').replace(/\b(access_token|refresh_token|client_secret)(["']?\s*[:=]\s*["']?)[^\s,"&)]+/gi, '$1$2***');
}

export class ZohoProxy {
  private token: { value: string; exp: number } | null = null; private pending: Promise<string> | null = null;
  calls = 0; errors = 0;
  constructor(private c: ZohoCreds, private fetchImpl: Fetch = ((u: any, i: any) => fetch(u, i)) as Fetch, private now: () => number = Date.now) {}
  configured(): boolean { return !!(this.c.clientId && this.c.clientSecret && this.c.refreshToken) && zohoDomainsValid(this.c); }
  /** Where it connects (no secret). */
  describe(): string { return this.configured() ? this.c.apiDomain.replace('https://www.', '') + ' (sign-in ' + this.c.accountsUrl.replace('https://', '') + ')' : 'not configured'; }

  private async accessToken(force = false): Promise<string> {
    if (!force && this.token && this.token.exp - 60_000 > this.now()) return this.token.value;
    if (this.pending) return this.pending;
    this.pending = (async () => {
      if (!this.configured()) throw new ZohoError('ZOHO_NOT_CONFIGURED', 'Zoho is not set up on Azure (app settings ZOHO_CLIENT_ID / ZOHO_CLIENT_SECRET / ZOHO_REFRESH_TOKEN).');
      const body = new URLSearchParams({ refresh_token: this.c.refreshToken, client_id: this.c.clientId, client_secret: this.c.clientSecret, grant_type: 'refresh_token' });
      const r = await this.fetchImpl(this.c.accountsUrl + '/oauth/v2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(), signal: AbortSignal.timeout(20000) });
      let j: any = null; try { j = await r.json(); } catch { j = null; }
      if (!r.ok || !j || !j.access_token) throw new ZohoError('ZOHO_AUTH', 'Zoho sign-in failed on Azure (' + scrub(String((j && j.error) || 'HTTP ' + r.status), this.c).slice(0, 60) + '). Check the ZOHO_* app settings (Key Vault) and the data centre.');
      this.token = { value: String(j.access_token), exp: this.now() + Number(j.expires_in || 3600) * 1000 };
      return this.token.value;
    })();
    try { return await this.pending; } finally { this.pending = null; }
  }

  /** One Zoho CRM v3 request exactly as Code.gs zhFetch_ makes it: { code, body, text }. Retries once with a fresh token after 401. */
  async request(method: 'get' | 'put', path: string, payload: unknown): Promise<{ code: number; body: unknown; text: string }> {
    const go = async (tok: string) => this.fetchImpl(this.c.apiDomain + '/crm/v3' + path, {
      method: method.toUpperCase(), headers: { Authorization: 'Zoho-oauthtoken ' + tok, ...(payload !== null && payload !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: payload !== null && payload !== undefined ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(40000) });
    this.calls++;
    let r = await go(await this.accessToken());
    if (r.status === 401) r = await go(await this.accessToken(true));
    const text = r.status === 204 ? '' : await r.text();
    let body: unknown = null; try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (r.status >= 400) this.errors++;
    return { code: r.status, body, text: scrub(text, this.c).slice(0, 300) };
  }
}

const MOD = '[A-Za-z][A-Za-z0-9_]{0,60}';
const RESERVED = /^(settings|users|org|coql|actions|bulk|__)/i;
/** The requests Code.gs makes — anything else is refused. Returns the checked request or the reason. */
export function checkZohoRequest(p: { method?: unknown; path?: unknown; payload?: unknown }): { method: 'get' | 'put'; path: string; payload: unknown } | string {
  const method = String(p.method || '').toLowerCase(), path = String(p.path || '');
  if (method !== 'get' && method !== 'put') return 'method not allowed (' + method.slice(0, 10) + ')';
  if (!path.startsWith('/') || path.length > 2000 || /[\s#\\]|\.\.|\/\//.test(path)) return 'bad path';
  if (method === 'get') {
    if (path === '/settings/modules') return { method, path, payload: null };
    if (new RegExp('^/settings/fields\\?module=' + MOD + '$').test(path)) return { method, path, payload: null };
    const m = new RegExp('^/(' + MOD + ')(/search)?(\\?[^?]*)?$').exec(path);
    if (m && !RESERVED.test(m[1])) return { method, path, payload: null };
    return 'GET path not allowed';
  }
  const m = new RegExp('^/(' + MOD + ')$').exec(path);
  if (!m || RESERVED.test(m[1])) return 'PUT path not allowed';
  const data = p.payload && typeof p.payload === 'object' ? (p.payload as any).data : null;
  if (!Array.isArray(data) || !data.length || data.length > 100) return 'PUT needs { data: [1–100 records] }';
  if (!data.every((r: any) => r && typeof r === 'object' && /^\d{5,25}$/.test(String(r.id || '')))) return 'PUT updates existing records only (every record needs its id)';
  return { method, path, payload: { data } };
}

let shared: { key: string; proxy: ZohoProxy } | null = null;
/** The one client of this process for these settings. */
export function zohoProxyFor(cfg: { zohoClientId: string; zohoClientSecret: string; zohoRefreshToken: string; zohoAccountsUrl: string; zohoApiDomain: string }): ZohoProxy {
  const key = [cfg.zohoClientId, cfg.zohoAccountsUrl, cfg.zohoApiDomain, cfg.zohoRefreshToken.length].join('|');
  if (!shared || shared.key !== key) shared = { key, proxy: new ZohoProxy({ clientId: cfg.zohoClientId, clientSecret: cfg.zohoClientSecret, refreshToken: cfg.zohoRefreshToken, accountsUrl: cfg.zohoAccountsUrl, apiDomain: cfg.zohoApiDomain }) };
  return shared.proxy;
}
