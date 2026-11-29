// SKELETON (step 9): providers/errors.js. Plan: plan/06-files.md, section `public/js/providers/errors.js`.
// Every body is a placeholder until this file is built (step 13).

export function classifyError(provider, status, bodyText, { key, model } = {}) {
  throw new Error('not built yet: classifyError');
}

export function streamError(provider, errorPayload, { key, model } = {}) {
  throw new Error('not built yet: streamError');
}

export function makeError(provider, kind, { status = 0, model = '', detail = '', key = '' } = {}) {
  throw new Error('not built yet: makeError');
}

export function networkError(provider, err, { model } = {}) {
  throw new Error('not built yet: networkError');
}
