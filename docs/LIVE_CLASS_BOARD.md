# Live Class Board (v0.67.0, Azure only)

Classes & Teaching ▾ **🛰 Live Class Board** — Admin / Super Admin / BOD every class (BOD view only), HM / VP the classes of their Nilai.
Every class in session now **by its class timing** (e.g. `NILAI 1 - LD | SAT 12:00 - 1:30 PM EST` = Sat 12:00–1:30 PM ET; shown from 15 min
before the start to 15 min after the end), problems first:

| State | Meaning |
|---|---|
| 🔴 Teacher not in Meet | the Primary Teacher (or today's On-Call Teacher) is not in the Meet 5 min after the start |
| 🟠 Meet ended early | the Meet ended before the class end time |
| 🟡 No students yet | teacher in, no student 10 min after the start |
| ⚪ Not known | Google does not show who is in this Meet — never shown as red |
| ⚫ Manual status | Cancelled / Rescheduled set by hand ("Restore Automatic Status" brings the live check back) |
| 🟢 Teacher in Meet | fine |

It only READS the one central Google Meet check (v0.65.1) — opening or refreshing the board (every 45 s while open and visible) never asks
Google again. Admin / HM / VP can **✉ E-mail the Meet link** to an On-Call Teacher (Temp Teacher's On-Call list) at their **APS e-mail**
(confirm step; reply-to = the sender; once per class + teacher in 10 min; audit COVER_REQUEST_SENT). Then assign them formally in
Temp Teacher so the class shows On-Call Assigned. Needs `AZURE_MAIL`. No setting to switch on; the server checks role and Nilai on every call.
