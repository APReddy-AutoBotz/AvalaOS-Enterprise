// History's line for a saved call that wrote no edit (#526's finding, 16 December 2026; kept open for the owner).
// Under "Edits", a call's line is the summary of its Save's one edit. A Save with nothing new to record writes no edit
// (an empty one is refused, and the draft's edit number does not move), so such a call was on Sources and nowhere in
// History. Its notes are a source that says when the call was, who saved it, what was planned, who took part, and that
// nothing was recorded (`callSourceFacts`): History reads its line from there. Nothing is stored for it and no edit is
// made. Pure.
import { readCallNotesTitle, readCallSourceFacts } from './words.ts';

/** The words of the line and of what stands under it (for the owner). */
export const CALL_LINE_WORDS = {
  nothing: 'nothing new to record in the process',
  /** The notes do not say that Save recorded nothing, and no edit names them: the edit failed, or the call is from before 10 December 2026. */
  noEdit: 'its notes were kept, and no edit names this call',
  under: 'no change to the process',
} as const;

export interface NotesRow { key: string; title: string; createdAt: string; archived: boolean; fileName?: string }
export interface CallWithoutEdit { key: string; at: string; text: string }

const NAMED = 'Notes kept as "';
/** The title an edit's line says a call's notes were kept under; a line cut at History's 500 characters may hold its start only. */
const names = (summary: string, title: string): boolean => {
  const i = summary.startsWith('Call of ') ? summary.indexOf(NAMED) : -1;
  if (i < 0) return false;
  const rest = summary.slice(i + NAMED.length);
  return rest.startsWith(`${title}"`) || (rest.length > 0 && !rest.includes('"') && title.startsWith(rest));
};

/** The saved calls no edit stands for, newest first: one line each, from the call's own notes. */
export function callsWithoutEdit(sources: readonly NotesRow[], edits: readonly { summary: string }[]): CallWithoutEdit[] {
  const calls = sources
    .map(s => ({ s, call: /^ans-\d+$/.test(s.key) ? readCallNotesTitle(s.title) : null, kept: readCallSourceFacts(s.fileName) }))
    .filter(x => x.call !== null)
    .sort((a, z) => a.s.createdAt.localeCompare(z.s.createdAt) || a.s.key.localeCompare(z.s.key, undefined, { numeric: true }));
  // Two calls saved within a minute share a title: each edit that names it stands for one call, the earlier first, and
  // never for one whose notes say it recorded nothing.
  const left = new Map<string, number>();
  for (const { s } of calls) if (!left.has(s.title)) left.set(s.title, edits.filter(e => names(e.summary, s.title)).length);
  const out: CallWithoutEdit[] = [];
  for (const { s, call, kept } of calls) {
    const n = left.get(s.title)!;
    if (!kept?.nothingRecorded && n > 0) { left.set(s.title, n - 1); continue; }
    out.push({
      key: s.key, at: s.createdAt,
      text: `Call of ${call!.day}${kept ? ` (${kept.facts})` : ''}: ${kept?.nothingRecorded ? CALL_LINE_WORDS.nothing : CALL_LINE_WORDS.noEdit}. ${NAMED}${s.title}"${s.archived ? ', archived since' : ''}`,
    });
  }
  return out.reverse();
}

/**
 * The edits in the order History reads them, with each call that wrote none in its place by time. The database gives
 * the newest first, the in-browser store (the demo) the oldest first; the edits' own order is never changed.
 */
export function editsAndCalls<E extends { createdAt: string }>(edits: readonly E[], newestFirst: readonly CallWithoutEdit[]): ({ edit: E; call?: undefined } | { call: CallWithoutEdit; edit?: undefined })[] {
  const time = (at: string) => Date.parse(at) || 0;
  const rising = edits.length > 1 && time(edits[0]!.createdAt) < time(edits.at(-1)!.createdAt);
  const rest = rising ? [...newestFirst].reverse() : [...newestFirst];
  const out: ReturnType<typeof editsAndCalls<E>> = [];
  for (const edit of edits) {
    while (rest.length && (rising ? time(rest[0]!.at) < time(edit.createdAt) : time(rest[0]!.at) > time(edit.createdAt))) out.push({ call: rest.shift()! });
    out.push({ edit });
  }
  return [...out, ...rest.map(call => ({ call }))];
}
