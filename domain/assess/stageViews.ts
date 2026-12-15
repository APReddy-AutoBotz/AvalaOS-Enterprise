// What each part of the Assessment stage is drawn from (second chat, overnight plan of 16 December 2026, block 1).
//
// The stage keeps two assessments of the same process:
// - `scoring`: the scoring alone, with no person's choice and no approach decided for the whole process. The step
//   rows, the ranking of approaches and the reasons per step show it, so the scoring's own answer stays visible
//   beside a person's choice (AGENTS.md, "A person's choice of approach is followed everywhere").
// - `chosen`: with people's choices and an approach decided. The headline, and everything the Portfolio, the
//   process cards, the documents and the evidence pack also say, show it.
//
// Before this rule, the readiness, the ease, the hours, the priority, the payback and the share of inputs known
// were drawn from the scoring alone. After a person chose another approach for a step, or kept an approach decided
// while the process went back to "assess", the stage then said one ease and one number of hours, and the
// Portfolio, the BRD and the stage's own report another (domain/assess/stageViews.test.ts).
import { assessProcess, type ProcessAssessment } from './process.ts';
import { emptyDecisions, type Decisions } from './decisions.ts';
import type { AssessmentSettings } from './settings.ts';
import type { ProcessModel } from '../processModel/types.ts';

export interface StageViews { scoring: ProcessAssessment; chosen: ProcessAssessment }

export function stageViews(model: ProcessModel, ctx: { settings?: AssessmentSettings; decisions?: Decisions | null }): StageViews {
  const decisions = ctx.decisions ?? emptyDecisions();
  const rate = decisions.rate ?? null;
  const settings = ctx.settings ? { settings: ctx.settings } : {};
  return {
    scoring: assessProcess(model, { rate, ...settings, scoringAlone: true }),
    chosen: assessProcess(model, { rate, ...settings, decisions }),
  };
}

/** Which of the two each part of the stage shows. */
export const STAGE_PARTS = {
  /** "Recommended approach" (or "Approach, with people's choices"), the split and the three figures under it. */
  headline: 'chosen',
  /** "For this process" (the delivery plan) and the effort card's documents. */
  plan: 'chosen',
  /** Readiness, ease of implementation, the hours a year and the priority. */
  priority: 'chosen',
  /** Benefit and payback. */
  benefit: 'chosen',
  /** The Inputs view and its tab's "N% complete". */
  inputs: 'chosen',
  /** The report ("Open the report"). */
  report: 'chosen',
  /** How the approaches rank, the step rows and why each step got its recommendation. */
  ranking: 'scoring',
  steps: 'scoring',
  why: 'scoring',
} as const;

export type StagePart = keyof typeof STAGE_PARTS;

export const stagePart = (v: StageViews, part: StagePart): ProcessAssessment => v[STAGE_PARTS[part]];
