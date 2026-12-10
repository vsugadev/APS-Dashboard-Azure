# Class Teacher Availability Reminder (Tuesday–Friday): agreed plan

*Agreed 2026-12-09. Build after go-live (Fri 12/11, alongside the Tamil toggle). Off by default until an Admin test passes.*

## Decisions

| # | Decision |
|---|---|
| Days and times | Tuesday, Wednesday and Thursday at **7 PM ET** (sent between 7:00 and 7:59 PM, because the existing scheduler works by the hour). **Friday at 12 PM ET.** |
| Sender | `donotreply@avvaiyarpadasalai.org`, using the existing mail setup that teacher emails already use (Tickets / Add Student). No new email provider. |
| Recipients | Each class whose Class Teacher Availability is still **Not Set** this week, grouped by its class teacher: **one email per teacher**, listing only their unset classes. |
| Leave | **Skip** a teacher who has an approved leave covering the class date. School-leave dates are already skipped. |
| Friday | List only classes that have not started yet. |
| Unavailable | The email has a clear box: speak to the parents of your class's students and ask a parent to handle this week's class → share the lesson plan → **I'm Not Available → Parent Teacher Arranged**; if no parent can help → **Need HM Support**. |

## Reuse (no new trigger, no new API calls)

- **Status:** the class-card answers in `Teacher_Weekly_Availability`: pending (Not Set), confirmed, not_available. The week key comes from `getCurrentWeekId_`: Tue–Thu look ahead to the coming Fri–Sun classes, Friday uses the current weekend.
- **Classes and class teacher:** the data already built for the Tue–Fri Admin report (`ctaBuildReport_`). It applies the existing exclusions: Admin, HM, VP, BOD, Super Admin and support accounts, plus school leave.
- **Schedule:** new entries in the existing hourly weekly-jobs list (`WJ_JOBS_`, run on Azure's timetable). These give a once-per-day guard, retries, a log, school-leave skipping and an on/off switch.
- **Fresh check:** the status is read again just before each send, so a teacher who confirms between reminders gets no further reminders.

## Safety, logging and controls

- **Skipped and logged:** missing or invalid email, excluded role, approved leave, class already started, already reminded today.
- **Failures:** a failed send is logged and the run continues with the other teachers. Teachers never see internal error details.
- **Log:** one row per teacher per day: date and time, teacher, email, classes, status, sent / skipped / failed, reason. The Tue–Fri Admin report shows "Reminders sent today: N".
- **Controls:** an on/off switch (off by default) and an Admin-only "send a test to me".

## Tests

- Not Set → reminder sent.
- Available → no reminder.
- Not Available → no reminder.
- Three unset classes → one email listing all three.
- One class confirmed, one unset → the email lists only the unset class.
- Confirmed between reminders → no further reminders.
- Missing email → skipped and logged.
- Approved leave → skipped.
- Friday → classes already started are left out.
- Existing features unchanged: Classes tab, I'm Available / I'm Not Available, the support arrangement choice, the Tue–Fri Admin report and the other scheduled jobs. No duplicate triggers.

## Data to fix beforehand (no code)

Put each primary teacher's **email** in their class's Course Description. Without it, the reminder may go to the wrong teacher, as in the `tcs_` / Mahalakshmi case.
