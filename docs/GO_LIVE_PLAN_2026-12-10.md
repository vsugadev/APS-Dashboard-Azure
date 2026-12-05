# APS Dashboard — Production go-live, Thu 12/10/2026 8:00 PM ET

Goal: by Thu 12/10 8:00 PM ET every APS user opens the Azure APS Dashboard (aps-dashboard-ap) in production. Apps Script stays deployed the whole time as the backup and for what still needs it (Drive incl. exam question papers, Zoho screens, Classroom writes, the jobs not yet written by Azure). The slow gates (attendance 2 weeks, NATIVE_WRITE ramp, ATT_READS_SQL) continue after go-live with their switches off or in their safe mode.

| Day | What | Done when |
|---|---|---|
| Sat 12/5 | Push r155–r158 (Apps Script) and v0.40.0–v0.44.0 (Azure); GitHub Actions deploys. Start NATIVE_WRITE Day 1 (apsDailyMeetLinkAutoMap). | /healthz shows 0.44.0; Apps Script shows r158; no new doPost failures |
| Sun 12/6 | NATIVE_WRITE Day 2 (+ classroomRosterAutoSync). ZOHO_VIA_AZURE=on → Zoho CRM Sync → Check connection; then remove ZOHO_CLIENT_SECRET / ZOHO_REFRESH_TOKEN from Script Properties. Run tools\azure-health-check.ps1 and close the §2 security items (SQL firewall, backups 7+ days, Zoho secret regenerated). | Health check all green; Zoho check OK from Azure |
| Mon 12/7 | NATIVE_WRITE Day 3 (all). Smoke test on Azure with one account per role (Super Admin, Admin, Head Master / VP, teacher, student): classes, attendance + override, tickets, leave, School Leave, grading, exam papers, chat, Ask Suga. | Every role's checklist passes; issues logged |
| Tue 12/8 | Fix day for anything from the smoke test; code freeze at end of day. Personal Gmail refused check. Load check: Classes view and Attendance open in under 3 s at the Friday class load. | No open blocker |
| Wed 12/9 | Dress rehearsal: AZURE_PRIMARY=redirect for 2 hours (or on the test project), then rollback drill: delete AZURE_PRIMARY, /exec?stay=1 works, re-enable. Draft the parent / teacher announcement. | Rollback takes under 5 minutes |
| Thu 12/10 | 6:00 PM final health check, backups confirmed. 7:30 PM AZURE_PRIMARY=redirect in production Script Properties; point namaps.org/dashboard and the APS Gate page to https://aps-dashboard-ap.azurewebsites.net (CUTOVER.md §11). 8:00 PM live; watch the Azure log readiness block and Apps Script Executions for 2 hours. Send the announcement. | Readiness block OK; users land on Azure; no errors in the first 2 hours |

**Rollback (any time):** delete AZURE_PRIMARY in Script Properties (people stay on Apps Script); …/exec?stay=1 opens Apps Script directly; remove NATIVE_WRITE / ATT_READS_SQL / ZOHO_VIA_AZURE to hand those back. The Google Sheets stay current through the mirror, so no data is lost.

**After go-live (not needed for 12/10):** attendance step 3 two-week gate, then ATT_READS_SQL=on; exam question papers on Azure (Drive scope, PDF stamping, audit); Zoho step 2 (screens, job and schedule on Azure); Classroom-write and Drive features one at a time; retire Apps Script as the back end (Phase 6).
