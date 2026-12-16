// Whether a review comment still belongs to the section that now holds its key (overnight plan of 16 December 2026,
// third chat, block 2). A section's key comes from its number, and some numbers are places in a list: the FRD's
// 3.N is the Nth functional requirement, the SDD's 2.N the Nth automation unit, the test pack's 2.N the Nth kind of
// case. When a step is taken out, the list closes up, and a comment written on "FR-003 Check mandatory fields" was
// shown under "FR-005 Return invoice to vendor". The comment keeps the title it was written on, so:
//   - written on a requirement (BR-, FR-, NFR- and its number): it stays while the section there is that requirement,
//     whatever its words now (a step renamed keeps the requirement's code);
//   - written on an automation unit (AU- and a number, given by place): it stays while the title is the same;
//   - written on a kind of test case: it stays while the section there is that kind;
//   - any other section: by its key, as before (a company's layout may rename it).
// A comment on a requirement that moved in the list follows it to its new place. Any other comment that does not
// stay is listed with those whose section is gone, under the title it was written on.
import { CASE_KIND_LABEL } from './tests.ts';

const REQUIREMENT = /^((?:BR|FR|NFR)-\d+)(?=\s|$)/;
const UNIT = /^AU-\d+(?=\s|$)/;
const KINDS = new Set<string>(Object.values(CASE_KIND_LABEL));

/** True when a comment written on a section titled `written` belongs to the section titled `now` at the same key. */
export function stillOnSection(written: string, now: string): boolean {
  const w = written.trim(), n = now.trim();
  const code = REQUIREMENT.exec(w)?.[1];
  if (code) return REQUIREMENT.exec(n)?.[1] === code;
  if (UNIT.test(w)) return w === n;
  if (KINDS.has(w) && KINDS.has(n)) return w === n;
  return true;
}

/** The key of the section a comment is shown under now, or null when its section is gone. */
export function sectionFor(c: { sectionKey: string; sectionTitle: string }, sections: readonly { id: string; title: string }[]): string | null {
  const there = sections.find(s => s.id === c.sectionKey);
  if (there && stillOnSection(c.sectionTitle, there.title)) return there.id;
  const code = REQUIREMENT.exec(c.sectionTitle.trim())?.[1];
  return (code && sections.find(s => REQUIREMENT.exec(s.title.trim())?.[1] === code)?.id) || null;
}
