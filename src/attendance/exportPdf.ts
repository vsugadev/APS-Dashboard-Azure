/**
 * v0.67.3 Weekly Attendance → PDF (Azure only). The browser sends the rows the person is ALREADY looking at (same filters); the server
 * only lays them out — US Letter landscape, repeated header row, page numbers. pdf-lib (already used for transcripts). Text outside
 * the standard font's character set is dropped (pdfSafe).
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { pdfSafe } from '../transcript/pdf';

export const ATT_EXPORT_COLUMNS = ['Date', 'Week', 'Class', 'Person', 'APSID', 'Role', 'Joined', 'Left', 'Meet min', 'Class min', 'Attended', 'Week score', 'Overall', 'Status', 'Adjusted'];
const WIDTHS = [50, 28, 124, 92, 44, 42, 40, 40, 40, 42, 42, 48, 38, 44, 40]; // points; total 712 — fits the 732 pt between the margins

function fit(text: string, font: PDFFont, size: number, width: number): string {
  let t = pdfSafe(text);
  if (font.widthOfTextAtSize(t, size) <= width) return t;
  while (t.length > 1 && font.widthOfTextAtSize(t + '…', size) > width) t = t.slice(0, -1);
  return t + '…';
}

export async function attendancePdf(rows: string[][], meta: { title: string; filters: string; generatedBy: string; generatedAt: string }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(meta.title)); doc.setAuthor('Avvaiyar Padasalai'); doc.setCreator('APS Dashboard'); doc.setProducer('APS Dashboard'); doc.setCreationDate(new Date());
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 792, H = 612, M = 30, ROW = 15, SIZE = 7.5, maroon = rgb(0.48, 0, 0.1), grey = rgb(0.37, 0.39, 0.41);
  let page = doc.addPage([W, H]), y = H - M, pageNo = 0;
  const pages: typeof page[] = [];
  const header = (first: boolean) => {
    pageNo++; pages.push(page); y = H - M;
    if (first) {
      page.drawText(pdfSafe('Avvaiyar Padasalai Tamil Virtual School'), { x: M, y: y - 12, size: 13, font: bold, color: maroon });
      page.drawText(fit(meta.title, bold, 11, W - 2 * M), { x: M, y: y - 28, size: 11, font: bold });
      page.drawText(fit(meta.filters, font, 8, W - 2 * M), { x: M, y: y - 41, size: 8, font, color: grey });
      page.drawText(fit('Generated ' + meta.generatedAt + ' by ' + meta.generatedBy + ' · ' + rows.length + ' record(s)', font, 8, W - 2 * M), { x: M, y: y - 52, size: 8, font, color: grey });
      y -= 64;
    }
    page.drawRectangle({ x: M, y: y - ROW + 4, width: W - 2 * M, height: ROW, color: rgb(0.96, 0.94, 0.95) });
    let x = M + 2;
    ATT_EXPORT_COLUMNS.forEach((c, i) => { page.drawText(fit(c, bold, 7, WIDTHS[i] - 3), { x, y: y - 7, size: 7, font: bold }); x += WIDTHS[i]; });
    y -= ROW;
  };
  header(true);
  rows.forEach((r, k) => {
    if (y < M + ROW) { page = doc.addPage([W, H]); header(false); }
    if (k % 2) page.drawRectangle({ x: M, y: y - ROW + 4, width: W - 2 * M, height: ROW, color: rgb(0.985, 0.985, 0.985) });
    let x = M + 2;
    r.forEach((c, i) => { if (i < WIDTHS.length) { const st = i === 13; page.drawText(fit(c, st ? bold : font, SIZE, WIDTHS[i] - 3), { x, y: y - 7, size: SIZE, font: st ? bold : font,
      color: st ? (c === 'ABSENT' ? rgb(0.78, 0.16, 0.16) : c === 'PARTIAL' ? rgb(0.7, 0.42, 0) : c === 'PRESENT' ? rgb(0.12, 0.49, 0.2) : rgb(0, 0, 0)) : rgb(0, 0, 0) }); x += WIDTHS[i]; } });
    y -= ROW;
  });
  if (!rows.length) page.drawText('No records match the current filters.', { x: M, y: y - 10, size: 9, font });
  pages.forEach((p, i) => p.drawText('Page ' + (i + 1) + ' of ' + pages.length, { x: W - M - 60, y: M - 14, size: 7.5, font, color: grey }));
  return doc.save();
}
