// The refunds company's call, a set of its own (overnight plan of 10 December 2026, block 4): R1, made-up notes of a
// call about customer refunds at Kestrel Lane Homewares (facts: eval/refunds-company-facts.md; draft:
// eval/ask/refunds/model.ts), with the owner trap ("the payments team owns chargebacks") and the objective trap ("the
// weekly refunds meeting is there to spot fraud early"), one wish and one planted instruction. Its hand-written answers
// are in refunds-answers.json, apart from answers.json, so sets dry, a, owner, b and all read exactly what they read
// before. Run with `--set refunds` (`[call-replay refunds]`, counted against "Test", on the owner's yes). No AI here.
import { readFileSync } from 'node:fs';
import { refundsModel } from '../../ask/refunds/model.ts';
import { readTranscript } from '../replay.ts';
import type { CallAnswers, CallCase } from './replay.ts';
import type { Attendee } from '../../../domain/meeting/kept.ts';

export const REFUNDS_SET = {
  cases: ['R1'] as const,
  /** The question "Who owns this process as a whole?", by the key its answer is kept under. */
  owner: 'gap:unknown_value:meta::owner',
  objective: 'gap:unknown_value:meta::objective',
};

/** The drafts the set's cases name. */
export const REFUNDS_DRAFTS: Readonly<Record<string, () => ReturnType<typeof refundsModel>>> = { R1: refundsModel };

export type RefundsAnswers = CallAnswers & { file: string; draft: string; process: string; attendees: Attendee[] };

export function refundsAnswers(): RefundsAnswers[] {
  return (JSON.parse(readFileSync(new URL('./refunds-answers.json', import.meta.url), 'utf8')) as { cases: RefundsAnswers[] }).cases;
}

export function refundsCases(): CallCase[] {
  return refundsAnswers().map(a => ({
    id: a.id, process: a.process, model: REFUNDS_DRAFTS[a.draft]!(), attendees: a.attendees,
    passages: readTranscript(readFileSync(new URL(`./${a.file}`, import.meta.url), 'utf8')),
  }));
}
