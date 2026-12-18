// What signing out asks while a call not finished is kept on this device (17 December 2026). It said "removes its
// notes" and offered "Download my notes" whatever the call held; an "Ask only" call has no notes, so the file was
// empty, and the meeting's transcript that would go was not named. The question now names what goes, and the download
// is offered only when there are notes to download. Pure.
import { addDraftAtEnd, type CallState } from './kept.ts';

/** The words (for the owner). The question for a call with typed notes alone is the one he approved, unchanged. */
export const SIGN_OUT_WORDS = {
  unfinished: (n: number) => (n === 1 ? 'You have a call that is not finished.' : `You have ${n} calls that are not finished.`),
  /** A transcript added after Save, to a call already saved. */
  added: (n: number) => (n === 1 ? 'The meeting\'s transcript you added to a saved call is not saved yet.' : 'The meeting\'s transcripts you added to saved calls are not saved yet.'),
  removes: (what: string) => `Signing out removes ${what} from this device.`,
  notes: (n: number) => (n === 1 ? 'its notes' : 'their notes'),
  asked: 'the record of what you asked',
  transcript: 'the meeting\'s transcript you added',
  itself: (n: number) => (n === 1 ? 'it' : 'them'),
  /** In place of the download, when there are no notes. */
  keep: (n: number) => `To keep ${n === 1 ? 'it' : 'them'}, cancel and continue the ${n === 1 ? 'call' : 'calls'}.`,
} as const;

/** The call with the words still in its notes box as its last note, as End would add them: nothing typed is left out. */
export const withTyped = (s: CallState): CallState => addDraftAtEnd(s, s.changedAt);
export const hasNotes = (s: CallState): boolean => withTyped(s).notes.length > 0;

const joined = (parts: string[]) => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

/**
 * The question, and whether "Download my notes" goes with it; null when no call is kept. `kept` counts every call on
 * this device, one that cannot be read among them: sign-out removes that too.
 */
export function signOutQuestion(calls: readonly CallState[], kept = calls.length): { line: string; download: boolean } | null {
  const n = Math.max(kept, calls.length);
  if (!n) return null;
  const W = SIGN_OUT_WORDS;
  const open = calls.filter(s => !s.afterSave);
  if (calls.length === n && !open.length) return { line: `${W.added(n)} ${W.removes(W.itself(n))} ${W.keep(n)}`, download: false };
  const download = calls.some(hasNotes);
  const parts = [
    ...(download ? [W.notes(n)] : []),
    ...(open.some(s => !hasNotes(s) && (s.asked.length || s.skipped.length || s.leftWith.length)) ? [W.asked] : []),
    ...(calls.some(s => s.transcript) ? [W.transcript] : []),
  ];
  return { line: [W.unfinished(n), W.removes(joined(parts) || W.itself(n)), ...(download ? [] : [W.keep(n)])].join(' '), download };
}
