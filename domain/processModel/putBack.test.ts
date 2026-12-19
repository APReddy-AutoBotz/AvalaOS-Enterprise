// Put a process back as it was before a change (night plan 3 of 13 December 2026, third chat, task 2; kept open for the
// owner). The earlier state is rebuilt from the record (the revision's start and each earlier edit's patch), the person
// reads what will change before anything is saved, the put-back is one more edit on the working draft, the approved
// version is never touched, and the put-back can itself be put back. It answers the map sweep's finding (#514): a step
// taken out and drawn again came back bare; put back, it comes back whole. Made-up edits on the demo's sample.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import type { JourneyStore } from '../../journey/store/types.ts';
import type { ProcessModel } from './types.ts';
import { diff } from './jsonPatch.ts';
import { validateModel } from './validate.ts';
import { putBackLines, putBackPatch, putBackSummary, stateBefore } from './putBack.ts';
import { closeQuestions } from './patch.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));

async function open() {
  const store = createMemoryStore({ demo: { ...demo, versions: [], keptLooks: [] } });
  const ws = (await store.listWorkspaces())[0]!;
  const p = (await store.listProcesses(ws.id))[0]!;
  return { store, p };
}
/** One saved edit, as the editors save one: the change from the draft as it stands, as a patch. */
async function edit(store: JourneyStore, processId: string, summary: string, change: (m: ProcessModel) => ProcessModel) {
  const d = await store.startDraft(processId);
  const next = change(structuredClone(d.model));
  assert.ok(validateModel(next).valid, summary);
  await store.savePatch(d.revisionId, d.seq, diff(d.model, next), 'user', summary);
}
/** What History's "Put it back" does, as the drawer does it. */
async function putBack(store: JourneyStore, processId: string, revisionId: string, seq: number) {
  const earlier = (await store.modelBefore(revisionId, seq))!;
  const d = await store.startDraft(processId);
  const lines = putBackLines(d.model, earlier);
  const rev = (await store.listRevisions(processId)).find(r => r.id === revisionId)!;
  await store.savePatch(d.revisionId, d.seq, putBackPatch(d.model, earlier), 'user', putBackSummary(seq, rev.revNo));
  return lines;
}

test('rebuilt from the record: the state before each edit, and none when an earlier patch is missing', () => {
  const start = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8')) as ProcessModel;
  const a = structuredClone(start); a.meta.name = 'Made-up: A';
  const b = structuredClone(a); b.meta.name = 'Made-up: B';
  const edits = [{ seq: 1, patch: diff(start, a) }, { seq: 2, patch: diff(a, b) }];
  assert.deepEqual(stateBefore(start, edits, 1), start);
  assert.deepEqual(stateBefore(start, edits, 2), a);
  assert.deepEqual(stateBefore(start, edits, 3), b);
  assert.equal(stateBefore(start, [{ seq: 1, patch: null }, edits[1]!], 3), null);
  assert.equal(stateBefore(start, [edits[1]!], 3), null, 'an edit missing from the record');
});

