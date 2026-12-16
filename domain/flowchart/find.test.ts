// Finding a step on the map (block 1 of the review of 12 December 2026's second pass): the rule, and where each step's
// box lies, on the big made-up process (domain/docs/bigModel.ts) and the made-up invoice sample.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { bigModel } from '../docs/bigModel.ts';
import { flowPicture, verticalLayout } from './svg.ts';
import { FIND_SHOWN, findSteps } from './find.ts';

const big = bigModel();
const gold: ProcessModel = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

test('each step\'s box on the map is where the map draws it, with its number, in every shape; the picture is unchanged', () => {
  for (const model of [big, gold]) for (const opts of [{ shape: 'simple' as const }, { shape: 'swimlanes' as const }, { shape: 'simple' as const, across: true }]) {
    const p = flowPicture(model, opts);
    assert.equal(p.places.length, model.steps.length, JSON.stringify(opts));
    assert.deepEqual(new Set(p.places.map(x => x.id)), new Set(model.steps.map(s => s.id)));
    const L = verticalLayout(model, opts);
    for (const place of p.places) {
      const n = L.graph.nodes.find(x => x.id === place.id)!;
      const c = L.centre(n);
      // The box drawn in the picture, at the same place.
      assert.ok(p.svg.includes(`<rect x="${place.x}" y="${place.y}" width="${place.w}" height="${place.h}"`), `${place.id} drawn where its place says`);
      assert.equal(place.x + place.w / 2, c.x);
      assert.ok(place.x >= 0 && place.y >= 0 && place.x + place.w <= p.width && place.y + place.h <= p.height);
    }
    // Numbered 1 to N in the map's order, as drawn in each box's corner.
    assert.deepEqual(p.places.map(x => x.no).filter(Boolean).sort((a, b) => a - b), Array.from({ length: p.places.filter(x => x.no).length }, (_, i) => i + 1));
    // The picture itself does not mention them.
    assert.ok(!p.svg.includes('places') && !p.svg.includes('data-step'));
  }
});

test('a step is found by part of its name, its role or its number, in the map\'s order', () => {
  const { places } = flowPicture(big, { shape: 'simple' });
  const no = (id: string) => places.find(p => p.id === id)!.no;
  // By its number on the map.
  const twelfth = places.find(p => p.no === 12)!;
  assert.deepEqual(findSteps(big, places, '12').found.map(f => f.id), [twelfth.id]);
  assert.deepEqual(findSteps(big, places, ' #12 ').found.map(f => f.id), [twelfth.id]);
  assert.deepEqual(findSteps(big, places, '9999'), { found: [], total: 0 });
  // As the line under the map writes it ("Step 12: …"), and as a person would type it: the step of that number alone.
  for (const typed of ['step 12', 'Step 12:', 'STEP #12', ' step12 ', 'Step 12 :']) {
    assert.deepEqual(findSteps(big, places, typed), { found: [findSteps(big, places, '12').found[0]!], total: 1 }, typed);
  }
  assert.deepEqual(findSteps(big, places, 'step 9999'), { found: [], total: 0 });
  // Other words are looked for in the name and the role: "for step 12" is the steps named "… for step 12" and
  // "… for step 120" to "129", and the steps of "role 12", never "… for step 112".
  const r = findSteps(big, places, 'for STEP 12');
  const byName = big.steps.filter(s => /for step 12\d?\b/.test(s.name)).length;
  const byRole = big.steps.filter(s => s.roleIds.includes('r-12') && !/for step 12\d?\b/.test(s.name)).length;
  assert.equal(byName, 11);
  assert.equal(r.total, byName + byRole);
  assert.equal(r.found.length, FIND_SHOWN);
  const all = findSteps(big, places, 'for step 12');
  for (const f of all.found) assert.ok(/for step 12\d?\b/.test(f.name) || f.role === 'Made-up claims role 12', f.name);
  // In the map's order.
  const ordered = findSteps(big, places, 'step').found.map(f => f.no);
  assert.deepEqual(ordered, [...ordered].sort((a, b) => a - b));
  // By its role.
  // The words are looked for in the name and the role together ("invoice clerk": invoice steps by the clerk), so "role
  // 3" finds the steps of role 3, and steps whose name has a word beginning with 3 done by any role.
  const role3 = findSteps(big, places, 'claims role 3');
  assert.ok(role3.total > big.steps.filter(x => x.roleIds.includes('r-3')).length - 1);
  for (const f of role3.found) assert.ok(f.role === 'Made-up claims role 3' || /\b3/.test(f.name), JSON.stringify(f));
  assert.ok(findSteps(big, places, 'role 3 record').found.every(f => /\brecord/i.test(f.name)));
  // Nothing typed, nothing found; words that match nothing, nothing.
  assert.deepEqual(findSteps(big, places, '   '), { found: [], total: 0 });
  assert.equal(findSteps(big, places, 'made-up unicorn').total, 0);
  // On the invoice sample: part of a word, any case, accents ignored.
  const g = flowPicture(gold, { shape: 'simple' }).places;
  const match = gold.steps.find(s => /invoice/i.test(s.name))!;
  assert.ok(findSteps(gold, g, 'INVOI').found.some(f => f.id === match.id));
  assert.ok(findSteps(gold, g, 'ínvoi').found.some(f => f.id === match.id));
  void no;
});
