// What the Sources stage says when a reading cannot be used as it is (second pass of 12 December 2026, second chat,
// block 3: whole journeys where something goes wrong). Pure: no I/O, no React.
//
// - The month's allowance used up when a reading is started: the server's line said only that, so a person did not know
//   their sources were kept, nor what still works until the allowance starts again.
// - A source archived after a reading read it: the review offered what the reading took from it, with no word that
//   the source is no longer used.

/** The line after a reading refused at its start for the month's allowance (`BUDGET_EXCEEDED`). */
export function allowanceAtStartLine(serverLine: string, month: string): string {
  const said = serverLine.trim().replace(/([^.!?])$/, '$1.');
  return `${said} Nothing was read, and your sources are kept. Until it starts again on 1 ${month}, you can still edit the process by hand and answer its questions by typing or choosing.`;
}

/** A reading refused at its start for the month's allowance: when, and the line the person was shown. */
export interface AllowanceRefusal { at: string; line: string }

/**
 * The line of a refusal that still stands: the allowance is counted by calendar month in UTC, as the server counts it
 * (`allowanceStopped` in domain/assistant/sourceLook.ts), so a refusal stands until that month ends. While it stands
 * every further press would be refused the same way, so the button cannot be pressed and the line stays beside it.
 */
export function allowanceStands(refusal: AllowanceRefusal | null, now: string): string | null {
  if (!refusal) return null;
  const month = (iso: string) => new Date(iso).toISOString().slice(0, 7);
  return month(refusal.at) === month(now) ? refusal.line : null;
}

/** Every source key a reading quotes, anywhere in its model: each `sourceId` beside an excerpt. */
export function quotedKeys(model: unknown): Set<string> {
  const keys = new Set<string>();
  const walk = (x: unknown) => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (!x || typeof x !== 'object') return;
    const o = x as Record<string, unknown>;
    if (typeof o.sourceId === 'string' && typeof o.excerpt === 'string') keys.add(o.sourceId);
    Object.values(o).forEach(walk);
  };
  walk(model);
  return keys;
}

/** The titles of the process's archived sources that a reading still quotes, in the list's order. */
export function archivedSince(model: unknown, sources: readonly { key: string; title: string; archived: boolean }[]): string[] {
  const quoted = quotedKeys(model);
  return sources.filter(s => s.archived && quoted.has(s.key)).map(s => s.title);
}

/**
 * The line above the review for those sources, or null when there are none. `where` "elsewhere" is for a review shown
 * away from the Sources stage (Discovery's update), where there is no button to read the sources again: it says where.
 */
export function archivedSinceLine(titles: readonly string[], where: 'here' | 'elsewhere' = 'here'): string | null {
  if (!titles.length) return null;
  const named = titles.map(t => `"${t}"`);
  const list = named.length === 1 ? named[0]! : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
  return `${list} ${named.length === 1 ? 'was' : 'were'} archived after this reading. What the reading took from ${named.length === 1 ? 'it' : 'them'} is still in the changes below. Read your sources again${where === 'elsewhere' ? ' on the Sources stage' : ''} to leave ${named.length === 1 ? 'it' : 'them'} out.`;
}
