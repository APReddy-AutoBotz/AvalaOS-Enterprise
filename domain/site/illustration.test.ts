// The homepage's illustration of the requirements assistant uses only words the product shows (design review,
// 20 December 2026): each button and line is in the product's own screens, and what fills them in is the sample's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FOUND } from './illustration.ts';

const root = new URL('../../', import.meta.url);
const read = (f: string) => fs.readFileSync(new URL(f, root), 'utf8');

test('the illustration\'s buttons and lines are the product\'s own', () => {
  const found = read('journey/process/FoundAnswers.tsx');
  const gaps = read('journey/process/GapsAssistant.tsx');
  for (const w of ["'Confirm'", '>Not right<', 'Confirming records:']) assert.ok(found.includes(w), `the found-answer card shows ${w}`);
  for (const w of ['>Save answer<', '>Skip<', '>Ask someone later<', `"${FOUND.placeholder}"`, `'${FOUND.tile}'`]) assert.ok(gaps.includes(w), `Closing the gaps shows ${w}`);
  // The question is the one the product asks of an exception nobody handles yet.
  assert.ok(read('domain/questions/triage.ts').includes('question: `Who handles the exception "${e.name}"?`'));
  const page = read('journey/home/HomePage.tsx');
  for (const w of ['>Confirm<', '>Not right<', 'Confirming records:', '>Save answer<', '>Skip<', '>Ask someone later<']) assert.ok(page.includes(w), `the illustration shows ${w}`);
});

test('what fills it in is the sample\'s: the exception, the procedure\'s row that names who handles it, and its source', () => {
  const demo = JSON.parse(read('public/demo-data/sample.json'));
  const model = demo.revisions.find((r: { state: string }) => r.state === 'approved').model;
  const exc = model.exceptions.find((e: { name: string }) => e.name === 'Suspected duplicate');
  assert.ok(exc, 'the sample has the exception');
  assert.equal(FOUND.question, `Who handles the exception "${exc.name}"?`);
  const passage = exc.sources.find((s: { excerpt: string }) => s.excerpt === FOUND.quote);
  assert.ok(passage, 'the quote is the exception\'s own passage');
  const role = model.roles.find((r: { id: string }) => r.id === exc.routedToRoleId);
  assert.equal(FOUND.records, role.name);
  assert.ok(FOUND.quote.endsWith(role.name));
  const source = demo.sources.find((s: { key: string }) => s.key === passage.sourceId);
  // As a found answer names its source: the title, then the heading of the passage (domain/assistant/suggest.ts, `where`).
  assert.equal(FOUND.source, `${source.title}, ${passage.locator.heading}`);
});

test('the second card asks something else: one of the sample\'s own open questions, which its documents leave open', async () => {
  const demo = JSON.parse(read('public/demo-data/sample.json'));
  const model = demo.revisions.find((r: { state: string }) => r.state === 'approved').model;
  assert.notEqual(FOUND.asked, FOUND.question);
  const q = model.openQuestions.find((x: { question: string }) => x.question === FOUND.asked);
  assert.ok(q, 'it is the sample\'s own open question, word for word');
  assert.equal(q.status, 'open');
  // And Closing the gaps lists it, so the product asks it in these words.
  const { triage } = await import('../questions/triage.ts');
  const { assessProcess } = await import('../assess/process.ts');
  assert.ok(triage(model, assessProcess(model)).items.some(i => i.question === FOUND.asked));
});
