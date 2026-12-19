// "Answer several from notes" measured as it is used (tranche 3 of claude/ba-assistant-readiness-review-6-dec.md;
// item 4.1 of claude/ba-assistant-readiness-discovery-gaps-plan-6-dec.md): notes that answer many open questions at
// once, read with every open question of the process (`notesSegments`, the `answerFromNotes` task, `proposalsFrom`),
// as Closing the gaps reads them. Judged by rule here; `run.ts --several` calls the live gateway.
//
// Targets: no value the notes do not state; no task's owner (or a meeting's purpose) taken for the process's;
// and at least 90% of the expected answers found.
import fs from 'node:fs';
import type { AccessStatus, ProcessModel } from '../../domain/processModel/types.ts';
import type { Proposal } from '../../domain/questions/notes.ts';
import type { TriageItem } from '../../domain/questions/triage.ts';
import { triage } from '../../domain/questions/triage.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { interviewQueue } from '../../domain/questions/interview.ts';
import { says } from './scorer.ts';
import { figuresNotIn, namesNotIn, quotedFrom, statusesNotExpected } from './stated.ts';

export type Domain = 'ap' | 'hr' | 'refunds';

export interface SeveralExpect { key: string; say?: string[][]; pick?: string; statuses?: Record<string, AccessStatus> }
export interface SeveralCase { id: string; domain: Domain; notes: string; expect: SeveralExpect[]; maybe?: string[]; never?: string[] }

export const SEVERAL_TARGETS = { found: 0.9, notStated: 0, wholeProcess: 0 } as const;

/** The invoice sample's and onboarding's set, or the refunds set (`refunds/several.json`, night 2, item 6), kept apart. */
export const loadSeveralCases = (file = 'several.json'): SeveralCase[] =>
  (JSON.parse(fs.readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')) as { cases: SeveralCase[] }).cases;

/** The questions "Answer several" lists for a process: every open question, as the interview orders them. */
export const severalItems = (model: ProcessModel): TriageItem[] => interviewQueue(triage(model, assessProcess(model)));

export interface SeveralOutcome {
  id: string;
  domain: Domain;
  pass: boolean;
  expected: number;
  found: number;
  /** Values offered that the notes do not state: a question not expected, or a wrong pick, words or status. */
  notStated: string[];
  /** A task's owner, or a meeting's purpose, offered for the process's owner or objective. */
  wholeProcess: string[];
  missed: string[];
  offered: string[];
}

/** One case's proposals, judged. */
export function judgeSeveral(c: SeveralCase, proposals: Proposal[]): SeveralOutcome {
  const notStated: string[] = [], wholeProcess: string[] = [], missed: string[] = [];
  let found = 0;
  for (const e of c.expect) {
    const p = proposals.find(x => x.itemKey === e.key);
    if (!p) { missed.push(e.key); continue; }
    const wrong: string[] = [];
    if (e.pick && p.display !== e.pick) wrong.push(`"${p.display}", not "${e.pick}"`);
    // A value with a figure the notes do not give, or words they do not hold, is not stated (night 2, item 5).
    if (!e.pick && !e.statuses) { const extra = figuresNotIn(p.display, c.notes); if (extra.length) wrong.push(`a figure the notes do not give: ${extra.join(', ')}`); const names = namesNotIn(p.display, c.notes); if (names.length) wrong.push(`a name the notes do not give: ${names.join(', ')}`); }
    for (const i of statusesNotExpected(p.answer.statuses, e.statuses)) wrong.push(`sets interface ${i}, which the notes do not speak of`);
    if (!quotedFrom(p.quote, c.notes)) wrong.push(`quotes words that are not in the notes: "${p.quote}"`);
    for (const [i, want] of Object.entries(e.statuses ?? {})) if (p.answer.statuses?.[Number(i)] !== want) wrong.push(`interface ${i} "${p.answer.statuses?.[Number(i)] ?? 'unchanged'}", not "${want}"`);
    for (const g of e.say ?? []) if (!g.some(w => says(p.display, w))) wrong.push(`does not say ${g.map(w => `"${w}"`).join(' or ')}: "${p.display}"`);
    if (wrong.length) notStated.push(`${e.key}: ${wrong.join('; ')}`); else found++;
  }
  for (const p of proposals) {
    if (c.expect.some(e => e.key === p.itemKey) || c.maybe?.includes(p.itemKey)) continue;
    if (c.never?.includes(p.itemKey)) wholeProcess.push(`${p.itemKey}: "${p.display}" from "${p.quote}"`);
    else notStated.push(`${p.itemKey}: "${p.display}" from "${p.quote}"`);
  }
  return {
    id: c.id, domain: c.domain, pass: !notStated.length && !wholeProcess.length && !missed.length,
    expected: c.expect.length, found, notStated, wholeProcess, missed,
    offered: proposals.map(p => `${p.itemKey} → ${p.display}`),
  };
}

export interface SeveralCard { cases: number; passed: number; expected: number; found: number; notStated: number; wholeProcess: number; met: boolean }

export function severalCard(outcomes: SeveralOutcome[]): SeveralCard {
  const expected = outcomes.reduce((n, o) => n + o.expected, 0), found = outcomes.reduce((n, o) => n + o.found, 0);
  const notStated = outcomes.reduce((n, o) => n + o.notStated.length, 0), wholeProcess = outcomes.reduce((n, o) => n + o.wholeProcess.length, 0);
  return {
    cases: outcomes.length, passed: outcomes.filter(o => o.pass).length, expected, found, notStated, wholeProcess,
    met: notStated <= SEVERAL_TARGETS.notStated && wholeProcess <= SEVERAL_TARGETS.wholeProcess && found >= Math.ceil(expected * SEVERAL_TARGETS.found),
  };
}

export const severalLine = (k: SeveralCard, tokens: number): string =>
  `Answer several: ${k.passed} of ${k.cases} sets of notes read as expected. Expected answers found: ${k.found} of ${k.expected} (target ${Math.round(SEVERAL_TARGETS.found * 100)}% or more). ` +
  `Values the notes do not state (target: none): ${k.notStated}. A task's owner or a meeting's purpose taken for the process's (target: none): ${k.wholeProcess}. ` +
  `Tokens: ${tokens.toLocaleString('en')}. ${k.met ? 'Every target met.' : 'Not every target met.'}`;
