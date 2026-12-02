/** v0.27.0 test helper: the Apps Script side of the table mirror, following the AzureBridge.gs r145 rules. */
import { normGrid, type MirrorPort, type MirrorRequest, type SheetStatus } from '../src/db/tablesOwner';
import { encodeGrid, decodeGrid } from '../src/db/sheetStore';

/** The Apps Script side as AzureBridge.gs r145 behaves (fingerprint = normalised JSON here). */
export class FakeSheets implements MirrorPort {
  sheets = new Map<string, { v: number; h: string; grid: unknown[][]; exists: boolean }>();
  calls: MirrorRequest[] = [];
  down = false;
  fp(g: unknown[][]): string { return JSON.stringify(normGrid(g)); }
  seed(name: string, grid: unknown[][]) { this.sheets.set(name, { v: 0, h: '', grid: grid.map((r) => r.slice()), exists: true }); }
  edit(name: string, fn: (g: unknown[][]) => void) { const s = this.sheets.get(name)!; fn(s.grid); }
  async send(req: MirrorRequest) {
    if (this.down) throw new Error('NETWORK');
    this.calls.push(req);
    const s = this.sheets.get(req.sheet) || { v: 0, h: '', grid: [], exists: false };
    if (req.mode !== 'ack' && req.version <= s.v) return { version: s.v, hash: s.h, skipped: true };
    const cur = this.fp(s.grid);
    const ok = req.baseHash ? cur === req.baseHash : (!s.h || cur === s.h);
    if (!ok) return { version: s.v, outsideChange: true, stale: true };
    if (req.mode === 'ack') { if (req.version >= s.v) { s.v = req.version; s.h = cur; } this.sheets.set(req.sheet, s); return { version: s.v, hash: cur }; }
    if (req.mode === 'delta') {
      if (req.base !== s.v) return { version: s.v, needFull: true };
      for (const [r, vals] of decodeGrid(req.rows!) as unknown as [number, unknown[]][]) s.grid[r - 1] = vals;
    } else s.grid = decodeGrid(req.grid!);
    s.v = req.version; s.h = this.fp(s.grid); s.exists = true; this.sheets.set(req.sheet, s);
    return { version: s.v, hash: s.h };
  }
  async status(list: { sheet: string }[]) {
    if (this.down) throw new Error('NETWORK');
    const out: Record<string, SheetStatus> = {};
    for (const x of list) { const s = this.sheets.get(x.sheet); const h = s ? this.fp(s.grid) : this.fp([]); out[x.sheet] = { version: s ? s.v : 0, hash: h, exists: !!s && s.exists, changed: !s || !s.h || h !== s.h }; }
    return out;
  }
  async read(sheet: string) { const s = this.sheets.get(sheet); const g = s ? s.grid.map((r) => r.slice()) : []; return { grid: decodeGrid(encodeGrid(g)), version: s ? s.v : 0, hash: this.fp(g), exists: !!s }; }
}

