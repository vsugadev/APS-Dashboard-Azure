# APS Dashboard → Azure: migration runbook (v0.39.2 + Apps Script r154)

*2026-12-02. The remaining migration work, in order. Every step can be undone, and Code.gs (the Apps Script dashboard) stays
the working backup the whole time. Scripts in `tools/` only read, unless a step says otherwise. None of them prints a secret.*

| # | Item | Who | Status after this release |
|---|---|---|---|
| 1 | Deploy r145 / v0.27.0, Key Vault fix | You (5 min) | Ready to deploy |
| 2 | Go-live clean-up and security checks | You (15 min) | `tools/azure-health-check.ps1` shows what is open |
| 3 | Phase 4: jobs and emails | You switch on; scopes in Google Admin | Fixed-time jobs ready; job bodies need the scopes |
| 4 | Phase 5: data owned by Azure SQL | You switch on | **Step 2 built (7 tables): User Roles, Country, Teacher Availability, Meet links, HM/VP access, Access Control, Teacher Availability form** |
| 5 | Features still on Apps Script | — | Live Meet status, chat, exam papers: next releases |
| 6 | Phase 6: retire Apps Script as the back end | — | After 3–5 are done |

---

## 1. Deploy (Apps Script first, then Azure)

1. **Apps Script** (APS-Classroom-Dashboard): replace `Code.gs`, `Dashboard.html` and `AzureBridge.gs` (r145). Then Deploy →
   Manage deployments → ✏️ → **New version** → Deploy. The /exec address stays the same.
2. **Azure** (APS-Dashboard-Azure): `git add` + `git commit` + `git push`. GitHub Actions deploys it. Check
   `https://aps-dashboard-ap.azurewebsites.net/healthz` shows **0.27.0**.
3. **Head Master & Vice Principal list (r144):** Admin Control → 🎖️ Head Master & Vice Principal Access → **Add the default
   APS list**. Then remove those 14 accounts from `HEADMASTER_EMAILS` in Apps Script and from the Key Vault secret
   `headmaster-emails`.
4. **Key Vault errors:** `powershell -ExecutionPolicy Bypass -File tools\fix-role-settings.ps1`. This fixes the
   `headmaster-emails` "null" value and the missing `role-permissions-json` reference. It asks before it removes anything.

Nothing changes for users until you switch something on in §3–4.

## 2. Go-live clean-up and security checks

Run `powershell -ExecutionPolicy Bypass -File tools\azure-health-check.ps1`. It only reads. It shows:

- the running version;
- whether each Key Vault reference is **Resolved**;
- which migration switches are set (names only);
- Always On, HTTP/2 and ARR affinity;
- the SQL firewall rules;
- the database backup retention.

Then work through the open items:

| Check | What to do |
|---|---|
| SQL firewall | Keep "Allow Azure services" (0.0.0.0) and only the admin IPs you added on purpose. Remove the rest: portal → SQL server → Networking |
| Backups | Point-in-time restore should be **7 days or more**. Portal → SQL database → Backups → retention policy |
| Zoho keys (seen in a screenshot) | Zoho API console → the APS client → **regenerate the client secret** → Key Vault secret `ZOHO-CLIENT-SECRET` (and `ZOHO-REFRESH-TOKEN` if you also create a new grant) → restart aps-dashboard-ap. v0.42.0 + r157: with Script Property `ZOHO_VIA_AZURE=on` Azure makes every Zoho call, so then delete `ZOHO_CLIENT_SECRET` / `ZOHO_REFRESH_TOKEN` from Script Properties → Zoho CRM Sync → **Check connection** |
| npm packages (v0.42.1) | `express` 4.22.3 and `compression` 1.8.2 fix the high DoS advisories (body-parser, path-to-regexp, qs, compression). The 2 moderate `uuid` advisories (via google-auth-library → gaxios) need a buffer argument that gaxios never passes (it only calls `uuid.v4()`) — not reachable; they go with the next google-auth-library major. After `git pull`, run `npm install` before `npm test` |
| Personal Gmail refused | Open the Azure dashboard in a private window and sign in with a personal Gmail. It must say APS accounts only |
| Attendance shadow difference (1,275 vs 1,428 rows) — v0.40.1 compares attendance row by row (class, date, e-mail, role), so re-check it in the Attendance panel's shadow line | Admin opens Attendance → the same week in both dashboards. Equal → close it in `dbo.parallel_feedback`. Different → report it to me with the week and class |
| Apps Script → Executions | No new `doPost` failures |

## 3. Phase 4: jobs and emails

**Fixed-time jobs on Azure's timetable.** These are already built (v0.23.0); switch them on in this order:

| Order | Jobs (names to add) | Wait |
|---|---|---|
| a | `apsDailyForceSync,apsDailyAttendanceSync,classroomRosterAutoSync,apsDailyMeetLinkAutoMap` (no emails) | 1 good day |
| b | `apsDailySummaryPrep,apsDailySummaryReport,apsMonthlySummaryReport,sendWeeklyClassTeacherAvailabilityReport` | 1 good week |
| c | `apsAttQuzMarkCompleteDaily,apsPtaCoverageNotifyFriday,apsPtaCoverageNotifySaturday,apsPtaCoverageNotifySunday` | — |

For each group:

1. **Apps Script:** add the names to `APS_JOBS_ON_AZURE`. Keep the names already there.
2. **Azure:** add the same names to `AZURE_TIMED_JOBS` → Apply.
3. **Log:** `[Jobs] <job> (fixed time) ran on Azure's timetable: ok`.

To switch back, remove the names from `APS_JOBS_ON_AZURE` first, then from `AZURE_TIMED_JOBS`. The Zoho daily sync stays in
Apps Script (it continues in batches with its own triggers).

**Multiple Classrooms email on Azure** (if not done yet):

1. Apps Script: run `removeMultipleClassroomReportTrigger`.
2. Azure: delete `MAIL_JOBS_PREVIEW_TO`.

`docs/MAIL.md` has the details.

**Job bodies on Azure (v0.29.0: shadow).** With the Domain-wide delegation scopes in place:

1. Azure: set `NATIVE_SHADOW` = `all`, and `NATIVE_SHADOW_ON_START` = `on` for the first day only → Apply. (v0.29.1: a run waits until nobody has used the dashboard for 10 minutes.) Remove `NATIVE_SHADOW_ON_START` after the first report.
2. **Log:** check `[NativeJobs] … Google scopes granted: …`. Nothing should be listed as MISSING.
3. **Log, about 3 minutes later:** look for one `[NativeJobs] shadow <job>: MATCH | DIFFERENT …` block per job.
4. **Every day after Apps Script's runs:** look for the same blocks. Send me any DIFFERENT or FAILED block.
5. After a week of MATCH, the next release lets Azure write the result itself.

Nothing is written to Google, no Classroom change and no mail in shadow mode. Remove `NATIVE_SHADOW` to stop.

**Daily syncs written by Azure (v0.43.0 + Apps Script r158).** After the shadow runs matched, Azure runs AND writes the class list
(`apsDailyForceSync`), roster + grades (`classroomRosterAutoSync`) and Meet links (`apsDailyMeetLinkAutoMap`) at their timetable slot:

1. Deploy Apps Script **r158** first (AzureBridge.gs only — Code.gs unchanged), then Azure v0.43.0.
2. Check the jobs are already on Azure's timetable: listed in Apps Script `APS_JOBS_ON_AZURE` **and** Azure `AZURE_TIMED_JOBS`.
3. Azure app setting `NATIVE_WRITE` = `all` (or a comma list, e.g. `apsDailyMeetLinkAutoMap` first) → Apply.
4. **Log at start:** `[NativeWrite] daily syncs run AND written by Azure at their slot: …`.
5. **Log at each slot:** `[NativeWrite] <job>: written by Azure — <sheets> …` or `handed to Apps Script — <why>`. In Apps Script's
   executions: `[AzureJobs] <job> written by Azure (run …)`.

