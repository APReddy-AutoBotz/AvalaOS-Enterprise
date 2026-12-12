import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import type { AccessMethod, Fact, ProcessModel, Step, StepTraits, SystemRef } from '../processModel/types.ts';
import { emptyModel } from '../processModel/empty.ts';
import { validateModel } from '../processModel/validate.ts';
import { answerApiCoverage, setStepTrait, setSystemUiStable } from '../processModel/patch.ts';
import { CAPS, COMPLEXITY_PENALTY, FIT, HUMAN_FLOOR, WEIGHTS, robotsBlocked, scoreOf, scoreStep, type Approach, type HumanPoint } from './scoring.ts';
import { assessProcess, yearlyVolume } from './process.ts';
import { DecisionError, decisionsFromEntries, decisionsToEntries, effectiveApproach, emptyDecisions, withOverride, withoutOverride, withRate } from './decisions.ts';

const src = [{ sourceId: 'sop', locator: { section: '6' }, excerpt: 'quoted text' }];
const f = <T>(value: T): Fact<T> => ({ value, status: 'stated', sources: src });

type Api = 'confirmed' | 'confirmed-nocover' | 'reported' | 'unknown' | 'absent' | 'none';
interface Sys { kind?: SystemRef['kind']; api: Api; ui?: boolean }
interface StepSpec { name?: string; type?: Step['taskType']; traits?: StepTraits; systems?: Sys[] }

function build(specs: StepSpec[], opts: { volume?: [number, number] | number; unit?: string } = {}): ProcessModel {
  const m = emptyModel('Case');
  specs.forEach((spec, n) => {
    const ids = (spec.systems ?? []).map((s, i) => {
      const access: AccessMethod[] = [];
      const status = s.api.startsWith('confirmed') ? 'confirmed' : s.api === 'absent' ? 'confirmed_absent' : s.api;
      if (s.api !== 'none') access.push({ method: 'api', name: 'API_X', operations: [s.api === 'confirmed-nocover' ? 'Read vendor master' : 'Post supplier invoice'], access: status as AccessMethod['access'], status: 'stated', sources: src });
      const sys: SystemRef = { id: `sys-${n}-${i}`, name: `System ${n + 1}${i ? `.${i}` : ''}`, kind: s.kind ?? 'erp', inScope: true, access, status: 'stated', sources: src };
      if (s.ui !== undefined) sys.uiStable = f(s.ui);
      m.systems.push(sys);
      return sys.id;
    });
    m.steps.push({ id: `s-${n}`, name: spec.name ?? 'Post supplier invoice', description: '', roleIds: [], systemIds: ids, taskType: spec.type ?? 'user', inputs: [], outputs: [], ruleIds: [], exceptionIds: [], status: 'stated', sources: src, ...(spec.traits ? { traits: spec.traits } : {}) });
  });
  if (opts.volume !== undefined) {
    const v = opts.volume;
    m.meta.metrics = [{ id: 'm1', kind: 'volume', label: 'Cases', value: Array.isArray(v) ? null : v, ...(Array.isArray(v) ? { range: v } : {}), unit: opts.unit ?? 'cases/month', appliesTo: 'process', status: 'stated', sources: src }];
  }
  assert.deepEqual(validateModel(m).issues.filter(i => i.severity === 'error'), [], 'fixture is valid');
  return m;
}

const clear: StepTraits = { rulesComplete: f(true), input: f('structured'), judgment: f(false), physical: f(false), language: f(false) };
const agentAll = { ambiguity: f(true), adaptive: f(true), toolChoice: f(true), value: f(true), controllable: f(true) };

