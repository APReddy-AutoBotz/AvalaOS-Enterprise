// The maps as a draw.io file (overnight plan of 10 December 2026, block 3): the round trip. Exported, then read back
// with the draw.io reader the Sources stage uses, each page gives the same steps, lanes, decision points and paths as
// the model, on the invoice sample, on onboarding (made up) and on a process with one role.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { modelToGraph } from './bpmn.ts';
import { parseDrawio } from './drawio.ts';
import { graphSignature } from './graph.ts';
import { drawioPages, modelToDrawio } from './drawioOut.ts';
import { modeFromScore } from './svg.ts';
import { assessProcess } from '../assess/process.ts';
import { hrModel } from '../../eval/ask/hr/model.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
/** The sample with every step done by one role: one lane. */
function oneRole(): ProcessModel {
  const m: ProcessModel = structuredClone(gold);
  const role = m.roles[0]!.id;
  for (const s of m.steps) s.roleIds = [role];
  return m;
}
const modes = (m: ProcessModel) => new Map(assessProcess(m).steps.map(s => [s.stepId, modeFromScore(s.winner, s.alreadyAutomated, s.human)]));
const CASES: [string, ProcessModel][] = [['the invoice sample', gold], ['onboarding (made up)', hrModel()], ['one role', oneRole()]];

for (const [name, m] of CASES) {
  test(`${name}: each page read back gives the model's steps, lanes, decision points and paths`, async () => {
    const file = modelToDrawio(m, [{ name: 'As-Is map' }, { name: 'To-Be map', modes: modes(m) }]);
    const pages = drawioPages(file);
    assert.deepEqual(pages.map(p => p.name), ['As-Is map', 'To-Be map']);
    const want = graphSignature(modelToGraph(m));
    for (const p of pages) {
      const back = await parseDrawio(p.file);
      assert.deepEqual(graphSignature(back), want, p.name);
      assert.deepEqual(back.lanes.map(l => l.name), modelToGraph(m).lanes.map(l => l.name), `${p.name}: the lanes, in order`);
      assert.equal(back.nodes.filter(n => n.kind === 'gateway').length, m.gateways.length, `${p.name}: the decision points`);
      assert.deepEqual(back.warnings, [], `${p.name}: read without a warning`);
      assert.equal(back.title, `${p.name} of ${m.meta.name}`);
    }
  });
}

test('the To-Be page names how each step will be done, and the As-Is page does not', () => {
  const m = gold;
  const mm = modes(m);
  const [asIs, toBe] = drawioPages(modelToDrawio(m, [{ name: 'As-Is map' }, { name: 'To-Be map', modes: mm }]));
  assert.ok(!asIs!.file.includes('approach='));
  const tasks = m.steps.length;
  assert.equal([...toBe!.file.matchAll(/<UserObject\b[^>]*approach="/g)].length, tasks);
  assert.ok(toBe!.file.includes('Rule-based RPA') || toBe!.file.includes('API integration') || toBe!.file.includes('Kept with a person'));
});

test('a label with characters draw.io treats as HTML comes back as written', async () => {
  const m: ProcessModel = structuredClone(gold);
  m.steps[0]!.name = 'Check < 5% & "match" before posting';
  const file = drawioPages(modelToDrawio(m, [{ name: 'As-Is map' }]))[0]!.file;
  // Escaped for HTML (draw.io's labels are HTML here) and then for the file.
  assert.ok(file.includes('value="Check &amp;lt; 5% &amp;amp; &amp;quot;match&amp;quot; before posting"'));
  const back = await parseDrawio(file);
  assert.ok(back.nodes.some(n => n.label === 'Check < 5% & "match" before posting'), back.nodes.map(n => n.label).join(' | '));
});
