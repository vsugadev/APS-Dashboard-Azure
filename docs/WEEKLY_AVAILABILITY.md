# Weekly Availability Participation & Confirmation (Azure v0.59.0)

**Azure only.** The Apps Script dashboard (Code.gs / Dashboard.html) is unchanged. The feature is off until `APS_AVAILABILITY_PARTICIPATION=on`.

It builds on the **existing** Class Teacher Availability. The answers are still the class card's 📅 *Class Teacher Availability*, saved by the existing `setTeacherAvailabilityStatus` in Teacher_Weekly_Availability (Azure SQL, mirrored to the Sheet). The new parts are:

- a weekly record per teacher;
- the one-click banner;
- the participation view;
- the friendly e-mails.

## Who is expected each week

The rules are the same as the Class Teacher Availability report and the r166 reminder, using the copied Code.gs readers:

| | Rule |
|---|---|
| Week | `getCurrentWeekId_`: **WK-<Friday>**. Fri, Sat and Sun belong to that Friday. Mon–Thu move forward to the coming Friday. All times are America/New_York. One function: `src/participation/time.ts`. |
| Classes | ACTIVE Google Classrooms of the academic year (`ctaAyMatch_`), minus classes on an APS school leave that week (`apsLeaveSkip_`). |
| Teacher | The class teacher of `ctaBuildReport_`: the Course Description PRIMARY_TEACHER, otherwise the first eligible Classroom teacher. |
| Leave | An APPROVED Apply-Leave covering the class date means that class is not expected. If every class is covered, the status is **On approved leave**, and it is not counted. |

## Statuses (volunteer-friendly words)

| Code | Shown as | Counts as on time |
|---|---|---|
| PENDING | Waiting for confirmation | (week not finished) |
| CONFIRMED | Confirmed – available | yes |
| NOT_AVAILABLE | Responded – not available this week (Parent Teacher Arranged / Need HM Support) | yes (it is a response) |
| ADMIN_CONFIRMED | Confirmed by admin (reason kept) | yes |
| NEEDS_FOLLOW_UP | Needs Follow-up (deadline passed, no answer) | no |
| LATE_CONFIRMED | Confirmed after the deadline | no (thanked, not on time) |
| ON_LEAVE | On approved leave | not counted |

- **Participation rate** = on-time responses ÷ expected weeks. It is shown for the last 4 and the last 12 weeks whose deadline has passed.
- **Categories** (`APS_AVAILABILITY_PARTICIPATION_THRESHOLDS`, default `100,90,75`):
  - **Excellent:** 100%
  - **Strong:** 90–99%
  - **Could Improve:** 75–89%
  - **Friendly Follow-up Recommended:** below 75%
- The words "Compliance", "Non-compliant" and "At Risk" are never used. A test checks the page, the e-mails and the server messages for them. There is no SMS and no WhatsApp.

## Schedule (America/New_York; every time is an app setting)

| Setting | Default | What happens |
|---|---|---|
| `APS_AVAILABILITY_REMINDER_1_DAY` | `TUE 19:00` | The check-in opens. The banner appears and the first e-mail goes to every teacher still waiting. |
| `APS_AVAILABILITY_REMINDER_2_DAY` | `THU 19:00` | Friendly reminder (only to teachers still waiting). |
| `APS_AVAILABILITY_FINAL_REMINDER_DAY` | `FRI 12:00` | Final friendly reminder. |
| `APS_AVAILABILITY_DEADLINE` | `FRI 17:00` | Waiting becomes **Needs Follow-up**. One notice goes to each HM / VP (only their Nilai, from HM & VP Access, plus `HEADMASTER_EMAILS` for every class). One summary goes to `APS_AVAILABILITY_ADMIN_EMAILS`. |
| `APS_AVAILABILITY_SEND_WINDOW_HOURS` | `3` | An e-mail is sent only within this many hours after its time. There is no catch-up later. |

- The scheduler runs every 5 minutes on each instance, and it is safe to run again.
- Every e-mail has a one-time key in Azure SQL: `dbo.wa_event.dedupe`, unique. Two instances or a restart never send twice.
- A failed e-mail drops its key, so the next run tries again.
- Reminders stop as soon as the teacher responds.

**Only one reminder system.** Azure sends nothing while the Apps Script reminder (Script Property `APS_AVAIL_REMINDER_ENABLED`) is still `true`. The log says `[WeeklyConfirm] reminder e-mails NOT sent: the Apps Script reminder is still on …` once a day.

## Who sees what (checked on the server on every call)

| Role | Banner / My Weeks | Participation overview | Send Friendly Reminder | Confirm for teacher (reason) | History Log |
|---|---|---|---|---|---|
| Teacher (class teacher that week) | own | — | — | — | — |
| Head Master in `HEADMASTER_EMAILS` | own, if a class teacher | every class | yes | — | — |
| HM / VP in HM & VP Access | own, if a class teacher | **their Nilai only** | their teachers only | — | — |
| Admin / Super Admin | own, if a class teacher | every class | yes | yes | yes |
| BOD, Student | — | refused | refused | refused | refused |

