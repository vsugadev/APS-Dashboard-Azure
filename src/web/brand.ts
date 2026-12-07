/**
 * v0.51.0 — the official Avvaiyarpadasalai logo for the error pages, at /brand/aps-logo.
 * Order: a file the APS team placed in public/brand/ (aps-logo.png / .jpg / .svg — the approved asset, untouched), else the official
 * logo the dashboard already uses on the APS website (TRANSCRIPT_LOGO_URL, default https://www.avvaiyarpadasalai.org/media/aps-logo.jpg),
 * fetched once and kept in memory for a day. Nothing is redrawn or converted, so proportions, colours and transparency are the original's.
 */
import fs from 'node:fs';
import path from 'node:path';

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
export interface Logo { body: Buffer; type: string }

export class BrandLogo {
  private cached: { at: number; v: Logo | null } | null = null;
  private inflight: Promise<Logo | null> | null = null;
  constructor(private publicDir: string, private officialUrl: string, private fetchImpl: typeof fetch = fetch, private now: () => number = Date.now) {}
  private local(): Logo | null {
    for (const name of ['aps-logo.png', 'aps-logo.svg', 'aps-logo.jpg', 'aps-logo.jpeg', 'aps-logo.webp']) {
      const f = path.join(this.publicDir, 'brand', name);
      try { if (fs.existsSync(f)) return { body: fs.readFileSync(f), type: TYPES[path.extname(f)] }; } catch { /* next */ }
    }
    return null;
  }
  async get(): Promise<Logo | null> {
    const l = this.local(); if (l) return l;
    const t = this.now();
    if (this.cached && t - this.cached.at < (this.cached.v ? 86_400_000 : 300_000)) return this.cached.v;  // a failed fetch is retried after 5 min
    if (!/^https:\/\//.test(this.officialUrl)) return null;
    if (!this.inflight) this.inflight = (async () => {
      try {
        const r = await this.fetchImpl(this.officialUrl, { signal: AbortSignal.timeout(10_000) });
        const type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (!r.ok || !/^image\/(png|jpeg|svg\+xml|webp)$/.test(type)) return null;
        const body = Buffer.from(await r.arrayBuffer());
        return body.length > 0 && body.length < 2_000_000 ? { body, type } : null;
      } catch { return null; }
    })().then((v) => { this.cached = { at: this.now(), v }; this.inflight = null; return v; });
    return this.inflight;
  }
}