How it stays safe: Apps Script fingerprints the job's sheets before Azure reads anything; Azure sends the result and Apps Script writes it only if
no sheet changed meanwhile (stale → nothing written, Azure runs once more, then hands that day's run to Apps Script). Only the sheets and Script
Properties in `AZURE_JOB_WRITES_` (AzureBridge.gs, same list as `src/jobs/nativeWrite.ts`) can be written. A run that needs a change outside the
sheets — the class list adding a class Head Master as Classroom co-teacher, an e-mail — is handed to Apps Script, exactly as before. With
`TABLES_OWNER=…,meetLinks` the Meet link map is stored in Azure SQL first (version-checked). Remove `NATIVE_WRITE` to go back.

**Scopes:** the job bodies need these scopes first: Google Admin console → Security → API controls →
Domain-wide delegation → the Azure service account → add the scopes in `docs/FINAL_SETUP.md` §6. Add them one group at a
time, when that job is moved:

1. Classroom (syncs);
2. Drive / Docs (backups, letters);
3. Reports + Meet (live status).

## 4. Phase 5: data owned by Azure SQL (step 2, new in v0.27.0)

**What it does.** Azure SQL becomes the main store for four tables:

| `TABLES_OWNER` name | Sheet | Saves |
|---|---|---|
| `userRoles` | Dashboard_User_Roles | User Roles & Permissions: Save / Remove |
| `userCountry` | USER_COUNTRY (+ _AUDIT) | Country (own, Admin, browser detection) |
| `availability` | Teacher_Weekly_Availability | the teacher availability buttons on the class cards |
| `meetLinks` | Course_Meet_Link_Map (attendance book) | Admin Meet link mapping |
| `hmVp` (v0.28.0) | Dashboard_HM_VP_Access (+ _Audit) | Head Master & Vice Principal Access: add / edit / activate / defaults |
| `accessControl` (v0.28.0) | Dashboard_Access_Control (+ Access_Control_Audit) | Admin Control → Access Control (Azure applies a change at once) |
| `ctaSelection` (v0.28.0) | Teacher_Availability_Selection | the weekly Teacher Availability form |
| `schoolLeave` (v0.34.0, **by name only**) | APS_SCHOOL_LEAVES, APS_SCHOOL_LEAVE_AUDIT_LOG, APS_SCHOOL_LEAVE_EMAIL_LOG | Admin Control → School Leave: save, approve, cancel, announce, delete draft |
| `feedback` (v0.34.0) | Teacher_Star_Points | parent thumbs / stars on a class |
| `appreciationConfig` (v0.34.0) | TEACHER_APPRECIATION_CONFIG (+ _AUDIT) | Teacher Appreciation settings |
| `leave` (v0.33.0, **by name only**) | APS_LEAVE_REQUESTS, APS_LEAVE_AUDIT | Apply Leave: submit, Admin Resend email |
| `tickets` (v0.32.0, **by name only**) | APS_TICKETS, APS_TICKET_MESSAGES, APS_TICKET_PARTICIPANTS, APS_TICKET_AUDIT_LOG, APS_TICKET_CONFIG | Tickets: create, reply, status, assign, participants, Ticket Settings |
| `settings` (v0.36.0, **by name only**) | Script Properties: rosterHiddenStaffVisible_v1, TEACHER_APPRECIATION_EMAILS, MISSING_GRADING_CONFIG, SPECIAL_CLASSES_SHOW_COMPLETED / _INTRO_TEXT / _EMPTY_TEXT, examAnnouncementSeq_v1, apsStudentNoticeAccepted_v1:… (audit rows appended to AM_Audit_Log, TEACHER_APPRECIATION_CONFIG_AUDIT, APS_SPECIAL_CLASSES_AUDIT) | Hide / Show staff, student login notice, Teacher Appreciation emails on / off, Grading Help Team settings, Special Classes settings, new Announcement ID |

**How it works:**

- **Saves run on Azure.** The same Code.gs function with the same checks and messages runs on Azure, and the change is stored in Azure SQL. There is no round trip to Apps Script: a fraction of a second instead of 1–3 s.
- **Every change is mirrored into the Google Sheet within seconds** (only the changed rows). So the Apps Script dashboard and every job keep reading the same data. **Code.gs is always the backup.**
- **Saves made on the Apps Script dashboard go to Azure.** If Azure cannot be reached, they are saved in the Sheet as before, and Azure copies them in at its next check (every 2 minutes).
- **Changes made in the Sheet are copied into Azure SQL.** This covers a job such as the Meet link auto-map and a manual edit. If both sides changed at the same time, the rows are merged by key: the newer "Updated At" wins, and audit logs keep every row. A mirror never overwrites a change made in the Sheet.
- **If the database is down,** the save is passed to Apps Script exactly as before v0.27.0.

**Switch on** (all four at once, or one at a time):

1. **Apps Script:** Script Property `TABLES_OWNER` = `all` (or e.g. `availability,meetLinks`). With `all`, the v0.28.0 tables come on by themselves after both sides are deployed (deploy order does not matter: until both are, those saves stay in the Sheet).
2. **Azure:** app setting `TABLES_OWNER` = the same → Apply (the app restarts).
3. **Log check:**
   - `[Tables] <table> is OWNED by Azure SQL (TABLES_OWNER) — imported from Google: …` (first start), then
     `… v<N>. Every save is mirrored to the Google Sheet (backup).`
   - Hourly: `[Tables] last hour: N save(s) in Azure SQL, N mirrored to the Sheets`.
4. **Try it:** change one teacher's availability on the Azure dashboard. Within a few seconds the Google Sheet
   `Teacher_Weekly_Availability` shows it, and the Apps Script dashboard shows the same status.
5. **Apps Script editor:** run `ONE_TIME_tablesStatus`. Each sheet should say "unchanged since the last mirror".

**Switch back** (nothing to copy, because the Sheet is already current):

1. Check the Azure log says `mirror pending: 0`, or nothing about pending.
2. Delete `TABLES_OWNER` in Apps Script.
3. Clear it in Azure → Apply.

Rows stay in `dbo.owned_sheet` (book `main` / `attendance`).

**Tickets (Phase 5 step 3, v0.32.0 + Apps Script r150).** Their saves send email and can carry attachments, so they are switched on
by name, not by `all`:

1. Check `AZURE_MAIL=on` in Azure (the log shows `[Mail] Azure can send as donotreply@…`). Without it ticket saves stay in Apps Script.
2. Deploy r150 (Code.gs + AzureBridge.gs) and Azure v0.32.0 (any order — nothing changes until step 3).
3. Apps Script Script Property `TABLES_OWNER` = `all,tickets`, and the Azure app setting `TABLES_OWNER` = `all,tickets` → Apply.
4. Log: `[Tables] tickets is OWNED by Azure SQL … imported from Google: APS_TICKETS N rows, …`.
5. Try it: create a test ticket on the Azure dashboard. The `APS_TICKETS` sheet shows it within seconds; the requester / assignees get the
   email from donotreply@ as before; the ticket's audit shows `EMAIL_SENT` by `Email (AZURE)`.

How it works: the same Code.gs save runs on Azure; the emails are sent by Azure right after the save is stored (a failed one gets an
`EMAIL_FAILED` audit row and the "could not be sent; the ticket is saved" message); attachments are stored by Apps Script in the same
private Drive folder (signed action `tkAttach`). A ticket saved on the Apps Script dashboard with attachments is saved there and copied
into Azure SQL at the next check; without attachments it goes to Azure. Switch back: remove `tickets` from both settings.

**Apply Leave (Phase 5 step 4, v0.33.0 + Apps Script r151).** Also by name: `TABLES_OWNER` = `all,tickets,leave` on both sides (or
`all,leave` to move leave without tickets). Needs `AZURE_MAIL=on`. Log: `[Tables] leave is OWNED by Azure SQL … imported from Google: …`.
Try it: a teacher applies for a test leave on the Azure dashboard → the row is in `APS_LEAVE_REQUESTS` within seconds, the HM notice and
the teacher's confirmation arrive from donotreply@. A student's leave also marks their already-captured classes Excused — that step runs
in Apps Script (the attendance spreadsheet stays there). If an email fails, the leave shows PARTIAL / FAILED and Admin → "Resend email"
sends only the part that failed. Switch back: remove `leave` from both settings.

**Attendance step 4 — reads only from Azure SQL (v0.44.0, no Apps Script change).** Once attendance is owned by Azure SQL (step 3,
`TABLES_OWNER=…,attendance` on both sides) every attendance screen, Ask Suga (staff chat) and the parent chat (Parent Portal → Ask Suga →
Dashboard `childCall`) already read the week sheets, summary and audit log from Azure SQL — the Parent Portal has no attendance screen of
its own, so it and Agent Suga need no change. Step 4 removes the last way back to Google:

1. Gate first: step 3 has run 2 weeks with no "waiting to reach the Google Sheet" backlog and no mismatch in the Attendance panel.
2. Azure app setting `ATT_READS_SQL` = `on` → Apply. Log: `[Attendance] reads only from Azure SQL (ATT_READS_SQL=on) …`
   (if it says "has no effect", attendance is not in `TABLES_OWNER` yet).
3. Attendance → sync status → diagnostics (Admin): the line **Attendance reads** shows how many reads came from Azure SQL and from the
   Google mirror since the app started. With step 3 on it should be *0 from the Google mirror*.

With the guard on, a read that arrives while Azure SQL is still loading after a restart waits up to 20 s, then shows "attendance is being
loaded … try again in a minute" — it is never answered from the Google mirror. The Classes view is never held up. Switch off: remove
`ATT_READS_SQL`.

**Student Transcript (v0.46.0, Azure only, no Apps Script change).** Off until app setting `TRANSCRIPT_ENABLED` = `on`.
1. Needs `AZURE_MAIL=on` for **Email Transcript** (sent From donotreply@ as "Avvaiyar Padasalai", PDF attached; the TEST guard applies).
   Parent e-mails come from Zoho CRM (Student Contacts) with the Key Vault Zoho credentials: every e-mail field whose label names a parent /
   father / mother / guardian, or the API names in `TRANSCRIPT_PARENT_EMAIL_FIELDS`. Optional `TRANSCRIPT_LOGO_URL` (default the APS logo).
   v0.46.1: the addresses are shown in full, and up to 3 other addresses can be typed (e.g. a school counselor) — all recorded in the audit.
2. Admin → 🎓 Student Transcript → **Transcript settings**: Principal name, title and signature (PNG/JPEG < 300 KB, stored in Azure SQL
   `dbo.transcript_setting`), organization texts, official statement, on/off for other roles. Recent activity (VIEW / DOWNLOAD / PRINT /
   EMAIL_*, DENIED) is listed there (`dbo.transcript_audit`). Transcript IDs (`APS-TR-<year>-<n>`) are stable per student and year (`dbo.transcript_id`).
3. Check with one account per role: a student sees only their own; a teacher only their classes; a limited HM / VP only their class groups;
   BOD / Admin / Super Admin everyone (BOD cannot change settings). Download → one US Letter page.

**Go-live smoke test (v0.47.0).** App setting `SMOKE_TEST_ACCOUNTS` = one APS test account per role, comma separated (student, teacher,
Head Master / VP, BOD, admin, super admin) → Apply. Signed in as Admin, press **🧪 Go-live smoke test** (bottom left): Azure opens the main
screens as each account and shows PASS / FAIL / time per screen. "must refuse" rows that FAIL are security problems — fix before go-live.
Only reads are made; nothing is changed; no screen data is shown or logged. Remove the setting after go-live to hide the button.

**Faster screens + light polish (v0.48.0).** No setting. Live data (who is online, live class status) older than 20 s is now shown at
once while Azure fetches a fresh copy in the background (up to 90 s old; after a save the saver still waits for the fresh copy). Look:
classes use the full width when the calendar panel is hidden, maroon Live Tech Support button, aligned numbers, keyboard focus outlines,
and on phones the header buttons, main tabs and sub-tabs each sit on one swipeable row.

**Community & Culture card (v0.49.0, optional).** App setting `COMMUNITY_ENABLED` = `on` → Apply (remove it to hide the card again).
A card at the top of the Classes view for every signed-in user: today's Thirukkural (Tamil, transliteration, G. U. Pope's English
verse and meaning; same for everyone, changes at midnight New York time; Aram + Porul only unless Inbam is switched on), an original
Tamil heritage picture (kuthuvilakku, kolam, gopuram, olaichuvadi, veenai, Pongal), Connect With APS links and the Google review button.
Signed in as Admin → **Settings** on the card: enter the Facebook / Instagram / YouTube / X / LinkedIn / WhatsApp links (https only, on
that network's own site), switch sections on/off, pin a kural, or switch the card off for everyone except administrators.
v0.49.1: the pictures are served from the code (`src/community/art.ts`) at `/community/<name>.svg`; the folder `public/community/` is no longer used — delete it (`git rm -r public/community`).

**"Please wait" overlay (v0.50.0, optional).** App setting `GLOBAL_PROCESSING` = `on` → Apply (remove it to switch off). When something a
person clicked takes longer than 5 s, one overlay shows (Tamil message, Avvaiyar portrait, progress, "Continue in background"); it
hides when every such request has finished. Background refreshes never show it. Optional `PROCESSING_PORTRAIT_URL` = an https address
of an Avvaiyar image APS owns or has permission to use (default since v0.51.1: the Avvaiyar painting supplied by APS, `/community/avvaiyar.jpg`; the APS illustration is the fallback).

**Branded error pages (v0.51.0).** Always on: unknown addresses show the Avvaiyarpadasalai 404 page; server errors show a branded page
with a reference ID (search the Azure log for it: `[Error] ref=APS-ERR-…`). Previews: `/error/404`, `/error/500`, `/error/503`, …
Optional: `ERROR_NOTICES` = `on` (a notice with a reference ID in the dashboard when there is no connection or a server error, and the
report in the log as `[ClientError] ref=…`), `SUPPORT_EMAIL`, `SUPPORT_URL` (shown on the pages). Azure's own error pages (before the app
answers): Web App → Error pages → upload `infra/error-pages/403.html`, `502.html`, `503.html` (if your App Service plan offers it).

