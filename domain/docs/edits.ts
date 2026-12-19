// A person's edits to a section's narrative (plan WP3.4). The narrative of a section is its
// paragraphs, lists and notes; tables and open items always come from the model, so a fact is
// corrected in the model, never in the document. An edit is kept on every rebuild; when the generated
// narrative changes after the edit, the section needs review until the person keeps theirs or takes
// the update.
import type { Block, DocTree, DocType, Section } from './tree.ts';
import { editKey, placeEdits } from './editPlace.ts';
import { SOURCE_REMOVED } from './sectionNames.ts';

/** `sectionKey` is what the edit was written on (`editKey` in editPlace.ts): a requirement's code, a unit's title, else the section's id. */
export interface SectionEdit { docType: DocType; sectionKey: string; html: string; baseHash: string; updatedBy?: string; updatedAt?: string }
export type SectionState = 'generated' | 'edited' | 'needs_review';
/** `key` is what an edit to the section is saved under; `edit` the one it shows, whose own key may be from before. */
export interface SectionStatus { state: SectionState; openItems: number; generatedHtml: string; hash: string; key: string; edit?: SectionEdit }

const isNarrative = (b: Block) => b.kind === 'paragraph' || b.kind === 'list' || b.kind === 'callout';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The generated narrative of a section as editor HTML. */
export function narrativeHtml(s: Section): string {
  return s.blocks.filter(isNarrative).map(b => {
    if (b.kind === 'list') return `<ul>${b.items.map(i => `<li><p>${esc(i)}</p></li>`).join('')}</ul>`;
    return `<p>${esc((b as { text: string }).text)}</p>`;
  }).join('');
}

/** A short, stable hash (FNV-1a, 32 bit, hex) of the generated narrative. */
export function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// ---- Sanitising: only the tags the editor makes, no attributes. -----------------------------------
const ALLOWED = new Set(['p', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'br', 'h3', 'h4']);
export const MAX_EDIT_CHARS = 100_000;
export class EditError extends Error {}

export function sanitizeHtml(html: string): string {
  if (html.length > MAX_EDIT_CHARS) throw new EditError('The section text is too long.');
  return html
    .replace(/<(script|style|iframe|object|embed|template)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?([a-zA-Z0-9]+)\b[^>]*>/g, (m, tag: string) => {
      const t = tag.toLowerCase();
      if (!ALLOWED.has(t)) return '';
      return m.startsWith('</') ? `</${t}>` : t === 'br' ? '<br>' : `<${t}>`;
    })
    .trim();
}

/**
 * Section text as it may be put into a page (19 December 2026). The screen cleans text before it saves it, but
 * the database does not, so text read back (another person's edit in the save-conflict box, an approved version's
 * kept blocks) is cleaned again here, every time it is shown. After `sanitizeHtml` only the allowed tags remain,
 * bare; a `<` that does not open one of them (an unclosed tag left at the end, say) is shown as text.
 */
export const TOO_LONG_TO_SHOW = '<p>This text is too long to show here.</p>';
export function htmlToShow(html: string): string {
  let clean: string;
  try { clean = sanitizeHtml(html); } catch { return TOO_LONG_TO_SHOW; }
  return clean.replace(/<(?!\/?(?:p|ul|ol|li|strong|em|b|i|br|h3|h4)>)/g, '&lt;');
}

// ---- Reading the edited HTML back into runs, for Word and Markdown. ---------------------------------
export interface Run { text: string; bold?: boolean; italic?: boolean }
export interface RichPara { kind: 'p' | 'li' | 'heading'; ordered?: boolean; runs: Run[] }

const unesc = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** Paragraphs, list items and headings with bold and italic runs. */
export function richParas(html: string): RichPara[] {
  const out: RichPara[] = [];
  const list: ('ul' | 'ol')[] = [];
  let cur: RichPara | null = null;
  let bold = 0, italic = 0;
  const flush = () => { if (cur && cur.runs.some(r => r.text.trim())) out.push(cur); cur = null; };
  const start = (kind: RichPara['kind']) => { flush(); cur = { kind, ...(kind === 'li' ? { ordered: list.at(-1) === 'ol' } : {}), runs: [] }; };
  for (const tok of sanitizeHtml(html).split(/(<[^>]+>)/).filter(Boolean)) {
    const m = /^<(\/?)([a-z0-9]+)>$/.exec(tok);
    if (!m) {
      const text = unesc(tok);
      if (!text) continue;
      if (!cur) start(list.length ? 'li' : 'p');
      cur!.runs.push({ text, ...(bold ? { bold: true } : {}), ...(italic ? { italic: true } : {}) });
      continue;
    }
    const [, close, t] = m;
    if (t === 'ul' || t === 'ol') { if (close) { list.pop(); flush(); } else { flush(); list.push(t); } }
    else if (t === 'li') { if (close) flush(); else start('li'); }
    else if (t === 'p') {
      // A paragraph inside a list item belongs to the item.
      const inItem = (cur as RichPara | null)?.kind === 'li';
      if (!close && !inItem) start('p');
      else if (close && !inItem) flush();
    }
    else if (t === 'h3' || t === 'h4') { if (close) flush(); else start('heading'); }
    else if (t === 'strong' || t === 'b') bold += close ? -1 : 1;
    else if (t === 'em' || t === 'i') italic += close ? -1 : 1;
    else if (t === 'br' && cur) (cur as RichPara).runs.push({ text: '\n' });
  }
  flush();
  return out;
}

