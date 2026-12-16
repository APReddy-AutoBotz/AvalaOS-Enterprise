// The Assessment, swept (second chat, overnight plan of 16 December 2026, block 1): every number and line on the
// Assessment stage equals what the Portfolio, the process cards, each document and the evidence pack say for the
// same process, for every made-up process and after each kind of change. MADE UP FOR AVALA OS: every process here
// is made up.
//
// Each screen is held to the same call it makes (the stage: stageViews; the Portfolio and the cards:
// assessProcess with the workspace's settings and the decisions, journey/pages/Portfolio.tsx and
// journey/processFacts.ts; the documents and the evidence pack: with the rate too, DocumentsStage.tsx and
// domain/docs/approving.ts). What the stage prints is read from the same fields its panels print.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assessProcess, type ProcessAssessment } from './process.ts';
import { stagePart, stageViews, STAGE_PARTS } from './stageViews.ts';
import { buildPortfolio, processCard } from './portfolio.ts';
import { paybackOf } from './payback.ts';
import { QUADRANT } from './priority.ts';
import { emptyDecisions, withOverride, type Decisions } from './decisions.ts';
import { DEFAULT_SETTINGS, type AssessmentSettings } from './settings.ts';
import { APPROACH_LABEL } from './scoring.ts';
import { buildPdd } from '../docs/pdd.ts';
import { buildBrd } from '../docs/brd.ts';
import { buildEvidence } from '../docs/evidence.ts';
import { toMarkdown } from '../docs/markdown.ts';
import { decidedSummary } from './decided.ts';
import { whatFollows } from '../plan/purpose.ts';
import { answerApiCoverage, decideApproach, setProcessMetric, setPurpose, setStepTrait, setSystemApi, addStep } from '../processModel/patch.ts';
import { orderedSteps } from '../processModel/selectors.ts';
import { applyChanges, proposeChanges } from '../extract/rebase.ts';
import { bigModel, bigSources } from '../docs/bigModel.ts';
import { loadSample } from '../docs/fixtures/keepSample.ts';
import type { ProcessModel } from '../processModel/types.ts';

const AT = '2026-12-15T20:00:00.000Z';
const gold = (dir: string): ProcessModel => JSON.parse(fs.readFileSync(new URL(`../../eval/corpus/${dir}/expected.model.json`, import.meta.url), 'utf8'));

interface State { model: ProcessModel; decisions: Decisions; settings: AssessmentSettings }

/** Each kind of change a person or a reading makes, one at a time from the process as read. */
const CHANGES: { kind: string; apply: (s: State) => State | null }[] = [
  { kind: 'as read', apply: s => s },
  { kind: 'an answer (the volume and the time per case)', apply: s => {
    const a = setProcessMetric(s.model, { kind: 'volume', value: 1200, period: 'month' }).model;
    return { ...s, model: setProcessMetric(a, { kind: 'handling_time', value: 12, unit: 'minutes' }).model };
  } },
  { kind: 'a hand edit (a step\'s rules are stated in full)', apply: s => {
    const step = orderedSteps(s.model)[0];
    return step ? { ...s, model: setStepTrait(s.model, { stepId: step.id, trait: 'rulesComplete', value: true }).model } : null;
  } },
  { kind: 'a later reading (a step and its own place added)', apply: s => {
    const reading = addStep(structuredClone(s.model), { step: { name: 'Made-up step a later reading found', taskType: 'user' } }).model;
    const changes = proposeChanges(s.model, reading);
    return { ...s, model: applyChanges(s.model, reading, new Set(changes.changes.map(c => c.id))) };
  } },
  { kind: 'a confirmed interface (an API covering a step)', apply: s => {
    const step = orderedSteps(s.model).find(x => x.systemIds?.length);
    if (!step) return null;
    const systemId = step.systemIds![0]!;
    const m = setSystemApi(s.model, { systemId, access: 'confirmed' }).model;
    return { ...s, model: answerApiCoverage(m, { systemId, covers: [step.id], notCovers: [] }).model };
  } },
  { kind: 'a person\'s choice for a step (kept with a person)', apply: s => {
    const a = assessProcess(s.model, { settings: s.settings, decisions: s.decisions });
    const step = a.steps.find(x => x.winner !== 'human' && !x.alreadyAutomated);
    return step ? { ...s, decisions: withOverride(s.decisions, step, { approach: 'human', rationale: 'Made-up: a second person checks it.', by: 'Made-up Analyst', at: AT }) } : null;
  } },
  { kind: 'an approach decided, kept when the process went back to "assess"', apply: s => {
    const decided = decideApproach(s.model, { approach: 'rpa', reason: 'Made-up: the team already runs robots.', by: 'u-made-up', at: AT }).model;
    return { ...s, model: setPurpose(decided, { value: 'assess', by: 'u-made-up', at: AT }).model };
  } },
  { kind: 'the workspace\'s settings, a rate and costs', apply: s => ({
    ...s, settings: { ...s.settings, valueHoursPerYear: 100, easeLine: 40 },
    decisions: { ...s.decisions, rate: { amount: 500, currency: 'INR', enteredBy: 'Made-up Analyst' }, costs: { build: 900000, running: 120000, enteredBy: 'Made-up Analyst' } },
  }) },
];

