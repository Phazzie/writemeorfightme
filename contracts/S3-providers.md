# S3a–d: model caller → each provider

Source of each fact: **probe** = seen in `plan/probes/keyless-2026-11-28.json`; **docs** = from the provider's documentation, not yet seen live (Trizzy chose to skip paid probes on Nov 28). Every **docs** row is checked first at step 21 (flip to real services). Sample replies in `fixtures/` follow these rows.

All calls go straight from the browser to the provider's host (all four allow it: **probe**). The key goes only in that provider's own auth header, never in a URL.

## Requests

| | Anthropic | OpenAI | Gemini | xAI |
| --- | --- | --- | --- | --- |
| Generate | `POST https://api.anthropic.com/v1/messages` | `POST https://api.openai.com/v1/responses` | `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse` | `POST https://api.x.ai/v1/chat/completions` |
| List models | `GET /v1/models?limit=1000` | `GET /v1/models` | `GET /v1beta/models?pageSize=1000` | `GET /v1/models` |
| Auth header | `x-api-key`, plus `anthropic-version: 2026-10-21` and `anthropic-dangerous-direct-browser-access: true` | `authorization: Bearer <key>` | `x-goog-api-key` | `authorization: Bearer <key>` |
| All headers, generate | `content-type: application/json`, `x-api-key`, `anthropic-version`, `anthropic-dangerous-direct-browser-access` | `content-type: application/json`, `authorization` | `content-type: application/json`, `x-goog-api-key` | `content-type: application/json`, `authorization` |
| All headers, list models | `x-api-key`, `anthropic-version`, `anthropic-dangerous-direct-browser-access` | `authorization` | `x-goog-api-key` | `authorization` |
| Header names | all lower case, exactly as written; no other headers | | | |
| Canon | first `system` block, with `cache_control: {type: "ephemeral"}` | start of `instructions` | first part of `systemInstruction.parts` | start of the `system` message |
| Task instructions | second `system` block | rest of `instructions` after a blank line | second part | rest of the `system` message after a blank line |
| User text | `messages: [{role: "user", content}]` | `input` (string) | `contents: [{role: "user", parts: [{text}]}]` | `messages: [..., {role: "user", content}]` |
| Length limit | `max_tokens` | `max_output_tokens` | `generationConfig.maxOutputTokens` | `max_tokens` |
| Streaming | `stream: true` | `stream: true`, `store: false` | `alt=sse` in the URL | `stream: true`, `stream_options: {include_usage: true}` |
| Effort | `output_config.effort`: low, medium, high, xhigh, max | `reasoning.effort`: minimal, low, medium, high, xhigh | `generationConfig.thinkingConfig.thinkingLevel`: low, medium, high | `reasoning_effort`: low, high |
| Temperature | never sent | `temperature` | `generationConfig.temperature` | `temperature` |
| Source | docs | docs | docs | docs |

Gemini model names may arrive as `models/xyz`; the `models/` prefix is removed before building the URL and in model lists.

## Reading the stream (all docs)

All four send Server-Sent Events. Lines may end in `\n` or `\r\n`. An event can be split across network chunks at any byte, including inside a multi-byte character.

| | Text to show | Hidden, never shown | Usage | Served model | End |
| --- | --- | --- | --- | --- | --- |
| Anthropic | `content_block_delta` with `delta.type = text_delta` → `delta.text` | `thinking_delta`, `signature_delta` | `message_start.message.usage` (input_tokens, cache_read_input_tokens, cache_creation_input_tokens); `message_delta.usage.output_tokens` | `message_start.message.model` | `message_stop`; stop reason in `message_delta.delta.stop_reason` |
| OpenAI | `response.output_text.delta` → `delta`; `response.refusal.delta` → `delta` (counts as blocked) | reasoning summary events | `response.completed/incomplete.response.usage` (input_tokens, output_tokens, input_tokens_details.cached_tokens) | `response.model` | `response.completed` (complete), `response.incomplete` (reason in `response.incomplete_details.reason`), `response.failed` (error) |
| Gemini | `candidates[0].content.parts[].text` where `thought` is not true | parts with `thought: true` | `usageMetadata` (promptTokenCount, candidatesTokenCount + thoughtsTokenCount, cachedContentTokenCount) | `modelVersion` | connection closes after a chunk with `candidates[0].finishReason`, or a chunk with `promptFeedback.blockReason` and no candidates |
| xAI | `choices[0].delta.content` | `choices[0].delta.reasoning_content` | last chunk `usage` (prompt_tokens, completion_tokens, prompt_tokens_details.cached_tokens) | `model` | `data: [DONE]`; stop reason in `choices[0].finish_reason` |

If the stream closes before the "End" marker, or (after the first text) no bytes arrive for 180 seconds, or no text at all arrives within 10 minutes, the result is status `error` with kind `stream_broken`, and the text so far is kept (failures 3 and 6).

Usage numbers (docs), so every provider means the same thing:

| Field | Anthropic | OpenAI | Gemini | xAI |
| --- | --- | --- | --- | --- |
| input (all prompt tokens, cached or not) | input_tokens + cache_read_input_tokens + cache_creation_input_tokens | input_tokens | promptTokenCount | prompt_tokens |
| output (including hidden reasoning) | output_tokens | output_tokens | candidatesTokenCount + thoughtsTokenCount | completion_tokens |
| cacheRead | cache_read_input_tokens | input_tokens_details.cached_tokens | cachedContentTokenCount | prompt_tokens_details.cached_tokens |
| cacheWrite | cache_creation_input_tokens | 0 | 0 | 0 |

