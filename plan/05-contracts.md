# Step 5: Contracts

A contract is the exact shape of what crosses a seam. They are in `contracts/`: JSON Schemas (machine-checkable) where data crosses, short rule sheets where behaviour does. Tests in step 10 check every part against these. Nothing here is code.

| Seam | Contract | In plain words |
| --- | --- | --- |
| Shared | `common.schema.json` | What a finished call looks like: status (complete, cut off, blocked, stopped, error), the text, token use, time, a warning when cut off or blocked, and an error with what went wrong and what to do. |
| S1 | `S1-server.md` | The local server only serves the app's files and a "ping". It listens only on this computer, refuses paths outside the app, and tells the browser it may only talk to the four providers. |
| S2 | `S2-model-caller.schema.json` | One call in (provider, model, key, instructions, canon, text, limits), and back: queued, started, text pieces, maybe a retry notice, then one final result. Two calls at once per provider by default; retries only before any text has arrived; Stop works within a second and keeps the text. |
| S3a–d | `S3-providers.md` + `fixtures/` | Each provider's request, stream, stop reasons and error bodies, and how each maps to the statuses and error kinds above. Rows are marked probe (seen live) or docs (from documentation). 21 sample streams and 28 sample errors in `fixtures/`. |
| S4 | `S4-workspace.schema.json` | What is saved: settings, canon docs, checks, the prompt box, and sessions holding drafts, critiques, comparisons and check results. No record may hold a key. |
| S5 | `S5-keys.schema.json` | Keys live only in their own browser storage item, kept or forgotten per "Remember keys". |
| S6 | `S6-canon-reader.schema.json` | A canon file comes back as its full text, changed only in line endings, or as a plain-words error. |
| S7 | `S7-prompt-builder.schema.json` | What each task (draft, improve, critique, compare, check, revise) is given, and rules: canon and drafts go in whole; blind comparisons never name a model; checks ask for exact quotes and look at drafts only. |
| S8 | `S8-findings.schema.json` | A check reply becomes a verdict, a summary and findings (quote, problem, fix, severity), or "couldn't read it" with the raw reply still shown. |
| S9 | `S9-locate.schema.json` | A finding's quote is found in the draft, allowing only quote-mark, dash, ellipsis and spacing differences, or it is "not found". |
| S10 | `S10-safe-markdown.md` | Critiques show formatted, but nothing a model writes can run as code. |
| S11 | `S11-files.schema.json` | Backup file, checks file, session Markdown export. Nothing exported contains a key; imports never delete. |
| S12 | `S12-launcher.md` | Double-click start on Windows, with plain-words messages if Node.js is missing or old. |

## Decisions made here

- **No relay.** The probes showed all four providers accept calls straight from the browser, so the local server no longer forwards model calls. Keys then never pass through any program but the browser, and a browser security rule (S1) stops them going anywhere but the four providers. If a provider later blocks browser calls, that is a plan change under step 20.
- **Paid probes skipped** (Trizzy, Nov 28). Every row marked docs is checked first at step 21.