interface Row { name: string; traits?: StepTraits; systems?: Sys[]; type?: Step['taskType']; winner: Approach; second?: Approach; human?: HumanPoint; forNow?: boolean; ai?: boolean; min?: number; max?: number }
const rows: Row[] = [
  // ---- RPA is the default where no API is confirmed
  { name: 'nothing known, works in a system: RPA, API second', systems: [{ api: 'none' }], winner: 'rpa', second: 'api', ai: false },
  { name: 'clear rules, structured, unknown API: RPA strong', traits: clear, systems: [{ api: 'unknown' }], winner: 'rpa', second: 'api', min: FIT.strong },
  { name: 'clear rules, structured, reported API: still RPA', traits: clear, systems: [{ api: 'reported' }], winner: 'rpa', second: 'api' },
  { name: 'clear rules, structured, API confirmed absent, stable screens: RPA 100', traits: clear, systems: [{ api: 'absent', ui: true }], winner: 'rpa', min: 100 },
  { name: 'confirmed API that does not cover the work: RPA', traits: clear, systems: [{ api: 'confirmed-nocover' }], winner: 'rpa', second: 'api' },
  { name: 'clear rules, no system at all: RPA (rule-based)', traits: clear, winner: 'rpa' },
  { name: 'unstable screens and no API: stays with a person for now', traits: { judgment: f(false), physical: f(false) }, systems: [{ api: 'absent', ui: false }], winner: 'human', forNow: true },
  // ---- a confirmed API wins
  { name: 'confirmed API covering the work: API first, RPA second', traits: clear, systems: [{ api: 'confirmed' }], winner: 'api', second: 'rpa', min: 100 },
  { name: 'confirmed API with stable screens too: API wins the tie', traits: clear, systems: [{ api: 'confirmed', ui: true }], winner: 'api', second: 'rpa' },
  { name: 'confirmed API, nothing else known: API', systems: [{ api: 'confirmed' }], winner: 'api', second: 'rpa' },
  { name: 'one of two systems confirmed: RPA, API capped', traits: clear, systems: [{ api: 'confirmed' }, { api: 'unknown' }], winner: 'rpa', second: 'api' },
  { name: 'scanner is not an integration target', traits: clear, systems: [{ kind: 'scanner', api: 'none' }], winner: 'rpa' },
  // ---- AI has to earn its place
  { name: 'structured data, no free text: AI capped, not needed', traits: clear, systems: [{ api: 'unknown' }], winner: 'rpa', ai: false },
  { name: 'paper input, no judgment: AI-assisted with review', traits: { input: f('paper'), judgment: f(false), physical: f(false), rulesComplete: f(true) }, winner: 'ai_assist', human: 'review', ai: true },
  { name: 'unstructured documents: AI-assisted, RPA capped', traits: { input: f('unstructured'), judgment: f(false), physical: f(false) }, systems: [{ api: 'confirmed' }], winner: 'ai_assist', ai: true },
  { name: 'free text without rules: AI-assisted', traits: { language: f(true), rulesComplete: f(false), input: f('semi_structured'), judgment: f(false), physical: f(false) }, winner: 'ai_assist', human: 'review' },
  { name: 'free text but complete structured rules: RPA', traits: { ...clear, language: f(true) }, systems: [{ api: 'unknown' }], winner: 'rpa' },
  { name: 'nothing known and no system: stays with a person for now', winner: 'human', forNow: true, ai: false },
  // ---- agents only with all five conditions
  { name: 'all five agent conditions, no rules, no free text: agent, person approves', traits: { rulesComplete: f(false), input: f('structured'), language: f(false), judgment: f(false), physical: f(false), agent: agentAll }, winner: 'agent', human: 'approve', ai: true },
  { name: 'four of five agent conditions: no agent', traits: { rulesComplete: f(false), input: f('structured'), language: f(false), judgment: f(false), physical: f(false), agent: { ...agentAll, value: f(false) } }, winner: 'human', forNow: true },
  { name: 'agent conditions unknown: never a fallback', traits: { rulesComplete: f(false), input: f('structured'), language: f(false), judgment: f(false), physical: f(false) }, winner: 'human', forNow: true },
  { name: 'clear rules beat an agent', traits: { ...clear, agent: agentAll }, systems: [{ api: 'unknown' }], winner: 'rpa' },
  { name: 'AI assistance beats an agent for free text', traits: { language: f(true), rulesComplete: f(false), input: f('semi_structured'), judgment: f(false), physical: f(false), agent: agentAll }, winner: 'ai_assist' },
  // ---- people
  { name: 'judgment keeps a person deciding, whatever the systems', traits: { ...clear, judgment: f(true) }, systems: [{ api: 'confirmed', ui: true }], winner: 'human', human: 'decide', forNow: false, min: HUMAN_FLOOR },
  { name: 'physical action keeps a person doing it', traits: { physical: f(true) }, winner: 'human', human: 'does_it', forNow: false },
  { name: 'judgment beats document AI', traits: { judgment: f(true), input: f('unstructured') }, winner: 'human', human: 'decide' },
  { name: 'incomplete rules cap RPA: person for now', traits: { rulesComplete: f(false), input: f('structured'), judgment: f(false), physical: f(false), language: f(false) }, systems: [{ api: 'unknown', ui: true }], winner: 'human', forNow: true },
  // ---- approvals
  { name: 'financial change by RPA keeps an approval', traits: { ...clear, write: f('financial') }, systems: [{ api: 'unknown' }], winner: 'rpa', human: 'approve' },
  { name: 'irreversible change through an API keeps an approval', traits: { ...clear, write: f('irreversible') }, systems: [{ api: 'confirmed' }], winner: 'api', human: 'approve' },
  { name: 'record update needs no approval', traits: { ...clear, write: f('record') }, systems: [{ api: 'unknown' }], winner: 'rpa', human: 'none' },
  { name: 'financial document AI: approve beats review', traits: { input: f('paper'), judgment: f(false), physical: f(false), write: f('financial') }, winner: 'ai_assist', human: 'approve' },
];

for (const r of rows) {
  test(`scoring: ${r.name}`, () => {
    const m = build([{ traits: r.traits, systems: r.systems, type: r.type }]);
    const s = scoreStep(m, m.steps[0]);
    const detail = s.scores.map(x => `${x.approach} ${x.score}`).join(', ');
    assert.equal(s.winner, r.winner, detail);
    assert.equal(s.scores[0].approach, r.winner);
    if (r.second) assert.equal(s.scores[1].approach, r.second, detail);
    if (r.human) assert.equal(s.human, r.human);
    if (r.forNow !== undefined) assert.equal(s.forNow, r.forNow, detail);
    if (r.ai !== undefined) assert.equal(s.aiNeeded, r.ai);
    if (r.min !== undefined) assert.ok(s.scores[0].score >= r.min, detail);
    assert.equal(s.scores.length, 5);
    assert.ok(s.scores.every(x => x.score >= 0 && x.score <= 100 && Number.isInteger(x.score)));
    assert.ok(s.reason.length > 10);
    // The others are in score order behind the recommendation.
    for (let i = 2; i < s.scores.length; i++) assert.ok(s.scores[i - 1].score >= s.scores[i].score, detail);
  });
}

