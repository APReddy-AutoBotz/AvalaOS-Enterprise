import { test } from 'node:test';
import assert from 'node:assert/strict';
test('an application\'s access gap: the documents keep its name as read; the question says "the" for a name in lower case', async () => {
  const { gaps, gapWording } = await import('./selectors.ts');
  const { readFileSync } = await import('node:fs');
  const g = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
  const sys = g.systems.find((s: { inScope: boolean }) => s.inScope);
  const m = { ...g, systems: g.systems.map((s: { id: string }) => (s.id === sys.id ? { ...s, name: 'accounting system', access: [] } : s)) };
  const gap = gaps(m).find(x => x.kind === 'system_access_unknown' && x.target.id === sys.id)!;
  assert.equal(gap.label, 'How can accounting system be accessed (API, UI, file)?');
  assert.equal(gap.question, 'How can the accounting system be accessed (API, UI, file)?');
  assert.deepEqual(gapWording(m, { kind: 'system', id: sys.id, field: 'access' }), { label: gap.label, question: gap.question });
  const named = { ...g, systems: g.systems.map((s: { id: string }) => (s.id === sys.id ? { ...s, access: [] } : s)) };
  const same = gaps(named).find(x => x.kind === 'system_access_unknown' && x.target.id === sys.id)!;
  assert.equal(same.question, same.label, 'a proper name is unchanged');
});
