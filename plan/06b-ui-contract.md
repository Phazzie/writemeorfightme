# Step 6b: UI contract

The end-to-end test finds things only by these `data-testid`s and labels. Builders of the screens must use them exactly. `<p>` is a provider id (anthropic, openai, gemini, xai); `<L>` is a draft label (A, B, …); `<id>` is a record or run id. Visible labels are in quotes.

## Shell (`index.html`, `app.js`)

| testid | What | Label / content |
| --- | --- | --- |
| `nav-studio`, `nav-canon`, `nav-checks`, `nav-sessions`, `nav-settings` | nav links (`href="#studio"` …) | "Studio", "Canon", "Checks", "Sessions", "Settings" |
| `view` | the `<main>` holding the screen; has `data-view="<name>"` | — |
| `save-status` | status line | "Saved" / "Saving…" / the plain error |
| `fatal` | full-screen error when the workspace can't open, or the app is open in another tab | the S4 sentence, or the second-tab sentence |

## Settings

| testid | What | Label / content |
| --- | --- | --- |
| `provider-<p>` | one card per provider | heading "Claude (Anthropic)", "OpenAI", "Gemini (Google)", "Grok (xAI)" |
| `key-input-<p>` | password input | placeholder from registry `keyLooksLike` |
| `key-save-<p>` | button | "Save key" |
| `key-saved-<p>` | shows the saved key's last four | "Saved key …1234" |
| `key-clear-<p>` | button | "Remove key" |
| `key-test-<p>` | button | "Test key" |
| `key-result-<p>` | result line; `data-state="ok"` or `"error"` | "Key works: N models" or error message + action |
| `model-<p>` | text input with a `<datalist>` of tested models | label "Model" |
| `effort-<p>` | select (first option "Default") | label "Effort" |
| `temperature-<p>` | number input, blank = default; not shown for Claude | label "Temperature" |
| `maxtokens-<p>` | number input | label "Max length (tokens)" |
| `concurrency-<p>` | number input 1–8 | label "Calls at once" |
| `remember-keys` | checkbox | "Remember keys on this computer" |
| `backup-download` | button | "Download backup" |
| `backup-restore` | file input (accept .json) | label "Restore from backup" |
| `confirm-replace` / `confirm-cancel` | buttons on the confirm box | "Replace N items" / "Cancel" |
| `import-result` | message after a restore or import | "Added N, replaced N." or the error |

## Canon

| testid | What | Label / content |
| --- | --- | --- |
| `canon-upload` | file input (multiple, accept .md,.markdown,.txt,.docx) inside a drop zone | "Drop canon files here, or choose files" |
| `canon-upload-error` | message for a file that couldn't be read | the S6 sentence |
| `canon-doc-<id>` | one row per doc | — |
| `canon-name-<id>` | text input | the doc's name |
| `canon-on-<id>` | checkbox | "Send with every call" |
| `canon-size-<id>` | size | "12,345 characters, 2,100 words" |
| `canon-note-<id>` | reader note, if any | the S6 note |
| `canon-view-<id>` | button | "View / edit" |
| `canon-text-<id>` | textarea while editing | the full text |
| `canon-save-<id>` | button that closes the editor (the text is already saved within 1 s of typing) | "Done" |
| `canon-delete-<id>` | button | "Delete" (then `confirm-replace`-style box with `confirm-delete` / `confirm-cancel`, "Delete" / "Cancel") |
| `canon-total` | active canon size | "Active canon: N documents, X characters" |

## Checks

| testid | What | Label / content |
| --- | --- | --- |
| `check-new` | button | "New check" |
| `check-item-<id>` | list row | the check's name |
| `check-name` | text input of the selected check (saved within 1 s of typing) | label "Name" |
| `check-instructions` | textarea of the selected check | label "What to look for" |
| `check-copy` / `check-delete` | buttons | "Make a copy" / "Delete" (confirm with `confirm-delete`) |
| `checks-restore` | button | "Restore starter checks" |
| `checks-export` | button | "Export checks" |
| `checks-import` | file input | label "Import checks" |

## Sessions

