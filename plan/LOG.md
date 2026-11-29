# Build log (step 23)

Plain-English record of every step, approval, block, failure and park. Times are US Eastern. Newest at the bottom.

| When | Step | What happened |
| --- | --- | --- |
| Nov 28, 3:40 PM | Setup | Repo connected (empty). An earlier quick build exists only as a reference zip and is not part of this build. |
| Nov 28, 3:50 PM | 1. Features | Drafted 14 features, 5 screens, non-goals, 8 failure conditions, 4 questions. |
| Nov 28, 5:14 PM | 2. Approval | Trizzy approved: yes to a Revise button (added as F15), Node.js install OK, no checks on canon, nothing missing. |
| Nov 28, 5:25 PM | 3. Seams | Listed 12 seams and the 4 outside services (Anthropic, OpenAI, Google Gemini, xAI). |
| Nov 28, 5:30 PM | 4. Probes | Ran the free, no-change probes. Found that wrong-key errors differ by provider (two use 400, not 401) and that all four allow calls straight from the browser. Calls that need real keys are waiting on Trizzy. |
| Nov 28, 5:45 PM | 4. Probes | Wrote a probe file Trizzy can run on their own PC (probe-windows.bat). It asks for each key with hidden typing, makes about 16 tiny calls, and saves the replies with keys removed. Tested with fake keys: nothing leaked. Waiting on Trizzy to pick how the paid probes run. |
| Nov 28, 7:00 PM | 4. Probes | Trizzy chose to skip the paid probes and use the documentation. Everything taken from docs is marked so, and gets checked first at step 21. |
| Nov 29, 12:30 AM | 5. Contracts | Wrote the contracts for all 12 seams (in contracts/), plus 21 sample provider streams and 28 sample errors for the tests. Checked that every schema is valid and every cross-reference resolves. Decided to drop the relay: the browser calls the providers directly, so keys never pass through the server. |
| Nov 29, 12:50 AM | 6. File plan | Planned 33 files (plus tests), each with its purpose, functions, at least 3 steps, and 154 numbered promises a test can prove. All the error and warning wording is in one table. |
| Nov 29, 12:55 AM | 7. Build order | Put the 33 files in build order: logic first (proved by fast tests), screens last (proved by the end-to-end test). |
| Nov 29, 1:10 AM | 8. Plan check | A fresh checker who had never seen the plan reviewed it: 9 must-fix problems, 10 should-fix, 7 minor. The biggest: the screen test would have needed button names nobody had written down; the wording sent to the models wasn't in the plan; "Run again" and "Stop" only existed for drafts; four models finishing at once could overwrite each other's saves; and footnotes in a Word file would have been dropped without saying so. |
| Nov 29, 1:40 AM | 8. Fixes | Fixed all 26. Added a screen contract (every button and label the test uses), a wording file (every instruction sent to the models, word for word), Run again and Stop on every result, a single owner for saving, a 3-minute stall timeout, footnotes kept in Word canon, key scans on every download, and Node 22. Promises now: 181. Sending to a second fresh checker. |
| Nov 29, 2:15 AM | 8. Second check | A second fresh checker found 5 must-fix problems in the fixed plan, mostly about who saves what: drafts still streaming when you start a new session would have been lost, renaming a session could be undone by a draft finishing, and opening the app in two tabs would have let them overwrite each other. Also: the exact request headers weren't written down, and silent "thinking" models could have been cut off after 3 minutes. |
| Nov 29, 2:45 AM | 8. Fixes | Fixed all 27. Every session with a running draft is now kept and saved until it finishes; one owner each for settings and sessions; a second tab is refused; reasoning models get 10 minutes before their first words; every error and note sentence is written into the plan. Promises now: 192. |
