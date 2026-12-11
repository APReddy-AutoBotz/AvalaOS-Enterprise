// The workspace download read through the in-browser store (journey/pages/workspaceContent.ts): the file holds
// what the store holds for the sample, item by item; nothing of a second workspace; no member's email address
// and no AI key; and a read that fails is listed and the rest still read. Made-up content only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMemoryStore } from '../../journey/store/memoryStore.ts';
import type { JourneyStore } from '../../journey/store/types.ts';
import { readWorkspaceContent, type ReadProgress } from '../../journey/pages/workspaceContent.ts';
import { validateNewItem } from '../workitems/board.ts';
import { toMarkdown } from '../docs/markdown.ts';
import { EXPORT_FORMAT, isEmailAddress } from './exportFile.ts';

const demo = JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8'));
const MARK = 'Only in the second workspace 7Q4';
const KEY = 'made-up-test-key-not-real-0000000000';

/** The demo's store with a second workspace beside the sample's, holding content of its own, and an AI key on the first. */
async function setUp() {
  const store = createMemoryStore({ demo });
  const ws = (await store.listWorkspaces())[0]!;
  await store.saveWorkspaceAi(ws.id, { provider: 'openai', model: 'gpt-5.5', endpoint: null, apiKey: KEY });
  const { workspaceId } = await store.createOrganization('Second made-up company', `Second workspace ${MARK}`);
  const p = await store.createProcess(workspaceId, `A process ${MARK}`);
  await store.addSource(p.id, { key: 'doc-1', title: `A source ${MARK}`, fileName: 'second.txt', format: 'txt', kind: 'other', inferred: false, warnings: [], byteSize: 40,
    segments: [{ id: 'g1', sourceId: 'doc-1', kind: 'paragraph', text: `A passage ${MARK}.`, locator: { paragraph: 1 } as never }] });
  const project = await store.createProject(workspaceId, `A board ${MARK}`);
  const item = await store.createWorkItem(project.id, validateNewItem({ type: 'task', title: `An item ${MARK}` }, []));
  await store.addComment(item.id, `A comment ${MARK}`);
  return { store, ws, second: workspaceId };
}

