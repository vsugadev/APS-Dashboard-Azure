/**
 * v0.46.0 — the Student Transcript PDF: US Letter (8.5 × 11 in, 612 × 792 pt), portrait, EXACTLY ONE PAGE (the layout shrinks
 * slightly if a long name or many rows would run past the bottom margin — it never adds a page). pdf-lib 1.17.1 (MIT; the same
 * library Code.gs bundles in PdfLib.gs for exam papers). Standard Times fonts; text outside their character set is transliterated or
 * dropped (no Tamil glyphs in the standard fonts — the Tamil name is not stored by APS anyway).
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import type { Transcript } from './data';

export interface TranscriptLook {
  orgName: string; orgSubtitle: string; website: string; footer: string; principalName: string; principalTitle: string;
  statement: string; logo?: Uint8Array | null; signature?: Uint8Array | null;
}
export const LETTER: [number, number] = [612, 792];
export const DEFAULT_STATEMENT = 'This transcript is issued by Avvaiyar Padasalai Tamil Virtual School based on the academic records maintained by the school for the stated academic year.';

/** Only characters the standard PDF fonts can draw (WinAnsi); accents removed, others dropped. */
export function pdfSafe(s: unknown): string {
  return String(s === null || s === undefined ? '' : s).normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e -ÿ–—•]/g, '').replace(/\s+/g, ' ').trim();
}
const isPng = (b: Uint8Array) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const isJpg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8;
async function embed(doc: PDFDocument, b?: Uint8Array | null): Promise<PDFImage | null> {
  if (!b || !b.length) return null;
  try { return isPng(b) ? await doc.embedPng(b) : isJpg(b) ? await doc.embedJpg(b) : null; } catch { return null; }
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = []; let line = '';
  for (const w of pdfSafe(text).split(' ')) { const t = line ? line + ' ' + w : w; if (font.widthOfTextAtSize(t, size) <= width) line = t; else { if (line) out.push(line); line = w; } }
  if (line) out.push(line);
  return out;
}

