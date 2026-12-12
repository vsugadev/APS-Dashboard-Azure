# APS Dashboard Azure: project tracker

*This is tracked separately from the APS Parent Portal project (that one has its own `docs/PROJECT_TRACKER.md`).*
*Go-live: **Thu 2026-12-10, 8 PM ET** (done). Live: aps-dashboard-ap.azurewebsites.net — `/healthz` **0.56.3** on 2026-12-11 (includes 0.55.4–0.56.2). Apps Script **r165** deployed (New version) on 2026-12-11 — both sides match.*

## Go-live checklist (2026-12-10)

| Item | Status |
|---|---|
| v0.55.3 deployed (`/healthz` shows 0.55.3) | Done 2026-12-09 |
| Links / timed jobs / Monday report / security checks / Apps Script fallback until 12/23 | Done |
| `HEADER_V2`, `COMMUNITY_ENABLED`, `ONLINE_NOW`, `GLOBAL_PROCESSING`, `ERROR_NOTICES` on; `DAILY_SUMMARY_SPREADSHEET_ID` set | Done |
| Go-live smoke test | Passed |
| Agent Suga v0.6.0 merged (#15) | Done |
| Teacher retests Override Attendance on laptop and phone (v0.55.3 fix) | Done 12/11 |
| Online now shows ≥ 1 (v0.55.1 fix); Ask Suga sign-in code arrives | **To test** |
| `NATIVE_WRITE = apsDailyMeetLinkAutoMap,classroomRosterAutoSync` (set 12/9) | **Done 12/10** — 12/9 5 PM log: `classroomRosterAutoSync: written by Azure` (7 tabs, 758 Google calls, 184 s, ok); Meet links written by Azure too. Shadow "DIFFERENT" = only Last_Synced times and student changes in the 80 min between runs. Keep `apsDailyForceSync` on Apps Script (its shadow differs on HM rows) |
| NILAI 6 - CB: add `tcs_mahalakshmi_aps8101@…` to the Course Description, then Force Sync | Done 12/11 |
| Watch the first class start (`[Perf] slow:`, CPU; B1 → B2 only if above ~70%) | At go-live |
| Remove `SMOKE_TEST_ACCOUNTS` | Done 12/11 |
| Watch: 3 one-off job failures on 12/9 (`processExamQuestionPaperAutoEmail` NOT_JSON at 5 PM during the daily syncs, HTTP_500 at 4:38 AM; `apsCoverageCleanup` NOT_JSON 12:34 AM). Each recovered on the next run | Watching (in progress) |

## After go-live (build Fri 12/11, Admin test over the weekend, on for everyone the week of 12/14)

| Item | Plan doc | Status |
|---|---|---|
| Tamil / English toggle, Stage 1 (`LANG_TOGGLE`, off by default) | `docs/TAMIL_TOGGLE_PLAN.md` | **Built 12/11 (v0.57.0)**, off. Word list = draft (teacher review not in the workbook yet); Admin test with `LANG_TOGGLE=on` |
| Class Teacher Availability reminder email (Tue–Thu 7 PM ET, Fri 12 PM ET, from donotreply@) | `docs/AVAILABILITY_REMINDER_PLAN.md` | **Built 12/11 (r166)**, off. Admin: send a test to me, then switch on |
| "Not Available" dialog: Parent-Teacher Arranged / Need HM Support only, for teachers | same | Agreed, not built |
| Runbook / architecture doc: record `NATIVE_WRITE` as it actually stands | — | Done 12/11 |
| Kahoot Games tab (lesson cards, Kahoot name APSID_<attempt no.>, stars, Tamil Thadam points / badges, Report Kahoot Game Problem, Tamil / English / Tanglish search, progress for every role) | `docs/KAHOOT_GAMES_PLAN.md`, Apps Script r162–r165 + Azure v0.56.0–v0.56.3 | **Live (0.56.3, 12/11)** — on for every role. Done 12/11: Tickets KAHOOT routing lists games@ + games_aps9020@; teacher checked the lesson names; WhatsApp / video text updated to APSID_<number> |
| Temp Teacher: schedule-conflict check (Primary / On-Call / Temp Teacher at an overlapping time) + Added / Removed emails CC info@ (not admin@), fixed subjects | Apps Script r161 + Azure v0.55.4 | **Live 12/11** (Azure 0.56.3 includes it; Apps Script r165 includes r161) |

Scheduled reminders in the Claude session: Fri 12/11 (build day), Sat 12/12 (weekend test), Mon 12/14 (switch on), all at 10 AM ET.

## Releases (latest)

| Version | Date | What |
|---|---|---|
| 0.57.6 (+ r172) | built 2026-12-12, not deployed | Live Meet: empty participant list → Class Started; settled class keeps Class Started without a saved mark |
| 0.57.5 (+ r171) | built 2026-12-12, not deployed | Live Meet: running Meet with unreadable list → Class Started; HM-account teacher; refused list re-asked after 30 min |
| 0.57.4 (+ r170) | built 2026-12-11, not deployed | Live Meet: started classes with teacher seen not re-checked (≈ 3,600 → ≈ 130 Google calls an hour in a full slot) |
| 0.57.3 (+ r169) | built 2026-12-11, not deployed | Live Meet: a started class keeps the people seen (no flip back to red) |
| 0.57.2 (+ r168) | built 2026-12-11, not deployed | Live Meet: name match ignores [TCS] / TTS tags; Meet user id → e-mail cached 6 h |
| 0.57.1 (+ r167) | built 2026-12-11, not deployed | Live Meet status: running Meets with "participants not identified" matched by display name; in-call counts on GCM - Preview |
| 0.57.0 (+ r166) | built 2026-12-11, not deployed | Availability reminder email (off); Tamil / English switch Stage 1 (`LANG_TOGGLE`, off) |
| 0.56.3 (+ r165) | **deployed 2026-12-11** (healthz) | Kahoot progress for every role (BOD all classes); Kahoot name APSID_<attempt no.> |
| 0.56.2 (+ r164) | deployed by 2026-12-11 | Kahoot: Report Kahoot Game Problem (KAHOOT ticket), Tamil / English / Tanglish search, on for every role |
| 0.56.1 (+ r163) | deployed by 2026-12-11 | Kahoot fixes: built-in lesson names, Nilai switch race, APS-time import date, varied pictures |
| 0.56.0 (+ r162) | deployed 2026-12-10 | 🎮 Kahoot Games tab: lesson games from the Nilai PDFs, Kahoot name = APS ID, attempts + stars, Tamil Thadam points / badges |
| 0.55.4 (+ r161) | deployed by 2026-12-11 (in 0.56.x) | Temp Teacher schedule-conflict check; notice CC info@ and fixed subjects |
| 0.55.3 | 2026-12-09 | Override Attendance on Azure fixed; floating buttons hide while a dialog is open |
| 0.55.2 | 2026-12-08 | Kural card redesign, full Online-now tooltip, one review button for students |
| 0.55.1 | 2026-12-08 | Online now count fix |
| 0.55.0 | 2026-12-08 | Merged header layout v2 |
