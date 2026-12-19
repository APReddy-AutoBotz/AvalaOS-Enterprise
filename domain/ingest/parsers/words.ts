// What a person reads on the Sources stage about a file: what was read, and what was left out and why. One place for
// every reader's lines, so each says what the file does not let Avala OS read, and none guesses (round 2 of 11 to 12
// December 2026, second chat, block 1). A line names a count or a place, never the file's own words.

/** 1, 2 and 3. */
const list = (xs: number[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const n = (count: number, one: string, many: string) => `${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`;

export const READER_WORDS = {
  // Any Office file that is not one inside (no ZIP at all). The same words as a damaged file's line (`LIMIT_WORDS.damaged`).
  notWhole: (kind: string) => `This file is damaged or cut short, so it could not be read as ${kind}. If it opens normally, save it again and add the new copy.`,
  // Word
  trackedChanges: 'This document has tracked changes that are not accepted yet. It was read as if they were accepted: inserted and moved text is read, deleted text is not.',
  comments: (count: number) => `${n(count, 'comment', 'comments')} in the margin ${count === 1 ? 'was' : 'were'} not read.`,
  notes: (count: number) => `${n(count, 'footnote or endnote', 'footnotes and endnotes')} ${count === 1 ? 'was' : 'were'} not read.`,
  headersFooters: 'The page headers and footers were not read.',
  pictures: (count: number) => `${n(count, 'picture', 'pictures')} in the document ${count === 1 ? 'was' : 'were'} not read: what ${count === 1 ? 'it shows is' : 'they show is'} not in this source.`,
  looksLikeTranscript: 'This looks like a meeting transcript, with a name and a time above each turn. It was read as a Word document.',
  readAsTranscript: (turns: number) => `Read as a meeting transcript, as asked: ${n(turns, 'turn', 'turns')}, each with its speaker and time.`,
  notATranscriptNow: 'This file does not have the shape of a meeting transcript, so it was not read as one.',
  noWordReading: 'The reading of this file as a Word document could not be found, so it cannot be read as one again. Add the file again instead.',
  onlyPictures: 'This Word document holds pictures but no text, so nothing could be read (it may be a scan). Run OCR on it, or upload the original document.',
  // PowerPoint (kept open for the owner). Slides are named by their number, a place, never by their words.
  hiddenSlides: (slides: number[]) => `${slides.length === 1 ? `Slide ${slides[0]} is hidden` : `Slides ${list(slides)} are hidden`} in the presentation, so ${slides.length === 1 ? 'it was' : 'they were'} not read.`,
  slideCharts: (slides: number[]) => `The ${slides.length === 1 ? `chart or diagram on slide ${slides[0]} was` : `charts and diagrams on slides ${list(slides)} were`} not read: only their slide's text is in this source.`,
  noSlides: 'This presentation has no slides.',
  noSlideText: 'No text was found on the slides or in their notes.',
  // Email (.eml; kept open for the owner). A line names attachments by their file names, so the person can add each.
  notAnEmail: 'This file does not look like an email message, so it was not read. Save the email from your mail program as a .eml file and add that.',
  encryptedEmail: 'This email is encrypted, so it cannot be read. Save a copy that is not encrypted, if your organization allows it, and add that copy.',
  encryptedPart: 'Part of this email is encrypted, so that part was not read.',
  emailTooDeep: 'This email has far more parts, or parts inside parts, than a mail program writes, so it was not read. Save it again from your mail program and add the new copy.',
  threadCut: (read: number) => `Only the latest ${read.toLocaleString('en-GB')} ${read === 1 ? 'message' : 'messages'} of this thread ${read === 1 ? 'was' : 'were'} read; the earlier ones it quotes were not. Add an earlier email of the thread as its own source to read them.`,
  noEmailText: 'No text was found in the email.',
  outlookMsg: 'Outlook\'s own email files (.msg) are not read. Save the email as a .eml file instead, if your mail program can, and add that.',
  htmlOnly: 'This email has no plain-text version, so its formatted version was read as text: tables and pictures may read differently.',
  thread: (count: number) => `Read as a thread of ${count} messages, oldest first. Each passage says which message it is from, its date and the sender's name when the email gives them; email addresses are not kept with the passages.`,
  attachments: (names: string[]) => `${names.length === 1 ? 'The attachment' : `The ${names.length} attachments`} ${names.slice(0, 5).map(x => `"${x}"`).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''} ${names.length === 1 ? 'was' : 'were'} not read. Add ${names.length === 1 ? 'it' : 'each'} as ${names.length === 1 ? 'its' : 'their'} own source to read ${names.length === 1 ? 'it' : 'them'}.`,
  // Excel
  hiddenSheet: (name: string) => `Hidden sheet "${name}" was not read.`,
  hiddenRowsCols: (sheet: string, rows: number[], cols: string[]) => {
    const some = <T,>(xs: T[]) => (xs.length > 6 ? `${xs.slice(0, 6).join(', ')} and ${xs.length - 6} more` : xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : `${xs[0]}`);
    const what = [rows.length ? `${rows.length === 1 ? 'row' : 'rows'} ${some(rows)}` : '', cols.length ? `${cols.length === 1 ? 'column' : 'columns'} ${some(cols)}` : ''].filter(Boolean).join(' and ');
    return `Sheet "${sheet}": ${what} ${rows.length + cols.length === 1 ? 'is' : 'are'} hidden in Excel, so ${rows.length + cols.length === 1 ? 'it was' : 'they were'} not read.`;
  },
  tooManyRows: (sheet: string, rows: number, read: number) => `Sheet "${sheet}" has ${n(rows, 'row', 'rows')} with values; the first ${read.toLocaleString('en-GB')} were read and the other ${(rows - read).toLocaleString('en-GB')} were not.`,
  noSavedResult: (sheet: string, cells: string[]) => `Sheet "${sheet}": ${n(cells.length, 'cell holds a formula', 'cells hold formulas')} with no saved result (${cells.slice(0, 5).join(', ')}${cells.length > 5 ? ', …' : ''}), so ${cells.length === 1 ? 'it was' : 'they were'} not read. Open the file in Excel, save it and upload it again to read ${cells.length === 1 ? 'it' : 'them'}.`,
  errorCells: (sheet: string, cells: string[]) => `Sheet "${sheet}": ${n(cells.length, 'cell shows an error', 'cells show an error')} in Excel (${cells.slice(0, 5).join(', ')}${cells.length > 5 ? ', …' : ''}), so ${cells.length === 1 ? 'it was' : 'they were'} not read. Correct ${cells.length === 1 ? 'it' : 'them'} in Excel and upload the file again if ${cells.length === 1 ? 'it matters' : 'they matter'}.`,
  notADate: (sheet: string, cells: string[]) => `Sheet "${sheet}": ${n(cells.length, 'cell is', 'cells are')} formatted as a date or time but ${cells.length === 1 ? 'holds a number' : 'hold numbers'} Excel cannot show as one (${cells.slice(0, 5).join(', ')}${cells.length > 5 ? ', …' : ''}), so ${cells.length === 1 ? 'it was' : 'they were'} read as the stored ${cells.length === 1 ? 'number' : 'numbers'}.`,
  merged: (sheet: string, ranges: string[]) => `Sheet "${sheet}" has merged cells (${ranges.slice(0, 5).join(', ')}${ranges.length > 5 ? ', …' : ''}). A merged cell's value is read once, in the first row and column it covers.`,
  // PDF
  pageWithoutText: (pages: number[]) => `${pages.length === 1 ? `Page ${pages[0]} has` : `Pages ${listPages(pages)} have`} no text that can be selected, so nothing on ${pages.length === 1 ? 'it' : 'them'} was read. If ${pages.length === 1 ? 'it is a scan' : 'they are scans'}, run OCR on the file to read ${pages.length === 1 ? 'it' : 'them'}.`,
  twoColumns: (pages: number[]) => `${pages.length === 1 ? `Page ${pages[0]} is` : `Pages ${listPages(pages)} are`} set in two columns: each was read down the left column, then down the right.`,
  formFields: (filled: number, empty: number) => `This PDF is a form: ${n(filled, 'filled-in field was', 'filled-in fields were')} read as "name: value"${empty ? `, and ${n(empty, 'field is', 'fields are')} empty` : ''}.`,
  // Scanned pages read on this device (kept open for the owner, plan-scanned-pages-13-dec.md, choice B).
  readFromScan: (pages: number[], sure: number) => `${pages.length === 1 ? `Page ${pages[0]} was` : `Pages ${listPages(pages)} were`} read from ${pages.length === 1 ? 'a scan of the page' : 'scans of the pages'} on this device, nothing sent anywhere to read ${pages.length === 1 ? 'it' : 'them'} (${sure}% of the words recognised surely). Check what ${pages.length === 1 ? 'it says' : 'they say'} against the paper: text recognised from a picture can be wrong.`,
  scanPoor: (pages: number[]) => `${pages.length === 1 ? `Page ${pages[0]} was` : `Pages ${listPages(pages)} were`} not read: fewer than half of ${pages.length === 1 ? 'its' : 'their'} words could be recognised surely from the scan. Check ${pages.length === 1 ? 'it' : 'them'}, or type what ${pages.length === 1 ? 'it says' : 'they say'} in your own words.`,
  scanCut: (read: number, total: number) => `Only the first ${read.toLocaleString('en-GB')} of the ${total.toLocaleString('en-GB')} scanned pages were read from their scans; the others were not. Split the file into smaller files and add each to read them.`,
  scanFailed: 'The pages with no text that can be selected could not be read from their scans on this device, so nothing on them was read. Add the file again to try once more, or run OCR on it.',
  scanFailedWhole: 'This PDF looks scanned, and its pages could not be read from their scans on this device. Add it again to try once more, or run OCR on it and upload that.',
  scanTooPoor: 'This PDF looks scanned, and too little of it could be recognised surely to be read: fewer than half of each page\'s words. Run OCR on it, or upload the original document.',
  // Pictures inside Word and PowerPoint files, read on this device (kept open for the owner; domain/ingest/pictures.ts).
  pictureLabel: (n: number, sure: number) => `picture ${n}, read from a picture (${sure}% sure)`,
  picturesRead: (count: number, sure: number) => `${n(count, 'picture was', 'pictures were')} read on this device, nothing sent anywhere to read ${count === 1 ? 'it' : 'them'} (${sure}% of the words recognised surely). Each passage says which picture it came from: check what it says against the picture.`,
  picturesPoor: (count: number) => `${n(count, 'picture was', 'pictures were')} not read: fewer than half of ${count === 1 ? 'its' : 'their'} words could be recognised surely.`,
  picturesWordless: (count: number) => `${n(count, 'picture holds', 'pictures hold')} no words to read (a chart or a photo, say): what ${count === 1 ? 'it shows is' : 'they show is'} not in this source.`,
  picturesCut: (read: number, total: number) => `Only the first ${read.toLocaleString('en-GB')} of the ${total.toLocaleString('en-GB')} pictures to read were read; the others were not. Split the file to read them.`,
  picturesLeftOut: (count: number) => `${n(count, 'small picture, logo or decoration was', 'small pictures, logos or decorations were')} left out: a picture shown smaller than 4 by 2 cm, with fewer than 300 by 100 dots, or shown 3 or more times in the file, is not read.`,
  picturesShapes: (count: number) => `${n(count, 'picture drawn as shapes (.emf, .wmf or .svg) was', 'pictures drawn as shapes (.emf, .wmf or .svg) were')} not read.`,
  picturesFailed: 'The pictures in this file could not be read on this device, so nothing in them was read. Add the file again to try once more.',
  password: 'This PDF is protected with a password, so it cannot be read. Save a copy without the password and upload that.',
  // Transcripts
  noSpeaker: (count: number, of: number) => `${n(count, 'passage', 'passages')} of ${of.toLocaleString('en-GB')} ${count === 1 ? 'names' : 'name'} no speaker, so ${count === 1 ? 'it is' : 'they are'} read without one.`,
  timesBack: (from: string, to: string) => `The times go back from ${from} to ${to}: the file may join two recordings. Passages are kept in the file's order.`,
  together: (count: number) => `${n(count, 'line has', 'lines have')} two or more people speaking at once; each person's words are read as a passage of their own, at the same time.`,
} as const;

function listPages(pages: number[]): string {
  const shown = pages.slice(0, 6);
  const rest = pages.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
  return shown.length === 1 ? String(shown[0]) : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}
