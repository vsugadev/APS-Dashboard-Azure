# Phase 4 — scheduled jobs on Azure

*Step 1: v0.17.0 / Apps Script r137, 2026-11-19.*

## Step 1: Azure owns the timetable of the repeating jobs

Azure decides **when** a job runs. The job itself still runs in Apps Script, exactly as from its trigger (signed bridge
action `job`), until it is rewritten on Azure. This step covers only the jobs that decide for themselves what is due, so
running one at a slightly different minute changes nothing:

| Handler (Apps Script) | Every | What it covers |
|---|---|---|
| `apsWeeklyJobs` | 60 min | The 7 weekly jobs: backup and audit archive, multiple-classroom report, grading help report, student absence, class consolidation analysis and email, Teacher Appreciation |
| `amScheduler` | 60 min | Assignment Monitoring reminders and summaries |
| `processTemporaryTeacherAssignments` | 60 min | Temp Teacher add / remove |
| `apsCoverageCleanup` | 30 min | Class Coverage clean-up |
| `processExamQuestionPaperAutoEmail` | 5 min | Exam question paper auto-email and Teacher Copy email (a Promise answer, collected) |

**How it works:**

- **One run per interval across all App Service instances:** a lease row per job in `dbo.job_lease`.
- **Every run is recorded:** `dbo.job_run` holds start, end, ok and a short summary. This is the evidence for the
  plan's gate, "each job ran twice on Azure with matching emails and rows".
- **Waiting:** runs are server to server, so Azure waits up to 380 s for a job (Apps Script's limit is 6 minutes).
- **Apps Script side** (`AzureBridge.gs` r137, plus a gate in Code.gs `apsRequireTriggerCall_` and five one-line handler
  guards):
  - A job is run for Azure **only** if it's listed in Script Property `APS_JOBS_ON_AZURE`. Otherwise Azure gets
    `NOT_ON_AZURE`, so it can never run a job Apps Script still runs.
  - The listed job's own trigger then does nothing ("ON_AZURE"). No triggers are deleted.
  - **Safety net:** if Azure hasn't run a listed job for 3 hours (30 min for the exam auto-email, 90 min for the
    clean-up), the Apps Script trigger runs it again and logs why. A job never stops because one side is misconfigured or
    down.
  - A browser can't fake an Azure run, and a trigger id is always checked against the project's real triggers.

**Switch on (per job):**

1. Azure App settings: `AZURE_JOBS` = the handler names, for example `amScheduler,processTemporaryTeacherAssignments`
   → Apply → Restart. The log shows `[Jobs] on Azure's timetable: …`.
2. Apps Script Script Property `APS_JOBS_ON_AZURE` = **the same names**.
3. Check `[Jobs] <handler> ran on Azure's timetable: ok (N s)` in the log, and in the database:
   `SELECT TOP 20 handler, started_at, ok, summary FROM dbo.job_run ORDER BY id DESC;`

Suggested order: start with `processTemporaryTeacherAssignments` and `apsCoverageCleanup` (quiet, idempotent). Then
`amScheduler` and `apsWeeklyJobs`. The exam auto-email last, outside an exam window.

**Switch back:** remove the name from `APS_JOBS_ON_AZURE` first (Apps Script runs it again at once), then from
`AZURE_JOBS`.

## Not yet moved (they keep their Apps Script triggers)

These jobs run **at a configured hour**, and the hour is stored in Apps Script settings:

- The daily Classroom / attendance syncs and the Meet link auto-map.
- The Class Teacher Availability report.
- The Mark-Complete reminder.
- The daily and monthly summaries.
- The Zoho daily sync.
- The Parent-Teacher Arranged coverage notices (weekly).
- The legacy attendance triggers.

**Step 2:** an Apps Script action that reports each job's configured time, so Azure can follow it.

**Step 3:** the job bodies are rewritten on Azure one by one. This needs the service account to be allowed to send mail
as `donotreply@` (Gmail API) and to use Classroom, Drive and the Admin Reports API. Those scopes are added in the Google
Admin console; see `docs/FINAL_SETUP.md` §6.

