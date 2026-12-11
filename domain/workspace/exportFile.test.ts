// The file a workspace's content downloads as (domain/workspace/exportFile.ts): what never goes in, names for ids,
// and its words. Made-up people and text only.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { WorkItem } from '../workitems/board.ts';
import { addressBook, APPROVED_BEFORE_COPIES, buildExportFile, standInFor, EMAIL_LEFT_OUT, EXPORT_FORMAT, exportFileName, exportSummary, isEmailAddress, NAME_NOT_RECORDED, problemLine, withoutAddresses, withoutEmailAddresses, type ExportInput } from './exportFile.ts';

const workItem: WorkItem = {
  id: 'i1', projectId: 'b1', parentId: null, type: 'story', title: 'Read invoices', description: '', acceptance: [], status: 'todo',
  priority: null, ownerId: 'u2', estimateHours: null, startDate: null, dueDate: null, processId: null, stepIds: [], requirements: [],
  snapshot: {}, updatedAt: '2026-12-04T00:00:00.000Z',
};

const input = (over: Partial<ExportInput> = {}): ExportInput => ({
  exportedAt: '2026-12-11T00:00:00.000Z', exportedByName: 'Asha Rao',
  workspace: { id: 'w1', name: 'Finance Operations', organizationName: 'Made-up Co' },
  people: [
    { userId: 'u1', name: 'Asha Rao', role: 'admin', email: 'asha.rao@made-up.example', canApprove: true },
    { userId: 'u2', name: 'Vikram Shah', role: 'editor', email: 'vikram@made-up.example' },
  ],
  applications: [],
  settings: null,
  processes: [{
    id: 'p1', name: 'Supplier invoices', description: '', updatedAt: '2026-12-10T00:00:00.000Z',
    people: { analystId: 'u2', architectId: null, approverId: 'gone' },
    sources: [{ key: 'doc-1', title: 'SOP', fileName: 'sop.docx', kind: 'sop', format: 'docx', createdAt: '2026-12-01T00:00:00.000Z', archived: false,
      passages: [{ locator: { paragraph: 1 }, kind: 'paragraph', text: 'Write to ap-team@made-up.example when an invoice is late.' }] }],
    revisions: [{ revNo: 1, state: 'approved', createdAt: '2026-12-01T00:00:00.000Z', approvedAt: '2026-12-02T00:00:00.000Z', approvedBy: 'u1' }],
    workingDraft: null,
    versions: [{ number: null, revNo: 1, approvedAt: '2026-12-02T00:00:00.000Z', approvedByName: null, approvedById: 'u1', reason: null, keptAt: null, keptByName: null, model: { meta: { owner: { by: 'old.style@made-up.example' } } }, documents: null }],
    documents: null, requirements: [], proposals: [],
    reviewComments: [{ docType: 'pdd', sectionKey: 's-1', sectionTitle: 'Purpose', authorId: 'u2', body: 'Looks right.', createdAt: '2026-12-03T00:00:00.000Z', editedAt: null, resolvedAt: null, resolvedBy: null }],
    testEdits: [], choices: null, history: [],
  }],
  boards: [{
    id: 'b1', name: 'Invoice automation', description: '', sprints: [],
    items: [workItem],
    comments: { i1: [{ authorId: 'u1', body: 'Start here.', createdAt: '2026-12-04T00:00:00.000Z', editedAt: null }] },
    history: { i1: [{ actorId: 'u1', kind: 'changed', field: 'owner', oldValue: null, newValue: 'u2', createdAt: '2026-12-04T00:00:00.000Z' }] },
  }],
  problems: [],
  ...over,
});

test('the file says what it is, and holds no person\'s email address', () => {
  const file = buildExportFile(input());
  assert.equal(file.format, EXPORT_FORMAT);
  assert.equal(file.version, 1);
  const text = JSON.stringify(file);
  assert.ok(!text.includes('asha.rao@made-up.example'), "an admin's address passed in is not written");
  assert.ok(!text.includes('vikram@made-up.example'));
  assert.ok(!('email' in file.people[0]!), 'people have no email field');
  // A value that was only an address (an old choice's "by") is replaced; text a person wrote is kept as written.
  assert.ok(!text.includes('old.style@made-up.example'));
  assert.ok(text.includes(EMAIL_LEFT_OUT));
  assert.ok(text.includes('Write to ap-team@made-up.example when an invoice is late.'));
  assert.ok(file.about.some(l => l.startsWith("Email addresses: wherever a member's address appears") && l.includes("an invited person's address") && l.includes('is kept as it was written')));
  assert.ok(file.about.some(l => l.includes('AI keys')));
});

