import { test } from 'node:test';
import { answeredSectionId } from './answeredQuestions.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { assessProcess } from '../assess/process.ts';
import { emptyDecisions, withOverride } from '../assess/decisions.ts';
import { deriveRequirements } from '../requirements/derive.ts';
import { reconcile } from '../requirements/register.ts';
import { deriveProposals } from '../workitems/derive.ts';
import type { Proposal } from '../workitems/register.ts';
import { testPack } from './tests.ts';
import { toMarkdown } from './markdown.ts';
import { buildEvidence, NOT_RECORDED, type EvidenceInput, dateTime } from './evidence.ts';
import type { DocTree } from './tree.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const ANA = 'u-ana', BEN = 'u-ben';

function fixture(over: Partial<EvidenceInput> = {}): EvidenceInput {
  const m = gold;
  const step = assessProcess(m).steps.find(s => !s.alreadyAutomated)!;
  const decisions = withOverride(emptyDecisions(), step, { approach: step.winner === 'human' ? 'rpa' : 'human', rationale: 'The team wants a person here.', by: 'ana@example.com', at: '2026-11-14T10:00:00Z' });
  const assessment = assessProcess(m, { decisions });
  const requirements = reconcile(deriveRequirements(m, assessment), []).requirements;
  const base = { model: m, assessment, decisions, sources: [], requirements, revision: { label: 'Revision 2', state: 'approved' as const, date: '16 November 2026' } };
  const proposals: Proposal[] = deriveProposals(base, []).proposals.map((p, i) => ({
    key: p.key, type: p.type, parentKey: p.parentKey, title: p.title, description: p.description, acceptance: p.acceptance, stepIds: p.stepIds,
    requirements: p.requirements, state: i === 0 ? 'confirmed' : 'proposed', rejectedReason: null, edited: false, order: i, workItemId: i === 0 ? 'w1' : null,
  } as Proposal));
  return {
    ...base,
    revisions: [
      { revNo: 2, state: 'approved', createdAt: '2026-11-15T09:00:00Z', approvedAt: '2026-11-16T08:00:00Z', approvedBy: ANA },
      { revNo: 1, state: 'superseded', createdAt: '2026-11-12T09:00:00Z', approvedAt: '2026-11-13T08:00:00Z', approvedBy: 'u-gone' },
    ],
    revNo: 2,
    allSources: [
      { key: 'S1', title: 'Discovery call', kind: 'Call transcript', createdAt: '2026-11-12T08:00:00Z', passages: 120, archived: false },
      { key: 'S9', title: 'Old notes', kind: '', createdAt: '2026-11-12T08:05:00Z', passages: 4, archived: true },
    ],
    proposals, boardStatus: { w1: 'in_progress' }, testEdits: [],
    comments: [
      { id: 'c1', docType: 'pdd', sectionKey: 's-2-4', sectionTitle: 'Detailed As-Is steps', authorId: BEN, body: 'Step 4 misses the call-back.', createdAt: '2026-11-15T10:00:00Z', editedAt: null, resolvedAt: '2026-11-15T12:00:00Z', resolvedBy: ANA },
      { id: 'c2', docType: 'brd', sectionKey: 's-1', sectionTitle: 'Introduction', authorId: 'u-gone', body: 'Who signs this?', createdAt: '2026-11-15T11:00:00Z', editedAt: null, resolvedAt: null, resolvedBy: null },
    ],
    names: { [ANA]: 'Ana Rao', [BEN]: 'Ben Iyer' },
    ...over,
  };
}
const section = (d: DocTree, n: string) => d.sections.find(s => s.number === n)!;
const tableOf = (d: DocTree, n: string, caption?: string) => section(d, n).blocks.find(b => b.kind === 'table' && (!caption || b.caption === caption)) as Extract<DocTree['sections'][0]['blocks'][0], { kind: 'table' }>;
const kv = (d: DocTree, n: string) => Object.fromEntries((section(d, n).blocks.find(b => b.kind === 'keyValue') as any).rows.map((r: any) => [r.key, r.value.text]));

