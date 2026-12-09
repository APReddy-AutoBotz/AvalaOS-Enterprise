// The documents agree (night 2, item 8), on the invoice sample, the made-up onboarding process and the made-up
// refunds process: every document the process offers is built as the Documents page builds it, and
//   - no section is empty;
//   - every requirement is traced: to what it came from in the pack, and the FRD or BRD names it, a functional one
//     with its test case;
//   - the open questions agree: the PDD and the BRD list the same ones, every one recorded and every one the
//     process itself raises; the pack counts every one recorded, as the PDD lists them; My work, the weekday email
//     and Closing the gaps count the same, and My work and the email ask the same of the same people.
// One disagreement is found and left to the third chat, whose screen the evidence pack is (round 2, rule 17): the
// number the pack gives for the screens leaves out the questions the process raises itself. Its test is a "todo":
// reported, not failing, and it passes once the pack is fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { emptyDecisions } from '../../domain/assess/decisions.ts';
import { deriveRequirements } from '../../domain/requirements/derive.ts';
import { reconcile } from '../../domain/requirements/register.ts';
import { buildKeptDocuments, keptTypes, type KeepInput } from '../../domain/docs/keep.ts';
import type { DocTree, Section } from '../../domain/docs/tree.ts';
import { openCountNote } from '../../domain/docs/evidence.ts';
import { openGapsOf } from '../../domain/questions/closedGaps.ts';
import { matterOf } from '../../domain/questions/matter.ts';
import { firstListCounts } from '../../domain/questions/counts.ts';
import { triage } from '../../domain/questions/triage.ts';
import { digestFacts } from '../../domain/work/digest.ts';
import { needsFor, openOn, type ProcessFacts } from '../../domain/work/home.ts';
import { loadSample } from '../ask/sample.ts';
import { hrModel } from '../ask/hr/model.ts';
import { refundsModel } from '../ask/refunds/model.ts';

const sample = await loadSample();
const PROCESSES: [string, ProcessModel][] = [['the invoice sample', sample.model], ['onboarding (made up)', hrModel()], ['refunds (made up)', refundsModel()]];

function build(m: ProcessModel) {
  const assessment = assessProcess(m);
  const requirements = reconcile(deriveRequirements(m, assessment), []).requirements;
  const input: KeepInput = {
    model: m, assessment, decisions: emptyDecisions(), sources: [], requirements,
    revision: { label: 'Working draft', state: 'working', date: '10 December 2026' },
    edits: [], testEdits: [], layouts: {},
    evidence: { revisions: [{ revNo: 1, state: 'working', createdAt: '2026-12-10T00:00:00Z', approvedAt: null, approvedBy: null }], revNo: 1, allSources: [], proposals: [], boardStatus: {}, comments: [], names: {} },
  };
  return { assessment, requirements, input, docs: buildKeptDocuments(input).documents, types: keptTypes(input) };
}

const textOf = (d: DocTree) => JSON.stringify(d.sections);
/** What the screens count as open: Closing the gaps' questions, My work's and the weekday email's first list together. */
const screensCount = (m: ProcessModel, a: ReturnType<typeof assessProcess>) => triage(m, a).items.filter(i => !i.deferred).length;
const sectionByTitle = (d: DocTree, title: string) => d.sections.find(s => s.title === title)!;
/** A section is empty when it holds nothing and is not a heading whose sub-sections follow. */
const emptySections = (d: DocTree): Section[] => d.sections.filter((s, i) => !s.blocks.length && !(s.level === 1 && d.sections[i + 1]?.level === 2));

/** The open questions a document lists: by their words, a question about the objective or the owner by its matter. */
function questionsListed(d: DocTree, m: ProcessModel): Set<string> {
  const stored = m.openQuestions.filter(q => q.status === 'open');
  const gaps = openGapsOf(m);
  const out = new Set<string>();
  for (const o of d.openItems) {
    const matter = matterOf(o);
    if (matter) { out.add(`matter:${matter}`); continue; }
    if (stored.some(q => q.question === o.text) || gaps.some(g => g.label === o.text)) out.add(o.text);
  }
  return out;
}
/** Every open question the record holds or the process raises, the same way. */
function questionsHeld(m: ProcessModel): Set<string> {
  const out = new Set<string>();
  for (const x of [...m.openQuestions.filter(q => q.status === 'open').map(q => ({ text: q.question, target: q.target })), ...openGapsOf(m).map(g => ({ text: g.label, target: g.target }))]) {
    const matter = matterOf(x);
    out.add(matter ? `matter:${matter}` : x.text);
  }
  return out;
}

