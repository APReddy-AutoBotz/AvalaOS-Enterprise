// Which section a person's own text belongs to (16 December 2026; commentPlace.ts does the same for comments). Some
// section numbers are places in a list: the FRD's 3.N is the Nth functional requirement, the SDD's 2.N the Nth
// automation unit. An edit was kept under that number alone, so when a step was taken out and the list closed up, the
// text a person wrote for "FR-003 Check mandatory fields" stood under "FR-005 Return invoice to vendor", on screen, in
// the downloads and in the approved version.
//
// An edit is now kept under what it was written on:
//   - a requirement: its code ("FR-003"), so it follows the requirement to its new place, whatever its words;
//   - an automation unit: its whole title, as a comment stays only while the title is the same;
//   - the FRD's list of requirements whose source was removed: its title;
//   - any other section: its number's key, as before (a company's layout may rename it).
// The key is the row's own, so two sections that held the same number at different times never share a row, and no
// migration is needed (`document_edits.section_key` is text of up to 80 characters).
//
// An edit saved before this has only the number. What it replaced is still known by its hash, so it goes to the one
// section of that list whose generated text it replaced; not shown when that text is a removed requirement's; and
// otherwise stays at its number and says "Needs review", as before.
// An edit that has no place is never dropped: Documents lists it (`editsNotShown` in words.ts).
import { CLOSING_LIST, REQUIREMENT, SOURCE_REMOVED, UNIT } from './sectionNames.ts';

const KEY_MAX = 80;
type Titled = { id: string; title: string };

/** The key an edit to this section is kept under. Give the section as the builder made it, before a company's layout. */
export function editKey(s: Titled): string {
  const title = s.title.trim();
  return REQUIREMENT.exec(title)?.[1] ?? (UNIT.test(title) || title === SOURCE_REMOVED ? title.slice(0, KEY_MAX) : s.id);
}

/** A key that is a place in the FRD's or the SDD's list: how an edit to one was kept before. */
const isPlace = (docType: string, key: string) => (docType === 'frd' ? /^s-3-\d+$/ : docType === 'sdd' ? /^s-2-\d+$/ : /^$/).test(key);

/**
 * The edit each section shows, by section id. `hash` is of the section's generated narrative, `empty` the hash of
 * none, and `gone` those of the requirements whose source was removed.
 */
export function placeEdits<E extends { docType: string; sectionKey: string; baseHash: string }>(
  docType: string, sections: readonly (Titled & { hash: string })[], edits: readonly E[], known: { empty: string; gone: ReadonlySet<string> },
): Map<string, E> {
  const mine = edits.filter(e => e.docType === docType);
  const at = new Map<string, E>();
  const byKey = new Map(sections.filter(s => !CLOSING_LIST.test(s.title)).map(s => [editKey(s), s.id]));
  for (const e of mine) { const id = byKey.get(e.sectionKey); if (id) at.set(id, e); }
  // Those kept under a place, from before: first where the text they replaced stands, then what is left at its number.
  const listed = sections.filter(s => isPlace(docType, s.id) && editKey(s) !== s.id);
  const old = mine.filter(e => isPlace(docType, e.sectionKey) && !byKey.has(e.sectionKey));
  const left: E[] = [];
  for (const e of old) {
    const same = listed.filter(s => s.hash === e.baseHash && !at.has(s.id));
    const to = same.find(s => s.id === e.sectionKey) ?? (same.length === 1 && e.baseHash !== known.empty ? same[0] : undefined);
    if (to) at.set(to.id, e); else left.push(e);
  }
  for (const e of left) {
    const there = listed.find(s => s.id === e.sectionKey);
    if (there && there.title !== SOURCE_REMOVED && !at.has(there.id) && !known.gone.has(e.baseHash)) at.set(there.id, e);
  }
  return at;
}