- The role, e-mail and scope come from the session only.
- The one-click confirm saves only the signed-in person's own open classes, through `setTeacherAvailabilityStatus` (same checks as the class card).
- Double clicks are refused.

## Endpoints (`weeklyConfirm*`, shim allow-list `window.apsWeeklyConfirm`)

| Endpoint | Purpose |
|---|---|
| `weeklyConfirmStatus` | Banner state |
| `weeklyConfirmConfirm` | One-click confirm |
| `weeklyConfirmMine` | The teacher card: 12 weeks + rates |
| `weeklyConfirmOverview(filters)` | Filters: week, teacher, APS e-mail / ID, Nilai, section, class, HM, VP, status, response date. Returns the summary, the previous week, rows and the follow-up list. |
| `weeklyConfirmTeacher(email)` | One teacher's history |
| `weeklyConfirmRemind(emails)` | Once per teacher per 12 h |
| `weeklyConfirmAdminConfirm(email, reason)` | Reason of at least 5 characters |
| `weeklyConfirmAudit(filter)` | The History Log |

## Records (Azure SQL, created on first use)

- `dbo.wa_week`: one row per teacher + week. It holds the status, when / by whom / how it was confirmed, the reason, the reminder stage, the last reminder and the follow-up date.
- `dbo.wa_event`: append-only history. Events:
  - STATUS changes
  - CONFIRM
  - ADMIN_CONFIRM
  - REMINDER (OPEN / FRIENDLY / FINAL / MANUAL)
  - HMVP_NOTICE
  - ADMIN_SUMMARY
  - BACKFILL
  - DENIED
  - Failed attempts (result FAILED with the error)

**On the first start**, the last 12 weeks are rebuilt once from the class answers. A week with no class answers at all (no school, or before the term) is skipped, so nobody is marked for a week the school did not run.

## Switch on

1. Push Azure. Check `/healthz` shows 0.59.0.
2. App settings:
   - `APS_AVAILABILITY_PARTICIPATION=on`
   - `APS_AVAILABILITY_ADMIN_EMAILS=<office addresses>`
   - Keep `APS_AVAILABILITY_REMINDER_ENABLED` off for the first Admin look.
3. Apps Script → Project Settings → Script Properties: set `APS_AVAIL_REMINDER_ENABLED` to `false` (the r166 reminder).
4. Set `APS_AVAILABILITY_REMINDER_ENABLED=on`. `AZURE_MAIL=on` must already be set. The start-up log shows `[WeeklyConfirm] Weekly Availability on — e-mails ON (TUE 19:00 / THU 19:00 / FRI 12:00, deadline FRI 17:00 ET …)`.
5. After Tue 7 PM ET, the log shows `[WeeklyConfirm] OPEN e-mail for WK-…: N sent.`

**Switch off:** `APS_AVAILABILITY_REMINDER_ENABLED=off` stops the e-mails only. `APS_AVAILABILITY_PARTICIPATION=off` removes the tab and the banner. The records stay.

## "Not Available" e-mail to the class's VP / HM (v0.61.0)

When a class is marked **Not Available to Take Classes** (class card → 📅 Class Teacher Availability → I'm Not Available), Azure sends one e-mail **after the save succeeds**. The save itself is unchanged, and a mail problem never stops it.

| | |
|---|---|
| **To** | The VP / HM named on that class (Course Description / Classroom), plus the active people in 🎖️ Head Master & Vice Principal Access whose Nilai covers the class (or ALL). The person who pressed the button is left out. |
| **CC / Reply-To** | The class teacher |
| **Need HM Support** (or no arrangement) | Subject "Action needed: arrange an alternative teacher · <class> · <date>", with the "How to arrange" steps (Temporary Class Coverage, record Sub-Teacher Arranged / On-Call Assigned, Class Coverage Tracking) |
| **Parent Teacher Arranged** (or another arrangement) | Subject "For your information: teacher not available, <arrangement> · <class> · <date>" |
| **Details** | Class, class date & time (ET), week, class teacher (name, APS e-mail, phone), arrangement, who marked it and when, number of students, the Google Classroom contacts line, Classroom link, dashboard button |
| **How often** | Once per class + week + arrangement. Pressing again does not resend; changing the arrangement sends again. Kept in `dbo.wa_event` (`NA_NOTICE`) when Weekly Availability is on. A failed e-mail is tried again on the next save. |
| **Setting** | `APS_AVAILABILITY_NA_EMAIL`: on by default, `off` stops it. Needs `AZURE_MAIL=on`. |

The e-mail goes only from saves made on the Azure dashboard. A save made on the Apps Script dashboard sends nothing (Apps Script is unchanged).
