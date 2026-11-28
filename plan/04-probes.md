# Step 4: Probes of the real services

Raw answers are saved in `plan/probes/`. Keys never appear in them.

## Done: free calls that change nothing (Nov 28, 2026)

File: `probes/keyless-2026-11-28.json`. Calls with no key and with a made-up key, plus browser permission (CORS) checks.

What they showed, which the contracts in step 5 must follow:

| Finding | Why it matters |
| --- | --- |
| A wrong key is not always status 401. Anthropic and OpenAI answer 401; Gemini answers 400 with reason `API_KEY_INVALID`; xAI answers 400 with code `invalid-argument` and "Incorrect API key". With no key at all, Gemini answers 403. | "Check your API key" can't be decided by status code alone. The error reader must look at the body too. |
| Error bodies differ: Anthropic `{type, error:{type, message}}`; OpenAI `{error:{message, type, code}}`; Gemini `{error:{code, message, status, details}}`; xAI `{code, error: "<text>"}` (error is a plain string). | One error reader per provider shape. |
| OpenAI sends JSON error bodies labelled `text/plain`. Gemini's streaming endpoint sends its JSON error body labelled `text/event-stream`. | Read error bodies by trying JSON first, whatever the label says. |
| All four allow calls straight from a web page at http://localhost:5177 (CORS preflight returns 200 and allows the headers we send). Anthropic needs the `anthropic-dangerous-direct-browser-access` header, and allows it. | The local server does not have to relay calls for CORS reasons. Decide in step 6 whether to keep the relay anyway. |

## Still to do: calls that need real keys (cost money)

Needs Trizzy's keys and permission. Planned calls, about 12 in all, each capped at a tiny output size (estimated total under $0.10):

1. List models with each real key (free).
2. One short streamed reply per provider, to save the real stream format, usage numbers and stop reason.
3. One reply per provider cut off by a tiny length limit, to save what "cut off" looks like (failure 3).
4. One call per provider with a model name that doesn't exist, to save that error.

Not probed on purpose: refusals (can't be triggered safely on demand). Their shape is taken from each provider's documentation and marked "from docs, not probed" in the contracts.