**Tests:**

- `test/jobs.test.ts`: the `AZURE_JOBS` list; each job runs once per interval; two instances never run the same slot; a
  running job isn't started again; runs are recorded; SQL lease and tables; the real Apps Script gate (Azure run,
  `NOT_ON_AZURE`, the trigger skips, take-over after a missed run, fakes refused, the Promise job collected).
- Apps Script `test/azurejobs.js` (4 checks).

## Fixed-time jobs (Phase 4 step 2, v0.23.0)

The 12 daily / weekly jobs that run at a configured time can now run on Azure's timetable too:

| Job (handler) | When (from the Apps Script settings) |
|---|---|
| `apsDailyForceSync`, `apsDailyAttendanceSync`, `classroomRosterAutoSync`, `apsDailyMeetLinkAutoMap` | daily at `APS_DAILY_SYNC_HOUR` (default 5 PM New York) |
| `sendWeeklyClassTeacherAvailabilityReport` | daily at the CTA hour, in its own time zone (sends Tue–Fri only, its own rule) |
| `apsAttQuzMarkCompleteDaily` | daily at the Mark-Complete hour |
| `apsDailySummaryPrep` / `apsDailySummaryReport` / `apsMonthlySummaryReport` | 6 / 7 / 8 AM |
| `apsPtaCoverageNotifyFriday` / `…Saturday` / `…Sunday` | Fri 5:30 PM, Sat 11:30 AM, Sun 6:30 PM |

**How it works:**

