// The AI providers a call's panel has been measured on (readiness plan 6.2, tranche 1, owner, 6 December 2026).
// Every call replay so far ran on OpenAI (the platform key and the same provider's own key read alike); a workspace
// on any other provider is told so on the call's briefing. A provider joins this list only after its own call
// replay passes (readiness plan 6.1, tranche 5). Screens only: no server function loads this file.
import { AI_PROVIDERS, isAiProvider } from '../ai/providers.ts';

export const CALLS_MEASURED_ON: readonly string[] = ['openai'];

/**
 * The provider's name when calls have not been measured on it, else null. `provider`: the workspace's own provider,
 * null on the platform key (measured), undefined while it is not known yet (nothing is said until it is).
 */
export function notMeasuredFor(provider: string | null | undefined): string | null {
  if (provider === null || provider === undefined || CALLS_MEASURED_ON.includes(provider)) return null;
  return isAiProvider(provider) ? AI_PROVIDERS[provider].label : provider;
}
