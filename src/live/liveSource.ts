/**
 * Phase 3 — Apps Script's live data on Azure.
 *
 * While Apps Script is production it keeps the live data (online now, last login, onboarded, manual class status,
 * on-call teachers, Hide/Show, sync status, admin settings saved from the dashboard …) in its Script / User Properties.
 * Azure cannot read those directly, so the live Apps Script answers ONE signed, read-only request (AzureBridge.gs,
 * routed by doPost) with an allow-listed snapshot. Azure keeps it for LIVE_TTL_MS, shares one fetch between
 * concurrent requests, and filters it again with the same allow-list (src/live/allowlist.ts) — defence in depth.
 *
 * Signature: HMAC-SHA256(APPS_SCRIPT_BRIDGE_SECRET, ts + '.' + nonce + '.' + p), as the Parent Portal bridge.
 * The secret lives in Key Vault (Azure) and Script Property AZURE_BRIDGE_SECRET (Apps Script); never logged.
 */
import crypto from 'crypto';
import fs from 'fs';
import { filterLive } from './allowlist';
import { REQUEST } from '../app/requestContext';
import type { AppConfig } from '../config';

/** The bridge is used only with the real /exec address and a long enough secret (config warnings say why not). */
export function bridgeUsable(cfg: AppConfig): boolean {
  return /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(cfg.appsScriptBridgeUrl) && cfg.appsScriptBridgeSecret.length >= 32;
}

export interface LiveProps { script: Record<string, string>; user: Record<string, string> }
export interface LiveSnapshot extends LiveProps { at: number; ok: boolean }
export interface LiveSource { get(): Promise<LiveProps>; status(): { ok: boolean; at: number; error: string }; /** write phase: next get() fetches again */ invalidate?(): void }

export const LIVE_TTL_MS = 20_000;            // presence is "online" for minutes; 20 s keeps it as fresh as a page refresh
export const LIVE_STALE_MAX_MS = 5 * 60_000;
export const LIVE_SWR_MAX_MS = 5 * 60_000;      // v0.62.0: was 90 s — after a quiet spell people waited 3–8 s for Apps Script (1,994 + 946 properties); a background refresh follows at once
/** v0.62.0: while people use the dashboard, the snapshot is refreshed in the background every 30 s, so nobody waits for it. */
export const LIVE_WARM_EVERY_MS = 30_000, LIVE_WARM_IDLE_MS = 10 * 60_000;         // v0.48.0: up to 90 s old → answered at once, refreshed in the background  // after a failed refresh, the last good snapshot is used up to 5 minutes
const EMPTY: LiveProps = { script: {}, user: {} };

/** No bridge configured (local development, tests without live data): Phase 2 behaviour — nothing stored. */
export class EmptyLiveSource implements LiveSource {
  async get(): Promise<LiveProps> { return { script: {}, user: {} }; }
  status() { return { ok: false, at: 0, error: 'not configured' }; }
}

