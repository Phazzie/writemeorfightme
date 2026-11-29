# Step 6: Every file, planned

Each file has: what it is for, what goes in and out, its functions (signatures), the steps it takes, and its promises. A promise is a plain sentence a test can prove or disprove. Every promise has an id (`P-<file>-<n>`); step 10 writes one test per promise.

Ground rules for every file:
- Plain JavaScript ES modules, no build step, no packages. Node 18+ for the server and tests; current Chrome, Edge and Firefox for the app.
- Logic files take what they need as arguments (fetch, storage, clock, sleep) instead of reaching for globals, so tests can hand them fakes. Only `public/js/app.js` and the `ui/` files touch the page.
- No file but `caller.js` and `keys.js` ever handles a key. No file writes a key to the console.
- Contracts are in `contracts/`. "Matches S4 session" means valid against that schema.

---

## Server and launcher

### `package.json`
For: lets `npm start` and `npm test` work. No dependencies.
- 1. name `write-me-or-fight-me`, version `0.1.0`, `"type": "module"`, `"engines": {"node": ">=18"}`.
- 2. scripts: `start` = `node server.js`; `test` = `node --test tests/unit/`; `test:e2e` = `node tests/e2e/run.mjs`.
- 3. no `dependencies`, no `devDependencies` (Playwright is already on the test machine; the e2e runner says so in plain words if it isn't).
Promises:
- P-package-1: `dependencies` and `devDependencies` are absent or empty.
- P-package-2: `npm start` runs `server.js`.

### `server.js` (S1)
For: serves the app on this computer only.
Signatures: `export function createServer({ root, version }) → http.Server`; `export async function start({ port, root }) → { server, url } | { alreadyRunning: true, url }`; run directly → `start()` with `PORT` or 5177.
- 1. On each request: refuse methods other than GET/HEAD with 405.
- 2. `/api/ping` → JSON `{ok, app, version}`.
- 3. Decode the path; if it contains `..`, a backslash or a NUL, or the resolved file is not inside `root`, answer 404. Directory → its `index.html`.
- 4. Serve the file with the content-type for its extension, `Cache-Control: no-store`, and the S1 Content-Security-Policy on every response including errors.
- 5. `start`: listen on 127.0.0.1. On EADDRINUSE, fetch `/api/ping` on that port: if it is this app, return `alreadyRunning`; else throw an error whose message is the S1 plain sentence.
Promises:
- P-server-1: `GET /` returns `public/index.html` with `text/html`.
- P-server-2: `GET /js/app.js` returns `text/javascript`.
- P-server-3: `GET /api/ping` returns `{"ok":true,"app":"write-me-or-fight-me","version":"0.1.0"}`.
- P-server-4: `/../package.json`, `/%2e%2e/package.json`, `/..%2fpackage.json` and `/js\..\..\package.json` all return 404 and never the file.
- P-server-5: a missing file returns 404.
- P-server-6: POST returns 405.
- P-server-7: every response (200, 404, 405) has the exact S1 Content-Security-Policy header and `Cache-Control: no-store`.
- P-server-8: the server listens on 127.0.0.1 only (its address is 127.0.0.1).
- P-server-9: starting a second time on the same port returns `alreadyRunning` instead of crashing.
- P-server-10: if another program holds the port, `start` fails with the S1 sentence naming the port.

### `start-windows.bat` (S12)
For: double-click start on Windows.
- 1. `cd /d "%~dp0"`; check `where node`; if missing, print the S12 message, `start https://nodejs.org`, `pause`, exit.
- 2. Check the major version with `node -e "process.exit(+process.versions.node.split('.')[0] < 18 ? 1 : 0)"`; if old, print the S12 message and pause.
- 3. Run `node server.js --open`; if it exits with an error, `pause` so the message stays readable.
Promises:
- P-bat-1: every line ends in CRLF.
- P-bat-2: it contains the three S12 messages exactly.
- P-bat-3: it never runs `npm install`.
(`--open` handling is in `server.js`: after listening, or when already running, it opens the URL with `cmd /c start "" <url>` on Windows, `open` on Mac, `xdg-open` elsewhere, and ignores a failure to open.)
- P-server-11: with `--open`, the server calls the injected opener exactly once with `http://localhost:<port>` after it is listening, or when already running.

---

## Shared helpers

### `public/js/core/text.js`
For: small text helpers used by many files.
Signatures: `uid() → string`; `nowIso() → string`; `wordCount(text) → number`; `labelFor(index) → string`; `slug(text) → string`; `lastFour(key) → string`.
- 1. `uid`: 16 characters from `crypto.getRandomValues`, alphabet `A-Za-z0-9_-`.
- 2. `labelFor`: 0→A … 25→Z, 26→AA, 27→AB … 701→ZZ.
- 3. `wordCount`: count runs of non-space characters; empty or spaces only → 0.
- 4. `slug`: lower-case, letters and digits kept, every other run becomes one `-`, trimmed of `-`, at most 60 characters, empty → `session`.
- 5. `lastFour`: `"…" + last 4 characters`, or `""` for no key.
Promises:
- P-text-1: `uid()` matches the S4 id pattern and 1,000 calls give 1,000 different values.
- P-text-2: `labelFor(0)="A"`, `labelFor(25)="Z"`, `labelFor(26)="AA"`, `labelFor(701)="ZZ"`.
- P-text-3: `wordCount("  one two\nthree  ")=3`, `wordCount("")=0`.
- P-text-4: `slug("The Gift-Card Scene!! (v2)")="the-gift-card-scene-v2"`, `slug("!!!")="session"`.
- P-text-5: `lastFour("sk-abcdef1234")="…1234"` and never contains any other part of the key.
- P-text-6: `nowIso()` is a valid ISO 8601 UTC time.

---

## Talking to the providers (S2, S3)

### `public/js/providers/registry.js`
For: the facts about each provider in one place.
Signatures: `export const PROVIDERS` (object keyed by id), `export const PROVIDER_IDS = ["anthropic","openai","gemini","xai"]`.
- 1. For each: `label` (Claude, OpenAI, Gemini, Grok), `company`, `host` (the S3 base URL), `defaultModel`, `efforts` (from S3, first entry `""` for default), `temperature` (false for Anthropic), `keyPage` (where to get a key), `keyLooksLike` (sk-ant-, sk-, AIza, xai-).
- 2. Default models: claude-opus-5-5, gpt-6-astra, gemini-pro-latest, grok-4.7.
- 3. Frozen with `Object.freeze` so nothing changes it at run time.
Promises:
- P-registry-1: exactly the four ids, in that order.
- P-registry-2: each host is the S3 host; each default model as listed; Anthropic has `temperature: false`.
- P-registry-3: effort lists equal the S3 table.

### `public/js/providers/request.js` (S3 requests)
For: turns an S2 call request into the exact HTTP request for its provider.
Signatures: `buildRequest(callRequest) → { url, method, headers, body }` (body is a string); `buildListRequest(provider, key) → { url, method, headers }`.
- 1. Pick the provider's URL and auth header from the S3 table; the key goes only in that header.
- 2. Place canon first and task instructions second in the provider's system slot; leave the slot out when both are empty; leave canon out when empty.
- 3. Add length limit, streaming fields, effort (only when not empty) and temperature (only when not null and the provider supports it).
- 4. For Gemini strip a leading `models/` and URL-encode the model.
Promises:
- P-request-1: for each provider the URL, method and headers equal the S3 table (snapshot per provider).
- P-request-2: the key appears in exactly one header and nowhere in the URL or body.
- P-request-3: the canon string appears in the body unchanged and before the task instructions, for all four.
- P-request-4: Anthropic's canon block has `cache_control: {type:"ephemeral"}`; the task block does not.
- P-request-5: with canon empty, no empty canon block or blank leading lines are sent.
- P-request-6: Anthropic never gets `temperature`; others get it only when it is a number.
- P-request-7: effort `""` sends no effort field; a set effort goes in the S3 field.
- P-request-8: Gemini model `models/gemini-pro-latest` gives `/v1beta/models/gemini-pro-latest:streamGenerateContent?alt=sse`.
- P-request-9: `buildListRequest` gives the S3 list URLs and auth headers.

### `public/js/providers/sse.js`
For: reads a streamed reply into events, whatever way the network splits it.
Signatures: `async function* readSSE(readableStream) → yields { event, data }`; `parseEventBlock(text) → { event, data } | null`.
- 1. Decode bytes as UTF-8 with streaming, so a character split across chunks comes out whole.
- 2. Normalise `\r\n` and `\r` to `\n`; split on blank lines; within a block, join `data:` lines with `\n`, take `event:`, skip comments (`:`) and unknown fields.
- 3. At end of stream, emit a final block that had no trailing blank line.
Promises:
- P-sse-1: every fixture in `contracts/fixtures/*.sse`, fed in one chunk, yields the same events as fed one byte at a time.
- P-sse-2: an em dash or curly quote split across two chunks comes out whole.
- P-sse-3: `\r\n` line endings give the same events as `\n`.
- P-sse-4: comment lines and blocks with no `data:` are skipped; multi-line data is joined with `\n`.
- P-sse-5: a last event with no trailing blank line is still yielded.

### `public/js/providers/stream.js` (S3 reading)
For: turns one provider's events into text pieces and a final outcome.
Signatures: `newState() → state`; `readEvent(provider, event, state) → { text?: string, error?: callError-ish {kind, detail}, done?: true }`; `finish(provider, state) → { status, stopReason, servedModel, usage, warning, errorKind? }`.
- 1. Parse `data` as JSON (ignore events that aren't JSON, except `[DONE]`).
- 2. Per the S3 stream table: return visible text; skip hidden thinking; record usage, served model and stop reason in state; mark `ended` when the provider's end marker arrives.
- 3. `finish`: if not `ended` → status `error`, errorKind `stream_broken`. Else map the stop reason with the S3 stop table to complete / cut_off / blocked; unknown reasons → cut_off with a warning naming the raw reason. Warnings are the plain sentences in step 6's message list (below).
- 4. In-stream errors (Anthropic `error` event, OpenAI `response.failed` / `error`, Gemini `error`, xAI `error`) → `{error: {kind, detail}}` using `errors.js` kind rules.
Promises:
- P-stream-1: for every fixture in `contracts/fixtures/streams.json`, the joined text and the final status (and errorKind) equal the index.
- P-stream-2: "SECRET THINKING" never appears in any text from any fixture.
- P-stream-3: usage numbers for each `*.complete` fixture equal the values in the fixture (Gemini output = candidates + thoughts).
- P-stream-4: every cut_off and blocked outcome has a non-empty warning; complete has `warning: null`.
- P-stream-5: OpenAI refusal text counts as blocked, and the refusal text is kept as the text.
- P-stream-6: Gemini `promptFeedback.blockReason` with no candidates gives blocked with a warning naming the reason.

### `public/js/providers/errors.js` (S3 errors)
For: turns a failed HTTP answer into an S2 callError with plain words.
Signatures: `classifyError(provider, status, bodyText, key) → callError`; `networkError(provider, err) → callError`.
- 1. Parse `bodyText` as JSON whatever its label; unwrap a one-item array (Gemini); pull out the provider's message and code fields per S3.
- 2. Choose the kind from the S3 error table, checking body fields before falling back on status.
- 3. Fill `message` and `action` from the message list below; `detail` = provider message, trimmed to 600 characters, with the key (and the key's middle if the provider echoed it masked) replaced by `[key removed]`; `retryable` true for rate_limit, server, overloaded, network.
Promises:
- P-errors-1: every sample in `contracts/fixtures/errors.json` gives its `expect_kind`.
- P-errors-2: a body that is not JSON still gives a callError, with the raw text (trimmed) as detail.
- P-errors-3: if the body contains the key, `detail` does not.
- P-errors-4: message and action are never empty and name the provider by its label.
- P-errors-5: `retryable` is true exactly for rate_limit, server, overloaded, network.
- P-errors-6: the result matches the common callError schema.

### `public/js/providers/models.js`
For: reads a model-list answer.
Signature: `parseModelList(provider, json) → string[]`.
- 1. Anthropic, OpenAI, xAI: `data[].id`. Gemini: `models[]` with `generateContent` in `supportedGenerationMethods`, `name` without `models/`.
- 2. Drop empty and duplicate ids.
- 3. Sort alphabetically.
Promises:
- P-models-1: each provider's sample list gives the expected ids.
- P-models-2: Gemini embedding-only models are left out.
- P-models-3: a list with a missing `data`/`models` field gives `[]`, not a crash.

### `public/js/caller.js` (S2)
For: the only door to the outside. Runs calls with limits, retries and Stop.
Signature: `createCaller({ fetch, sleep, now, getConcurrency }) → { call(request, onEvent) → Promise<callResult>, stop(callId), stopAll(), listModels({provider, key}) → Promise<listModelsResult>, running() → number }`.
- 1. `call`: emit `queued`; wait for a free slot for that provider (`getConcurrency(provider)`, default 2); emit `started`.
- 2. `fetch(buildRequest(...))` with an AbortController. Not ok → `classifyError`; network failure → `networkError`.
- 3. Read with `readSSE` + `readEvent`, emitting `text` events and adding them up; on `{error}` stop reading.
- 4. Result: from `finish`, or the error. If the error is retryable and no text has arrived, emit `retrying` and try again after `retry-after` seconds (if sent, at most 60) or 3 s then 10 s, up to 2 retries.
- 5. `stop(callId)`: abort; the call resolves within 1 s as `stopped` with its text so far. A queued call that is stopped never starts.
- 6. Always free the slot (also after errors), so the next queued call starts.
- 7. `listModels`: `buildListRequest` → fetch → `parseModelList`, or `{ok:false, error}`.
Promises:
- P-caller-1: events come in the order queued, started, text…, done, and `done.result` matches the common callResult schema.
- P-caller-2: with concurrency 2, a third call to the same provider waits until one finishes, while a call to another provider starts at once.
- P-caller-3: a call that hangs forever does not delay calls to other providers or later calls to its own provider beyond its slot.
- P-caller-4: a 429 before any text is retried (twice at most), honouring `retry-after`; a 401 is not retried.
- P-caller-5: an error after text has arrived is not retried; the text so far is kept in the result.
- P-caller-6: `stop` resolves the call as `stopped` within 1 s with the text so far; stopping a queued call means fetch is never called for it.
- P-caller-7: a thrown error inside one call (bad JSON, fetch rejection) never stops other calls, and the slot is freed.
- P-caller-8: `fetch` is only ever called with one of the four provider hosts, and the key only appears in the auth header (checked over every test call).
- P-caller-9: `listModels` returns sorted ids on success and a callError on a 401 fixture.
- P-caller-10: the caller never calls `fetch` unless `call` or `listModels` was called (no calls on create).

---

## Prompts (S7)

### `public/js/prompts/canon.js`
Signature: `formatCanon(docs) → string`.
- 1. No docs → `""`.
- 2. Wrap each doc text unchanged in `<document title="…">` (double quotes in the name become single quotes), in the given order.
- 3. Put them inside `<canon>…</canon>` after the fixed-canon sentence from S7.
Promises:
- P-canon-1: each doc's text appears in the output exactly once, byte for byte, in order (tested with a 2 MB text, text containing `</document>`, and Unicode).
- P-canon-2: `formatCanon([])` is `""`.
- P-canon-3: the output contains the words "flatten", "simplify", "genericize" and "contradict".

### `public/js/prompts/tasks.js`
Signature: `buildTask(task) → { system, user }` for the six S7 task types.
- 1. Pick the task's instruction text (wording written at build time from the reference build's templates, kept in this file).
- 2. Put each given prompt, draft and feedback text, unchanged, in its own tag in `user`.
- 3. For compare: label drafts; add author names only when `blind` is false.
- 4. For check: system = check preamble + the check's name and instructions + the S8 output format sentence.
Promises:
- P-tasks-1: every input text appears unchanged in `user` (all six task types).
- P-tasks-2: blind compare: no author name, provider label or model name appears in system or user; not blind: each author name appears.
- P-tasks-3: check system contains the check's instructions unchanged and asks for JSON with verdict, summary and findings with quote, issue, fix, severity, and says quotes must be copied exactly.
- P-tasks-4: no task text asks the model to check the canon itself.
- P-tasks-5: improve asks to keep every specific, cite canon specifics, and list open questions.
- P-tasks-6: revise asks for the full revised draft only.
- P-tasks-7: the same input always gives the same output.
- P-tasks-8: an unknown task type throws an error naming the type.

### `public/js/prompts/starter-checks.js`
Signature: `export const STARTER_CHECKS` (six `{starterId, name, instructions}`).
- 1. The six checks from F11 with the names exactly as approved.
- 2. Instructions taken from the reference build, with the canon fidelity and flattening checks keeping every rule about mechanisms, order, knowledge states, fixed lines and numbers.
- 3. Frozen.
Promises:
- P-starter-1: exactly six, with names "WTF does that mean?", "AI writing failure modes", "Canon fidelity", "Flattening", "Dialogue and voice", "POV and knowledge leaks".
- P-starter-2: each instruction is at least 200 characters and none mentions JSON (the format comes from tasks.js).

---

## Reading results (S8, S9, S10)

### `public/js/findings.js` (S8)
Signature: `readFindings(text) → S8 result`.
- 1. Try the whole text as JSON; else strip ```` ``` ```` fences; else scan for the first balanced `{…}` (respecting strings and escapes) that parses and has a `findings` array.
- 2. Map verdict and severity words per S8; drop findings with no issue (count them in `skipped`); keep quotes exactly.
- 3. Nothing found → `{ok:false, error}` with the S8 sentence.
Promises:
- P-findings-1: plain JSON, fenced JSON, and JSON with words before and after all give the same result.
- P-findings-2: quotes are returned byte for byte, including curly quotes and escaped characters.
- P-findings-3: verdict and severity words map as in S8; unknown verdict sets `verdictGuessed`.
- P-findings-4: a reply with no JSON object gives `ok:false` and never a finding.
- P-findings-5: a `{` inside a string before the real object does not confuse it.
- P-findings-6: output matches the S8 schema for every case.

### `public/js/locate.js` (S9)
Signature: `locateQuote(quote, draft) → S9 result`.
- 1. Normalise both texts with the S9 allowed differences, keeping a map from each normalised character back to its position in the original draft.
- 2. Trim quotation marks and ellipses from the ends of the normalised quote; under 3 characters → not found.
- 3. Find the first match and count all; map start and end back to the original draft.
Promises:
- P-locate-1: an exact quote returns its exact position and `exact: true`.
- P-locate-2: curly/straight quotes, dash forms, `...` vs `…` and whitespace differences still match, and `draft.slice(start,end)` is the draft's own wording of that passage.
- P-locate-3: a quote with one word changed, or a different case, is not found.
- P-locate-4: an empty or 2-character quote is not found.
- P-locate-5: a quote found twice returns the first and `count: 2`.
- P-locate-6: for 500 random passages cut from a real draft and lightly re-punctuated, every one is found at its true position (property test).

### `public/js/markdown.js` (S10)
Signature: `renderMarkdown(text) → string`.
- 1. Escape everything.
- 2. Split into blocks and turn the allowed S10 forms into tags, block by block (fenced code first, then headings, quotes, lists, rules, paragraphs).
- 3. Inside each non-code block, apply inline forms (code spans first so their contents stay literal, then strong, em, links as text with address, images as alt text); join blocks with newlines.
Promises:
- P-markdown-1: `<script>`, `<img onerror=…>`, `javascript:` links and raw HTML come out as visible text, never as tags.
- P-markdown-2: the output contains only tags from the S10 list and no `=` inside any tag (checked over a set of hostile inputs and every critique in the e2e test).
- P-markdown-3: headings, bold, italic, code, blockquote, lists and rules render as the S10 tags.

---

## Saving (S4, S5)

### `public/js/store/workspace.js` (S4)
Signature: `openWorkspace(indexedDB) → Promise<{ get(id), put(record), remove(id), all(kind), clear(), recoverInterrupted() }>`.
- 1. Open database `write-me-or-fight-me` version 1 with store `records` (keyPath `id`) and index `kind`.
- 2. `put`: reject a record that contains a property named `key`, `apiKey` or `keys` anywhere; otherwise store a structured clone.
- 3. `recoverInterrupted`: in every session, change runs left `queued`/`running` to `stopped` with warning "Closed while running", keeping their text.
- 4. If IndexedDB can't open, reject with the plain sentence "The browser won't let this page save. Turn off private browsing or allow site data, then reload." (shown by the app; never silently runs without saving).
Promises:
- P-workspace-1: a record put, then the database closed and reopened, comes back equal.
- P-workspace-2: `all("session")` returns only sessions.
- P-workspace-3: a record containing a `key` property anywhere is rejected and nothing is stored.
- P-workspace-4: `recoverInterrupted` turns running and queued runs into stopped with the warning and keeps their text; other runs are untouched.
- P-workspace-5: when opening fails, the error is the plain sentence.

### `public/js/store/keys.js` (S5)
Signature: `createKeyStore({ local, session }) → { get(provider), getAll(), set(provider, key), clear(provider), remember(), setRemember(bool) }`.
- 1. Read `wmofm.rememberKeys` (default true); keys from `local` or `session` storage item `wmofm.keys` accordingly.
- 2. `set`: trim; empty → clear; save to the chosen storage.
- 3. `setRemember(false)`: move keys to `session` and delete the `local` item; `true`: move back.
Promises:
- P-keys-1: set then get returns the trimmed key; empty set clears it.
- P-keys-2: with remember off, `local` storage holds no key at all after any sequence of calls.
- P-keys-3: switching remember on and off keeps the keys and moves them.
- P-keys-4: absent providers are absent in `getAll()`, never `""`.
- P-keys-5: damaged JSON in storage gives no keys instead of a crash.

---

## Files in and out (S6, S11)

### `public/js/docx.js`
Signature: `readDocx(arrayBuffer) → Promise<{ text, note? }>`.
- 1. Find the zip central directory; locate `word/document.xml`; inflate it with `DecompressionStream("deflate-raw")` (or take it as is if stored).
- 2. Walk the XML: paragraphs `w:p` → lines; `w:t` text; `w:tab` → `\t`; `w:br`/`w:cr` → `\n`; table cells one per line; text inside `w:ins` kept; `w:del` / `w:delText`, comments, headers, footers left out; XML entities decoded.
- 3. Set `note` when deletions or comments were left out.
Promises:
- P-docx-1: a real Word file made for the test gives its paragraphs, in order, exactly.
- P-docx-2: tabs, line breaks, tables, `&amp;` and Unicode come through as stated.
- P-docx-3: tracked deletions are left out and tracked insertions kept, with a note.
- P-docx-4: a file that isn't a zip, or has no `word/document.xml`, throws an error with a plain sentence.

### `public/js/canon-reader.js` (S6)
Signature: `readCanonFile(file) → Promise<S6 result>`.
- 1. Choose by extension (lower case): `.md`/`.markdown`/`.txt` → UTF-8 decode with `fatal: true`; `.docx` → `readDocx`; `.doc`, `.pdf` and anything else → the S6 error.
- 2. Remove a leading BOM; convert `\r\n`/`\r` to `\n`; nothing else.
- 3. Empty or whitespace-only text → the S6 error. Return name, text, chars, words.
Promises:
- P-reader-1: a .md or .txt file's text comes back identical except BOM and line endings.
- P-reader-2: .docx goes through `readDocx`.
- P-reader-3: .pdf, .doc, empty and non-UTF-8 files each give their S6 sentence and `ok:false`.
- P-reader-4: a 5 MB file comes back whole (length checked).

### `public/js/files.js` (S11)
Signatures: `makeBackup(records, savedKeys, now) → string`; `readBackup(text, existingIds) → { records, replacing } | { ok:false, error }`; `makeChecksFile(checks, savedKeys) → string`; `readChecksFile(text, existingNames) → { checks } | { ok:false, error }`; `sessionToMarkdown(session) → string`; `containsKey(text, savedKeys) → boolean`.
- 1. Make the S11 object, `JSON.stringify` with 2-space indent, then refuse (throw the plain sentence) if `containsKey`.
- 2. Read: parse JSON, check `app`, `kind`, `version`, validate each record's required fields; any problem → `{ok:false, error}` naming it, and nothing imported.
- 3. Markdown export in the S11 order.
Promises:
- P-files-1: a backup read back gives the same records.
- P-files-2: if any saved key's value is inside any record, `makeBackup` and `makeChecksFile` refuse with a plain sentence.
- P-files-3: a backup never includes anything from key storage (it is given records only, and the output contains no saved key).
- P-files-4: wrong app, wrong kind, newer version, broken JSON each give `ok:false` with a sentence, and no records.
- P-files-5: `readBackup` reports which ids already exist, so the app can ask before replacing.
- P-files-6: imported checks get new names with " (2)" when the name is taken.
- P-files-7: session Markdown has the sections in S11 order, draft and critique text unchanged, and "(not found in draft)" next to findings S9 couldn't find.

---

## Actions: what the buttons do

### `public/js/session.js`
For: pure changes to a session object, so the screens stay simple.
Signatures: `newSession(prompt, now) → session`; `addModelDraft(session, provider, model) → {session, draft}`; `addOwnDraft(session, text) → {session, draft}`; `addRevision(session, fromDraftId, usedIds, provider, model) → {session, draft}`; `applyRunEvent(run, event) → run`; `nextLabel(session) → string`; `feedbackFor(draft, usedIds) → feedback[]`.
- 1. New drafts get the next unused label (labels are never reused, even after a delete).
- 2. `applyRunEvent`: queued/started set status; text appends; done copies the result fields; retrying keeps status running and sets a warning "Retrying: <message>".
- 3. `feedbackFor`: critiques as their text; check results as one line per finding "Quote: … / Problem: … / Fix: …".
- 4. Never changes a draft's text once complete; a revision is always a new draft with `revisedFrom`.
Promises:
- P-session-1: labels go A, B, C… and are not reused after a draft is deleted.
- P-session-2: every function returns a new object and leaves its input unchanged.
- P-session-3: `addRevision` never changes the original draft and sets `revisedFrom` with the used ids.
- P-session-4: `applyRunEvent` over a whole fixture's events gives the final run with the full text.
- P-session-5: every session produced matches the S4 session schema.

### `public/js/actions.js`
For: what each Studio button does, start to finish: build the task, call the models, save as results arrive.
Signature: `createActions({ caller, keys, workspace, settings, now, onChange }) → { improve(prompt, providers), draft(prompt, providers), ownDraft(text), critique(draftIds, providers), compare(draftIds, providers, blind), check(draftIds, checkIds, providers), revise(draftId, usedIds, provider), stop(runId), stopAll() }`.
- 1. Check every chosen provider has a key; if not, start nothing and return `{ok:false, error:"Add a <label> key in Settings first."}`.
- 2. Load the active canon docs; `formatCanon`; record `canonSent`.
- 3. Create the runs in the session first and save, then start all calls at once through `caller.call` (each provider limited by the caller).
- 4. On each event: `applyRunEvent`, save at most every 500 ms per run and always on `done`, call `onChange`.
- 5. Check runs: on done, `readFindings`, then `locateQuote` for each finding, saved on the check result.
- 6. Revise: use the draft's own model, or the chosen provider for my own draft.
Promises:
- P-actions-1: drafting with 4 providers starts 4 calls without waiting for any to finish, and one provider failing still leaves the other three complete.
- P-actions-2: every call gets the full canon block of the active docs, and the run records which docs went with their sizes.
- P-actions-3: a missing key starts no calls and returns the plain sentence.
- P-actions-4: after each `done`, the saved session matches S4 and holds the final text.
- P-actions-5: a check result holds the parsed findings and a location for each; a quote not in the draft is located as not found.
- P-actions-6: revise adds a new draft and never changes the one it came from.
- P-actions-7: no function calls the caller unless it was called itself (nothing runs on create or on load).
- P-actions-8: compare with blind true sends a prompt with no model names.

---

## Screens

### `public/index.html`
- 1. One page: header with app name, nav (Studio, Canon, Checks, Sessions, Settings), `<main id="view">`, a status line for saving.
- 2. Loads `css/app.css` and `js/app.js` (module). No other files, nothing from the internet.
- 3. A `<noscript>` line saying JavaScript is needed.
Promises:
- P-index-1: it references only local files.
- P-index-2: it has the five nav items in order.

### `public/css/app.css`
For: readable layout now; the full design pass is step 22 (styling only).
- 1. System fonts, readable line length for prose, columns that sit side by side on wide screens and stack under 800 px.
- 2. Status colours for complete / cut off / blocked / error that also differ in text, not colour alone.
- 3. No horizontal page scroll at 390 px.
Promises:
- P-css-1: at 390 px wide no page has horizontal scroll (e2e).

### `public/js/ui/dom.js`
Signature: `h(tag, props, ...children) → Element`; `clear(el)`; `text(str) → Text`.
- 1. Create elements; set properties and `on*` listeners from props.
- 2. Children: strings become text nodes (never HTML), arrays flatten, null/false skipped.
- 3. The only way HTML strings enter the page is `h("div", {html: renderMarkdown(x)})`, and `html` is only accepted from `markdown.js` output (wrapped in a marker object).
Promises:
- P-dom-1: a string child with `<b>` shows as text.
- P-dom-2: `html` given as a plain string throws; given as the markdown marker, it is inserted.

### `public/js/ui/settings.js`, `canon.js`, `checks.js`, `sessions.js`, `studio.js`
For: one screen each. Each exports `render(container, ctx)` where `ctx = { state, actions, keys, workspace, go(view) }`, and re-renders only its own container.
- settings: per provider: key box (shows `…1234` once saved), Test key (calls `caller.listModels`, shows "Key works: N models" or the error message and action), model picker filled from the list with free typing allowed, effort, temperature (hidden for Claude), max length, calls at once; "Remember keys on this computer"; Backup and Restore buttons.
- canon: drop zone and file picker (several files), list of docs with on/off, rename, view/edit text, delete with confirm; shows chars and words and the reader's note; total size of active canon.
- checks: list, New, edit name and instructions, Copy, Delete with confirm, Restore starter checks, Import and Export.
- sessions: list newest first with title, date and draft count; Open; Rename; Delete with confirm; Export Markdown.
- studio: prompt box (saved as you type), Improve with chips per provider and "Use this prompt" / Undo; Generate drafts with provider chips; draft columns (label, author, model, status, words, time, tokens, warning in plain words, Stop, Run again); Add my own draft; Critique / Compare (blind toggle) / Run checks with check picker; findings list per draft with severity, quote, problem, fix, "not found in draft" tag; clicking a finding highlights it in the draft (`<mark>` placed with S9 positions over plain text); Revise from selected critiques/findings.
Steps (all screens): 1. read state; 2. build with `h()`; 3. wire buttons to `actions` / `workspace` / `keys`; 4. on change, save and re-render the screen.
Promises (proved in the e2e test, step 10):
- P-ui-1: with no keys saved the app opens on Settings; with any key it opens on Studio.
- P-ui-2: a saved key is never shown in full again and never appears in the page's HTML.
- P-ui-3: Test key shows "Key works" and the model count, or the plain error with its action.
- P-ui-4: uploaded canon is listed with its size; toggling off removes it from the next call's canon.
- P-ui-5: Improve shows each result; Use this prompt replaces the box; Undo brings the old text back.
- P-ui-6: four drafts stream side by side; each shows words, time and tokens when done.
- P-ui-7: a cut-off or blocked draft shows its warning on the column; it never looks finished.
- P-ui-8: Stop on one streaming draft stops only that one.
- P-ui-9: critiques render as formatted text under their draft; a hostile critique shows as text.
- P-ui-10: compare shows one result per critic; blind by default.
- P-ui-11: checks show verdict, findings, and "not found in draft" where it applies; clicking a found finding highlights exactly that passage.
- P-ui-12: my own draft can be critiqued, checked and revised.
- P-ui-13: Revise adds a new column; the original is unchanged.
- P-ui-14: after reload, the prompt, canon, checks, sessions and all results are back; a run that was streaming shows "Closed while running".
- P-ui-15: Backup, then clear, then Restore gives back everything, and the backup file contains no key.
- P-ui-16: no request leaves the page except to the four provider hosts and the local server, and only after a button press (network log checked over the whole e2e run).
- P-ui-17: every error shown has a "what to do" sentence.
- P-ui-18: checks screen: create, edit, copy, delete, import, export, restore starters all work and persist.
- P-ui-19: sessions screen: open, rename, delete, export Markdown.

### `public/js/app.js`
For: starts the app and switches screens.
- 1. Open the workspace (show the plain error full-screen if it fails), run `recoverInterrupted`, load settings (create defaults and the six starter checks on first run).
- 2. Create keys store, caller (with `window.fetch`), actions.
- 3. Route by `location.hash` (`#studio`, `#canon`, …), defaulting per P-ui-1; render the screen; show "Saved" / "Saving…" in the status line.
Promises: covered by P-ui-1, P-ui-14, P-ui-16.

---

## Tests (step 10 writes these; the builders never see them)

- `tests/unit/*.test.js`: one file per logic file above, using `node:test`. Fakes for fetch, storage, IndexedDB (a small in-memory one in `tests/helpers/fake-idb.js`), clock and sleep.
- `tests/e2e/run.mjs`: starts `server.js` on a spare port, opens Chromium with Playwright, answers every provider host with `page.route` using the `contracts/fixtures/` streams, and walks P-ui-1 to P-ui-19. Saves screenshots to `test-output/`.
- `tests/helpers/schema.js`: a small JSON Schema checker covering the keywords the contracts use (no package), so tests can say "matches S4".

## Messages (the plain words, in one place)

Written into `errors.js` and `stream.js` exactly:

| When | Message | Action |
| --- | --- | --- |
| bad_key | "<Label> didn't accept the API key." | "Open Settings, paste the <Label> key again and press Test key." |
| no_access | "<Label> says this key isn't allowed to use <model>." | "Pick another model in Settings, or check the key's permissions on the <Company> site." |
| no_model | "<Label> doesn't have a model called <model>." | "Open Settings and press Test key to pick from the models your key can use." |
| rate_limit | "<Label> says too many requests right now." | "Wait a minute and press Run again, or lower 'calls at once' in Settings." |
| out_of_credit | "<Label> says the account is out of credit or over its quota." | "Add credit on the <Company> billing page, then press Run again." |
| too_long | "The canon plus the request is longer than <model> can take." | "Switch off some canon documents, or pick a model with a longer limit." |
| overloaded | "<Label> is overloaded right now." | "Press Run again in a minute." |
| server | "<Label> had a problem on its side (error <status>)." | "Press Run again. If it keeps happening, try later." |
| bad_request | "<Label> rejected the request (error <status>)." | "Check the model and settings in Settings. The details below say what it objected to." |
| network | "Couldn't reach <Label>." | "Check your internet connection, then press Run again." |
| stream_broken | "The reply from <Label> stopped before it was finished." | "Press Run again. The text so far is kept below." |
| cut_off warning | "Cut off: this hit the length limit, so it isn't finished." | "Raise 'max length' in Settings and run again." |
| blocked warning | "<Label> stopped early for a safety or policy reason (<reason>)." | "Rephrase the request, or try another model." |
| unknown stop warning | "<Label> stopped for an unusual reason (<reason>), so this may not be finished." | "Run again, or try another model." |