async function processes(): Promise<{ name: string; state: State }[]> {
  const sample = await loadSample();
  const plain = (model: ProcessModel): State => ({ model, decisions: emptyDecisions(), settings: DEFAULT_SETTINGS });
  return [
    { name: 'the demo\'s sample (vendor invoices)', state: { model: sample.model, decisions: sample.decisions ?? emptyDecisions(), settings: sample.settings ?? DEFAULT_SETTINGS } },
    { name: 'invoice processing (gold)', state: plain(gold('ap-invoice')) },
    { name: 'employee onboarding (gold)', state: plain(gold('onboarding')) },
    { name: 'customer refunds (gold)', state: plain(gold('refunds')) },
    { name: 'visitor badges, a tool to be built (gold)', state: plain(gold('badge-tool')) },
    { name: 'the big process (150 steps)', state: plain(bigModel()) },
  ];
}

const hrs = (n: number) => Math.round(n).toLocaleString('en');

/** What every screen says about one process in one state. */
function surfaces(s: State) {
  const views = stageViews(s.model, { settings: s.settings, decisions: s.decisions });
  // journey/pages/Portfolio.tsx and journey/processFacts.ts
  const listed = assessProcess(s.model, { settings: s.settings, decisions: s.decisions });
  const row = buildPortfolio([{ id: 'p', name: s.model.meta.name, assessment: listed, rate: s.decisions.rate, costs: s.decisions.costs }]).rows[0] ?? null;
  const card = processCard(listed);
  // journey/process/DocumentsStage.tsx and domain/docs/approving.ts
  const documented = assessProcess(s.model, { rate: s.decisions.rate, settings: s.settings, decisions: s.decisions });
  const input = { model: s.model, assessment: documented, decisions: s.decisions, sources: [], revision: { label: 'Working draft', state: 'working' as const, date: '15 December 2026' }, names: { 'u-made-up': 'Made-up Analyst' } };
  const pdd = toMarkdown(buildPdd(input));
  const brd = toMarkdown(buildBrd(input));
  const evidence = toMarkdown(buildEvidence({ ...input, revisions: [{ revNo: 1, state: 'working', createdAt: AT, approvedAt: null, approvedBy: null }], revNo: 1, allSources: [], proposals: [], boardStatus: {}, testEdits: [], comments: [], names: input.names }));
  return { views, row, card, documented, pdd, brd, evidence };
}

