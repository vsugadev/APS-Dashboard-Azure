# APS Dashboard Azure: project tracker

*This is tracked separately from the APS Parent Portal project (that one has its own `docs/PROJECT_TRACKER.md`).*
*Go-live: **Thu 2026-12-10, 8 PM ET**. Live: aps-dashboard-ap.azurewebsites.net (v0.55.3 on 2026-12-09).*

## Go-live checklist (2026-12-10)

| Item | Status |
|---|---|
| v0.55.3 deployed (`/healthz` shows 0.55.3) | Done 2026-12-09 |
| Links / timed jobs / Monday report / security checks / Apps Script fallback until 12/23 | Done |
| `HEADER_V2`, `COMMUNITY_ENABLED`, `ONLINE_NOW`, `GLOBAL_PROCESSING`, `ERROR_NOTICES` on; `DAILY_SUMMARY_SPREADSHEET_ID` set | Done |
| Go-live smoke test | Passed |
| Agent Suga v0.6.0 merged (#15) | Done |
| Teacher retests Override Attendance on laptop and phone (v0.55.3 fix) | **To check** |
| Online now shows ≥ 1 (v0.55.1 fix); Ask Suga sign-in code arrives | **To check** |
| `NATIVE_WRITE = apsDailyMeetLinkAutoMap,classroomRosterAutoSync` (set 12/9) | **Done 12/10** — 12/9 5 PM log: `classroomRosterAutoSync: written by Azure` (7 tabs, 758 Google calls, 184 s, ok); Meet links written by Azure too. Shadow "DIFFERENT" = only Last_Synced times and student changes in the 80 min between runs. Keep `apsDailyForceSync` on Apps Script (its shadow differs on HM rows) |
| NILAI 6 - CB: add `tcs_mahalakshmi_aps8101@…` to the Course Description, then Force Sync | **To do** (data) |
| Watch the first class start (`[Perf] slow:`, CPU; B1 → B2 only if above ~70%) | At go-live |
| Remove `SMOKE_TEST_ACCOUNTS` | After go-live |
| Watch: 3 one-off job failures on 12/9 (`processExamQuestionPaperAutoEmail` NOT_JSON at 5 PM during the daily syncs, HTTP_500 at 4:38 AM; `apsCoverageCleanup` NOT_JSON 12:34 AM). Each recovered on the next run | Watch |

## After go-live (build Fri 12/11, Admin test over the weekend, on for everyone the week of 12/14)

| Item | Plan doc | Status |
|---|---|---|
| Tamil / English toggle, Stage 1 (`LANG_TOGGLE`, off by default) | `docs/TAMIL_TOGGLE_PLAN.md` | Word list with the teacher for review |
| Class Teacher Availability reminder email (Tue–Thu 7 PM ET, Fri 12 PM ET, from donotreply@) | `docs/AVAILABILITY_REMINDER_PLAN.md` | Agreed, not built |
| "Not Available" dialog: Parent-Teacher Arranged / Need HM Support only, for teachers | same | Agreed, not built |
| Runbook / architecture doc: record `NATIVE_WRITE` as it actually stands | — | To do |
| Kahoot Games tab (lesson cards from the Nilai PDFs, Kahoot name, attempts + stars, Tamil Thadam points / badges) | `docs/KAHOOT_GAMES_PLAN.md`, Apps Script r162 + Azure v0.56.0 | **0.56.0 live 12/10** (Student still off). Fixes in r163 + v0.56.1 (built-in lesson names, Nilai switch, import time, pictures) — deploy, Re-import once, check names, test as a student, then switch Student on |
| Temp Teacher: schedule-conflict check (Primary / On-Call / Temp Teacher at an overlapping time) + Added / Removed emails CC info@ (not admin@), fixed subjects | Apps Script r161 + Azure v0.55.4 | **Built 12/10**, saved to both project folders; deploy after go-live (Apps Script first, then Azure) |

Scheduled reminders in the Claude session: Fri 12/11 (build day), Sat 12/12 (weekend test), Mon 12/14 (switch on), all at 10 AM ET.

## Releases (latest)

| Version | Date | What |
|---|---|---|
| 0.56.3 (+ r165) | built 2026-12-11, not deployed | Kahoot progress for every role (BOD all classes); Kahoot name APSID_<attempt no.> |
| 0.56.2 (+ r164) | built 2026-12-10 | Kahoot: Report Kahoot Game Problem (KAHOOT ticket), Tamil / English / Tanglish search, on for every role |
| 0.56.1 (+ r163) | built 2026-12-10 | Kahoot fixes: built-in lesson names, Nilai switch race, APS-time import date, varied pictures |
| 0.56.0 (+ r162) | deployed 2026-12-10 | 🎮 Kahoot Games tab: lesson games from the Nilai PDFs, Kahoot name = APS ID, attempts + stars, Tamil Thadam points / badges |
| 0.55.4 (+ r161) | built 2026-12-10, not deployed | Temp Teacher schedule-conflict check; notice CC info@ and fixed subjects |
| 0.55.3 | 2026-12-09 | Override Attendance on Azure fixed; floating buttons hide while a dialog is open |
| 0.55.2 | 2026-12-08 | Kural card redesign, full Online-now tooltip, one review button for students |
| 0.55.1 | 2026-12-08 | Online now count fix |
| 0.55.0 | 2026-12-08 | Merged header layout v2 |
