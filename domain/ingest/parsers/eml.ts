// An email saved as a file (.eml) as a source (overnight plan of 12 to 13 December 2026, second chat, block 4; kept open
// for the owner). What is read: the message's subject and text, and the earlier messages of the thread it quotes, oldest
// first, each passage saying which message it is from. What is not: attachments (named, so the person can add each as
// its own source), signatures, and every email address: a passage's label names the message, its date and the sender's
// name when the email gives one, never an address. The lines that name who wrote a quoted message ("On … wrote:", a
// "From: … Sent: …" block) are read for the date and the name, and are not kept as text.
import type { IngestSegment } from '../segment.ts';
import type { SourceLocator } from '../../processModel/types.ts';
import { SegmentBuilder } from '../segment.ts';
import { READ_LIMITS } from '../limits.ts';
import { READER_WORDS } from './words.ts';

export type EmlResult =
  | { ok: true; segments: IngestSegment[]; warnings: string[] }
  | { ok: false; status: 'unsupported' | 'error' | 'empty'; message: string };

/** A part's body is kept as a binary string (one character a byte): parts inside parts are cut from it, never copied back to bytes. */
interface Part { headers: Map<string, string>; body: string }
interface Found { text: string | null; html: string | null; attachments: string[]; encrypted: boolean }
/** One message of the thread: who wrote it (a name only) and when, and its text. */
interface Message { name?: string; date?: string; text: string }

class TooDeep extends Error {}

const latin1 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const bytesOf = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };

/** Splits a part into its headers and its body. Header names are lower-cased; folded lines are joined. */
function splitPart(s: string): Part | null {
  // A part with no headers at all is plain text (RFC 2046).
  if (/^\r?\n/.test(s)) return { headers: new Map([['content-type', 'text/plain']]), body: s.slice(s.startsWith('\r') ? 2 : 1) };
  const end = /\r?\n\r?\n/.exec(s);
  const head = end ? s.slice(0, end.index) : s;
  const body = end ? s.slice(end.index + end[0].length) : '';
  const headers = new Map<string, string>();
  let last: string | null = null;
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && last) { headers.set(last, `${headers.get(last)} ${line.trim()}`); continue; }
    const m = /^([!-9;-~]+):[ \t]*(.*)$/.exec(line);
    if (!m) return headers.size ? { headers, body } : null;
    last = m[1]!.toLowerCase();
    if (!headers.has(last)) headers.set(last, m[2]!);
  }
  return headers.size ? { headers, body } : null;
}

/** A header's parameter (`boundary`, `charset`, `filename`, `name`), RFC 2231's `name*=` included. */
function param(value: string | undefined, name: string): string | undefined {
  if (!value) return undefined;
  const star = new RegExp(`;\\s*${name}\\*(?:0\\*?)?=\\s*(?:"([^"]*)"|([^;]*))`, 'i').exec(value);
  if (star) {
    const v = (star[1] ?? star[2] ?? '').trim();
    const m = /^([^']*)'[^']*'(.*)$/.exec(v);
    try { return m ? decodeURIComponent(m[2]!) : v; } catch { return v; }
  }
  const m = new RegExp(`;\\s*${name}=\\s*(?:"([^"]*)"|([^;\\s]*))`, 'i').exec(value);
  return m ? decodeWords((m[1] ?? m[2] ?? '').trim()) : undefined;
}

function decodeCharset(bytes: Uint8Array, charset: string | undefined): string {
  try { return new TextDecoder((charset ?? 'utf-8').trim().toLowerCase(), { fatal: false }).decode(bytes); }
  catch { return new TextDecoder('utf-8').decode(bytes); }
}

/** RFC 2047's encoded words in a header (`=?UTF-8?B?…?=`, `=?iso-8859-1?Q?…?=`). */
export function decodeWords(s: string): string {
  return s.replace(/=\?([^?]+)\?([bqBQ])\?([^?]*)\?=(\s+(?==\?))?/g, (_all, cs: string, enc: string, data: string) => {
    try {
      const bytes = enc.toUpperCase() === 'B' ? base64(data) : bytesOf(data.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16))));
      return decodeCharset(bytes, cs.replace(/\*.*$/, ''));
    } catch { return data; }
  });
}

