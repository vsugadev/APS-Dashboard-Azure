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

## On-Call link (v0.64.0) — Temp Teacher → availability + Class Coverage Tracking
When an On-Call (temporary) teacher is assigned (Classes ▸ Temp Teacher, Scheduled / Active) and the dates cover this week's class date:
- **Class Teacher Availability** becomes **Not Available → 🟣 On-Call Assigned** — except when the Primary Teacher answered **Available** (kept; an on-call teacher can be extra help).
- **🧾 Class Coverage Tracking** records how EVERY Not Available class this week is handled: On-Call Assigned → **On-Call Teacher Assigned** ("Auto · On-call teacher {name} (APS…) assigned {dates} (Temp Teacher)"); Parent Teacher Arranged → **Parent Volunteer Assigned**; Sub-Teacher Arranged → **Substitute Assigned**; Need HM Support / no arrangement → **Pending Coverage**. A record written by a person is never changed; only "Auto · …" records follow the class (cleared when the teacher becomes Available).
- **Cancelled / ended assignment:** only the link's own availability change is undone (back to the earlier answer); a change a person made afterwards is kept.
- **Weekly Availability:** a covered class counts like approved leave (no reminders, not in the Text Follow-up list, not counted in participation).
- **No new e-mail.** Temp Teacher already e-mails everyone; the "Not Available" VP/HM e-mail is not sent for these automatic saves.
- **How:** every 5 min (`APS_ONCALL_LINK_MINUTES`) and 3 s after a Temp Teacher / availability save on Azure, through the existing `setTeacherAvailabilityStatus` / `saveClassCoverage` (same checks, audit, history) — as the person who made the assignment when Admin / HM / VP, otherwise as `APS_ONCALL_LINK_ACTOR` (an Admin; default the first `ADMIN_EMAILS`). Log lines `[OnCall] …`; the earlier answer is kept in `dbo.wa_event` (`ONCALL_AUTO` / `ONCALL_UNDO`). `APS_ONCALL_LINK=off` switches it off.
- **Who sees it:** everyone already sees the "On-Call Teacher Assigned" note on the class card (students too); Admin / HM / VP see 🟣 On-Call Assigned and the coverage record (HM / VP their Nilai).

## Availability Text Follow-up (v0.63.0, Administration ▾)
A tab for following up by text message, sent BY HAND through Google Voice. The Dashboard itself never sends a text; it keeps the list and the record.
- **List:** teachers still Waiting for confirmation / Needs Follow-up this week (same rules as the banner), with the classes not yet answered.
- **Two tabs:** 🇺🇸🇨🇦 **USA / Canada** (a +1 number) and 🌍 **Rest of world** (other numbers, or no number). Google Voice usually can't text outside the US and Canada, so the Rest of world tab says to call / message another way and record it with Skip → "Contacted another way".
- **Number:** taken from the class section in Google Classroom ("Teacher: Name📞[+1…]" or "ஆசிரியர்: …📞: […]"); "TBD" or none → no number. The HM number in the same section is never used.
- **Message** (editable before copying): `Vanakkam {Teacher name}!` / `Please confirm your class availability for this week ({Dec 17–19}) for {classes}.` / `Login to APS Dashboard https://www.namaps.org/dashboard.` / `Thank you for all you do for our students!` The link is `APS_AVAILABILITY_TEXT_URL`.
- **Buttons:** Copy number (or Copy e-mail), Copy message, Reset text, **Mark as sent** (USA / Canada), **Skip…** with a fixed reason, **Undo**. Success messages only after the server saves (English / Tamil); one click = one request.
- **Audit log** (`dbo.wa_event`, events `TEXT_SENT` / `TEXT_SKIPPED` / `TEXT_UNDONE`, reminder type `GOOGLE_VOICE`): when, teacher, who (e-mail + role), the number and the exact text sent, or the skip reason. Undo adds a row; nothing is deleted. Refusals are recorded as `DENIED`.
- **Who (server-side, every call):** Admin / Super Admin — every teacher, can record. Head Master / Vice Principal — the teachers of their Nilai (HM & VP Access), can record. BOD — every teacher, view and copy only. Everyone else is refused.
- **Endpoints:** `weeklyConfirmTextAccess`, `weeklyConfirmTextList`, `weeklyConfirmTextRecord` (shim allow-list `weeklyConfirm*`). Script `public/aps-avail-text.js`; menu item Administration ▾ → Availability Text Follow-up (`tabAvailText`).
- **Settings:** on with Weekly Availability; `APS_AVAILABILITY_TEXT=off` hides it; `APS_AVAILABILITY_TEXT_URL` (default `https://www.namaps.org/dashboard`).

