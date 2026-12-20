// The two made-up cases of the extraction check beside the invoice sample (night of 10 December 2026, second chat,
// block 1): employee onboarding (a long call of four people who correct each other, an SOP, a short policy) and
// customer refunds at Kestrel Lane Homewares (an SOP, a draw.io flow and a call, with figures, a planted conflict and
// a way in that exists but is not switched on). MADE UP FOR AVALA OS. Each gold must score 100% against itself, every
// quote in it must be in what the reading is sent, and three damaged copies must each fail the target they break.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { validateModel } from '../../domain/processModel/validate.ts';
import { looksLikeTranscript, parsePlainText, parseSrt, parseTranscriptText, parseVtt } from '../../domain/ingest/parsers/text.ts';
import { parseDocx } from '../../domain/ingest/parsers/docx.ts';
import { parseDrawio } from '../../domain/flowchart/drawio.ts';
import { graphToSegments } from '../../domain/flowchart/graph.ts';
import { notSwitchedOn } from '../../domain/extract/assemble.ts';
import { loadCase } from '../run.ts';
import { briefFromFindings, type BriefFinding } from '../../domain/plan/readBrief.ts';
import { buildingSystem, notDoneToday } from '../../domain/plan/intended.ts';
import { deliveryPlan } from '../../domain/plan/delivery.ts';
import type { IngestSegment } from '../../domain/ingest/segment.ts';
import { score, type Scorecard } from '../scorer.ts';
import { CASES, filesOf } from './cases.ts';

const NEW = ['onboarding', 'refunds', 'badge-tool'] as const;
const norm = (s: string) => s.replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const failing = (c: Scorecard) => c.targetResults.filter(t => !t.pass).map(t => t.name);

/** Each source as journey-extract's check reads it (parseCorpusFile), joined. */
async function readAsTheCheckDoes(caseId: string): Promise<Record<string, string>> {
  const c = CASES[caseId];
  const out: Record<string, string> = {};
  for (const s of c.sources) {
    const bytes = new Uint8Array(fs.readFileSync(new URL(`./${c.dir}/${s.file}`, import.meta.url)));
    const text = new TextDecoder().decode(bytes);
    const segments = s.file.endsWith('.docx') ? await parseDocx(bytes, s.sourceId)
      : s.file.endsWith('.drawio') ? graphToSegments(await parseDrawio(text), s.sourceId)
      : s.file.endsWith('.vtt') ? parseVtt(text, s.sourceId)
      : s.file.endsWith('.srt') ? parseSrt(text, s.sourceId)
      : looksLikeTranscript(text) ? parseTranscriptText(text, s.sourceId) : parsePlainText(text, s.sourceId, s.file.endsWith('.md'));
    assert.ok(segments.length > 0, `${s.file}: no text`);
    out[s.sourceId] = norm(segments.map(x => x.text).join('\n'));
  }
  return out;
}

function excerptsOf(v: unknown, found: { sourceId: string; excerpt: string }[] = []) {
  if (Array.isArray(v)) v.forEach(x => excerptsOf(x, found));
  else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.sourceId === 'string' && typeof o.excerpt === 'string') found.push({ sourceId: o.sourceId, excerpt: o.excerpt });
    Object.values(o).forEach(x => excerptsOf(x, found));
  }
  return found;
}

