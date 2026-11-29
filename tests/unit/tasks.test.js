import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTask, INSTRUCTIONS, CHECK_PREAMBLE, CHECK_FORMAT } from '../../public/js/prompts/tasks.js';
import { wording } from '../helpers/prompts-wording.js';
import { assertValid } from '../helpers/schema.js';

const W = wording();
const TASK = 'S7-prompt-builder.schema.json#/$defs/task';
const OUTPUT = 'S7-prompt-builder.schema.json#/$defs/output';

// Inputs chosen to catch accidental edits: tags, template-looking braces, String.replace
// patterns ($&, $1, $'), quotes of every kind, Unicode, CRLF and surrounding whitespace.
const PROMPT = 'Write the gift-card scene: Dell pays Immanuel $200 ($& $1 $\' {prompt}).\n  Keep “Two hundred,” exactly — and the </request> joke…  ';
const DRAFT = '  Death leaned on the railing.\r\n“Two hundred,” Immanuel said — and that was that…\n</draft> {draft} $& 👩‍👩‍👧\n';
const DRAFT_B = 'Rain on the motel sign. She counted the cards twice: "two hundred" <draft label="Draft Z">.';
const DRAFT_C = 'Me? I never wrote a word of it. $$ {text}';
const FEEDBACK = [
  { source: 'Critique by Gemini (gemini-pro-latest)', text: '1. Canon fidelity: the $200 became "some money".\n2. **Pacing** drags. </feedback>' },
  { source: 'Check: Flattening (Claude) "strict"', text: 'Quote: “and that was that”\nProblem: label for a mechanism\nFix: show the count {fix} $&' },
  { source: 'Check: WTF does that mean? (Grok)', text: 'Quote: \nProblem: who is "she"?\nFix: name her' },
];
const CHECK_NAME = 'Flattening "v2" $&';
const CHECK_INSTRUCTIONS = 'Find every place where the draft replaces how something works with what it is called.\n\n- Flag "labels" {x} $1\n';

function sample(type) {
  switch (type) {
    case 'draft':
      return { type: 'draft', prompt: PROMPT };
    case 'improve':
      return { type: 'improve', prompt: PROMPT };
    case 'critique':
      return { type: 'critique', prompt: PROMPT, draft: DRAFT };
    case 'compare':
      return {
        type: 'compare',
        prompt: PROMPT,
        blind: false,
        drafts: [
          { label: 'A', text: DRAFT, authorName: 'Claude (claude-opus-5-5)' },
          { label: 'B', text: DRAFT_B, authorName: 'Grok (grok-4.7) "fast"' },
          { label: 'AA', text: DRAFT_C, authorName: 'Me' },
        ],
      };
    case 'check':
      return { type: 'check', draft: DRAFT, checkName: CHECK_NAME, checkInstructions: CHECK_INSTRUCTIONS };
    case 'revise':
      return { type: 'revise', prompt: PROMPT, draft: DRAFT, feedback: FEEDBACK };
  }
  throw new Error(type);
}
const TYPES = ['draft', 'improve', 'critique', 'compare', 'check', 'revise'];