test('people are named wherever the store gives an id; an id nobody has reads "Not recorded"', () => {
  const file = buildExportFile(input());
  const p = file.processes[0]!;
  assert.deepEqual(p.people, { analyst: 'Vikram Shah', architect: null, approver: NAME_NOT_RECORDED });
  assert.equal(p.record.revisions[0]!.approvedBy, 'Asha Rao');
  assert.equal(p.reviewComments![0]!.author, 'Vikram Shah');
  assert.equal(p.reviewComments![0]!.document, 'PDD');
  const item = file.boards[0]!.items![0]!;
  assert.equal(item.owner, 'Vikram Shah');
  assert.ok(!('ownerId' in item));
  assert.equal(item.comments![0]!.author, 'Asha Rao');
  assert.deepEqual([item.history![0]!.by, item.history![0]!.to], ['Asha Rao', 'Vikram Shah'], "an owner's id in the history reads as the name");
  const v = p.record.approvedVersions[0]!;
  assert.equal(v.approvedBy, 'Asha Rao');
  assert.equal((v as { note?: string }).note, APPROVED_BEFORE_COPIES);
  assert.equal(file.exportedBy, 'Asha Rao');
});

test('only a value that is wholly an email address counts as one', () => {
  assert.ok(isEmailAddress('a.b@c.example'));
  assert.ok(isEmailAddress('  a@b.co '));
  assert.ok(!isEmailAddress('Write to a@b.co today'));
  assert.ok(!isEmailAddress('Rahul Deshpande'));
  assert.ok(!isEmailAddress('@handle'));
  assert.deepEqual(withoutEmailAddresses({ a: ['x@y.example', 'keep me'], b: { c: 'z@w.example' }, n: 3, nil: null }),
    { a: [EMAIL_LEFT_OUT, 'keep me'], b: { c: EMAIL_LEFT_OUT }, n: 3, nil: null });
});

test('the file name and the summary line', () => {
  assert.equal(exportFileName('Finance Operations', new Date('2026-12-11T05:00:00Z')), 'avala-os-finance-operations-content-2026-12-11.json');
  assert.equal(exportFileName('  Ops / Ünïcode & Co  ', new Date('2026-12-11T05:00:00Z')), 'avala-os-ops-unicode-co-content-2026-12-11.json');
  assert.equal(exportFileName('***', new Date('2026-12-11T05:00:00Z')), 'avala-os-workspace-content-2026-12-11.json');
  const file = buildExportFile(input());
  assert.equal(exportSummary(file), 'The file holds 1 process, 1 passage of sources, 0 approved versions, 1 board, 1 work item and 2 people.');
  const withProblems = buildExportFile(input({ problems: [{ where: 'The process Supplier invoices', what: 'the history' }, { where: 'The board Invoice automation', what: 'the sprints' }] }));
  assert.match(exportSummary(withProblems), /2 parts could not be read; they are listed below and in the file\.$/);
  assert.equal(problemLine(withProblems.problems[0]!), 'The process Supplier invoices: the history could not be read.');
});

