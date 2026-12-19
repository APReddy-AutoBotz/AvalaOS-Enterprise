// Two wordings of one question (a merge across sources often keeps both): the same words that carry meaning, the
// same numbers, and no "not" or "non" on one side only. Stricter than "about the same topic", because answering the
// merged question closes both: "volume of PO invoices" and "volume of non-PO invoices" stay two questions.
//
// In a file of its own since the night of 10 to 11 December 2026 (round 2), so journey-extract's assembly loads the
// one rule without the rest of triage (triage.ts re-exports it). Two faults fixed then, each listed as two questions
// again on the screens and kept apart in assembly:
// - "Is the tolerance 2%?" and "Is the tolerance 5%?": a single digit was not a word, so the numbers were never
//   compared. Every number in the text is compared now, however short.
// - "How many invoices arrive each month?" and "How many invoices are rejected each month?": six words of seven shared
//   passed the 0.85 bar. A word on each side that the other lacks is one word put in place of another, so it is
//   another question; a word one side only adds ("… active in this landscape yet?") still reads as the same. A plural
//   and its singular count as the same word.

const STOP = new Set('a an and any are as at be been by can could do does for from has have how if in into is it its of on or should that the their them there these this those to was were what when where which who whom why will with would'.split(' '));
const NEGATION = new Set(['no', 'non', 'not', 'never', 'without', 'except', 'unless']);

/**
 * The words of a question that carry its meaning, lower case, without common words. Kept once worked out (night 2,
 * item 3): on a process of 400 questions triage compares wordings pairwise, and working the words out again each time
 * was most of its time. The set returned is shared: read it, never change it.
 */
const WORDS_KEPT = new Map<string, ReadonlySet<string>>();
const WORDS_KEPT_MAX = 20_000;
export const contentWords = (s: string): ReadonlySet<string> => {
  const kept = WORDS_KEPT.get(s);
  if (kept) return kept;
  if (WORDS_KEPT.size >= WORDS_KEPT_MAX) WORDS_KEPT.clear();
  const words: ReadonlySet<string> = new Set(s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 1 && !STOP.has(w)));
  WORDS_KEPT.set(s, words);
  return words;
};

/** Shared content words, from 0 (none) to 1 (the same words). */
export function wordOverlap(a: string, b: string): number {
  const x = contentWords(a), y = contentWords(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return (2 * common) / (x.size + y.size);
}

/** Every number in the text, in order of size, however short ("2", "2.5", "50,000"). */
const numbersOf = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map(n => n.replace(/,/g, '')).sort().join(' ');
/** A word and its plural read as one: "invoice" and "invoices", "process" and "processes". */
const singular = (w: string) => (w.length > 4 && w.endsWith('es') && /(ss|sh|ch|x|z)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

export function sameQuestion(a: string, b: string): boolean {
  if (wordOverlap(a, b) < 0.85) return false;
  if (numbersOf(a) !== numbersOf(b)) return false;
  const x = contentWords(a), y = contentWords(b);
  const onlyX = [...x].filter(w => !y.has(w)), onlyY = [...y].filter(w => !x.has(w));
  if ([...onlyX, ...onlyY].some(w => NEGATION.has(w) || /\d/.test(w))) return false;
  // A word on each side that the other lacks, once plurals are read as one: a word put in place of another.
  const ys = new Set(onlyY.map(singular));
  const leftX = onlyX.filter(w => !ys.has(singular(w)));
  const xs = new Set(onlyX.map(singular));
  const leftY = onlyY.filter(w => !xs.has(singular(w)));
  return !(leftX.length > 0 && leftY.length > 0);
}
