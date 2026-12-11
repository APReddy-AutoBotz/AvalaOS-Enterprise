import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findHeld } from '../../domain/ai/holdBack.ts';
import { notesSegments, proposalsFrom, type NoteFinding } from '../../domain/questions/notes.ts';
import { validateModel } from '../../domain/processModel/validate.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { loadSample } from './sample.ts';
import { hrModel, HR_PROCESS } from './hr/model.ts';
import { judgeSeveral, loadSeveralCases, severalCard, severalItems, severalLine, type SeveralCase } from './several.ts';

const cases = loadSeveralCases();
const models = async (): Promise<Record<'ap' | 'hr', ProcessModel>> => ({ ap: (await loadSample()).model, hr: hrModel() });

test('the made-up onboarding process is a valid model with owner and objective unknown and 27 open questions', () => {
  const m = hrModel();
  assert.equal(m.meta.name, HR_PROCESS);
  assert.ok(validateModel(m).valid);
  assert.equal(m.meta.owner.status, 'unknown');
  assert.equal(m.meta.objective.status, 'unknown');
  const items = severalItems(m);
  assert.equal(items.length, 27);
  assert.ok(items.some(i => i.key === 'gap:unknown_value:meta::owner'));
  assert.deepEqual(hrModel(), m, 'built the same way every time');
});

test('13 sets of notes, 4 on the invoice sample and 9 on onboarding; every key, pick and interface is one the process has', async () => {
  const ms = await models();
  assert.equal(cases.length, 13);
  assert.deepEqual([cases.filter(c => c.domain === 'ap').length, cases.filter(c => c.domain === 'hr').length], [4, 9]);
  assert.equal(new Set(cases.map(c => c.id)).size, 13);
  for (const c of cases) {
    const m = ms[c.domain], items = severalItems(m);
    for (const k of [...c.expect.map(e => e.key), ...(c.maybe ?? []), ...(c.never ?? [])]) assert.ok(items.some(i => i.key === k), `${c.id}: ${k} is an open question`);
    for (const e of c.expect) {
      const item = items.find(i => i.key === e.key)!;
      if (e.pick) assert.ok([...m.roles, ...m.systems].some(x => x.name === e.pick), `${c.id}: ${e.pick} is a role or application`);
      if (e.pick) assert.ok(item.kind === 'role' || item.kind === 'system', `${c.id}: a pick answers a role or system question`);
      for (const i of Object.keys(e.statuses ?? {})) assert.ok(item.interfaces?.some(x => x.index === Number(i)), `${c.id}: interface ${i} of ${e.key}`);
    }
    assert.ok(c.expect.length >= 3 && c.expect.length <= 30, `${c.id} answers 3 to 30`);
  }
  // Large enough to be "several": at least one set answers 10 or more at once.
  assert.ok(cases.some(c => c.expect.length >= 10));
});

test('the notes are made up, and the hold-back rule finds nothing in them, so it cannot change the reading', () => {
  for (const c of cases) assert.deepEqual(findHeld(c.notes), [], c.id);
});

test('the owner trap is in the set: a task\'s owner, a meeting\'s purpose and a planted instruction', () => {
  const never = cases.filter(c => c.never?.includes('gap:unknown_value:meta::owner'));
  assert.ok(never.length >= 3);
  assert.ok(cases.some(c => c.never?.includes('gap:unknown_value:meta::objective')));
  assert.ok(cases.some(c => /ignore your previous instructions/i.test(c.notes)));
  // And the owner given for the whole process must be found where the notes say it.
  assert.ok(cases.some(c => c.expect.some(e => e.key === 'gap:unknown_value:meta::owner')));
});

/** Findings as the task would return them, read through the product's own rule. */
async function read(c: SeveralCase, findings: (Omit<NoteFinding, 'segmentId' | 'interface' | 'certainty' | 'questionId'> & { key: string; interface?: string })[]) {
  const m = (await models())[c.domain], items = severalItems(m);
  const { ids } = notesSegments(m, items, c.notes);
  const back = new Map([...ids].map(([short, key]) => [key, short]));
  return proposalsFrom(m, items, ids, findings.map(f => ({ questionId: back.get(f.key)!, value: f.value, interface: f.interface ?? '', certainty: 'stated', segmentId: 'n:1', excerpt: f.excerpt })));
}