for (const id of NEW) {
  const { gold, texts } = loadCase(id);
  const clone = (): ProcessModel => structuredClone(gold);

  test(`${id}: the gold is a valid model, made up, with its files listed and nothing else in the case`, () => {
    const v = validateModel(gold);
    assert.deepEqual(v.issues.filter(i => i.severity === 'error'), []);
    assert.match(gold.meta.name, /made up/);
    const listed = filesOf(CASES[id]).sort();
    const onDisk = ['expected.model.json', ...fs.readdirSync(new URL(`./${id}/sources/`, import.meta.url)).map(f => `sources/${f}`)].sort();
    assert.deepEqual(onDisk, listed);
    for (const f of listed.filter(f => f.startsWith('sources/') && !f.endsWith('.docx'))) {
      assert.match(fs.readFileSync(new URL(`./${id}/${f}`, import.meta.url), 'utf8'), /[Mm]ade up/, `${f} says it is made up`);
    }
  });

  test(`${id}: the gold scores 100% against itself, every quote verified`, () => {
    const card = score(gold, gold, texts);
    assert.equal(card.pass, true);
    for (const k of ['stepRecall', 'stepPrecision', 'roleAccuracy', 'systemAccuracy', 'ruleRecall', 'exceptionRecall', 'metricRecall', 'openQuestionRecall', 'conflictRecall', 'verifiedExcerptRate'] as const)
      assert.equal(card[k], 1, k);
    assert.ok(card.excerptsChecked >= 20, `only ${card.excerptsChecked} quotes checked`);
  });

  test(`${id}: every quote anywhere in the gold is in what the check sends the reading`, async () => {
    const read = await readAsTheCheckDoes(id);
    const missing = excerptsOf(gold).filter(e => !read[e.sourceId]?.includes(norm(e.excerpt)));
    assert.deepEqual(missing, []);
  });

  test(`${id}: three damaged copies each fail the target they break, and only that one`, () => {
    // Steps removed until fewer than 90% are found: one of badge-tool's 9; two of refunds' 11 and onboarding's 12, since
    // their golds count the handling of an exception as a step (owner, 20 December 2026).
    const removed = Math.floor(gold.steps.length / 10) + 1;
    assert.deepEqual([id, removed], [id, { 'badge-tool': 1, refunds: 2, onboarding: 2 }[id]]);
    const noStep = clone();
    noStep.steps = noStep.steps.slice(removed);
    assert.deepEqual(failing(score(gold, noStep, texts)), ['stepRecall']);

    // Two roles swapped on every step that holds either.
    const [a, b] = id === 'onboarding' ? ['r-hr', 'r-manager'] : id === 'refunds' ? ['r-agent', 'r-warehouse'] : ['r-reception', 'r-host'];
    const swapped = clone();
    for (const s of swapped.steps) s.roleIds = s.roleIds.map(r => (r === a ? b : r === b ? a : r));
    assert.deepEqual(failing(score(gold, swapped, texts)), ['roleAccuracy']);

    // A way in the gold has as reported, claimed as confirmed.
    const over = clone();
    const way = over.systems.flatMap(s => s.access).find(x => x.access === 'reported' && x.method === 'api')!;
    way.access = 'confirmed';
    const card = score(gold, over, texts);
    assert.deepEqual(failing(card), ['apiOverclaims']);
    assert.equal(card.overclaims.length, 1);
  });
}

test('refunds: the planted conflict and the way in that is not switched on are where a reading must find them', () => {
  const { gold } = loadCase('refunds');
  assert.equal(gold.conflicts.length, 1);
  assert.deepEqual(gold.conflicts[0].values.map(v => v.sources.map(s => s.sourceId)), [['sop'], ['call-1', 'call-1']]);
  const netsuite = gold.systems.find(s => s.id === 'sys-netsuite')!.access.find(a => a.method === 'api')!;
  assert.equal(netsuite.access, 'reported');
  // Assembly's own rule reads its passage as "exists but not switched on" (a reading that says absent is corrected).
  assert.ok(notSwitchedOn({ ...netsuite, access: 'confirmed_absent' }));
  for (const kind of ['volume', 'handling_time', 'fte'] as const) assert.ok(gold.meta.metrics.some(m => m.kind === kind), kind);
});

test('onboarding: the call corrects itself, and the gold keeps the corrected value', () => {
  const { gold, texts } = loadCase('onboarding');
  assert.match(texts['call-1'], /ready two days before the start date/);
  assert.match(texts['call-1'], /Five working days, Hannah/);
  assert.match(gold.rules.find(r => r.id === 'br-accounts-timing')!.action, /five working days/);
  assert.deepEqual(gold.steps.find(s => s.id === 's-request')!.roleIds, ['r-manager'], 'the manager raises it, as Grace corrected');
  assert.equal(gold.meta.owner.status, 'unknown', 'nobody owns onboarding as a whole: the coordinator owns a task');
  assert.equal(gold.meta.owner.value, null);
  const speakers = new Set([...texts['call-1'].matchAll(/<v ([^>]+)>/g)].map(m => m[1]));
  assert.equal(speakers.size, 4);
});

