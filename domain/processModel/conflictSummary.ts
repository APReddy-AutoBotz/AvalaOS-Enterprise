// A conflict's summary without the reading's working codes (walk of the twenty-third release, 18 December 2026,
// finding 2). The facts merge numbers the candidates it is given (B2 a rule, M2 a metric, X1 an exception, …) and was
// asked to name them in the summary, so a person read "B2/B4/B9/M2 say …, while B6 says …". A new reading no longer asks
// for them, and assembly puts the sources' titles where any are left (`withSourceTitles`). A conflict already stored
// keeps its summary; the screens show it with its values and their sources instead (`plainConflictSummary`). A kept
// evidence pack is not touched: it stays as it was approved.
import type { Conflict } from './types.ts';

const ID = '[RYIBXMUSDO]\\d{1,3}';
/** A run of working codes: "B2/B4/B9/M2", "B1, B3 and M2", "(X4)". */
const RUN = new RegExp(`\\b${ID}(?:\\s*(?:/|,|&|\\band\\b)\\s*${ID})*\\b`, 'g');
const VERB = /^(\s+)(say|says|state|states|give|gives|report|reports)\b/;

/** Whether a summary holds the reading's working codes: two or more together, or one that says or is in brackets. */
export function hasWorkingCodes(summary: string): boolean {
  for (const m of summary.matchAll(RUN)) {
    const codes = m[0].match(new RegExp(ID, 'g'))!;
    const after = summary.slice(m.index! + m[0].length);
    if (codes.length > 1 || VERB.test(after) || (summary[m.index! - 1] === '(' && after.startsWith(')'))) return true;
  }
  return false;
}

const joinWords = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * The summary with each run of codes the reading gave replaced by the titles of the sources those candidates come
 * from, and its verb agreeing ("SOP and call say", "SAP call says"). `titlesOf` gives the titles for the codes, or
 * null for a code that is not the reading's (a run with one is left as it is).
 */
export function withSourceTitles(summary: string, titlesOf: (code: string) => string | null): string {
  let out = '';
  let at = 0;
  for (const m of summary.matchAll(RUN)) {
    const codes = m[0].match(new RegExp(ID, 'g'))!;
    const titles = codes.map(titlesOf);
    if (titles.some(t => t === null)) continue;
    const unique = [...new Set(titles as string[])];
    out += summary.slice(at, m.index!) + joinWords(unique);
    at = m.index! + m[0].length;
    const verb = summary.slice(at).match(VERB);
    if (verb) {
      const base = verb[2]!.replace(/s$/, '');
      out += `${verb[1]}${unique.length > 1 ? base : `${base}s`}`;
      at += verb[0].length;
    }
  }
  return out + summary.slice(at);
}

const clip = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * What a screen shows for a conflict: its summary, or, when the summary holds working codes, what each side says and
 * where: `Price tolerance: "2%" (Invoice SOP) or "5%" (SAP call).` The part before a colon is kept when it holds no
 * code. Without titles (`titleOf` absent), the values alone.
 */
export function plainConflictSummary(c: Pick<Conflict, 'summary' | 'values'>, titleOf?: (sourceId: string) => string): string {
  const summary = c.summary.trim();
  if (!hasWorkingCodes(summary)) return summary;
  const colon = summary.indexOf(':');
  const label = colon > 0 && !hasWorkingCodes(summary.slice(0, colon)) && !new RegExp(`\\b${ID}\\b`).test(summary.slice(0, colon)) ? summary.slice(0, colon).trim() : '';
  const sides = c.values.map(v => {
    const where = titleOf ? [...new Set(v.sources.map(s => titleOf(s.sourceId)))] : [];
    return `"${clip(v.value)}"${where.length ? ` (${joinWords(where)})` : ''}`;
  });
  return `${label || 'The sources disagree'}: ${sides.join(' or ')}.`;
}