test('the sample, item by item: what the store holds is in the file', async () => {
  const { store, ws } = await setUp();
  const lines: ReadProgress[] = [];
  const file = await readWorkspaceContent(store, ws, p => lines.push(p), () => new Date('2026-12-11T00:00:00Z'));
  assert.equal(file.format, EXPORT_FORMAT);
  assert.deepEqual(file.problems, []);
  assert.equal(file.workspace.id, ws.id);

  // People: every member, by name and role.
  const people = await store.listPeople(ws.id);
  assert.deepEqual(file.people.map(p => [p.name, p.role]), people.members.map(m => [m.name, m.role]));

  // Each process, its sources with every passage's text, its revisions, its versions with their kept documents.
  const processes = await store.listProcesses(ws.id);
  assert.deepEqual(file.processes.map(p => p.id), processes.map(p => p.id));
  for (const p of processes) {
    const got = file.processes.find(x => x.id === p.id)!;
    const sources = await store.listSources(p.id);
    assert.deepEqual(got.sources.map(s => s.key), sources.map(s => s.key));
    for (const s of sources) {
      const segments = await store.getSourceSegments(s.id);
      assert.deepEqual(got.sources.find(x => x.key === s.key)!.passages!.map(x => x.text), segments.map(g => g.text), `every passage of ${s.title}`);
    }
    const revisions = await store.listRevisions(p.id);
    assert.deepEqual(got.record.revisions.map(r => [r.revNo, r.state]), revisions.map(r => [r.revNo, r.state]));
    const versions = await store.listVersions(p.id);
    const kept = got.record.approvedVersions.filter(v => v.number !== null);
    assert.deepEqual(kept.map(v => v.number), versions.map(v => v.number));
    for (const v of versions) {
      const full = await store.getVersion(v.id);
      const docs = kept.find(x => x.number === v.number)!.documents!;
      for (const [type, tree] of Object.entries(full.kept.documents)) {
        assert.equal(docs.find(d => d.type === type)!.markdown, toMarkdown(tree!), `version ${v.number}'s ${type} as kept`);
      }
      assert.deepEqual(kept.find(x => x.number === v.number)!.record, await store.getModel(v.revisionId), `version ${v.number}'s record`);
    }
    assert.ok(got.documents && got.documents.length > 0, 'the documents as the Documents page builds them');
    assert.ok(got.documents!.every(d => d.markdown.startsWith('# ')));
    assert.deepEqual((got.requirements as { code: string }[]).map(r => r.code), (await store.listRequirements(p.id)).map(r => r.code));
    assert.deepEqual((got.proposals as { key: string }[]).map(r => r.key), (await store.listProposals(p.id)).map(r => r.key));
    assert.equal(got.reviewComments!.length, (await store.listSectionComments(p.id)).length);
    assert.equal(got.history!.length, (await store.history(p.id)).edits.length);
  }

  // Each board: its items, each with its comments and history.
  const projects = await store.listProjects(ws.id);
  assert.deepEqual(file.boards.map(b => b.id), projects.map(b => b.id));
  for (const b of projects) {
    const items = await store.listWorkItems(b.id);
    const got = file.boards.find(x => x.id === b.id)!;
    assert.deepEqual(got.items!.map(i => i.id), items.map(i => i.id));
    for (const i of items) {
      const gi = got.items!.find(x => x.id === i.id)!;
      assert.equal(gi.title, i.title);
      assert.equal(gi.comments!.length, (await store.listComments(i.id)).length);
      assert.equal(gi.history!.length, (await store.listItemHistory(i.id)).length);
    }
  }
  assert.ok(file.boards.some(b => (b.items?.length ?? 0) > 0), 'the sample has a board with items');

  // Progress went from the first step to the last, one process and one board at a time.
  assert.equal(lines.at(-1)!.line, 'Putting the file together…');
  assert.ok(lines.some(l => /Reading the process .+ \(1 of 1\)/.test(l.line)));
});

test("nothing of a second workspace, no member's email address and no AI key is in the file", async () => {
  const { store, ws, second } = await setUp();
  const text = JSON.stringify(await readWorkspaceContent(store, ws));
  assert.ok(!text.includes(MARK), "the second workspace's names, text, board and comments are not in the first's file");
  assert.ok(!text.includes(second), "nor its id");
  for (const p of (await store.listPeople(ws.id)).members) if (p.email) assert.ok(!text.includes(p.email), `${p.name}'s address`);
  assert.ok(!text.includes(KEY) && !text.includes(KEY.slice(-4) + '"'), 'the AI key, and its last four characters as a value');
  // No value anywhere in the file is an email address.
  JSON.parse(text, (_k, v) => { if (typeof v === 'string') assert.ok(!isEmailAddress(v), `an email address as a value: ${v}`); return v; });
  // And the second workspace's own file holds its content.
  const own = JSON.stringify(await readWorkspaceContent(store, (await store.listWorkspaces()).find(w => w.id === second)!));
  for (const what of ['A process', 'A passage', 'A board', 'An item', 'A comment']) assert.ok(own.includes(`${what} ${MARK}`), what);
});

