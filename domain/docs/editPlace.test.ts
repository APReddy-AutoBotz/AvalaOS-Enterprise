// A person's own text of a section stays with what it was written on when a step is taken out (16 December 2026).
// Fails on next at 03c2a38: on the demo's made-up sample, once the step "Log invoice" was taken out, the words a person
// wrote for "FR-003 Check mandatory fields" stood under "FR-005 Return invoice to vendor", in the kept version too.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import { loadRecord } from '../../journey/process/keepVersion.ts';
import { keepInputFrom } from './approving.ts';
import { buildKeptDocuments } from './keep.ts';
import { applyEdits, hashText, makeEdit, narrativeHtml, newEdit, type SectionEdit } from './edits.ts';
import { bodyLines, editsNotShown } from './words.ts';
import { applyLayout } from './layout.ts';
import { removeStep } from '../processModel/patch.ts';
import { CHANGED_MEANWHILE } from './readStamp.ts';
import type { ProcessModel } from '../processModel/types.ts';
import type { Block, DocTree } from './tree.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));

async function open() {
  const store = createMemoryStore({ demo: structuredClone(demo) });
  const ws = (await store.listWorkspaces())[0]!;
  const p = (await store.listProcesses(ws.id))[0]!;
  const model = (await store.getModel((await store.listRevisions(p.id)).find(r => r.state === 'approved')!.id))!;
  /** Every document as an approval keeps it, from what the store holds now. */
  const documents = async (change: (m: ProcessModel) => ProcessModel = m => m) =>
    buildKeptDocuments(keepInputFrom(await loadRecord(store, p.id, ws.id, change(model)), { label: '', state: 'working', date: '' })).documents;
  return { store, p, documents };
}
const withoutStep = (name: string) => (m: ProcessModel) => removeStep(m, { stepId: m.steps.find(s => s.name === name)!.id }).model;
const titled = (d: DocTree, title: string) => { const s = d.sections.find(x => x.title === title); assert.ok(s, `the section "${title}"`); return s; };
/** The titles of the sections that hold these words. */
const under = (d: DocTree, words: string) => d.sections.filter(s => JSON.stringify(s.blocks).includes(words)).map(s => s.title);
/** An edit as every release before this kept one: under the section's number alone. */
const keptBefore = (d: DocTree, title: string, words: string): SectionEdit => { const s = titled(d, title); return makeEdit(d.type, s.id, `<p>${words}</p>`, hashText(narrativeHtml(s))); };

for (const [when, edit] of [
  ['saved before this fix, under the number alone', keptBefore],
  ['saved now', (d: DocTree, title: string, words: string) => newEdit(d.type, titled(d, title), `<p>${words}</p>`)],
] as const) test(`a step taken out: a person's words stay on their requirement, in the approved version too (${when})`, async () => {
  const { store, p, documents } = await open();
  const { frd, pdd } = await documents();
  await store.saveDocumentEdit(p.id, edit(frd!, 'FR-003 Check mandatory fields', 'Made-up: ours for FR-003.'));
  await store.saveDocumentEdit(p.id, edit(frd!, 'FR-001 Log invoice', 'Made-up: ours for FR-001.'));
  await store.saveDocumentEdit(p.id, edit(frd!, 'Data requirements', 'Made-up: ours on the data.'));
  await store.saveDocumentEdit(p.id, edit(pdd!, 'Detailed As-Is steps', 'Made-up: ours on the steps.'));
  assert.deepEqual(under((await documents()).frd!, 'ours for FR-003'), ['FR-003 Check mandatory fields']);

  const after = await documents(withoutStep('Log invoice'));
  // The list closed up: the number FR-003 had is now FR-005's.
  assert.equal(after.frd!.sections.find(s => s.id === titled(frd!, 'FR-003 Check mandatory fields').id)!.title, 'FR-005 Return invoice to vendor');
  assert.deepEqual(under(after.frd!, 'ours for FR-003'), ['FR-003 Check mandatory fields']);
  assert.deepEqual(under(after.frd!, 'ours for FR-001'), [], 'its requirement is gone, so it stands under no other');
  assert.deepEqual(under(after.frd!, 'ours on the data'), ['Data requirements']);
  assert.deepEqual(under(after.pdd!, 'ours on the steps'), ['Detailed As-Is steps']);
  // Back in the process: every one is where it was, as edited.
  const back = await documents();
  assert.deepEqual(under(back.frd!, 'ours for FR-001'), ['FR-001 Log invoice']);
  assert.deepEqual(under(back.frd!, 'ours for FR-003'), ['FR-003 Check mandatory fields']);
});

