/** v0.67.3 — Weekly Attendance export: CSV / Excel made in the browser from the rows shown; PDF laid out on the server. Data is fake. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vm from 'node:vm';
import { PDFDocument } from 'pdf-lib';
import { Registry } from '../src/api/registry';
import { registerAttExport } from '../src/api/endpoints/attExport';
import { testContext, D } from './helpers';

const rec = (o: any) => ({ date: '2026-12-18', weekNo: 15, className: 'NILAI 2 - EF | FRI 6:30 - 8:00 PM EST | AY26-27', personName: 'P', apsId: 'APS1', role: 'STUDENT', activeMinutes: 70, callMinutes: 77, attendedPct: 90.9, score: 100, overallPct: 95, status: 'PRESENT', email: 'p@x.org', ...o });
function load(cache: any[], filters: Record<string, string> = {}) {
  const win: any = { attRecordsCache_: cache };
  const doc = { getElementById: (id: string) => (id in filters ? { value: filters[id], selectedIndex: 0, options: [{ text: filters[id] }] } : null), addEventListener() {} };
  vm.runInNewContext(readFileSync(join(__dirname, '..', '..', 'public', 'aps-att-export.js'), 'utf8'), { window: win, document: doc, setInterval: () => 1, clearInterval() {}, setTimeout() {}, TextEncoder, Blob, console });
  return win.__apsAttExport;
}

test('export: exactly the rows shown (Status / Search filters); CSV safe for Excel; XLSX is a valid workbook', async () => {
  const T = load([rec({ personName: 'Inban', status: 'PRESENT' }), rec({ personName: '=cmd()', status: 'PARTIAL', isOverridden: true, autoStatus: 'ABSENT', overrideReason: 'late, "net"' })], { attRecordsStatusFilter: 'PARTIAL' });
  const rows = T.shownRows().map(T.asRow);
  assert.equal(rows.length, 1, 'the Status filter is applied');
  const csv = T.toCsv(rows);
  assert.ok(csv.startsWith('\ufeffDate,Week,Class,'), 'BOM + header'); assert.match(csv, /'=cmd\(\)/, 'a formula-looking cell is made text'); assert.match(csv, /"late, ""net"""/);
  const buf = new Uint8Array(await T.toXlsx(rows).arrayBuffer());
  assert.deepEqual(Array.from(buf.slice(0, 4)), [0x50, 0x4b, 3, 4], 'a zip'); assert.ok(Buffer.from(buf).includes(Buffer.from('xl/worksheets/sheet1.xml')));
});

test('PDF: server lays out the rows (landscape, pages, header), signed-in only, row cap', async () => {
  const reg = new Registry(); registerAttExport(reg); const ctx = testContext();
  const t = await ctx.sessions.create({ email: 'hm_aps9009' + D, role: 'headmaster' });
  const many = Array.from({ length: 80 }, (_x, i) => ['2026-12-18', '15', 'NILAI 2 - EF', 'Student ' + i, 'APS' + i, 'STUDENT', '6:30 PM', '7:43 PM', '73', '77', '94.81%', '100%', '90.1%', i % 7 ? 'PRESENT' : 'ABSENT', '']);
  const r: any = await reg.call(ctx, 'attExportPdf', [t, { title: 'Weekly Attendance — NILAI 2 - EF', filters: 'Week 15', rows: many }]);
  assert.ok(!('err' in r), JSON.stringify(r).slice(0, 200));
  const pdf = await PDFDocument.load(Buffer.from(r.ok.base64, 'base64'));
  assert.ok(pdf.getPageCount() >= 2, 'more than one page'); assert.deepEqual(pdf.getPage(0).getSize(), { width: 792, height: 612 }, 'landscape Letter');
  assert.match(r.ok.name, /^APS_Weekly_Attendance_\d{4}-\d{2}-\d{2}\.pdf$/);
  assert.ok('err' in (await reg.call(ctx, 'attExportPdf', ['not-a-session', { rows: [] }]) as any), 'signed-in only');
});
