/*
 * "Attendance in Azure SQL" panel for the APS Dashboard on Azure (v0.40.0). Added by the Azure page only (render.ts, when the
 * import runs); the Apps Script dashboard is unchanged. Shown under Attendance → sync status → diagnostics, for Admin / Super
 * Admin only: the server's attendanceSqlStatus decides (window.apsAttSql in aps-gas-shim.js, the page's own session).
 * One line per week sheet (AWKnnATT): rows in the sheet, rows in Azure SQL, and whether every row matches. "Check now" starts an
 * import + check at once. Everything is shown as text (never as HTML from the server).
 * v0.44.0 (step 4): one more line — where attendance reads were answered (Azure SQL / Google mirror) and the ATT_READS_SQL guard.
 */
(function () {
  'use strict';
  if (window.__apsAttSqlLoaded) return; window.__apsAttSqlLoaded = true;
  var allowed = null, busy = false, poll = null;

  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text !== undefined) e.textContent = text; return e; }
  function n(x) { return Number(x || 0).toLocaleString(); }
  function when(iso) { if (!iso) return '-'; var d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString(); }
  var COLORS = { MATCH: '#1e7d32', MISMATCH: '#c62828', ERROR: '#c62828', NO_SHEET: '#8a6d00' };

  function render(box, s) {
    box.textContent = '';
    var t = s.totals || { weeks: 0, matched: 0, sheetRows: 0, sqlRows: 0 };
    var head = el('div', 'font-size:13px;margin:10px 0 4px;');
    head.appendChild(el('b', '', 'Attendance in Azure SQL: '));
    if (!s.enabled) { head.appendChild(document.createTextNode('not switched on (app setting ATT_SQL_MINUTES, Azure SQL and ATTENDANCE_SPREADSHEET_ID are needed).')); box.appendChild(head); ownerLine(box, s.owner); readsLine(box, s.reads); shadow(box, s.shadow); return; }
    var all = t.weeks > 0 && t.matched === t.weeks;
    var sum = el('span', 'color:' + (all ? COLORS.MATCH : t.weeks ? COLORS.MISMATCH : '#555') + ';font-weight:600;',
      t.weeks ? (all ? 'all ' + t.weeks + ' weeks match' : t.matched + ' of ' + t.weeks + ' weeks match') : 'not checked yet');
    head.appendChild(sum);
    head.appendChild(document.createTextNode(' · ' + n(t.sqlRows) + ' rows in SQL · last check ' + when(s.lastRun && s.lastRun.at) + (s.running ? ' · checking now…' : '')));
    var btn = el('button', 'margin-left:8px;font-size:12px;padding:2px 10px;cursor:pointer;', s.running ? 'Checking…' : 'Check now');
    btn.type = 'button'; btn.disabled = !!s.running || busy;
    btn.onclick = function () {
      busy = true; btn.disabled = true; btn.textContent = 'Checking…';
      window.apsAttSql.checkNow(function (r) { busy = false; if (r && r.started === false) btn.title = r.reason || ''; startPoll(box); },
        function (e) { busy = false; btn.disabled = false; btn.textContent = 'Check now'; btn.title = (e && e.message) || ''; });
    };
    head.appendChild(btn);
    box.appendChild(head);
    if (s.lastRun && s.lastRun.error && !all) box.appendChild(el('div', 'font-size:12px;color:' + COLORS.MISMATCH + ';', 'Last run: ' + s.lastRun.error));
    ownerLine(box, s.owner);
    readsLine(box, s.reads);
    shadow(box, s.shadow);
    var weeks = s.weeks || [];
    if (!weeks.length) return;
    var det = el('details', 'font-size:12px;');
    if (!all) det.open = true;
    det.appendChild(el('summary', 'cursor:pointer;color:#555;', 'Week by week (' + weeks.length + ')'));
    var tb = el('table', 'border-collapse:collapse;margin-top:6px;font-size:12px;');
    var hr = el('tr');
    ['Week', 'Sheet rows', 'SQL rows', 'Status', 'Last import', 'Checked'].forEach(function (h) { hr.appendChild(el('th', 'text-align:left;padding:2px 10px 2px 0;border-bottom:1px solid #ddd;', h)); });
    tb.appendChild(hr);
    weeks.forEach(function (w) {
      var tr = el('tr');
      var st = w.status === 'MATCH' ? 'Match' : w.status === 'NO_SHEET' ? 'Sheet not found (kept in SQL)' : w.status === 'ERROR' ? 'Error: ' + (w.error || '') : 'Mismatch: ' + w.missing + ' missing, ' + w.different + ' different, ' + w.extra + ' extra';
      var imp = (w.added || w.changed || w.removed) ? (w.added + ' added, ' + w.changed + ' changed, ' + w.removed + ' removed') : 'no changes';
      [w.week, n(w.sheetRows), n(w.sqlRows), st, imp, when(w.checkedAt)].forEach(function (v, i) {
        tr.appendChild(el('td', 'padding:2px 10px 2px 0;' + (i === 3 ? 'color:' + (COLORS[w.status] || '#555') + ';' : ''), String(v)));
      });
      tb.appendChild(tr);
    });
    var wrap = el('div', 'overflow-x:auto;max-width:100%;'); wrap.appendChild(tb); det.appendChild(wrap); // phones: the table scrolls, the page does not
    if (weeks.some(function (w) { return w.duplicates || w.skipped; })) det.appendChild(el('div', 'color:#555;margin-top:4px;', 'Duplicate rows in a sheet are counted once (as Apps Script does); rows without a class, date, e-mail or role are skipped.'));
    box.appendChild(det);
  }

  /** v0.41.0 — step 3: who owns attendance, the last sync run on Azure, mirrors not landed in the Google Sheet yet. */
  function ownerLine(box, o) {
    if (!o) return;
    var line = el('div', 'font-size:12px;margin:2px 0 4px;');
    line.appendChild(el('b', '', 'Attendance owner: '));
    if (!o.owned) { line.appendChild(document.createTextNode('Google Sheet (Apps Script). Step 3 switch: add attendance to TABLES_OWNER on Azure and in Apps Script (r156).')); box.appendChild(line); return; }
    line.appendChild(el('span', 'font-weight:600;color:' + (o.ready ? COLORS.MATCH : COLORS.NO_SHEET) + ';', o.ready ? 'Azure SQL' : 'Azure SQL (loading…)'));
    var r = o.lastRun;
    line.appendChild(document.createTextNode(' · ' + (o.running ? 'sync running on Azure now' : r ? 'last sync on Azure ' + when(r.at) + ' (' + r.reason + '): ' + r.summary : 'no sync on Azure yet') +
      ' · ' + (o.pendingMirrors ? o.pendingMirrors + ' sheet(s) waiting to reach the Google Sheet' : 'Google Sheet up to date')));
    if (r && !r.ok) line.style.color = COLORS.ERROR;
    box.appendChild(line);
  }

  /** v0.44.0 — step 4: attendance reads since the app started (screens, Ask Suga, parent chat) — Azure SQL vs the Google mirror. */
  function readsLine(box, r) {
    if (!r) return;
    var line = el('div', 'font-size:12px;margin:2px 0 4px;');
    line.appendChild(el('b', '', 'Attendance reads: '));
    var allSql = r.owned && r.google === 0 && r.refused === 0;
    line.appendChild(el('span', 'font-weight:600;color:' + (allSql ? COLORS.MATCH : r.owned ? COLORS.NO_SHEET : '#555') + ';',
      n(r.sql) + ' from Azure SQL, ' + n(r.google) + ' from the Google mirror'));
    line.appendChild(document.createTextNode(' since ' + when(r.since) + (r.waited ? ' · ' + n(r.waited) + ' waited for Azure SQL after a restart' : '') + (r.refused ? ' · ' + n(r.refused) + ' refused (still loading)' : '') +
      ' · Azure-SQL-only guard: ' + (r.guard ? (r.owned ? 'on' : 'on, but attendance is not owned yet (step 3)') : 'off (app setting ATT_READS_SQL=on)')));
    box.appendChild(line);
  }

  /** v0.40.1 — step 2 gate: Azure runs the same attendance sync after Apps Script (shadow) and compares the week sheets. */
  function shadow(box, sh) {
    if (!sh) return;
    var line = el('div', 'font-size:12px;margin:2px 0 4px;');
    line.appendChild(el('b', '', 'Azure attendance sync (shadow): '));
    if (!sh.configured) { line.appendChild(document.createTextNode('not switched on — add apsDailyAttendanceSync to the app settings NATIVE_SHADOW and AZURE_TIMED_JOBS.')); box.appendChild(line); return; }
    if (sh.error) { line.appendChild(el('span', 'color:' + COLORS.ERROR + ';', sh.error)); box.appendChild(line); return; }
    var runs = sh.runs || [];
    if (!runs.length) { line.appendChild(document.createTextNode('no run yet — it runs about a minute after Apps Script\'s daily attendance sync, when nobody has used the dashboard for 10 minutes.')); box.appendChild(line); return; }
    var n7 = Math.min(7, runs.length), ok = sh.streak >= 7;
    line.appendChild(el('span', 'font-weight:600;color:' + (ok ? COLORS.MATCH : sh.lastSevenMatch === n7 ? '#555' : COLORS.MISMATCH) + ';', sh.lastSevenMatch + ' of the last ' + n7 + ' run(s) match'));
    line.appendChild(document.createTextNode(' · ' + sh.streak + ' in a row' + (ok ? ' — step 2 gate reached' : ' (7 in a row needed)') + ' · latest ' + when(runs[0].at) + ' ' + runs[0].verdict));
    box.appendChild(line);
    if (runs[0].verdict !== 'MATCH' && runs[0].summary) box.appendChild(el('div', 'font-size:12px;color:#555;margin:0 0 4px;', runs[0].summary));
  }

  function load(box) {
    window.apsAttSql.status(function (s) {
      allowed = !!(s && s.allowed);
      if (!allowed) { box.remove(); return; }
      render(box, s);
      if (!s.running && poll) { clearInterval(poll); poll = null; }
    }, function () { /* not signed in yet or offline: try again on the next visit */ });
  }
  function startPoll(box) { if (poll) clearInterval(poll); load(box); poll = setInterval(function () { if (!document.body.contains(box)) { clearInterval(poll); poll = null; return; } load(box); }, 5000); }

  function attach() {
    if (allowed === false || !window.apsAttSql) return;
    var diag = document.getElementById('attSyncDiagnostics');
    if (!diag || document.getElementById('apsAttSqlPanel')) return;
    var box = el('div'); box.id = 'apsAttSqlPanel';
    diag.parentNode.insertBefore(box, diag.nextSibling);
    load(box);
  }
  function boot() {
    attach();
    try { new MutationObserver(function () { attach(); }).observe(document.body, { childList: true, subtree: true }); } catch (e) { setInterval(attach, 3000); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