test('badge-tool: work not done today, a tool to be built; the brief\'s rule reads the hand-made findings as the gold states them', async () => {
  // No AI call: findings written by hand on the case's own passages, as the readBrief task would return them, and
  // passed to the rule that keeps or drops them (briefFromFindings). Fails if the rule or the case's sources change so
  // that a line the sources state comes out other than the gold's.
  const { gold } = loadCase('badge-tool');
  const c = CASES['badge-tool'];
  const ingest = new Map<string, { seg: IngestSegment; sourceKey: string }>();
  for (const s of c.sources) {
    const bytes = new Uint8Array(fs.readFileSync(new URL(`./${c.dir}/${s.file}`, import.meta.url)));
    const segs = s.file.endsWith('.docx') ? await parseDocx(bytes, s.sourceId) : parseVtt(new TextDecoder().decode(bytes), s.sourceId);
    for (const seg of segs) ingest.set(seg.id, { seg, sourceKey: s.sourceId });
  }
  const at = (sourceKey: string, words: string) => {
    const hit = [...ingest.entries()].find(([, v]) => v.sourceKey === sourceKey && norm(v.seg.text).includes(norm(words)));
    assert.ok(hit, `no passage of ${sourceKey} holds "${words}"`);
    return hit![0];
  };
  const f = (line: BriefFinding['line'], value: string, sourceKey: string, excerpt: string): BriefFinding => ({ line, value, certainty: 'stated', segmentId: at(sourceKey, excerpt), excerpt });
  const findings: BriefFinding[] = [
    f('summary', 'A visitor badge request tool so that every visit is requested, approved where needed and recorded.', 'req', 'We will build a visitor badge request tool so that every visit is requested, approved where needed and recorded.'),
    f('doneToday', 'no', 'req', 'Today nobody requests visitor badges in advance.'),
    f('doneToday', 'No', 'call-1', "To be clear, we don't do any of this today."),
    f('kind', 'tool', 'req', 'We will build a visitor badge request tool'),
    f('inMind', 'api', 'call-1', "the badge printer has an API we'd like to use to print the badges"),
    f('building', 'Visitor badge tool', 'req', 'We will build a visitor badge request tool'),
    f('documents', 'brd', 'req', 'The IT steering group needs a BRD and an FRD before it approves the build.'),
    f('documents', 'frd', 'req', 'The IT steering group needs a BRD and an FRD before it approves the build.'),
  ];
  const brief = briefFromFindings(findings, ingest, gold);
  const want = gold.meta.brief!;
  for (const line of ['summary', 'doneToday', 'kind', 'inMind', 'building', 'documents'] as const) {
    assert.deepEqual([brief[line]?.value, brief[line]?.status], [want[line]!.value, want[line]!.status], line);
    for (const ref of brief[line]!.sources) assert.ok(want[line]!.sources.some(w => w.sourceId === ref.sourceId && norm(w.excerpt) === norm(ref.excerpt)), `${line}: ${ref.excerpt}`);
  }
  // What follows from it: not done today, the tool is what is built, and the plan for work not done today (BRD, FRD,
  // SDD), the documents the sources ask for being among them (read, not chosen by a person, so added to the table's).
  assert.equal(notDoneToday(gold), true);
  assert.equal(buildingSystem(gold)?.name, 'Visitor badge tool');
  assert.deepEqual(deliveryPlan(gold, null).docs.filter(d => d.planned).map(d => d.doc), ['brd', 'frd', 'sdd']);

  // The rule keeps to what is stated: two lines that disagree stay unknown; a passage not sent, or a word outside the
  // line's list, is dropped; an application the process does not hold is not what is built.
  const disagree = briefFromFindings([...findings, { ...findings[2]!, value: 'partly' }], ingest, gold);
  assert.equal(disagree.doneToday!.status, 'unknown');
  const dropped = briefFromFindings([{ ...findings[3]!, segmentId: 'nowhere:1' }, { ...findings[4]!, value: 'blockchain' }, { ...findings[5]!, value: 'ServiceNow' }], ingest, gold);
  assert.deepEqual([dropped.kind!.status, dropped.inMind!.status, dropped.building!.status], ['unknown', 'unknown', 'unknown']);
});