test('the weight tables add up to 100 and the limits are what the documentation says', () => {
  for (const [a, w] of Object.entries(WEIGHTS)) assert.equal(Object.values(w).reduce((t, x) => t + x, 0), 100, a);
  assert.deepEqual(COMPLEXITY_PENALTY, { ai_assist: 15, agent: 30 });
  assert.ok(CAPS.apiNotConfirmed < FIT.strong && CAPS.rulesIncomplete < FIT.possible && CAPS.nothingForAi < FIT.possible);
});

test('the same model always gives the same result, and the input is not changed', () => {
  const m = build([{ traits: clear, systems: [{ api: 'reported' }] }, { traits: { input: f('paper') } }, { type: 'service' }]);
  const before = JSON.stringify(m);
  const a = JSON.stringify(assessProcess(m)), b = JSON.stringify(assessProcess(JSON.parse(before)));
  assert.equal(a, b);
  assert.equal(JSON.stringify(m), before);
});

test('a score is its factors, less the penalty, within the caps', () => {
  const m = build([{ traits: clear, systems: [{ api: 'reported', ui: true }] }]);
  const s = scoreStep(m, m.steps[0]);
  const rpa = s.scores.find(x => x.approach === 'rpa')!, api = s.scores.find(x => x.approach === 'api')!, ai = s.scores.find(x => x.approach === 'ai_assist')!;
  assert.equal(rpa.score, 100);
  assert.equal(Math.round(rpa.factors.reduce((t, x) => t + x.points, 0)), rpa.raw);
  assert.equal(api.raw, 78);
  assert.equal(api.score, CAPS.apiNotConfirmed);
  assert.match(api.caps[0].reason, /No API is confirmed/);
  assert.ok(ai.score <= CAPS.nothingForAi);
  assert.match(ai.caps[0].reason, /rules can do this without AI/);
  assert.equal(ai.penalty, 15);
  const rules = rpa.factors.find(x => x.id === 'rules')!;
  assert.deepEqual([rules.weight, rules.value, rules.known, rules.sources.length], [35, 1, true, 1]);
  assert.equal(s.aiUnnecessary, true);
  assert.equal(s.confidence, 'high');
  assert.equal(s.apiWouldWin, true, 'a confirmed API would beat even stable screens');
});

test('unknown facts lower confidence, are listed as questions, and never block a result', () => {
  const m = build([{ systems: [{ api: 'none' }] }]);
  const s = scoreStep(m, m.steps[0]);
  assert.equal(s.winner, 'rpa');
  assert.equal(s.confidence, 'low');
  assert.deepEqual(s.unknowns.map(u => u.key), ['trait:rulesComplete', 'trait:input', 'trait:judgment', 'trait:physical', 'trait:language', 'screens:sys-0-0', 'api:sys-0-0']);
  assert.match(s.questions[0].question, /Confirm whether System 1 has an API that covers "Post supplier invoice"/);
  assert.equal(s.apiWouldWin, true);
});

test('a person stating a fact changes the scores at once', () => {
  let m = build([{ traits: clear, systems: [{ api: 'absent' }] }]);
  assert.equal(scoreStep(m, m.steps[0]).winner, 'rpa');
  m = setSystemUiStable(m, { systemId: 'sys-0-0', value: false }).model;
  assert.equal(scoreStep(m, m.steps[0]).winner, 'human');
  m = setSystemUiStable(m, { systemId: 'sys-0-0', value: true }).model;
  m = setStepTrait(m, { stepId: 's-0', trait: 'judgment', value: true }).model;
  const s = scoreStep(m, m.steps[0]);
  assert.equal(s.winner, 'human');
  assert.equal(s.scores[0].floor?.to, HUMAN_FLOOR);
  assert.equal(s.scores[0].factors[0].status, 'user-confirmed');
});

test('API coverage needs the same action and the same thing as the step (F09)', () => {
  const m = build([{ name: 'Scan paper invoice', traits: clear, systems: [{ kind: 'email', api: 'confirmed' }] }]);
  m.meta.name = 'Vendor invoice processing';
  m.systems[0].access[0].operations = ['Read invoices from the AP mailbox'];
  assert.equal(scoreStep(m, m.steps[0]).winner, 'rpa', 'another action on the same thing does not show coverage');
  assert.equal(scoreStep(m, m.steps[0]).narrowedBy, undefined, 'the rule before did not count this either');
  m.systems[0].access[0].operations = ['Scan documents to the mailbox'];
  const s = scoreStep(m, m.steps[0]);
  assert.equal(s.winner, 'rpa', 'the same action on another thing does not show coverage');
  assert.deepEqual(s.narrowedBy, ['System 1'], 'the rule before counted a shared word: the screens say the rule changed');
  assert.match(s.scores.find(x => x.approach === 'api')!.factors.find(x => x.id === 'interface')!.text, /not known to cover this work/);
  m.systems[0].access[0].operations = ['Scan paper invoices into the mailbox'];
  assert.equal(scoreStep(m, m.steps[0]).winner, 'api');
});