**Ask Suga weekly review + student summary (v0.52.0, with Agent Suga v0.6.0).** No setting on the Dashboard. Two read-only additions
for Agent Suga: `getAttendanceInsights` also returns the students absent in the week, and the new `getStudentSummary` (staff only, the
asker's own classes) gives one student's attendance, grades by category and Tamil Thadam (same numbers as the Student Transcript).
Also `getContinuousAbsence` (the Wednesday absence rule, the asker's classes), teacher time in `getAttendanceInsights` (classes under 1.5 h)
and `getDailySummaryReport` (the saved Daily / Monthly Class Summary & Review report — management only; needs the Script Property
`DAILY_SUMMARY_SPREADSHEET_ID` so Azure may read that spreadsheet). Deploy Azure v0.52.0 BEFORE Agent Suga v0.6.0.

**Slow screens open at once (v0.53.0).** No setting needed. Exam paper monitoring, Grading, Assignment Monitoring and the
Assignment Health card show the person's own last answer at once (up to 5 minutes old) while a fresh one is fetched in the background;
any save clears it. `PERF_SWR_SECONDS` = maximum age in seconds (default 300); `0` switches it off. Live class status is never cached this way.

**Merged header + Online now (v0.54.0, optional).** `HEADER_V2` = `on`: one redesigned maroon header (thoranam, kolam, Tamil line) with
every existing button, badge and status kept, and the card — now called **Dhinam Oru Thirukural / தினம் ஒரு திருக்குறள்** — inside it on
every tab (all its features kept). `ONLINE_NOW` = `on`: an "online now" badge in the header for **Admin and Super Admin only** — hover for the
count by role (Super Admin, Admin, HM, VP, BOD, Teacher, Student), click for the trend and the list. Remove a setting to switch it off.
v0.55.0 layout (same `HEADER_V2`): the banner has two columns — school block on the left (Online now · role · Sign Out on one row), a small
Dhinam Oru Thirukural card on the right (Share / Hide / Settings icons, More › for the full view); Review APS on Google sits next to Share
Your Idea; Connect With APS is in the page footer.

## 4b. Azure as the primary dashboard (v0.34.0 + Apps Script r152)

Do these in order. Each step can be undone, and Apps Script stays deployed and working as the backup the whole time.

1. **Deploy** r152 (Code.gs + AzureBridge.gs → New version) and Azure v0.34.0. Nothing changes yet.
2. **Saves in Azure SQL:** set `TABLES_OWNER` = `all,tickets,leave,schoolLeave` in **both** Apps Script (Script Properties) and Azure
   (Environment variables). Needs `AZURE_MAIL=on`. Log: one `[Tables] <table> is OWNED by Azure SQL …` line per table (12 tables).
3. **Check one of each** on the Azure dashboard: a test ticket, a test teacher leave, a School Leave draft (approve it without sending,
   then delete), a parent star rating. Each shows in its Google Sheet within seconds.
4. **Send people to Azure:** Apps Script Script Property `AZURE_PRIMARY` = `redirect` (`AZURE_DASHBOARD_URL` is already set).
   Open the Apps Script /exec address: you get "The APS Dashboard has moved" and land on Azure. A ticket link in an old email still
   opens the ticket on Azure.
5. **Links:** point namaps.org/dashboard and the APS Gate page to `https://aps-dashboard-ap.azurewebsites.net` (CUTOVER.md §11).
6. **Readiness block** (Azure log, ~90 s after a start): `OK Saves owned by Azure SQL (TABLES_OWNER): …` and
   `OK Azure is the primary dashboard (Apps Script sends people here)`.

**Backup / rollback:** `…/exec?stay=1` opens the Apps Script dashboard directly at any time. To stop sending people to Azure, delete
`AZURE_PRIMARY`. To move saves back, remove the table names from `TABLES_OWNER` on both sides (the Sheets are already current).

**Still in Apps Script after v0.36.0** (they need Google access or jobs Azure does not have yet): saves that change Google Classroom
(add / move / remove students, examination publishing, coverage apply, temp teachers), Drive (exam paper PDFs, backups, letters,
certificates), Zoho, the settings kept as Script Properties that other code also writes (live / class status, stages — next settings step), attendance corrections (the
attendance sync writes those sheets), grade / timing change requests (their numbers come from a Script Property counter) and the
background jobs. Those move with the Classroom write / Drive scopes, the settings move (Phase 6) and the native jobs (after their week
of MATCH).

**Settings owned by Azure SQL (Phase 6 step 1, v0.36.0 + Apps Script r154).** By name only:
1. Deploy r154 (Code.gs + AzureBridge.gs → New version) and Azure v0.36.0.
2. Add `settings` to `TABLES_OWNER` on **both** sides (e.g. `all,tickets,leave,schoolLeave,settings`) → Apply.
3. Azure log: `[Tables] settings is OWNED by Azure SQL (TABLES_OWNER) — imported from Google: __APS_SETTINGS__ N settings`.
4. Try one save (Admin Control → Special Classes settings, or Hide / Show staff). In Apps Script, run `ONE_TIME_tablesStatus`:
   `settings: N settings, mirrored version …, unchanged since the last mirror`.
To move them back: remove `settings` from `TABLES_OWNER` on both sides (the Script Properties are already current).

**Agent Suga chat (v0.38.0).** Set `AGENT_SUGA_URL` (https://aps-agent-suga-hdf7cxdtg7hyejay.eastus-01.azurewebsites.net) next to `AGENT_SUGA_SECRET`: staff then see
**Ask Agent Suga**. Remove `AGENT_SUGA_URL` to hide it again. The Parent Portal (v0.24.0) has its own settings for parents.

**Agent Suga read API (v0.37.0, no Apps Script change).** Off until the app setting `AGENT_SUGA_SECRET` is set (Key Vault
`AGENT-SUGA-SECRET`, the same value as in the Agent Suga app). Set-up: `APS Agent Suga\docs\SETUP.md`. A refused call is logged as
`[Agent] request refused: <code>` (no data).

**v0.35.0 / r153:** the five Classroom-only read screens (examination course options, announcement / classwork preview,
announcement search, Add Student class list) are answered by Azure through the service account. Deploy Azure v0.35.0 first,
then r153 (AzureBridge.gs → New version); r153 stops Apps Script answering those five for Azure.

**Next Phase 5 steps:** coverage, exams, letters, attendance — one at a time, the same way.

## 5. Features still on Apps Script (next releases)

| Feature | Today | Needs |
|---|---|---|
| Live Google Meet status | **v0.30.0: can be worked out on Azure** — see below | Scopes are granted (reports, meet, directory) |
| Chat (native) | `CHAT_OWNER=azure` already stores it in Azure SQL. Switch it on if not done (`docs/FINAL_SETUP.md` §5.3) | — |
| Exam question paper download / preview | Through Apps Script | Drive scope |
| Zoho CRM Sync | **v0.42.0 + r157: Zoho requests made by Azure** with the Key Vault credentials once Apps Script has `ZOHO_VIA_AZURE=on`; the screens still run in Apps Script | Then remove `ZOHO_CLIENT_SECRET` / `ZOHO_REFRESH_TOKEN` from Script Properties (keep `ZOHO_CLIENT_ID` only if you want an Apps Script fallback) |

**Live Google Meet status on Azure (v0.30.0).** Switch in two steps:

1. Azure app setting `AZURE_CLASS_LIVE` = `compare` → Apply. During the next classes (Friday evening, weekend) the log shows
   `[Live] live Google Meet class status: Apps Script's answer is shown; Azure works it out too …` at start, then every hour
   with a class in its Meet window: `[Live] native vs Apps Script, last hour: N class check(s) — same status X%, same people in Meet Y%`.
   A class that just changed can differ for a minute (the two sides refresh at different moments). Send me the lines.
2. When the lines are ~95 %+ for a weekend: `AZURE_CLASS_LIVE` = `native` → Apply. Azure's own answer is shown; Apps Script's is used
   only while Azure's cannot be worked out. The busiest Apps Script call (`classLive`, every 30 s) stops.

Meet REST sees the Meet rooms that `GOOGLE_IMPERSONATE_USER` can see. If that is not the account that owns the Apps Script
project, "same status" may be lower for classes whose Meet room only one of them can read — tell me and we align it.
Switch back: `AZURE_CLASS_LIVE` = `on`.

## 6. Phase 6: retire Apps Script as the back end

These steps happen only after §3–5:

1. The settings (Script Properties) move to Azure, starting from the `dbo.live_props` copy.
2. namaps.org/dashboard points to Azure only.
3. Apps Script stays read-only for 30 days.
4. Then the bridge is switched off.

## Performance (what changed, what to set)

- **v0.27.0:**
  - Saves of the four owned tables (§4) are answered from Azure SQL: a fraction of a second instead of 1–3 s.
  - The person who saved keeps reading the fast copy (before, a save sent their reads to Google for a few minutes).
  - The country detection at sign-in no longer calls Apps Script.
- **Free settings** (if `tools/azure-health-check.ps1` shows them off):
  - Always On = On, HTTP 2.0 = On, ARR affinity = Off.
  - `DB_READS=main,attendance`: screens read the verified Azure copy instead of Google Sheets. This is the biggest speed-up for Attendance and the class list.
- **Measured here** at production size (250 classes, 3,000 students): Azure's own work is about 40 ms for the class list, 20 ms for the realtime check and 20 ms for the directory. The rest of what people wait for is Google Sheets / Apps Script.
- **v0.31.0:** 8 more screens answered by Azure itself (the weekly panel, my exam papers, Tamil Thadam, ticket student look-up,
  appreciation lists, exam paper audit export, Admin deployment info). Still through Apps Script: screens that need Drive, Zoho, Gmail,
  triggers or Classroom calls (grading export / data, maintenance, Meet preview, exam course options / previews, add-student context,
  ticket attachments, Zoho screens).
- **Next speed-ups:** send me the hourly `[Perf] last hour:` line from the log stream (names and times only). It lists the slowest screens, so the next release targets them.

**Go-live status (2026-12-08, v0.55.0).** The APS admin confirmed: links → Azure + `AZURE_PRIMARY=redirect`; `AZURE_TIMED_JOBS` / `APS_JOBS_ON_AZURE` (12 jobs); Monday report trigger removed + `MAIL_JOBS_PREVIEW_TO` removed; §2 security checks (SQL firewall, backups ≥ 7 days, Zoho key rotated, personal Gmail refused) + rollback rehearsal; Apps Script kept deployed until at least 2026-12-23. Still open for the 12/10 go-live: push v0.52–v0.55, `DAILY_SUMMARY_SPREADSHEET_ID`, feature switches (`HEADER_V2`, `COMMUNITY_ENABLED`, `ONLINE_NOW`, `GLOBAL_PROCESSING`, `ERROR_NOTICES`), smoke test with an enrolled student account, Agent Suga OTP check, first-class-start watch. `NATIVE_WRITE` stays `apsDailyMeetLinkAutoMap` only.

**v0.55.1 (2026-12-08) — Online now showed 0.** Apps Script keeps `presenceMap` in its **User** Properties (`apsBigStore_`, moved there from Script Properties, which it then deletes); `getOnlineNow` read only the Script Property, so it always found nobody. It now reads both (newer `lastSeen` wins), as Apps Script's `apsBigGetStored_` does. No setting to change. Also recorded: go-live checks done 2026-12-08 — v0.55.0 live (`/healthz`), Agent Suga v0.6.0 merged (#15), `DAILY_SUMMARY_SPREADSHEET_ID` set, `HEADER_V2` / `COMMUNITY_ENABLED` / `ONLINE_NOW` / `GLOBAL_PROCESSING` / `ERROR_NOTICES` on, go-live smoke test PASSED, `NATIVE_WRITE=apsDailyMeetLinkAutoMap,classroomRosterAutoSync` (check the 5 PM ET log: `[NativeWrite] classroomRosterAutoSync: written by Azure`).

**v0.55.2 (2026-12-08) — header polish.** (1) The Dhinam Oru Thirukural card in the banner is redesigned (maroon ribbon with the Tamil title, "Dhinam Oru Thirukural" and the kural number; round picture with a gold ring; the kural with a gold rule; More › as a maroon pill) and is **shown on every visit** — Hide (–) lasts for this visit only (sessionStorage `apsKuralHidden_v2`; the old remembered `apsCommunityCollapsed` no longer applies to the banner card). (2) The Online now by role tooltip and the list are fixed-position under the badge, so the rounded banner no longer cuts them off; the per-tag browser tooltips are gone (aria-label instead). (3) Students get **one** Google review button: when the Dashboard's own ⭐ Google Review (`#googleReviewBtn`, which records the click) is shown, ours is hidden and theirs moves next to Share Your Idea with the ★★★★★ "Review APS on Google" label (link and click handler unchanged). No setting to change.

**v0.55.3 (2026-12-09) — Override Attendance fixed + phones.** (1) With `TABLES_OWNER` including `attendance` (v0.41.0), Save in Override Attendance (and Admin Bulk Override) failed with "S[fn] is not a function": `editAttendanceRecordStatus` and `bulkOverrideAttendance` had never been copied into the Azure Code.gs scope. They are now (`tools/gen-gas-scope.js` → `src/gas/scope.generated.ts`), with the helpers they use. A new test runs a teacher's override on Azure and in Code.gs over the same fixture (same answer, week sheet and audit log; another class's teacher refused the same way), and a test checks that EVERY owned-table save is in the scope. Code.gs permissions are unchanged (server-side). (2) Phones: while any dialog is open, Ask Suga, the chat bubble, "Found a problem?" and the smoke-test button are hidden, so Save / Cancel are never covered; they come back when it closes. Phones also get 150 px of room at the bottom of the page. No setting to change.

**v0.55.4 + Apps Script r161 (2026-12-10) — Temp Teacher.** (1) **Schedule conflict:** Classes → Temp Teacher refuses a teacher who already teaches another class at an overlapping day / time as Primary Teacher or On-Call Teacher, or covers one as Temporary Teacher on overlapping dates (same day and start < other end and end > other start; back-to-back and other days are allowed). The page marks the teacher "busy" and blocks Assign; Apps Script checks again under the lock. (2) **Notices:** the Added / Removed emails have the subjects "APS Dashboard – Temporary Teacher Added" / "APS Dashboard – Temporary Teacher Removed" and copy info@ instead of admin@ (Script Property `TEMP_TEACHER_NOTICE_CC`, default info@); Primary Teacher, HM and VP stay; the failure alert and attendance mails keep admin@. **Deploy:** Apps Script first (replace `Code.gs` and `Dashboard.html` → Deploy → Manage deployments → ✏️ → New version), then push Azure (healthz 0.55.4). Nothing to set — `TEMP_TEACHER_NOTICE_CC` is only needed to use another address.

**v0.56.0 + Apps Script r162 (2026-12-10) — 🎮 Kahoot Games tab.** One practice Kahoot game per lesson, taken from each Nilai PDF's links (tab `KAHOOT_GAME_APS_DASHBOARD` in the `EXAM_QUIZ_MATERIAL_SHEET_ID` spreadsheet → PDF in Drive) with names / pictures from tab `KAHOOT_GAME_LESSON_NAMES` (seed: `docs/kahoot/KAHOOT_GAME_LESSON_NAMES.csv`). Kahoot name = the student's APS ID. Attempts go to `KAHOOT_ATTEMPTS`; ★ / ★★ / ★★★ (1 / 2 / 3 different days) = 5 / 3 / 2 Tamil Thadam points, 4 new badges. Azure answers `getKahootGames` from the workbook copy; `recordKahootAttempt` and `importKahootGames` run in Apps Script (write-through; AzureBridge.gs call list updated — **replace AzureBridge.gs too**). Access Control row `kahootGames` (Student off). **Deploy:** Apps Script first (replace `Code.gs`, `Dashboard.html`, `AzureBridge.gs` → New version; this also carries r161), then push Azure (healthz 0.56.0). **Then:** Admin → 🎮 Kahoot Games → Re-import from PDFs (creates the names tab), paste the seed CSV, Re-import again, check every Nilai says Ready; test with a student account (Admin can switch Student on for testing); switch Student on in Access Control.

**v0.56.1 + Apps Script r163 (2026-12-10) — Kahoot Games fixes.** The import fills blank lesson names from a built-in list of all 194 lessons (typed names kept), so names and pictures appear without pasting the CSV; switching Nilai always shows the Nilai picked last; import time in APS time; unnamed lessons get varied pictures. **Deploy:** Apps Script (replace `Code.gs` and `Dashboard.html` → New version; AzureBridge.gs unchanged since r162), then push Azure (healthz 0.56.1). **Then:** Admin → 🎮 Kahoot Games → Re-import from PDFs once.

**v0.56.2 + Apps Script r164 (2026-12-10) — Kahoot: report a problem, multilingual search, on for students.** Report Kahoot Game Problem creates a KAHOOT ticket (`reportKahootProblem` is a Tickets-table function: Azure SQL when Tickets are owned here, else Apps Script); default KAHOOT routing adds games@. Lesson search in Tamil / English / Tanglish (page only). `kahootGames` on for every role. **Deploy:** Apps Script (replace `Code.gs`, `Dashboard.html` **and `AzureBridge.gs`** → New version), then push Azure (healthz 0.56.2). **Then:** Tickets → Settings → KAHOOT: make sure both games_aps9020@ and games@ are listed (a saved list overrides the default); Access Control: Kahoot Games → Student on (default now, unless a saved switch says off).

**v0.56.3 + Apps Script r165 (2026-12-11) — Kahoot progress for every role; Kahoot name APSID_<attempt no.>.** New read `getKahootProgress` (Azure answers it from the workbook copy): student own; Teacher own classes; HM/VP Access their classes; Admin / Super Admin / BOD every class. Kahoot name APS1132_1, _2 … (every Continue is a numbered attempt; stars still once per new day). **Deploy:** Apps Script (replace `Code.gs`, `Dashboard.html` → New version; AzureBridge.gs unchanged since r164), then push Azure (healthz 0.56.3). Nothing to set.

**v0.67.3 (2026-12-23, Azure only) — Weekly Attendance export.** Students ▾ Attendance ▸ Weekly Attendance: **⬇ Export** next to Refresh → CSV (.csv), Excel (.xlsx) or PDF (.pdf) of exactly the rows shown (same Week / Class / Date / Role / Teacher / Status / Search filters). CSV / Excel made in the browser (Excel: frozen header, filter, numbers as numbers; CSV: Excel-safe, formula-looking cells made text); PDF laid out on the server (pdf-lib, US Letter landscape, header on every page, page numbers; up to 5,000 rows). Nothing new to set.

**v0.67.2 (2026-12-23, Azure only) — Contact Information simpler; WhatsApp Opt In + number code for staff.** Emergency contact no longer required; staff must Opt In and verify the WhatsApp number (Authentication template, `APS_WHATSAPP_OTP_TEMPLATE`); form closes when complete; address checked before confirm. (docs/CONTACT_INFORMATION.md)

**v0.67.1 (2026-12-22, Azure only) — WhatsApp reminder repeat rule 12 h (was 20 h)**, so the APS schedule `APS_WHATSAPP_AUTO=TUE 18:00, WED 18:00, THU 11:00` sends all three (Wed 6 PM → Thu 11 AM is 17 h).

**v0.67.0 (2026-12-22, Azure only) — scheduled WhatsApp reminders, ✅/❌ WhatsApp answers, Live Class Board.** (docs/WEEKLY_AVAILABILITY.md, docs/LIVE_CLASS_BOARD.md)
- **Deploy:** push Azure (healthz 0.67.0). **Set (optional, each independent):** `APS_WHATSAPP_AUTO=THU 11:00`; for reply buttons: new Utility template with 2 Quick reply buttons, `APS_WHATSAPP_TEMPLATE` (new name), `APS_WHATSAPP_TEMPLATE_BUTTONS=on`, `APS_WHATSAPP_VERIFY_TOKEN`, `APS_WHATSAPP_APP_SECRET`, Meta webhook → `/webhooks/whatsapp` (field: messages). Live Class Board: nothing to set (e-mail needs `AZURE_MAIL`).

**v0.66.0 (2026-12-21, Azure only) — 💬 WhatsApp reminder.** Availability Text Follow-up ▸ WhatsApp: the server sends an approved Meta template to the WhatsApp number in My Contact Information (Opt In only); masked numbers; once per 20 h; audit. (docs/WEEKLY_AVAILABILITY.md)
- **Deploy:** push Azure (healthz 0.66.0). **Set:** `APS_WHATSAPP_ACCESS_TOKEN` (or `aps_whatsapp_access_token`), `APS_WHATSAPP_PHONE_NUMBER_ID`, `APS_WHATSAPP_TEMPLATE`; first `APS_WHATSAPP_TEST_TO=+1…` (test), then remove it.

**v0.65.2 (2026-12-19, Azure only) — Meet participants read as the class teacher.** A class whose Meet belongs to the teacher's account showed "Teacher: not known · Students: not known — Google does not show who is in this Meet" (Google refuses the participant list to other accounts). Azure now asks that refused read again AS the class's Primary Teacher (then its other teachers, at most 3) with the same read-only Meet scope (domain-wide delegation — no new scope). Log: `… Read as the class teacher (Meet owner): X of Y refused reads.` **On-Call Teacher:** today's Temp Teacher (Temp Teacher sheet: SCHEDULED / ACTIVE, start ≤ today ≤ removal) counts as the class teacher in the Meet check (with the Primary Teacher) and is shown on the card as "Name (On-Call Teacher)" while in the Meet. A class with a MANUAL status (Rescheduled / Cancelled) is not checked — Code.gs rule; "Restore Automatic Status" brings the live check back.
- **Deploy:** push Azure (healthz 0.65.2). No setting.

**v0.65.1 (2026-12-18, Azure only) — Contact & Emergency Information for students too.** Students get the same prompt, card, button and form as teachers; Contact Information Status lists students. `/healthz` shows `"contact": true|false`; the start-up log says why it is off. **Live Google Meet status fix + central polling:** (1) the Azure Meet check ran out of passes on busy class times — each Meet call of a batch (UrlFetchApp.fetchAll) cost a whole pass, so 30 classes = 30+ passes → "too many passes" → every Classes card showed "Teacher: not known · Students: not known". fetchAll now asks for the whole batch in ONE pass; (2) ONE central Meet check for the whole server on a timer (45 s while any class is in its Meet window by its class timing, e.g. NILAI 1 - LD | SAT 12:00 - 1:30 PM EST; 5 min otherwise) — screens only read its answer, never start a check; (3) browser: identical reads (get…) already on their way are shared, and reads wait while the tab is hidden; (4) log every 10 min in class time: `[Live] Azure Meet check: N class(es) in session · Meet readable · refused (reason) · in-call lists · people (by e-mail / by name) · audit log · passes, Google calls`. Primary Teacher only, as v0.64.0 (AZURE_CLASS_LIVE=azure). Reuses the Code.gs Meet module unchanged.
- **Deploy:** push Azure (healthz 0.65.1, `"contact": true`). If `"contact": false`, the app does not see `CONTACT_PROFILE=on` — check Log stream `[Contact] … off — …`, then Environment variables → App settings → Apply, and restart.

**v0.65.0 (2026-12-18, Azure only) — Contact & Emergency Information.** (docs/CONTACT_INFORMATION.md)
- Own profile for every staff user (personal e-mail with a code, mobile / WhatsApp with country code, mailing address from Google suggestions or the form + Confirm, emergency contact, WhatsApp Opt In / Out with a consent log); students see their family-contact status only; soft gate (Remind me later until the deadline, never during class time); Administration ▾ Contact Information Status (Complete / Incomplete only); Admin 7-day bypass.
- **Deploy:** push Azure (healthz 0.65.0; new package libphonenumber-js). **Set:** `CONTACT_PROFILE=on`; optional `CONTACT_PROFILE_DEADLINE`, `GOOGLE_PLACES_API_KEY` (Places API (New), paid — check pricing). Needs `AZURE_MAIL` for the e-mail code.

**v0.64.0 (2026-12-18, Azure only) — On-Call link + live Meet status from Azure only.**
- Temp Teacher assignment → availability "🟣 On-Call Assigned" (teacher's own Available kept) + Class Coverage Tracking for every Not Available class (On-Call / Parent Volunteer / Substitute / Pending Coverage); person's records never changed; undo on cancel; no new e-mail. Every 5 min + after each save.
- `AZURE_CLASS_LIVE=azure` (new): live Google Meet status worked out on Azure only (Apps Script never asked); "Teacher joined" = the class's Primary Teacher only; Azure's run may take up to 40 steps (was 12 — the Fri/Sat "too many passes (12)" failures).
- **Deploy:** push Azure (healthz 0.64.0). **Set:** `AZURE_CLASS_LIVE=azure` (needs `GOOGLE_SERVICE_ACCOUNT_JSON`, already set). Optional: `APS_ONCALL_LINK_ACTOR`, `APS_ONCALL_LINK_MINUTES`, `APS_ONCALL_LINK=off`.
- **Check:** `[OnCall] NILAI … availability → On-Call Assigned (as …)` lines; Class Coverage Tracking this week shows statuses instead of "Not recorded"; during class time no "[Live] Azure could not work out" lines.

**v0.63.1 (2026-12-18, Azure only) — header fix.**
- The title card no longer squeezes the logo and title on 1600–1800 px screens; kural under the account buttons only when the title has room, else above the classes; title text wraps. Parity test made date-independent (it would have failed the 12/18 deploy).
- **Deploy:** push Azure (healthz 0.63.1). Nothing to set.

**v0.63.0 (2026-12-17, Azure only) — Availability Text Follow-up (Administration ▾).**
- Teachers who have not answered this week, split USA / Canada and Rest of world, with the number from the class section, a ready message, copy buttons and an audit log of texts sent by hand through Google Voice. Admin / Super Admin / HM / VP record; BOD view only; HM / VP their Nilai.
- Also: opening Weekly Availability or this tab now hides the Classes sub-tab row (it belongs to Classes).
- **Deploy:** push Azure (healthz 0.63.0). Nothing to set (optional `APS_AVAILABILITY_TEXT_URL`, `APS_AVAILABILITY_TEXT=off`).

**v0.62.0 (2026-12-17, Azure only) — performance.**
- Small screens no longer wait for Apps Script's live snapshot: up to 5 min old is answered at once (fresh one loaded in the background) and it is refreshed every 30 s while the dashboard is in use.
- Weekly Availability banner: no week plan for students, one run instead of two, one shared check per 20 s, plan up to 10 min old answered at once.
- `[Perf] slow:` lines add "waiting for Apps Script" and "server busy"; the hourly line adds the longest block.
- **Deploy:** push Azure (healthz 0.62.0). Nothing to set. **Check:** the next hourly `[Perf]` lines — `weeklyConfirmStatus`, `getRealtimeStatusSnapshot`, `getAuthenticatedAPSUser` p95 should drop below ~2 s.

**v0.61.2 (2026-12-17, Azure only) — new release scripts load at once.**
- The page links every `/aps-*.js` with `?v=<release>`, so browsers fetch new scripts right after a deploy instead of using the 1-hour cached copy (why v0.61.1's header kural did not show at first).
- **Deploy:** push Azure (healthz 0.61.2). Nothing to set.

**v0.61.1 (2026-12-17, Azure only) — Thirukkural inside the title card.**
- On wide screens (1100 px and up) the Daily Thirukkural card sits in the title card's empty space, on every tab. On smaller screens it is above the classes on the Classes page.
- The card is unchanged; presentation only.
- **Deploy:** push Azure (healthz 0.61.1).

**v0.61.0 (2026-12-16, Azure only) — "Not Available" e-mail to the class's VP / HM.**
- After a successful "Not Available to Take Classes" save, the class's VP / HM get one e-mail. Recipients: named on the class, plus active HM & VP Access people for its Nilai; the teacher is on CC.
- Need HM Support sends "Action needed: arrange an alternative teacher"; Parent Teacher Arranged sends "For your information".
- The e-mail goes once per class + week + arrangement.
- New optional setting `APS_AVAILABILITY_NA_EMAIL` (on by default; `off` stops it). Needs `AZURE_MAIL=on`.
- **Deploy:** push Azure (healthz 0.61.0). Details: `docs/WEEKLY_AVAILABILITY.md`.

**v0.60.1 (2026-12-16, Azure only)**
- One search box on Classes › Google Classroom: class, teacher or student by name, APS e-mail or APSID, using the Dashboard's own searches (class / teacher first, then student).
- Daily Thirukkural shows line 1 (4 words) and line 2 (3 words) on one line each.
- No setting change. **Deploy:** push Azure (healthz 0.60.1).

**v0.60.0 (2026-12-16, Azure only) — compact header, grouped menus, phone menu (`NAV_V2`).**
- Presentation only.
  - The header is about 80 px instead of about 350 px.
  - Six menus replace the tab rows. Each item clicks the existing tab, and only tabs the person has are shown.
  - Calendar, Syllabus and Live Tech Support sit in the menu bar; the other header buttons are under More.
  - New: a breadcrumb and Quick access.
  - The Thirukkural card moves to a right-hand column on the Classes page.
  - The two searches become one box with a Class / teacher ↔ Student switch (same inputs, same events).
  - On phones: ☰ menu, ⋮ account, Filters button.
- No API, permission, data or Code.gs / Dashboard.html change.
- New app setting `NAV_V2` (off = today's page, byte for byte).
- **Deploy:** push Azure (healthz 0.60.0), then set `NAV_V2=on`. Remove the setting to undo.
- Details and regression results: `docs/NAV_V2.md`.

**v0.59.0 (2026-12-16, Azure only) — 🙏 Weekly Availability Participation & Confirmation.**
- A persistent banner with one click: "Click to Confirm – I'm Available", saved through the existing `setTeacherAvailabilityStatus`. The thank-you appears in Tamil and English.
- A teacher card: My Weeks, with 4- and 12-week participation.
- An overview for Admin / Super Admin (all classes) and HM / VP (their Nilai): filters, this week vs the previous week, and Teachers Needing Friendly Follow-up with Send Friendly Reminder.
- Admin "Confirm for teacher", which needs a reason.
- A History Log.
- Three friendly e-mails (Tue 7 PM / Thu 7 PM / Fri 12 PM ET), then at the Fri 5 PM deadline: Needs Follow-up, an HM / VP notice and an admin summary. The scheduler is idempotent (one-time keys in `dbo.wa_event`).
- New tables `dbo.wa_week` and `dbo.wa_event`. New calls `weeklyConfirm*` (8).
- New app settings: `APS_AVAILABILITY_PARTICIPATION`, `APS_AVAILABILITY_REMINDER_ENABLED`, `APS_AVAILABILITY_REMINDER_1_DAY`, `APS_AVAILABILITY_REMINDER_2_DAY`, `APS_AVAILABILITY_FINAL_REMINDER_DAY`, `APS_AVAILABILITY_DEADLINE`, `APS_AVAILABILITY_PARTICIPATION_THRESHOLDS`, `APS_AVAILABILITY_ADMIN_EMAILS`, `APS_AVAILABILITY_SEND_WINDOW_HOURS`.
- **Azure sends no reminder while the Apps Script `APS_AVAIL_REMINDER_ENABLED` is true:** switch that OFF first.
- **Deploy:** push Azure (healthz 0.59.0). Nothing changes until `APS_AVAILABILITY_PARTICIPATION=on`. Setup is in `docs/WEEKLY_AVAILABILITY.md`.

**v0.58.1 (2026-12-15, Azure only) — Workspace after the first Admin test.** Zoho Student Contacts read in bulk once per sync ("Zoho Student" instead of "No APS record"; family e-mail for reminders); full Google Classroom name; Select all (page / all matching) with batched reminders and Suspend (typed count over 25, protected accounts skipped); "Ask them to add a recovery e-mail" (to the APS address, copy to the Zoho family e-mail; own cooldown); Show = that list only. New call `workspaceSelect`; new optional app setting `WORKSPACE_REMINDER_HOURLY` (500). **Deploy:** push Azure (healthz 0.58.1).

**v0.58.0 (2026-12-15, Azure only) — 🛡️ Google Workspace User Management.** New tab for Admin / Super Admin (BOD read-only only with `WORKSPACE_BOD_VIEW=on`); every `workspace*` call checks the session role on the server. Google user list (Directory API, read-only scope) saved in Azure SQL and re-read every `WORKSPACE_SYNC_MINUTES` or with Sync now; APS matching from the Dashboard's own lists / rosters; lifecycle, issues, missing accounts; reminder e-mails to the personal address (Zoho, then Google recovery; 30-day cooldown; preview + count check); Suspend / Restore with reason and protections (write scope `admin.directory.user`, new); CSV; append-only Audit Log. No Delete, no passwords. New tables `dbo.workspace_snapshot / _reminder / _audit / _contact` (created on first use). **Deploy:** push Azure (healthz 0.58.0) — nothing changes until `WORKSPACE_ENABLED=on`. Setup in `docs/WORKSPACE_USER_MANAGEMENT.md`.

**v0.57.11 + Apps Script r176 (2026-12-15) — Class_Access_Map follows Admin Control HM / VP "All Classes".** Code.gs only. **Deploy:** Apps Script `Code.gs` → New version → Manage deployments; push Azure (healthz 0.57.11). Then remove p•••@ from the Apps Script Script Property `HEADMASTER_EMAILS` (Admin Control keeps their All Classes access) and check the next 5:15 PM ET log: the class-list trial run should show only Last Synced differences → `NATIVE_WRITE=all`.

**v0.57.10 (2026-12-14, Azure only) — Tamil dashboard title.** In Tamil the title reads "ஔவையார் பாடசாலை தமிழ் மெய்நிகர் பள்ளி — வகுப்பறை முகப்புப்பலகை" (Admin wording), also with the role suffix, e.g. "(ஆசிரியர்)": `aps-lang.js` now translates "<known text> (<suffix>)" (suffix translated when in the word list, else kept). Admin-approved wording lives in `docs/i18n/ta_overrides.json` and wins over the workbook in `tools/i18n-build.py`. No Apps Script change. **Deploy:** push Azure (healthz 0.57.10).

**v0.57.9 + Apps Script r175 (2026-12-14) — APS UX standard.** Global success confirmations (English / Tamil), double-submit guard, Tamil thank-you for teacher "I'm Available", ON/OFF switches for binary settings. Dashboard.html only. **Deploy:** Apps Script `Dashboard.html` (+ r173 `Code.gs` if not yet) → New version → Manage deployments → new version; push Azure (healthz 0.57.9).

**v0.57.8 + Apps Script r174 (2026-12-14) — reminder ON/OFF switch; button names.** Dashboard.html only. **Deploy:** Apps Script `Dashboard.html` (+ r173 `Code.gs` if not yet) → New version → Manage deployments → new version; push Azure (healthz 0.57.8).

**v0.57.7 + Apps Script r173 (2026-12-14) — "Not Available" dialog for teachers.** Teachers choose Parent-Teacher Arranged or Need HM Support in the dialog (server-enforced). **Deploy:** Apps Script `Code.gs` + `Dashboard.html` → New version → Manage deployments → Web app → new version; push Azure (healthz 0.57.7). Then switch on the r166 reminder: Admin → Classes → Teacher Availability Report → "Send a test reminder to me" → check → turn the switch on (first send Tue 7 PM ET).

**v0.57.6 + Apps Script r172 (2026-12-12) — empty participant lists; settled classes keep Class Started.** Needs Script Property `MEET_RUNNING_COUNTS_AS_STARTED` = `'true'` or not set. **Deploy:** Apps Script `Code.gs` → New version **and** Manage deployments → edit the Web app → Version: new; push Azure (healthz 0.57.6).

**v0.57.5 + Apps Script r171 (2026-12-12) — running Meets shown as started.** Meet running in class time with an unreadable / unmatched participant list → Class Started (grey people box); refused lists re-asked after 30 min; names ignore "(Teacher Role)" / " - Headmaster …"; a teacher on their HM account counts. Switches: `MEET_RUNNING_COUNTS_AS_STARTED`, `MEET_PART_RETRY_MINUTES`. **Deploy:** Apps Script `Code.gs` + `Dashboard.html` → New version; push Azure (healthz 0.57.5).

**v0.57.4 + Apps Script r170 (2026-12-11) — started classes not re-checked.** A class that is Class Started with its teacher seen makes no participant / Directory call in its class time; one light Meet check every 10 min (`MEET_SETTLED_CHECK_MINUTES`); normal checks from the end time. Off switch: Script Property `MEET_SKIP_STARTED_CLASSES=false`. **Deploy:** Apps Script `Code.gs` + `Dashboard.html` → New version; push Azure (healthz 0.57.4).

**v0.57.3 + Apps Script r169 (2026-12-11) — a started class stays "Teacher in Meet".** People seen in a started class are remembered for that class (6 h cache) so a check that sees nobody never flips it to red. **Deploy:** Apps Script `Code.gs` → New version; push Azure (healthz 0.57.3).

**v0.57.2 + Apps Script r168 (2026-12-11) — live Meet status follow-up.** Display-name match ignores "[TCS]" / "- TTS" tags and "APS - "; Meet user id → e-mail kept 6 h so the 45-second check stops repeating Directory lookups. **Deploy:** Apps Script `Code.gs` (+ `Dashboard.html` from r167 if not yet pasted) → New version; push Azure (healthz 0.57.2).

**v0.57.1 + Apps Script r167 (2026-12-11) — live Meet status fix.** Classes whose Meet was running but whose people Google could not resolve to an APS e-mail showed "participants not identified"; they are now matched by Meet display name to one roster person, and GCM - Preview shows the in-call counts. **Deploy:** Apps Script (replace `Code.gs` and `Dashboard.html` → New version; `AzureBridge.gs` unchanged since r166), then push Azure (healthz 0.57.1).

**v0.57.0 + Apps Script r166 (2026-12-11) — availability reminder email; Tamil / English switch (Stage 1).** Both off by default. **Deploy:** Apps Script (replace `Code.gs`, `Dashboard.html` **and `AzureBridge.gs`** → New version), then push Azure (healthz 0.57.0). **Reminder:** Admin → Classes → Teacher Availability → "Send a test reminder to me", check the email and the list of teachers; then switch it on (or Script Property `APS_AVAIL_REMINDER_ENABLED=true`). Fix any class whose Primary Teacher email is missing in the Course Description first (they show as skipped). **Language switch:** App Service setting `LANG_TOGGLE=on` (restart) — test as Admins over the weekend; the word list is still the draft until the teacher's reviewed workbook is built with `tools/i18n-build.py`.

