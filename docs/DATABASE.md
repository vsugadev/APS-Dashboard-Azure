# Database pilot — Azure SQL Database (free offer) · Special Classes (v0.11.0)

**Why Special Classes:** its own spreadsheet (`APS_SPECIAL_CLASSES_LIVE`, `…_ENROLLMENTS`), Admin-owned, small, and no
other Code.gs module reads it — so the database can never affect attendance, exams or classes.

## Stage 2 — read copy (this release)

- **Table:** `dbo.sheet_snapshot (book, sheet, time_zone, grid NVARCHAR(MAX) JSON, row_count, synced_at)` — one row per
  sheet, plus `__titles__` (the spreadsheet's sheet list). Created by the app on start (`IF OBJECT_ID … IS NULL CREATE`).
- **Copy:** on start and every `DB_SYNC_MINUTES` (default 5) the app copies the Special Classes sheets from Google
  Sheets, reads each copy back and compares the row counts (`src/db/sync.ts`). The spreadsheet ID and sheet name come
  from the copied Code.gs code itself (`scSpreadsheetId_`, `scSheetName_`) — the same Script Property / default as Apps Script.
- **Reads:** `getSpecialClasses` / `getSpecialClassesAdmin` run the SAME copied Code.gs readers; only the grid comes from
  the database (`src/db/dbData.ts`) when every sheet's copy is ≤ 15 minutes old. Older copy, database paused or
  unreachable → Google Sheets, automatically (one log line a minute at most). The page never breaks because of the database.
- **Owner:** still Apps Script (Admins edit Special Classes there or on the Apps Script sheet). Stage 3 moves ownership.
- **Sign-in:** the web app's managed identity (Entra ID) — **no password** (`authentication: azure-active-directory-default`).
- **Logs:** `[DB] Special Classes copied to Azure SQL — … rows; reads now come from the database.` / `[DB] … FAILED: <CODE> — <fix>`.

## Set up (once, Azure Portal)

1. **Create the database with the free offer:** portal → **Azure SQL** → **+ Create** → **SQL databases / Single database**.
   When the banner **"Want to try Azure SQL Database for free?" → Apply offer** shows, click it (the free offer: serverless,
   auto-pauses when the monthly free allowance is used — choose *Auto-pause the database until next month*).
   - Resource group `rg-aps-dashboard`; database name `aps-dashboard`.
   - **Server → Create new:** name e.g. `aps-dashboard-sql`, same region as the web app;
     **Authentication: Use Microsoft Entra-only authentication**; **Set admin** = your own account.
   - **Networking:** Public endpoint; **Allow Azure services and resources to access this server = Yes**; add your client IP
     only if you want the portal Query editor from your PC (the portal offers it).
   - Review → **Create**. Check the cost line says the free offer is applied before you create.
2. **Let the app in:** database → **Query editor** → sign in with Entra (your account) → run:
   ```sql
   CREATE USER [aps-dashboard-ap] FROM EXTERNAL PROVIDER;
   ALTER ROLE db_datareader ADD MEMBER [aps-dashboard-ap];
   ALTER ROLE db_datawriter ADD MEMBER [aps-dashboard-ap];
   ALTER ROLE db_ddladmin  ADD MEMBER [aps-dashboard-ap];   -- lets the app create its table on start
   ```
   (`aps-dashboard-ap` = the web app's system-assigned managed identity name; App Service → Identity must be **On**.)
3. **App settings** (App Service → Environment variables): `SQL_SERVER` = `aps-dashboard-sql.database.windows.net`,
   `SQL_DATABASE` = `aps-dashboard` → Apply → Restart.
4. **Log stream:** `[DB] Special Classes copied to Azure SQL — APS_SPECIAL_CLASSES_LIVE N rows, …`.

## Tests

`test/db.test.ts` (grid round trip with dates; sync + row-count check; DB-backed reads: fresh → database, stale /
failing / other sheets → Sheets; SQL client: managed identity, encrypted, parameterised only, idempotent create; error
explanations) and `test/classes.parity.test.ts` (Special Classes through the database copy = Code.gs for Admin and a
student; Sheets not read after the copy). `npm test` 55/55, `npm run e2e` 10/10.
**Not executed here:** the SQL statements against a real Azure SQL Database (no database in this test environment) —
the start-up log line proves them on the first deploy.

## Stage 3 — the database OWNS Special Classes (v0.13.0, Apps Script r134)

**What changes when switched on.** The programs sheet (`APS_SPECIAL_CLASSES_LIVE`) and the audit sheet
(`APS_SPECIAL_CLASSES_AUDIT`) live in Azure SQL table `dbo.owned_sheet` and nowhere else. Both dashboards read and save
them there, so they always show the same records. Enrollments stay a read copy, as in the pilot.

| | Before (default) | `SC_OWNER=azure` + `SPECIAL_CLASSES_OWNER=azure` |
|---|---|---|
| Azure reads programs | Read copy (≤ 15 min old) | `dbo.owned_sheet` (always current) |
| Azure + Add / Edit / Activate | Forwarded to Apps Script (write-through) | Run **on Azure** against the database |
| Apps Script reads programs | Google Sheet | Azure, through the reverse bridge (60 s cache) |
| Apps Script + Add / Edit / Activate | Writes the Sheet | Saved by Azure through the reverse bridge |
| Google Sheet | The owner | Untouched; the last copy before the switch |

**How a save runs on Azure.** The copied Code.gs functions `saveSpecialClass` / `setSpecialClassActive` run on Azure
themselves: same validation, Admin and read-only checks, `SC-YYYY-NNN` numbering, and audit rows with the person's
e-mail. They run against a writable in-memory copy of the two sheets (`src/gas/runtime.ts`: `SnapWorkbook` writable plus
`dirtySheets()`). `src/db/scOwner.ts` then stores each changed sheet with an **optimistic version check**:
`UPDATE … WHERE version = @v`, or `INSERT … WHERE NOT EXISTS` for a new sheet. Saves run one at a time in each process.
If another instance saved first, the version check fails and the Admin sees "Someone else changed Special Classes at the
same moment — please reload and save again." Nothing is ever written to Google.

**Table** (created on start when the owner is `azure`):
`dbo.owned_sheet(book, sheet, time_zone, grid NVARCHAR(MAX), row_count, version, updated_at, updated_by)`, with primary
key `(book, sheet)`. Cells are stored as grid JSON, the same format as the read copy: dates are stored as `{"$d": iso}`.

**Import.** On the first start with `SC_OWNER=azure`, Azure copies the programs and audit sheets from Google into
`dbo.owned_sheet` once. The log shows `[DB] Special Classes imported into Azure SQL and now OWNED there …`. On later
starts it shows `[DB] Special Classes are OWNED by Azure SQL … v<N>`. Saves and owned reads are refused until the import
has worked. A database problem is never answered with Google data for an owned sheet, because that data would be stale.
Instead Special Classes show "not available".

**Reverse bridge** (`src/api/bridge.ts`, `POST /api/bridge`). Apps Script → Azure, using the same secret as the forward
bridge. The signed text is `"gas." + ts + "." + nonce + "." + p`, so a request in one direction can never be replayed
in the other.

- Each request is accepted only within 5 minutes of `ts`, and each nonce works only once.
- Actions:
  - `scGrid`: returns the programs sheet.
  - `call`: runs `saveSpecialClass` or `setSpecialClassActive` only, for the given e-mail. **Azure works out the role
    itself** with the same rules as its sign-in.
- Refusal codes:
  - `NOT_OWNER`: Azure is not the owner.
  - `BAD_SIGNATURE`, `EXPIRED` or `REPLAY`: the request failed the security checks.
  - `NOT_READY`: the import has not finished yet.

**Apps Script side** (`AzureBridge.gs` r134, Code.gs hooks behind `typeof … === 'function'` guards):

- `scRecords_` → `scAzureOwnedRecords_`, parsed with the same `scParseRow_`.
- `saveSpecialClass` / `setSpecialClassActive` → `scAzureOwnedSave_`. The local Admin and read-only checks still run
  first.
- Loop guard: a save that arrived **from** Azure (session `via: 'azure'`) is refused with "owner settings disagree" and is
  never sent back to Azure.
- The Special Classes **settings** (Script Properties) are unchanged and still saved by Apps Script. The settings audit row
  still goes to the Sheet.

### Switch on (do both together, and make no Special Classes edits in between)

1. Azure App settings: `SC_OWNER` = `azure` → Apply → Restart. Log: `imported into Azure SQL and now OWNED there`.
2. Apps Script → Project Settings → Script Properties:
   - `AZURE_DASHBOARD_URL` = `https://aps-dashboard-ap.azurewebsites.net` (no trailing slash).
   - `SPECIAL_CLASSES_OWNER` = `azure`.
   - Then Deploy → Manage deployments → edit → **New version** (needed once, for r134).
3. Check: open Special Classes in both dashboards and confirm they show the same list. Edit one program in the Apps
   Script dashboard. Azure's log then shows `[SC owner] saveSpecialClass by … stored in Azure SQL`, and the change
   appears in Azure.

### Switch back (roll back)

1. Apps Script editor: run `ONE_TIME_scCopyAzureToSheet`. It copies Azure's programs into the Sheet.
2. Delete Script Property `SPECIAL_CLASSES_OWNER`.
3. Set Azure `SC_OWNER` to empty (or delete it) → Restart.

Audit rows made while Azure owned the programs stay in `dbo.owned_sheet`. Read them in the portal Query editor with
`SELECT grid FROM dbo.owned_sheet WHERE sheet = 'APS_SPECIAL_CLASSES_AUDIT'`.

### Tests (stage 3)

- `test/classes.parity.test.ts` "Database stage 3" runs real Code.gs in the Apps Script mock next to Azure:
  - Create, edit and deactivate give the same answers as Code.gs, and validation and read-only refusals are identical.
  - Audit rows are stored with the Admin's e-mail.
  - Google is never written.
  - Versions count up, and a lost race gives the conflict message.
  - Reverse bridge: `scGrid` and `call` work; replay, wrong secret, expired request, a forward-direction signature,
    other functions and non-APS e-mails are all refused; a non-Admin is refused by Azure's own role; `NOT_OWNER` when
    switched off.
- `test/db.test.ts` checks the owned store's version rules (memory and SQL text), and that owned reads never come from
  Google and are refused before the import.
- Apps Script `test/azurereverse.js` (8 checks) uses a fake Azure that verifies the signature:
  - Owner unset: unchanged behaviour.
  - Owner `azure`: reads and saves go to Azure, with the e-mail only and the Sheet untouched; Azure's messages pass
    through; students and BOD are refused locally.
  - Loop guard; Azure down or misconfigured shows the usual message; the secret is never logged; roll-back helper.

**Not executed here:** a real Azure SQL Database or a real Apps Script ↔ Azure call. The two log lines above prove them on
the first switch-on.


## Sessions table (v0.15.0)

`dbo.app_session` holds the Azure dashboard's sign-ins, as SHA-256 token hashes only. See `docs/PHASE3.md` step 3. To
sign everyone out of the Azure dashboard at once, run `DELETE FROM dbo.app_session;` in the Query editor and then
Restart.

## Chat table (v0.16.0)

`dbo.chat_message`: id, created_at, email, role, name, message, class_name. It is used only when `CHAT_OWNER=azure`; see
`docs/PHASE3.md` step 4. To read it: `SELECT TOP 50 created_at, name, message FROM dbo.chat_message ORDER BY id DESC;`

## Tables added in v0.17.0

- `dbo.live_props`: one row holding the copy of Apps Script's allow-listed live settings (`docs/PHASE3.md` step 6).
- `dbo.job_lease` and `dbo.job_run`: the job timetable's lease and run log (`docs/JOBS.md`). To see recent runs:
  `SELECT TOP 20 handler, started_at, finished_at, ok, summary FROM dbo.job_run ORDER BY id DESC;`

## Phase 5 step 1 (v0.18.0): whole-spreadsheet copies

`DB_COPY=main,attendance` copies every tab into `dbo.sheet_snapshot` and checks each copy. Results are counted per day in
`dbo.sheet_sync_log`. `DB_READS` switches reads to the copy. See `docs/PHASE5.md`.

## Phase 5 step 2 (v0.27.0): tables OWNED by Azure SQL, the Google Sheet kept as the live backup

`TABLES_OWNER` (app setting, and the Apps Script Script Property with the same name) = `all` or a list of `userRoles`,
`userCountry`, `availability`, `meetLinks`. Code: `src/db/tablesOwner.ts`, `src/db/tablesSave.ts`; Apps Script: `AzureBridge.gs` r145.

| | Before (default) | `TABLES_OWNER` set |
|---|---|---|
| Save on Azure | Forwarded to Apps Script (1–3 s), saver then reads Google for a few minutes | The Code.gs function runs on Azure; stored in `dbo.owned_sheet` (books `main` / `attendance`) with a version check |
| Google Sheet | The owner | **Mirror**: Azure sends the changed rows (forward action `mirror`); whole sheet after a delete |
| Save on Apps Script dashboard | Writes the Sheet | Sent to Azure (reverse `call`); Azure away → written in the Sheet, adopted later |
| Change made in the Sheet (job, manual) | — | Found by `mirrorStatus` (fingerprint changed) → `mirrorRead` → adopted, or merged by key when Azure changed too |
| Reads on Azure | Read copy / Google | From Azure SQL (memory, refreshed every 10 s across instances) |

**Rules that keep it safe:**

- Only the table's own sheets are writable in the copied runtime. A save that would change anything else is refused and passed to Apps Script.
- The optimistic version check means another instance's save makes this one run again on the new data (up to 3 times).
- A mirror carries the fingerprint of the Sheet it expects. Apps Script refuses it (`outsideChange`) when the Sheet changed outside Azure, so nothing is overwritten.
- Merge: key columns (Email; Week ID + Course ID; Course ID). The newer "Updated At" wins. Audit logs keep every row.
- Database not ready / down → `TABLES_NOT_READY` → passed to Apps Script as before.

**Import:** on the first start, each table's sheets are copied from Google once (`updatedBy = 'import'`).

**Roll back:** delete `TABLES_OWNER` on both sides. The Sheet is already current; check that the log shows no pending mirror.

**Tests:**

- `test/tables.test.ts` (8): helpers, import, delta / full mirror, Apps Script down, conflicts, adopt / merge, realtime entries.
- `test/classes.parity.test.ts` "v0.27.0 tables": the real Code.gs saves give the same answers and the same resulting sheets on Azure as in Apps Script. It also checks that Google is untouched, that the mirrored Sheet equals Azure SQL, and the fallback and reverse bridge.
- Apps Script `test/azuretables.js` (7): mirror / status / read, hooks, Azure down, loop guard, realtime map.

### Phase 5 step 2b (v0.28.0, Apps Script r146): three more owned tables

`hmVp` (Dashboard_HM_VP_Access + Dashboard_HM_VP_Audit; key Email; saveHmVpAssignment, setHmVpAssignmentStatus,
addDefaultHmVpAssignments), `accessControl` (Dashboard_Access_Control + Access_Control_Audit; key Role + Tab_Key;
saveAccessControl), `ctaSelection` (Teacher_Availability_Selection; key Week ID + Teacher Email; submitClassTeacherAvailability).

- Azure's own readers follow at once: `readHmVpAssignments` (sign-in role and class groups) and `readAccessOverrides` (tab switches, was a 60-second cache) are answered from Azure SQL.
- `saveAccessControl` builds its answer again after the save, because the copied `getAccessControl` reads the switches from the data source.
- Tests: `test/classes.parity.test.ts` "v0.28.0 tables" (same answers and sheets as Code.gs; the readers update at once); Apps Script `test/azuretables.js` (8).

## Attendance in Azure SQL (v0.40.0) — step 1 of "Attendance owned by Azure SQL"

Every attendance week sheet (`AWKnnATT`, Week 1 from 2026-09-11) is imported into Azure SQL and checked, week by week.

| Table | One row per | Columns |
| --- | --- | --- |
| `dbo.attendance_record` | class, date, person, role (the Code.gs key) | `rec_key`, `week_sheet`, `course_id`, `att_date`, `email`, `role`, `cells` (the sheet row as JSON), `row_hash`, `updated_at` |
| `dbo.attendance_week_check` | week sheet | `checked_at`, `status` (MATCH / MISMATCH / NO_SHEET / ERROR), `detail` (counts and a sample, JSON) |

- **When:** every `ATT_SQL_MINUTES` (default 15; 0 = off), first run 2 minutes after a start. Needs Azure SQL and `ATTENDANCE_SPREADSHEET_ID`.
  An Admin can start a run with **Check now**.
- **How:** the Google sheet is still the source of truth (Apps Script writes it). Each run reads every week sheet, writes only the
  differences to SQL in one transaction per week, reads SQL back and records the result. A week sheet that disappeared is reported
  (NO_SHEET) and kept in SQL. Nothing is written to Google.
- **Where to look:** Dashboard → Attendance → under the sync status and diagnostics, **Attendance in Azure SQL** (Admin / Super Admin only):
  "all N weeks match", rows in SQL, last check, and a week-by-week table. Log lines start with `[AttendanceSQL]`.
- **Gate for step 2:** every week matches for 7 days.
- **SQL check by hand:** `SELECT week_sheet, COUNT(*) FROM dbo.attendance_record GROUP BY week_sheet ORDER BY week_sheet;` and
  `SELECT week_sheet, status, checked_at FROM dbo.attendance_week_check ORDER BY week_sheet;`

### Step 2 (v0.40.1): the Azure attendance sync checked against Apps Script

- Switch on: app settings `NATIVE_SHADOW` and `AZURE_TIMED_JOBS` both include `apsDailyAttendanceSync` (keep the names already there).
- About a minute after Apps Script's daily attendance sync (when nobody has used the dashboard for 10 minutes), Azure runs the same Code.gs
  sync in memory and compares each week sheet with what Apps Script wrote, row by row (class, date, e-mail, role). "Last Updated" is ignored.
  Nothing is written to Google or Classroom; the result is a row in `dbo.native_job_run` (verdict MATCH / DIFFERENT / FAILED / SKIPPED).
- Dashboard → Attendance → **Azure attendance sync (shadow)**: "x of the last 7 run(s) match · n in a row". **Gate for step 3: 7 in a row**
  (together with step 1: every week matches in SQL for 7 days).
- By hand: `SELECT TOP 14 run_at, verdict, LEFT(summary, 300) FROM dbo.native_job_run WHERE job = 'apsDailyAttendanceSync' ORDER BY id DESC;`

### Step 3 (v0.41.0, Apps Script r156): Azure SQL OWNS attendance

- **Switch on (both places, then restart Azure):** Azure app setting `TABLES_OWNER` and Apps Script Script Property `TABLES_OWNER` both
  add `attendance` — e.g. `all,tickets,leave,schoolLeave,settings,attendance`. By name only (`all` does not include it).
- **What Azure SQL then owns (dbo.owned_sheet):** every week sheet `AWKnnATT` (new weeks join automatically), `Attendance_Summary`,
  `Attendance_Audit_Log`, `Course_Meet_Link_Detected`. They are imported from Google once, then Azure SQL is the master and every change is
  mirrored to the Google Sheet (backup).
- **The sync runs on Azure:** at the `apsDailyAttendanceSync` slot (AZURE_TIMED_JOBS), on **Sync Attendance Now** in the Azure dashboard, and
  when Apps Script's own triggers ask (they forward to Azure; if Azure cannot be reached they run in Apps Script and Azure merges the result).
  The sync status (last summary, diagnostics, finalized dates) is sent to Apps Script with the mirror.
- **Overrides** (single and bulk) are saved on Azure. The attendance screens read the owned grids (Azure SQL).
- **Still in Apps Script:** a leave marked "Excused" (Apply Leave) — the next check merges it into Azure SQL.
- **Switch off:** remove `attendance` from both `TABLES_OWNER` values — Apps Script owns the Sheet again (it already has every change).
- **Check:** Dashboard → Attendance → **Attendance owner: Azure SQL**, last sync on Azure, sheets waiting for the Google Sheet. Log lines
  `[Attendance]` and `[Tables]`.

