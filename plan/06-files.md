# Step 6: Every file, planned

Each file has: what it is for, what goes in and out, its functions (signatures), the steps it takes, and its promises. A promise is a plain sentence a test can prove or disprove. Every promise has an id (`P-<file>-<n>`); step 10 writes one test per promise.

Two companion files are part of this plan and are given to every builder who needs them:
- `06b-ui-contract.md`: the exact labels and `data-testid` of every control and status the end-to-end test touches.
- `06c-wording.md`: every instruction text sent to the models, word for word.

Ground rules for every file:
- Plain JavaScript ES modules, no build step, no packages. Node 22+ for the server and tests; current Chrome, Edge and Firefox for the app.
- Logic files take what they need as arguments (fetch, storage, clock, sleep) instead of reaching for globals, so tests can hand them fakes. Only `public/js/app.js` and the `ui/` files touch the page.
- Keys are stored only by `store/keys.js`. Other files receive a key only as a function argument, use it for that call, and never store, log or return it (except `request.js` putting it in the auth header). No file writes a key to the console.
- Contracts are in `contracts/`. "Matches S4 session" means valid against that schema.
- Argument conventions used everywhere: `now` is a function returning an ISO time string (`() => new Date().toISOString()`); `clock` is a function returning milliseconds as a number (`() => Date.now()`), used only for durations and save timing; `savedKeys` is the object from `keys.getAll()` (`{ anthropic?: string, … }`, only its values are used); "run id" is `run.id`; a check result is identified by `checkResult.id`; Stop and Run again always take a run id (for a check result, `checkResult.run.id`).
- Screens use CSS classes only, never `style` attributes or inline styles (the S1 security policy blocks them).

---

## Server and launcher

