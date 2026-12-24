# College Attendance Portal

Class attendance for college faculty, on a phone or a laptop. Open it here: **https://kruthikpranavtr.github.io/Attendance/**

## What it does

- **Attendance**: tap a student once for absent, twice for on-duty. Or type roll numbers; the last digits are enough. Forenoon (before 12:30) and afternoon are kept apart. The report is ready to share, copy or save as a text file.
- **Register**: every saved session by month. Open, change, share or delete a session. Export the month to Excel: one row for each student with P, A and OD, and one sheet with the daily summary.
- **Student %**: attendance of each student between two dates, who is below the limit (75% by default), on which days they were absent, and how many sessions they need to get back above it. On-duty counts as attended.
- **Students**: upload the class from Excel or CSV (a column with the roll number and one with the name), or add students one by one. A changed roll number keeps its history.
- **Profile**: class details, password, backup and restore.

It works without internet after the first visit, and can be installed from the browser menu ("Add to Home screen").

## Where the data is

Only in the browser of the device. There is no server, so nobody else can see it, and it does not appear on another device by itself. Download a backup from the Profile page every week, and use the same file to move to another device. Passwords are kept only as a salted hash; a forgotten password cannot be sent.

## For developers

No build step. Everything is in `docs/`:

| File | What |
| --- | --- |
| `core.js` | the rules: matching roll numbers, counting, percentages, sheets, backup |
| `app.js` | the pages |
| `styles.css`, `index.html` | the look |
| `xlsx.full.min.js` | SheetJS 0.18.5 for Excel files |
| `sw.js` | works without internet |

```bash
npm start                       # http://localhost:8000
npm test                        # rules
python tests/browser_flows.py   # the whole portal in Chrome (pip install playwright)
```