/** Lines that differ, as "screen: what it says, against the stage". */
function disagreements(s: State): string[] {
  const { views, row, card, documented, pdd, brd, evidence } = surfaces(s);
  const out: string[] = [];
  const say = (what: string, stage: unknown, other: unknown) => { if (JSON.stringify(stage) !== JSON.stringify(other)) out.push(`${what}: the stage says ${JSON.stringify(stage)}, against ${JSON.stringify(other)}`); };
  const head = stagePart(views, 'headline');
  const pr = stagePart(views, 'priority').priority;
  const benefit = stagePart(views, 'benefit');
  const inputs = stagePart(views, 'inputs').priority.inputs;
  const report = stagePart(views, 'report');
  const dec = decidedSummary(s.model, documented);

  // The headline against the documents: they read the same assessment with the rate, which changes no approach.
  say('the recommendation, in the documents', [head.verdict, head.split, head.lead, head.automationFit], [documented.verdict, documented.split, documented.lead, documented.automationFit]);
  if (!dec) {
    assert.ok(pdd.includes(`${head.verdict}. ${head.split}`), 'the PDD says the stage\'s recommendation and split');
    assert.ok(brd.includes(`Recommended for ${s.model.meta.name}: ${head.verdict}.`), 'the BRD says the stage\'s recommendation');
  }
  // The stage's report and its own panels.
  say('the readiness, ease, hours and priority, in the stage\'s report', [pr.readiness, pr.ease, pr.value, pr.placement], [report.priority.readiness, report.priority.ease, report.priority.value, report.priority.placement]);
  // The BRD's executive summary: readiness, hours, priority.
  if (head.assessed > 0) {
    if (!brd.includes(`Readiness: ${pr.readiness.label}.`)) out.push(`the BRD's readiness is not the stage's "${pr.readiness.label}"`);
    if (pr.value.computable && !brd.includes(`${pr.value.value!.exact ? '' : 'Up to '}`) ) out.push('the BRD has no hours');
    if (pr.value.computable && !brd.includes(hrs(pr.value.value!.hours[1]))) out.push(`the BRD's hours are not the stage's ${hrs(pr.value.value!.hours[1])}`);
    if (!dec && pr.placement.placed && !brd.includes(`Priority: ${QUADRANT[pr.placement.quadrant!].label}.`)) out.push(`the BRD's priority is not the stage's "${QUADRANT[pr.placement.quadrant!].label}"`);
  }
  // The Portfolio and the process cards list a process to assess, with a step.
  if (whatFollows(s.model).assessed && head.assessed > 0) {
    assert.ok(row && card, 'listed');
    say('the approach and fit, in the Portfolio', [head.lead, head.verdict, head.automationFit], [row!.lead, row!.verdict, row!.fit]);
    say('the ease, in the Portfolio', pr.ease?.score ?? null, row!.ease);
    say('the hours, in the Portfolio', pr.value.computable ? [pr.value.value!.hours[1], pr.value.value!.exact] : [null, false], [row!.hours, row!.exact]);
    say('the priority, in the Portfolio', [pr.placement.placed ? pr.placement.quadrant : null, pr.placement.possible], [row!.quadrant, row!.possible]);
    say('the readiness, in the Portfolio', pr.readiness.state, row!.readiness);
    say('the inputs known, in the Portfolio', inputs.share, row!.inputsKnown);
    const pb = paybackOf(benefit.priority.value, s.decisions.rate, s.decisions.costs);
    say('the payback, in the Portfolio', pb.computable && pb.value!.months.best !== null ? { best: pb.value!.months.best, worst: pb.value!.months.worst } : null, row!.payback);
    say('the approach, fit and hours, on the process cards', [head.lead, head.automationFit, pr.value.computable ? pr.value.value!.hours[1] : null], [card!.lead, card!.fit, card!.hours]);
  }
  // The evidence pack lists every person's choice with the approach chosen, and an approach decided.
  for (const o of Object.values(s.decisions.overrides)) {
    const step = s.model.steps.find(x => x.id === o.stepId);
    if (step && !evidence.includes(step.name)) out.push(`the evidence pack does not name the step "${step.name}" a person chose for`);
    if (!evidence.includes(APPROACH_LABEL[o.approach])) out.push('the evidence pack does not say the approach chosen');
  }
  if (dec && !evidence.includes(dec.decided.reason)) out.push('the evidence pack does not give the decided approach\'s reason');
  return out;
}

test('every part of the stage is drawn from the scoring alone or from people\'s choices, as the rule says', () => {
  // The step rows, the ranking and the reasons keep the scoring's own answer; everything said elsewhere follows choices.
  assert.deepEqual(Object.entries(STAGE_PARTS).filter(([, v]) => v === 'scoring').map(([k]) => k).sort(), ['ranking', 'steps', 'why']);
});

test('the Assessment stage says what the Portfolio, the cards, the documents and the evidence pack say, for every made-up process after each kind of change', async () => {
  const found: string[] = [];
  let checked = 0;
  for (const p of await processes()) {
    for (const change of CHANGES) {
      const state = change.apply(p.state);
      if (!state) continue;
      checked++;
      for (const d of disagreements(state)) found.push(`${p.name}, ${change.kind}: ${d}`);
    }
  }
  assert.ok(checked >= 40, `only ${checked} states checked`);
  assert.deepEqual(found, []);
});