### `package.json`
For: lets `npm start` and `npm test` work. No dependencies.
- 1. name `write-me-or-fight-me`, version `0.1.0`, `"type": "module"`, `"engines": {"node": ">=22"}`.
- 2. scripts: `start` = `node server.js --open`; `test` = `node --test "tests/unit/*.test.js"`; `test:e2e` = `node tests/e2e/run.mjs`.
- 3. no `dependencies`, no `devDependencies` (Playwright is already on the test machine; the e2e runner says so in plain words if it isn't).
Promises:
- P-package-1: `dependencies` and `devDependencies` are absent or empty.
- P-package-2: `npm start` runs `server.js --open`; `npm test` uses the quoted glob so it works on Node 22.

### `server.js` (S1)
For: serves the app on this computer only.
Signatures: `export function createServer({ root, version }) → http.Server`; `export async function start({ port, root, open = false, opener }) → { server, url } | { alreadyRunning: true, url }` where `opener(url)` defaults to the S1 platform command; run directly → `start({ port: PORT or 5177, root: <repo>/public, open: process.argv.includes('--open') })`, and on a thrown error print its message and exit 1.
- 1. On each request: refuse methods other than GET/HEAD with 405.
- 2. `/api/ping` → JSON `{ok, app, version}`.
- 3. Decode the path; if it contains `..`, a backslash or a NUL, or the resolved file is not inside `root`, answer 404. Directory → its `index.html`.
- 4. Serve the file with the content-type for its extension, `Cache-Control: no-store`, and the S1 Content-Security-Policy on every response including errors.
- 5. `start`: listen on 127.0.0.1. On EADDRINUSE, fetch `http://127.0.0.1:<port>/api/ping`: if it is this app, return `alreadyRunning`; else throw an error whose message is the S1 plain sentence.
- 6. `url` is always `http://localhost:<port>`. If `open`, call `opener(url)` once (after listening, or when already running), ignoring any error it throws.
Details: `start` reads `version` from the `package.json` next to `server.js`. The port-taken sentence uses the actual port number in place of 5177.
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
- P-server-10: if another program holds the port, `start` fails with the S1 sentence.
- P-server-11: with `open: true`, `start` calls the given opener exactly once with `http://localhost:<port>`, both when it starts listening and when it finds itself already running; an opener that throws doesn't stop the server. With `open: false` it is never called.
- P-server-12: the returned `url` uses `localhost`, never `127.0.0.1`.

### `start-windows.bat` (S12)
For: double-click start on Windows.
- 1. `cd /d "%~dp0"`; check `where node`; if missing, print the S12 message, `start https://nodejs.org`, `pause`, exit.
- 2. Check the major version with `node -e "process.exit(+process.versions.node.split('.')[0] < 22 ? 1 : 0)"`; if old, print the S12 message with the output of `node -v`, pause, exit.
- 3. Run `node server.js --open`; if it exits with an error, `pause` so the message stays readable.
Details: the first line after `@echo off` is `cd /d "%~dp0"`.
Promises:
- P-bat-1: every line ends in CRLF.
- P-bat-2: it contains the two S12 messages exactly (the old-Node one with `node -v` output in place of `<output of node -v>`).
- P-bat-3: it never runs `npm install`.
- P-bat-4: it runs `node server.js --open`, and exits after the pause in both the missing-Node and old-Node branches.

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
Details: `lastFour` gives `""` for `""`, `null` and `undefined`. `uid()` is exactly 16 characters.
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
- 1. For each: `label` (Claude, OpenAI, Gemini, Grok), `company` (Anthropic, OpenAI, Google, xAI), `host` (the S3 base URL), `defaultModel`, `efforts` (from S3, first entry `""` for default), `temperature` (false for Anthropic), `keyPage` (where to get a key), `keyLooksLike` (sk-ant-, sk-, AIza, xai-).
- 2. Default models: claude-opus-5-5, gpt-6-astra, gemini-pro-latest, grok-4.7.
- 3. Frozen with `Object.freeze` so nothing changes it at run time.
Details: `host` is the origin with no trailing slash, e.g. `https://api.anthropic.com`, `https://generativelanguage.googleapis.com`. `temperature` is `true` for OpenAI, Gemini and xAI.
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
Details: headers are exactly the S3 "All headers" rows (lower-case names). Bodies follow the S3 Requests table: user text, length limit and streaming fields always present.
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
- P-request-10: each provider's body puts the user text, the length limit (= `maxTokens`) and the streaming fields exactly where the S3 Requests table says: Anthropic `messages[0]` user content, `max_tokens`, `stream: true`; OpenAI `input`, `max_output_tokens`, `stream: true`, `store: false`; Gemini `contents[0].parts[0].text`, `generationConfig.maxOutputTokens`, no stream field in the body; xAI last message user content, `max_tokens`, `stream: true`, `stream_options: {include_usage: true}`.

### `public/js/providers/sse.js`
For: reads a streamed reply into events, whatever way the network splits it.
Signatures: `async function* readSSE(readableStream) → yields { event, data }`; `parseEventBlock(text) → { event, data } | null`.
- 1. Decode bytes as UTF-8 with streaming, so a character split across chunks comes out whole.
- 2. Normalise `\r\n` and `\r` to `\n` (a `\r` at the end of one chunk followed by `\n` at the start of the next is one line ending); split on blank lines; within a block, join `data:` lines with `\n`, take `event:`, skip comments (`:`) and unknown fields.
- 3. At end of stream, emit a final block that had no trailing blank line.
Details: a block with no `event:` line has `event: "message"`. One space after the colon is removed, as in standard SSE. `parseEventBlock` returns `null` for a block with no `data:` line.
Promises:
- P-sse-1: every fixture in `contracts/fixtures/*.sse`, fed in one chunk, yields the same events as fed one byte at a time.
- P-sse-2: an em dash or curly quote split across two chunks comes out whole.
- P-sse-3: `\r\n` line endings give the same events as `\n`.
- P-sse-4: comment lines and blocks with no `data:` are skipped; multi-line data is joined with `\n`.
- P-sse-5: a last event with no trailing blank line is still yielded.

### `public/js/providers/stream.js` (S3 reading)
For: turns one provider's events into text pieces and a final outcome.
Signatures: `newState() → state`; `readEvent(provider, event, state) → { text?: string, error?: object, done?: true }` where `error` is the provider's raw in-stream error payload (the caller turns it into a callError with `errors.streamError`); `finish(provider, state) → { status, stopReason, servedModel, usage, warning, errorKind? }` with `usage` per the S3 usage table.
- 1. Parse `data` as JSON (ignore events that aren't JSON, except `[DONE]`).
- 2. Per the S3 stream table: return visible text; skip hidden thinking; record usage, served model and stop reason in state; mark `ended` when the provider's end marker arrives.
- 3. `finish`: if not `ended` → status `error`, errorKind `stream_broken`. (A Gemini chunk with `promptFeedback.blockReason` and no candidates counts as ended.) Else map the stop reason with the S3 stop table to complete / cut_off / blocked; unknown reasons → cut_off with a warning naming the raw reason. Warnings are the plain sentences in step 6's message list (below).
- 4. In-stream errors (Anthropic `error` event, OpenAI `response.failed` / `error`, Gemini `error`, xAI `error`) → `{ error: <that event's JSON> }`.
- 5. Warnings are the cut-off / blocked / unknown-stop rows of the message table: message and action joined with one space.
Details: `<reason>` in the blocked warning is the provider's raw stop reason (e.g. `refusal`, `content_filter`, `SAFETY`), `refusal` for OpenAI refusal text, and the `blockReason` for a Gemini blocked prompt. `finish` also returns `stopReason` (raw, or null) and `servedModel` (or null). xAI in-stream errors have the HTTP body shape `{code, error: "<text>"}`.
Promises:
- P-stream-1: for every fixture in `contracts/fixtures/streams.json`, the joined text equals the index. For fixtures whose expected status is not `error`, `finish` gives that status. For `*.broken`, `finish` gives status `error` with errorKind `stream_broken`. For the two mid-stream error fixtures (`anthropic.midstream_error`, `openai.failed`), `readEvent` returns `{ error }` with the provider's error payload (the kinds are proved by P-errors-7 and P-caller-13).
- P-stream-2: "SECRET THINKING" never appears in any text from any fixture.
- P-stream-3: usage for each `*.complete` fixture equals the `usage` given for it in `streams.json` (computed per the S3 usage table).
- P-stream-4: every cut_off and blocked outcome has a non-empty warning; complete has `warning: null`.
- P-stream-5: OpenAI refusal text counts as blocked, and the refusal text is kept as the text.
- P-stream-6: Gemini `promptFeedback.blockReason` with no candidates gives blocked with a warning naming the reason.

### `public/js/providers/errors.js` (S3 errors)
For: turns a failed HTTP answer into an S2 callError with plain words.
Signatures: `classifyError(provider, status, bodyText, { key, model }) → callError`; `streamError(provider, errorPayload, { key, model }) → callError` (an error that arrived inside a stream, mapped by the S3 mid-stream table, status 0); `makeError(provider, kind, { status = 0, model = '', detail = '', key = '' }) → callError` (used for `network` and `stream_broken`, and by the other two); `networkError(provider, err, { model }) → callError` = `makeError(provider, 'network', …)`.
- 1. Parse `bodyText` as JSON whatever its label; unwrap a one-item array (Gemini); pull out the provider's message and code fields per S3.
- 2. Choose the kind from the S3 error table, checking body fields before falling back on status.
- 3. `makeError` fills `message` and `action` from the message table at the end of this file (`<Label>`, `<Company>` from the registry, `<model>`, `<status>`); `detail` = provider message with every occurrence of the key replaced by `[key removed]`, then trimmed to 600 characters (only when the key is at least 8 characters, so an empty key never changes the text); `retryable` true for rate_limit, server, overloaded, network.
Details: "403 with no key" (Gemini) means the `key` argument is `""`. The xAI "rate" test ignores case. A connection that drops after text has arrived is `stream_broken`.
Promises:
- P-errors-1: every sample in `contracts/fixtures/errors.json`, classified with its own `key`, gives its `expect_kind`.
- P-errors-7: `streamError` maps the two mid-stream fixtures (`anthropic.midstream_error`, `openai.failed`) to overloaded and server with status 0.
- P-errors-8: `makeError` with an empty key leaves `detail` exactly as given.
- P-errors-9: messages containing `<model>` show the model passed in.
- P-errors-2: a body that is not JSON still gives a callError, with the raw text (trimmed) as detail.
- P-errors-3: if the body contains the key, `detail` does not.
- P-errors-4: message and action are never empty, and name the provider by its label (except too_long, whose message names the model).
- P-errors-5: `retryable` is true exactly for rate_limit, server, overloaded, network.
- P-errors-6: the result matches the common callError schema.

### `public/js/providers/models.js`
For: reads a model-list answer.
Signature: `parseModelList(provider, json) → string[]`.
- 1. Anthropic, OpenAI, xAI: `data[].id`. Gemini: `models[]` with `generateContent` in `supportedGenerationMethods`, `name` without `models/`.
- 2. Drop empty and duplicate ids.
- 3. Sort alphabetically.
Details: none beyond the steps.
Promises:
- P-models-1: each provider's sample list gives the expected ids.
- P-models-2: Gemini embedding-only models are left out.
- P-models-3: a list with a missing `data`/`models` field gives `[]`, not a crash.

### `public/js/caller.js` (S2)
For: the only door to the outside. Runs calls with limits, retries and Stop.
Signature: `createCaller({ fetch, sleep, clock, setTimer, clearTimer, getConcurrency, idleMs = 180000, firstTextMs = 600000 }) → { call(request, onEvent) → Promise<callResult>, stop(callId), stopAll(), listModels({provider, key}) → Promise<listModelsResult>, running() → number }`. `request` is an S2 callRequest; `onEvent` gets S2 callEvents.
- 1. `call`: emit `queued`; wait for a free slot for that provider (`getConcurrency(provider)`, default 2); emit `started`.
- 2. `const r = buildRequest(request); fetch(r.url, { method: r.method, headers: r.headers, body: r.body, signal })` with an AbortController's signal. From the response the caller reads only `ok`, `status`, `text()` (on failure), `body` (the stream, on success) and `headers.get('retry-after')`. `ms` = `clock()` at done minus `clock()` at started. Not ok → `classifyError(provider, status, bodyText, {key, model})`; fetch rejects → `networkError`.
- 3. Read with `readSSE` + `readEvent`, emitting `text` events and adding them up; on `{error}` stop reading and use `streamError`. Before the first text piece the call may wait up to `firstTextMs` (default 600000, 10 minutes, because reasoning models can think silently); after the first text piece, no bytes for `idleMs` (default 180000) ends it. Either limit aborts and finishes as `makeError(provider, 'stream_broken', …)`.
- 4. Result: from `finish`, or the error. If the error is retryable and no text has arrived, emit `retrying` and try again after `retry-after` seconds (if sent, at most 60) or 3 s then 10 s, up to 2 retries.
- 5. `stop(callId)`: abort; the call resolves within 1 s as `stopped` with its text so far. A queued call that is stopped never starts.
- 6. Always free the slot (also after errors), so the next queued call starts.
- 7. `listModels`: `buildListRequest` → fetch → `parseModelList`, or `{ok:false, error}`.
Details: a queued call starts as soon as a slot frees (in the same turn of the event loop, when the earlier call's promise settles), never by polling or a timer. `setTimer(fn, ms)` returns a handle; `clearTimer(handle)` cancels it. `getConcurrency(provider)` returning nothing means 2. A retry-after wait is capped at 60 s. `listModels` reads the body with `await res.text()` then `JSON.parse`.
Promises:
- P-caller-1: events come in the order queued, started, text…, done, and `done.result` matches the common callResult schema.
- P-caller-2: with concurrency 2, a third call to the same provider waits until one finishes, while a call to another provider starts at once.
- P-caller-3: a call that hangs forever does not delay calls to other providers or later calls to its own provider beyond its slot.
- P-caller-4: a 429 before any text is retried (twice at most), honouring `retry-after`; a 401 is not retried.
- P-caller-5: an error after text has arrived is not retried; the text so far is kept in the result.
- P-caller-6: `stop` resolves the call as `stopped` within 1 s with the text so far; stopping a queued call means fetch is never called for it.
- P-caller-7: a thrown error inside one call (bad JSON, fetch rejection) never stops other calls, and the slot is freed.
- P-caller-8: every `fetch` goes to the host of the request's own provider (`PROVIDERS[request.provider].host`), and the key appears only in that provider's auth header (checked over every test call).
- P-caller-11: after text has started, a stream that sends nothing for `idleMs` ends as error `stream_broken` with the text so far, and frees its slot; before any text, it is allowed up to `firstTextMs`.
- P-caller-13: the two mid-stream error fixtures end as status `error` with kinds overloaded (Anthropic) and server (OpenAI), status 0, keeping the text so far.
- P-caller-12: an error result's `error` carries the request's model in its message where the message table uses `<model>`.
- P-caller-9: `listModels` returns sorted ids on success and a callError on a 401 fixture.
- P-caller-10: the caller never calls `fetch` unless `call` or `listModels` was called (no calls on create).

---

## Prompts (S7)

### `public/js/prompts/canon.js`
Signature: `formatCanon(docs) → string`.
- 1. No docs → `""`.
- 2. Wrap each doc text unchanged in `<document title="…">` (double quotes in the name become single quotes), in the given order.
- 3. Output = `CANON_HEADER` (from `06c-wording.md`, exported from this file) + `\n\n<canon>\n` + the documents joined by `\n\n` + `\n</canon>`.
Details: each document is `<document title="{name}">\n{text}\n</document>`.
Promises:
- P-canon-1: each doc's text appears in the output exactly once, byte for byte, in order (tested with a 2 MB text, text containing `</document>`, and Unicode).
- P-canon-2: `formatCanon([])` is `""`.
- P-canon-3: the output starts with `CANON_HEADER` exactly as written in `06c-wording.md`.
- P-canon-4: for docs `[{name: 'A "one"', text: 'x'}, {name: 'B', text: 'y'}]` the output is exactly `CANON_HEADER + '\n\n<canon>\n<document title="A \'one\'">\nx\n</document>\n\n<document title="B">\ny\n</document>\n</canon>'`.

### `public/js/prompts/tasks.js`
Signature: `buildTask(task) → { system, user }` for the six S7 task types.
- 1. Pick the task's instruction text, word for word from `06c-wording.md` (exported as `INSTRUCTIONS`).
- 2. Put each given prompt, draft and feedback text, unchanged, in its own tag in `user`.
- 3. For compare: label drafts; add author names only when `blind` is false.
- 4. Layouts are exactly as in `06c-wording.md` "How each task is laid out". For check: system = `CHECK_PREAMBLE` + name + instructions + `CHECK_FORMAT`.
Promises:
- P-tasks-1: every input text appears unchanged in `user` (all six task types).
- P-tasks-2: blind compare (with drafts that don't mention any model): no author name, provider label or model name appears in system or user; not blind: each author name appears in its draft's tag.
- P-tasks-3: check system equals `CHECK_PREAMBLE` + the layout + `CHECK_FORMAT`, with the check's instructions unchanged.
- P-tasks-4: each task's system text equals its `06c-wording.md` instruction text exactly (draft, improve, critique, compare, revise).
- P-tasks-5: the user text for each task follows the `06c-wording.md` layout exactly (tag names, order, blank lines).
- P-tasks-6: revise feedback items appear in the given order, each in its own `<feedback source="…">` tag.
- P-tasks-7: the same input always gives the same output.
- P-tasks-8: an unknown task type throws an error naming the type.

### `public/js/prompts/starter-checks.js`
Signature: `export const STARTER_CHECKS` (six `{starterId, name, instructions}`).
- 1. The six checks from F11 with the names exactly as approved.
- 2. Instructions word for word from `06c-wording.md`.
- 3. Frozen.
Promises:
- P-starter-1: exactly six, with names "WTF does that mean?", "AI writing failure modes", "Canon fidelity", "Flattening", "Dialogue and voice", "POV and knowledge leaks".
- P-starter-2: each instruction equals its `06c-wording.md` text exactly.

---

## Reading results (S8, S9, S10)

### `public/js/findings.js` (S8)
Signature: `readFindings(text) → S8 result`.
- 1. Try the whole text as JSON; else strip ```` ``` ```` fences; else scan for the first balanced `{…}` (respecting strings and escapes) that parses and has a `findings` array.
- 2. Map verdict and severity words per S8; drop findings with no issue (count them in `skipped`); keep quotes exactly.
- 3. Nothing found → `{ok:false, error}` with the S8 sentence.
Details: verdict and severity words are matched ignoring case. A finding with no `fix` gets `""`; a reply with no `summary` gets `""`. A JSON reply with no `findings` array is not readable (`ok:false`).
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
Details: characters trimmed from the ends of the quote: spaces, `"` `'` `“` `”` `‘` `’` `«` `»`, `…` and `...`. `exact` is true only when the quote, untrimmed, appears in the draft character for character.
Promises:
- P-locate-1: an exact quote returns its exact position and `exact: true`.
- P-locate-2: curly/straight quotes, dash forms, `...` vs `…` and whitespace differences still match, and `draft.slice(start,end)` is the draft's own wording of that passage.
- P-locate-3: a quote with one word changed, or a different case, is not found.
- P-locate-4: an empty or 2-character quote is not found.
- P-locate-5: a quote found twice returns the first and `count: 2`.
- P-locate-6: for 500 random passages cut from a real draft and lightly re-punctuated, every one is found at its true position (property test).

### `public/js/markdown.js` (S10)
Signatures: `renderMarkdown(text) → string`; `safeMarkdown(text) → Object.freeze({ __safeHtml: renderMarkdown(text) })`, the only shape `ui/dom.js` accepts as HTML.
- 1. Escape everything.
- 2. Split into blocks and turn the allowed S10 forms into tags, block by block (fenced code first, then headings, quotes, lists, rules, paragraphs).
- 3. Inside each non-code block, apply inline forms (code spans first so their contents stay literal, then strong, em, links as text with address, images as alt text); join blocks with newlines.
Details: list items start with `-`, `*`, `+` or `1.`; a nested item is indented by 2 or more spaces. A link `[text](address)` becomes `text (address)`; an image `![alt](address)` becomes `alt`.
Promises:
- P-markdown-1: `<script>`, `<img onerror=…>`, `javascript:` links and raw HTML come out as visible text, never as tags.
- P-markdown-2: the output contains only tags from the S10 list and no `=` inside any tag (checked over a set of hostile inputs and every critique in the e2e test).
- P-markdown-3: headings, bold, italic, code, blockquote, lists and rules render as the S10 tags.
- P-markdown-4: `safeMarkdown(x)` is frozen and its `__safeHtml` equals `renderMarkdown(x)`.
- P-markdown-5: `[text](https://a.b)` shows as `text (https://a.b)` with no `<a>`; `![alt](x.png)` shows as `alt` with no `<img>`; a single line break inside a paragraph becomes `<br>`; a list item indented by 2 spaces under another becomes a `ul` inside that `li`.

---

## Saving (S4, S5)

### `public/js/store/workspace.js` (S4)
Signature: `openWorkspace(indexedDB, { persist } = {}) → Promise<{ get(id), put(record), remove(id), all(kind?), clear(), close(), recoverInterrupted() }>`. `all()` with no kind returns every record (used for backups). `persist` is `navigator.storage.persist` when available; it is called once on open (asks the browser not to clear the data), and its answer is ignored.
- 1. Open database `write-me-or-fight-me` version 1 with store `records` (keyPath `id`) and index `kind`.
- 2. `put`: reject a record that contains a property named `key`, `apiKey` or `keys` anywhere; otherwise store a structured clone.
- 3. `recoverInterrupted`: in every session and in the prompt record's `improvements`, change runs left `queued`/`running` to `stopped` with warning "Closed while running", keeping their text.
- 4. If IndexedDB can't open, reject with the plain sentence "The browser won't let this page save. Turn off private browsing or allow site data, then reload." (shown by the app; never silently runs without saving).
Details: "can't open" covers an open error event, `open` throwing, and `indexedDB` being missing; each rejects with an `Error` carrying the sentence. A failed `put` rejects with this error whether the browser throws from `put()` itself or reports the failure later through the request's or transaction's error or abort events. In P-workspace-9, `reason` is the browser error's `message` (or its `name` if the message is empty) without a trailing full stop.
Promises:
- P-workspace-1: a record put, then the database closed and reopened, comes back equal.
- P-workspace-2: `all("session")` returns only sessions.
- P-workspace-3: a record containing a `key` property anywhere is rejected and nothing is stored.
- P-workspace-4: `recoverInterrupted` turns running and queued runs (in sessions and in prompt improvements) into stopped with the warning and keeps their text; other runs are untouched.
- P-workspace-8: `all()` with no kind returns every record; after `close()` a new `openWorkspace` sees the same data.
- P-workspace-9: when `put` fails (e.g. storage full), whether by throwing or through an error/abort event, it rejects with an error whose `message` is "Couldn't save: <browser's reason>." and whose `reason` is the browser's reason alone.
- P-workspace-5: when opening fails, the error is the plain sentence.
- P-workspace-6: `all("canon")` returns docs sorted by `order`, then `addedAt`.
- P-workspace-7: `persist` is called once when given, and opening works when it is missing or throws.

### `public/js/store/keys.js` (S5)
Signature: `createKeyStore({ local, session }) → { get(provider), getAll(), set(provider, key), clear(provider), remember(), setRemember(bool) }`.
- 1. Read `wmofm.rememberKeys` (default true); keys from `local` or `session` storage item `wmofm.keys` accordingly.
- 2. `set`: trim; empty → clear; save to the chosen storage.
- 3. `setRemember(false)`: move keys to `session` and delete the `local` item; `true`: move back.
Details: `get` for a provider with no key returns `undefined`. Switching remember back on moves keys to `local` and removes the `session` item.
Promises:
- P-keys-1: set then get returns the trimmed key; empty set clears it.
- P-keys-2: with remember off, `local` storage holds no key at all after any sequence of calls.
- P-keys-3: switching remember on and off keeps the keys and moves them.
- P-keys-4: absent providers are absent in `getAll()`, never `""`.
- P-keys-5: damaged JSON in storage gives no keys instead of a crash.

---

## Files in and out (S6, S11)

### `public/js/docx.js`
Signature: `readDocx(arrayBuffer) → Promise<{ text, note? }>`; it throws (any error) for a file it can't read, and `canon-reader.js` turns any throw into the damaged-.docx sentence with the file name.
- 1. Find the zip central directory; locate `word/document.xml`; inflate it with `DecompressionStream("deflate-raw")` (or take it as is if stored).
- 2. Walk the XML: paragraphs `w:p` → lines; `w:t` text; `w:tab` → `\t`; `w:br`/`w:cr` → `\n`; table cells one per line; text inside `w:ins` kept; `w:del` / `w:delText` and comments left out; inside `mc:AlternateContent` only `mc:Choice` is read (so text boxes aren't doubled); XML entities decoded.
- 3. Footnotes (`word/footnotes.xml`) and endnotes (`word/endnotes.xml`), when they have text, are added after the body under a line `--- Footnotes ---` / `--- Endnotes ---`, skipping Word's built-in separator notes.
- 4. Set `note` naming everything left out or changed: tracked deletions, comments, headers and footers (if the file has any), automatic list numbering (if any paragraph has `w:numPr`), and that footnotes/endnotes were moved to the end.
Details: `w:tab` becomes `\t` only inside a run (`w:r`); tab-stop settings are ignored. The text has no trailing newline. Notes come after the body as `\n\n--- Footnotes ---\n` then one line per note (its text trimmed of spaces at both ends), then the same for endnotes (footnotes first). When nothing was left out or moved, there is no `note` property. "Has headers/footers" means the zip has `word/header*.xml` or `word/footer*.xml` with any text.
Promises:
- P-docx-1: a real Word file made for the test gives its paragraphs, in order, exactly.
- P-docx-2: tabs, line breaks, tables, `&amp;` and Unicode come through as stated.
- P-docx-3: tracked deletions are left out and tracked insertions kept, with a note.
- P-docx-4: a file that isn't a zip, or has no `word/document.xml`, throws.
- P-docx-5: a text box stored as `mc:Choice` + `mc:Fallback` appears once.
- P-docx-6: footnote text appears after `--- Footnotes ---`, and the note says so; a file with headers, numbered lists or comments gets a note naming them, with the exact note parts from the Canon reading table.

### `public/js/canon-reader.js` (S6)
Signature: `readCanonFile(file) → Promise<S6 result>`.
- 1. Choose by extension (lower case): `.md`/`.markdown`/`.txt` → UTF-8 decode with `fatal: true`; `.docx` → `readDocx`; `.doc`, `.pdf` and anything else → the S6 error.
- 2. Remove a leading BOM; convert `\r\n`/`\r` to `\n`; nothing else.
- 3. Empty or whitespace-only text → the S6 error. Return name, text, chars, words.
Details: `chars` is the string's `length`; `words` is `wordCount(text)` from `core/text.js`. `<file>` in sentences is the full file name with extension.
Promises:
- P-reader-1: a .md or .txt file's text comes back identical except BOM and line endings.
- P-reader-2: .docx goes through `readDocx`.
- P-reader-3: .pdf, .doc, other types, empty, non-UTF-8 and damaged .docx files each give their exact sentence and `ok:false`.
- P-reader-4: a 5 MB file comes back whole (length checked).

### `public/js/files.js` (S11)
Signatures: `makeBackup(records, savedKeys, now) → string`; `readBackup(text, existingIds) → S11 importResult`; `makeChecksFile(checks, savedKeys) → string`; `readChecksFile(text, existingNames, now) → S11 importResult` (records are new S4 check records); `sessionToMarkdown(session, savedKeys) → string`; `containsKey(text, savedKeys) → boolean` (keys shorter than 8 characters are ignored).
- 1. Make the S11 object, `JSON.stringify` with 2-space indent, then refuse (throw the plain sentence) if `containsKey`.
- 2. Read: parse JSON, check `app`, `kind`, `version`, validate each record's required fields; any problem → `{ok:false, error}` naming it, and nothing imported.
- 3. Markdown export in the S11 order, with a status line for every run that isn't complete; then refuse if `containsKey`.
Details: `existingIds` and `existingNames` are arrays. In the damaged-record sentence `<n>` counts from 1 and `<what is missing>` is "no <field>" for the first missing required field. "(not found in draft)" goes at the end of the finding's quote line. Imported checks have `starter: false` and no `starterId`. A backup record with a missing `kind` is damaged as "no kind"; an unknown `kind` is damaged as "unknown kind <kind>".
Promises:
- P-files-1: a backup read back gives the same records.
- P-files-2: if any saved key's value is inside the output, `makeBackup`, `makeChecksFile` and `sessionToMarkdown` refuse with a plain sentence.
- P-files-3: `makeBackup`'s parsed output has exactly the keys `app`, `kind`, `version`, `exportedAt`, `records`, and `records` deep-equals the records given.
- P-files-4: wrong app, wrong kind, newer version, broken JSON each give `ok:false` with a sentence, and no records.
- P-files-5: `readBackup` reports which ids already exist, so the app can ask before replacing.
- P-files-6: imported checks get new names with " (2)" when the name is taken.
- P-files-7: session Markdown has the sections in S11 order, draft and critique text unchanged, and "(not found in draft)" next to findings S9 couldn't find, "(about something missing)" for empty quotes.
- P-files-8: a cut-off, blocked, stopped or failed draft gets its S11 status line in the Markdown.

---

## Actions: what the buttons do

### `public/js/session.js`
For: pure changes to a session object, so the screens stay simple.
Signatures: `newSession(prompt, now) → session`; `newRun(provider, model, now, canonSent) → run`; `addModelDraft(session, run) → {session, draft}`; `addOwnDraft(session, text) → {session, draft}`; `addRevision(session, fromDraftId, usedIds, run) → {session, draft}`; `removeDraft(session, draftId) → session`; `addCritique(session, draftId, run)`, `addCheck(session, draftId, check, run)`, `addCompare(session, draftIds, blind, run)` → session; `findRun(session, runId) → run | null`; `updateRun(session, runId, event, now) → session`; `setCheckParsed(session, runId, parsed, located) → session`; `applyRunEvent(run, event) → run`; `feedbackFor(session, usedIds) → feedback[]`.
- 0. `newSession`: title = first 60 characters of the prompt with line breaks turned into spaces, or "Untitled session" if empty.
- 1. New drafts get `labelFor(session.nextLabelIndex)`, then `nextLabelIndex` goes up by one (labels are never reused, even after `removeDraft`).
- 2. `applyRunEvent`: queued → status queued; started → running; text appends; retrying keeps status running and sets warning "Retrying: <event.result.message>"; done copies exactly `status, text, usage, stopReason, servedModel, ms, warning` and `error` when present (nothing else).
- 3. `updateRun` finds the run anywhere in the session (a draft's run, critiques, checks' runs, compares) by id, applies the event, and for a draft's run sets `draft.text = run.text`; updates `updatedAt`.
- 3b. `feedbackFor`: for each used id in order: a critique run → `{source: "Critique by <Label> (<model>)", text}`; a check result → `{source: "Check: <name> (<Label>)", text}` where text is one block per finding `Quote: {quote}\nProblem: {issue}\nFix: {fix}`, blocks joined by `\n\n` (no verdict or summary), leaving out findings whose quote was not found in the draft (an empty quote is kept, written as `Quote: (about something missing)`). `<Label>` is the registry label.
- 4. Never changes a draft's text once complete; a revision is always a new draft with `revisedFrom`.
Details: `newRun` starts with status `queued`, empty text. Titles: line breaks (`\r\n`, `\n`, `\r`) become spaces first, then the first 60 characters are taken. `removeDraft` keeps comparisons (they stay as they were).
Promises:
- P-session-1: labels go A, B, C… and are not reused after a draft is deleted.
- P-session-2: every function returns a new object and leaves its input unchanged.
- P-session-3: `addRevision` never changes the original draft and sets `revisedFrom` with the used ids.
- P-session-4: `applyRunEvent` over a whole fixture's events gives the final run with the full text.
- P-session-5: every session produced matches the S4 session schema.
- P-session-6: `updateRun` reaches runs in all four places, and keeps `draft.text` equal to its run's text after every event.
- P-session-7: `feedbackFor` leaves out findings located as not found, and keeps empty-quote findings.
- P-session-8: `removeDraft` removes the draft and its results; the next draft still gets a new label.

### `public/js/actions.js`
For: what each Studio and Sessions button does, start to finish: build the task, call the models, save as results arrive. It is the only writer of session records and the prompt record while the app runs, so parallel runs never overwrite each other.
Signature: `createActions({ caller, keys, workspace, getSettings, updateSettings, now, clock, setTimer, clearTimer, frame, onChange, onSave }) → { load(), reload(), restore(records), liveCount(), state(), setPrompt(text), setOwnDraftBox(text), openSession(id), renameSession(id, title), deleteSession(id), improve(providers), usePrompt(runId), undoPrompt(), draft(providers, { newSession }), ownDraft(text), critique(draftIds, providers), compare(draftIds, providers, blind), check(draftIds, checkIds, providers), revise(draftId, usedIds, provider), removeDraft(draftId), rerun(runId), stop(runId), stopAll() }`.
- `getSettings()` returns the current settings record and is read at the moment each call starts, so a model or limit changed in Settings is used by the next call (F3). `updateSettings(fn)` is the single way settings are changed (owned by app.js); actions uses it only to set `studio.openSessionId`.
- `frame(fn)` schedules `fn` for the next animation frame (in tests, a fake). `onChange({ runIds, recordIds })` is called after each change, batched through `frame`, naming the runs and records that changed. `onSave(state)` is called with `"saving"`, `"saved"`, or `{ error: "<sentence>" }`.
- `state()` → `{ prompt: promptDraft record, session: open session or null, sessions: [{ id, title, createdAt, drafts: count }] }`.
- `load()` reads the prompt record, the session list and the open session. `reload()` drops everything held in memory (after stopping nothing: it refuses with "Stop the running calls first." while any run is live) and calls `load()`; used after a restore.
- Every action returns a promise of `{ ok: true }` or `{ ok: false, error: "<sentence from the actions table below>" }` and never throws. Actions that start calls resolve as soon as their runs are added, saved and started (not when the calls finish).
- `restore(records)`: refuses with "Stop the running calls first." if `liveCount() > 0`, before writing anything. Otherwise applies the settings record with `updateSettings(() => restored)`, writes every other record to the workspace, and calls `reload()`. `liveCount()` = number of runs queued or running.
Steps:
- 1. Check the inputs (actions table below); check every chosen provider has a key, in the order the providers were passed; if anything is missing, start nothing and return the sentence.
- 2. Load the active canon docs (sorted as S4 says); `formatCanon`; record `canonSent` on each run.
- 3. Add the runs to their session (or the prompt record for improve) and save, then start all calls at once through `caller.call`, each with the provider's settings from `getSettings()` and `callId` = run id.
- 4. Keep every session that has a live run in memory in a map (session id → session), not just the open one. Each event goes to the session that owns its run (`session.updateRun`), even if another session is open now. Save at most every 500 ms per record (timed with `clock`/`setTimer`) and always on `done`; saves of one record are queued one at a time so the newest state always wins. A failed save calls `onSave({ error })` with the save-failure sentence, filling `<reason>` from the rejection's `reason` field, and the next change tries again.
- 5. `draft(providers, {newSession})`: with `newSession` true (Generate drafts) a new session is made from the prompt box, saved, and set as open with `updateSettings`; with false (More drafts) the drafts are added to the open session using its own prompt.
- 6. `improve`: results replace the prompt record's `improvements`. `rerun` of an improvement adds a new one beside it. `usePrompt(runId)` saves the old text in `previous` and puts the result in the box; `undoPrompt` puts `previous` back.
- 7. Check runs: on done with status `complete` only, `readFindings`, then `locateQuote` for each finding, saved with `setCheckParsed`. Any other status leaves `parsed` null, so a cut-off or failed check never shows a verdict.
- 8. `revise`: a model draft is revised by its own provider and model; my own draft by the provider passed in. The feedback is `feedbackFor(session, usedIds)`.
- 9. `rerun(runId)`: runs the same task again as a new run placed next to the old one (a draft gets a new column with a new label and the same author; a critique, check, compare or improvement is added beside the old one). The old run is never changed.
- 10. `stop(runId)` / `stopAll()` pass to the caller; they work for every kind of run.
- 11. `renameSession` and `deleteSession` change the in-memory copy (if held) and the saved record together; deleting a session with live runs stops them first.
Details: revise uses the draft's own provider and model, with that provider's current effort, max length and temperature from settings. Every rerun sets `rerunOf` to the old run's id and rebuilds the same task from the same inputs with the current canon. `updateSettings(fn)`: `fn` gets a copy and returns the new settings. `runIds` and `recordIds` are arrays. Text inputs are trimmed before the empty check. When several inputs are wrong, the first sentence in the actions table order is returned. A critique makes one run per selected draft per chosen provider; a check one per draft per check per provider.
Promises:
- P-actions-1: drafting with 4 providers starts 4 calls without waiting for any to finish, and one provider failing still leaves the other three complete.
- P-actions-2: every call gets the full canon block of the active docs, in S4 order, and the run records which docs went with their sizes.
- P-actions-3: a missing key starts no calls and returns the plain sentence.
- P-actions-4: after each `done`, the saved session matches S4 and holds the final text; with four runs finishing at the same moment, all four final texts are in the saved session.
- P-actions-5: a check result holds the parsed findings and a location for each; a quote not in the draft is located as not found.
- P-actions-6: revise adds a new draft, uses the original draft's own provider and model, and never changes the original.
- P-actions-7: no function calls the caller unless it was called itself (nothing runs on create or on load).
- P-actions-8: compare with blind true sends a prompt with no model names.
- P-actions-9: a model, effort, max length or temperature changed in settings between two calls is used by the second call's request.
- P-actions-10: canon text edited and saved is what the next call sends; a doc switched off is not sent.
- P-actions-11: `rerun` works for all five run kinds, adds a new run, and leaves the old one unchanged.
- P-actions-12: `stop` works on a running critique, check, compare and improvement, not only drafts.
- P-actions-13: Generate drafts makes a new session and sets it as open; More drafts adds to the open one with new labels.
- P-actions-14: usePrompt then undoPrompt restores the exact old prompt text.
- P-actions-15: start drafts in session 1, then Generate drafts again (session 2 opens) before session 1's runs finish: session 1 still gets all its final texts, saved.
- P-actions-16: renaming or deleting a session that holds live runs is not undone by later run events.
- P-actions-17: each input problem in the actions table returns its sentence and starts no calls.
- P-actions-18: a failing save calls `onSave({ error })` with the save-failure sentence, and a later successful save calls `onSave("saved")`.
- P-actions-19: `onChange` names the ids of the runs that changed.
- P-actions-20: a check run that ends cut off has `parsed: null`.
- P-actions-21: `restore` with a live run writes nothing; with none, the restored settings, prompt and sessions are what `getSettings()` and `state()` return afterwards.
- P-actions-22: every action that starts calls resolves before any of its calls finish.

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
Signature: `h(tag, props, ...children) → Element`; `clear(el)`; `text(str) → Text`. Props: `class`, `dataset`, `testid` (sets `data-testid`), `on<event>` listeners, `html` (see step 3), and any other property set as an attribute.
- 1. Create elements; set properties and `on*` listeners from props.
- 2. Children: strings become text nodes (never HTML), arrays flatten, null/false skipped.
- 3. The only way HTML enters the page is `h("div", { html: safeMarkdown(x) })`: `html` must be a frozen object with a string `__safeHtml` (from `markdown.js`); anything else throws "html must come from safeMarkdown".
Promises:
- P-dom-1: a string child with `<b>` shows as text.
- P-dom-2: `html` given as a plain string or an unfrozen object throws; given as `safeMarkdown(x)` output, it is inserted.
- P-dom-3: `testid: "x"` sets `data-testid="x"`.

### `public/js/ui/settings.js`, `canon.js`, `checks.js`, `sessions.js`, `studio.js`
For: one screen each. Each exports `render(container, ctx)` where `ctx = { actions, caller, keys, workspace, getSettings, updateSettings(fn), go(view) }`, and re-renders only its own container. The studio also exports `update({ runIds, recordIds })`: it redraws only the named runs' parts, but redraws the whole studio when a run id isn't on screen yet, when `recordIds` contains the open session or the prompt record, and after every action it started resolves. Labels and `data-testid`s are exactly those in `06b-ui-contract.md`. Sessions are renamed and deleted only through `actions`; settings are changed only through `updateSettings`; the settings screen restores through `actions.restore(records)` (after the confirm box when `replacingIds` isn't empty).
Saving while typing: the prompt box, own-draft box, check name and instructions, canon name and canon text while editing, and every settings field are saved within 1 second of the last keystroke (no Save button needed; the canon editor's button is "Done" and closes it). Leaving a screen, closing or reloading the tab (`pagehide`, and `visibilitychange` to hidden) saves anything pending at once.
- settings: per provider: key box (shows `…1234` once saved), Test key (calls `caller.listModels`, shows "Key works: N models" or the error message and action), model picker filled from the list with free typing allowed, effort, temperature (hidden for Claude), max length, calls at once; "Remember keys on this computer"; Backup and Restore buttons.
- canon: drop zone and file picker (several files), list of docs with on/off, rename, view/edit text, delete with confirm; shows chars and words and the reader's note (saved on the canon record as `note`); total size of active canon.
- checks: list, New, edit name and instructions, Copy, Delete with confirm, Restore starter checks, Import and Export.
- sessions: list newest first with title, date and draft count; Open; Rename; Delete with confirm; Export Markdown.
- studio: prompt box, Improve with chips per provider and "Use this prompt" / Undo; Generate drafts and More drafts with provider chips; draft columns (label, author, model, status, words, time, tokens, "Canon sent: N documents, X characters", warning in plain words, Stop, Run again, Delete); Add my own draft (box saved as you type); Critique / Compare (blind toggle) / Run checks with check picker; every critique, check, compare and improvement shows its own status, Stop and Run again; findings list per draft with severity, quote, problem, fix, and a "not found in draft" or "about something missing" tag; clicking a found finding highlights it in the draft (`<mark>` placed with S9 positions over plain text); Revise from selected whole critiques and check results.
- While runs stream, the studio redraws at most once per animation frame and only the columns whose runs changed; it never rebuilds the prompt box or the own-draft box while someone is typing in them.
Steps (all screens): 1. read state; 2. build with `h()`; 3. wire buttons to `actions` / `workspace` / `keys`; 4. on change, save and re-render the screen.
Details: "Make a copy" names the copy "<name> (copy)". Counts use the singular for one ("1 document", "1 draft", "1 word"). Renaming a session saves on Enter or when the box loses focus. A draft I wrote has no run, so its column has no status, meta, canon, Stop or Run again parts; its title shows "Draft E · Me". At 1280 px wide or more, up to four draft columns sit in one row. Times in `X-meta`: under 10 s with one decimal ("4.2 s"), otherwise whole seconds ("41 s").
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
- P-ui-14: after reload, the prompt, improvements, own-draft box, canon (including an edit typed less than a second before leaving the screen), checks (including an edit with no button pressed), settings, sessions and all results are back; a run that was streaming shows "Closed while running".
- P-ui-15: Backup, then clear, then Restore gives back everything, and the backup file contains no key.
- P-ui-16: no request leaves the page except to the four provider hosts and the local server, and a provider request happens only after an action button press (network log checked over the whole e2e run). Action buttons are the buttons that start model calls or tests: Test key, Improve prompt, Generate drafts, More drafts, Critique, Compare, Run checks, Revise with selected, Run again. Opening a screen, toggling a chip or ticking a box never makes a provider request.
- P-ui-17: every error shown has a "what to do" sentence.
- P-ui-20: each model result shows how much canon was sent with it.
- P-ui-21: text typed in the own-draft box survives four drafts streaming and a reload.
- P-ui-22: Run again and Stop exist on critiques, checks, compares and improvements, and work.
- P-ui-23: Revise on my own draft asks which model to use.
- P-ui-24: opening the app in a second tab shows "Already open in another tab. Close this tab and use the other one." and does nothing else (no saving, no calls).
- P-ui-25: when saving fails, `save-status` shows the save-failure sentence.
- P-ui-26: Backup, clear, Restore gives six starter checks, not twelve.
- P-ui-27: an edit in the prompt box followed by a reload within 200 ms is still there after the reload.
- P-ui-28: over the whole e2e run, no console message contains any test key.
(In the e2e test, "clear" means opening the app in a new browser context, which starts with empty storage.)
- P-ui-18: checks screen: create, edit, copy, delete, import, export, restore starters all work and persist.
- P-ui-19: sessions screen: open, rename, delete, export Markdown.

### `public/js/app.js`
For: starts the app, owns the settings record, and switches screens.
- 1. Ask for the lock: `navigator.locks.request("write-me-or-fight-me", { ifAvailable: true }, cb)`. If not granted, show `fatal` with "Already open in another tab. Close this tab and use the other one." and stop. Otherwise everything below runs inside the lock (held until the tab closes).
- 2. `openWorkspace(indexedDB, { persist: () => navigator.storage.persist() })` (show `fatal` with the plain error if it fails), then `recoverInterrupted()`.
- 3. First run (no settings record): create default settings (registry defaults, maxTokens 32000, concurrency 2, all four providers chosen everywhere, blindCompare true), the empty prompt record, and the six starter checks with fixed ids `starter-<starterId>` (so a restore never doubles them; "Restore starter checks" puts back missing ones with the same ids).
- 4. Settings owner (a restore goes through `actions.restore`, which uses `updateSettings`): hold the settings record in memory; `getSettings()` returns it; `updateSettings(fn)` applies `fn` to a copy, keeps it, and saves it (queued like actions' saves).
- 5. Create `keys = createKeyStore({ local: localStorage, session: sessionStorage })`; `caller = createCaller({ fetch: (...a) => window.fetch(...a), sleep: (ms) => new Promise(r => setTimeout(r, ms)), clock: () => Date.now(), setTimer: (f, ms) => setTimeout(f, ms), clearTimer: (t) => clearTimeout(t), getConcurrency: (p) => getSettings().providers[p].concurrency })`; `actions = createActions({ caller, keys, workspace, getSettings, updateSettings, now: () => new Date().toISOString(), clock: () => Date.now(), setTimer: (f, ms) => setTimeout(f, ms), clearTimer: (t) => clearTimeout(t), frame: (f) => requestAnimationFrame(f), onChange, onSave })`, then `actions.load()`.
- 6. Route by `location.hash` (`#studio`, `#canon`, `#checks`, `#sessions`, `#settings`), defaulting per P-ui-1; render the screen into `view`. `onChange` calls the studio's `update({ runIds, recordIds })` when the studio is showing; `onSave` sets `save-status`.
Promises: covered by P-ui-1, P-ui-14, P-ui-16, P-ui-24, P-ui-25, P-ui-26.

---

## Tests (step 10 writes these; the builders never see them)

- `tests/unit/*.test.js`: one file per logic file above, using `node:test`. Fakes for fetch, storage, IndexedDB (a small in-memory one in `tests/helpers/fake-idb.js`), clock and sleep.
- `tests/e2e/run.mjs`: starts `server.js` on a spare port, opens Chromium with Playwright, answers every provider host with `page.route` using the `contracts/fixtures/` streams, and walks P-ui-1 to P-ui-26. Saves screenshots to `test-output/`. Playwright is loaded with `createRequire(import.meta.url)("playwright")`; if it can't be found, it prints "The end-to-end test needs Playwright (npm i -g playwright)." and exits 1.
- The promises for `ui/dom.js` (P-dom-*) and the screens need a real browser, so they are tested inside the e2e run (dom.js is loaded into the page and checked there). Files 27 to 32 are therefore proved together when `app.js` (33) is built; until then their tests count as "not run yet", not as passing.
- `tests/helpers/schema.js`: a small JSON Schema checker covering the keywords the contracts use (no package), so tests can say "matches S4".

## Messages (the plain words, in one place)

Each file uses these sentences exactly.

### Call errors and warnings (`errors.js`, `stream.js`)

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

### Canon reading (`canon-reader.js`, `docx.js`)

| When | Sentence |
| --- | --- |
| .pdf | "<file> is a PDF, which can't be read. Save it as .docx or .txt and upload that." |
| .doc | "<file> is an old Word file (.doc). Open it in Word, save it as .docx, and upload that." |
| other type | "<file> isn't a file type the app can read. Use .md, .txt or .docx." |
| empty | "<file> has no text in it." |
| not UTF-8 | "<file> isn't saved as UTF-8 text. Open it, save it as UTF-8, and upload it again." |
| damaged .docx | "<file> looks damaged and couldn't be opened as a Word file." |
| note, joined with a space in this order, only the parts that apply | "Tracked deletions were left out." "Comments were left out." "Headers and footers were left out." "Automatic list numbers were left out (the list text is kept)." "Footnotes were moved to the end." "Endnotes were moved to the end." |

### Actions (`actions.js`)

| When | Sentence |
| --- | --- |
| no provider chosen | "Pick at least one model first." |
| missing key | "Add a <Label> key in Settings first." (first missing provider) |
| empty prompt for Generate drafts or Improve | "Write a scene request first." |
| More drafts, own draft, critique, compare, check or revise with no session open | "Generate drafts or open a session first." |
| own draft empty | "The draft is empty." |
| nothing selected for critique or checks | "Pick at least one draft first." |
| compare with fewer than 2 drafts | "Pick at least two drafts to compare." |
| checks with no check picked | "Pick at least one check first." |
| revise with nothing picked | "Pick at least one critique or check result to revise from." |
| reload while runs are live | "Stop the running calls first." |
| save failed (`onSave`) | "Couldn't save: <reason>. Your latest changes aren't saved yet. Free up disk space, or download a backup from Settings." |

### App (`app.js`)

| When | Sentence |
| --- | --- |
| second tab | "Already open in another tab. Close this tab and use the other one." |

### Findings and files (`findings.js`, `files.js`)

| When | Sentence |
| --- | --- |
| check reply unreadable (S8 `error`) | "The model didn't reply in the findings format, so its findings can't be shown. Its reply is below; press Run again to retry." |
| a download would contain a key | "This file would contain one of your API keys, so it wasn't saved. Remove the key from the text it appears in, then try again." |
| import: not JSON | "This file isn't a Write Me or Fight Me file (it isn't JSON). Pick the .json file the app saved." |
| import: wrong app or kind | "This isn't a Write Me or Fight Me <backup / checks file>. Pick the right file." |
| import: newer version | "This file was made by a newer version of the app. Update the app, then import it." |
| import: damaged record | "Item <n> in this file is damaged (<what is missing>), so nothing was imported." |