export function richMarkdown(html: string): string {
  // Spaces stay outside the markers ("a **b**", not "a** b**"), or Markdown does not read them as emphasis.
  const runMd = (r: Run) => {
    const t = r.text.replace(/\n/g, '  \n');
    const mark = r.bold && r.italic ? '***' : r.bold ? '**' : r.italic ? '*' : '';
    if (!mark || !t.trim()) return t;
    const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(t)!;
    return `${lead}${mark}${core}${mark}${trail}`;
  };
  let n = 0;
  return richParas(html).map(p => {
    const text = p.runs.map(runMd).join('');
    if (p.kind === 'li') return p.ordered ? `${++n}. ${text}` : `- ${text}`;
    n = 0;
    return p.kind === 'heading' ? `#### ${text}` : `${text}\n`;
  }).join('\n').trim();
}

const EMPTY = hashText('');

/** The edit each section of this document shows, by section id (editPlace.ts). Give the document as the builder made it. */
export function editsOn(doc: DocTree, edits: SectionEdit[]): Map<string, SectionEdit> {
  const removed = doc.sections.find(s => s.title === SOURCE_REMOVED)?.blocks.find(b => b.kind === 'table');
  const gone = new Set((removed?.kind === 'table' ? removed.rows : []).map(r => hashText(`<p>${esc(r[1]?.text ?? '')}</p>`)));
  return placeEdits(doc.type, doc.sections.map(s => ({ id: s.id, title: s.title, hash: hashText(narrativeHtml(s)) })), edits, { empty: EMPTY, gone });
}

/**
 * The document with each edit in place of its section's narrative, and every section's status.
 * An edit follows what it was written on (editPlace.ts), and its section through a renamed or
 * reordered layout, which is applied after this.
 */
export function applyEdits(doc: DocTree, edits: SectionEdit[]): { doc: DocTree; status: Record<string, SectionStatus> } {
  const status: Record<string, SectionStatus> = {};
  const mine = editsOn(doc, edits);
  const sections = doc.sections.map(s => {
    const generatedHtml = narrativeHtml(s);
    const hash = hashText(generatedHtml);
    const openItems = s.blocks.filter(b => b.kind === 'openItem').length;
    const e = mine.get(s.id);
    const key = editKey(s);
    if (!e) { status[s.id] = { state: 'generated', openItems, generatedHtml, hash, key }; return s; }
    status[s.id] = { state: e.baseHash === hash ? 'edited' : 'needs_review', openItems, generatedHtml, hash, key, edit: e };
    const first = s.blocks.findIndex(isNarrative);
    const rest = s.blocks.filter(b => !isNarrative(b));
    const at = first < 0 ? 0 : s.blocks.slice(0, first).filter(b => !isNarrative(b)).length;
    const rich: Block = { kind: 'rich', html: sanitizeHtml(e.html) };
    return { ...s, blocks: [...rest.slice(0, at), rich, ...rest.slice(at)] };
  });
  return { doc: { ...doc, sections }, status };
}

/**
 * Whether pressing Save in the section editor changes nothing (owner, 24 November 2026): the text, cleaned as
 * a save cleans it, is exactly the text the editor was opened on. Then no edit is written, so an untouched
 * section stays generated and an approved version shows no unapproved change. Not while the section waits
 * for review: saving there records that the person has seen the new generated text, as before.
 */
export function savesNothing(html: string, opened: string, state: SectionState): boolean {
  if (state === 'needs_review') return false;
  try { return sanitizeHtml(html) === sanitizeHtml(opened); } catch { return false; }
}

/** An edit to save: sanitised, against the generated narrative it replaces. */
export function newEdit(docType: DocType, section: Section, html: string): SectionEdit {
  return makeEdit(docType, editKey(section), html, hashText(narrativeHtml(section)));
}
/** The same, from a section's status (its key, and its hash of the generated narrative shown beside the edit). */
export function makeEdit(docType: DocType, sectionKey: string, html: string, baseHash: string): SectionEdit {
  const clean = sanitizeHtml(html);
  if (!richParas(clean).length) throw new EditError('Write something, or use the generated text.');
  return { docType, sectionKey, html: clean, baseHash };
}
