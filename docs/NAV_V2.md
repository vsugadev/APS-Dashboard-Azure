# Compact header, grouped menus and phone menu (Azure v0.60.0, `NAV_V2`)

**Azure only, switchable.**
- **Unchanged:** the Apps Script dashboard (Code.gs, Dashboard.html).
- **Not set or `off`:** the page is byte-for-byte today's page. A test checks this.
- **`NAV_V2=on`:** adds `public/aps-nav.js`.

**Presentation only.** No API, role, permission, data, search or filter logic changed.

## What it does

| Area | Before | With NAV_V2 |
|---|---|---|
| Header | Tall banner (thoranam, kolam, title, accreditation, sync, role, language, Sign Out, kural, six buttons), about 350 px | One maroon row, about 80 px: logo, title + Tamil line + sync status, Online now, role, தமிழ்/English, Sign Out. The accreditation line moves to the footer (same text). |
| Main menu | 20+ equal tab buttons on 2–3 rows | 6 menus (below) with drop-downs, keyboard accessible (↓ ↑ Esc Tab), close on outside click |
| Six header buttons | Big white buttons | In the menu bar: **School Calendar · Syllabus · Live Tech Support (Zoom)** inline, **More ▾** = Raise Service Request · Share Your Idea · Review APS on Google · Google Review. Same elements, same links and handlers (moved, not copied). Under 1280 px and in Tamil, Calendar / Syllabus also show under More. |
| Where am I | — | Breadcrumb (Group › Tab › Sub-tab) + **Quick access**: Attendance · Assign Classroom · Teacher Availability · Assignment Monitoring · Tickets (each only if that tab is shown to the person today) |
| Sub-tabs | Button rows | Underline tabs (desktop); chip row that scrolls sideways (phone) |
| Daily Thirukkural | In the header | **Inside the title card** (v0.61.1; v0.63.1 layout), on every tab: under the account buttons, beside the school logo and title (header about 185–190 px). It goes there only when the title keeps at least 380 px beside it — measured from the header's own buttons, so Admin (more buttons) and students both fit; otherwise it is a card above the classes on the Classes page. Title text wraps, never cut off. Card unchanged (Share, Hide, Settings, More). |
| Search | 2 boxes (class / teacher, student) | **1 box** (v0.60.1): class, teacher **or** student by name, APS e-mail or APSID. It runs the Dashboard's own searches (same Tamil / English matching): class / teacher first; if no class matches, the same words as a student search (the Dashboard's own “N classes with a student matching …” line and ✕ Clear). Filters still apply. |
| Filters (phone) | Always open | **Filters** button (with the number of filters in use) opens the same filter rows |
| Phone / tablet (<960 px) | Shrunk desktop | ☰ menu (groups, + Help & Resources), short title "APS Dashboard", ⋮ for Online now / role / language / Sign Out |

## Menu groups (each item clicks the existing tab button)

| Group | Items (existing button id) |
|---|---|
| Classes & Teaching | Classes `tabClasses` (sub: Google Classroom `subTabClasses`, Teacher Availability Report `tabTeacherAvail`, Temporary Class Coverage `subTabCoverage`, Class Coverage Tracking `subTabCoverageTracking`, Temp Teacher `subTabTempTeacher`), Assign Classroom `tabAssignClassroom`, Special Classes `tabSpecialClasses` |
| Students | Attendance `tabAttendance`, Student Transcript `tabTranscript`, Letters `rl-tab`, Examination `tabExamination`, Tamil Thadam `tabTamilThadam` |
| Teachers & Volunteers | Volunteer/Teacher Management `tabTeacherMgmt`, Weekly Availability `tabWeeklyConfirm`, Apply Leave `tabApplyLeave` |
| Learning | Assignment Monitoring `tabAssignMon`, Kahoot Games `tabKahoot` (keeps NEW), Knowledge Base – Videos `tabKb` |
| Integrations | Google Workspace `tabWorkspace`, Zoho CRM Sync `tabZohoSync`, GCM – Preview `tabMeetPreview`, Tickets `tabTickets` |
| Administration | Active Directory `tabOnboarding`, Admin Control `tabAdminControl` |
| More (only if needed) | Any tab this file does not know (a future tab is never lost) |

Rules:
- An item shows only while its existing button is shown to that person, and a group shows only if it has an item.
- Class Change Requests, User Roles, Letter Approvals and Backup & Archive stay sub-tabs of Assign Classroom / Admin Control, as today.
- Tabs added later by the Azure scripts are picked up by a MutationObserver.

