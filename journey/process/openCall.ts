// Opening a call (package C): the call page in a window of its own, at /process/{id}/call under the prefix the journey
// runs under (nothing, the demo's /demo, or a teardown's), never taken from the page's own address: Discovery also runs
// from Ask Avala on My work and Processes, where the address is /work or /processes (review chat, 29 November 2026).
// If the browser blocks the window, the page opens here and says so. Shared by "Prepare a call" in Closing the gaps and
// in Discovery's "Where discovery stands" (C4a).

import { DEMO_BASE } from '../../domain/site/pages.ts';
import { RECORDING_MARK } from '../../domain/meeting/recorded.ts';

/** The prefix the journey runs under, set by the journey itself as it draws (journey/JourneyApp.tsx `Journey`). */
let journeyBase = '';
export const setJourneyBase = (base: string): void => { journeyBase = base; };

/** The call's address for a process, under the journey's prefix. */
export const callHref = (processId: string, base = journeyBase): string => `${base}/process/${processId}/call`;

export function openCall(processId: string): void {
  const href = callHref(processId);
  const w = window.open(href, `avala-call-${processId}`);
  if (!w) window.location.href = `${href}?opened=here`;
}

/** The demo's own prefix: only there is the recorded sample call offered (domain/meeting/recorded.ts). */
export const inDemo = (): boolean => journeyBase === DEMO_BASE;

/** The recorded sample call, in the call's window (the demo only). */
export function openRecordedCall(processId: string): void {
  const href = `${callHref(processId)}?${RECORDING_MARK.name}=${RECORDING_MARK.value}`;
  const w = window.open(href, `avala-call-${processId}`);
  if (!w) window.location.href = `${href}&opened=here`;
}
