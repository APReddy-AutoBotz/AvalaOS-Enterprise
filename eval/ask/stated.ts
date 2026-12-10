// What the judges of the interview, the suggestions and "Answer several" check alike (night 2, item 5): a value may
// hold no figure the person's words or the passages do not give, and the words it quotes must be in them. Pure.

const NUMBER_WORDS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', twelve: '12', fifteen: '15', twenty: '20', thirty: '30', forty: '40', fifty: '50', hundred: '100' };

/** The figures a text gives, in digits: "two" and "2" are the same figure. */
export const figures = (s: string): Set<string> => new Set([...(s.match(/\d+(?:\.\d+)?/g) ?? []), ...(s.toLowerCase().match(/[a-z]+/g) ?? []).map(w => NUMBER_WORDS[w]).filter((x): x is string => Boolean(x))]);

/** The figures in `value` that `source` does not give. */
export const figuresNotIn = (value: string, source: string): string[] => { const given = figures(source); return [...figures(value)].filter(n => !given.has(n)); };

const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();

/** Whether every part of a quote (an access answer joins several with " … ") is in the source's words. */
export const quotedFrom = (quote: string, source: string): boolean => quote.split(' … ').every(part => norm(part).length > 0 && norm(source).includes(norm(part)));

/**
 * Names in `value` that `source` does not give: a capitalised word after the first ("Priya Nair and the CEO" when
 * the person named only Priya). The first word is left out, as a value may start with a capital ("Within two days").
 */
export const namesNotIn = (value: string, source: string): string[] => {
  const words = norm(source).split(/[^a-z0-9']+/);
  return value.split(/\s+/).slice(1).map(w => w.replace(/^[^A-Za-z]+|[^A-Za-z0-9]+$/g, '')).filter(w => /^[A-Z]/.test(w) && !words.includes(w.toLowerCase()));
};

/** Interfaces whose status a value changes beyond those the case expects. */
export const statusesNotExpected = (got: Record<number, unknown> | undefined, want: Record<string, unknown> | undefined): string[] =>
  Object.keys(got ?? {}).filter(i => !(want && i in want));