async function draw(t: Transcript, look: TranscriptLook, k: number): Promise<{ doc: PDFDocument; bottom: number }> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe('Official Student Transcript - ' + t.student.name + ' - ' + t.academicYear)); doc.setAuthor(pdfSafe(look.orgName)); doc.setSubject('Official Student Transcript ' + t.transcriptId);
  doc.setCreator('APS Dashboard'); doc.setProducer('APS Dashboard'); doc.setCreationDate(new Date());
  const page: PDFPage = doc.addPage(LETTER);
  const [W, H] = LETTER, M = 54, CW = W - 2 * M;
  const reg = await doc.embedFont(StandardFonts.TimesRoman), bold = await doc.embedFont(StandardFonts.TimesRomanBold), ital = await doc.embedFont(StandardFonts.TimesRomanItalic);
  const ink = rgb(0.1, 0.1, 0.12), muted = rgb(0.35, 0.35, 0.38), maroon = rgb(0.48, 0, 0.1), rule = rgb(0.6, 0.6, 0.62);
  let y = H - M + 6;
  const S = (n: number) => n * k;
  const text = (s: string, x: number, size: number, f = reg, color = ink) => page.drawText(pdfSafe(s), { x, y, size: S(size), font: f, color });
  const center = (s: string, size: number, f = reg, color = ink) => { const v = pdfSafe(s); page.drawText(v, { x: (W - f.widthOfTextAtSize(v, S(size))) / 2, y, size: S(size), font: f, color }); };
  const hr = (thick = 0.6, color = rule) => page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: thick, color });
  const down = (n: number) => { y -= S(n); };
  const heading = (s: string) => { down(24); text(s.toUpperCase(), M, 10.5, bold, maroon); down(4); page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: maroon }); down(13); };
  const pair = (label: string, value: string, x: number, lw: number) => { text(label, x, 10, bold, muted); text(value || '—', x + lw, 10.5); };

  // header
  const logo = await embed(doc, look.logo);
  if (logo) { const h = S(54), w = (logo.width / logo.height) * h; page.drawImage(logo, { x: (W - w) / 2, y: y - h, width: w, height: h }); down(60); }
  down(14); center(look.orgName.toUpperCase(), 18, bold, maroon);
  down(15); center(look.orgSubtitle, 11.5, ital, muted);
  down(12); hr(1.2, maroon); down(2); hr(0.4, maroon);
  down(20); center('OFFICIAL STUDENT TRANSCRIPT', 15, bold);
  down(15); center('Academic Year ' + (t.academicYear ? t.academicYear.replace('-', '–') : '—'), 11);

  heading('Student Information');
  const c2 = M + CW / 2 + 6;
  pair('Student Name', t.student.name, M, 92); pair('APS Student ID', t.student.apsId, c2, 92); down(16);
  pair('APS Email', t.student.email, M, 92); down(16);
  pair('Nilai (Grade)', t.student.nilai, M, 92); pair('Section', t.student.section, c2, 92);

  heading('Academic Summary');
  pair('Program', 'Tamil Language (Virtual School)', M, 92); pair('Academic Year', t.academicYear ? t.academicYear.replace('-', '–') : '', c2, 92); down(16);
  pair('Course', t.student.className, M, 92); down(16);
  pair('Academic Status', t.status, M, 92);

  // tables
  const table = (cols: { h: string; w: number; right?: boolean }[], rows: string[][], boldLast = false) => {
    let x = M; page.drawRectangle({ x: M, y: y - S(4), width: CW, height: S(16), color: rgb(0.95, 0.93, 0.92) });
    for (const c of cols) { const v = pdfSafe(c.h); page.drawText(v, { x: c.right ? x + c.w - bold.widthOfTextAtSize(v, S(9.5)) - 6 : x + 6, y, size: S(9.5), font: bold, color: ink }); x += c.w; }
    rows.forEach((r, i) => {
      down(16); x = M; const f = boldLast && i === rows.length - 1 ? bold : reg;
      r.forEach((cell, j) => { const c = cols[j], v = pdfSafe(cell); page.drawText(v, { x: c.right ? x + c.w - f.widthOfTextAtSize(v, S(10)) - 6 : x + 6, y, size: S(10), font: f, color: ink }); x += c.w; });
      page.drawLine({ start: { x: M, y: y - S(5) }, end: { x: W - M, y: y - S(5) }, thickness: 0.3, color: rule });
    });
  };
  heading('Attendance');
  if (t.attendance) {
    const a = t.attendance, q = CW / 4;
    table([{ h: 'Classes Scheduled', w: q, right: true }, { h: 'Classes Attended', w: q, right: true }, { h: 'Classes Missed', w: q, right: true }, { h: 'Attendance %', w: q, right: true }],
      [[String(a.scheduled), String(a.attended) + (a.partial ? ' (' + a.partial + ' partial)' : ''), String(a.missed), a.pct.toFixed(1) + '%']]);
    down(13); text(a.official ? 'Attendance % is the official APS overall attendance (time in class across all class sessions).' : 'Attendance % = classes attended / classes scheduled.', M, 8.5, ital, muted);
  } else { text('Attendance: not recorded for this academic year.', M, 10, ital, muted); }

  heading('Academic Performance');
  if (t.performance && t.performance.rows.length) {
    const rows = t.performance.rows.slice(0, 6).map((r) => [r.area, String(r.graded), r.avgPct.toFixed(1) + '%']);
    if (t.performance.overallPct !== null) rows.push(['Overall (all graded work)', String(t.performance.graded), t.performance.overallPct.toFixed(1) + '%']);
    table([{ h: 'Assessment Area', w: CW * 0.5 }, { h: 'Graded Items', w: CW * 0.22, right: true }, { h: 'Average Score', w: CW * 0.28, right: true }], rows, true);
    down(13); text('Scores are points earned as a percentage of points possible on graded Google Classroom work. APS does not assign letter grades.', M, 8.5, ital, muted);
  } else { text('Academic performance: no graded work recorded for this academic year.', M, 10, ital, muted); }

  heading('Tamil Thadam (Tamil Learning Journey)');
  if (t.tamilThadam) { pair('Points', String(t.tamilThadam.points), M, 60); pair('Level', t.tamilThadam.level, M + 150, 40); pair('Badges Earned', String(t.tamilThadam.badges), M + 330, 82); }
  else text('Tamil Thadam: not recorded for this academic year.', M, 10, ital, muted);

  // statement + signature
  down(30);
  for (const l of wrap(look.statement, reg, S(10.5), CW)) { text(l, M, 10.5); down(13.5); }
  down(8);
  const sig = await embed(doc, look.signature), sx = W - M - 210;
  if (sig) { const h = S(38), w = Math.min(200, (sig.width / sig.height) * h); page.drawImage(sig, { x: sx, y: y - h + S(6), width: w, height: h }); }
  down(36);
  page.drawLine({ start: { x: sx, y }, end: { x: W - M, y }, thickness: 0.7, color: ink });
  text('Issued Date: ' + t.issuedDate, M, 10.5, bold); down(13);
  text(look.principalName || 'Principal', sx, 10.5, bold); text('Transcript ID: ' + t.transcriptId, M, 10.5, bold); down(12.5);
  text(look.principalTitle || 'Principal', sx, 10); if (sig) text('Digitally signed by the Principal', M, 9.5, ital, muted); down(12.5);
  text(look.orgName, sx, 9.5, reg, muted);

  // footer (fixed at the bottom)
  const fy = M - 8;
  page.drawLine({ start: { x: M, y: fy + 16 }, end: { x: W - M, y: fy + 16 }, thickness: 0.6, color: maroon });
  const foot = pdfSafe([look.footer || look.orgName, look.website].filter(Boolean).join('  •  '));
  page.drawText(foot, { x: (W - reg.widthOfTextAtSize(foot, 9)) / 2, y: fy, size: 9, font: reg, color: muted });
  return { doc, bottom: y };
}

/** The PDF bytes — always exactly one Letter page. */
export async function transcriptPdf(t: Transcript, look: TranscriptLook): Promise<Uint8Array> {
  let k = 1;
  for (let i = 0; i < 6; i++) {
    const { doc, bottom } = await draw(t, look, k);
    if (bottom >= 54 + 24 || i === 5) return doc.save();
    k *= 0.93;
  }
  throw new Error('unreachable');
}
export function transcriptFileName(t: Transcript): string {
  const clean = (s: string) => pdfSafe(s).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'Student';
  return 'APS_Student_Transcript_' + clean(t.student.name) + '_' + clean(t.academicYear || 'AY') + '.pdf';
}
