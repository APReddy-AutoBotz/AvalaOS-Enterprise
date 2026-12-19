// Where the applications measure (systemAccuracy in eval/scorer.ts) loses its points, step by step (night of 19 to
// 20 December 2026). The scorecard gives one number; when it falls, the stored model had to be read from the database
// to see why. The extraction check now prints these lines itself (eval/corpus/check.ts).
//
// The same matching and arithmetic as the scorer: steps and applications are matched to the gold by name
// (matchByName); each matched step scores the share of its gold applications it names, over all the applications
// either side names (1 when both name none); the measure is the mean over matched steps. A gold step not matched is
// not scored, but it shrinks the number every loss is divided by.
import { matchByName } from './scorer.ts';
import type { ProcessModel } from '../domain/processModel/types.ts';

export interface StepLoss {
  /** The gold step, and the step of the reading matched to it. */
  gold: string;
  read: string;
  /** The points this step scored, from 0 to 1. */
  score: number;
  /** Gold applications the reading's step does not name. */
  missing: string[];
  /** Applications the reading's step names that its gold step does not (an application not in the gold by its own name). */
  extra: string[];
}

export interface ApplicationsBreakdown {
  /** The measure, the same as the scorecard's systemAccuracy. */
  value: number;
  /** Steps that scored less than 1, in the gold's order. */
  losses: StepLoss[];
  /** Gold steps with no step of the reading matched to them: not scored. */
  unmatched: string[];
  /** Matched steps: what the losses are divided by. */
  matched: number;
}

type Steps = Pick<ProcessModel['steps'][number], 'id' | 'name' | 'systemIds'>[];
type Systems = Pick<ProcessModel['systems'][number], 'id' | 'name'>[];

export function applicationsBreakdown(gold: Pick<ProcessModel, 'steps' | 'systems'>, read: { steps: Steps; systems: Systems }): ApplicationsBreakdown {
  const toGold = new Map([...matchByName(gold.systems, read.systems)].map(([g, c]) => [c, g]));
  const stepMap = matchByName(gold.steps, read.steps);
  const goldName = (id: string) => gold.systems.find(s => s.id === id)?.name ?? id;
  const readName = (id: string) => read.systems.find(s => s.id === id)?.name ?? id;
  const losses: StepLoss[] = [];
  const unmatched: string[] = [];
  let total = 0;
  for (const g of gold.steps) {
    const cid = stepMap.get(g.id);
    if (!cid) { unmatched.push(g.name); continue; }
    const c = read.steps.find(s => s.id === cid)!;
    const named = new Set(c.systemIds.map(s => toGold.get(s) ?? `?${s}`));
    const wanted = new Set(g.systemIds);
    const either = new Set([...named, ...wanted]);
    const score = either.size === 0 ? 1 : [...wanted].filter(s => named.has(s)).length / either.size;
    total += score;
    if (score < 1) {
      losses.push({
        gold: g.name, read: c.name, score,
        missing: [...wanted].filter(s => !named.has(s)).map(goldName),
        extra: [...named].filter(s => !wanted.has(s)).map(s => (s.startsWith('?') ? readName(s.slice(1)) : goldName(s))),
      });
    }
  }
  const matched = stepMap.size;
  return { value: matched ? total / matched : 1, losses, unmatched, matched };
}

/** The breakdown as the check prints it: one line a step. */
export function applicationsLines(b: ApplicationsBreakdown): string[] {
  const short = (n: string) => n.replace(/\s*\(.*?\)/g, '');
  return [
    `Applications: ${(b.value * 100).toFixed(1)}% over ${b.matched} matched steps; ${b.losses.length} steps lose points${b.unmatched.length ? `; not matched, so not scored: ${b.unmatched.join(', ')}` : ''}`,
    ...b.losses.map(l => `  ${l.score.toFixed(2)} ${l.gold}${l.read !== l.gold ? ` (read as "${l.read}")` : ''}${l.missing.length ? `; missing: ${l.missing.map(short).join(', ')}` : ''}${l.extra.length ? `; extra: ${l.extra.map(short).join(', ')}` : ''}`),
  ];
}
