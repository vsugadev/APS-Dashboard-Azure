# APS Dashboard Azure: project tracker

*This is tracked separately from the APS Parent Portal project (that one has its own `docs/PROJECT_TRACKER.md`).*
*Go-live: **Thu 2026-12-10, 8 PM ET** (done). Live: aps-dashboard-ap.azurewebsites.net — `/healthz` **0.57.10** on 2026-12-14 (includes 0.57.0–0.57.9). Apps Script **r175** deployed on 2026-12-14 — both sides match. Script Properties set 12/12: `MEET_SETTLED_CHECK_MINUTES=10`, `MEET_SKIP_STARTED_CLASSES=true`, `MEET_RUNNING_COUNTS_AS_STARTED=true`, `MEET_PART_RETRY_MINUTES=30`.*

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
| Class Teacher Availability reminder email (Tue–Thu 7 PM ET, Fri 12 PM ET, from donotreply@) | `docs/AVAILABILITY_REMINDER_PLAN.md` | **ON since 12/15** (test sent, switch ON) — first send Tue 12/15 7 PM ET; check Teacher_Availability_Reminder_Log |
| "Not Available" dialog: Parent-Teacher Arranged / Need HM Support only, for teachers | same | **Live 12/14 (r173)** |
| Runbook / architecture doc: record `NATIVE_WRITE` as it actually stands | — | Done 12/11 |
| Kahoot Games tab (lesson cards, Kahoot name APSID_<attempt no.>, stars, Tamil Thadam points / badges, Report Kahoot Game Problem, Tamil / English / Tanglish search, progress for every role) | `docs/KAHOOT_GAMES_PLAN.md`, Apps Script r162–r165 + Azure v0.56.0–v0.56.3 | **Live (0.56.3, 12/11)** — on for every role. Done 12/11: Tickets KAHOOT routing lists games@ + games_aps9020@; teacher checked the lesson names; WhatsApp / video text updated to APSID_<number> |
| Temp Teacher: schedule-conflict check (Primary / On-Call / Temp Teacher at an overlapping time) + Added / Removed emails CC info@ (not admin@), fixed subjects | Apps Script r161 + Azure v0.55.4 | **Live 12/11** (Azure 0.56.3 includes it; Apps Script r165 includes r161) |