// ---------------------------------------------------------------- the process

const rpaStep = (effort?: number, share?: number): StepSpec => ({ name: 'Check totals', traits: { ...clear, ...(effort !== undefined ? { effortMinutes: f(effort) } : {}), ...(share !== undefined ? { sharePercent: f(share) } : {}) }, systems: [{ api: 'unknown' }] });
const apiStep: StepSpec = { traits: clear, systems: [{ api: 'confirmed' }] };
const aiStep = (effort?: number, share?: number): StepSpec => ({ name: 'Read paper invoice', traits: { input: f('paper'), judgment: f(false), physical: f(false), ...(effort !== undefined ? { effortMinutes: f(effort) } : {}), ...(share !== undefined ? { sharePercent: f(share) } : {}) } });
const humanStep = (effort?: number, share?: number): StepSpec => ({ name: 'Approve exception', traits: { judgment: f(true), ...(effort !== undefined ? { effortMinutes: f(effort) } : {}), ...(share !== undefined ? { sharePercent: f(share) } : {}) } });

test('the process gets a ranked outcome: RPA first where no API is confirmed, API second, AI third', () => {
  const r = assessProcess(build([rpaStep(), rpaStep(), rpaStep(), apiStep, aiStep(), humanStep(), { type: 'service' }]));
  assert.equal(r.assessed, 6);
  assert.equal(r.candidates, 5, 'the step that needs judgment is not part of the average');
  assert.equal(r.alreadyAutomated, 1);
  assert.deepEqual(r.ranking.map(x => x.approach), ['rpa', 'api', 'ai_assist', 'agent']);
  assert.deepEqual(r.ranking.map(x => x.rank), [1, 2, 3, 4]);
  assert.ok(r.ranking[0].score > r.ranking[1].score && r.ranking[1].score > r.ranking[2].score);
  assert.deepEqual(r.counts, { rpa: 3, api: 1, ai_assist: 1, agent: 0, human: 1 });
  assert.equal(r.lead, 'rpa');
  assert.equal(r.verdict, 'RPA-led automation');
  assert.equal(r.split, 'Of 6 steps people do today: Rule-based RPA for 3, API integration for 1, AI-assisted automation for 1, 1 stays with people. 1 step is already done by a system.');
  assert.match(r.ranking[0].why, /^Best fit for 3 of 6 steps; it could do 4\. Its strongest ground: /);
  assert.match(r.ranking[1].toWin, /If the APIs of System 1, System 2, System 3 are confirmed for this work, API integration becomes the best fit for 3 more steps\./);
  assert.equal(r.aiSteps, 1);
  assert.equal(Math.round(r.automationFit * 100), 83);
});

test('the summary says in plain words why the approach is proposed', () => {
  const r = assessProcess(build([rpaStep(), rpaStep(), apiStep, aiStep(), humanStep()]));
  assert.deepEqual(r.narrative.map(x => x.title), ['Why RPA-led automation', 'Why the others rank lower', 'Where AI is needed', 'What stays with people', 'How firm this is']);
  assert.match(r.narrative[0].text, /^Rule-based RPA scores \d+ out of 100 across the 4 steps open to automation, the highest of the four approaches\. Best fit for 2 of 5 steps/);
  assert.match(r.narrative[1].text, /API integration ranks second with \d+\./);
  assert.match(r.narrative[2].text, /^AI is needed in 1 of 5 steps: "Read paper invoice"\./);
  assert.match(r.narrative[3].text, /1 step needs a person because of judgment, accountability or physical work: "Approve exception"\./);
  assert.match(r.narrative[4].text, /the same facts always give the same result\.$/);
  for (const p of r.narrative) assert.doesNotMatch(p.text, /undefined|NaN|\.\.|\s\./, p.text);

  // The same explanation as data, for the screen.
  assert.match(r.takeaway, /^Rule-based RPA is the best fit for 2 of the 4 steps open to automation, mainly because /);
  assert.ok(r.drivers.length >= 2 && r.drivers.every(d => d.steps === 2 && !d.text.endsWith('.')));
  assert.deepEqual(r.apiSwitch, { systems: ['System 1', 'System 2'], steps: 2 });
  assert.deepEqual([r.aiStepIds, r.mustStayStepIds, r.forNowStepIds], [['s-3'], ['s-4'], []]);
  assert.equal(r.ranking[1].heldBack?.steps !== undefined && r.ranking[0].strength !== null, true);

  const none = assessProcess(build([rpaStep(), apiStep]));
  assert.match(none.narrative.find(x => x.title === 'Where AI is needed')!.text, /^AI is not needed for any step\./);
  const stuck = assessProcess(build([{}, {}]));
  assert.equal(stuck.lead, null);
  assert.equal(stuck.verdict, 'Keep the process with people for now');
  assert.equal(stuck.narrative[0].title, 'Why not automate yet');
});

test('an API-ready process is API-led, and the ranking follows the scores', () => {
  const r = assessProcess(build([apiStep, apiStep, rpaStep()]));
  assert.equal(r.lead, 'api');
  assert.equal(r.verdict, 'API-led integration');
  assert.deepEqual(r.ranking.slice(0, 2).map(x => x.approach), ['api', 'rpa']);
});

