# Kahoot Games tab — analysis, design and plan (no code yet)

*APS Dashboard Azure · prepared 2026-12-10 · status: **proposal, waiting for decisions** (not built).*
*Mockups: `docs/kahoot/*.png` (sample data, original illustrations; the real page reuses the Dashboard's styles).*

## 1. What I checked

| Source | Finding |
|---|---|
| `APS_AssignmentLink_Nilai1.pdf` (uploaded = the Drive copy) | 1 page, **21 clickable rows, 21 links** — lessons 1–20, lesson 7 has two parts (வாகனங்கள் -1 / -2). Every link's box sits exactly on its own row, so row → link matching is reliable. All links are `kahoot.it/challenge/<PIN>?challenge-id=…` |
| Nilai 3, Nilai 8, Mazhalai, MunMazhalai PDFs (from Drive) | Same layout: 1 page; 21 / 20 / 20 / 20 links, all kahoot.it, no duplicates |
| Tamil text inside the PDFs | **Not usable as display text.** PDFs made on the Mac (Nilai 1, 8, MunMazhalai) extract as broken characters (`பாட- 2 : கா3கறி4ேதா7ட-`); Word PDFs (Nilai 3, Mazhalai) are closer but still swap letters (`பாடசாவை`). Lesson **numbers** and the "-1 / -2" parts do extract correctly |
| Sheet `KAHOOT_GAME_APS_DASHBOARD` (spreadsheet `19uXeCLw…`) | Columns `NILAI · KAHOOT_LINK (PDF file name) · GOOGLE_DRIVE_LINK`. Rows: NILAI 1–8, MUNMAZHALAI, MAZHALAI, OTHER (→ Mazhalai PDF). File name typo `APS_AssignmentLink_Niali3.pdf` is harmless (the Drive link is used) |
| Same spreadsheet, tab `KAHOOT_LINK_ALL_NILAI_ASSIGNMENT_POST` | Its instructions already tell students the Kahoot nickname format **`N1-EN-aps1001`** (Nilai + class section + APS ID) |
| Kahoot links | Each challenge-id ends with its creation time: Nilai 1 lessons 1–19, Nilai 3 and Mazhalai were created **28–29 Oct 2024**; Nilai 1 lesson 20, Nilai 8, MunMazhalai on 20 Sep 2026. PINs have different lengths (8–10 digits). I could not open kahoot.it from here, so I could not check whether the 2024 challenges are still open |
| Dashboard code | Reusable: student's class → Nilai (`courseHasStudentEmail_` + `extractNilaiFromCourseName_`), APS ID (`getAPSIdFromEmail`), tab + per-role visibility (`apsTabOk` / Access Control), Tamil Thadam (activity types + badges sheet), bundled **pdf-lib** in Apps Script (`PdfLib.gs`, reads link annotations), the copied-screen pattern Azure already uses for Tamil Thadam |

## 2. Decisions needed (my recommendation first)

1. **Kahoot name: `N1-EN-aps3123` (recommended) or `APS3123`.** The existing quiz instructions already use the class format, and teachers can tell sections apart in Kahoot reports. The prompt's `APS3123` would conflict with what students are told today.
2. **Lesson names: a reviewed sheet column (recommended).** The PDFs cannot give correct Tamil. The import pre-fills number, part and link; a teacher types / checks the Tamil title once per lesson (about 200 rows). I can pre-fill the titles from the rendered PDFs for that review.
3. **"Attempt" = Continue pressed in the Dashboard.** Kahoot does not tell the Dashboard whether a game was finished or the score. Phase 2 can import the Kahoot challenge report (Excel) to mark **completed + score** by nickname — which is why decision 1 matters.
4. **Stars:** ★ first attempt, ★★ an attempt on a second day, ★★★ on a third day (max 3; same-day replays add no star). Rewards practice on different days and cannot be farmed by clicking.
5. **Tamil Thadam points:** ★ +5, ★★ +3, ★★★ +2 (max 10 per lesson, about 210 per Nilai). New badges (editable in the badges sheet): Kahoot Starter (1 game), Kahoot Explorer (10 lessons), Star Collector (25 stars), Kahoot Champion (every lesson of the Nilai), Revision Hero (all மீள்பார்வை games).
6. **"OTHER" row:** which students fall here (special classes?) — today it maps to the Mazhalai PDF.
7. **Images:** one theme picture per lesson topic (about 30–40 themes reused across Nilai: family, garden, vehicles, review…) plus one APS fallback. Who supplies them (APS designer / approved illustration set); stored as Dashboard assets and named in a sheet column. Committed by you, not through the device bridge.
8. **Staff view:** all roles can preview any Nilai (links are not sensitive — the same PDFs are already posted to students); teachers default to their own classes' Nilai.

## 3. How it would work

```
KAHOOT_GAME_APS_DASHBOARD (Nilai → PDF in Drive)
   → Apps Script import (Admin button + daily check; re-reads a PDF only when it changed)
       pdf-lib: each link annotation → URI + rectangle → its row (top to bottom) → lesson no. + part
   → tab KAHOOT_GAME_LESSONS (one row per lesson: Nilai, order, lesson no., part, Tamil title (reviewed),
       Kahoot URL, image key, status, PDF id + modified time)          ← the cache; teachers edit titles / images here
   → Azure answers getKahootGames(token) from its sheet copy (no Google call per page view)
       student: Nilai worked out on the server from the student's own class; any nilai parameter ignored
       staff:   may pick a Nilai (role checked on the server)
   → page: cards → overlay (lesson, picture, Kahoot name, attempt info) → Continue
       → recordKahootAttempt (server checks the lesson belongs to the student's Nilai, stores date/time,
         attempt no., star) → opens the exact PDF link in a new tab (noopener)
```

- **Attempts table** `KAHOOT_ATTEMPTS`: date/time, APS ID, student email, class, Nilai, lesson key (PDF id + row), attempt no., star given. Can later be an Azure SQL owned table like the others.
- **Validation at import:** rows = links; a link outside every row, two links on one row, or a non-kahoot.it host → that lesson is "unavailable" (never guessed). Import status per Nilai on the Admin screen.
- **Messages** exactly as in the prompt (sheet unavailable, PDF unavailable, link missing, empty Nilai); no technical errors to students.
- **Tamil Thadam:** new activity types `KAHOOT_STAR1/2/3` and metrics `kahootLessons`, `kahootStars` read from `KAHOOT_ATTEMPTS` in `tdDerive_`; badges added to `TAMIL_THADAM_BADGES`.

## 4. Look and feel (see mockups)

| File | Shows |
|---|---|
| `1-student-laptop.png` | Hero with Nilai + Kahoot name, summary (lessons played, stars, Thadam points, last practice), filters (This week / மீள்பார்வை / Not played), lesson cards with picture, PRACTICE KAHOOT GAME, title, stars, "Played 2× · last 12/06" |
| `2-overlay-laptop.png`, `4-overlay-phone.png` | Overlay: picture, lesson, attempt info ("Play again on another day to earn ★3"), big Kahoot name with Copy, 3 steps, Continue ↗ |
| `3-student-phone.png`, `3b-student-phone-cards.png` | Phone: 2 cards per row, no side scroll |
| `5-staff-laptop.png` | HM / Admin: Nilai picker, class progress (stars per student per lesson, last attempt), import status per Nilai |
| `6-tamil-thadam.png` | Tamil Thadam: Kahoot badges and "+5 / +3 / +2" activity lines |

Value adds in the mockups: **⭐ This week** (the lesson whose Quiz Assignment was posted this week, where the Dashboard can see it), **Copy** for the Kahoot name, filters, unavailable cards greyed with a clear message, class progress for teachers, Tamil + English labels.

## 5. Plan and effort

| Step | Where | Estimate |
|---|---|---|
| Import (pdf-lib links → rows), `KAHOOT_GAME_LESSONS`, Admin import status | Apps Script r16x | 1 day |
| Tamil titles review (pre-filled) + image themes | APS teachers / designer | outside code |
| `getKahootGames`, `recordKahootAttempt`, server Nilai check | Apps Script + Azure | 1 day |
| Tab, cards, overlay, filters, phone layout, staff view | Dashboard page | 1–1.5 days |
| Tamil Thadam points + badges | Apps Script | 0.5 day |
| Tests (row matching on all 11 PDFs, security, roles, phone) | both | 1 day |
| Phase 2: import Kahoot report → completed + score stars | later | 1 day |

Behind an Access Control switch (off for students until Admins test it), like the other new tabs. Suggested after the Fri 12/11 builds.

## 6. Before building

- Open a few 2024 links (Nilai 1 lesson 1, Nilai 3 lesson 1, Mazhalai lesson 1) and confirm the challenge is still open; ended challenges need new links in the PDF.
- Decide items 1–8 above.
