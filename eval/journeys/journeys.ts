// MADE UP FOR AVALA OS: two whole journeys through Avala OS with the AI stood in for (plan of 12 to 13 December 2026,
// second chat, block 2). Each takes the made-up files of an extraction check case as a person would add them, and
// gives as the reading the case's hand-checked model, its sources renamed to the keys Avala OS gives the added files
// and its quotes from files not added left out, so every quote it shows is in a file the process holds.
//
// - Finance: vendor invoice processing from a Teams meeting transcript and the SOP (eval/corpus/ap-invoice), with the
//   case's two other call transcripts and its flowchart, assessed and documented, through to the delivery board. The
//   hand-checked model is of all five files: with the transcript and the SOP alone, 4 of its 21 steps, every decision
//   point and 9 figures would have no quote in a file the process holds, so a reading of the two would have to be
//   made up.
// - HR: employee onboarding from a workshop transcript, the SOP and a short policy (eval/corpus/onboarding),
//   documented as it is.
// - Decided: customer refunds (eval/corpus/refunds: the SOP, the flowchart and a review call) added with how it will
//   be built already decided, rule-based RPA, through to its documents (second pass of 12 December 2026).
// - A tool: a visitor badge request tool to be built, work not done today (eval/corpus/badge-tool: a requirements
//   note and the kickoff call), the brief said by a person, through to its documents.
//
// `journeys.test.ts` walks each stage in the domain; tests/e2e/journey-finance.spec.ts and journey-onboarding.spec.ts
// walk the screens.
import type { ProcessModel } from '../../domain/processModel/types.ts';

export interface JourneyFile { path: string; /** The key Avala OS gives the file when it is added in this order. */ key: string; /** The case's own name for it. */ caseId: string }
export interface Journey { process: string; caseDir: string; files: JourneyFile[] }

export const FINANCE: Journey = {
  process: 'Vendor invoice processing',
  caseDir: 'eval/corpus/ap-invoice',
  files: [
    { path: 'eval/corpus/ap-invoice/sources/01-discovery-call-2026-10-06.vtt', key: 'call-1', caseId: 'call-1' },
    { path: 'eval/corpus/ap-invoice/sources/04-SOP-FIN-AP-004-vendor-invoice-processing.docx', key: 'doc-1', caseId: 'sop' },
    { path: 'eval/corpus/ap-invoice/sources/02-exceptions-deep-dive-2026-10-09.srt', key: 'call-2', caseId: 'call-2' },
    { path: 'eval/corpus/ap-invoice/sources/03-sap-integration-call-2026-10-14.txt', key: 'doc-2', caseId: 'call-3' },
    { path: 'eval/corpus/ap-invoice/sources/05-AP-Invoice-AsIs.drawio', key: 'flow-1', caseId: 'flow' },
  ],
};

export const ONBOARDING: Journey = {
  process: 'Employee onboarding',
  caseDir: 'eval/corpus/onboarding',
  files: [
    { path: 'eval/corpus/onboarding/sources/01-onboarding-workshop-2026-11-18.vtt', key: 'call-1', caseId: 'call-1' },
    { path: 'eval/corpus/onboarding/sources/02-SOP-HR-ON-002-new-starter-onboarding.docx', key: 'doc-1', caseId: 'sop' },
    { path: 'eval/corpus/onboarding/sources/03-equipment-and-access-policy.md', key: 'doc-2', caseId: 'policy' },
  ],
};

export const DECIDED: Journey = {
  process: 'Customer refunds',
  caseDir: 'eval/corpus/refunds',
  files: [
    { path: 'eval/corpus/refunds/sources/01-SOP-CS-RF-003-customer-refunds.docx', key: 'doc-1', caseId: 'sop' },
    { path: 'eval/corpus/refunds/sources/02-Refunds-AsIs.drawio', key: 'flow-1', caseId: 'flow' },
    { path: 'eval/corpus/refunds/sources/03-refunds-review-call-2026-11-24.txt', key: 'doc-2', caseId: 'call-1' },
  ],
};
/** How it will be built, as the person says when the process is added. */
export const DECIDED_APPROACH = { approach: 'rpa' as const, label: 'Rule-based RPA', reason: 'Made-up reason: the company runs one RPA platform for every finance process' };

export const TOOL: Journey = {
  process: 'Visitor badge requests',
  caseDir: 'eval/corpus/badge-tool',
  files: [
    { path: 'eval/corpus/badge-tool/sources/01-visitor-badge-tool-requirements-note.docx', key: 'doc-1', caseId: 'req' },
    { path: 'eval/corpus/badge-tool/sources/02-visitor-badge-tool-kickoff-2026-12-02.vtt', key: 'call-1', caseId: 'call-1' },
  ],
};
/** What a person says in The brief for the tool: not done today, a tool to be built, and which application it is. */
export const TOOL_BRIEF = { doneToday: 'no' as const, kind: 'tool' as const, building: 'sys-tool', buildingName: 'Visitor badge tool' };

/**
 * The reading the AI is stood in for with: the case's hand-checked model, with each quote's source renamed to the key
 * of the file added, and the quotes from the case's other files (not added on this journey) left out.
 */
export function readingFor(journey: Journey, gold: ProcessModel): ProcessModel {
  const keys = new Map(journey.files.map(f => [f.caseId, f.key]));
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      const quoted = v.filter(x => x && typeof x === 'object' && typeof (x as { sourceId?: unknown }).sourceId === 'string');
      const kept = quoted.length === v.length && v.length ? v.filter(x => keys.has((x as { sourceId: string }).sourceId)) : v;
      return kept.map(walk);
    }
    if (v && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) out[k] = k === 'sourceId' && typeof x === 'string' ? keys.get(x) ?? x : walk(x);
      return out;
    }
    return v;
  };
  const reading = walk(structuredClone(gold)) as ProcessModel;
  // The extraction does not read the brief (the `readBrief` task does, when a person asks): a reading brings none.
  delete reading.meta.brief;
  return reading;
}
