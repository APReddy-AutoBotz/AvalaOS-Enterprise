// Plain text, Markdown and transcripts (WebVTT, SRT, and text exports with "[hh:mm:ss] Name: text").
// Awkward files (round 2 of 11 to 12 December 2026): a cue where two or more people speak at once (several voices,
// or lines that each begin with a dash) is read as one passage per person at the cue's time; "Speaker 2:" names a
// speaker as the file does; a text export with "[Name] hh:mm:ss" above each turn (as saved captions are) is read as a
// transcript; passages with no speaker and times that go back are named (`transcriptWarnings`).
import { leadingSection, SegmentBuilder, type IngestSegment } from '../segment.ts';
import type { SourceLocator } from '../../processModel/types.ts';
import { READER_WORDS } from './words.ts';

const lines = (text: string) => text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');

/** "00:04:34.120" or "04:34,120" -> "00:04:34". */
export function clock(t: string): string {
  const parts = t.trim().split(/[.,]/)[0].split(':');
  while (parts.length < 3) parts.unshift('00');
  return parts.map(p => p.padStart(2, '0')).join(':');
}

const TIMING = /^((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3})/;

/** "Name: text" at the start of a cue. Kept short so ordinary sentences with a colon are not mistaken for it. */
/** A speaker's name as transcripts write it: one to four words with capitals, or a label such as "Speaker 2". */
export const SPEAKER_NAME = String.raw`[\p{Lu}][\p{L}.'-]*(?: [\p{Lu}][\p{L}.'-]*){0,3}|(?:Unknown )?(?:Speaker|Guest|Participant|Caller|Attendee) \d{1,3}`;
const SPEAKER_PREFIX = new RegExp(`^(${SPEAKER_NAME}):\\s+([\\s\\S]+)$`, 'u');

/** What a reading of a transcript counted, for the lines a person sees. */
export interface CueNotes { together: number }

/** A cue's words as one passage per person: several voices, or lines that each begin with a dash. */
function perPerson(body: string, voiced: boolean): { speaker?: string; text: string }[] | null {
  if (voiced) {
    const voices = [...body.matchAll(/<v(?:\.[\w.]+)?\s+([^<>]+)>([\s\S]*?)(?=<v[\s.]|$)/g)];
    if (voices.length < 2) return null;
    return voices.map(v => ({ speaker: v[1].trim(), text: clean(v[2]) })).filter(v => v.text);
  }
  const lines = body.split('\n').map(l => l.trim()).filter(Boolean);
  // A dash marks a new voice only before words: "-5", "- 3.2" and "-$40" start with a minus sign, which stays.
  if (lines.length < 2 || !lines.every(l => VOICE_DASH.test(l))) return null;
  return lines.map(l => splitSpeaker(l.replace(/^-\s?/, ''))).filter(v => v.text);
}

/** A line that starts with a dash marking a new voice: a dash, at most one space, then not a digit or a sign of money. */
export const VOICE_DASH = /^-\s?[^\s\d.,$€£₹¥+-]/u;