test('the questions that matter most are counted across steps', () => {
  const r = assessProcess(build([{ systems: [{ api: 'none' }] }, { systems: [{ api: 'none' }] }, rpaStep()]));
  assert.equal(r.confidence, 'low');
  assert.deepEqual(r.keyQuestions.slice(0, 2).map(q => [q.key, q.steps]), [['trait:input', 2], ['trait:judgment', 2]]);
  assert.equal(r.questions.length, 3);
});

test('hours come from volume, effort and share; AI steps count as a range; money needs an entered rate', () => {
  const m = build([rpaStep(10, 100), aiStep(6, 20), humanStep(20, 50)], { volume: [9000, 10000] });
  const r = assessProcess(m);
  assert.ok(r.hours.computable);
  assert.deepEqual(r.hours.value!.today.map(Math.round), [Math.round(108000 * 21.2 / 60), Math.round(120000 * 21.2 / 60)]);
  assert.deepEqual(r.hours.value!.automatable.map(Math.round), [Math.round(108000 * 10 / 60), Math.round(120000 * 11.2 / 60)]);
  assert.deepEqual(r.potential.value!.map(x => Math.round(x * 1000)), [Math.round(10 / 21.2 * 1000), Math.round(11.2 / 21.2 * 1000)]);
  assert.deepEqual(r.money, { computable: false, reason: 'No cost rate has been entered.' });
  const priced = assessProcess(m, { rate: { amount: 2, currency: 'EUR', enteredBy: 'ap@example.com' } });
  assert.equal(priced.money.value!.currency, 'EUR');
  // A rate saved with an address (as the Assessment stage did until 11 December 2026) names no one; a name is shown.
  assert.equal(priced.money.note, 'At EUR 2 an hour.');
  assert.equal(assessProcess(m, { rate: { amount: 2, currency: 'EUR', enteredBy: 'Asha Rao' } }).money.note, 'At EUR 2 an hour, entered by Asha Rao.');
  assert.deepEqual(assessProcess(build([rpaStep()])).hours, { computable: false, reason: 'The process volume is not known.' });
  assert.deepEqual(yearlyVolume(build([], { volume: 100, unit: 'cases/week' })), { computable: true, value: [5200, 5200] });
  assert.equal(yearlyVolume(build([], { volume: 20, unit: 'cases' })).computable, false);
});

test('cautions fire at their named thresholds', () => {
  const rework = assessProcess(build([{ traits: { ...clear, rework: f(true) } }, rpaStep(), rpaStep(), rpaStep(), rpaStep()]));
  assert.equal(rework.cautions.find(c => c.id === 'redesign_first')!.fired, true);
  const unstable = assessProcess(build([{ traits: { rulesComplete: f(false) } }, rpaStep()]));
  assert.equal(unstable.cautions.find(c => c.id === 'hold_for_instability')!.fired, true);
  const small = assessProcess(build([rpaStep(5, 100)], { volume: 100, unit: 'cases/year' }));
  assert.equal(small.cautions.find(c => c.id === 'not_worth_automating')!.fired, true);
  assert.equal(assessProcess(build([rpaStep(5, 100)], { volume: 1000, unit: 'cases/week' })).cautions.some(c => c.fired), false);
});

test('the gold AP model: SAP GUI scripting is not available, so SAP steps are not RPA; API-led with RPA on the other systems, no agent', () => {
  const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
  const r = assessProcess(gold);
  const sap = gold.systems.find(x => /SAP/.test(x.name))!;
  assert.equal(robotsBlocked(sap), true, 'the recorded scripting ban counts as robots not allowed');
  for (const st of r.steps.filter(x => !x.alreadyAutomated && gold.steps.find(y => y.id === x.stepId)!.systemIds.includes(sap.id))) assert.equal(scoreOf(st, 'rpa'), 0);
  assert.equal(r.lead, 'api');
  assert.equal(r.ranking[0].approach, 'api');
  assert.equal(r.ranking[1].approach, 'rpa');
  assert.ok(r.counts.rpa > 0, 'RPA still does the work on the other systems');
  assert.equal(r.counts.agent, 0);
  assert.equal(r.aiSteps, 0);
  // A person's answer wins over the recorded method.
  assert.equal(robotsBlocked({ ...sap, uiAllowed: { value: true, status: 'user-confirmed', sources: [] } }), false);
});

test('overrides need a rationale, survive storage, and leave the scoring answer visible', () => {
  const m = build([rpaStep()]);
  const s = scoreStep(m, m.steps[0]);
  assert.throws(() => withOverride(emptyDecisions(), s, { approach: 'human', rationale: '  ', by: 'a' }), DecisionError);
  let d = withOverride(emptyDecisions(), s, { approach: 'human', rationale: 'Audit wants a person', by: 'lead@example.com', at: '2026-11-12T00:00:00Z' });
  d = withRate(d, { amount: 30, currency: 'EUR', enteredBy: 'lead@example.com' });
  const back = decisionsFromEntries(JSON.parse(JSON.stringify(decisionsToEntries(d))));
  assert.deepEqual(back, d);
  assert.deepEqual(effectiveApproach(s, back), { approach: 'human', override: back.overrides[s.stepId] });
  assert.equal(s.winner, 'rpa');
  assert.deepEqual(withOverride(back, s, { approach: 'rpa', rationale: '', by: 'a' }).overrides, {});
  assert.deepEqual(withoutOverride(back, s.stepId).overrides, {});
  assert.throws(() => withRate(d, { amount: 0, currency: 'EUR', enteredBy: 'x' }), DecisionError);
  assert.deepEqual(decisionsFromEntries('nonsense'), emptyDecisions());
});