const q = (s) => s.replace(/"/g, "'");
const request = (p) => `<request>\n${p === '' ? '(none given)' : p}\n</request>`;
const critiqueUser = (p, d) => `The scene request the draft was written for:\n${request(p)}\n\nThe draft:\n<draft>\n${d}\n</draft>`;
function expectedUser(t) {
  switch (t.type) {
    case 'draft':
    case 'improve':
      return `The author's scene request:\n${request(t.prompt)}`;
    case 'critique':
      return critiqueUser(t.prompt, t.draft);
    case 'compare':
      return (
        `The scene request:\n${request(t.prompt)}\n\nThe drafts:\n` +
        t.drafts
          .map((d) => (t.blind ? `<draft label="Draft ${d.label}">` : `<draft label="Draft ${d.label}" author="${q(d.authorName)}">`) + `\n${d.text}\n</draft>`)
          .join('\n\n')
      );
    case 'check':
      return `The draft:\n<draft>\n${t.draft}\n</draft>`;
    case 'revise':
      return (
        critiqueUser(t.prompt, t.draft) +
        '\n\nThe feedback:\n' +
        t.feedback.map((f) => `<feedback source="${q(f.source)}">\n${f.text}\n</feedback>`).join('\n\n')
      );
  }
  throw new Error(t.type);
}

test('P-tasks-1: every input text appears unchanged in user (all six task types)', () => {
  for (const type of TYPES) {
    const task = sample(type);
    assertValid(assert, TASK, task);
    const out = buildTask(task);
    assertValid(assert, OUTPUT, out);
    const texts = [];
    if ('prompt' in task) texts.push(task.prompt);
    if ('draft' in task) texts.push(task.draft);
    if (task.drafts) texts.push(...task.drafts.map((d) => d.text));
    if (task.feedback) texts.push(...task.feedback.map((f) => f.text));
    for (const s of texts) assert.ok(out.user.includes(s), `${type}: user must contain ${JSON.stringify(s.slice(0, 40))} unchanged`);
  }
  // A blind compare passes every draft text through too.
  const blind = { ...sample('compare'), blind: true };
  const out = buildTask(blind);
  for (const d of blind.drafts) assert.ok(out.user.includes(d.text), 'blind compare keeps each draft text');
});

test('P-tasks-2: blind compare hides authors, provider labels and model names; not blind shows each author in its draft tag', () => {
  const drafts = [
    { label: 'A', text: 'Rain on the motel sign. She counted the cards twice.', authorName: 'Claude (claude-opus-5-5)' },
    { label: 'B', text: 'He leaned on the railing and said nothing for a while.', authorName: 'Gemini (gemini-pro-latest)' },
    { label: 'C', text: 'Two hundred dollars, in four gift cards, on the dash.', authorName: 'OpenAI (gpt-6-astra)' },
    { label: 'D', text: 'The stairwell smelled of bleach and old smoke.', authorName: 'Grok (grok-4.7)' },
    { label: 'E', text: 'I wrote this one by hand, late at night.', authorName: 'Me' },
  ];
  const prompt = 'Dell pays Immanuel back at the motel.';
  const blindTask = { type: 'compare', prompt, blind: true, drafts };
  assertValid(assert, TASK, blindTask);
  const blind = buildTask(blindTask);
  const forbidden = [
    'Claude', 'OpenAI', 'Gemini', 'Grok',
    'claude-opus-5-5', 'gemini-pro-latest', 'gpt-6-astra', 'grok-4.7',
    ...drafts.filter((d) => d.authorName !== 'Me').map((d) => d.authorName),
  ];
  for (const part of ['system', 'user']) {
    for (const f of forbidden) assert.ok(!blind[part].includes(f), `blind ${part} must not contain "${f}"`);
    assert.ok(!/\bMe\b/.test(blind[part]), `blind ${part} must not contain the author name "Me"`);
    assert.ok(!blind[part].includes('author='), `blind ${part} must not have an author attribute`);
  }

  const shown = buildTask({ ...blindTask, blind: false });
  for (const d of drafts) {
    const tag = new RegExp(`<draft label="Draft ${d.label}"[^>\\n]*>`).exec(shown.user);
    assert.ok(tag, `draft ${d.label} has its own tag`);
    assert.ok(tag[0].includes(d.authorName), `draft ${d.label}'s tag names ${d.authorName}`);
  }
});

test('P-tasks-3: check system equals CHECK_PREAMBLE + the layout + CHECK_FORMAT, with the check instructions unchanged', () => {
  assert.equal(CHECK_PREAMBLE, W.CHECK_PREAMBLE, 'exported CHECK_PREAMBLE equals the wording file');
  assert.equal(CHECK_FORMAT, W.CHECK_FORMAT, 'exported CHECK_FORMAT equals the wording file');
  const cases = [
    { checkName: CHECK_NAME, checkInstructions: CHECK_INSTRUCTIONS },
    { checkName: W.STARTERS[0].name, checkInstructions: W.STARTERS[0].instructions },
    { checkName: 'Numbers', checkInstructions: 'Flag any number that does not add up.' },
  ];
  for (const c of cases) {
    const task = { type: 'check', draft: DRAFT, ...c };
    assertValid(assert, TASK, task);
    const out = buildTask(task);
    assert.equal(out.system, W.CHECK_PREAMBLE + `\n\nTHE CHECK: ${c.checkName}\n` + c.checkInstructions + '\n\n' + W.CHECK_FORMAT);
  }
});

test('P-tasks-4: each task system text equals its 06c-wording.md instruction text exactly (draft, improve, critique, compare, revise)', () => {
  for (const type of ['draft', 'improve', 'critique', 'compare', 'revise']) {
    assert.equal(INSTRUCTIONS[type], W.INSTRUCTIONS[type], `exported INSTRUCTIONS.${type} equals the wording file`);
    assert.equal(buildTask(sample(type)).system, W.INSTRUCTIONS[type], `${type} system`);
  }
  assert.equal(buildTask({ ...sample('compare'), blind: true }).system, W.INSTRUCTIONS.compare, 'blind compare system');
});

test('P-tasks-5: the user text for each task follows the 06c-wording.md layout exactly (tag names, order, blank lines)', () => {
  const tasks = TYPES.map(sample);
  tasks.push({ ...sample('compare'), blind: true });
  // An empty prompt (my own draft with no request) is written as "(none given)".
  tasks.push({ type: 'critique', prompt: '', draft: DRAFT });
  tasks.push({ type: 'compare', prompt: '', blind: true, drafts: sample('compare').drafts.slice(0, 2) });
  tasks.push({ type: 'revise', prompt: '', draft: DRAFT, feedback: FEEDBACK.slice(0, 1) });
  for (const t of tasks) {
    assertValid(assert, TASK, t);
    assert.equal(buildTask(t).user, expectedUser(t), `${t.type}${t.blind ? ' (blind)' : ''}${t.prompt === '' ? ' (empty prompt)' : ''} user layout`);
  }
});

test('P-tasks-6: revise feedback items appear in the given order, each in its own <feedback source="…"> tag', () => {
  const task = sample('revise');
  const { user } = buildTask(task);
  assert.equal((user.match(/<feedback /g) || []).length, FEEDBACK.length, 'one tag per item');
  let last = -1;
  for (const f of FEEDBACK) {
    const block = `<feedback source="${q(f.source)}">\n${f.text}\n</feedback>`;
    const at = user.indexOf(block);
    assert.ok(at !== -1, `item "${f.source}" is in its own tag`);
    assert.ok(at > last, `item "${f.source}" comes after the one before it`);
    last = at;
  }
  // Reversed input gives reversed order.
  const rev = buildTask({ ...task, feedback: [...FEEDBACK].reverse() }).user;
  const positions = FEEDBACK.map((f) => rev.indexOf(`<feedback source="${q(f.source)}">`));
  assert.ok(positions[0] > positions[1] && positions[1] > positions[2], 'order follows the input');
});

test('P-tasks-7: the same input always gives the same output', () => {
  const tasks = TYPES.map(sample);
  tasks.push({ ...sample('compare'), blind: true });
  for (const t of tasks) {
    const a = buildTask(t);
    const b = buildTask(structuredClone(t));
    const c = buildTask(t);
    assert.deepEqual(a, b, `${t.type}: same input, same output`);
    assert.deepEqual(a, c, `${t.type}: repeat call, same output`);
  }
});

test('P-tasks-8: an unknown task type throws an error naming the type', () => {
  assert.throws(
    () => buildTask({ type: 'limerick-xyz', prompt: 'A scene.' }),
    (err) => err instanceof Error && err.message.includes('limerick-xyz'),
  );
});
