/**
 * v0.24.0 (performance #2) — reuse recent answers of the read screens Azure answers itself.
 * Key = function + session token + arguments, so an answer is only ever given back to the same signed-in session with the
 * same input (never across people). Kept `ttlMs` (PERF_CACHE_SECONDS, default 30 s); ANY save through the bridge clears it all
 * (writes.ts), so a change is seen at once by the person who made it and everyone else. On every hit the caller re-checks the
 * session (and the test group) first. Bounded (oldest dropped). In memory only — nothing is stored anywhere.
 */
export class ResponseCache {
  private map = new Map<string, { at: number; out: { ok: unknown } }>();
  hits = 0; misses = 0;
  constructor(public ttlMs = 30_000, private max = 600, private now: () => number = Date.now) {}
  key(name: string, args: unknown[]): string | null {
    if (typeof args[0] !== 'string' || !args[0]) return null;
    let rest = '';
    try { rest = JSON.stringify(args.slice(1)); } catch { return null; }
    return rest.length > 4000 ? null : name + '\u0000' + args[0] + '\u0000' + rest;
  }
  get(k: string): { ok: unknown } | null {
    const e = this.map.get(k);
    if (!e) { this.misses++; return null; }
    if (this.now() - e.at > this.ttlMs) { this.map.delete(k); this.misses++; return null; }
    this.hits++;
    return e.out;
  }
  set(k: string, out: { ok: unknown }): void {
    if (this.ttlMs <= 0) return;
    if (this.map.size >= this.max) { const first = this.map.keys().next().value; if (first !== undefined) this.map.delete(first); }
    this.map.set(k, { at: this.now(), out });
  }
  clear(): void { this.map.clear(); this.swr.clear(); this.gen++; }

  /* v0.53.0 (performance) — the SLOW read screens (exam paper monitoring, grades, assignment monitoring): the last answer FOR THIS PERSON
   * (e-mail + role + arguments — never another person's) is shown AT ONCE, and refreshed in the background when it is older than
   * `swrFreshMs` (60 s); older than `swrMaxMs` (PERF_SWR_SECONDS, default 300 s) → the person waits for a fresh one, as before.
   * Any save clears it (clear() above — the same places that clear the 30-s cache). `gen` stops a refresh that started before a save
   * from storing its now-old answer. 0 = off. */
  swrFreshMs = 60_000; swrMaxMs = 300_000; swrHits = 0; swrStale = 0;
  private swr = new Map<string, { at: number; out: { ok: unknown }; refreshing?: boolean }>();
  private gen = 0;
  generation(): number { return this.gen; }
  swrKey(name: string, who: { email: string; role: string }, args: unknown[]): string | null {
    let rest = ''; try { rest = JSON.stringify(args.slice(1)); } catch { return null; }
    return rest.length > 4000 ? null : name + '\u0000' + who.email + '\u0000' + who.role + '\u0000' + rest;
  }
  /** fresh: use it; stale: use it AND refresh (the caller starts the refresh when `refresh` is true — once per key); null: wait. */
  swrGet(k: string): { out: { ok: unknown }; refresh: boolean } | null {
    if (this.swrMaxMs <= 0) return null;
    const e = this.swr.get(k); if (!e) return null;
    const age = this.now() - e.at;
    if (age > this.swrMaxMs) { this.swr.delete(k); return null; }
    if (age <= this.swrFreshMs) { this.swrHits++; return { out: e.out, refresh: false }; }
    this.swrStale++;
    const refresh = !e.refreshing; e.refreshing = true;
    return { out: e.out, refresh };
  }
  swrSet(k: string, out: { ok: unknown }, gen: number): void {
    if (this.swrMaxMs <= 0 || gen !== this.gen) return; // a save happened meanwhile: never store the older answer
    if (this.swr.size >= this.max) { const first = this.swr.keys().next().value; if (first !== undefined) this.swr.delete(first); }
    this.swr.delete(k); this.swr.set(k, { at: this.now(), out });
  }
  swrDrop(k: string): void { this.swr.delete(k); }
  swrSize(): number { return this.swr.size; }
  size(): number { return this.map.size; }
}
/** One per process; writes.ts clears it after every save. */
export const responseCache = new ResponseCache();