- **Times come from Apps Script.** Azure asks for the schedule (bridge action `jobSchedule`, `AzureBridge.gs` r141) every hour. It's computed from the same settings that create the triggers, so a time an Admin changes applies on Azure too.
- **Only jobs that are switched on run.** A job runs on Azure only while its trigger is installed in Apps Script, so a job switched off there stays off.
- **The job itself is unchanged.** It runs in Apps Script exactly as its trigger would. One run per slot (the slot is the configured time today, or this week's weekday), from that minute, within 6 hours (daily) or 12 hours (weekly). One attempt per slot, like a trigger.
- **A start inside the window catches up once.** That is safe: each email job guards its own slot (the CTA "already sent today" check, the daily summary's "Email Sent" column, PTA's already-sent check, Mark-Complete's sent log).
- **The Apps Script trigger stays as a safety net.** It skips while Azure's timetable is alive, meaning Azure ran any job in the last 30 minutes (the 5-minute exam job keeps this fresh). Otherwise it runs the job itself and leaves a "taken over" mark, and Azure's run of that slot is then refused (`RAN_BY_TRIGGER`). Never twice.
- **Zoho's daily sync is not included,** because it continues itself in batches with its own triggers.

**Switch on (per job, both sides):**

1. **Apps Script:** add the names to `APS_JOBS_ON_AZURE` (keep the 5 already there).
2. **Azure:** set `AZURE_TIMED_JOBS` to the same names → Apply.
3. **Log:** look for `[Jobs] fixed-time jobs on Azure's timetable: …`, then at each slot `[Jobs] <job> (fixed time) ran on Azure's timetable: ok`.

**Switch back:** remove the names from `APS_JOBS_ON_AZURE` first (the triggers run them again at once), then from `AZURE_TIMED_JOBS`.

**Recommended order:**

1. The 4 daily syncs (no emails).
2. After one good day, the daily summaries and the CTA report.
3. Then Mark-Complete and PTA.

## Phase 4 step 3 (v0.29.0, Apps Script r147): the daily syncs run natively on Azure — shadow first

| Handler | Code.gs body run on Azure | Google APIs (service account) |
|---|---|---|
| `apsDailyForceSync` | `syncClassroomData_()` — the class list → the Courses cache sheet | Classroom courses / teachers / students (read), Reports (Meet, Classroom activity) |
| `apsDailyAttendanceSync` | `syncAttendanceForAllCourses_({ full: true })` | Reports (Meet audit), Meet REST, Classroom (read) |
| `classroomRosterAutoSync` | `gradingRunSync_('SCHEDULED', 'trigger', false)` | Classroom rosters, invitations, coursework / submissions (read) |
| `apsDailyMeetLinkAutoMap` | `classMeetAutoMap_({ budgetMs: 270000 })` | Classroom announcements / coursework / materials (read) |

**How it runs.**

- The job bodies are copied word for word into `src/gas/jobs.generated.ts` (`tools/gen-gas-jobs.js`: every function the four entries can reach). They run in `src/gas/jobsRuntime.ts`.
- A Google GET the code asks for is recorded, every request of that pass is fetched in parallel (classes in a course list are pre-fetched together), and the job runs again with the answers.
- The clock is fixed for the whole run, so the time windows stay the same between passes.
- A class sync of 123 classes takes about 5 passes and about 380 API calls (test).

**Shadow mode (`NATIVE_SHADOW`).** About a minute after Apps Script has run the job (`AZURE_TIMED_JOBS`), Azure runs it natively in memory. Then it compares:

- **Class list:** every class, teacher and student list in the Courses cache (`Detail JSON`).
- **Other sheets:** row and cell counts. Time stamps and live data differ between the two runs, so the class list is the meaningful check.
- **Outside the sheets:** anything Apps Script would also do (add a co-teacher, send mail, create a trigger) is listed, never done. A class whose teacher list differs only by the co-teacher Apps Script adds from the Room field counts as expected.

**Report:** a `[NativeJobs] shadow <job>: MATCH | DIFFERENT | FAILED | SKIPPED` log block and a row in `dbo.native_job_run`:

```sql
SELECT TOP 20 job, run_at, verdict, summary FROM dbo.native_job_run ORDER BY id DESC;
```

**Settings the jobs read.** These now come through the bridge (r147 export list): `APS_DAILY_SYNC_ENABLED`, the class-support, roster, grading, Meet auto-map and attendance state keys.

- Three keys can't come through, because their names contain "REFRESH" and the bridge never sends names that look like secrets: `APS_GRADING_ROSTER_REFRESH_HOURS`, `APS_MEET_AUTOMAP_REFRESH_DAYS` and `attendanceFullRefreshCursor_v1`.
- If you changed either of the two settings from its default, add it as an Azure app setting with the same value.

**v0.29.1 changes (from the first live run):**

- **A shadow run waits for a quiet moment:** it starts only after 10 minutes with nobody using the dashboard (gives up after 6 hours; the next day's run tries again). The roster + grades run works through ~25,000 rows and made every screen wait about 28 s while it ran.
- **Rows are matched by key** (the first column, when it is a key on both sides): the report says how many rows are in both (and which columns differ), how many are only on Azure and how many only in the Sheet. Rows only on Azure are expected when Apps Script stopped at its 6-minute limit and left classrooms for its next run (Azure has no such limit).
- **Email:** `apsGmailSend_` (Code.gs's Gmail API sender, e.g. the new-student email) is recorded as "Apps Script would also: Mail (TICKETS)" — mail credentials are never copied to Azure, so before this it showed as `NOT_CONFIGURED` errors in the log.
- The job's own warnings / errors are kept in the report (`detail.jobLog`), not printed on every pass.

**Next step (after a week of MATCH):** the job writes its result on Azure (Sheets through the `spreadsheets` scope; the Apps Script copy stays the fallback). Then its Apps Script trigger is switched off.

**Tests:** `test/nativejobs.test.ts` runs the real Code.gs jobs in the Apps Script mock, then the same code on Azure with every request going over REST to the same mock services.

- **Class list:** identical.
- **Roster and grades:** the grading sheets are identical.
- **Meet auto-map:** identical.
- **Attendance:** no change detected (the attendance test data has no new Meet sessions).
