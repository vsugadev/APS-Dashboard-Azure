/**
 * v0.67.3 Weekly Attendance export (Azure only). CSV and Excel are made in the browser from the rows the person already sees;
 * PDF is laid out here (pdf-lib):
 *   attExportPdf(token, { title, filters, rows })  → { name, base64 }
 * Any signed-in person may lay out rows they send (nothing is read from the data here — the rows came from the person's own
 * role-scoped Weekly Attendance). Limits: 5,000 rows, 15 short columns.
 */
import type { Registry } from '../registry';
import { requireSession } from '../../app/context';
import { attendancePdf, ATT_EXPORT_COLUMNS } from '../../attendance/exportPdf';

const MAX_ROWS = 5000;
const clean = (v: unknown, n: number) => String(v === null || v === undefined ? '' : v).replace(/[\r\n\t]+/g, ' ').slice(0, n);

export function registerAttExport(reg: Registry): void {
  reg.register('attExportPdf', async (ctx, [token, payload]) => {
    const s = await requireSession(ctx, token);
    const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const rows = (Array.isArray(p.rows) ? p.rows : []).slice(0, MAX_ROWS)
      .map((r) => (Array.isArray(r) ? r : []).slice(0, ATT_EXPORT_COLUMNS.length).map((c) => clean(c, 160)));
    const title = clean(p.title, 160) || 'Weekly Attendance', filters = clean(p.filters, 400);
    const at = new Date().toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
    const bytes = await attendancePdf(rows, { title, filters, generatedBy: s.email, generatedAt: at });
    const day = new Date().toISOString().slice(0, 10);
    return { name: 'APS_Weekly_Attendance_' + day + '.pdf', base64: Buffer.from(bytes).toString('base64') };
  });
}