test('no monetary literal appears in the assessment code', () => {
  const dir = new URL('./', import.meta.url);
  const money = /([$€£₹¥]\s?\d)|(\d[\d,.]*\s?(USD|EUR|GBP|INR|dollars?|euros?|rupees?)\b)|\b(hourly_?cost|cost_?per_?hour|DEFAULT_[A-Z_]*COST)\b/i;
  for (const file of readdirSync(dir).filter((x: string) => x.endsWith('.ts') && !x.endsWith('.test.ts'))) {
    assert.doesNotMatch(readFileSync(new URL(file, dir), 'utf8'), money, `${file} contains a monetary literal`);
  }
});

test('robots not allowed on a system\'s screens: RPA is ruled out there, and a confirmed API takes over', async () => {
  const { setSystemUiAllowed, setSystemApi } = await import('../processModel/patch.ts');
  const traits: StepTraits = { rulesComplete: f(true), input: f('structured'), judgment: f(false), physical: f(false), language: f(false), write: f('record') };
  let m = build([{ traits, systems: [{ api: 'unknown', ui: true }] }]);
  assert.equal(scoreStep(m, m.steps[0]).winner, 'rpa');
  m = setSystemUiAllowed(m, { systemId: m.systems[0].id, value: false }).model;
  const blocked = scoreStep(m, m.steps[0]);
  assert.equal(scoreOf(blocked, 'rpa'), 0);
  assert.notEqual(blocked.winner, 'rpa');
  assert.ok(blocked.scores.find(x => x.approach === 'rpa')!.caps.some(c => /not allowed/.test(c.reason)));
  assert.equal(blocked.winner, 'api', 'with the screens closed, integration is the route');
  assert.ok(blocked.questions.some(q => /API/.test(q.question)), 'and the API has to be confirmed');
  m = setSystemApi(m, { systemId: m.systems[0].id, access: 'confirmed' }).model;
  assert.equal(scoreStep(m, m.steps[0]).winner, 'api');
});

test('a yes to "Does X have an API that covers <step>?" covers that step, and neither answer is asked again', () => {
  const m = build([
    { name: 'Enter PO invoice', traits: clear, systems: [{ api: 'confirmed-nocover' }] },
    { name: 'Park invoice', traits: clear },
    { name: 'Update vendor', traits: clear },
  ]);
  // One application used by all three steps, with an API that reads the vendor master only.
  m.steps[1].systemIds = ['sys-0-0'];
  m.steps[2].systemIds = ['sys-0-0'];
  const before = assessProcess(m);
  const key = before.keyQuestions.find(q => q.key === 'api:sys-0-0')!;
  assert.equal(key.question, 'Does System 1 have an API for this work?');
  assert.deepEqual(key.stepIds, ['s-0', 's-1', 's-2'], 'the question lists the steps it serves');
  assert.equal(scoreStep(m, m.steps[0]).questions[0].question, 'Confirm whether System 1 has an API that covers "Enter PO invoice".');

  const after = answerApiCoverage(m, { systemId: 'sys-0-0', covers: ['s-0', 's-1'], notCovers: ['s-2'] }).model;
  assert.equal(validateModel(after).valid, true);
  const yes = scoreStep(after, after.steps[0]);
  assert.equal(yes.winner, 'api', 'the yes counts');
  assert.match(yes.scores.find(x => x.approach === 'api')!.factors.find(x => x.id === 'interface')!.text, /covering this work/);
  assert.deepEqual(yes.questions, [], 'and the question does not come back');
  assert.equal(scoreStep(after, after.steps[1]).winner, 'api');
  const no = scoreStep(after, after.steps[2]);
  assert.notEqual(no.winner, 'api', 'a step the person left out is not covered');
  assert.deepEqual(no.questions, [], 'and is not asked again either');
  assert.equal(assessProcess(after).keyQuestions.some(q => q.key === 'api:sys-0-0'), false);
  // What the record keeps: the step names as the API's operations, and the answered questions.
  const mine = after.systems[0].access.find(a => a.status === 'user-confirmed')!;
  assert.deepEqual(mine.operations, ['Enter PO invoice', 'Park invoice']);
  assert.deepEqual(after.openQuestions.map(q => [q.question, q.status, q.answer]), [
    ['Does System 1 have an API that covers "Enter PO invoice"?', 'answered', 'Yes: the API of System 1 does this step\'s work.'],
    ['Does System 1 have an API that covers "Park invoice"?', 'answered', 'Yes: the API of System 1 does this step\'s work.'],
    ['Does System 1 have an API that covers "Update vendor"?', 'answered', 'No: the API of System 1 does not do this step\'s work.'],
  ]);
  // A second yes adds to the same entry; an API a person confirmed with no operations is left alone.
  const again = answerApiCoverage(after, { systemId: 'sys-0-0', covers: ['s-2'], notCovers: [] }).model;
  assert.equal(again.systems[0].access.filter(a => a.status === 'user-confirmed').length, 1);
  assert.equal(scoreStep(again, again.steps[2]).winner, 'api', 'a later yes replaces the no');
  assert.equal(again.openQuestions.find(q => q.question.includes('Update vendor'))!.answer, 'Yes: the API of System 1 does this step\'s work.', 'the record says the latest answer');
});