## v0.60.1 (2026-12-16)
- One search box without the Class / teacher ↔ Student switch (above).
- Daily Thirukkural: line 1 (4 words) and line 2 (3 words) each stay on ONE line; the text gets smaller (down to 11 px) on a narrow card instead of wrapping. The right-hand column is 400 px with a 40 px picture.

## v0.63.1 (2026-12-18)
- Fix: on some laptops (about 1600–1800 px wide, Admin with the online-now badge) the one-row header squeezed the school logo and title into a thin column ("A… P… Ta…"). The one-row layout is gone: the kural always sits under the account buttons, beside the logo and title, and only when the title keeps at least 380 px; otherwise it moves above the classes. The title, Tamil line and sync line wrap instead of being cut off ("Classro…"). Checked 390–1920 px, Admin and student, no sideways scroll.
- Test fix: the Weekly Availability planner parity test uses a fixed school week (it failed on Fri 12/18 only because of the date).

## v0.63.0 (2026-12-17)
- Administration ▾ gets **Availability Text Follow-up** (`tabAvailText`, between Active Directory and Admin Control) for Admin / Super Admin / HM / VP / BOD. Opening it (or Weekly Availability) hides the Classes sub-tab row.

## v0.61.2 (2026-12-17)
- Every `/aps-*.js` link on the page now ends in `?v=<release>` (for example `/aps-nav.js?v=0.61.2`). Static files are cached for 1 hour, so after v0.61.1 went live browsers kept the old aps-nav.js and the kural stayed in the right column. From now on, every release is fetched at once.
- `src/web/render.ts` (`assetTag`), `src/server.ts` (passes the release). No change to any script's content.

## v0.61.1 (2026-12-17)
- The Daily Thirukkural card moves into the title card's empty space (wide screens), so the Classes page uses the full width again. Same card, same buttons; only its place changes.

## Settings
- `NAV_V2=on`: switch on. Off or not set means today's layout. Nothing else to set.
- Works with or without `HEADER_V2`, `LANG_TOGGLE`, `COMMUNITY_ENABLED` and `ONLINE_NOW`. Tamil menu labels are in `public/i18n/ta.json`; they are drafts for the Tamil teacher review.

## Files
- `public/aps-nav.js` (new): menus, header, column, search and phone menu, with its CSS inside.
- `public/aps-community.js`: the kural card goes into `#apsNavAside` when it exists.
- `public/i18n/ta.json`: 18 Tamil labels added.
- `src/config.ts` (`navV2`), `src/web/render.ts` (`nav` adds the script), `src/server.ts` (passes it).
- `test/nav.test.ts` (new).

Not changed: Code.gs, Dashboard.html, every API, every endpoint, the database, permissions.

## Regression check (2026-12-16, local Azure build, test data)

| Check | Result |
|---|---|
| Each of the 25 menu items (Admin) opens the same tab / sub-tab as the old button | PASS 25/25 |
| Menu shows exactly the tabs the old bar shows: Admin, Super Admin, HM, Teacher, Student, BOD | PASS 6/6 |
| Quick access only lists tabs the person has (Teacher: Attendance, Teacher Availability, Tickets; HM: Tickets; Student: Attendance, Assign Classroom, Tickets) | PASS |
| One search box (v0.60.1), class / teacher: "NILAI 3" → 1, "nilai" → 2, teacher name "kavi", APSID "APS8001", e-mail → their class | PASS |
| One search box, student: "devi", APSID "APS5557", e-mail "meena_aps5555" → the class with that student, Dashboard's own status line | PASS |
| One search box, nothing matches ("zzz") → "No class, teacher or student matches"; empty box → all classes | PASS |
| Dashboard Clear button empties the box, all classes back | PASS |
| More menu holds Service Request / Share Idea / Review / Google Review; Esc closes it | PASS |
| Keyboard: ↓ opens a menu on its first item, Esc returns focus to the menu button | PASS |
| Phone: ⋮ shows Online now / role / language / Sign Out (language switch stays in place) | PASS |
| Phone: Filters opens the filter rows; ☰ › Students › Attendance opens Attendance and closes the menu | PASS |
| No sideways page scroll at 375, 390, 414, 768, 820, 1024, 1280, 1440, 1920 px | PASS 9/9 |
| Tamil switch: menus translated and on one line (1280 / 1440) | PASS |
| Browser errors during all of the above | none |
| `npm test` | 311 / 311 |

Not checked here (needs the real site): Google sign-in, real Classroom / Workspace / Zoho data. The pages are unchanged, so behaviour should match. Check them in the first live session.