function base64(s: string): Uint8Array {
  // Padding is put back, not trusted: a mail program may leave it off, and a cut-short body ends mid-group.
  let clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  if (clean.length % 4 === 1) clean = clean.slice(0, -1);
  const bin = atob(clean.padEnd(Math.ceil(clean.length / 4) * 4, '='));
  return bytesOf(bin);
}

function quotedPrintable(b: string): Uint8Array {
  const s = b.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
  return bytesOf(s);
}

function bodyBytes(p: Part): Uint8Array {
  const enc = (p.headers.get('content-transfer-encoding') ?? '').trim().toLowerCase();
  if (enc === 'base64') return base64(p.body);
  if (enc === 'quoted-printable') return quotedPrintable(p.body);
  return bytesOf(p.body);
}

/**
 * The parts of a multipart body: what lies between its boundary lines ("--boundary" at a line's start, then "--" on the
 * last one), found by searching forward only. The preamble is not a part; a body cut short ends its last part.
 */
function between(body: string, marker: string): string[] {
  const out: string[] = [];
  let start = -1;
  for (let at = body.indexOf(marker); at >= 0; at = body.indexOf(marker, at + marker.length)) {
    if (at > 0 && body[at - 1] !== '\n') continue;
    let e = at + marker.length;
    const last = body.startsWith('--', e);
    if (last) e += 2;
    while (body[e] === ' ' || body[e] === '\t') e++;
    if (e < body.length && body[e] !== '\r' && body[e] !== '\n') continue;
    if (start >= 0) out.push(body.slice(start, at).replace(/\r?\n$/, ''));
    if (last) return out;
    start = body[e] === '\r' ? e + 2 : e + 1;
  }
  if (start >= 0 && start < body.length) out.push(body.slice(start));
  return out;
}

/** Walks the parts: the first plain text and the first HTML of the message, and the name of every attachment. */
function walk(p: Part, found: Found, depth: number, count: { parts: number }): void {
  if (depth > READ_LIMITS.mimeDepth || ++count.parts > READ_LIMITS.mimeParts) throw new TooDeep();
  const type = (p.headers.get('content-type') ?? 'text/plain').toLowerCase();
  const disposition = p.headers.get('content-disposition') ?? '';
  const filename = param(disposition, 'filename') ?? param(p.headers.get('content-type'), 'name');
  if (/^multipart\/encrypted|^application\/(x-)?pkcs7-mime/.test(type) && !/smime-type\s*=\s*"?signed-data/.test(type)) { found.encrypted = true; return; }
  if (type.startsWith('multipart/')) {
    const boundary = param(p.headers.get('content-type'), 'boundary');
    if (!boundary) return;
    for (const piece of between(p.body, `--${boundary}`)) {
      const child = piece ? splitPart(piece) : null;
      if (child) walk(child, found, depth + 1, count);
    }
    return;
  }
  if (/^attachment/i.test(disposition) || (filename && !type.startsWith('text/'))) { found.attachments.push(filename ?? (type === 'message/rfc822' ? 'an attached email' : 'an attachment with no name')); return; }
  if (type === 'message/rfc822') { found.attachments.push(filename ?? 'an attached email'); return; }
  if (type.startsWith('text/plain') && found.text === null) found.text = decodeCharset(bodyBytes(p), param(p.headers.get('content-type'), 'charset'));
  else if (type.startsWith('text/html') && found.html === null) found.html = decodeCharset(bodyBytes(p), param(p.headers.get('content-type'), 'charset'));
  else if (filename) found.attachments.push(filename);
}

/**
 * An HTML body without its comments, styles, scripts and head, found by searching forward only, so a page of such tags
 * never closed is read once (a pattern would search from each one to the end). What is never closed is dropped to the end.
 */
function withoutHidden(html: string): string {
  const low = html.toLowerCase();
  const out: string[] = [];
  const KINDS = [['<!--', '-->'], ['<style', '</style'], ['<script', '</script'], ['<head', '</head']] as const;
  // Where each kind is next found, kept until passed: each kind's search moves forward only, so the whole is linear.
  const next = KINDS.map(() => -2);
  const find = (k: number, from: number): number => {
    const [open] = KINDS[k]!;
    let i = next[k]!;
    while (i !== -1 && i < from) {
      i = low.indexOf(open, Math.max(from, i + 1));
      // "<header" or "<styles" is not one of them.
      while (i >= 0 && open !== '<!--' && /[a-z0-9]/.test(low[i + open.length] ?? '')) i = low.indexOf(open, i + 1);
    }
    next[k] = i;
    return i;
  };
  let at = 0;
  for (;;) {
    let start = -1, close = '';
    for (const [k, [, end]] of KINDS.entries()) {
      const i = find(k, at);
      if (i >= 0 && (start < 0 || i < start)) { start = i; close = end; }
    }
    if (start < 0) { out.push(html.slice(at)); break; }
    out.push(html.slice(at, start));
    const end = low.indexOf(close, start + 4);
    if (end < 0) break;
    const gt = low.indexOf('>', end);
    at = gt < 0 ? html.length : gt + 1;
  }
  return out.join('');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** An HTML body as text: block ends become line breaks and each line inside a quote starts with "> ", as plain text quotes. */
export function htmlToText(html: string): string {
  const s = withoutHidden(html);
  const out: string[] = [];
  let line = '';
  let depth = 0;
  const newline = () => { out.push(`${'> '.repeat(depth)}${line.trim()}`); line = ''; };
  for (const m of s.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^<>]{0,4000}>|[^<]+|</g)) {
    const tag = m[1]?.toLowerCase();
    if (!tag) { line += m[0].replace(/\s+/g, ' '); continue; }
    const closing = m[0].startsWith('</');
    if (tag === 'blockquote') { if (line.trim()) newline(); depth = Math.max(0, depth + (closing ? -1 : 1)); continue; }
    if (tag === 'br' || ((closing || tag === 'hr') && /^(p|div|li|tr|h[1-6]|table|ul|ol|hr)$/.test(tag))) newline();
    else if (tag === 'td' && closing) line += ' | ';
  }
  if (line.trim()) newline();
  return out.join('\n')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? all))
    .replace(/\n{3,}/g, '\n\n');
}