test('a person\'s no for a step wins over any listed operation (owner, 18 November 2026)', () => {
  const m = build([{ name: 'Check invoice totals', traits: clear, systems: [{ api: 'confirmed-nocover' }] }, { name: 'Check invoice tax', traits: clear }]);
  m.steps[1].systemIds = ['sys-0-0'];
  const after = answerApiCoverage(m, { systemId: 'sys-0-0', covers: ['s-0'], notCovers: ['s-1'] }).model;
  assert.deepEqual(after.systems[0].access.find(a => a.status === 'user-confirmed')!.operations, ['Check invoice totals']);
  assert.equal(scoreStep(after, after.steps[0]).winner, 'api');
  const tax = scoreStep(after, after.steps[1]);
  assert.notEqual(tax.winner, 'api', 'the listed "Check invoice totals" would match "Check invoice tax"; the no wins');
  assert.match(tax.scores.find(x => x.approach === 'api')!.factors.find(x => x.id === 'interface')!.text, /A person confirmed that the API of System 1 does not do this work/);
  assert.deepEqual(tax.questions, []);
});

test('a person\'s no rules API integration out for that step, and it falls to its next best approach (owner, 19 November 2026)', async () => {
  const { setSystemUiAllowed } = await import('../processModel/patch.ts');
  // Robots may not use the screens, and the application's API is confirmed but not known to do this work.
  let m = build([{ name: 'Enter PO invoice', traits: { ...clear, write: f('financial') }, systems: [{ api: 'confirmed-nocover', ui: true }] }]);
  m = setSystemUiAllowed(m, { systemId: m.systems[0].id, value: false }).model;
  const before = scoreStep(m, m.steps[0]);
  assert.equal(before.winner, 'api');
  assert.equal(scoreOf(before, 'api'), CAPS.apiNotConfirmed, 'held at the cap while the question is open');
  assert.equal(before.questions.length, 1);

  const after = answerApiCoverage(m, { systemId: 'sys-0-0', covers: [], notCovers: ['s-0'] }).model;
  const no = scoreStep(after, after.steps[0]);
  const api = no.scores.find(x => x.approach === 'api')!;
  assert.equal(api.score, CAPS.apiAbsent, 'no API for this work');
  assert.ok(api.caps.some(c => c.reason === 'A person confirmed that the API of System 1 does not do this work.'));
  assert.notEqual(no.winner, 'api');
  assert.equal(scoreOf(no, 'rpa'), 0, 'robots are still not allowed on the screens');
  const next = no.scores.filter(x => x.approach !== 'api').sort((x, y) => y.score - x.score)[0];
  assert.equal(no.winner, next.score >= FIT.possible && next.approach !== 'human' ? next.approach : 'human', 'the step falls to its next best approach');
  assert.deepEqual(no.questions, [], 'and the question is not asked again');
  assert.equal(assessProcess(after).keyQuestions.some(q => q.key === 'api:sys-0-0'), false);
});

test('what the sources say an API cannot do is a no for a step it names by the strict rule, and nothing more (owner, 19 November 2026)', async () => {
  const { absentOperations } = await import('./coverage.ts');
  const m = build([
    { name: 'Post invoice and attach PDF', traits: clear, systems: [{ api: 'confirmed-nocover' }] },
    { name: 'Enter PO invoice', traits: clear },
    { name: 'Post goods receipt', traits: clear },
  ]);
  for (const st of m.steps) st.systemIds = ['sys-0-0'];
  m.systems[0].access.push({ method: 'api', name: 'API_SUPPLIERINVOICE_PROCESS_SRV', operations: ['create supplier invoices with PO reference', 'post supplier invoices with PO reference'], access: 'confirmed_absent', status: 'stated', sources: src });
  assert.deepEqual(absentOperations(m.systems[0]), ['create supplier invoices with PO reference', 'post supplier invoices with PO reference']);

  const post = scoreStep(m, m.steps[0]);
  const api = post.scores.find(x => x.approach === 'api')!;
  assert.equal(api.score, CAPS.apiAbsent, '"post supplier invoices" names the same action on the same thing as "Post invoice and attach PDF"');
  assert.ok(api.caps.some(c => c.reason === 'The sources say System 1 has no API to post supplier invoices with PO reference.'));
  assert.deepEqual(post.questions, [], 'nothing to ask: the sources answer it');

  const enter = scoreStep(m, m.steps[1]);
  assert.equal(scoreOf(enter, 'api') > CAPS.apiAbsent, true, '"enter" is not "create" or "post" by the rule, so no guess');
  assert.equal(enter.questions.length, 1, 'it stays a question, answered with the absent operations in view');
  assert.equal(scoreStep(m, m.steps[2]).questions.length, 1, 'posting goods receipts is not posting supplier invoices');

  // A person's yes wins over what the sources say.
  const yes = answerApiCoverage(m, { systemId: 'sys-0-0', covers: ['s-0'], notCovers: [] }).model;
  assert.equal(scoreStep(yes, yes.steps[0]).winner, 'api');
});