const clean = (s: string) => s.replace(/<[^<>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n/g, ' ').trim();

function splitSpeaker(text: string): { speaker?: string; text: string } {
  const m = SPEAKER_PREFIX.exec(text);
  return m ? { speaker: m[1], text: m[2] } : { text };
}

export function parseVtt(text: string, sourceId: string, notes?: CueNotes): IngestSegment[] {
  const b = new SegmentBuilder(sourceId);
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  for (const block of blocks) {
    const ls = block.split('\n').filter(l => l.trim() !== '');
    const t = ls.findIndex(l => TIMING.test(l));
    if (t < 0) continue; // header, NOTE, STYLE and REGION blocks
    const start = clock(TIMING.exec(ls[t])![1]);
    let body = ls.slice(t + 1).join('\n');
    const voiced = /<v[\s.]/.test(body);
    const people = perPerson(voiced ? body : body.replace(/<[^<>]+>/g, ''), voiced);
    if (people) {
      if (notes) notes.together++;
      for (const said of people) b.add('cue', said.text, said.speaker ? { timestamp: start, speaker: said.speaker } : { timestamp: start });
      continue;
    }
    let speaker: string | undefined;
    const voice = /<v(?:\.[\w.]+)?\s+([^<>]+)>/.exec(body);
    if (voice) speaker = voice[1].trim();
    body = body.replace(/<[^<>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n/g, ' ');
    if (!speaker) ({ speaker, text: body } = splitSpeaker(body));
    const locator: SourceLocator = { timestamp: start };
    if (speaker) locator.speaker = speaker;
    b.add('cue', body, locator);
  }
  return b.segments;
}

export function parseSrt(text: string, sourceId: string, notes?: CueNotes): IngestSegment[] {
  const b = new SegmentBuilder(sourceId);
  for (const block of text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const ls = block.split('\n').filter(l => l.trim() !== '');
    const t = ls.findIndex(l => TIMING.test(l));
    if (t < 0) continue;
    const start = clock(TIMING.exec(ls[t])![1]);
    const people = perPerson(ls.slice(t + 1).map(l => l.replace(/<[^<>]+>/g, '')).join('\n'), false);
    if (people) {
      if (notes) notes.together++;
      for (const said of people) b.add('cue', said.text, said.speaker ? { timestamp: start, speaker: said.speaker } : { timestamp: start });
      continue;
    }
    const body = ls.slice(t + 1).join(' ').replace(/<[^<>]+>/g, '');
    const { speaker, text: said } = splitSpeaker(body);
    const locator: SourceLocator = { timestamp: start };
    if (speaker) locator.speaker = speaker;
    b.add('cue', said, locator);
  }
  return b.segments;
}

const STAMPED = /^\[?((?:\d{1,2}:)?\d{1,2}:\d{2})\]?\s+(.+)$/;
/** "[Asha Rao] 00:00:01" on a line of its own, the words on the lines below (as saved captions are written). */
const NAMED_TURN = /^\[([^\]\n]{1,60})\]\s+((?:\d{1,2}:)?\d{1,2}:\d{2})$/;

/** True when at least three lines look like "[00:01:02] Name: text" or "[Name] 00:01:02". */
export function looksLikeTranscript(text: string): boolean {
  return lines(text).filter(l => (STAMPED.test(l.trim()) && SPEAKER_PREFIX.test(STAMPED.exec(l.trim())![2])) || NAMED_TURN.test(l.trim())).length >= 3;
}

/** A text export of a meeting. Lines before the first stamped line (title, attendees) are kept as paragraphs. */
export function parseTranscriptText(text: string, sourceId: string): IngestSegment[] {
  const b = new SegmentBuilder(sourceId);
  let cue: { text: string; locator: SourceLocator } | null = null;
  const flush = () => { if (cue) b.add('cue', cue.text, cue.locator); cue = null; };
  lines(text).forEach((raw, i) => {
    const line = raw.trim();
    const turn = NAMED_TURN.exec(line);
    if (turn) {
      flush();
      cue = { text: '', locator: { timestamp: clock(turn[2]), speaker: turn[1].trim(), lineStart: i + 1 } };
      return;
    }
    const m = STAMPED.exec(line);
    if (m) {
      flush();
      const { speaker, text: said } = splitSpeaker(m[2]);
      const locator: SourceLocator = { timestamp: clock(m[1]), lineStart: i + 1 };
      if (speaker) locator.speaker = speaker;
      cue = { text: said, locator };
    } else if (!line) {
      flush();
    } else if (cue) {
      const c = cue as { text: string };
      c.text = c.text ? `${c.text}\n${line}` : line;
    } else {
      b.add('paragraph', line, { lineStart: i + 1, lineEnd: i + 1 });
    }
  });
  flush();
  return b.segments;
}

/** What a person is told about a transcript's passages: those that name no speaker, times that go back, people speaking at once. */
export function transcriptWarnings(segments: IngestSegment[], notes?: CueNotes): string[] {
  const cues = segments.filter(s => s.kind === 'cue');
  const out: string[] = [];
  const unnamed = cues.filter(s => !s.locator.speaker).length;
  if (cues.length && unnamed) out.push(READER_WORDS.noSpeaker(unnamed, cues.length));
  const seconds = (t: string) => t.split(':').reduce((n, p) => n * 60 + Number(p), 0);
  for (let i = 1; i < cues.length; i++) {
    const a = cues[i - 1].locator.timestamp, z = cues[i].locator.timestamp;
    if (a && z && seconds(z) < seconds(a)) { out.push(READER_WORDS.timesBack(a, z)); break; }
  }
  if (notes?.together) out.push(READER_WORDS.together(notes.together));
  return out;
}

/**
 * Notes with one person speaking per line ("Tomas: Approval is needed above 300 EUR now."), the lines not blank between
 * them: each such line starts a passage of its own, so a quote's place is its own line (walk of the twenty-fourth
 * release, 19 December 2026, finding 5: every quote from such notes said the paragraph's first line). Only when two or
 * more lines of the paragraph begin with a name and a colon, so a lone "Note: …" in prose stays in its paragraph. A line
 * that does not begin with a name stays with the line before it. The words are kept as written, name included.
 */
export function speakerTurns(para: { text: string[]; start: number; end: number }): { text: string[]; start: number; end: number }[] {
  const turns = para.text.map(l => SPEAKER_PREFIX.test(l));
  if (turns.filter(Boolean).length < 2) return [para];
  const out: { text: string[]; start: number; end: number }[] = [];
  para.text.forEach((line, i) => {
    const n = para.start + i;
    const last = out[out.length - 1];
    if (turns[i] || !last) out.push({ text: [line], start: n, end: n });
    else { last.text.push(line); last.end = n; }
  });
  return out;
}

/** Plain text and Markdown: headings, list items and paragraphs, with line numbers and sections. */
export function parsePlainText(text: string, sourceId: string, markdown: boolean): IngestSegment[] {
  const b = new SegmentBuilder(sourceId);
  let section: string | undefined;
  let heading: string | undefined;
  let para: { text: string[]; start: number; end: number } | null = null;
  const loc = (start: number, end: number): SourceLocator => {
    const l: SourceLocator = { lineStart: start, lineEnd: end };
    if (section) l.section = section;
    if (heading) l.heading = heading;
    return l;
  };
  const flush = () => {
    if (!para) return;
    for (const part of markdown ? [para] : speakerTurns(para)) {
      const t = part.text.join(markdown ? ' ' : '\n');
      const s = leadingSection(t);
      if (s) section = s;
      b.add('paragraph', t, loc(part.start, part.end));
    }
    para = null;
  };
  let fenced = false;
  lines(text).forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trimEnd();
    if (markdown && /^\s*(```|~~~)/.test(line)) { flush(); fenced = !fenced; return; }
    if (markdown && fenced) { para ??= { text: [], start: n, end: n }; para.text.push(line); para.end = n; return; }
    if (!line.trim()) { flush(); return; }
    const h = markdown ? /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line) : null;
    if (h) {
      flush();
      heading = h[2];
      section = leadingSection(h[2]) ?? section;
      b.add('heading', h[2], loc(n, n), h[1].length);
      return;
    }
    const li = /^(\s*)([-*+•]|\d{1,3}[.)]|[a-z][.)])\s+(.*)$/.exec(line);
    if (li && (markdown || /^[-*•]|\d/.test(li[2]))) {
      flush();
      const numbered = /\d/.test(li[2]);
      const itemText = numbered ? `${li[2]} ${li[3]}` : li[3];
      const s = leadingSection(itemText);
      if (s && s.includes('.')) section = s;
      b.add('list_item', itemText, loc(n, n), Math.floor(li[1].replace(/\t/g, '  ').length / 2));
      return;
    }
    para ??= { text: [], start: n, end: n };
    para.text.push(line.trim());
    para.end = n;
  });
  flush();
  return b.segments;
}
