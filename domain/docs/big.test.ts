// A big process, end to end (round 2 of the night of 11 to 12 December 2026, third chat, block 1): 150 steps, 15
// roles, 12 applications, 20 decisions, 60 rules, 40 exceptions, 40 sources and 280 questions (domain/docs/bigModel.ts,
// made up). Each piece is timed, and the pieces a person reads are checked for whether they still read right: every
// step, rule and exception in the documents; both maps with no shape on another and no word beside a shape running
// into the next; every name shortened on a map whole on hover; the Word file's maps a page at a time; 400 work items.
// The browser test (tests/e2e/big-process.spec.ts) times the screens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIG, bigModel, bigSources } from './bigModel.ts';
import { errorsOf, validateModel } from '../processModel/validate.ts';
import { assessProcess } from '../assess/process.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { deriveRequirements } from '../requirements/derive.ts';
import { reconcile } from '../requirements/register.ts';
import { buildPdd } from './pdd.ts';
import { buildBrd } from './brd.ts';
import { buildFrd } from './frd.ts';
import { buildSdd } from './sdd.ts';
import { testPack } from './tests.ts';
import { toMarkdown } from './markdown.ts';
import { buildEvidence, type EvidenceInput } from './evidence.ts';
import { deriveProposals } from '../workitems/derive.ts';
import { reconcileProposals, type Proposal } from '../workitems/register.ts';
import { flowPicture, verticalLayout } from '../flowchart/svg.ts';
import { mapShape } from '../flowchart/shape.ts';
import { modelToBpmn, parseBpmn } from '../flowchart/bpmn.ts';
import { figureSlices, pictureScale, shapeBands, wordScale, WORD_PAGE } from './figureSlices.ts';

const m = bigModel();
/** Each piece within this many milliseconds on the CI runner; on a laptop each takes under a tenth of it. */
const LIMIT_MS = 1_000;
const timed = <T,>(f: () => T): { r: T; ms: number } => { const t0 = performance.now(); const r = f(); return { r, ms: performance.now() - t0 }; };
const assessment = assessProcess(m);
const requirements = reconcile(deriveRequirements(m, assessment), []).requirements;
const input = { model: m, assessment, decisions: emptyDecisions(), sources: bigSources(), requirements, revision: { label: 'Revision 1', state: 'working' as const, date: '12 December 2026' } };

test('the big process is valid and as big as it says', () => {
  assert.deepEqual(errorsOf(validateModel(m)), []);
  assert.equal(m.steps.length, BIG.steps);
  assert.equal(m.roles.length, BIG.roles);
  assert.equal(m.rules.length, BIG.rules);
  assert.equal(m.exceptions.length, BIG.exceptions);
  assert.equal(m.gateways.length, BIG.gateways);
  assert.equal(new Set(m.steps.flatMap(s => s.roleIds)).size, BIG.roles, 'every role has steps');
});

test('every document, the evidence pack, both maps and the BPMN round trip are each built within a second, and hold everything', () => {
  const proposals = deriveProposals(input, []).proposals.map((p, i) => ({ ...p, state: 'proposed', rejectedReason: null, edited: false, order: i, workItemId: null }) as unknown as Proposal);
  const evidence: EvidenceInput = {
    ...input, revisions: [{ revNo: 1, state: 'working', createdAt: '2026-12-12T00:00:00Z', approvedAt: null, approvedBy: null }], revNo: 1,
    allSources: bigSources().map(s => ({ ...s, kind: 'Text', createdAt: '2026-12-12T00:00:00Z', passages: 6, archived: false })),
    proposals, boardStatus: {}, testEdits: [], comments: [], names: {},
  } as EvidenceInput;
  const pdd = timed(() => buildPdd(input));
  const brd = timed(() => buildBrd(input));
  const frd = timed(() => buildFrd(input));
  const pack = timed(() => buildEvidence(evidence));
  const bpmn = timed(() => modelToBpmn(m));
  const pieces: [string, number][] = [
    ['assessment', timed(() => assessProcess(m)).ms], ['PDD', pdd.ms], ['BRD', brd.ms], ['FRD', frd.ms], ['SDD', timed(() => buildSdd(input)).ms],
    ['test pack', timed(() => testPack(input)).ms], ['Markdown', timed(() => toMarkdown(pdd.r)).ms], ['evidence pack', pack.ms],
    ['swimlanes', timed(() => flowPicture(m)).ms], ['simple flow', timed(() => flowPicture(m, { shape: 'simple' })).ms],
    ['BPMN download', bpmn.ms], ['BPMN read back', timed(() => parseBpmn(bpmn.r)).ms], ['work items', timed(() => deriveProposals(input, [])).ms],
  ];
  for (const [name, ms] of pieces) assert.ok(ms < LIMIT_MS, `${name}: ${Math.round(ms)} ms`);
  // Every step, rule and exception reaches the PDD; every source the evidence pack.
  const text = JSON.stringify(pdd.r);
  for (const s of m.steps) assert.ok(text.includes(JSON.stringify(s.name).slice(1, -1)), s.id);
  for (const r of m.rules) assert.ok(text.includes(r.name), r.id);
  for (const x of m.exceptions) assert.ok(text.includes(x.name), x.id);
  for (const s of bigSources()) assert.ok(JSON.stringify(pack.r).includes(s.title), s.key);
});

