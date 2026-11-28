# Step 1: Features list (approved)

Approved by Trizzy on Nov 28, 2026 (step 2). The working copy, with the I do / I see examples for every feature, is the Claude Doc: https://claude.ai/artifact/GJF3x7TSNvat6Gxn2zcg8W . This file is the copy the build uses; at step 12 it is frozen with the rest of the plan.

For: one person (Trizzy, a novelist, not a programmer) on a Windows computer. Job: draft scenes with several AI models at once and hold every draft to the canon, which must never be flattened.

## Features
- F1 Start with no programming: double-click one file; the app opens in the browser within about 5 seconds.
- F2 Save API keys for Claude, OpenAI, Gemini, Grok; Test shows "key works" and the models the key can use.
- F3 Pick model and settings per provider; later calls use them.
- F4 Upload canon (.md, .txt, .docx), switch each on/off, view and edit it.
- F5 Write a scene prompt; it survives closing and reopening.
- F6 Improve the prompt with one or more models; keeps every specific, cites canon, lists open questions; user chooses to use it; undo.
- F7 Draft with some or all models at once, side by side, streaming, with words, time, tokens.
- F8 Add my own draft; it can be critiqued and checked like the others.
- F9 Critique each draft with chosen models; formatted.
- F10 Compare all drafts in one critique per critic, blind by default (Draft A, B, C...).
- F11 Checks library: create, edit, copy, delete, import, export. Six starter checks: WTF does that mean?, AI writing failure modes, Canon fidelity, Flattening, Dialogue and voice, POV and knowledge leaks.
- F12 Run chosen checks on chosen drafts with chosen models: verdict, summary, findings with exact quote, problem, fix.
- F13 Click a finding: the quote is highlighted in the draft; a quote not in the draft is labelled "not found".
- F14 Sessions are kept; open any; export one as Markdown.
- F15 Revise a draft using a critique or check results: a new draft column from the draft's own model (user picks the model for their own draft); the original is never overwritten.
- Always: a stuck or failed model never blocks the others; any running call can be stopped; every error says in plain words what went wrong and what to do.

## Screens
Studio, Canon, Checks, Sessions, Settings. Opens on Settings when no keys are saved.

## Will not do
No accounts or other users; no cloud hosting or sync; no rewriting without pressing Revise; no changing the canon's meaning; no dollar cost tracking; not phone-first (but must not break on a phone).

## Failure (any one fails the app)
1. A key leaks (export, backup, repo, log, or any request not to its own provider).
2. Canon is lost silently (not sent, cut short, or changed without saying so).
3. A draft is cut off silently (length limit, refusal, error) and looks finished.
4. A finding is made up (quotes words not in the draft, shown as if they were).
5. Work is lost after closing or reloading.
6. One model blocks the rest.
7. It needs a programmer to start, set up, or recover from an error.
8. Calls are sent without being asked.

## Answers given at approval
Revise button: yes (F15). Node.js once: OK. Checks on canon: no. Anything missing: no.
