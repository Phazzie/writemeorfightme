# Step 12: Freeze summary (one page)

**What gets frozen:** the plan (`plan/01`–`07`), the contracts (`contracts/`), and the tests (`tests/`). After the freeze, builders write the 33 files one at a time to make the tests pass. Nobody changes a frozen part without your approval (step 20), and every such change goes in the drift log and gets re-tested.

**What the app will do** (your approved features F1–F15): double-click to start; save your four API keys and test them; pick models and settings; upload canon (.md, .txt, .docx) and switch each on or off; write a scene request and improve it with any models; draft with some or all models side by side, streaming; add your own draft; critique each draft; compare drafts blind; run checks (six starters, plus your own) that return findings with exact quotes you can click to see highlighted; revise from chosen critiques and check results into a new column; every session saved and exportable.

**How it is held to the eight failures:**

| Failure | Main guard |
| --- | --- |
| 1. A key leaks | Keys live in their own storage, never in the workspace; every download is scanned for keys; a browser rule blocks sending anything anywhere but the four providers; keys go only to their own provider. |
| 2. Canon lost silently | Canon is sent whole, in order, on every call; each result shows how much canon went with it; Word files keep footnotes and say what was left out. |
| 3. Draft cut off silently | Every result has a status (done, cut off, blocked, stopped, failed) and a warning in plain words; a cut-off check never shows a verdict. |
| 4. Made-up finding | A quote not in the draft is labelled "not found in draft", never highlighted, and left out of revisions. |
| 5. Work lost | Saved within a second of typing and the moment the tab closes; drafts still streaming are saved even if you open another session; a second tab is refused. |
| 6. One model blocks the rest | Every model runs separately with its own limit; a stalled model times out (10 minutes before its first words, 3 minutes once writing). |
| 7. Needs a programmer | One double-click; plain-words error messages that each say what to do; nothing to install but Node.js. |
| 8. Calls nobody asked for | No call starts unless you press a button; the end-to-end test watches every request. |

**By the numbers:** 12 seams, 33 files, 200 promises, 200 tests (168 fast tests and 32 screen checks), all failing now as they should. Three fresh checkers reviewed the plan, four writers wrote the tests, and two more checkers confirmed the tests catch fake "hollow" versions of the code.

**Known limits, checked at step 21 (flip to real services):** the provider details come from documentation, not live calls (you chose to skip paid probes): the Claude API version, the default model names, the stream formats, what "cut off" looks like for each provider, and whether retry timing can be read.

**Fingerprint:** see the bottom of this file. It is a single code computed from every frozen file; if any frozen file changes, the code changes.

---

Fingerprint (85 files): `23ebdef31795d472989b5693cf83fdc1318253fcb826da99827f1eed74d0c187`

Check it any time with `node tools/fingerprint.mjs`. Status: **waiting for Trizzy's approval.**
