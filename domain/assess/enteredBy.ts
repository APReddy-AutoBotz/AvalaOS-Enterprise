// Who entered the cost rate and the build and running costs (review chat, 11 December 2026). The Assessment stage
// recorded the person's email address, and the stage and the report printed it. Now the name is recorded by the rule
// a call's notes and answers from notes use (`savedBy`, domain/meeting/save.ts): the name, else nothing, never an
// address. A value saved before, an address or the stand-in "you", is not shown: the words leave "entered by" out.
//
// The rule is written here again, not imported: `journey-ai` and `journey-notify` load this file (through
// process.ts), and save.ts would bring the call's files, which no server function may load (domain/meeting's test of it).
// enteredBy.test.ts holds the two to the same answers.
const savedBy = (name: string | null | undefined): string | undefined => {
  const n = (name ?? '').trim();
  return n && !n.includes('@') ? n : undefined;
};

/** What is recorded as who entered the figures: the person's name, or '' when there is none to record. */
export const enteredByName = (name: string | null | undefined): string => savedBy(name) ?? '';

/** The name to show after "entered by", or null to leave "entered by" out (none recorded, an address, or "you"). */
export function enteredByShown(enteredBy: string | null | undefined): string | null {
  const n = savedBy(enteredBy);
  return n && n.toLowerCase() !== 'you' ? n : null;
}