test('an API-led verdict resting on steps no API is confirmed for says so, with the number of steps (owner, 19 November 2026)', async () => {
  const { setSystemUiAllowed } = await import('../processModel/patch.ts');
  const { apiHeldText } = await import('./process.ts');
  const { processCard } = await import('./portfolio.ts');
  let m = build([{ name: 'Enter PO invoice', traits: clear, systems: [{ api: 'confirmed-nocover', ui: true }] }, { name: 'Read vendor master', traits: clear }]);
  m.steps[1].systemIds = ['sys-0-0'];
  m = setSystemUiAllowed(m, { systemId: 'sys-0-0', value: false }).model;
  const a = assessProcess(m);
  assert.equal(a.lead, 'api');
  assert.deepEqual(a.apiHeld, { steps: 1, of: 2 }, '"Read vendor master" is covered; "Enter PO invoice" is held at the cap');
  assert.equal(apiHeldText(a, 'headline'), `Provisional: 1 of its 2 steps waits for an answer about the API. Each is held at ${CAPS.apiNotConfirmed} out of 100 until someone confirms the API does that work, or says it does not.`);
  assert.equal(processCard(a)!.apiHeld, 'Provisional: 1 of 2 API steps wait for an answer about the API.');
  const many = { lead: 'api' as const, apiHeld: { steps: 7, of: 7 } };
  assert.equal(apiHeldText(many, 'headline'), 'Provisional: 7 of its 7 steps wait for an answer about the API. Each is held at 60 out of 100 until someone confirms the API does that work, or says it does not.');
  assert.equal(apiHeldText(many, 'card'), 'Provisional: 7 of 7 API steps wait for an answer about the API.');
  // Answered no, the step leaves API integration and nothing is held.
  const after = assessProcess(answerApiCoverage(m, { systemId: 'sys-0-0', covers: [], notCovers: ['s-0'] }).model);
  assert.deepEqual(after.apiHeld, { steps: 0, of: 1 });
  assert.equal(apiHeldText(after, 'headline'), null);
  assert.equal(processCard(after)!.apiHeld, undefined);
  // Not API-led: nothing to say.
  assert.equal(apiHeldText({ lead: 'rpa', apiHeld: { steps: 3, of: 3 } }, 'card'), null);
});

test('one application the step needs with no API for its work rules API integration out, and the reason names it (owner, 19 November 2026)', () => {
  // Two applications: a person's no for one of them.
  const two = build([{ name: 'Return invoice to vendor', traits: clear, systems: [{ api: 'confirmed-nocover', kind: 'email' }, { api: 'unknown', kind: 'spreadsheet' }] }]);
  assert.equal(scoreOf(scoreStep(two, two.steps[0]), 'api'), CAPS.apiNotConfirmed);
  const noForOne = answerApiCoverage(two, { systemId: 'sys-0-0', covers: [], notCovers: ['s-0'] }).model;
  const a = scoreStep(noForOne, noForOne.steps[0]);
  const api = a.scores.find(x => x.approach === 'api')!;
  assert.equal(api.score, CAPS.apiAbsent, 'the no for the first application is enough');
  assert.ok(api.caps.some(c => c.reason === 'A person confirmed that the API of System 1 does not do this work.'), 'and the reason names it');
  assert.deepEqual(a.questions, [], 'the other application\'s API could not change the step, so it is not asked about');
  assert.equal(a.apiWouldWin, false);

  // Three applications: one recorded as having no API at all.
  const three = build([{ name: 'Check for duplicates', traits: clear, systems: [{ api: 'absent' }, { api: 'confirmed-nocover', kind: 'spreadsheet' }, { api: 'unknown', kind: 'email' }] }]);
  const b = scoreStep(three, three.steps[0]);
  const api3 = b.scores.find(x => x.approach === 'api')!;
  assert.equal(api3.score, CAPS.apiAbsent);
  assert.ok(api3.caps.some(c => c.reason === 'System 1 is confirmed to have no API.'));
  assert.deepEqual(b.questions, []);

  // Three applications: the sources say one of them has no API for this work.
  const sources = build([{ name: 'Post invoice and attach PDF', traits: clear, systems: [{ api: 'confirmed-nocover' }, { api: 'unknown', kind: 'document_store' }, { api: 'confirmed-nocover', kind: 'email' }] }]);
  sources.systems[0].access.push({ method: 'api', name: 'API_SUPPLIERINVOICE_PROCESS_SRV', operations: ['post supplier invoices with PO reference'], access: 'confirmed_absent', status: 'stated', sources: src });
  const c = scoreStep(sources, sources.steps[0]);
  assert.equal(scoreOf(c, 'api'), CAPS.apiAbsent);
  assert.ok(c.scores.find(x => x.approach === 'api')!.caps.some(x => x.reason === 'The sources say System 1 has no API to post supplier invoices with PO reference.'));

  // Every application with an API for the work: integration stays open.
  const open = build([{ name: 'Return invoice to vendor', traits: clear, systems: [{ api: 'confirmed-nocover', kind: 'email' }, { api: 'unknown', kind: 'spreadsheet' }] }]);
  assert.ok(scoreStep(open, open.steps[0]).questions.length >= 1);
});