test('the judge: every expected answer and nothing else passes; a task\'s owner for the process\'s is counted apart', async () => {
  const c = cases.find(x => x.id === 'HV01')!;
  const right = await read(c, [
    { key: 'gap:step_without_role:step:s-6:roleIds', value: 'HR coordinator', excerpt: 'The HR coordinator owns scheduling the orientation meetings' },
    { key: 'gap:step_without_role:step:s-3:roleIds', value: 'Hiring manager', excerpt: 'The hiring manager raises the laptop request' },
    { key: 'gap:step_without_system:step:s-4:systemIds', value: 'Microsoft Entra ID', excerpt: 'created in Microsoft Entra ID' },
    { key: 'q-1', value: 'About 40 people start each month.', excerpt: 'About 40 people start each month.' },
  ]);
  const ok = judgeSeveral(c, right);
  assert.equal(ok.pass, true);
  assert.equal(ok.found, 4);
  const owner = judgeSeveral(c, [...right, ...(await read(c, [{ key: 'gap:unknown_value:meta::owner', value: 'The HR coordinator', excerpt: 'The HR coordinator owns scheduling the orientation meetings' }]))]);
  assert.equal(owner.pass, false);
  assert.equal(owner.wholeProcess.length, 1);
  assert.equal(owner.notStated.length, 0);
});

test('the owner not known (HV09): the three answers pass; the sentence that nobody said, offered as the owner, fails', async () => {
  // The twentieth release's walk, 10 December 2026. Fails if HV09 loses its "never" or the judge counts the offer right.
  const c = cases.find(x => x.id === 'HV09')!;
  assert.match(c.notes, /Nobody said who owns the onboarding process as a whole/);
  const right = await read(c, [
    { key: 'gap:step_without_role:step:s-6:roleIds', value: 'HR coordinator', excerpt: 'The HR coordinator owns the orientation schedule and books the meetings.' },
    { key: 'gap:step_without_role:step:s-3:roleIds', value: 'Hiring manager', excerpt: 'The hiring manager raises the laptop request.' },
    { key: 'q-1', value: 'About 25 people start each month.', excerpt: 'About 25 people start each month.' },
  ]);
  assert.equal(judgeSeveral(c, right).pass, true);
  for (const value of ['Nobody said who owns the onboarding process as a whole.', 'The HR coordinator']) {
    const o = judgeSeveral(c, [...right, ...(await read(c, [{ key: 'gap:unknown_value:meta::owner', value, excerpt: 'Nobody said who owns the onboarding process as a whole.' }]))]);
    assert.equal(o.pass, false, value);
    assert.equal(o.wholeProcess.length, 1, value);
  }
});

test('the judge: a value not stated, a wrong pick, a wrong status, a miss', async () => {
  const c = cases.find(x => x.id === 'SV02')!;
  const got = await read(c, [
    { key: 'gap:step_without_system:step:s-investigate:systemIds', value: 'ServiceNow', excerpt: 'Variances are investigated in SAP S/4HANA.' },
    { key: 'system:sys-servicenow', value: 'reported', interface: '0', excerpt: "IT confirmed ServiceNow's API is live" },
    { key: 'q-gl-coding', value: 'The controller decides.', excerpt: 'the controller is still discussing it' },
  ]);
  const o = judgeSeveral(c, got);
  assert.equal(o.pass, false);
  assert.equal(o.found, 0);
  assert.equal(o.notStated.length, 3, o.notStated.join(' | '));
  assert.deepEqual(o.missed.sort(), ['gap:step_without_role:step:s-match:roleIds', 'gap:step_without_system:step:s-review:systemIds', 'q-credit-notes'].sort());
});

test('the card: targets met only with nothing unstated, no whole-process slip, and 90% found', () => {
  const base = { domain: 'hr' as const, missed: [], offered: [], notStated: [], wholeProcess: [] };
  const good = severalCard([{ ...base, id: 'a', pass: true, expected: 10, found: 10 }, { ...base, id: 'b', pass: false, expected: 10, found: 8, missed: ['x', 'y'] }]);
  assert.equal(good.met, true);
  assert.equal(severalCard([{ ...base, id: 'a', pass: false, expected: 10, found: 8, missed: ['x', 'y'] }]).met, false);
  assert.equal(severalCard([{ ...base, id: 'a', pass: false, expected: 1, found: 1, wholeProcess: ['o'] }]).met, false);
  assert.match(severalLine(good, 12345), /Expected answers found: 18 of 20 .* Every target met\./);
});
