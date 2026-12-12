// Every limit on reading a file, in one place (plan of 12 to 13 December 2026, second chat, block 1: no file can hang
// or crash a reading). Each limit has a test in `limits.test.ts` that a hostile file meets, and that fails when the
// limit is taken away. The words a person reads when a limit is met are `LIMIT_WORDS`.

const MB = 1024 * 1024;

export const READ_LIMITS = {
  /** The largest file read at all. */
  fileBytes: 25 * MB,
  /** One part of a Word, Excel or Visio file once unpacked: past it the file is refused (a zip bomb). */
  entryBytes: 64 * MB,
  /** Everything read from one Word, Excel or Visio file once unpacked, all parts together: many parts each under the
   *  limit above must not add up to gigabytes. */
  archiveBytes: 160 * MB,
  /** A compressed draw.io page once unpacked. */
  diagramBytes: 64 * MB,
  /** How deep the parts of an XML file may sit inside each other. Word, Excel, draw.io, BPMN and Visio files from their
   *  own tools nest a few dozen deep; a table inside a table a hundred times is still under it. */
  xmlDepth: 1000,
  /** The passages one source may hold, and their size as the database keeps them: the same numbers as the check on
   *  `process_sources.segments` (migration `20261111152932_process_sources.sql`), so a file past them is refused here,
   *  in plain words, and not by the database after the person has waited for it. `limits.test.ts` reads the migration. */
  storedPassages: 5000,
  storedBytes: 4_000_000,
  /** The longest a reading may wait on work it hands to the browser (unpacking, pdf.js): a reading that has not ended
   *  by then is stopped. The readers' own work is linear in the file's size, so only that work can stall. */
  readSeconds: 90,
  /** An email's parts inside parts, and its parts in all (`parsers/eml.ts`): a mail program writes a few levels and a few
   *  dozen parts; a forwarded email inside a forwarded email a few more. */
  mimeDepth: 40,
  mimeParts: 2000,
  /** The messages of one email thread read as passages; the rest of a longer chain is not read. */
  threadMessages: 200,
  /** The characters read while finding a thread's messages, all messages together (a chain quoted thousands deep). */
  threadWork: 40_000_000,
} as const;

const mb = (bytes: number) => `${Math.round(bytes / MB)} MB`;
const n = (count: number) => count.toLocaleString('en-GB');

/** What a person reads when a file meets a limit, or cannot be read at all. Plain words: no reader's own message. */
export const LIMIT_WORDS = {
  tooLarge: `Files larger than ${mb(READ_LIMITS.fileBytes)} are not supported.`,
  unpacksTooLarge: 'This file unpacks to far more than its own size, more than Avala OS reads, so it was not read. If it opens normally, save it again and add the new copy.',
  damaged: (kind: string) => `This file is damaged or cut short, so it could not be read as ${kind}. If it opens normally, save it again and add the new copy.`,
  tooDeep: `This file nests its parts more than ${n(READ_LIMITS.xmlDepth)} deep, far more than any document needs, so it was not read. If it opens normally, save it again and add the new copy.`,
  tooManyPassages: (count: number) => `This file gives ${n(count)} passages; a source holds at most ${n(READ_LIMITS.storedPassages)}. Split the file into smaller files and add each.`,
  tooMuchText: `This file holds more text than one source can keep (about ${mb(READ_LIMITS.storedBytes)} once read). Split the file into smaller files and add each.`,
  encrypted: 'This file is protected with a password, so it cannot be read. Save a copy without the password and add that.',
  /** A Word, Excel or PowerPoint file protected with a password or encrypted by a sensitivity label (`protectedOffice`). */
  protectedOffice: (app: 'Word' | 'Excel' | 'PowerPoint') =>
    `This ${app} file is protected with a password or a sensitivity label, so it cannot be read. Save a copy without the protection, if your organization allows it, and add that copy.`,
  tookTooLong: `Reading this file took longer than ${READ_LIMITS.readSeconds} seconds, so it was stopped. If it opens normally, save it again and add the new copy, or split it into smaller files.`,
} as const;

