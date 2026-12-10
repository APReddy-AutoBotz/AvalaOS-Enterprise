// A platform's own PDD headings (overnight plan, round 2, item 9): applied by our standard section titles, keeping
// everything else of the company's layout, and never renaming the closing list of open items.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPack, packsFor, UIPATH_PDD, type PlatformPack } from './packs.ts';
import { EMPTY_LAYOUT, type OutlineEntry } from './layout.ts';

const PACK: PlatformPack = { id: 'made-up', name: 'Made-up platform', type: 'pdd', titles: { 'Process overview': 'Process at a glance', 'Applications used': 'Applications used', 'Open gaps and deferred items': 'Something else' } };
const OUTLINE: OutlineEntry[] = [
  { number: '2.1', title: 'Process overview', level: 2, locked: false },
  { number: '2.2', title: 'Applications used', level: 2, locked: false },
  { number: '2.3', title: 'Detailed steps', level: 2, locked: false },
  { number: '6', title: 'Open gaps and deferred items', level: 1, locked: true },
];

test('the pack renames the sections it names; its own title for ours takes any rename away; the rest of the layout is kept', () => {
  const current = { ...EMPTY_LAYOUT, sections: { '2.2': { title: 'Our systems' }, '2.3': { hidden: true } }, order: ['2.3', '2.1'] };
  const { layout, renamed } = applyPack(PACK, OUTLINE, current);
  assert.equal(renamed, 2);
  assert.deepEqual(layout.sections['2.1'], { title: 'Process at a glance' });
  assert.equal(layout.sections['2.2'], undefined, 'the same title as ours: no rename is kept');
  assert.deepEqual(layout.sections['2.3'], { hidden: true });
  assert.deepEqual(layout.order, ['2.3', '2.1']);
  assert.equal(layout.sections['6'], undefined, 'the closing list of open items is never renamed');
});

test('packs are offered by document', () => {
  assert.deepEqual(packsFor('pdd'), [UIPATH_PDD]);
  assert.deepEqual(packsFor('brd'), []);
  assert.ok(Object.keys(UIPATH_PDD.titles).length > 5);
});
