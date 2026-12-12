// Whether this workspace keeps a person's words away from the AI, read once per workspace and page for my screens
// (night of 11 to 12 December 2026, block 1: the screens know the setting before a person tries). It asks the
// store for "on" (#383's rule, `getKeepFromAi`); a failed read counts as on, as the readings already do
// (journey/process/keptSources.ts). Undefined until read, and wherever there is no AI.
import React from 'react';
import type { JourneyStore } from '../store/types.ts';
import { KEPT_LINES } from '../../domain/questions/keptOffers.ts';

const known = new Map<string, Promise<boolean>>();
/** One read per workspace and page: a new page (another address) reads it again, so a switch in Settings is seen. */
const keyOf = (workspaceId: string) => `${workspaceId}|${typeof location === 'undefined' ? '' : location.pathname}`;

export function useKeptOn(store: JourneyStore | undefined, workspaceId: string | null | undefined): boolean | undefined {
  const [on, setOn] = React.useState<boolean | undefined>(undefined);
  React.useEffect(() => {
    if (!store || !workspaceId || !store.aiAvailable) return;
    let live = true;
    const key = keyOf(workspaceId);
    if (!known.has(key)) known.set(key, store.getKeepFromAi(workspaceId).then(k => k.on, () => true));
    known.get(key)!.then(v => { if (live) setOn(v); });
    return () => { live = false; };
  }, [store, workspaceId]);
  return on;
}

/** What an answer box gets for its microphone: with the setting on, the line in its place and no microphone. */
export function keptVoiceProps<T extends object>(on: boolean | undefined, props: T): T | { voiceLine: string } {
  return on ? { voiceLine: KEPT_LINES.voice } : props;
}

/** The setting for the panel's parts, read once by the panel (Discovery's cards and readings). */
export const KeptOnContext = React.createContext<boolean | undefined>(undefined);

/** The one line a screen shows in place of what it would read. */
export function KeptLine({ line, testId }: { line: string; testId?: string }) {
  return <p role="note" data-testid={testId ?? 'kept-line'} className="rounded-lg bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-700 ring-1 ring-inset ring-slate-200">{line}</p>;
}