## Speed (v0.62.0)
- The banner check (`weeklyConfirmStatus`) took 5–8 s in the 12/16 log. Now: students get their answer at once (no week plan built); the plan loads in one run (was two); banners opened within 20 s share one check; a plan up to 10 min old is answered at once and rebuilt in the background; a class-card availability save refreshes it at once. Nothing else changes.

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

## v0.66.0 — 💬 WhatsApp reminder (Azure only)
Administration ▾ 📱 Availability Text Follow-up ▸ **💬 WhatsApp**. The SERVER sends an approved Meta WhatsApp template from the school's
WhatsApp Business number to the WhatsApp number each teacher gave in 👤 My Contact Information — **only teachers who chose WhatsApp Opt In**.
Numbers are shown masked (+1 ••• 1234). Admin / Super Admin / HM / VP (their Nilai) can send; BOD views. One reminder per teacher per 12 hours.
Every send / failure is in the Audit log (WHATSAPP_SENT / WHATSAPP_FAILED, masked number, template, Meta message id).

Azure app settings:
| Setting | Value |
|---|---|
| `APS_WHATSAPP_ACCESS_TOKEN` (also read as `aps_whatsapp_access_token`) | Meta permanent (System User) token — Key Vault reference recommended. Kept in server memory only; never sent to a browser or logged |
| `APS_WHATSAPP_PHONE_NUMBER_ID` | WhatsApp Manager → Phone numbers → **Phone number ID** (not the business / app id) |
| `APS_WHATSAPP_TEMPLATE` | approved template name, e.g. `aps_weekly_availability` |
| `APS_WHATSAPP_TEMPLATE_LANG` | optional, default `en_US` |
| `APS_WHATSAPP_TEST_TO` | optional: `+1…` — EVERY message goes only to this number (test first, then remove) |

Template to submit in WhatsApp Manager (category **Utility**, language English (US)), body with 3 variables:
```
Vanakkam {{1}}! Please confirm your class availability for this week ({{2}}) for {{3}}. Login to APS Dashboard https://www.namaps.org/dashboard. Thank you for all you do for our students!
```
{{1}} teacher name · {{2}} week (Dec 17–19) · {{3}} classes not yet answered (NILAI 3 - CC (Fri 7:30 PM ET)).

## v0.67.0 — scheduled reminders and ✅ / ❌ answers on WhatsApp (Azure only)
**Scheduled reminders** — `APS_WHATSAPP_AUTO` = `THU 11:00` (Eastern Time; several: `THU 11:00, FRI 15:00`). At each slot the server sends the
reminder to every teacher who has not answered and chose WhatsApp Opt In (same rules: once per 12 h, test mode). Each slot runs once a week
(claimed in the audit as WHATSAPP_AUTO_RUN; up to an hour late after a restart). Log: `[WhatsApp] scheduled reminder WK-… THU 11:00: N sent …`.

**Reply buttons** — the template gets two Quick reply buttons; the teacher's tap is saved like their own click on the Dashboard
(Available → confirmed; Not available → Need HM Support, so the HM / VP e-mail and the On-Call link run as usual), and WhatsApp replies
"Recorded …" (free — inside the 24 h after the teacher's tap). Each button carries a signed code for that teacher and week; the tap must come
from the teacher's own WhatsApp number (My Contact Information) or the test number.

Template (category **Utility**, English), body as before, plus **Buttons → Quick reply**, in this order:
1. `✅ Available`
2. `❌ Not available`

Azure settings:
| Setting | Value |
|---|---|
| `APS_WHATSAPP_TEMPLATE` | the new template name (e.g. `aps_weekly_availability_v4`) |
| `APS_WHATSAPP_TEMPLATE_BUTTONS` | `on` — only when the template HAS the two buttons |
| `APS_WHATSAPP_VERIFY_TOKEN` | any long random text you choose (typed again in Meta) |
| `APS_WHATSAPP_APP_SECRET` | Meta app → App settings → Basic → **App secret** (Key Vault recommended) |
| `APS_WHATSAPP_AUTO` | `THU 11:00` (empty = no schedule) |

Meta app → WhatsApp → Configuration → **Webhook**: Callback URL `https://aps-dashboard-ap.azurewebsites.net/webhooks/whatsapp`, Verify token =
`APS_WHATSAPP_VERIFY_TOKEN` → Verify and save → Webhook fields → **messages** → Subscribe. Every call is checked with the app secret
(X-Hub-Signature-256); an unsigned call gets 401.

**APS schedule (v0.67.1):** `APS_WHATSAPP_AUTO` = `TUE 18:00, WED 18:00, THU 11:00` — teachers whose availability is still Not Set (and chose WhatsApp Opt In); a teacher gets at most one reminder in 12 hours.
