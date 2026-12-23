# Contact & Emergency Information (v0.65.0, v0.65.1, Azure only)

Feature name: **Contact & Emergency Information** · short label **My Contact Information** · Tamil **எனது தொடர்பு மற்றும் அவசர தகவல்கள்**.
Code.gs and the Apps Script dashboard are unchanged. Everything is checked on the server; the e-mail is always the signed-in session's.

## Who keeps what
| Person | What they see / keep |
|---|---|
| Teacher, HM, VP, Admin, Super Admin, BOD, other APS users | Their OWN profile: personal e-mail (verified with a code), mobile + WhatsApp (country code, international format), mailing address (Google suggestion or structured form, then **Confirm**), emergency contact 1 (contact 2 optional; e-mail optional), WhatsApp Opt In / Opt Out |
| Student (v0.65.1) | **Asked like teachers**: the same prompt, card, header button and five-step form, filled in with their parent (the family's details). Their own profile only |
| Admin / Super Admin / BOD; HM / VP (their Nilai) | Administration ▾ **Contact Information Status** (teachers AND students from v0.65.1): Complete / Incomplete only (never values). Admin / Super Admin: 7-day bypass for one person (audited) |

Card: top of Classes ▸ Google Classroom (teachers always; other staff while incomplete; students their family status). Header button **👤 My Contact Information** for every staff member.

## Complete = (server-side `missingOf`)
Personal e-mail verified · mobile · WhatsApp · address confirmed · emergency contact 1 (name, relationship, phone) · WhatsApp choice made.
Status: NOT_STARTED → IN_PROGRESS / PENDING_VERIFICATION (a code is waiting) → COMPLETE.

## Soft gate
At sign-in / page load, an incomplete profile shows **Contact Information Required** with ✓/✕ per item, **Complete Now** and **Remind me later**.
Remind me later: allowed until `CONTACT_PROFILE_DEADLINE` (at most `CONTACT_REMIND_MAX`, default 3); after the deadline the prompt cannot be skipped —
**except during the person's own class time** (30 min before start → 15 min after end, ET), so it never stops a class. No deadline set = always skippable.
Admin 7-day bypass for a broken case (recorded as `GATE_BYPASS`). Sign-in itself is never refused.

## E-mail code
6 digits, `OTP_EXPIRATION_MINUTES` (10), `OTP_MAX_ATTEMPTS` (5), `OTP_RESEND_COOLDOWN_SECONDS` (60), `OTP_DAILY_MAX` (5 a day); only a salted SHA-256 hash is stored
(dbo.contact_otp), never the code; not in the subject, logs or audit. Changing the e-mail needs a new code. Sent from the Azure mailbox (needs `AZURE_MAIL`).

## Address
With `GOOGLE_PLACES_API_KEY` (Key Vault): suggestions from Google **Places API (New)** autocomplete (address types, the chosen country), called by the server
only (the key never reaches the browser; 120 searches / 40 picks per person per hour); the picked place's parts come from Place Details and are fetched again on
**Confirm** (the browser can only add the apartment / unit). Without the key (or when Google does not answer): structured form (country, street, unit, city,
state, postal code; US / CA / IN / UK / AU postal formats checked), then Confirm. No map coordinates stored. **Paid Google service** — enable "Places API (New)",
restrict the key to it, check Google's current pricing.

## WhatsApp (ready for Meta later)
Number ≠ consent. `whatsappOptIn` NOT_SET / OPTED_IN / OPTED_OUT, opted-in / opted-out times, consent wording version (`CONTACT_CONSENT_VERSION`); every choice
appended to dbo.contact_consent_log (time, version, source "APS Dashboard (Azure) · My Contact Information"). No Meta calls.

## Records (Azure SQL, created on first use)
dbo.contact_profile (email, status, data JSON, updated) · dbo.contact_consent_log · dbo.contact_otp · dbo.contact_audit (masked: +1 ••• 1234, p•••@gmail.com,
"R••• US"). Audit events: CONTACT_PROFILE_CREATED / UPDATED, PERSONAL_EMAIL_OTP_SENT, PERSONAL_EMAIL_VERIFIED, ADDRESS_CONFIRMED, WHATSAPP_OPT_IN / OUT, GATE_BYPASS.

## Wording (app settings; defaults below)
`CONTACT_NOTICE_TEXT`, `CONTACT_ADDRESS_TEXT`, `CONTACT_EMERGENCY_TEXT`, `WHATSAPP_CONSENT_TEXT`, `WHATSAPP_OPT_OUT_TEXT` — see `DEFAULT_TEXTS` in src/contact/service.ts.

## Switch on
`CONTACT_PROFILE=on` · optional `CONTACT_PROFILE_DEADLINE=YYYY-MM-DD`, `CONTACT_REMIND_MAX`, `GOOGLE_PLACES_API_KEY`, OTP settings, wording.
Endpoints `contact*` (shim allow-list `window.apsContact`); script public/aps-contact.js; phone checks with libphonenumber-js (server).

## Known limits
Phones are "provided", not verified (no SMS code). Apps Script dashboard is not gated. Students' family status needs Zoho (otherwise nothing is shown).

## v0.65.1 (2026-12-18)
- Students are asked and shown their card like teachers (was: family status only). The card says "please fill this in with your parent".
- Contact Information Status lists students (role Student) as well as teachers, HM / VP, Admins.
- `/healthz` now shows `"contact": true|false` (no values). At start-up, when it is off, the log says why:
  `[Contact] Contact & Emergency Information off — CONTACT_PROFILE is not set on this app.` or `… is set but not "on" (N characters).`

## v0.67.2 — simpler, and WhatsApp checked for staff
- Required: personal e-mail (code), mobile, WhatsApp number, mailing address, WhatsApp preference. **Emergency contact is no longer asked** (old answers stay stored).
- Teachers, HM / VP, Admin (everyone but students) must choose **WhatsApp Opt In** — Opt Out is refused on the server — because important notifications go on WhatsApp. Students may still Opt Out.
- Teachers / staff **verify the WhatsApp number** with a 6-digit code sent ON WhatsApp (hashed, 10 min, 5 tries, cooldown, daily cap — like the e-mail code). A changed number needs a new code. Needs a Meta **Authentication** template and `APS_WHATSAPP_OTP_TEMPLATE` (name); until it is set, the check is not required.
- Four steps (E-mail, Mobile & WhatsApp, Mailing address, WhatsApp); the form closes by itself when everything is done.
- Address: checked before the confirm step (e.g. a 6-digit US ZIP is refused at once), typed values kept after "Change Address", tidied for labels ("henrico, va" → "Henrico, VA"; 232331234 → 23233-1234).

Authentication template (WhatsApp Manager → Create template → **Authentication** → One-time password → **Copy code**; name e.g. `aps_verify_code`, English). Meta writes the text itself ("{{1}} is your verification code."). Then `APS_WHATSAPP_OTP_TEMPLATE=aps_verify_code`.
