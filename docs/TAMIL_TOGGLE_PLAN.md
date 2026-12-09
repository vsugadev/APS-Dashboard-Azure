# APS Dashboard (Azure) — Tamil / English language switch: plan

*Agreed 2026-12-08. No code change before go-live (Thu 12/10 8 PM ET; code freeze Tue 12/8).*

## Decision

Build the switch **after go-live**, kept off by default (new app setting `LANG_TOGGLE`, default `off`).

## Schedule

| When | Step | Who |
|---|---|---|
| Tue 12/8 – Thu 12/10 | A Tamil teacher reviews the Stage 1 word list (`docs/i18n/APS_Tamil_word_list_Stage1.xlsx`, 292 entries) | Teacher, via APS Admin |
| **Fri 12/11** | Build Stage 1: the switch and the teacher-checked word list, `LANG_TOGGLE=off` | Claude |
| **Sat 12/12 – Sun 12/13** | Test with a few Admins: switching both ways, text fits (Tamil is longer), phone layout, speed, English mode unchanged | APS Admins |
| **Week of 12/14** | Apply fixes, set `LANG_TOGGLE=on` for everyone | APS Admin |
| After that | Stage 2: every screen (about a week of building, plus review). Stage 3: server messages, error pages, Ask Suga answers in Tamil | Claude + teacher |

Scheduled reminders in this Claude session: Fri 12/11, Sat 12/12 and Mon 12/14, all at 10 AM ET.

## How it works (Stage 1)

- **Switch:** "தமிழ் | English" in the banner, next to Sign Out.
- **Remembering the choice:** each person's choice is saved in the browser. It could later also be saved on the server, so it follows them across devices.
- **Word list:** one English → Tamil list (`public/i18n/ta.json`). A small script (`public/aps-lang.js`) swaps the screen text, including text that loads later. It only adds to the page: Dashboard.html is not changed, and the same approach is used for `aps-header.js`.
- **Not translated:** names, class and level names, APSIDs, sheet data and data table rows. Stage 1 covers headings and labels only, which keeps screens fast.
- **Fonts:** Noto Sans Tamil, with Latha and Nirmala UI as fallbacks. Buttons and tabs may wrap.
- **Switching off:** with `LANG_TOGGLE=off`, the dashboard is exactly as it is today. The Apps Script backup stays in English.
- **Security:** display only. Roles and permissions stay enforced on the server and do not depend on language.

## Why not the browser's "Translate page"

- **Anyone can already use it today:** in Chrome, right-click → Translate to தமிழ். It needs no change.
- **As the official feature it falls short:**
  - The machine Tamil is often wrong for school terms (Nilai, On-Call, Tickets, Grading).
  - It also translates names, class names and the Tamil that is already on the page.
  - It can break buttons on pages that update themselves.
  - It can't be checked by a teacher or fixed by APS.
- **The embedded Google Translate widget is a different case.** It would add a third-party script that sends page text, including student data, to Google, which the dashboard's no-third-party-scripts rule does not allow.
