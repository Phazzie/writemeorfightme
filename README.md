# Write Me or Fight Me

A writing studio for drafting fiction with Claude, OpenAI, Gemini and Grok side by side, then critiquing and checking the drafts against your canon.

It is being built in the open through a 23-step process. The plan lives in `plan/`, and `plan/LOG.md` is the plain-English record of every step.

## Service probe (build step 4)

`probe-windows.bat` (or `node probe/probe.mjs`) makes about 16 tiny real calls with your keys, typed in when asked, and saves what the providers sent back to `probe/probe-results-<date>.json`, with the keys removed. That file is ignored by git.