// Bounded on both sides of the @ (an address's own limits, RFC 5321), so a long run of text with no @ is passed over in
// one step and never searched again from each of its characters.
const ADDRESS = /<?[^\s<>@"]{1,64}@[^\s<>@"]{1,255}>?/g;
/** The sender's name from a From line ("Meera Iyer <meera@…>", "\"Iyer, Meera\" <…>"); none when it gives only an address. */
export function nameOf(from: string | undefined): string | undefined {
  if (!from) return undefined;
  const name = decodeWords(from).replace(/\[mailto:[^\]]*\]/gi, '').replace(ADDRESS, '').replace(/^["'\s]+|["'\s,;]+$/g, '').trim();
  return name && !name.includes('@') ? name.slice(0, 80) : undefined;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** A date written as "12 Dec 2026", from the ways mail programs write one; none when the words give none. */
export function dateOf(s: string | undefined): string | undefined {
  if (!s) return undefined;
  const a = /\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})\b/.exec(s);
  const b = /\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/.exec(s);
  const c = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(s);
  const pick = a && MONTHS.includes(a[2]!.toLowerCase()) ? [a[1], a[2], a[3]]
    : b && MONTHS.includes(b[1]!.toLowerCase()) ? [b[2], b[1], b[3]]
      : c && Number(c[2]) >= 1 && Number(c[2]) <= 12 ? [String(Number(c[3])), MONTHS[Number(c[2]) - 1], c[1]] : null;
  if (!pick) return undefined;
  const mon = pick[1]!.toLowerCase();
  return `${Number(pick[0])} ${mon[0]!.toUpperCase()}${mon.slice(1)} ${pick[2]}`;
}

