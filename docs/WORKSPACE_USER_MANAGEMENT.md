# Google Workspace User Management (Azure only, v0.58.0)

A **🛡️ Google Workspace** tab in the Azure APS Dashboard for APS administrators. The Apps Script dashboard (Code.gs / Dashboard.html) is not changed and has no copy of this feature.

## Who can use it (checked on the server on every call)

| Role | Access |
|---|---|
| Super Admin | Everything: list, details, Sync, reminders, Suspend / Restore, CSV export, Audit Log |
| Admin | Same as Super Admin. Suspend / Restore can be turned off for Admins with `WORKSPACE_ADMIN_SUSPEND=off` |
| BOD | Nothing by default. With `WORKSPACE_BOD_VIEW=on`: read-only (list, details with masked personal e-mail, Audit Log); no Sync, export, reminders or Suspend |
| Head Master / VP, Teacher, Student, others | No tab. Every call is refused, and refused actions are written to the Audit Log as DENIED |

The role comes from the signed-in session only. A role, e-mail, hidden button or parameter sent by the browser is never trusted.

## What it does

- **List.** Every Google account in the APS domains (`WORKSPACE_DOMAINS`, default `APS_ALLOWED_DOMAINS`). It shows name, APS e-mail, APS ID, APS record, status, last sign-in, created date, org unit and issues. Search, filters, sort and pages (50) all run on the server.
- **APS record.** The match uses the Dashboard's own data:
  - the Super Admin / Admin / Head Master / BOD lists;
  - Admin Control → HM & VP Access (active rows);
  - Google Classroom teachers, roster teachers and class-support members;
  - Classroom students.
- **Status (lifecycle):**
  - **Suspended:** suspended in Google.
  - **New:** created within `WORKSPACE_NEW_DAYS` (14) days and never signed in.
  - **Inactive:** no sign-in for `WORKSPACE_INACTIVE_DAYS` (30) days, or never.
  - **Active:** everyone else.
- **Issues (Needs attention):**
  - No APS record.
  - Suspended in Google but still active in APS.
  - Never signed in.
  - Not signed in recently.
  - No Google recovery e-mail.
  - Google Workspace admin (shown for information).
- **Summary cards and alerts.** Each card is a quick filter. A separate list shows APS members who have **no** Google account in the APS domains (from the class rosters and staff lists).
- **Sync.** The Google user list is read once and saved in Azure SQL (`dbo.workspace_snapshot`). It is read again when older than `WORKSPACE_SYNC_MINUTES` (360), or with **Sync now** (at most once every 2 minutes). Clicking around the page uses the saved copy, not Google.
- **Reminder e-mail** (single or bulk, at most `WORKSPACE_BULK_MAX` = 25 at a time, 100 per admin per hour):
  - **Who gets one:** only accounts that never signed in or have not signed in for 30+ days. Not suspended accounts, not people on `WORKSPACE_EXCLUDE`, and once per person per `WORKSPACE_REMINDER_COOLDOWN_DAYS` (30).
  - **Where it goes:** to the personal e-mail. For students the family e-mail in Zoho CRM Student Contacts is used first; otherwise the Google recovery e-mail. The address found is kept 7 days.
  - **What it says:** it asks the person to sign in. It never contains a password. It names the support address (`SUPPORT_EMAIL`).
  - **How it is sent:** a preview shows who will and will not get one, and why. The send must match the previewed count. Mail goes From donotreply@ (`AZURE_MAIL`).
- **Suspend / Restore** (single or bulk, at most 25):
  - A reason is required.
  - Refused: your own account, Google Workspace admins, APS Admin / Super Admin, the account the Dashboard runs as (`GOOGLE_IMPERSONATE_USER`), and `WORKSPACE_EXCLUDE`.
  - Accounts still active in APS need an extra tick.
  - If one account is refused, nothing is changed.
- **No Delete, no passwords, no rename.** A link opens the Google Admin console for those.
- **Export CSV.** The filtered list (Admin / Super Admin). Cells that start with `= + - @` are escaped. The export is audited.
- **Audit Log** (`dbo.workspace_audit`, append-only):
  - **Actions recorded:** SYNC, VIEW_USER, REMINDER, SUSPEND, RESTORE, EXPORT, DENIED.
  - **Fields:** time, admin, role, account, org unit, before → after status, reason, result, error, source and a correlation ID for each bulk action.
  - Filter by action, admin, account and dates.