test('the pack has its ten sections, in order, built by rule from the record', () => {
  const d = buildEvidence(fixture());
  assert.equal(d.type, 'evidence');
  assert.deepEqual(d.sections.map(s => s.title), ['What this pack covers', 'The sources', 'Requirements and where each came from', 'From requirement to work to test', 'The test cases as they stand', 'Decisions people made', 'Questions answered', 'Calls', 'Review comments', 'What is not evidenced']);
  // The approval window's link (3.4) opens this section by its id.
  assert.equal(d.sections.find(s => s.title === 'Questions answered')!.id, answeredSectionId(false));
  // 1: who approved and when; earlier approvals, a person no longer in the workspace not recorded.
  assert.equal(kv(d, '1')['Approved by'], 'Ana Rao');
  assert.equal(kv(d, '1')['Approved on'], '16 November 2026');
  assert.deepEqual(tableOf(d, '1').rows.map(r => r.map(c => c.text)), [['Revision 1', NOT_RECORDED, '13 November 2026']]);
  // 2: the sources, archived ones marked, a missing kind not recorded.
  assert.deepEqual(tableOf(d, '2').rows.map(r => r.map(c => c.text)), [
    ['Discovery call (S1)', 'Call transcript', '12 November 2026', '120', 'In use'], ['Old notes (S9)', NOT_RECORDED, '12 November 2026', '4', 'Archived']]);
  // 3: every active requirement, with what it came from and where in the sources.
  const active = fixture().requirements!.filter(r => r.state === 'active');
  const reqRows = tableOf(d, '3').rows;
  assert.equal(reqRows.length, active.length);
  const step1 = reqRows.find(r => r[2]!.text.startsWith('Step '))!;
  assert.ok(step1[3]!.text.length > 0);
  // 6: the decision with its reason; the person recorded by email address is not named.
  const dec = tableOf(d, '6').rows;
  assert.equal(dec.length, 1);
  assert.equal(dec[0]![3]!.text, 'The team wants a person here.');
  assert.equal(dec[0]![4]!.text, NOT_RECORDED);
  assert.equal(dec[0]![5]!.text, '14 November 2026');
  // 9: comments with who wrote and who resolved, by name only.
  const com = tableOf(d, '9').rows.map(r => r.map(c => c.text));
  assert.deepEqual(com.map(r => [r[0], r[1], r[3], r[5]]), [['BRD', 'Introduction', NOT_RECORDED, 'Open'], ['PDD', 'Detailed As-Is steps', 'Ben Iyer', 'Resolved by Ana Rao on 15 November 2026']]);
  // Nothing the record does not hold: no email address anywhere, no AI wording.
  assert.doesNotMatch(toMarkdown(d), /@|example\.com/);
});

test('every active functional requirement is in section 4, with its work, its status on the board and its tests', () => {
  const f = fixture();
  const d = buildEvidence(f);
  const frs = f.requirements!.filter(r => r.state === 'active' && r.kind === 'FR');
  assert.ok(frs.length > 20);
  const rows = tableOf(d, '4').rows;
  assert.equal(rows.length, frs.length);
  for (const r of frs) assert.ok(rows.some(x => x[0]!.text.startsWith(`${r.code}:`)), r.code);
  assert.ok(rows.some(x => /on the board: In progress/.test(x[1]!.text)));
  const cases = testPack(f).cases;
  for (const x of rows) if (!x[2]!.missing) assert.ok(x[2]!.text.split(', ').every(code => cases.some(c => c.code === code)));
  // The sample has requirements with no criterion yet: their test has no expected result, said plainly.
  assert.ok(rows.some(x => x[3]!.text.includes('The test has no expected result')));
});