for (const [name, m] of PROCESSES) {
  const { assessment, requirements, docs, types } = build(m);

  test(`${name}: every document it offers is built, and none has an empty section`, () => {
    assert.ok(types.includes('pdd') && types.includes('brd') && types.includes('evidence'), types.join(', '));
    for (const t of types) {
      const d = docs[t]!;
      assert.ok(d.sections.length > 0, t);
      assert.deepEqual(emptySections(d).map(s => `${s.number} ${s.title}`), [], `${t} has an empty section`);
    }
  });

  test(`${name}: every requirement is traced, in the pack, the FRD or BRD, and a functional one in the test pack`, () => {
    const active = requirements.filter(r => r.state === 'active');
    assert.ok(active.length > 0);
    const pack = docs.evidence!;
    const table = sectionByTitle(pack, 'Requirements and where each came from').blocks.find(b => b.kind === 'table') as Extract<Section['blocks'][number], { kind: 'table' }>;
    for (const r of active) {
      const row = table.rows.find(x => x[0]!.text === r.code);
      assert.ok(row, `${r.code} is in the pack`);
      assert.ok(row![2]!.text.trim() && !/^Not recorded$/.test(row![2]!.text), `${r.code} says what it came from: "${row![2]!.text}"`);
      assert.ok(r.stepIds.length + r.ruleIds.length + r.exceptionIds.length + r.traces.length > 0 || r.key === 'objective' || (r.key ?? '').startsWith('control:'), `${r.code} links to the process`);
      const where = r.kind === 'BR' ? docs.brd! : docs.frd!;
      assert.ok(textOf(where).includes(r.code), `${r.code} is in the ${r.kind === 'BR' ? 'BRD' : 'FRD'}`);
      if (r.kind === 'FR' && docs.tests) assert.ok(textOf(docs.tests).includes(r.code), `${r.code} has a test case`);
    }
  });

  test(`${name}: the open questions agree across the PDD, the BRD, the pack, My work, the weekday email and Closing the gaps`, () => {
    const held = questionsHeld(m);
    // The PDD and the BRD list every open question, the same ones.
    assert.deepEqual([...questionsListed(docs.pdd!, m)].sort(), [...held].sort(), 'the PDD');
    assert.deepEqual([...questionsListed(docs.brd!, m)].sort(), [...held].sort(), 'the BRD');
    // The pack counts every one recorded, the same the PDD lists.
    const stored = m.openQuestions.filter(q => q.status === 'open');
    const notEvidenced = sectionByTitle(docs.evidence!, 'What is not evidenced');
    const counts = Object.fromEntries((notEvidenced.blocks.find(b => b.kind === 'keyValue') as Extract<Section['blocks'][number], { kind: 'keyValue' }>).rows.map(r => [r.key, r.value.text]));
    assert.equal(counts['Open questions'], String(stored.length));
    assert.equal(stored.filter(q => docs.pdd!.openItems.some(o => o.text === q.question || (matterOf(o) && matterOf(o) === matterOf({ text: q.question, target: q.target })))).length, stored.length);
    // Closing the gaps lists them; My work and the email count them in the first list.
    const shown = screensCount(m, assessment);
    const counted = firstListCounts(m)!;
    assert.equal(counted.now + counted.found + counted.wait, shown);
    const facts: ProcessFacts = { id: 'p1', name: m.meta.name, analystId: 'u-a', architectId: null, approverId: null, status: 'draft', openQuestions: stored.length, proposalsWaiting: 0 };
    const onMyWork: ProcessFacts = { ...facts, questions: counted };
    const inEmail = digestFacts({ ...facts, model: m, look: null, dismissed: [] });
    assert.deepEqual(inEmail.questions, onMyWork.questions);
    const me = { userId: 'u-a', role: 'editor', canApprove: false } as never;
    assert.deepEqual(needsFor(me, [inEmail]), needsFor(me, [onMyWork]));
    assert.deepEqual(openOn(inEmail), openOn(onMyWork));
  });

  test(`${name}: the number the evidence pack gives for the screens is the number they show`, {
    todo: 'For the third chat (the evidence pack, round 2 rule 17): openCountNote counts only stored questions, so on the sample the pack says "The screens show 7" where Closing the gaps, My work and the email show 12, and on onboarding and refunds it gives no number beside 10 and 9 where they show 27 and 29',
  }, () => {
    const stored = m.openQuestions.filter(q => q.status === 'open');
    const note = openCountNote(m, assessment, stored);
    assert.ok(textOf(docs.evidence!).includes(JSON.stringify(note).slice(1, -1)), 'the note is in the pack');
    const said = Number(note.match(/The screens show (\d+)/)?.[1] ?? stored.length);
    assert.equal(said, screensCount(m, assessment), note);
  });
}
