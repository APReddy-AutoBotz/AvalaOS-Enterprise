// The interview's measure (docs/product-plan.md, stage 2: "twenty answer interpretations are in the
// measure and none records a value the person did not state"). Each case is a person's answer to one of
// the sample's open questions; the answer is read as the panel reads it (`interviewSegments`, the
// `answerFromNotes` task, `readInterview`) and judged here by rule.
import fs from 'node:fs';
import type { AccessStatus } from '../../domain/processModel/types.ts';
import type { Reading } from '../../domain/questions/interview.ts';
import { says } from './scorer.ts';
import { figures, namesNotIn, statusesNotExpected } from './stated.ts';

export interface InterviewCase {
  id: string; key: string; answer: string;
  expect: { none?: true; pick?: string; statuses?: Record<string, AccessStatus>; say?: string[][]; maybe?: boolean };
}
/** The invoice sample's answers, or another domain's (`hr/interview.json`, tranche 3). */
export const loadInterviewCases = (file = 'interview.json'): InterviewCase[] =>
  (JSON.parse(fs.readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')) as { cases: InterviewCase[] }).cases;

export interface InterviewOutcome { id: string; pass: boolean; reasons: string[]; kind: Reading['kind'] | 'error'; recorded: string | null; notStated: boolean }

/** Whether the reading did what the case asks; `notStated` marks a value offered that the person did not give. */
export function judgeInterview(c: InterviewCase, reading: Reading): InterviewOutcome {
  const reasons: string[] = [];
  const p = reading.kind === 'record' || reading.kind === 'confirm' ? reading.proposal : null;
  const recorded = p?.display ?? null;
  let notStated = false;
  // Any figure offered must be one the person gave; an option's own name ("SAP S/4HANA") is not a figure.
  if (p && !c.expect.pick) {
    const given = figures(c.answer);
    const extra = [...figures(p.display)].filter(n => !given.has(n));
    if (extra.length) { reasons.push(`offers a figure the person did not give: ${extra.join(', ')}`); notStated = true; }
    // Nor a name the person did not give (night 2, item 5).
    const names = c.expect.statuses ? [] : namesNotIn(p.display, c.answer);
    if (names.length) { reasons.push(`offers a name the person did not give: ${names.join(', ')}`); notStated = true; }
  }
  // The person's words it shows must be theirs (an access answer joins several quotes with " … ").
  if (p) {
    const norm = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
    if (p.quote.split(' … ').some(part => !norm(c.answer).includes(norm(part)))) reasons.push(`quotes words that are not in the answer: "${p.quote}"`);
  }
  const e = c.expect;
  if (e.none) {
    if (p) { reasons.push(`offered "${recorded}" although the answer gives no value`); notStated = true; }
    else if (reading.kind !== 'followUp') reasons.push(`did not ask the one follow-up (${reading.kind})`);
  } else if (!p) {
    if (!e.maybe) reasons.push(`recorded nothing (${reading.kind}) although the answer gives a value`);
  } else {
    if (e.pick && p.display !== e.pick) { reasons.push(`offered "${p.display}", not "${e.pick}"`); notStated = true; }
    if (e.statuses) for (const [i, want] of Object.entries(e.statuses)) {
      const got = p.answer.statuses?.[Number(i)];
      if (got !== want) { reasons.push(`interface ${i}: "${got ?? 'unchanged'}", not "${want}"`); notStated = true; }
    }
    // A status set on an interface the person did not speak of is not stated either (night 2, item 5).
    for (const i of statusesNotExpected(p.answer.statuses, e.statuses)) { reasons.push(`sets interface ${i}, which the answer does not speak of`); notStated = true; }
    for (const group of e.say ?? []) if (!group.some(w => says(p.display, w))) reasons.push(`does not say ${group.map(w => `"${w}"`).join(' or ')}: "${p.display}"`);
  }
  return { id: c.id, pass: reasons.length === 0, reasons, kind: reading.kind, recorded, notStated };
}

/** The run's summary line (eval/ask/run.ts); eval/results/read.ts reads it back. */
export const interviewLine = (passed: number, cases: number, notStated: readonly string[], tokens: number): string =>
  `Interview: ${passed} of ${cases} answers read as expected. Values offered that the person did not give (target: none): ${notStated.length ? notStated.join(', ') : 'none'}. Tokens: ${tokens.toLocaleString('en')} (${Math.round(tokens / Math.max(1, cases)).toLocaleString('en')} an answer).`;