test('a requirement with no test appears in section 9; a working draft says it is not evidence of an approved state', () => {
  const f = fixture();
  const fr = f.requirements!.find(r => r.state === 'active' && r.kind === 'FR')!;
  const only = testPack(f).cases.filter(c => c.requirement === fr.code);
  const d = buildEvidence({ ...f, testEdits: only.map(c => ({ caseCode: c.code, fields: {}, setAside: true, baseHash: null })) });
  const row = tableOf(d, '4').rows.find(x => x[0]!.text.startsWith(`${fr.code}:`))!;
  assert.match(row[3]!.text, /No test case/);
  assert.match(toMarkdown(d), new RegExp(`Functional requirements with no test case:[\\s\\S]*${fr.code}: `));
  assert.ok(tableOf(d, '5').rows.some(x => x[0]!.text === only[0]!.code && x[4]!.text === 'Set aside'));
  // From a working draft: said at the top, and nobody is named as approver.
  const draft = buildEvidence({ ...f, revision: { ...f.revision, state: 'working' }, revisions: [{ revNo: 3, state: 'working', createdAt: '2026-11-16T09:00:00Z', approvedAt: null, approvedBy: null }, ...f.revisions], revNo: 3 });
  const first = section(draft, '1').blocks[0]!;
  assert.equal(first.kind, 'callout');
  assert.match((first as any).text, /^Built from a working draft: this pack is not evidence of an approved state/);
  assert.equal(kv(draft, '1')['Approved by'], 'Not approved');
  assert.equal(tableOf(draft, '1').rows.length, 2);
});

test('section 10 counts what is not evidenced from the record', () => {
  const f = fixture();
  const d = buildEvidence(f);
  const k = kv(d, '10');
  assert.equal(k['Open questions'], String(gold.openQuestions.filter(q => q.status === 'open').length));
  assert.equal(k['Typical items not confirmed'], '0');
  const noWork = f.requirements!.filter(r => r.state === 'active' && r.kind === 'FR' && !f.proposals.some(p => p.requirements.includes(r.code)));
  assert.equal(k['Functional requirements with no work item'], String(noWork.length));
});

test('the pack says what its count of open questions is: every one as recorded, and the number the screens show', async () => {
  const { openCountNote } = await import('./evidence.ts');
  const { firstListCounts } = await import('../questions/counts.ts');
  const { hrModel } = await import('../../eval/ask/hr/model.ts');
  const open = (m: ProcessModel) => m.openQuestions.filter(q => q.status === 'open');
  // What Closing the gaps, My work and the weekday email show: the first list's three groups together.
  const onScreens = (m: ProcessModel) => { const c = firstListCounts(m)!; return c.now + c.found + c.wait; };
  const said = (note: string, m: ProcessModel) => Number(note.match(/The screens show (\d+)/)?.[1] ?? open(m).length);
  // The sample: the screens show 12 (night 2: the pack said 7, counting only questions written down).
  const note = openCountNote(gold, assessProcess(gold), open(gold));
  assert.equal(note, `This is every open question as recorded, ${open(gold).length} in all. The screens show 12: they show repeated wordings of a question once, leave out 1 the record already answers and also ask 5 the process raises itself about what the record lacks.`);
  assert.equal(said(note, gold), onScreens(gold));
  // The made-up onboarding process: 10 recorded, 27 on the screens (the pack gave no number before).
  const hr = hrModel();
  const hrNote = openCountNote(hr, assessProcess(hr), open(hr));
  assert.equal(hrNote, 'This is every open question as recorded, 10 in all. The screens show 27: they also ask 17 the process raises itself about what the record lacks.');
  assert.equal(said(hrNote, hr), onScreens(hr));
  // A second wording of the same question: the pack counts both, the screens show it once.
  const two = structuredClone(gold);
  const first = open(two).find(q => q.target.kind === 'metric')!;
  two.openQuestions.push({ ...first, id: 'q-again', question: `${first.question.replace(/\?$/, '')}?` });
  const twoNote = openCountNote(two, assessProcess(two), open(two));
  assert.match(twoNote, /show repeated wordings of a question once/);
  assert.equal(said(twoNote, two), onScreens(two));
  // Nothing to say when the record and the screens hold the same questions: no gap, one question.
  const bare = { ...structuredClone(gold), openQuestions: [] as ProcessModel['openQuestions'] };
  if (onScreens(bare) === 0) assert.equal(openCountNote(bare, assessProcess(bare), []), 'This is every open question as recorded.');
  // And the sentence is under the count in the pack.
  const pack = buildEvidence(fixture());
  assert.ok(JSON.stringify(pack.sections.find(s => s.title === 'What is not evidenced')).includes(openCountNote(gold, fixture().assessment, open(gold))));
});

