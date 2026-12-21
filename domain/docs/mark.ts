// A link that names a row of a document (the homepage's "Follow one requirement", third outside review, 20 December 2026):
// `?doc=brd&mark=BR-004#s-7` opens the BRD at section 7 and lands on the row that holds BR-004, marked in gold for a
// moment. Only a requirement's or a test case's code is taken, so the address cannot ask for anything else. Without
// `mark` the page scrolls to the section as before.
export const MARK_PARAM = 'mark';
const CODE = /^[A-Z]{2,4}-\d{2,4}(?:\.\d{1,3})?$/;

/** The code the address asks to mark, or null. */
export function markOf(search: string): string | null {
  const v = new URLSearchParams(search).get(MARK_PARAM);
  return v && CODE.test(v) ? v : null;
}

/** Whether a cell's text holds the code as a whole word: "FR-004, FR-006, FR-008" holds FR-006; "FR-006.1" does not. */
export function holdsMark(text: string, mark: string): boolean {
  return text.split(/[\s,;()]+/).some(w => w.replace(/[.:]+$/, '') === mark);
}

/** Of the section's rows (each a list of cell texts), the one to mark: first a row led by the code, then any row that holds it. */
export function markedRowIndex(rows: string[][], mark: string): number {
  const led = rows.findIndex(r => r.length > 0 && holdsMark(r[0]!, mark));
  return led >= 0 ? led : rows.findIndex(r => r.some(c => holdsMark(c, mark)));
}
