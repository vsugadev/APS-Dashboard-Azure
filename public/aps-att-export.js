/*
 * Weekly Attendance export for the APS Dashboard on Azure (v0.67.3). Adds "⬇ Export" next to Refresh in Students ▾ Attendance ▸
 * Weekly Attendance: CSV, Excel (.xlsx) or PDF of exactly the rows shown (the same Week / Class / Date / Role / Teacher / Status /
 * Search filters). CSV and Excel are made in the browser; PDF is laid out by the server from those rows (attExportPdf). The rows are
 * the person's own role-scoped attendance — nothing more is fetched. No innerHTML, no browser storage.
 */
(function () {
  'use strict';
  if (window.__apsAttExportLoaded) return; window.__apsAttExportLoaded = true;
  var COLS = ['Date', 'Week', 'Class', 'Person', 'APSID', 'Role', 'Joined', 'Left', 'Meet minutes', 'Class minutes', 'Attended %', 'Week score %', 'Overall %', 'Status', 'Adjusted',
    'E-mail', 'Captured status', 'Adjusted by', 'Adjusted at', 'Reason', 'Source'];
  var NUM = { 1: 1, 8: 1, 9: 1, 10: 1, 11: 1, 12: 1 }; // numeric columns (Excel numbers)
  var busy = false;

  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined) e.textContent = text; return e; }
  function selText(id) { var s = document.getElementById(id); return s && s.selectedIndex > -1 && s.value ? s.options[s.selectedIndex].text : ''; }
  function val(id) { var s = document.getElementById(id); return s ? String(s.value || '') : ''; }
  /** The same filter the table uses (Dashboard.html attRenderRecords_): server rows → Teacher / Status / Search. */
  function shownRows() {
    var all = Array.isArray(window.attRecordsCache_) ? window.attRecordsCache_ : [];
    var teacher = val('attRecordsTeacherFilter'), status = val('attRecordsStatusFilter');
    var term = typeof window.attSearchTerm_ === 'function' ? window.attSearchTerm_('attRecordsSearch') : val('attRecordsSearch').trim().toLowerCase();
    return all.filter(function (r) {
      if (status && r.status !== status) return false;
      if (teacher && typeof window.attClassTeachersOf_ === 'function' && !window.attClassTeachersOf_(r).some(function (t) { return t.email === teacher; })) return false;
      if (!term) return true;
      if (typeof window.attMatchesSearch_ === 'function') return window.attMatchesSearch_([r.personName, r.email, r.apsId], term);
      return [r.personName, r.email, r.apsId].join(' ').toLowerCase().indexOf(term) > -1;
    });
  }
  function srcLabel(k) { var m = window.ATT_SOURCE_LABELS_ || {}; return k ? (m[k] || k) : ''; }
  function asRow(r) {
    var n = function (x) { return x === null || x === undefined || x === '' ? '' : x; };
    return [r.date, n(r.weekNo), r.className, r.personName, r.apsId, r.role, n(r.firstJoin), n(r.lastLeave), n(r.activeMinutes), n(r.callMinutes),
      n(r.attendedPct), n(r.score), r.overallPct === null || r.overallPct === undefined ? '' : r.overallPct, r.status, r.isOverridden ? 'Yes' : '',
      r.email, r.isOverridden ? n(r.autoStatus) : '', n(r.overrideBy), n(r.overrideAt), n(r.overrideReason), srcLabel(r.captureSource)].map(function (x) { return x === null || x === undefined ? '' : x; });
  }
  function filtersText() {
    var f = [selText('attRecordsWeekFilter') || 'All weeks', selText('attRecordsCourseFilter') || 'All classes'];
    if (val('attRecordsDateFilter')) f.push('Date ' + val('attRecordsDateFilter'));
    f.push(selText('attRecordsRoleFilter') || 'All roles'); if (val('attRecordsTeacherFilter')) f.push('Teacher: ' + selText('attRecordsTeacherFilter'));
    if (val('attRecordsStatusFilter')) f.push('Status: ' + selText('attRecordsStatusFilter')); if (val('attRecordsSearch')) f.push('Search: "' + val('attRecordsSearch') + '"');
    return f.join(' · ');
  }
  function fileBase() {
    var c = (selText('attRecordsCourseFilter') || 'All_classes').split('|')[0].trim(), w = (selText('attRecordsWeekFilter') || 'All_weeks').split('(')[0].trim();
    return ('APS_Weekly_Attendance_' + c + '_' + w).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/_+/g, '_').replace(/_$/, '').slice(0, 90);
  }
  function save(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  function ok(msg, ta) { if (typeof window.apsSuccess_ === 'function') window.apsSuccess_(msg, ta); else if (typeof window.showToast === 'function') window.showToast('✓ ' + msg, false, true); }
  function fail(m) { if (typeof window.showToast === 'function') window.showToast(m, true); else window.console && console.warn(m); }

  /* ───── CSV (Excel-safe: BOM, quotes, formula-looking cells start with ') ───── */
  function csvCell(v) { var s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCsv(rows) { return '\ufeff' + [COLS].concat(rows).map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n'; }

  /* ───── XLSX: a minimal Office Open XML workbook in a stored (uncompressed) zip ───── */
  var CRC = (function () { var t = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) { // [{name, data: Uint8Array}]
    var enc = new TextEncoder(), parts = [], central = [], off = 0;
    var u16 = function (v) { return [v & 255, (v >>> 8) & 255]; }, u32 = function (v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; };
    files.forEach(function (f) {
      var nm = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
      var head = [].concat([0x50, 0x4b, 3, 4], u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(sz), u32(sz), u16(nm.length), u16(0));
      parts.push(new Uint8Array(head), nm, f.data);
      central.push(new Uint8Array([].concat([0x50, 0x4b, 1, 2], u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(sz), u32(sz), u16(nm.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off))), nm);
      off += head.length + nm.length + sz;
    });
    var cdSize = central.reduce(function (a, p) { return a + p.length; }, 0);
    var end = new Uint8Array([].concat([0x50, 0x4b, 5, 6], u16(0), u16(0), u16(files.length), u16(files.length), u32(cdSize), u32(off), u16(0)));
    return new Blob(parts.concat(central, [end]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function x(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''); }
  function colName(i) { var s = ''; i++; while (i) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function toXlsx(rows) {
    var enc = new TextEncoder(), all = [COLS].concat(rows);
    var sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols><col min="1" max="1" width="12" customWidth="1"/><col min="3" max="3" width="44" customWidth="1"/><col min="4" max="4" width="28" customWidth="1"/><col min="16" max="16" width="34" customWidth="1"/><col min="20" max="20" width="34" customWidth="1"/></cols><sheetData>' +
      all.map(function (r, i) {
        return '<row r="' + (i + 1) + '">' + r.map(function (v, j) {
          var ref = colName(j) + (i + 1), s = i === 0 ? ' s="1"' : '';
          if (i > 0 && NUM[j] && v !== '' && isFinite(Number(v))) return '<c r="' + ref + '"' + s + '><v>' + Number(v) + '</v></c>';
          return '<c r="' + ref + '" t="inlineStr"' + s + '><is><t xml:space="preserve">' + x(v) + '</t></is></c>';
        }).join('') + '</row>';
      }).join('') + '</sheetData><autoFilter ref="A1:' + colName(COLS.length - 1) + all.length + '"/></worksheet>';
    var f = function (name, text) { return { name: name, data: enc.encode(text) }; };
    return zip([
      f('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
      f('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
      f('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Weekly Attendance" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">\'Weekly Attendance\'!$A$1:$' + colName(COLS.length - 1) + '$' + all.length + '</definedName></definedNames></workbook>'),
      f('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
      f('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'),
      f('xl/worksheets/sheet1.xml', sheet)
    ]);
  }

  function run(kind, btn) {
    if (busy) return;
    var rows = shownRows().map(asRow);
    if (!rows.length) { fail('Nothing to export — no records match the current filters.'); return; }
    var name = fileBase();
    if (kind === 'csv') { save(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }), name + '.csv'); ok(rows.length + ' record(s) exported to CSV', rows.length + ' பதிவுகள் CSV ஆக ஏற்றுமதி செய்யப்பட்டன'); return; }
    if (kind === 'xlsx') { save(toXlsx(rows), name + '.xlsx'); ok(rows.length + ' record(s) exported to Excel', rows.length + ' பதிவுகள் Excel ஆக ஏற்றுமதி செய்யப்பட்டன'); return; }
    if (rows.length > 5000) { fail('PDF holds up to 5,000 records — narrow the filters, or use Excel / CSV.'); return; }
    busy = true; var old = btn.textContent; btn.disabled = true; btn.textContent = 'Please wait…';
    var done = function () { busy = false; btn.disabled = false; btn.textContent = old; };
    window.apsAttExport.call('attExportPdf', [{ title: 'Weekly Attendance — ' + (selText('attRecordsCourseFilter') || 'All classes'), filters: filtersText(), rows: rows.map(function (r) { return r.slice(0, 15).map(function (v, j) { return (j >= 10 && j <= 12 && v !== '') ? v + '%' : String(v); }); }) }], function (r) {
      done(); var bin = atob(r.base64), b = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
      save(new Blob([b], { type: 'application/pdf' }), name + '.pdf'); ok(rows.length + ' record(s) exported to PDF', rows.length + ' பதிவுகள் PDF ஆக ஏற்றுமதி செய்யப்பட்டன');
    }, function (e) { done(); fail('PDF could not be made: ' + String((e && e.message) || e)); });
  }

  function build() {
    var refresh = document.getElementById('attRecordsRefreshBtn'); if (!refresh) return false;
    if (document.getElementById('attExportWrap')) return true;
    var wrap = el('span', 'position:relative;display:inline-block;'); wrap.id = 'attExportWrap';
    var b = el('button', '', '⬇ Export'); b.type = 'button'; b.id = 'attExportBtn'; b.className = refresh.className; b.setAttribute('aria-haspopup', 'true'); b.setAttribute('aria-expanded', 'false');
    b.setAttribute('data-tooltip', 'Download the rows shown (same filters) as CSV, Excel or PDF.');
    var menu = el('div', 'display:none;position:absolute;right:0;top:100%;margin-top:4px;background:#fff;border:1px solid #d0d4da;border-radius:8px;box-shadow:0 4px 14px rgba(0,0,0,.12);z-index:50;min-width:170px;overflow:hidden;');
    menu.setAttribute('role', 'menu');
    [['csv', 'CSV (.csv)'], ['xlsx', 'Excel (.xlsx)'], ['pdf', 'PDF (.pdf)']].forEach(function (k) {
      var it = el('button', 'display:block;width:100%;text-align:left;background:#fff;border:0;padding:10px 14px;font-size:14px;cursor:pointer;', k[1]); it.type = 'button'; it.setAttribute('role', 'menuitem');
      it.onmouseenter = function () { it.style.background = '#f6f1f2'; }; it.onmouseleave = function () { it.style.background = '#fff'; };
      it.onclick = function () { menu.style.display = 'none'; b.setAttribute('aria-expanded', 'false'); run(k[0], b); };
      menu.appendChild(it);
    });
    b.onclick = function (e) { e.stopPropagation(); var open = menu.style.display === 'none'; menu.style.display = open ? '' : 'none'; b.setAttribute('aria-expanded', open ? 'true' : 'false'); };
    document.addEventListener('click', function () { menu.style.display = 'none'; b.setAttribute('aria-expanded', 'false'); });
    wrap.appendChild(b); wrap.appendChild(menu);
    refresh.parentNode.insertBefore(wrap, refresh.nextSibling);
    return true;
  }
  var t = setInterval(function () { if (build()) clearInterval(t); }, 1500);
  setTimeout(function () { clearInterval(t); }, 600000);
  window.__apsAttExport = { toCsv: toCsv, toXlsx: toXlsx, asRow: asRow, shownRows: shownRows }; // for tests
})();