// ---- Package 14, pull request 5: the approved versions, and the pack kept with a version (part I) --------------

test('given the versions, section 1 lists them with who, when, why and how kept; an approval that is a version is listed once', () => {
  const d = buildEvidence(fixture({
    versions: [
      { number: 2, revNo: 2, approvedAt: '2026-11-16T08:00:00Z', approvedByName: 'Ana Rao', reason: 'The exception path changed.', keptAt: null, keptByName: null },
      { number: 1, revNo: 1, approvedAt: '2026-11-13T08:00:00Z', approvedByName: 'lee@example.com', reason: null, keptAt: '2026-11-14T08:00:00Z', keptByName: 'Ben Iyer' },
    ],
  }));
  assert.deepEqual(tableOf(d, '1', 'Approved versions').rows.map(r => r.map(c => c.text)), [
    ['Version 2', 'Ana Rao', '16 November 2026', 'The exception path changed.', 'At approval'],
    ['Version 1', NOT_RECORDED, '13 November 2026', 'The first approved version.', 'After approval, on 14 November 2026 by Ben Iyer'],
  ]);
  assert.equal(tableOf(d, '1', 'Earlier approved revisions'), undefined, 'every approval is a version, so none is listed again');
  assert.doesNotMatch(toMarkdown(d), /@|example\.com/);
});

test('an approval with no kept copy stays listed by revision, labelled', () => {
  const d = buildEvidence(fixture({ versions: [{ number: 1, revNo: 2, approvedAt: '2026-11-16T08:00:00Z', approvedByName: 'Ana Rao', reason: null }] }));
  assert.deepEqual(tableOf(d, '1', 'Earlier approved revisions').rows.map(r => r.map(c => c.text)), [['Revision 1', NOT_RECORDED, '13 November 2026', 'Approved before copies were kept']]);
  assert.equal(tableOf(d, '1', 'Approved versions').rows.length, 1);
});

test('without the versions the pack reads as before', () => {
  const d = buildEvidence(fixture());
  assert.equal(tableOf(d, '1', 'Approved versions'), undefined);
  assert.deepEqual(tableOf(d, '1', 'Earlier approved revisions').columns, ['Revision', 'Approved by', 'Approved on']);
});

test('a pack kept with a version says whose approval it records, first; a copy kept later says both', () => {
  const draft = fixture({ revision: { label: 'Approved version 3', state: 'approved', date: '24 November 2026' }, revNo: 3,
    revisions: [{ revNo: 3, state: 'working', createdAt: '2026-11-20T09:00:00Z', approvedAt: null, approvedBy: null }, ...fixture().revisions],
    versions: [{ number: 2, revNo: 2, approvedAt: '2026-11-16T08:00:00Z', approvedByName: 'Ana Rao', reason: 'The exception path changed.' }, { number: 1, revNo: 1, approvedAt: '2026-11-13T08:00:00Z', approvedByName: 'Ben Iyer', reason: null }],
    keptAs: { number: 3, approvedAt: '2026-11-24T05:00:00Z', approverName: 'Ana Rao', reason: 'The control was added.' } });
  const d = buildEvidence(draft);
  const first = section(d, '1').blocks[0] as { kind: string; text: string };
  assert.equal(first.kind, 'paragraph');
  assert.equal(first.text, 'Approved version 3, approved by Ana Rao on 24 November 2026');
  assert.equal(kv(d, '1')['Approved by'], 'Ana Rao');
  assert.equal(kv(d, '1')['Approved on'], '24 November 2026');
  assert.deepEqual(tableOf(d, '1', 'Approved versions').rows.map(r => r[0]!.text + ' · ' + r[3]!.text), ['Version 3 · The control was added.', 'Version 2 · The exception path changed.', 'Version 1 · The first approved version.']);
  assert.doesNotMatch(toMarkdown(d), /not evidence of an approved state/);

  const later = buildEvidence(fixture({ versions: [], keptAs: { number: 1, approvedAt: '2026-11-16T08:00:00Z', approverName: 'Ana Rao', reason: null, kept: { at: '2026-11-24T05:00:00Z', name: 'Ben Iyer' } } }));
  assert.equal((section(later, '1').blocks[0] as { text: string }).text, 'Approved version 1, approved by Ana Rao on 16 November 2026; kept after approval on 24 November 2026 by Ben Iyer');
  assert.deepEqual(tableOf(later, '1', 'Approved versions').rows.map(r => r.map(c => c.text)), [['Version 1', 'Ana Rao', '16 November 2026', 'The first approved version.', 'After approval, on 24 November 2026 by Ben Iyer']]);
  assert.deepEqual(tableOf(later, '1', 'Earlier approved revisions').rows.map(r => r[0]!.text), ['Revision 1'], 'the superseded approval had no copy');
});

