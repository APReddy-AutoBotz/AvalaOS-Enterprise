// Who entered the rate and the costs: a name is recorded and shown, an address never. Fails if an address is
// recorded, or if a saved address or "you" is shown after "entered by".
import test from 'node:test';
import assert from 'node:assert/strict';
import { enteredByName, enteredByShown } from './enteredBy.ts';
import { savedBy } from '../meeting/save.ts';
import { decisionsFromEntries, decisionsToEntries, emptyDecisions, withCosts, withRate } from './decisions.ts';

test('the person is recorded by name, never by address', () => {
  assert.equal(enteredByName('Asha Rao'), 'Asha Rao');
  assert.equal(enteredByName('  Asha Rao '), 'Asha Rao');
  for (const none of ['analyst@example.test', 'asha.rao@made-up.example', '', '  ', null, undefined]) assert.equal(enteredByName(none), '', String(none));
});

test('what is shown after "entered by": a name, or nothing for an address, "you" or none', () => {
  assert.equal(enteredByShown('Asha Rao'), 'Asha Rao');
  for (const hidden of ['analyst@example.test', 'you', 'You', '', null, undefined]) assert.equal(enteredByShown(hidden), null, String(hidden));
});

test('a rate and costs saved with a name keep it; saved with an address, they show no one', () => {
  const named = decisionsFromEntries(decisionsToEntries(withCosts(withRate(emptyDecisions(), { amount: 40, currency: 'EUR', enteredBy: enteredByName('Asha Rao') }), { build: 6000, running: 100, enteredBy: enteredByName('Asha Rao') })));
  assert.equal(enteredByShown(named.rate!.enteredBy), 'Asha Rao');
  assert.equal(enteredByShown(named.costs!.enteredBy), 'Asha Rao');
  const old = decisionsFromEntries([{ kind: 'rate', amount: 40, currency: 'EUR', enteredBy: 'analyst@example.test', at: 'x' }, { kind: 'cost', build: 6000, running: 100, enteredBy: 'analyst@example.test', at: 'x' }]);
  assert.equal(enteredByShown(old.rate!.enteredBy), null);
  assert.equal(enteredByShown(old.costs!.enteredBy), null);
});

test('the same rule as a call\'s notes (savedBy), written again so the server functions need not load the call\'s files', () => {
  for (const x of ['Asha Rao', ' Asha Rao ', 'analyst@example.test', '@', '', '   ', null, undefined]) assert.equal(enteredByName(x), savedBy(x) ?? '', String(x));
});