// The review of 11 December 2026: a member's address inside a longer text reached the file (the product itself writes
// one into a source's title, "Answers from <address>, 11 Dec 2026"). Each is replaced by the member's name wherever it
// appears; an invited person's by EMAIL_LEFT_OUT; any other address inside a text is the workspace's own content.
test("a member's address is replaced by the name wherever it appears; an invited person's is left out", () => {
  const file = buildExportFile(input({
    invited: ['Neha.Iyer@Made-Up.example'],
    processes: [{ ...input().processes[0]!, sources: [{
      ...input().processes[0]!.sources[0]!,
      title: 'Answers from asha.rao@made-up.example, 11 Dec 2026',
      passages: [{ locator: { paragraph: 1 }, kind: 'paragraph', text: 'ASHA.RAO@MADE-UP.EXAMPLE asked neha.iyer@made-up.example and vikram@made-up.example; write to ap-team@made-up.example.' }],
    }] }],
  }));
  const text = JSON.stringify(file);
  for (const gone of ['asha.rao@', 'ASHA.RAO@', 'vikram@', 'neha.iyer@', 'Neha.Iyer@']) assert.ok(!text.includes(gone), gone);
  const source = file.processes[0]!.sources[0]!;
  assert.equal(source.title, 'Answers from Asha Rao, 11 Dec 2026');
  assert.equal(source.passages![0]!.text, `Asha Rao asked ${EMAIL_LEFT_OUT} and Vikram Shah; write to ap-team@made-up.example.`);
});

test('a known address is matched whole, never inside a longer one, and a member with no name is left out', () => {
  const book = addressBook([{ userId: 'u1', name: 'Asha Rao', role: 'admin', email: 'asha@made-up.example' }, { userId: 'u2', name: ' ', role: 'viewer', email: 'nobody@made-up.example' }]);
  assert.deepEqual(withoutAddresses({ a: ['masha@made-up.example wrote', 'see asha@made-up.example.org', 'see asha@made-up.examples', 'to asha@made-up.example.'] }, book),
    { a: ['masha@made-up.example wrote', 'see asha@made-up.example.org', 'see asha@made-up.examples', 'to Asha Rao.'] });
  assert.equal(withoutAddresses('nobody@made-up.example', book), EMAIL_LEFT_OUT);
  assert.equal(withoutAddresses('Ask nobody@made-up.example (a viewer)', book), `Ask ${EMAIL_LEFT_OUT} (a viewer)`);
  assert.equal(withoutAddresses('asha@made-up.example', book), 'Asha Rao', 'a value that is only a member\'s address gives the name');
  assert.deepEqual(withoutAddresses({ 'asha@made-up.example': 1 }, book), { 'asha@made-up.example': 1 }, 'keys are kept');
});

// The review of 11 December 2026: a member whose profile name is itself an email address was replaced by that same
// address. When the name is, or holds, an address, "[email address left out]" stands for the member everywhere.
test("a member whose name is an email address, or holds one, is written as left out, never by that address", () => {
  const file = buildExportFile(input({
    people: [
      { userId: 'u-asha', name: 'asha.rao@made-up.example', role: 'admin', email: 'asha.rao@made-up.example' },
      { userId: 'u-vik', name: 'Vikram <vikram@made-up.example>', role: 'editor', email: 'vikram@made-up.example' },
      { userId: 'u-neha', name: 'Neha Iyer', role: 'viewer', email: 'neha@made-up.example' },
    ],
    exportedByName: 'asha.rao@made-up.example',
    processes: [{ ...input().processes[0]!, sources: [{
      ...input().processes[0]!.sources[0]!,
      title: 'Answers from asha.rao@made-up.example, 11 Dec 2026',
      passages: [{ locator: { paragraph: 1 }, kind: 'paragraph', text: 'Asked vikram@made-up.example and neha@made-up.example.' }],
    }] }],
  }));
  const text = JSON.stringify(file);
  for (const gone of ['asha.rao@', 'vikram@']) assert.ok(!text.includes(gone), gone);
  const source = file.processes[0]!.sources[0]!;
  assert.equal(source.title, `Answers from ${EMAIL_LEFT_OUT}, 11 Dec 2026`);
  assert.equal(source.passages![0]!.text, `Asked ${EMAIL_LEFT_OUT} and Neha Iyer.`);
  assert.deepEqual(file.people.map(p => p.name), [EMAIL_LEFT_OUT, EMAIL_LEFT_OUT, 'Neha Iyer']);
  assert.equal(file.exportedBy, EMAIL_LEFT_OUT);
  assert.equal(standInFor('  '), EMAIL_LEFT_OUT);
  assert.equal(standInFor('Asha Rao'), 'Asha Rao');
  assert.equal(standInFor('Asha Rao (finance)'), 'Asha Rao (finance)');
});