Missing numbers count as 0. Expected numbers for each `*.complete` fixture are in `fixtures/streams.json`.

## Stop reasons → status (docs)

| Status | Anthropic | OpenAI | Gemini | xAI |
| --- | --- | --- | --- | --- |
| complete | `end_turn`, `stop_sequence` | `response.completed` | `STOP` | `stop` |
| cut_off | `max_tokens`, `model_context_window_exceeded` | incomplete reason `max_output_tokens` | `MAX_TOKENS` | `length` |
| blocked | `refusal` | incomplete reason `content_filter`, or any refusal text | `SAFETY`, `RECITATION`, `BLOCKLIST`, `PROHIBITED_CONTENT`, `SPII`, `IMAGE_SAFETY`; or `promptFeedback.blockReason` with no candidates | `content_filter` |
| anything else | treated as cut_off with a warning naming the raw reason, so it never looks finished | same | same (`OTHER`, `LANGUAGE`, `MALFORMED_FUNCTION_CALL`) | same |

## Errors → kind

Error bodies are read by trying JSON first whatever the content-type says (OpenAI labels JSON errors `text/plain`, Gemini's stream endpoint labels them `text/event-stream`: **probe**).

| Kind | Anthropic | OpenAI | Gemini | xAI | Source |
| --- | --- | --- | --- | --- | --- |
| bad_key | 401 `authentication_error` | 401, any code | 400 with `details[].reason = API_KEY_INVALID`; 403 with no key | 400 `invalid-argument` with "Incorrect API key"; 401 `unauthenticated:*` | probe |
| no_access | 403 `permission_error` | 403 | 403 `PERMISSION_DENIED` (key present) | 403 | docs |
| no_model | 404 `not_found_error` | 404 `model_not_found` | 404 `NOT_FOUND` | 404, or 400 whose message contains the requested model name (only when that name is not empty) | docs |
| rate_limit | 429 `rate_limit_error` | 429 `rate_limit_exceeded` | 429 `RESOURCE_EXHAUSTED` | 429 | docs |
| out_of_credit | 400 with "credit balance" in the message | 429 `insufficient_quota` | never (Gemini 429 is always rate_limit; its action text mentions quota and billing in Google AI Studio) | 403/429 with "credits" in the message | docs |
| too_long | 400 with "prompt is too long" | 400 `context_length_exceeded` | 400 with "token" and "exceeds" | 400 with "maximum context length" | docs |
| overloaded | 529 `overloaded_error` | 503 | 503 `UNAVAILABLE` | 503 | docs |
| server | other 5xx | other 5xx | other 5xx | other 5xx | docs |
| bad_request | any other 4xx | any other 4xx | any other 4xx | any other 4xx | docs |
| network | fetch throws (no HTTP answer) | same | same | same | — |

Errors that arrive inside a stream (after a 200) have status 0 and are mapped by their type or code (docs):

| Provider | Where | Mapping |
| --- | --- | --- |
| Anthropic | `error` event, `error.type` | `overloaded_error` → overloaded; `rate_limit_error` → rate_limit; `api_error` → server; `authentication_error` → bad_key; `permission_error` → no_access; `not_found_error` → no_model; anything else → bad_request |
| OpenAI | `response.failed` → `response.error.code`; `error` event → `code` | `server_error` → server; `rate_limit_exceeded` → rate_limit; `insufficient_quota` → out_of_credit; `context_length_exceeded` → too_long; anything else → bad_request |
| Gemini | chunk with `error` | same status-word rules as the table above, using `error.status` (`UNAVAILABLE` → overloaded, `RESOURCE_EXHAUSTED` → rate_limit, `INTERNAL` → server, else bad_request) |
| xAI | chunk with `error` | message mentions "rate" → rate_limit; else server |

The `retry-after` header can only be read by the page if the provider exposes it (xAI exposes all headers: **probe**; the others: unknown). When it can't be read, the waits are 3 s then 10 s. Checked at step 21.

Error bodies:
- Anthropic `{type: "error", error: {type, message}, request_id}` (probe)
- OpenAI `{error: {message, type, code, param}}` (probe)
- Gemini `{error: {code, message, status, details: [{reason, ...}]}}`, sometimes wrapped in a one-item array (probe; array: docs)
- xAI `{code, error: "<text>"}`; `error` is a plain string (probe)

## Model lists (docs)

- Anthropic `{data: [{id, display_name, ...}], has_more}`
- OpenAI `{data: [{id, ...}]}`; keep everything (the person picks), sorted
- Gemini `{models: [{name: "models/x", supportedGenerationMethods: [...]}]}`; keep only those with `generateContent`
- xAI `{data: [{id, ...}]}`

## Checked first at step 21 (docs-only facts that would break every call if wrong)

1. `anthropic-version: 2026-10-21` is accepted.
2. Each default model name exists for Trizzy's keys.
3. Each provider's stream matches the fixtures (text, end marker, usage).
4. A cut-off reply is reported as cut off for each provider.
5. Whether `retry-after` can be read by the page for each provider.