test('a step taken out comes back whole, the approved version stays as it was, and the put-back can be put back', async () => {
  const { store, p } = await open();
  const approvedBefore = (await store.listRevisions(p.id)).find(r => r.state === 'approved')!;
  const approvedModel = structuredClone((await store.getModel(approvedBefore.id))!);
  const draft0 = await store.startDraft(p.id);
  const victim = draft0.model.steps.find(s => s.systemIds.length > 0 && s.description)!;
  const rule = draft0.model.rules[0]!;
  const role = draft0.model.roles[0]!;
  const app = draft0.model.systems[0]!;
  const question = draft0.model.openQuestions.find(q => q.status === 'open')!;

  // Edit 1: a rule and a role changed. Edit 2: the step taken out, as the map editor does (its paths go with it).
  await edit(store, p.id, 'Made-up: a rule and a role', m => {
    m.rules.find(r => r.id === rule.id)!.action = 'Made-up: hold the invoice';
    m.roles.find(r => r.id === role.id)!.name = 'Made-up: renamed role';
    m.systems.find(s => s.id === app.id)!.name = 'Made-up: renamed application';
    return m;
  });
  await edit(store, p.id, 'Made-up: a step taken out', m => {
    m.steps = m.steps.filter(s => s.id !== victim.id);
    const ins = m.flows.filter(f => f.to === victim.id), outs = m.flows.filter(f => f.from === victim.id);
    m.flows = m.flows.filter(f => f.from !== victim.id && f.to !== victim.id);
    for (const i of ins) for (const o of outs) if (!m.flows.some(f => f.from === i.from && f.to === o.to)) m.flows.push({ id: `f-made-up-${i.id}-${o.id}`, from: i.from, to: o.to });
    for (const e of m.exceptions) e.stepIds = e.stepIds.filter(id => id !== victim.id);
    m.openQuestions = m.openQuestions.filter(q => JSON.stringify(q.target).indexOf(victim.id) < 0);
    return m;
  });
  // Edit 3: a question answered.
  await edit(store, p.id, 'Made-up: an answer', m => closeQuestions(m, { questionIds: [question.id], answer: 'Made-up: the AP Clerk' }).model);

  const working = (await store.listRevisions(p.id)).find(r => r.state === 'working')!;
  assert.equal(working.seq, 3);

  // Put back as it was before edit 2: the step comes back with its description and applications.
  const lines = await putBack(store, p.id, working.id, 2);
  assert.ok(lines.includes(`Brings back the step "${victim.name}"`), JSON.stringify(lines));
  assert.ok(lines.some(l => l.startsWith(`Opens again the question "${question.question}"`)), JSON.stringify(lines));
  assert.ok(!lines.some(l => /rule|role|application/.test(l)), 'edit 1 stays');
  const after = (await store.getModel(working.id))!;
  const back = after.steps.find(s => s.id === victim.id)!;
  assert.deepEqual(back, victim, 'the step comes back whole, not bare');
  assert.equal(after.rules.find(r => r.id === rule.id)!.action, 'Made-up: hold the invoice', 'what came before the change stays');
  assert.ok(validateModel(after).valid);

  // History reads it, in order.
  const h = await store.history(p.id);
  const mine = h.edits.filter(e => e.revisionId === working.id).map(e => e.summary);
  assert.deepEqual(mine, ['Made-up: a rule and a role', 'Made-up: a step taken out', 'Made-up: an answer', `Put back as it was before edit 2 of revision ${working.revNo}`]);

  // The approved version is as it was.
  const approvedNow = (await store.listRevisions(p.id)).find(r => r.id === approvedBefore.id)!;
  assert.equal(approvedNow.state, 'approved');
  assert.deepEqual(await store.getModel(approvedBefore.id), approvedModel);

  // The put-back put back: the draft is as it was after edit 3.
  const beforeFour = (await store.modelBefore(working.id, 4))!;
  const lines2 = await putBack(store, p.id, working.id, 4);
  assert.ok(lines2.includes(`Takes out the step "${victim.name}"`), JSON.stringify(lines2));
  assert.deepEqual(await store.getModel(working.id), beforeFour);

  // Before edit 1, on top: everything the draft changed goes, said in words.
  const lines3 = putBackLines((await store.getModel(working.id))!, (await store.modelBefore(working.id, 1))!);
  for (const l of [`Puts back the details of the rule "${rule.name}"`, `Renames the role "Made-up: renamed role" back to "${role.name}"`, `Renames the application "Made-up: renamed application" back to "${app.name}"`, `Brings back the step "${victim.name}"`]) {
    assert.ok(lines3.includes(l), `${l} in ${JSON.stringify(lines3)}`);
  }
  assert.deepEqual(await store.modelBefore(working.id, 1), approvedModel, 'a draft starts from the approved revision');
});

test('a revision whose earlier edits were kept before patches were cannot be put back', async () => {
  const { store, p } = await open();
  const approved = (await store.listRevisions(p.id)).find(r => r.state === 'approved')!;
  const h = await store.history(p.id);
  const old = h.edits.find(e => e.revisionId === approved.id && e.seq > 1);
  assert.ok(old, 'the demo keeps edits from before patches were kept');
  assert.equal(await store.modelBefore(approved.id, old!.seq), null);
});

test('nothing to put back when the process is already as it was', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8')) as ProcessModel;
  assert.deepEqual(putBackPatch(m, structuredClone(m)), []);
  assert.deepEqual(putBackLines(m, structuredClone(m)), []);
});
