# Step 7: Build order

One file at a time, each only after everything it uses is built and passing. A file's tests run as soon as it is built (step 14). A file's "Uses" are all earlier in the list.

| # | File | Uses | Why here |
| --- | --- | --- | --- |
| 1 | `package.json` | — | Lets the tests run at all |
| 2 | `public/js/core/text.js` | — | Used almost everywhere |
| 3 | `public/js/providers/registry.js` | — | Facts every provider file reads |
| 4 | `public/js/providers/sse.js` | — | Stream reading, used by the caller |
| 5 | `public/js/providers/errors.js` | registry | Error kinds, used by stream and caller |
| 6 | `public/js/providers/stream.js` | registry | Reads each provider's events |
| 7 | `public/js/providers/request.js` | registry | Builds each provider's request |
| 8 | `public/js/providers/models.js` | — | Reads model lists |
| 9 | `public/js/caller.js` | 3–8 | The only door outside; needs all provider pieces |
| 10 | `public/js/prompts/canon.js` | — | Canon block |
| 11 | `public/js/prompts/starter-checks.js` | — | The six checks |
| 12 | `public/js/prompts/tasks.js` | — | Task prompts |
| 13 | `public/js/findings.js` | — | Reads check replies |
| 14 | `public/js/locate.js` | — | Finds quotes in drafts |
| 15 | `public/js/markdown.js` | — | Safe critique display (`renderMarkdown`, `safeMarkdown`) |
| 16 | `public/js/docx.js` | — | Word files |
| 17 | `public/js/canon-reader.js` | text, docx | Canon upload |
| 18 | `public/js/store/keys.js` | — | Key storage |
| 19 | `public/js/store/workspace.js` | — | Saving |
| 20 | `public/js/files.js` | text | Backups and exports |
| 21 | `public/js/session.js` | text, registry | Pure session changes |
| 22 | `public/js/actions.js` | registry, 9–14, 18, 19, 21 | What the buttons do |
| 23 | `server.js` | — | Serves the app |
| 24 | `start-windows.bat` | server | Double-click start |
| 25 | `public/index.html` | — | The page |
| 26 | `public/css/app.css` | — | Plain layout (design is step 22) |
| 27 | `public/js/ui/dom.js` | markdown | Safe element building |
| 28 | `public/js/ui/settings.js` | dom, registry, keys, caller, files | Settings screen |
| 29 | `public/js/ui/canon.js` | dom, canon-reader, text | Canon screen |
| 30 | `public/js/ui/checks.js` | dom, files, starter-checks, text | Checks screen |
| 31 | `public/js/ui/sessions.js` | dom, files | Sessions screen |
| 32 | `public/js/ui/studio.js` | dom, actions, markdown, registry, text | Studio screen (largest) |
| 33 | `public/js/app.js` | everything | Starts it all; the e2e test runs after this |

Logic first (1–22) so most promises are proved by fast unit tests before any screen exists. The screens (27–33) are proved by the end-to-end test, which can only run once `app.js` exists.