| Live Meet status: confirm r172 in the next classes (MAZHALAI-LA → Class Started; GCM - Preview "started, not re-checked N") | dashboard-architecture-and-config.md r167–r172 | **To check Fri 12/18** |
| Live Meet: MUNMAZHALAI-LA teacher (Clamanciya Mary) not identified — need her Meet tile name | — | **Waiting for the tile name** |
| Class-list sync (`apsDailyForceSync`) written by Azure | r176 + 0.57.11 | **`NATIVE_WRITE=all` set 2026-12-16** (12/15 trial run: only p•••@ Primary Role VP/HM — accepted by Admin — and e•••@ 4 report rows; Class_Access_Map is a report sheet). Check the next 5:15 PM ET log: `written by Azure` or `handed to Apps Script` (co-teacher day); check e•••@ in HM & VP Access |
| Exam QP auto email: 6 one-off failures on 12/14 (TIMEOUT ×3, NOT_JSON, HTTP 503, NETWORK), each recovered 5 min later | — | Watching; give the job more time if it continues |
| Google Workspace User Management (v0.58.0): add DWD scope `admin.directory.user` for Suspend / Restore, set `WORKSPACE_ENABLED=on`, Admin test | `docs/WORKSPACE_USER_MANAGEMENT.md` | **0.58.0 live 12/15** (Admin test); 0.58.1 built |
| Contact & Emergency Information (own profile, e-mail code, Google address suggestions, WhatsApp consent, soft gate; teachers AND students from 0.65.1) | `docs/CONTACT_INFORMATION.md` | **0.67.3 built 12/23** (Weekly Attendance export CSV / Excel / PDF). **0.67.2 built 12/23** (Contact: no emergency contact; staff WhatsApp Opt In + WhatsApp code; auto-close; address checks). **0.67.1 built 12/22** (reminder repeat 12 h; schedule TUE 18:00, WED 18:00, THU 11:00). **0.67.0 built 12/22** (scheduled WhatsApp reminders, ✅/❌ answers by WhatsApp webhook, 🛰 Live Class Board with On-Call e-mail). **0.66.0 built 12/21** (💬 WhatsApp reminder from APS, Opt In numbers from My Contact Information). **0.65.2 built 12/19** (Meet participants read as the class teacher when Google refuses them). **0.65.1 built 12/18** (students asked too; healthz `contact`; live Meet status fix — Meet calls batched in one pass, one central Meet check, browser shares reads; 0.65.0 deployed but `contact` off on the server). **0.65.0 built 12/18** (337 tests; form, gate, phone 390 px, admin view checked on a local server). Push, set `CONTACT_PROFILE=on`, optional Places key |
| On-Call link (Temp Teacher → availability On-Call Assigned + Class Coverage Tracking) and live Meet status from Azure only, Primary Teacher only (`AZURE_CLASS_LIVE=azure`) | `docs/WEEKLY_AVAILABILITY.md` | **0.64.0 built 12/18** (331 tests). Push, set `AZURE_CLASS_LIVE=azure` |
| Header fix: logo + title squeezed on 1600–1800 px screens (Admin) | `docs/NAV_V2.md` | **0.63.1 built 12/18** (325 tests; 390–1920 px checked). Push |
| Availability Text Follow-up: USA / Canada and Rest of world tabs, number + message + copy + audit, Google Voice by hand (Administration ▾, Azure only) | `docs/WEEKLY_AVAILABILITY.md` | **0.63.0 built 12/17** (325 tests; tab, scope, record checked on a local server). Push |
| Performance: no waiting for Apps Script's live snapshot; faster Weekly Availability banner; "server busy" in `[Perf]` lines (Azure only) | `docs/PERFORMANCE.md` #16–18 | **0.62.0 built 12/17** (321 tests). Push; compare the hourly `[Perf]` p95 with 12/16 |
| Apps Script repo: r166–r172 pushed to branch `feature-SugaTask-260930` | — | Merge to main |
| Weekly Availability Participation & Confirmation (Azure only): banner + one click, My Weeks, HM / VP / Admin participation view, friendly reminders Tue / Thu / Fri, deadline Fri 5 PM ET, replaces the r166 reminder e-mails | `docs/WEEKLY_AVAILABILITY.md` | **0.59.0 built 12/16** (306 tests pass). To switch on: push; `APS_AVAILABILITY_PARTICIPATION=on` + `APS_AVAILABILITY_ADMIN_EMAILS`; Admin look; then Apps Script `APS_AVAIL_REMINDER_ENABLED=false` and Azure `APS_AVAILABILITY_REMINDER_ENABLED=on` |
| Dashboard look and feel: compact header, 6 grouped menus, breadcrumb + Quick access, one search box, Thirukkural right column, phone ☰ menu (Azure only, `NAV_V2`) | `docs/NAV_V2.md` | **0.60.0 live 12/16; 0.61.1 live 12/17; 0.61.2 built, in 0.62.0** (release tag on script links so new scripts load at once); (kural inside the title card); (one search box for class / teacher / student; kural 4 + 3 words on two lines); (311 tests; menu / role / search / phone checks PASS). Push, then `NAV_V2=on`; first live check: Google sign-in and real data |
| "Not Available to Take Classes" → e-mail to the class's VP / HM (Need HM Support = Action needed; Parent Teacher Arranged = FYI), teacher on CC (Azure only) | `docs/WEEKLY_AVAILABILITY.md` | **0.61.0 built 12/16** (317 tests). On by default after push (`APS_AVAILABILITY_NA_EMAIL=off` stops it); test with one class |

Scheduled reminders in the Claude session: Fri 12/11 (build day), Sat 12/12 (weekend test), Mon 12/14 (switch on), all at 10 AM ET.

## Releases (latest)

