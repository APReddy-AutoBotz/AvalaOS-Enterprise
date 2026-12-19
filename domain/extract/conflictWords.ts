// Conflicts as a person reads them (walk of the twenty-fourth release, 19 December 2026, findings 2 and 3; plan
// claude/next-work-plan-19-dec.md). Three backstops in assembly, with no AI call:
// - different ways in of one application are not a disagreement (`notOneWayIn`);
// - a way in's state is said in the product's words, never the stored ones (`ACCESS_STATUS_WORDS`, `plainStatusWords`);
// - a disagreement listed as a conflict is not asked again as a question (`conflictAsking`).
import type { AccessStatus, Conflict, ElementTarget } from '../processModel/types.ts';
import { contentWords } from '../questions/same.ts';

/** A way in's state in words: the same words as Closing the gaps' card for ways in (domain/questions/ways.ts). */
export const ACCESS_STATUS_WORDS: Record<AccessStatus, string> = {
  confirmed: 'can be used',
  reported: 'exists, not confirmed for use',
  confirmed_absent: 'not available',
  unknown: 'not known',
};

const statusWords = (status: string) => ACCESS_STATUS_WORDS[status as AccessStatus] ?? ACCESS_STATUS_WORDS.unknown;

/** A conflict's value for one way in: its name (else its method), then its state in words. */
export const wayInValue = (data: Record<string, any>) => `${data.name || data.method}: ${statusWords(String(data.access ?? 'unknown'))}`;

const STATUS = 'confirmed|reported|unknown';

/**
 * A summary the reading wrote, with the stored status words a person should never see put in words: confirmed_absent
 * (also "confirmed-absent" and "confirmed absent") wherever it stands, and confirmed, reported or unknown where they
 * stand as a stored value (in quotes or code marks, in brackets, or after "access:" or "status:"). The same words in an
 * ordinary sentence ("the volume was reported by finance") are left as they are.
 */
export function plainStatusWords(text: string): string {
  return text
    .replace(/["'`‘“]?\bconfirmed[_\s-]absent\b["'`’”]?/gi, ACCESS_STATUS_WORDS.confirmed_absent)
    .replace(new RegExp(`["'\`‘“](${STATUS})["'\`’”]`, 'gi'), (_, s: string) => statusWords(s.toLowerCase()))
    .replace(new RegExp(`\\((${STATUS})\\)`, 'gi'), (_, s: string) => `(${statusWords(s.toLowerCase())})`)
    .replace(new RegExp(`\\b(access|status)(\\s*[:=]\\s*)(${STATUS})\\b`, 'gi'), (_, w: string, sep: string, s: string) => `${w}${sep}${statusWords(s.toLowerCase())}`);
}

/** One member of a conflict about ways in, as assembly reads it. */
export interface WayInMember { application: string | null; method: string; access: string }

/**
 * Different ways in of one application are not a conflict (finding 2: "NetSuite: screens, confirmed" against
 * "NetSuite REST API: not available" is two facts, not a disagreement). Only when every member is a way in of the same
 * application: members are grouped by method, and a method is kept only where its own members give different states
 * (an API "exists, not confirmed" in one source and "not available" in another is a real disagreement). Returns the
 * indexes of the members to keep, all of them when the rule does not apply; none means the conflict is dropped.
 */
export function notOneWayIn(members: (WayInMember | null)[]): number[] {
  const all = members.map((_, i) => i);
  if (members.length < 2 || members.some(m => !m || !m.application)) return all;
  const ways = members as WayInMember[];
  if (new Set(ways.map(m => m.application)).size !== 1) return all;
  const methods = new Map<string, number[]>();
  ways.forEach((m, i) => methods.set(m.method, [...(methods.get(m.method) ?? []), i]));
  if (methods.size < 2) return all;
  return [...methods.values()].filter(ix => new Set(ix.map(i => ways[i]!.access)).size > 1).flat().sort((a, b) => a - b);
}

/** Words that only say what kind of answer is wanted, not what it is about ("What is the current threshold?"). */
const ASKING = new Set('current currently now today presently actual actually exact exactly right correct true valid applicable'.split(' '));
const stem = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const wordsOf = (text: string) => new Set([...contentWords(text)].filter(w => !ASKING.has(w)).map(stem));
const sameTarget = (a: ElementTarget, b: ElementTarget) => (a.kind === 'rule' || a.kind === 'metric') && a.kind === b.kind && !!a.id && a.id === b.id;

/**
 * The conflict a question asks again, or null (finding 3: "What is the current refund approval threshold?" beside the
 * conflict on the threshold). By target: a question on the rule or figure the conflict is about. By words: every word
 * of the question that carries meaning (at least two, words that only ask for the current or right value aside) is in
 * the conflict's own words, its summary, its values and what its target says. A question that asks anything more
 * (another word, another number) stays.
 */
export function conflictAsking(question: string, target: ElementTarget, conflicts: Conflict[], targetWords: (t: ElementTarget) => string = () => ''): Conflict | null {
  const asked = wordsOf(question);
  for (const k of conflicts) {
    if (k.resolution) continue;
    if (sameTarget(target, k.target)) return k;
    if (asked.size < 2) continue;
    const own = wordsOf([k.summary, ...k.values.map(v => v.value), targetWords(k.target)].join(' '));
    if ([...asked].every(w => own.has(w))) return k;
  }
  return null;
}
