// SKELETON (step 9): session.js. Plan: plan/06-files.md, section `public/js/session.js`.
// Every body is a placeholder until this file is built (step 13).

export function newSession(prompt, now) {
  throw new Error('not built yet: newSession');
}

export function newRun(provider, model, now, canonSent) {
  throw new Error('not built yet: newRun');
}

export function addModelDraft(session, run) {
  throw new Error('not built yet: addModelDraft');
}

export function addOwnDraft(session, text) {
  throw new Error('not built yet: addOwnDraft');
}

export function addRevision(session, fromDraftId, usedIds, run) {
  throw new Error('not built yet: addRevision');
}

export function removeDraft(session, draftId) {
  throw new Error('not built yet: removeDraft');
}

export function addCritique(session, draftId, run) {
  throw new Error('not built yet: addCritique');
}

export function addCheck(session, draftId, check, run) {
  throw new Error('not built yet: addCheck');
}

export function addCompare(session, draftIds, blind, run) {
  throw new Error('not built yet: addCompare');
}

export function findRun(session, runId) {
  throw new Error('not built yet: findRun');
}

export function updateRun(session, runId, event, now) {
  throw new Error('not built yet: updateRun');
}

export function setCheckParsed(session, runId, parsed, located) {
  throw new Error('not built yet: setCheckParsed');
}

export function applyRunEvent(run, event) {
  throw new Error('not built yet: applyRunEvent');
}

export function feedbackFor(session, usedIds) {
  throw new Error('not built yet: feedbackFor');
}