| Version | Date | What |
|---|---|---|
| 0.58.1 (Azure only) | built 2026-12-15, not deployed | Workspace: Zoho Student Contacts match (bulk), full Classroom name, Select all + batches, "add recovery e-mail" request, Show = that list only |
| 0.58.0 (Azure only) | **deployed 2026-12-15** | 🛡️ Google Workspace User Management tab (Admin / Super Admin): list, last sign-in, issues, reminders to personal e-mail (Zoho, then Google), Suspend / Restore, CSV, Audit Log — `docs/WORKSPACE_USER_MANAGEMENT.md`; off until `WORKSPACE_ENABLED=on` |
| 0.57.11 (+ r176) | built 2026-12-15, not deployed | Class_Access_Map: Admin Control HM / VP "All Classes" = school-wide (fixes the class-list sync difference) |
| 0.57.10 (Azure only) | **deployed 2026-12-14** | Tamil dashboard title "ஔவையார் பாடசாலை தமிழ் மெய்நிகர் பள்ளி — வகுப்பறை முகப்புப்பலகை" (with role); overrides file |
| 0.57.9 (+ r175) | **deployed 2026-12-14** | APS UX standard: global success confirmations (EN / TA), double-submit guard, teacher Tamil thank-you, ON/OFF switches |
| 0.57.8 (+ r174) | **deployed 2026-12-14** | Reminder ON/OFF switch (was a checkbox); "Send Test Summary Email" / "Send Test Reminder Email" |
| 0.57.7 (+ r173) | **deployed 2026-12-14** | "Not Available" dialog for teachers: Parent-Teacher Arranged / Need HM Support (server-enforced) |
| 0.57.6 (+ r172) | **deployed 2026-12-12** | Live Meet: empty participant list → Class Started; settled class keeps Class Started without a saved mark |
| 0.57.5 (+ r171) | **deployed 2026-12-12** | Live Meet: running Meet with unreadable list → Class Started; HM-account teacher; refused list re-asked after 30 min |
| 0.57.4 (+ r170) | deployed by 2026-12-12 (in 0.57.6) | Live Meet: started classes with teacher seen not re-checked (≈ 3,600 → ≈ 130 Google calls an hour in a full slot) |
| 0.57.3 (+ r169) | deployed by 2026-12-12 (in 0.57.6) | Live Meet: a started class keeps the people seen (no flip back to red) |
| 0.57.2 (+ r168) | deployed by 2026-12-12 (in 0.57.6) | Live Meet: name match ignores [TCS] / TTS tags; Meet user id → e-mail cached 6 h |
| 0.57.1 (+ r167) | deployed by 2026-12-12 (in 0.57.6) | Live Meet status: running Meets with "participants not identified" matched by display name; in-call counts on GCM - Preview |
| 0.57.0 (+ r166) | deployed by 2026-12-12 (in 0.57.6) | Availability reminder email (off); Tamil / English switch Stage 1 (`LANG_TOGGLE`, off) |
| 0.56.3 (+ r165) | **deployed 2026-12-11** (healthz) | Kahoot progress for every role (BOD all classes); Kahoot name APSID_<attempt no.> |
| 0.56.2 (+ r164) | deployed by 2026-12-11 | Kahoot: Report Kahoot Game Problem (KAHOOT ticket), Tamil / English / Tanglish search, on for every role |
| 0.56.1 (+ r163) | deployed by 2026-12-11 | Kahoot fixes: built-in lesson names, Nilai switch race, APS-time import date, varied pictures |
| 0.56.0 (+ r162) | deployed 2026-12-10 | 🎮 Kahoot Games tab: lesson games from the Nilai PDFs, Kahoot name = APS ID, attempts + stars, Tamil Thadam points / badges |
| 0.55.4 (+ r161) | deployed by 2026-12-11 (in 0.56.x) | Temp Teacher schedule-conflict check; notice CC info@ and fixed subjects |
| 0.55.3 | 2026-12-09 | Override Attendance on Azure fixed; floating buttons hide while a dialog is open |
| 0.55.2 | 2026-12-08 | Kural card redesign, full Online-now tooltip, one review button for students |
| 0.55.1 | 2026-12-08 | Online now count fix |
| 0.55.0 | 2026-12-08 | Merged header layout v2 |