/** Where a node's shape lies on the picture. */
type Box = { id: string; x0: number; y0: number; x1: number; y1: number };
const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

test('both maps: fifteen roles are drawn as a simple flow by default, and on either map no shape lies on another', () => {
  assert.equal(mapShape(m).shape, 'simple');
  for (const opts of [{ shape: 'swimlanes' as const }, { shape: 'simple' as const }, { shape: 'simple' as const, across: true }]) {
    const L = verticalLayout(m, opts);
    const boxes: Box[] = L.graph.nodes.map(n => { const c = L.centre(n), h = L.half(n); return { id: n.id, x0: c.x - h.w, y0: c.y - h.h, x1: c.x + h.w, y1: c.y + h.h }; });
    assert.equal(boxes.length, BIG.steps + BIG.gateways + 3);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!hit(boxes[i]!, boxes[j]!), `${JSON.stringify(opts)}: ${boxes[i]!.id} on ${boxes[j]!.id}`);
    assert.equal(L.routes.length, m.flows.length, 'every flow drawn');
  }
});

/** The words beside each circle and diamond, as the picture draws them: one box per line of text, about 5.6 pixels a character. */
function wordsBeside(svg: string): Box[] {
  const out: Box[] = [];
  for (const g of svg.matchAll(/<g><title>[^<]*<\/title>((?:<text [^>]*>[^<]*<\/text>)+)<\/g>/g)) {
    for (const t of g[1]!.matchAll(/<text x="([\d.]+)" y="([\d.]+)"( text-anchor="(?:middle|end)")?[^>]*>([^<]*)<\/text>/g)) {
      if (t[3]) continue; // centred in a step's box, or before a diamond across the page
      const x = Number(t[1]), y = Number(t[2]), w = t[4]!.length * 5.6;
      out.push({ id: `${t[4]}@${x},${y}`, x0: x, y0: y - 9, x1: x + w, y1: y + 2 });
    }
  }
  return out;
}

test('both maps: the words beside a circle or a diamond never run into the shape beside it', () => {
  for (const shape of ['swimlanes', 'simple'] as const) {
    const L = verticalLayout(m, { shape });
    const boxes: Box[] = L.graph.nodes.map(n => { const c = L.centre(n), h = L.half(n); return { id: n.id, x0: c.x - h.w, y0: c.y - h.h, x1: c.x + h.w, y1: c.y + h.h }; });
    const words = wordsBeside(flowPicture(m, { shape }).svg);
    assert.ok(words.length > BIG.gateways, 'the decisions and events are labelled');
    for (const w of words) for (const b of boxes) assert.ok(!hit(w, b), `${shape}: "${w.id}" runs into ${b.id}`);
  }
});

test('a name too long for its shape is shortened on the map and whole on hover; every name is whole in the PDD', () => {
  for (const shape of ['swimlanes', 'simple'] as const) {
    const svg = flowPicture(m, { shape }).svg;
    const shortened = [...svg.matchAll(/<g><title>([^<]*)<\/title>((?:<text [^>]*>[^<]*<\/text>)+)<\/g>/g)].filter(g => g[2]!.includes('…'));
    // Every seventh step's long name, and the longer decisions.
    assert.ok(shortened.length >= 20, `${shape}: ${shortened.length}`);
    for (const g of shortened) assert.ok(m.steps.some(s => s.name === g[1]) || m.gateways.some(x => x.question === g[1]) || m.events.some(e => e.name === g[1]), g[1]);
  }
  const pdd = JSON.stringify(buildPdd(input));
  for (const s of m.steps.filter(x => x.name.length > 66)) assert.ok(pdd.includes(s.name), s.id);
});

