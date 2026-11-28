# Step 3: Seams

A seam is a place where one part of the app hands data to another. Each one gets a contract in step 5. "Outside service" means something on the internet the seam talks to.

Architecture this assumes: a browser app with no build step (plain JavaScript modules), started by a small local Node.js server that serves the page and relays model calls. Approved in step 2 (Node.js install is OK).

## Outside services

| Service | Used for | Seams |
| --- | --- | --- |
| Anthropic API (api.anthropic.com) | Claude: generation (streamed), model list | S3a |
| OpenAI API (api.openai.com) | OpenAI: generation (streamed, Responses API), model list | S3b |
| Google Gemini API (generativelanguage.googleapis.com) | Gemini: generation (streamed), model list | S3c |
| xAI API (api.x.ai) | Grok: generation (streamed, chat completions), model list | S3d |

Nothing else goes over the network. No analytics, fonts or libraries are loaded from the internet.

## Seams

| # | From → To | What crosses | Outside service | Features | Failures it guards |
| --- | --- | --- | --- | --- | --- |
| S1 | Browser → local server | Page files; `/api/ping`; relayed provider calls `/api/{provider}/...` | All four, through the relay | F1, F2, F7 | 1, 7 |
| S2 | App actions → model caller | One call request (provider, model, key, instructions, canon, user text, limits) → streamed text pieces, then a final result or a typed error | None directly | F2, F3, F6, F7, F9, F10, F12, F15 | 2, 3, 6 |
| S3a–d | Model caller → each provider | That provider's request body, its stream format, its error body, its model list | One each | F2, F3, F7 | 1, 3 |
| S4 | App → saved workspace (browser database) | Settings, canon docs, checks, sessions with all drafts and results | None | F4, F5, F11, F14 | 5 |
| S5 | App → saved keys (browser storage, kept apart from S4) | The four API keys and the "remember" choice | None | F2 | 1 |
| S6 | Canon file → text reader | A .md, .txt or .docx file → its name and full text, or a plain error | None | F4 | 2 |
| S7 | App actions → prompt builder | A task (draft, improve, critique, compare, check, revise) plus its inputs → the instructions and user text sent to a model | None | F6, F7, F9, F10, F12, F15 | 2, 4 |
| S8 | Check reply → findings reader | A model's raw check reply → verdict, summary, findings | None | F12 | 4 |
| S9 | Finding quote → draft locator | A quoted phrase + the draft → its exact position in the draft, or "not found" | None | F13 | 4 |
| S10 | Critique text → page | Model-written Markdown → safe display (no model text can run as code) | None | F9, F10 | — |
| S11 | Workspace → files | Session → Markdown export; workspace → backup file; backup file → workspace; checks → checks file and back | None | F11, F14 | 1, 5 |
| S12 | Windows launcher → local server | Double-click → server running → browser opened | None | F1 | 7 |

## Notes

- S2 is the only door to the outside. Everything that calls a model goes through it, which is how failure 6 (one model blocks the rest) and failure 8 (calls nobody asked for) are guarded in one place.
- S4 and S5 are separate on purpose: backups and exports read only S4, so a key can't end up in one (failure 1).
- S8 and S9 together guard failure 4: a finding whose quote isn't in the draft must come back from S9 as "not found", never as a highlight.