test('the reading never asks for AI settings, AI use, the audit log, invites or walkthrough requests, and stays in its workspace', async () => {
  const { store, ws } = await setUp();
  const calls: { name: string; args: unknown[] }[] = [];
  const watched = new Proxy(store, {
    get(target, name, receiver) {
      const v = Reflect.get(target, name, receiver);
      return typeof v === 'function' ? (...args: unknown[]) => { calls.push({ name: String(name), args }); return v.apply(target, args); } : v;
    },
  }) as JourneyStore;
  await readWorkspaceContent(watched, ws);
  const asked = new Set(calls.map(c => c.name));
  for (const never of ['getWorkspaceAi', 'getAiUsage', 'auditLog', 'listWalkthroughRequests', 'testWorkspaceAi', 'listWorkspaces']) assert.ok(!asked.has(never), never);
  const writes = [...asked].filter(n => /^(save|add|create|update|delete|remove|set|start|approve|keep|confirm|archive|import|close|finish|change|invite|cancel|resolve|edit|run|transcribe|read)/.test(n) && n !== 'readFlowchartImage');
  assert.deepEqual(writes, [], 'nothing is written or run');
  for (const c of calls.filter(c => ['listPeople', 'listApplications', 'getSettings', 'getDocumentSettings', 'listProcesses', 'listProjects', 'listMembers'].includes(c.name))) {
    assert.equal(c.args[0], ws.id, `${c.name} reads this workspace only`);
  }
});

test('a read that fails is listed with where it was, and the rest is still read', async () => {
  const { store, ws } = await setUp();
  const failing: JourneyStore = Object.create(store);
  failing.getSourceSegments = async () => { throw new Error('made-up failure with words that must not reach the file'); };
  failing.listItemHistory = async () => { throw new Error('another made-up failure'); };
  // The reads in few requests fail too (round 3 of 11 to 12 December 2026): the reader then goes back to one at a time,
  // so each failure is still listed against its own source or item.
  failing.listSourceSegments = async () => { throw new Error('a made-up failure of the joined read'); };
  failing.listWorkspaceActivity = async () => { throw new Error('a made-up failure of the joined read'); };
  const file = await readWorkspaceContent(failing, ws);
  const process = (await store.listProcesses(ws.id))[0]!;
  assert.ok(file.problems.some(p => p.where === `The process ${process.name}` && p.what.startsWith('the text of the source ')));
  assert.ok(file.problems.some(p => p.where.startsWith('The board ') && p.what.startsWith('the history of ')));
  assert.ok(!JSON.stringify(file).includes('made-up failure'), "the error's own words are not in the file");
  assert.ok(file.processes[0]!.sources.every(s => s.passages === null), 'the sources are listed, without their text');
  assert.ok(file.processes[0]!.requirements, 'the rest of the process is still read');
  assert.ok(file.boards[0]!.items!.length > 0);
});


// The review of 11 December 2026: the product itself writes a person's address into a source's title ("Answers from
// <address>, 11 Dec 2026"). Through the reader, each member's address becomes their name, wherever it appears.
test("a member's address inside a source's title and text reaches the file as their name", async () => {
  const store = createMemoryStore({ demo });
  const ws = (await store.listWorkspaces())[0]!;
  const me = (await store.listPeople(ws.id)).members.find(p => p.email)!;
  assert.ok(me, 'the demo has a member with an address');
  const process = (await store.listProcesses(ws.id))[0]!;
  await store.addSource(process.id, { key: 'ans-9', title: `Answers from ${me.email}, 11 Dec 2026`, fileName: 'answers.txt', format: 'txt', kind: 'other', inferred: false, warnings: [], byteSize: 60,
    segments: [{ id: 's1', sourceId: 'ans-9', kind: 'paragraph', text: `Confirmed by ${me.email!.toUpperCase()} on the call.`, locator: { paragraph: 1 } as never }] });
  const file = await readWorkspaceContent(store, ws);
  const text = JSON.stringify(file);
  assert.ok(!text.toLowerCase().includes(me.email!.toLowerCase()), 'the address is nowhere in the file');
  const source = file.processes.flatMap(p => p.sources).find(s => s.key === 'ans-9')!;
  assert.equal(source.title, `Answers from ${me.name}, 11 Dec 2026`);
  assert.equal(source.passages![0]!.text, `Confirmed by ${me.name} on the call.`);
});
