// The map's shape and the choices of approach cannot be overwritten silently from any screen (overnight plan, round 2
// of 10 to 11 December 2026, block 1). Flows, the Assessment stage and the decided-approach panel on Documents all save
// one stored row of decisions: a person's choices of approach for steps, the cost of an hour, the build and running
// costs, and the maps' shape. Each save now names the row it read (`readStamp.ts`); when someone else's save came
// first, the person sees what each of them changed, in words, and "Save mine over it" puts only their own change on
// top of the other person's: what they did not touch stays as the other person left it. Pure.
import type { Decisions } from '../assess/decisions.ts';
import { APPROACH_LABEL } from '../assess/scoring.ts';
import type { ProcessModel } from '../processModel/types.ts';
import { orderedSteps } from '../processModel/selectors.ts';

/** The four parts of the decisions a save can change, each kept whole. */
type Part = 'overrides' | 'rate' | 'costs' | 'map';

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The steps whose person's choice differs between two versions of the decisions. */
function stepsChanged(from: Decisions, to: Decisions): string[] {
  const ids = new Set([...Object.keys(from.overrides), ...Object.keys(to.overrides)]);
  return [...ids].filter(id => !same(from.overrides[id], to.overrides[id]));
}

/**
 * Mine over theirs: the decisions as the other person left them, with my own change put on top. My change is what
 * differs between what I read and what I saved: a step's choice, the cost of an hour, the costs, or the maps' shape.
 * Everything I did not change stays theirs, so "Save mine over it" never takes back a choice of theirs I did not touch.
 */
export function mineOverTheirs(read: Decisions, mine: Decisions, theirs: Decisions): Decisions {
  const out: Decisions = { overrides: { ...theirs.overrides }, rate: theirs.rate, costs: theirs.costs, map: theirs.map ?? null };
  for (const id of stepsChanged(read, mine)) {
    if (mine.overrides[id]) out.overrides[id] = mine.overrides[id]!;
    else delete out.overrides[id];
  }
  for (const part of ['rate', 'costs', 'map'] as Exclude<Part, 'overrides'>[]) {
    if (!same(read[part], mine[part])) (out as unknown as Record<string, unknown>)[part] = mine[part] ?? null;
  }
  return out;
}

export const DECISIONS_WORDS = {
  theirs: 'What they changed:',
  nothing: 'Nothing you can see here.',
  shape: { swimlanes: 'Swimlanes', simple: 'Simple flow' } as Record<string, string>,
  step: (name: string, approach: string, why: string) => `${name}: ${approach}, because "${why}".`,
  stepBack: (name: string) => `${name}: back to the scoring's own answer.`,
  rate: (currency: string, amount: number) => `Cost of an hour: ${currency} ${amount.toLocaleString('en')}.`,
  rateGone: 'Cost of an hour: taken away.',
  costs: (build: number | null, running: number | null) => `Build cost: ${build === null ? 'none' : build.toLocaleString('en')}; running cost a year: ${running === null ? 'none' : running.toLocaleString('en')}.`,
  costsGone: 'Build and running costs: taken away.',
  map: (label: string) => `Maps drawn as: ${label}.`,
  mapGone: 'Maps drawn as: the shape Avala OS suggests.',
  stepNo: (no: number, name: string) => `Step ${no}, ${name}`,
  stepGone: 'A step no longer in the process',
} as const;

/** A step named as the screens number it ("Step 3, Approve the invoice"). */
export function stepNamer(model: ProcessModel): (stepId: string) => string {
  const steps = orderedSteps(model);
  return id => { const i = steps.findIndex(s => s.id === id); return i < 0 ? DECISIONS_WORDS.stepGone : DECISIONS_WORDS.stepNo(i + 1, steps[i]!.name); };
}

/** What changed between two versions of the decisions, one line each, in words a person reads; steps by their name. */
export function decisionsChanged(from: Decisions, to: Decisions, stepName: (stepId: string) => string): string[] {
  const lines: string[] = [];
  for (const id of stepsChanged(from, to)) {
    const o = to.overrides[id];
    lines.push(o ? DECISIONS_WORDS.step(stepName(id), APPROACH_LABEL[o.approach] ?? o.approach, o.rationale) : DECISIONS_WORDS.stepBack(stepName(id)));
  }
  if (!same(from.rate, to.rate)) lines.push(to.rate ? DECISIONS_WORDS.rate(to.rate.currency, to.rate.amount) : DECISIONS_WORDS.rateGone);
  if (!same(from.costs, to.costs)) lines.push(to.costs ? DECISIONS_WORDS.costs(to.costs.build, to.costs.running) : DECISIONS_WORDS.costsGone);
  if (!same(from.map ?? null, to.map ?? null)) lines.push(to.map ? DECISIONS_WORDS.map(DECISIONS_WORDS.shape[to.map.shape] ?? to.map.shape) : DECISIONS_WORDS.mapGone);
  return lines;
}
