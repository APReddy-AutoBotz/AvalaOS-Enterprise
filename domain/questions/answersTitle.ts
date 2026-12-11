// The title of what a person said in "Answer several from notes", kept as a source (review chat, 11 December 2026).
// It names the person as a call's notes do, by the one rule (`savedBy`, domain/meeting/save.ts): their name, else no
// one, never an email address. The day is the product's ("11 December 2026", `day`, domain/meeting/words.ts).
import { savedBy } from '../meeting/save.ts';
import { day } from '../meeting/words.ts';

/** "Answers from Asha Rao, 11 December 2026"; with no name, "Answers, 11 December 2026". */
export function answersTitle(name: string | null | undefined, atIso: string, timeZone?: string): string {
  const by = savedBy(name);
  return `Answers${by ? ` from ${by}` : ''}, ${day(atIso, timeZone)}`;
}