| testid | What | Label / content |
| --- | --- | --- |
| `session-item-<id>` | row | title, date, "N drafts" |
| `session-open-<id>` / `session-rename-<id>` / `session-delete-<id>` / `session-export-<id>` | buttons | "Open" / "Rename" / "Delete" / "Export Markdown" |
| `session-title-input` | input shown while renaming; saves on Enter or blur | — |

## Studio

| testid | What | Label / content |
| --- | --- | --- |
| `prompt` | textarea | label "Scene request" |
| `improve-chip-<p>`, `draft-chip-<p>`, `review-chip-<p>` | toggle buttons with `aria-pressed`; saved to settings `studio.improveWith`, `studio.draftWith`, `studio.reviewWith` | provider label |
| `improve` | button | "Improve prompt" |
| `improvement-<id>` | one improved-prompt result (a run, see Run below) | — |
| `use-prompt-<id>` | button | "Use this prompt" |
| `undo-prompt` | button, only after a replacement | "Undo prompt replacement" |
| `generate` | button | "Generate drafts" |
| `more-drafts` | button, only with a session open | "More drafts" |
| `action-error` | message when an action returns `ok:false` | the sentence |
| `draft-<L>` | one column per draft; `data-status` = run status | — |
| `draft-<L>-title` | heading | "Draft A · Claude (claude-opus-5-5)" or "Draft E · Me" |
| `draft-<L>-text` | the draft text (plain text, `white-space: pre-wrap`); highlights are `<mark data-testid="highlight">` | — |
| `draft-<L>-delete` | button | "Delete" (confirm with `confirm-delete`) |
| `draft-<L>-revise` | button | "Revise" |
| `revise-pick-<id>` | checkbox next to each critique (`<id>` = run id) and check result (`<id>` = `checkResult.id`) in that column, while revising | — |
| `revise-model` | select, only for my own draft | provider labels |
| `revise-go` | button | "Revise with selected" |
| `own-draft-open` | button | "Add my own draft" |
| `own-draft-text` | textarea | — |
| `own-draft-save` | button | "Add draft" |
| `select-draft-<L>` | checkbox on each column | "Use" |
| `critique` | button | "Critique selected drafts" |
| `compare` | button | "Compare selected drafts" |
| `blind` | checkbox, checked by default | "Hide which model wrote each draft" |
| `check-pick-<checkId>` | checkbox per check | the check's name |
| `run-checks` | button | "Run checks" |
| `compare-<id>` | one comparison result (a run) | — |
| `critique-<id>` | one critique (a run), inside its draft column | — |
| `checkresult-<id>` | one check result (a run plus findings), inside its draft column; `<id>` is `checkResult.id`, and its run parts use the prefix `checkresult-<id>` too (Stop / Run again act on `checkResult.run.id`) | — |
| `verdict-<id>` | verdict badge of a check result; `data-verdict` | "Pass" / "Minor problems" / "Major problems" / "Fail" |
| `finding-<id>-<n>` | one finding (n from 0); `data-found="true|false|missing"` | quote, problem, fix, severity |
| `finding-tag-<id>-<n>` | tag on a finding that isn't found | "not found in draft" / "about something missing" |
| `findings-unreadable-<id>` | shown when S8 gave ok:false | the S8 sentence, then the raw reply |
| `stop-all` | button, while anything runs | "Stop all" |

### Run (every draft, improvement, critique, compare and check result has these, prefixed by its own testid `X`, and all of them are inside the element whose testid is `X`)

| testid | What | Label / content |
| --- | --- | --- |
| `X-status` | status; `data-status` = queued, running, complete, cut_off, blocked, stopped, error | "Waiting", "Writing…", "Done", "Cut off", "Blocked", "Stopped", "Failed" |
| `X-meta` | when done | "1,234 words · 41 s · 2,100 in / 1,800 out tokens" (plus "· 1,500 cached" when cacheRead > 0) |
| `X-canon` | canon sent | "Canon sent: 2 documents, 412,000 characters" or "No canon sent" |
| `X-warning` | warning, when present | the warning sentence |
| `X-error` | error, when present | error message, then action, then detail in smaller text |
| `X-stop` | button while queued or running | "Stop" |
| `X-rerun` | button when not running | "Run again" |
| `X-body` | the result text (critiques and compares as formatted Markdown via `safeMarkdown`; improvements as plain text) | — |
