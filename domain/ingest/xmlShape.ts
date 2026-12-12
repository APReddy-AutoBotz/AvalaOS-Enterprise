// One pass over an XML part before any reader looks into it, so no XML can make a reading slow or crash it. The readers
// find what they need with patterns (`<w:t>…</w:t>`, `<mxCell …>`); on a part where a tag never closes, or a `<` is
// never followed by its `>`, each such pattern searches to the end of the part again for every opening, which takes
// hours on a few megabytes. A part from Word, Excel, Visio, draw.io or a BPMN tool is always whole XML, so a part that
// is not is refused as damaged, and one that nests past `READ_LIMITS.xmlDepth` as too deep. Linear in the part's
// length. Entities defined in the file's own DOCTYPE are skipped, never expanded (no reader expands them).
import { READ_LIMITS, ReadLimitError } from './limits.ts';

const LT = 60, GT = 62, SLASH = 47, QUOTE = 34, APOS = 39, BANG = 33, QUESTION = 63;
const isNameEnd = (c: number) => c === GT || c === SLASH || c === 32 || c === 9 || c === 10 || c === 13;

/** Throws `ReadLimitError` ('damaged' or 'deep') unless `xml` is whole: every tag closed in order, every `<` with its
 *  `>`, comments, CDATA and instructions ended. Text before the first tag and after the last is allowed (a byte-order
 *  mark, a line break). */
export function checkXml(xml: string, maxDepth: number = READ_LIMITS.xmlDepth): void {
  const stack: string[] = [];
  let seenRoot = false;
  let i = xml.indexOf('<');
  while (i !== -1) {
    if (xml.startsWith('<!--', i)) i = after(xml, '-->', i + 4);
    else if (xml.startsWith('<![CDATA[', i)) i = after(xml, ']]>', i + 9);
    else if (xml.charCodeAt(i + 1) === QUESTION) i = after(xml, '?>', i + 2);
    else if (xml.charCodeAt(i + 1) === BANG) {
      // <!DOCTYPE …> with or without an internal subset in brackets, whose declarations are skipped whole.
      const close = xml.indexOf('>', i);
      const open = xml.indexOf('[', i);
      i = open !== -1 && (close === -1 || open < close) ? after(xml, '>', after(xml, ']', open + 1)) : after(xml, '>', i + 2);
    } else {
      const end = tagEnd(xml, i + 1);
      const closing = xml.charCodeAt(i + 1) === SLASH;
      let s = i + (closing ? 2 : 1);
      while (s < end && !isNameEnd(xml.charCodeAt(s))) s++;
      const name = xml.slice(i + (closing ? 2 : 1), s);
      if (!name) throw new ReadLimitError('damaged');
      if (closing) {
        if (stack.pop() !== name) throw new ReadLimitError('damaged');
      } else if (xml.charCodeAt(end - 1) !== SLASH) {
        if (stack.length === 0 && seenRoot) throw new ReadLimitError('damaged');
        stack.push(name);
        if (stack.length > maxDepth) throw new ReadLimitError('deep');
      }
      seenRoot = true;
      i = end + 1;
    }
    if (stack.length === 0 && seenRoot) {
      // Only comments, instructions and white space may follow the root.
      const next = xml.indexOf('<', i);
      if (next === -1) return;
      i = next;
      if (!xml.startsWith('<!--', i) && !xml.startsWith('<?', i)) throw new ReadLimitError('damaged');
      continue;
    }
    i = xml.indexOf('<', i);
    if (i === -1 && stack.length) throw new ReadLimitError('damaged');
  }
  if (stack.length || !seenRoot) throw new ReadLimitError('damaged');
}

/** The position just after `token`, searched from `from`; a part cut short before it is damaged. */
function after(xml: string, token: string, from: number): number {
  const at = xml.indexOf(token, from);
  if (at === -1) throw new ReadLimitError('damaged');
  return at + token.length;
}

/** The `>` that ends a tag begun at `from`, outside quoted attribute values; a `<` before it, or none, is damage. */
function tagEnd(xml: string, from: number): number {
  let quote = 0;
  for (let k = from; k < xml.length; k++) {
    const c = xml.charCodeAt(k);
    if (quote) { if (c === quote) quote = 0; else if (c === LT) throw new ReadLimitError('damaged'); continue; }
    if (c === QUOTE || c === APOS) quote = c;
    else if (c === GT) return k;
    else if (c === LT) throw new ReadLimitError('damaged');
  }
  throw new ReadLimitError('damaged');
}