test('"Questions answered" names a member, says "No longer in this workspace" for one who left, and "Not recorded" for no id', () => {
  const ids = gold.openQuestions.filter(q => q.status === 'open').slice(0, 3).map(q => q.id);
  const m: ProcessModel = JSON.parse(JSON.stringify(gold));
  const by = [ANA, 'u-left', undefined];
  ids.forEach((id, i) => Object.assign(m.openQuestions.find(q => q.id === id)!, { status: 'answered', answer: `Answer ${i}.`, answeredAt: '2026-12-07T06:00:00.000Z', answeredHow: 'typed', ...(by[i] ? { answeredBy: by[i] } : {}) }));
  const d = buildEvidence(fixture({ model: m }));
  const rows = tableOf(d, '7', 'Answered').rows;
  const who = (i: number) => rows.find(r => r[1]!.text === `Answer ${i}.`)![2]!.text;
  assert.deepEqual([who(0), who(1), who(2)], ['Ana Rao', 'No longer in this workspace', NOT_RECORDED]);
});

test('while the list of members has not loaded (or failed), nobody reads "No longer in this workspace"', () => {
  const id = gold.openQuestions.find(q => q.status === 'open')!.id;
  const m: ProcessModel = JSON.parse(JSON.stringify(gold));
  Object.assign(m.openQuestions.find(q => q.id === id)!, { status: 'answered', answer: 'Answer x.', answeredBy: ANA, answeredAt: '2026-12-07T06:00:00.000Z', answeredHow: 'typed' });
  const rows = tableOf(buildEvidence(fixture({ model: m, names: {} })), '7', 'Answered').rows;
  assert.equal(rows.find(r => r[1]!.text === 'Answer x.')![2]!.text, NOT_RECORDED);
  assert.ok(!JSON.stringify(rows).includes('No longer in this workspace'));
});

test('"Questions answered" gives the day and the time of an answer, in UTC', () => {
  const id = gold.openQuestions.find(q => q.status === 'open')!.id;
  const m: ProcessModel = JSON.parse(JSON.stringify(gold));
  Object.assign(m.openQuestions.find(q => q.id === id)!, { status: 'answered', answer: 'Answer t.', answeredBy: ANA, answeredAt: '2026-12-08T14:03:41.000Z', answeredHow: 'typed' });
  const rows = tableOf(buildEvidence(fixture({ model: m })), '7', 'Answered').rows;
  assert.equal(rows.find(r => r[1]!.text === 'Answer t.')![3]!.text, '8 December 2026, 14:03 UTC');
  assert.equal(dateTime('2026-12-08T04:05:00.000Z'), '8 December 2026, 04:05 UTC');
  assert.equal(dateTime(null), NOT_RECORDED);
  assert.equal(dateTime('yesterday'), NOT_RECORDED);
});
