// The words a document says, one rule for the screen, the Word file and Markdown (second chat, overnight plan of 16
// December 2026, block 2: "each document on screen equals its Word download, word for word").
//
// Before this, the three said a cell's status three ways: on screen "Assumption", "Inferred", "Unknown" and
// "Typical, not confirmed"; in Word "(assumed)", "(inferred)", "(unknown)" and "(typical, not confirmed)"; in
// Markdown only the typical one. A warning said "Caution." in Word and Markdown and not on screen, where only its
// colour said it.
import type { FactStatus } from '../processModel/types.ts';
import type { Block, Cell, DocTree } from './tree.ts';
import { editsOn, richParas, type SectionEdit } from './edits.ts';

/** A cell's status in words, where the status is worth saying: as the screen's badge says it. */
export const STATUS_NOTE: Record<FactStatus, string | null> = {
  stated: null,
  'user-confirmed': null,
  inferred: 'Inferred',
  assumed: 'Assumption',
  typical: 'Typical, not confirmed',
  unknown: 'Unknown',
};

export const cellNote = (c: Cell): string | null => (c.missing || !c.status ? null : STATUS_NOTE[c.status] ?? null);

/** The word a callout starts with: a warning says it is one, so its colour is not the only sign. */
export const CALLOUT_LEAD: Record<'info' | 'warning', string | null> = { info: null, warning: 'Caution.' };
export const OPEN_LEAD = 'Open:';

const cellText = (c: Cell) => (cellNote(c) ? `${c.text} (${cellNote(c)})` : c.text);

/** The lines a block reads as, in order: what a person reads on screen and in the Word file alike. */
export function blockLines(b: Block): string[] {
  switch (b.kind) {
    case 'paragraph': return [b.text];
    case 'list': return b.items;
    case 'callout': return [[CALLOUT_LEAD[b.tone], b.text].filter(Boolean).join(' ')];
    case 'openItem': return [`${OPEN_LEAD} ${b.item.text}`];
    // A numbered list reads with its numbers, as the screen draws them and Word numbers them.
    case 'rich': { let n = 0; return richParas(b.html).map(p => { n = p.kind === 'li' && p.ordered ? n + 1 : 0; return `${n ? `${n}. ` : ''}${p.runs.map(r => r.text).join('')}`; }); }
    case 'figure': return [b.caption];
    case 'keyValue': return [b.caption, ...b.rows.map(r => `${r.key} | ${cellText(r.value)}`)];
    case 'table': return b.rows.length ? [b.caption, b.columns.join(' | '), ...b.rows.map(r => r.map(cellText).join(' | '))] : [`${b.caption}: ${b.empty}`];
  }
}

/** The body of a document, section by section: each heading as "number title", then its blocks. */
export function bodyLines(doc: DocTree): string[] {
  return doc.sections.flatMap(s => [`${s.number} ${s.title}`, ...s.blocks.flatMap(blockLines)]);
}

/**
 * A person's edits to sections the document no longer has (a process now documented as it is, say). The edit is
 * kept, and comes back if the section does; until then the Documents stage says so, with the edit's first words,
 * rather than dropping it from sight. `on` is the edit each section shows (`editsOn`), read from the document as the
 * builder made it when a company's layout has since renamed its sections.
 */
export function editsNotShown(doc: DocTree, edits: SectionEdit[], on: ReadonlyMap<string, SectionEdit> = editsOn(doc, edits)): { sectionKey: string; opening: string }[] {
  const shown = new Set(doc.sections.map(s => on.get(s.id)));
  return edits.filter(e => e.docType === doc.type && !shown.has(e)).map(e => {
    const text = richParas(e.html).map(p => p.runs.map(r => r.text).join('')).join(' ').replace(/\s+/g, ' ').trim();
    return { sectionKey: e.sectionKey, opening: text.length > 80 ? `${text.slice(0, 80).replace(/\s+\S*$/, '')}…` : text };
  });
}

export const editsNotShownLine = (n: number) =>
  `${n === 1 ? 'Your edit to a section' : `Your edits to ${n} sections`} no longer in this document ${n === 1 ? 'is' : 'are'} kept, and ${n === 1 ? 'comes' : 'come'} back if the section does:`;