- **UI rules.** Success messages appear only after the server succeeds, in English or Tamil (the Dashboard's `apsSuccess_`). Every button is protected against double submit. The page writes text only (no HTML from the server).

## v0.58.1 (2026-12-15) — after the first Admin test

- **Zoho Student Contacts in bulk.** The module is read once per sync period (about one call per 200 students), in the background. The page never waits more than 8 s for it. A student in Zoho but in no active Google Classroom class is now **Zoho Student**, not "No APS record". Their family e-mail from the same read is used for sign-in reminders, so no extra Zoho call is needed. A Zoho record alone does not count as "active in APS" (no Suspend tick, not flagged "suspended but active"), because it can be a past student.
- **Full Google Classroom name** under the APS record, e.g. `MAZHALAI - CB | FRI 7:30 - 9:00 PM EST | AY26-27`.
- **Select all:**
  - A header tick box selects the page; **Select all N matching** selects every account for the current filters (`workspaceSelect`, server-side).
  - Reminders and Suspend / Restore then run in batches of `WORKSPACE_BULK_MAX`, with progress.
  - Bulk Suspend over 25 accounts needs the number typed to confirm. Protected / unknown accounts are **skipped and listed** (`skipProtected`); they do not stop the batch.
  - At most `WORKSPACE_REMINDER_HOURLY` (500) reminder e-mails per admin per hour.
- **"Ask them to add one"** (no recovery e-mail): an e-mail to the student's **own APS address**, copied to the family e-mail in Zoho when there is one. It explains how to add a recovery (personal) e-mail at myaccount.google.com/recovery/email. Only accounts without a recovery e-mail get it, once per 30 days, with its own cooldown that is separate from the sign-in reminder. Also on the bulk bar and in the account details.
- **Fixes:**
  - A summary card or an alert's **Show** now shows that list only: search and filters are cleared, the domain is kept, and a "Showing: …" chip has ✕.
  - An old error message is cleared after the next successful load.
  - "No accounts match" says to press Reset.

## Setup (one time)

1. **Read access.** The Dashboard's service account already has `https://www.googleapis.com/auth/admin.directory.user.readonly`.
2. **Suspend / Restore.** In the Google Admin console go to Security → Access and data control → API controls → Domain-wide delegation. Edit the APS service account's client ID and **add** this scope: `https://www.googleapis.com/auth/admin.directory.user`. Keep the existing scopes. The account in `GOOGLE_IMPERSONATE_USER` must be allowed to manage users (Super Admin or a User Management admin role). Until this is done, Suspend / Restore shows "not set up yet"; everything else works.
3. **Azure App settings:**
   - `WORKSPACE_ENABLED=on`.
   - Optional: `WORKSPACE_DOMAINS`, `WORKSPACE_INACTIVE_DAYS`, `WORKSPACE_NEW_DAYS`, `WORKSPACE_REMINDER_ENABLED`, `WORKSPACE_REMINDER_COOLDOWN_DAYS`, `WORKSPACE_SYNC_MINUTES`, `WORKSPACE_ADMIN_SUSPEND`, `WORKSPACE_BOD_VIEW`, `WORKSPACE_BULK_MAX`, `WORKSPACE_EXCLUDE`.
   - Reminder e-mails need `AZURE_MAIL` (already on).

## Code

| File | What |
|---|---|
| `src/api/endpoints/workspace.ts` | The `workspace*` calls, role checks, reminders, Suspend / Restore, export, audit |
| `src/workspace/model.ts` | APS matching, lifecycle, issues, filters, summary, protections, CSV (pure, tested) |
| `src/workspace/google.ts` | Directory API list (read-only scope) and PATCH `suspended` (write scope, asked only for Suspend / Restore) |
| `src/workspace/store.ts` | Azure SQL tables (created on first use) + memory store for tests |
| `public/aps-workspace.js` | The tab; `window.apsWorkspace` in `public/aps-gas-shim.js` allows only `workspace*` calls |
| `test/workspace.test.ts` | Roles, matching, filters, reminders, protections, audit, CSV, page script |