test('every requirement and unit of the sample, each step taken out in turn: no words under another, and none out of sight', async () => {
  const { documents } = await open();
  const before = await documents();
  const listed = (d: DocTree) => d.sections.filter(s => /^(FR|AU)-\d+ /.test(s.title));
  const whole = (title: string) => /^FR-\d+/.exec(title)?.[0] ?? title;
  let checked = 0, gone = 0;
  const steps: string[] = [];
  await documents(m => { steps.push(...m.steps.map(s => s.name)); return m; });
  assert.ok(steps.length > 5);
  for (const type of ['frd', 'sdd'] as const) {
    const was = before[type]!;
    const now = listed(was).map((s, i) => newEdit(type, s, `<p>Made-up words ${i} now.</p>`));
    // From before: a unit has no generated text to know it by, so only requirements are told apart.
    const old = type === 'frd' ? listed(was).map((s, i) => keptBefore(was, s.title, `Made-up words ${i} before.`)) : [];
    for (const name of steps) {
      const after = (await documents(withoutStep(name)))[type]!;
      for (const edits of [now, old]) {
        const { doc } = applyEdits(after, edits);
        const missing = new Set(editsNotShown(after, edits).map(x => x.opening));
        edits.forEach((e, i) => {
          const words = e.html.replace(/<[^>]+>/g, '');
          const at = under(doc, words).map(whole);
          if (missing.has(words)) { assert.deepEqual(at, [], `${name}: ${words} is listed and shown`); gone++; }
          else assert.deepEqual(at, [whole(listed(was)[i]!.title)], `${name}: ${words}`);
          checked++;
        });
      }
    }
  }
  assert.ok(checked > 500 && gone > 0, `${checked} placed, ${gone} listed`);
});

test('an automation unit: its words stay while its title is the same, as a comment does; a closing list takes none', async () => {
  const { documents } = await open();
  const { sdd } = await documents();
  const unit = sdd!.sections.filter(s => /^AU-/.test(s.title));
  const e = newEdit('sdd', unit[1]!, '<p>Made-up: ours for the second unit.</p>');
  assert.deepEqual(under(applyEdits(sdd!, [e]).doc, 'the second unit'), [unit[1]!.title]);
  const after = (await documents(withoutStep('Log invoice'))).sdd!;
  assert.notEqual(after.sections.find(s => s.id === unit[1]!.id)!.title, unit[1]!.title, 'another unit has its number now');
  assert.deepEqual(under(applyEdits(after, [e]).doc, 'the second unit'), []);
  assert.deepEqual(editsNotShown(after, [e]).map(x => x.sectionKey), [unit[1]!.title]);
  // "Agent design" is section 13 only while an agent is used; without one, 13 is the closing list.
  const small = (title: string): DocTree => ({ type: 'sdd', title: '', subtitle: '', control: [], openItems: [], sections: [{ id: 's-13', number: '13', title, level: 1, blocks: [{ kind: 'paragraph', text: 'Made-up.' }] }] });
  const agent = newEdit('sdd', small('Agent design').sections[0]!, '<p>Made-up: ours on the agent.</p>');
  assert.deepEqual(under(applyEdits(small('Agent design'), [agent]).doc, 'on the agent'), ['Agent design']);
  assert.deepEqual(under(applyEdits(small('Open design decisions'), [agent]).doc, 'on the agent'), []);
});

const para = (text: string): Block => ({ kind: 'paragraph', text });
const frdOf = (...reqs: [string, string][]): DocTree => ({ type: 'frd', title: '', subtitle: '', control: [], openItems: [], sections: reqs.map(([title, text], i) => ({ id: `s-3-${i + 1}`, number: `3.${i + 1}`, title, level: 2, blocks: [para(text)] })) });
const A: [string, string] = ['FR-001 A', 'Made-up A.'], B: [string, string] = ['FR-002 B', 'Made-up B.'], C: [string, string] = ['FR-003 C', 'Made-up C.'];

