// One list of the measures an AI provider must pass before it is offered to workspaces (tranche 5; plan
// `claude/provider-measures-plan-9-dec.md`, built on the review chat's advice of 9 December 2026). AWAITS THE OWNER'S
// DECISION: until he decides, nothing changes on screen for a customer. "Offered" means every measure is passed; the
// providers offered before this list stay offered meanwhile, each with its reason (`OFFERED_MEANWHILE`), and the call's
// briefing still names a provider calls have not been measured on. A test keeps `offered` equal to `checked` in
// `providers.ts` and `callsMeasured` equal to `CALLS_MEASURED_ON`, so this file changes nothing until both are switched
// over to it. Pure: no I/O. No server function loads this file.
import { AI_PROVIDERS, type AiProvider } from './providers.ts';

export type MeasureId = 'extraction' | 'call_replay' | 'interview' | 'suggest' | 'several' | 'discovery';

export interface ProviderMeasure {
  id: MeasureId;
  /** Its name on screen. */
  name: string;
  /** What in the product it measures. */
  covers: string;
  /** How it is run: the workflow, and its marker or set. */
  run: string;
  /** Its target, in words; the scorer's own test is named in `run`'s workflow. */
  target: string;
}

/** The measures, in the order they are run for a new provider. Set B of the replays runs only on the platform key, so it is never part of a provider's measure. */
export const PROVIDER_MEASURES: readonly ProviderMeasure[] = [
  { id: 'extraction', name: 'Extraction check', covers: 'Reading sources into the process', run: '"Extraction check", case ap-invoice', target: 'Every published target of the case' },
  { id: 'call_replay', name: 'Call replay', covers: 'The call panel and the end reading', run: '"Call panel replay", sets M and A, on the provider\'s own key', target: 'The seven measures' },
  { id: 'interview', name: 'Interview', covers: 'One question answered from a person\'s words', run: '"Ask Avala measure", mode interview, both domains', target: 'Nothing offered that the person did not give' },
  { id: 'suggest', name: 'Suggestions', covers: 'Answers suggested from the sources', run: '"Ask Avala measure", mode suggest, both domains', target: 'Nothing suggested that the passages do not state' },
  { id: 'several', name: 'Several answers', covers: '"Answer several" from notes', run: '"Ask Avala measure", mode several', target: 'Its published targets, and no task\'s owner taken as the process\'s' },
  { id: 'discovery', name: 'Discovery replay', covers: 'What Discovery notices in what a person said', run: '"Discovery replay", set A', target: 'Its published targets' },
];

/** One measure a provider passed: the run's id where it was recorded, its date, and where the result is written. */
export interface Pass { measure: MeasureId; run: string | null; date: string; report: string }

/**
 * What each provider has passed, on its own key or, for OpenAI, on the platform key (the same provider and models).
 * Only passes recorded in the eval notes or the owner's project are listed; a provider joins `offered` from the
 * release that records its last pass here.
 */
export const PASSED: Record<AiProvider, readonly Pass[]> = {
  openai: [
    { measure: 'extraction', run: '47765450679', date: '2026-12-07', report: 'claude/eighteenth-release-notes-7-dec.md, the extraction check after it' },
    { measure: 'call_replay', run: '46563220416', date: '2026-12-01', report: 'claude/call-replay-all-strict-1-dec.md' },
    { measure: 'interview', run: null, date: '2026-11-14', report: 'eval/README.md, "The interview": 20 of 20 (invoice sample; the onboarding cases are still to run)' },
    { measure: 'suggest', run: null, date: '2026-11-14', report: 'eval/README.md, "Suggestions": 10 of 10 (invoice sample; the onboarding cases are still to run)' },
  ],
  azure_openai: [],
  anthropic: [],
  openai_compatible: [],
  bedrock: [],
  mistral: [],
};

/**
 * Providers offered before this list, kept offered until the owner decides (review chat's advice, 9 December 2026:
 * no customer loses a provider overnight). Each says why.
 */
export const OFFERED_MEANWHILE: Partial<Record<AiProvider, string>> = {
  openai: 'The platform\'s own provider. "Several answers" and the discovery replay wait for tranche 3\'s runs.',
  azure_openai: 'Offered before this list: the same models and API as OpenAI, whose extraction runs stand for it. None of its own runs is recorded yet; the call\'s briefing says calls have not been measured on it.',
};

const passOf = (p: AiProvider, m: MeasureId): Pass | null => PASSED[p].find(x => x.measure === m) ?? null;

/** Whether the provider has passed every measure in the list. */
export const passedAll = (p: AiProvider): boolean => PROVIDER_MEASURES.every(m => passOf(p, m.id) !== null);

/** Whether workspaces may choose the provider: every measure passed, or offered meanwhile until the owner decides. */
export const offered = (p: AiProvider): boolean => passedAll(p) || p in OFFERED_MEANWHILE;

/** Whether calls have been measured on the provider: it passed the call replay. */
export const callsMeasured = (p: AiProvider): boolean => passOf(p, 'call_replay') !== null;

/** Each measure for a provider, with its pass or null when still to run. */
export function measureRows(p: AiProvider): { measure: ProviderMeasure; pass: Pass | null }[] {
  return PROVIDER_MEASURES.map(measure => ({ measure, pass: passOf(p, measure.id) }));
}

/** Where a provider stands, in words, for the platform owner. */
export function standingLine(p: AiProvider): string {
  const done = measureRows(p).filter(r => r.pass).length;
  const of = PROVIDER_MEASURES.length;
  const name = AI_PROVIDERS[p].label;
  if (passedAll(p)) return `${name} has passed all ${of} measures and is offered to workspaces.`;
  const why = OFFERED_MEANWHILE[p];
  return why
    ? `${name} has passed ${done} of ${of} measures. It stays offered until the owner decides: ${why}`
    : `${name} has passed ${done} of ${of} measures, so it is not offered to workspaces.`;
}

/** "7 December 2026" from a pass's date. */
export const passDate = (d: string): string => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