/** Tests / local development: a fixed snapshot, filtered by the same allow-list as the real one. */
export class FixtureLiveSource implements LiveSource {
  constructor(private snap: LiveProps) {}
  static fromFile(path: string): FixtureLiveSource {
    try { const j = JSON.parse(fs.readFileSync(path, 'utf8')); return new FixtureLiveSource(j && j.live ? j.live : EMPTY); }
    catch { return new FixtureLiveSource(EMPTY); }
  }
  async get(): Promise<LiveProps> { const f = filterLive(this.snap); return { script: { ...f.script }, user: { ...f.user } }; }
  status() { return { ok: true, at: Date.now(), error: '' }; }
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; redirect: 'follow'; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export class AppsScriptLiveSource implements LiveSource {
  private last: LiveSnapshot | null = null;
  private inflight: Promise<LiveSnapshot> | null = null;
  private lastError = '';
  private lastLogged = 0;
  constructor(private url: string, private secret: string, private fetchImpl: FetchLike = fetch as unknown as FetchLike, private now: () => number = Date.now) {}
  /** v0.17.0: optional copy in Azure SQL (src/db/liveMirror.ts) — saved once a minute, used after a restart while the bridge fails. */
  private mirror: import('../db/liveMirror').LiveMirrorStore | null = null;
  private lastSaved = 0;
  private triedMirror = false;
  private fromMirror = false;
  useMirror(m: import('../db/liveMirror').LiveMirrorStore): this { this.mirror = m; return this; }

  private stale = false;
  status() { return { ok: !!this.last && this.last.ok, at: this.last ? this.last.at : 0, error: this.lastError }; }
  /** v0.10.0: a save went through to Apps Script — the next read fetches a fresh snapshot (the old one stays as fallback). */
  invalidate(): void { this.stale = true; }

  private usedAt = 0;
  private warmTimer: NodeJS.Timeout | null = null;
  /** v0.62.0: keeps the snapshot fresh in the background while the dashboard is in use (nothing runs when nobody is on it). */
  startWarm(everyMs = LIVE_WARM_EVERY_MS): void {
    if (this.warmTimer) return;
    this.warmTimer = setInterval(() => { this.warm(); }, everyMs); this.warmTimer.unref?.();
  }
  /** One warm-up step (tests call it directly): refresh when someone used it in the last 10 min and the snapshot is 20 s old. */
  warm(): boolean {
    const t = this.now();
    if (this.inflight || !this.usedAt || t - this.usedAt > LIVE_WARM_IDLE_MS || (this.last && !this.stale && t - this.last.at < LIVE_TTL_MS)) return false;
    this.inflight = this.fetchOnce().finally(() => { this.inflight = null; });
    this.inflight.then((s) => this.gotSnapshot(s), (e) => this.failed(e, t));
    return true;
  }
  async get(): Promise<LiveProps> {
    const t = this.now(); this.usedAt = t;
    if (this.last && !this.stale && t - this.last.at < LIVE_TTL_MS) return copy(this.last);
    const rq = REQUEST.getStore(), t0 = Date.now();
    try { return await this.getSlow(t); } finally { if (rq) rq.liveMs = (rq.liveMs || 0) + (Date.now() - t0); }
  }
  private async getSlow(t: number): Promise<LiveProps> {
    // v0.48.0 (performance): a snapshot a little past its 20 s is answered AT ONCE while a fresh one is fetched in the background —
    // every screen used to wait 3–6 s for Apps Script whenever the snapshot had just expired. Not after a save (`stale`): the person
    // who saved still waits for the fresh snapshot, so they always see their own change.
    if (this.last && this.last.ok && !this.stale && !this.fromMirror && t - this.last.at < LIVE_SWR_MAX_MS) {
      if (!this.inflight) { this.inflight = this.fetchOnce().finally(() => { this.inflight = null; }); this.inflight.then((s) => this.gotSnapshot(s), (e) => this.failed(e, t)); }
      return copy(this.last);
    }
    if (!this.inflight) this.inflight = this.fetchOnce().finally(() => { this.inflight = null; });
    try {
      return copy(this.gotSnapshot(await this.inflight));
    }
    catch (e) {
      if (!this.last && this.mirror && !this.triedMirror) { // restarted while Apps Script does not answer: start from the copy in Azure SQL
        this.triedMirror = true;
        try { const c = await this.mirror.load(); if (c && t - c.at <= 30 * 60_000) { this.last = { script: { ...c.props.script }, user: { ...c.props.user }, at: c.at, ok: true }; this.fromMirror = true; console.warn('[Live] Apps Script bridge failed after a restart — using the settings copy from Azure SQL (' + Math.round((t - c.at) / 60000) + ' min old).'); } }
        catch { /* no copy */ }
      }
      this.failed(e, t);
      if (this.last && t - this.last.at < (this.fromMirror ? 30 * 60_000 : LIVE_STALE_MAX_MS)) return copy(this.last);
      return { script: {}, user: {} };
    }
  }

  /** A fresh snapshot arrived (awaited or in the background): keep it, clear the error, save the Azure SQL copy at most once a minute. */
  private gotSnapshot(s: LiveSnapshot): LiveSnapshot {
    this.last = s; this.lastError = ''; this.stale = false; this.fromMirror = false;
    if (this.mirror && s.at - this.lastSaved >= 60_000) { this.lastSaved = s.at; const m = this.mirror, snap = { script: s.script, user: s.user }; m.save(snap, s.at).catch((e) => console.warn('[Live] settings copy not saved in Azure SQL: ' + String((e as Error).message).slice(0, 80))); }
    return s;
  }
  /** A fetch failed: short code only (never the body), logged at most once a minute. */
  private failed(e: unknown, t: number): void {
    this.lastError = String((e as Error).message || e).slice(0, 120);
    if (t - this.lastLogged > 60_000) { this.lastLogged = t; console.warn('[Live] Apps Script bridge failed: ' + this.lastError + (this.last && t - this.last.at < LIVE_STALE_MAX_MS ? ' — using the last snapshot' : ' — live data empty')); }
  }

  /** One signed request. Errors carry a short code only — never the secret, the body or Google's page. */
  private async fetchOnce(): Promise<LiveSnapshot> {
    const r = (await bridgeCall(this.url, this.secret, { action: 'liveSnapshot', v: 1 }, this.fetchImpl, this.now)) || {};
    const f = filterLive({ script: strMap(r.script), user: strMap(r.user) });
    return { ...f, at: this.now(), ok: true };
  }
}

/**
 * One signed bridge request (shared by the snapshot and the r131 heartbeat): HMAC-SHA256(secret, ts.nonce.p).
 * Returns the bridge's `result`; throws Error(<SHORT_CODE>) — never the secret, the body or Google's page.
 */
/** v0.29.1: JSON with every non-ASCII character written as \uXXXX — the same value after JSON.parse, but the signed text is
 *  pure ASCII, so the HMAC is the same whatever character set Apps Script reads the request body in (Tamil names in a mirrored
 *  sheet gave BAD_SIGNATURE). */
export function asciiJson(v: unknown): string { return JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')); }
export async function bridgeCall(url: string, secret: string, payload: Record<string, unknown>, fetchImpl: FetchLike, now: () => number = Date.now, timeoutMs = 0): Promise<any> {
  const p = asciiJson(payload);
  const ts = String(now()), nonce = crypto.randomUUID();
  const sig = crypto.createHmac('sha256', secret).update(ts + '.' + nonce + '.' + p).digest('hex');
  let res: Awaited<ReturnType<FetchLike>>;
  try { res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ azure: 1, p, ts, nonce, sig }), redirect: 'follow', ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}) }); }
  catch (e) { throw new Error(/abort|timeout/i.test(String((e as Error).name) + String((e as Error).message)) ? 'TIMEOUT' : 'NETWORK'); }
  if (!res.ok) throw new Error('HTTP_' + res.status);
  let j: any;
  try { j = JSON.parse(await res.text()); } catch { throw new Error('NOT_JSON (check APPS_SCRIPT_BRIDGE_URL is the /exec address)'); }
  if (!j || j.ok !== true) throw new Error(String((j && j.code) || 'BRIDGE_ERROR').replace(/[^A-Z_]/g, '').slice(0, 40) || 'BRIDGE_ERROR');
  return j.result;
}

function strMap(o: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (typeof v === 'string') out[k] = v;
  return out;
}
function copy(s: LiveProps): LiveProps { return { script: { ...s.script }, user: { ...s.user } }; }

/**
 * v0.8.3 — a fingerprint to compare the two copies of the bridge secret WITHOUT showing it: the first 8 hex characters
 * of SHA-256(secret). Apps Script prints the same value (AzureBridgeSetup.gs ONE_TIME_azureBridgeFingerprint). 32 bits
 * of a hash of a 244-bit random value — reveals nothing usable.
 */
export function secretFingerprint(secret: string): string {
  return crypto.createHash('sha256').update(String(secret), 'utf8').digest('hex').slice(0, 8);
}