test('an edit from before whose own text also changed stays at its number and asks for a review, as before', () => {
  const e = makeEdit('frd', 's-3-2', '<p>Ours.</p>', hashText('<p>Made-up B, as it once read.</p>'));
  const { doc, status } = applyEdits(frdOf(A, B, C), [e]);
  assert.deepEqual(under(doc, 'Ours.'), ['FR-002 B']);
  assert.equal(status['s-3-2']!.state, 'needs_review');
});

test('two edits never share a section, and the one left over is listed', () => {
  const before = makeEdit('frd', 's-3-2', '<p>Before.</p>', hashText('<p>Made-up B.</p>'));
  const now = newEdit('frd', frdOf(A, B, C).sections[1]!, '<p>Now.</p>');
  for (const edits of [[before, now], [now, before]]) {
    const { doc } = applyEdits(frdOf(A, B, C), edits);
    assert.deepEqual([under(doc, 'Before.'), under(doc, 'Now.')], [[], ['FR-002 B']]);
    assert.deepEqual(editsNotShown(frdOf(A, B, C), edits).map(x => x.opening), ['Before.']);
  }
});

test('a requirement reworded and moved keeps its words and asks for a review; a layout\'s own names change nothing', () => {
  const e = newEdit('frd', frdOf(A, B, C).sections[2]!, '<p>Ours for C.</p>');
  assert.equal(e.sectionKey, 'FR-003');
  const now = frdOf(A, ['FR-003 C, renamed', 'Made-up C, reworded.']);
  const { doc, status } = applyEdits(now, [e]);
  assert.deepEqual(under(doc, 'Ours for C.'), ['FR-003 C, renamed']);
  assert.equal(status['s-3-2']!.state, 'needs_review');
  const laid = applyLayout(doc, { sections: { '3.2': { title: 'Our own name' } }, custom: [] });
  assert.ok(bodyLines(laid).includes('Ours for C.'));
});

test('saving over an edit from before renames its row; two people at once, the second is told; no words are written over', async () => {
  const { store, p, documents } = await open();
  const { frd } = await documents();
  const old = keptBefore(frd!, 'FR-003 Check mandatory fields', 'Made-up: first.');
  const at = await store.saveDocumentEdit(p.id, old) as string;
  // The step goes, and a person writes on the requirement that now has FR-003's old number: a row of its own.
  const after = (await documents(withoutStep('Log invoice'))).frd!;
  const other = newEdit('frd', titled(after, 'FR-005 Return invoice to vendor'), '<p>Made-up: for FR-005.</p>');
  await store.saveDocumentEdit(p.id, other, null);
  const mine = { ...old, sectionKey: newEdit('frd', titled(after, 'FR-003 Check mandatory fields'), '<p>x</p>').sectionKey, html: '<p>Made-up: second.</p>' };
  await store.saveDocumentEdit(p.id, mine, at, old.sectionKey);
  assert.deepEqual((await store.listDocumentEdits(p.id)).map(e => [e.sectionKey, e.html]).sort(), [['FR-003', '<p>Made-up: second.</p>'], ['FR-005', '<p>Made-up: for FR-005.</p>']]);
  // A colleague who read the row before it was renamed.
  await assert.rejects(store.saveDocumentEdit(p.id, { ...mine, html: '<p>Theirs.</p>' }, at, old.sectionKey), (e: any) => e.code === CHANGED_MEANWHILE);
  await assert.rejects(store.removeDocumentEdit(p.id, 'frd', old.sectionKey, at), (e: any) => e.code === CHANGED_MEANWHILE);
  // Renaming onto a row that is there already is refused too.
  const stamp = (await store.listDocumentEdits(p.id)).find(e => e.sectionKey === 'FR-005')!.updatedAt!;
  await assert.rejects(store.saveDocumentEdit(p.id, mine, stamp, 'FR-005'), (e: any) => e.code === CHANGED_MEANWHILE);
  const final = await documents(withoutStep('Log invoice'));
  assert.deepEqual([under(final.frd!, 'second.'), under(final.frd!, 'for FR-005.')], [['FR-003 Check mandatory fields'], ['FR-005 Return invoice to vendor']]);
});