/** The kind of file named in `LIMIT_WORDS.damaged`, from the file's extension. */
export function kindOf(extension: string): string {
  const kinds: Record<string, string> = {
    docx: 'a Word document', xlsx: 'an Excel workbook', pptx: 'a PowerPoint presentation', pptm: 'a PowerPoint presentation', eml: 'an email', pdf: 'a PDF', vsdx: 'a Visio drawing', vsdm: 'a Visio drawing',
    drawio: 'a draw.io diagram', bpmn: 'a BPMN diagram', xml: 'a diagram', vtt: 'a transcript', srt: 'a transcript',
  };
  return kinds[extension] ?? 'a document';
}

/** A file that met a limit or could not be read: its message is one of `LIMIT_WORDS`, shown to the person as it is. */
export class ReadLimitError extends Error {
  readonly kind: 'unpacks' | 'damaged' | 'deep' | 'encrypted';
  constructor(kind: ReadLimitError['kind']) { super(limitLine(kind, 'a document')); this.kind = kind; }
}

/** The line for a `ReadLimitError` of `kind`, naming the kind of file. */
export function limitLine(kind: ReadLimitError['kind'], file: string): string {
  return kind === 'unpacks' ? LIMIT_WORDS.unpacksTooLarge : kind === 'deep' ? LIMIT_WORDS.tooDeep : kind === 'encrypted' ? LIMIT_WORDS.encrypted : LIMIT_WORDS.damaged(file);
}

/** The size of passages as Postgres keeps them in a `jsonb` column's text (`{"a": 1, "b": [2, 3]}`): JSON with a space
 *  after each colon and comma. The check on `process_sources.segments` measures this, so the count here must not fall
 *  under it; `limits.test.ts` checks it on the samples. Stops counting once past `stop`. */
export function storedSize(value: unknown, stop = Infinity): number {
  const enc = new TextEncoder();
  let total = 0;
  const walk = (v: unknown): void => {
    if (total > stop) return;
    if (v === null || typeof v !== 'object') { total += v === undefined ? 4 : enc.encode(JSON.stringify(v)).length; return; }
    if (Array.isArray(v)) {
      total += 2 + Math.max(0, v.length - 1) * 2;
      for (const x of v) walk(x === undefined ? null : x);
      return;
    }
    const entries = Object.entries(v).filter(([, x]) => x !== undefined);
    total += 2 + Math.max(0, entries.length - 1) * 2;
    for (const [k, x] of entries) { total += enc.encode(JSON.stringify(k)).length + 2; walk(x); }
  };
  walk(value);
  return total;
}

/**
 * A Word, Excel or PowerPoint file protected with a password, or encrypted by a sensitivity label: Office keeps such a
 * file in the old container format (it starts D0 CF 11 E0), though it is named .docx, .xlsx or .pptx, with the document
 * inside a stream named "EncryptedPackage" (found by the review chat, 12 December 2026: it was told it is an old .doc or
 * .xls). Returns the application, or null for anything else, an old .doc or .xls renamed included.
 */
export function protectedOffice(extension: string, bytes: Uint8Array): 'Word' | 'Excel' | 'PowerPoint' | null {
  const app = ({ docx: 'Word', docm: 'Word', xlsx: 'Excel', xlsm: 'Excel', pptx: 'PowerPoint', pptm: 'PowerPoint' } as const)[extension as 'docx'];
  if (!app || bytes.length < 8 || bytes[0] !== 0xd0 || bytes[1] !== 0xcf || bytes[2] !== 0x11 || bytes[3] !== 0xe0) return null;
  return holds(bytes, ENCRYPTED_PACKAGE) ? app : null;
}

/** "EncryptedPackage" as the container's directory writes a stream's name: UTF-16, low byte first. */
const ENCRYPTED_PACKAGE = new Uint8Array([...'EncryptedPackage'].flatMap(c => [c.charCodeAt(0), 0]));
const holds = (bytes: Uint8Array, part: Uint8Array) => {
  outer: for (let i = bytes.indexOf(part[0]!); i !== -1 && i <= bytes.length - part.length; i = bytes.indexOf(part[0]!, i + 1)) {
    for (let j = 1; j < part.length; j++) if (bytes[i + j] !== part[j]) continue outer;
    return true;
  }
  return false;
};