test('the Word file: a tall map is cut into pages at the width of the page, never through a shape or a word; a map that fits is one picture', () => {
  for (const shape of ['simple', 'swimlanes'] as const) {
    const p = flowPicture(m, { shape });
    const slices = figureSlices(p);
    const scale = wordScale(p.width);
    assert.ok(slices.length > 1, shape);
    assert.equal(slices.reduce((t, s) => t + s.height, 0), p.height, `${shape}: the slices cover the map`);
    for (const s of slices) assert.ok(s.height * scale <= WORD_PAGE.height + 0.5, `${shape}: a slice ${s.height} tall at ${scale}`);
    // Each slice is drawn at one and a half times its size (a single picture keeps twice), within what a browser can
    // draw (32,767 pixels a side).
    assert.equal(pictureScale(slices.length), 1.5);
    for (const s of slices) assert.ok(s.height * 1.5 < 32_767 && p.width * 1.5 < 32_767);
    const bands = shapeBands(p.svg);
    for (const s of slices.slice(1)) assert.ok(!bands.some(([a, b]) => a < s.top && s.top < b), `${shape}: a cut at ${s.top} goes through a shape or a word`);
  }
  // The simple flow is not shrunk at all: its words read at their own size in Word.
  assert.equal(wordScale(flowPicture(m, { shape: 'simple' }).width), 1);
  // A small map (the first five steps) is one picture, as before.
  const small = { ...m, steps: m.steps.slice(0, 5), gateways: [], events: [], flows: m.steps.slice(1, 5).map((s, i) => ({ id: `f${i}`, from: m.steps[i]!.id, to: s.id })), exceptions: [], rules: [] };
  const sp = flowPicture({ ...small, steps: small.steps.map(s => ({ ...s, exceptionIds: [], ruleIds: [] })) }, { shape: 'simple' });
  assert.deepEqual(figureSlices(sp), [{ top: 0, height: sp.height }]);
  assert.equal(pictureScale(1), 2, 'and drawn at twice its size, as before');
});

test('the Word file of the PDD, without the map pictures the browser adds, is built within two seconds and is under a megabyte', async (t) => {
  const docx = await import('docx').catch(() => null);
  if (!docx) { t.skip('the docx library is not installed here'); return; }
  const { docxDocument } = await import('./docx.ts');
  const t0 = performance.now();
  const buf = await docx.Packer.toBuffer(docxDocument(buildPdd(input), { draft: true }));
  const ms = performance.now() - t0;
  t.diagnostic(`PDD Word file: ${Math.round(buf.length / 1024)} KB in ${Math.round(ms)} ms`);
  assert.ok(ms < 2_000, `${Math.round(ms)} ms`);
  assert.ok(buf.length < 1_000_000, `${buf.length} bytes`);
});

test('the Work items stage\'s list: 400 items (the derived ones and items people added) are joined with the stored ones within a second', () => {
  const drafts = deriveProposals(input, []).proposals;
  const stored: Proposal[] = [
    ...drafts.map((p, i) => ({ ...p, state: 'proposed', rejectedReason: null, edited: false, order: i, workItemId: null }) as unknown as Proposal),
    ...Array.from({ length: 400 - drafts.length }, (_, i) => ({ key: `user:${i + 1}`, type: 'task', parentKey: null, title: `Made-up item added by a person ${i + 1}`, description: '', acceptance: [], stepIds: [], requirements: [], state: 'proposed', rejectedReason: null, edited: true, order: drafts.length + i, workItemId: null }) as Proposal),
  ];
  const r = timed(() => reconcileProposals(drafts, stored));
  assert.equal(r.r.proposals.length, 400);
  assert.equal(r.r.proposals.filter(p => p.sourceRemoved).length, 0);
  assert.ok(r.ms < LIMIT_MS, `${Math.round(r.ms)} ms`);
});