const ATTRIBUTION = /^\s*(?:On\s.{4,300}?wrote:|Le\s.{4,300}?a écrit\s?:|Am\s.{4,300}?schrieb.{0,80}:)\s*$/i;
const SEPARATOR = /^\s*(?:-{2,}\s*(?:Original Message|Forwarded message|Message d'origine|Ursprüngliche Nachricht)\s*-{2,}|_{20,})\s*$/i;
const HEADER_LINE = /^\s*\*?(From|Sent|Date|To|Cc|Subject|De|Envoyé|À|Objet|Von|Gesendet|An|Betreff)\s*:\*?\s*(.*)$/i;

/**
 * Splits a message's text into the thread it holds, newest first: the reply itself, then each message it quotes. A quote
 * is either lines starting with ">" after an "On … wrote:" line, or everything after an "Original Message" or
 * "Forwarded message" line, or after a "From: … / Sent: …" block. A signature ("-- " on its own line) ends a message.
 */
export function splitThread(text: string, top: { name?: string; date?: string }, limit = READ_LIMITS.threadMessages): { messages: Message[]; cut: boolean } {
  const out: Message[] = [];
  type Rest = { text: string; who: { name?: string; date?: string } };
  let rest: Rest | null = { text, who: top };
  // Each earlier message is read from what is left of the text, so a chain quoted thousands deep would read the file
  // thousands of times: the work is counted, and past the limit the older messages are not read (said by `threadCut`).
  let work = 0;
  while (rest && out.length < limit && (work += rest.text.length) <= READ_LIMITS.threadWork) {
    const lines: string[] = rest.text.replace(/\r\n?/g, '\n').split('\n');
    const own: string[] = [];
    let next: Rest | null = null;
    // From each line on, whether every line left is quoted or blank; and from each line, the next line that quotes or
    // names a quoted message. Worked out once from the end, so no line is searched from again (a hostile file of
    // alternating lines would otherwise be read once per line).
    const quotedToEnd: boolean[] = new Array(lines.length + 1).fill(true);
    const nextQuote: number[] = new Array(lines.length + 1).fill(-1);
    const quotedAfter: boolean[] = new Array(lines.length + 1).fill(false);
    for (let k = lines.length - 1; k >= 0; k--) {
      const l = lines[k]!;
      quotedAfter[k] = quotedAfter[k + 1]! || /^\s*>/.test(l);
      quotedToEnd[k] = quotedToEnd[k + 1]! && (/^\s*>/.test(l) || !l.trim());
      nextQuote[k] = /^\s*>/.test(l) || ATTRIBUTION.test(l) || SEPARATOR.test(l) ? k : nextQuote[k + 1]!;
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (line === '-- ' || line === '--') {
        // A signature: skip it, up to what is quoted after it, if anything.
        const j = nextQuote[i + 1]!;
        if (j < 0) break;
        i = j - 1;
        continue;
      }
      // "On …, Name <address> wrote:" (it may wrap onto a second line), then the quoted lines.
      const two = `${line} ${lines[i + 1] ?? ''}`;
      const attribution = ATTRIBUTION.test(line) ? line : !/^\s*>/.test(line) && ATTRIBUTION.test(two) && /wrote:|a écrit|schrieb/i.test(lines[i + 1] ?? '') ? two : null;
      const after = i + (attribution === line ? 1 : 2);
      if (attribution && quotedAfter[after]) {
        const quoted = lines.slice(i + (attribution === line ? 1 : 2)).filter(l => /^\s*>/.test(l) || !l.trim()).map(l => l.replace(/^\s*> ?/, ''));
        const who = attribution.replace(/^\s*(On|Le|Am)\s/i, '').replace(/\s*(wrote|a écrit|schrieb).*$/i, '');
        const at = who.lastIndexOf(',');
        next = { text: quoted.join('\n'), who: { date: dateOf(who), name: nameOf(at >= 0 ? who.slice(at + 1) : undefined) } };
        break;
      }
      // An "Original Message" or "Forwarded message" line, or a header block of a quoted message.
      const block = SEPARATOR.test(line) ? i + 1 : /^\s*\*?(From|De|Von)\s*:/i.test(line) && lines.slice(i + 1, i + 6).some(l => /^\s*\*?(Sent|Date|Envoyé|Gesendet|Datum)\s*:/i.test(l)) ? i : -1;
      if (block >= 0) {
        let k = block;
        while (k < lines.length && !lines[k]!.trim()) k++;
        const who: { name?: string; date?: string } = {};
        while (k < lines.length && HEADER_LINE.test(lines[k]!)) {
          const [, key, value] = HEADER_LINE.exec(lines[k]!)!;
          if (/^(from|de|von)$/i.test(key!)) who.name = nameOf(value);
          if (/^(sent|date|envoyé|gesendet)$/i.test(key!)) who.date = dateOf(value);
          k++;
        }
        next = { text: lines.slice(k).join('\n'), who };
        break;
      }
      // A quoted block with no line naming who wrote it: still the earlier message.
      if (/^\s*>/.test(line) && quotedToEnd[i]) {
        next = { text: lines.slice(i).map(l => l.replace(/^\s*> ?/, '')).join('\n'), who: {} };
        break;
      }
      own.push(line);
    }
    out.push({ ...rest.who, text: own.join('\n').trim() });
    rest = next;
  }
  return { messages: out.filter(m => m.text), cut: rest !== null && rest.text.trim() !== '' };
}

/** A label never carries an address, even when a subject or a name holds one. */
const noAddress = (s: string) => s.replace(ADDRESS, '').replace(/\s{2,}/g, ' ').replace(/\(\s*\)/g, '').trim();

export function parseEml(bytes: Uint8Array, sourceId: string): EmlResult {
  if (bytes.includes(0)) return { ok: false, status: 'unsupported', message: READER_WORDS.notAnEmail };
  // A mailbox's "From sender date" line, which some programs write first, is not a header.
  const all = latin1(bytes);
  const mbox = /^From [^\r\n]*\r?\n/.exec(all.slice(0, 1000));
  const top = splitPart(mbox ? all.slice(mbox[0].length) : all);
  if (top && top.headers.size === 1 && top.headers.get('content-type') === 'text/plain' && !mbox) return { ok: false, status: 'unsupported', message: READER_WORDS.notAnEmail };
  // An email has a sender, a date or a subject, and nothing before its headers.
  if (!top || !['from', 'date', 'subject', 'message-id'].some(h => top.headers.has(h))) return { ok: false, status: 'unsupported', message: READER_WORDS.notAnEmail };
  const found: Found = { text: null, html: null, attachments: [], encrypted: false };
  try { walk(top, found, 0, { parts: 0 }); } catch (e) {
    if (e instanceof TooDeep) return { ok: false, status: 'unsupported', message: READER_WORDS.emailTooDeep };
    return { ok: false, status: 'error', message: READER_WORDS.notWhole('an email') };
  }
  if (found.encrypted && found.text === null && found.html === null) return { ok: false, status: 'unsupported', message: READER_WORDS.encryptedEmail };
  const warnings: string[] = [];
  const body = found.text ?? (found.html !== null ? htmlToText(found.html) : '');
  if (found.text === null && found.html !== null) warnings.push(READER_WORDS.htmlOnly);
  const subject = noAddress(decodeWords(top.headers.get('subject') ?? '').trim());
  const thread = splitThread(body, { name: nameOf(top.headers.get('from')), date: dateOf(top.headers.get('date')) });
  const messages = thread.messages.reverse();
  const b = new SegmentBuilder(sourceId);
  const label = (i: number, m: Message): SourceLocator => {
    const l: SourceLocator = { heading: noAddress(`Message ${i + 1} of ${messages.length}${m.date ? `, ${m.date}` : ''}`) };
    if (m.name) l.speaker = noAddress(m.name);
    return l;
  };
  if (subject) b.add('heading', subject, { heading: `Subject${messages.length > 1 ? `, message ${messages.length} of ${messages.length}` : ''}` }, 1);
  messages.forEach((m, i) => {
    for (const para of m.text.split(/\n\s*\n/)) b.add('paragraph', para, label(i, m));
  });
  if (messages.length > 1) warnings.unshift(READER_WORDS.thread(messages.length));
  if (thread.cut) warnings.push(READER_WORDS.threadCut(messages.length));
  if (found.attachments.length) warnings.push(READER_WORDS.attachments(found.attachments.map(noAddress)));
  if (found.encrypted) warnings.push(READER_WORDS.encryptedPart);
  if (!b.segments.some(s => s.kind === 'paragraph')) return { ok: false, status: 'empty', message: READER_WORDS.noEmailText };
  return { ok: true, segments: b.segments, warnings };
}
