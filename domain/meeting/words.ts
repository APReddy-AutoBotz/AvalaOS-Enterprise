// Every line the call's screens say (package C, plan `claude/package-c-plan-26-nov.md`, sections 4 and 5, revision
// 2). Working drafts: the owner's final word on them comes on the preview, before the screens merge. The rules in
// this folder build their lines from these, so a word is changed in one place.
import { WHOLE_PROCESS_LINE } from '../questions/wholeProcess.ts';
import { OWNER_LABEL, type QOwner } from '../questions/triage.ts';

/** A call's time on the clock of the analyst's device ("14:09"); `timeZone` only in tests. */
export const clock = (iso: string, timeZone?: string): string =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(timeZone ? { timeZone } : {}) });

/** A call's day as the product writes it ("26 November 2026"). */
export const day = (iso: string, timeZone?: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', ...(timeZone ? { timeZone } : {}) });

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Where the answers a call's review lists come from. */
export type AnswersFrom = 'notes' | 'transcript' | 'both';
const FROM_WORDS: Record<AnswersFrom, { heading: string; line: string }> = {
  notes: { heading: 'Your notes', line: 'the notes give' },
  transcript: { heading: 'The meeting\'s transcript', line: 'the transcript gives' },
  both: { heading: 'Your notes and the meeting\'s transcript', line: 'they give' },
};

export const CALL_WORDS = {
  // Where it starts (section 3)
  prepare: 'Prepare a call',
  prepareLine: 'A briefing for a requirements call: what is open, in what order, and who on the call can answer it.',
  /** C4a: the line under "Prepare a call" in Discovery's "Where discovery stands". */
  prepareFromDiscovery: 'Ask the people who know in a call: the questions only they can answer are put in order for you.',
  blockedWindow: 'Opened here because the browser blocked a new window.',
  viewerLine: 'Someone who can edit this process can run the call panel.',

  // The briefing (section 4.1)
  briefingHeading: (process: string) => `Prepare a call about ${process}`,
  briefingLine: 'Avala OS puts the open questions in order from the record. Nothing is sent to the AI and nothing is saved.',
  who: 'Who will be on the call?',
  nameOptional: 'Name (optional)',
  /**
   * Where a name goes (owner, 6 December 2026): a person picked under "Who said it" is sent with that note when it is
   * read and saved with it (`saidOf` in panel.ts, the source's locator in review.ts).
   */
  namesStay: 'Names stay on this device, unless you leave a question with someone at the end of the call or pick a person under "Who said it": that name is sent with the note when it is read, and saved with it.',
  howLong: 'How long is the call?',
  forThisCall: (k: number) => `For this call (${k})`,
  ifTime: (m: number) => `If there is time (${m})`,
  addOwn: 'Add a question of your own',
  ownLine: 'Your own questions join the record only if you keep them at the end of the call.',
  ownHeading: 'Your own question',
  ownGap: 'Your own question for this call.',
  elsewhere: 'Not for this call: ask someone else',
  openFiles: 'Open the question files',
  start: 'Start the call panel',
  /** Readiness plan 2.2 (owner, 6 December 2026): what to say at the start, where the notes will be read. */
  tellThem: 'At the start of the call, tell the people on it that your notes are read by an AI service to suggest questions.',
  /** Readiness plan 6.2: a provider no call replay has run on yet. */
  notMeasured: (provider: string) => `Calls have not been measured with ${provider} yet, so the panel may suggest questions less well. Your notes are kept and read as usual.`,
  /** A briefing button's name for a screen reader, with its question (readiness plan 7.3). */
  itemAction: (action: string, question: string) => `${action}: ${question}`,
  /** Only where the store has no AI, which is only the demo (guide note 8, 1 December 2026); the month's allowance has `allowanceUsed`. */
  noAiDemo: 'The demo does not read your notes: that needs the AI, which the demo does not call. The panel still keeps your notes and follows this order.',
  copyAgenda: 'Copy the agenda',
  copied: (k: number) => `Copied: ${plural(k, 'question')}, ready to paste into the invitation.`,
  print: 'Print',
  whyItMatters: (why: string) => `Why it matters: ${why}`,
  whoCanAnswer: (kind: QOwner, name?: string) => `Who can answer: ${name ? `${name}, ${OWNER_LABEL[kind]}` : OWNER_LABEL[kind]}`,
  leftWithAttendee: (name: string) => `Left with ${name}, who is on this call`,

  // Where the process stands
  standingCounts: (steps: number, roles: number, apps: number, sources: number) =>
    `${plural(steps, 'step')}, ${plural(roles, 'role')} and ${plural(apps, 'application')}, from ${plural(sources, 'source')}.`,
  noSteps: 'No steps yet: the call starts with the shape of the process.',
  assessed: (verdict: string) => `Assessed: ${verdict}.`,
  asIs: 'Documented as it is: no assessment.',
  decided: (approach: string) => `How it will be built is decided: ${approach}.`,
  waitingFromDiscovery: (k: number) => `${plural(k, 'answer')} from Discovery ${k === 1 ? 'is' : 'are'} waiting for the draft.`,

  // The panel (section 4.2)
  panelHeading: (process: string) => `Call about ${process}`,
  started: (time: string, minutes: number) => `Started ${time} · ${plural(minutes, 'minute')}`,
  privateLine: 'Private to you. In the meeting, share another window, not this one. Nothing is saved until you end the call and confirm.',
  gotIt: 'Got it',
  askNext: (heading: string) => `Ask next · ${heading}`,
  /** C3 (owner, 28 November 2026): a question suggested only to confirm an answer the notes give by inference. */
  toConfirm: 'To confirm',
  toConfirmLine: (value: string, quote: string, time: string) => `Your notes suggest "${value}", but do not say it outright: "${quote}" · your note at ${time}.`,
  toConfirmAsk: 'Ask to confirm it.',
  fromNote: (time: string, excerpt: string) => `From your note at ${time}: '${excerpt}'`,
  fromRecord: (excerpt: string, title?: string) => `From the record: '${excerpt}'${title ? ` (${title})` : ''}`,
  missing: (gap: string) => `Missing: ${gap.replace(/^Missing:\s*/, '')}`,
  disagree: (a: string, b: string) => `The sources disagree: '${a}' · '${b}'`,
  asked: 'Asked',
  skip: 'Skip',
  someoneElse: 'Someone else knows',
  whoKnows: 'Who knows?',
  leaveWithThem: 'Leave it with them',
  leftAtEnd: (name: string) => `Left with ${name} when you confirm at the end.`,
  nothingLeft: 'Nothing left on the list for the people on this call. Keep taking notes, or end the call.',
  notePlaceholder: 'What was said. Press Enter to add it.',
  whoSaid: 'Who said it:',
  me: 'Me',
  listening: (s: number, max: number) => `Listening ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} of ${Math.floor(max / 60)}:${String(max % 60).padStart(2, '0')}. Press the square to stop.`,
  beforeRecording: 'Mute yourself in the meeting before you speak a note: the meeting hears your microphone. Record other people only with their agreement. Avala OS keeps the text you add, not the recording.',
  spoken: '(spoken)',
  reading: 'Reading your last notes…',
  readAt: (time: string) => `Read at ${time}.`,
  readFailed: 'Your last notes could not be read. They are kept, and Avala OS tries again with your next note.',
  /** A reading failed because the AI is unavailable (domain/meeting/readFailures.ts): added to words that do not already say the work is kept. */
  notesKeptList: 'Your notes are kept, and you can carry on from the list.',
  /** Under "Ask next" while the AI is unavailable: the usual words are on the status line, so this says only what the panel does. */
  readDownList: 'The AI cannot read your notes for now, so the next question follows the list. Your notes are kept for the end of the call.',
  /** Two or more readings in a row failed (readiness plan 1.1, owner, 6 December 2026): when the last good one was. */
  readFailedRow: (n: number, lastGood: string | null) => lastGood
    ? `${n} readings in a row have failed; the last one that worked was at ${lastGood}. Your notes are kept, and you can carry on from the list.`
    : `${n} readings in a row have failed, and none has worked yet on this call. Your notes are kept, and you can carry on from the list.`,
  /** Measure 1's fix (F2): no question has been read against every note yet; a reading starts at once. */
  checking: 'Checking your notes for the next question.',
  readNow: 'Read now',
  foundHeading: (n: number) => `Found in your notes (${n})`,
  mayAnswer: (q: string) => `May answer: ${q}`,
  wouldRecord: (v: string) => `This would record: ${v}`,
  /** Revision 2: an answer stated in the notes; "You said it" was wrong for a note of what someone else said. */
  stated: 'Stated in your notes',
  inferred: 'Inferred: check it',
  quoteAt: (excerpt: string, time: string) => `'${excerpt}' · your note at ${time}`,
  noteAt: (time: string) => `Your note at ${time}`,
  notRight: 'Not right',
  raisedHeading: (n: number) => `Raised from your notes (${n})`,
  askItNow: 'Ask it now',
  holding: 'Waiting a minute: your notes may answer it.',
  askedHeading: (n: number) => `Asked (${n})`,
  answeredInNotes: 'Answered in your notes',
  noAnswerYet: 'No answer found yet',
  aiUsed: (used: number, cap: number) => `AI used on this call: ${used.toLocaleString('en-GB')} of ${cap.toLocaleString('en-GB')} tokens.`,
  capReached: 'This call has used its share of AI for reading during the call. The order still works, and your notes are read once when you end the call.',
  /** `month`: the month the allowance starts again in (`nextMonthName`). */
  // The workspace keeps notes away from the AI (domain/ai/keepFromAi.ts; night of 11 to 12 December 2026, block 1).
  /** The briefing, before the call starts, in place of the line about telling people the notes are read. */
  keptBriefing: 'This workspace keeps notes away from the AI, so nothing you type during the call is sent to it. The questions follow this list\'s order; your notes are typed by you and kept with the process when you save.',
  /** The panel's line under "Ask next": said once, not as a failure. */
  keptPanel: 'This workspace keeps notes away from the AI, so the questions follow the list\'s order. Your notes are kept.',
  /** The review: the notes were not read at the end either. */
  reviewKept: 'Your notes were not read: this workspace keeps notes away from the AI. Below is what was asked and what was left with someone; Save keeps your notes with the process.',
  reviewKeptNothing: 'Nothing to tick: this workspace keeps notes away from the AI, so your notes were not read. Save keeps your notes with the process.',
  askedInCallHeading: (n: number) => `Asked in the call (${n})`,
  askedHelp: 'What was said about these is in your notes, which Save keeps with the process. Nothing is recorded as an answer: record the answers in the process when you are ready.',
  allowanceUsed: (month: string) => `This workspace has used its AI allowance for the month, so Avala OS cannot read your notes until it starts again on 1 ${month}. Your notes are kept for the end of the call.`,
  notesFull: "This call's notes are full. End the call to keep them.",
  /** From 80% of the notes' room (readiness plan 5.1): what is left, characters and notes. */
  nearlyFull: (chars: number, notes: number) => `Your notes are nearly full: ${chars.toLocaleString('en-GB')} characters or ${plural(notes, 'note')} left. End the call before then to keep them all.`,
  cannotStore: 'This browser cannot keep your notes on this device. Download your notes before you close this tab.',
  otherTab: 'This call is open in another tab. Notes typed here are kept; Avala OS reads them in the other tab.',
  download: 'Download my notes',

  // An unfinished call (section 5, revision 2)
  unfinished: (when: string) => `A call from ${when} was not finished.`,
  unfinishedOld: (when: string, days: number) => `A call from ${when} was not finished, ${plural(days, 'day')} ago. Its notes are still on this device.`,
  continue: 'Continue',
  discard: 'Discard',
  rebuilt: 'This call is more than 7 days old. Avala OS built its list again from the process as it is now.',
  signOutAnyway: 'Sign out anyway',
  cancel: 'Cancel',

  // The end and the review (section 4.3)
  endCall: 'End the call',
  /** Round 2 of 11 to 12 December 2026: the analyst says the people have gone and the notes are being finished. */
  meetingOverButton: 'The meeting is over: I am finishing my notes',
  meetingOverLine: (time: string) => `The meeting ended at ${time}. Finish your notes, then end the call.`,
  endAsk: 'End the call? Avala OS reads all your notes once more against every open question, then shows what to keep.',
  /** An "Ask only" call has no notes to read (review chat's walk of the twenty-third release, 18 December 2026). */
  endAskOnly: 'End the call? Avala OS then lists what you asked. Add the meeting\'s transcript there to find the answers it gives.',
  endAndReview: 'End and review',
  backToCall: 'Back to the call',
  endReadingLimited: (n: number) => `Read against the ${n} questions that matter most. The rest can be answered from these notes in Closing the gaps.`,
  /** Readiness plan 5.4: past 60 questions, the rest read on the analyst's word, within the call's cap. */
  readRest: (n: number, tokens: number | null) => `Read the other ${n} ${n === 1 ? 'question' : 'questions'}${tokens ? `: about ${tokens.toLocaleString('en-GB')} tokens` : ''}`,
  readingRest: 'Reading your notes against the other questions…',
  restNoRoom: (n: number) => `The other ${n} ${n === 1 ? 'question' : 'questions'} cannot be read here: this call has used its share of AI. They stay open on the process.`,
  /** Readiness plan 1.5: someone else answered the question while this call ran; not ticked, so Save does not replace it. */
  answeredSince: (answer: string) => `Answered since this call started${answer ? `: "${answer.length > 160 ? `${answer.slice(0, 157)}…` : answer}"` : ''}. Not ticked, so Save keeps that answer; tick it to record this call's answer in its place.`,
  reviewHeading: 'What the call settled',
  reviewLine: 'Tick what to keep. Nothing is saved until you press Save.',
  /** The review lists nothing to tick (guide note 9, 1 December 2026): in the demo, and in a workspace. */
  reviewNothingDemo: 'Nothing to tick: the demo does not read your notes. Nothing is saved until you press Save.',
  reviewNothing: 'Nothing to tick: your notes did not answer or raise anything. Save keeps your notes with the process.',
  /** The end reading failed, or could not run (review chat's walk of preview 340, 9 December 2026): never "did not answer". */
  /** Nothing found in the questions read so far, past 60 with the rest not read yet (readiness plan 5.4). */
  reviewNothingYet: 'Nothing to tick in the questions read so far. Save keeps your notes with the process.',
  reviewNotRead: 'Nothing to tick: your notes could not be read at the end of the call. Save keeps your notes with the process, so they can be read later.',
  /** Part of the end reading failed, and something is listed: the list may miss what the notes not read answer. */
  reviewPartlyRead: 'Some of your notes could not be read at the end of the call, so this list may miss what they answer. Save keeps all your notes with the process, so they can be read later.',
  /** An owner or objective answer whose quote does not speak of the process (review chat, 1 December 2026). */
  wholeProcessLine: WHOLE_PROCESS_LINE,
  /** The end's noticing call failed (guide note 12). */
  endNoticeFailed: 'The last notes were not read for what you want to change or for new questions.',
  answersHeading: (n: number) => `Answers (${n})`,
  willRecord: (v: string) => `This will record: ${v}`,
  needsPeriod: 'Say the period this figure is for before you keep it.',
  /** Where the answers to pick come from: the notes, the meeting's transcript (an "Ask only" call), or both. */
  chooseHeading: (n: number, from: AnswersFrom = 'notes') => `${FROM_WORDS[from].heading} seem${from === 'transcript' ? 's' : ''} to answer these: pick the answer (${n})`,
  chooseLine: (from: AnswersFrom = 'notes') => `Pick the answer ${FROM_WORDS[from].line}. Nothing is picked for you, and nothing is kept until you pick.`,
  keepOpenHeading: (n: number) => `Questions to keep open (${n})`,
  askedNotAnswered: 'Asked in the call, not answered.',
  leftWithHeading: (n: number) => `Left with someone (${n})`,
  leftWithLine: (q: string, name: string) => `${q} · left with ${name}`,
  ownHeadingReview: (n: number) => `Your own questions (${n})`,
  shapeHeading: 'About the shape of the process',
  shapeLine: 'Your notes say things about the steps, people or applications that the draft does not hold yet. They come into the draft when the notes are read as a source, after you save.',
  /**
   * Preview walk, 28 November 2026: an answer to one of the assessment's inputs is written by the Inputs view's own
   * operation, which keeps no quote, so the line no longer says every answer quotes the notes.
   */
  notesKept: (title: string) => `Your notes are kept as a source, "${title}". An answer to an open question quotes the note it came from; a figure or another input of the assessment is recorded without a quote.`,
  /** C4a: what the notes say should change, in the review (owner, 28 November 2026: not ticked by default). */
  wantedHeading: (n: number) => `What you want to change (${n})`,
  wantedLine: 'What your notes say should change. Tick what to keep: it goes to "What you want to change" in The brief, where it can be made a requirement. It never becomes a step of the work done today.',
  heldBackLine: 'From what you want to change: not part of the work done today.',
  inputNoQuote: 'Recorded in the assessment\'s inputs, which keep no quote: this answer will not cite your note.',
  needsUnit: 'Say whether this time is in minutes or hours before you keep it.',
  save: 'Save',
  discardCall: 'Discard the call',
  discardAsk: 'Discard the call? Your notes and everything found in them are removed from this device. Nothing was saved.',
  notSaved: (message: string, key: string) => `Not saved: ${message.trim().replace(/\.?$/, '.')} Your notes are kept as source ${key}; nothing else changed. Try again.`,
  notSavedNothing: (message: string) => `Not saved: ${message.trim().replace(/\.?$/, '.')} Nothing changed, and your notes are still on this device. Try again.`,
  /** Preview walk, 28 November 2026: what Save recorded comes first, so an answer to an input never reads as nothing saved. */
  saved: (counts: { answers: number; kept: number; left: number; wanted?: number }, result: string) => {
    const parts = [
      counts.answers && plural(counts.answers, 'answer') + ' recorded',
      counts.kept && `${plural(counts.kept, 'question')} kept open`,
      counts.left && `${counts.left} left with someone`,
      counts.wanted && `${plural(counts.wanted, 'change')} you want kept`,
    ].filter(Boolean);
    return `Saved: ${parts.length ? parts.join(', ') : 'your notes are kept as a source'}. ${result}.`;
  },
  stillOpen: 'Still open, by who to ask:',
  sendFiles: 'Send questions to the people who know',
  readIntoDraft: 'Read the notes into the draft',
  /** The process was approved by someone else while the call ran (overnight plan of 13 December 2026, block 1). */
  approvedMeanwhile: 'This process was approved while the call ran. What the call saved is in the working draft, not in the approved version: approve again to make it part of the next one.',
  closeWindow: 'Close this window',

  // "Ask only", and the meeting's transcript afterwards (12 to 13 December 2026, block 1).
  modeHeading: 'During the call',
  modeNotes: 'Type notes as we talk',
  modeAskOnly: 'Ask only',
  askOnlyHelp: 'Ask only: one question at a time, in large type, with Asked, Skip and "Someone else knows". You type nothing, and nothing is read during the call. Afterwards, add the meeting\'s transcript and the questions are read against it.',
  askOnlyLine: 'Ask only: the questions follow the list\'s order. After the call, add the meeting\'s transcript to find the answers.',
  askOnlyProgress: (asked: number, left: number) => `${asked} asked · ${left} still to ask`,
  reviewAskOnly: 'You asked without typing notes. Add the meeting\'s transcript to find the answers in it. Save keeps what was asked and left with someone.',
  askedHelpAskOnly: 'Asked in the call, with no answer found yet. Nothing is recorded as an answer unless the meeting\'s transcript gives one.',
  savedNothing: 'Saved: nothing to record in the process.',
  transcriptHeading: 'The meeting\'s transcript',
  addTranscript: 'Add the meeting\'s transcript',
  transcriptHelp: 'A transcript file (.vtt, .srt, or .txt with times and speakers), or a Word file saved from Teams. The questions asked in the call, then the other open ones, are read against it, 30 at a time, and what it answers is listed here to tick. Save keeps it with the process\'s sources.',
  transcriptAdded: (title: string, passages: number) => `"${title}": ${passages} ${passages === 1 ? 'passage' : 'passages'}. Kept on this device until you save.`,
  transcriptReading: (n: number) => `Reading the transcript against ${n} ${n === 1 ? 'question' : 'questions'}…`,
  transcriptRead: (read: number, found: number) => `Read against ${read} ${read === 1 ? 'question' : 'questions'}: ${found} answered in it.`,
  transcriptReadOther: (n: number, tokens: number | null) => `Read the other ${n} ${n === 1 ? 'question' : 'questions'}${tokens ? ` (about ${tokens.toLocaleString('en-GB')} tokens)` : ''}`,
  transcriptNothing: 'Nothing to tick: the transcript did not answer the questions read. Save keeps the transcript and what was asked and left with someone.',
  transcriptNotReadNothing: 'Nothing to tick: the transcript was not read for answers. Save keeps it, and what was asked and left with someone.',
  transcriptKept: 'The transcript was not read for answers: this workspace keeps notes away from the AI. Save keeps it with the process\'s sources, where a reading of the sources reads it, as it reads every uploaded file.',
  transcriptNoAi: 'The demo does not read the transcript: that needs the AI, which the demo does not call. Save keeps it with the process\'s sources.',
  transcriptAllowance: (month: string) => `This workspace has used its AI allowance for the month, so the transcript cannot be read until it starts again on 1 ${month}. Save keeps it with the process's sources.`,
  transcriptNotRead: (why: string) => `The transcript was not read: ${why.trim().replace(/\.?$/, '.')} It stays on this device; try again.`,
  transcriptPartly: (read: number, total: number, why: string) => `Read against ${read} of ${total} questions; the other ${total - read} were not read. ${why.trim().replace(/\.?$/, '.')}`,
  transcriptRemove: 'Remove the transcript',
  transcriptKeptAs: (title: string) => `The transcript is kept as a source when you save, "${title}". An answer found in it quotes the passage it came from.`,
  /** History's lead for what a call answered from the meeting's transcript (block 3 of 12 December 2026's second pass). */
  historyTranscript: 'Answered from the meeting\'s transcript',
  quoteInTranscript: (excerpt: string, at: string) => `'${excerpt}' · the transcript${at ? ` at ${at}` : ''}`,
  transcriptNotOne: 'This file does not read as a meeting transcript: its lines carry no times or speakers. Add the transcript as Teams, Zoom or Meet save it: .vtt, .srt, .txt or Word.',
  transcriptWrongKind: 'Add a transcript file (.vtt, .srt or .txt) or a Word file saved from Teams.',
  transcriptTooLarge: 'This file is larger than 5 MB, more than a meeting\'s transcript holds. Add the transcript file itself.',
  transcriptTooLong: (chars: number) => `This transcript is too long to read at once: ${chars.toLocaleString('en-GB')} characters, where at most 300,000 can be read. Add the part of the meeting this call covers.`,
  notSavedTranscript: (message: string, key: string) => `Not saved: ${message.trim().replace(/\.?$/, '.')} The transcript is kept as source ${key}; nothing else changed. Try again.`,
  tellThemAskOnly: 'At the start of the call, tell the people on it that the meeting\'s transcript, once you add it after the call, is read by an AI service to find the answers.',
  savedTranscript: 'Saved: the meeting\'s transcript is kept as a source.',
  discardTranscriptAsk: 'Discard the transcript? It and the answers found in it are removed from this device. What the call saved stays as it is.',
  afterSaveHelp: 'Add the meeting\'s transcript to find the answers it gives. What this call saved stays as it is.',
  unfinishedAfterSave: (when: string) => `A transcript added after the call of ${when} is not saved yet.`,
} as const;

/** History's line for the call's one edit of the record. */
/**
 * History's line for a saved call (readiness plan 3.1 and 3.2, owner, 6 December 2026): the length planned and the
 * kinds of people on the call (`facts`), and the title its notes were kept under (`notes`). Kept in History's line
 * only, never in the notes' title, which repeats on every "From …" line and in the documents' source lists, and which a
 * reading's merge sends to the AI.
 */
export function callSummary(date: string, c: { answers: number; kept: number; left: number; wanted?: number }, about: { notes?: string; facts?: string; asked?: string; transcript?: string } = {}): string {
  return `Call of ${date}${about.facts ? ` (${about.facts})` : ''}: ${plural(c.answers, 'answer')}, ${plural(c.kept, 'question')} kept open, ${c.left} left with someone${c.wanted ? `, ${plural(c.wanted, 'change')} you want kept` : ''}${about.notes ? `. Notes kept as "${about.notes}"` : ''}${about.asked ? `. ${ASKED_WITHOUT_NOTES} "${about.asked}"` : ''}${about.transcript ? `. ${TRANSCRIPT_KEPT_AS} ${about.transcript}` : ''}`;
}
/**
 * An "Ask only" call keeps no notes, so History's line names the call itself (its title as a call's notes would be
 * titled, `callTitle`), and the meeting's transcript by its key when one was kept (third chat, block 3 of the review
 * of 12 December 2026's second pass: #460 found such a call missing from the evidence pack's "Calls").
 */
export const ASKED_WITHOUT_NOTES = 'Asked without notes:';
export const TRANSCRIPT_KEPT_AS = 'Transcript kept as';
/** The call's own title, for a call that kept no notes: who saved it, its day, its start and end. */
export function callTitle(by: string, when: { day: string; start: string; end: string }): string {
  return `Call${by ? ` by ${by}` : ''}, ${when.day}, ${when.start} to ${when.end}`;
}
/** `callTitle` read back, as `readCallNotesTitle` reads a notes title. */
export function readCallTitle(title: string): { by: string | null; day: string; start: string; end: string } | null {
  const m = /^Call(?: by (.+))?, (\d{1,2} [A-Za-z]+ \d{4}), (\d{2}:\d{2}) to (\d{2}:\d{2})$/.exec(title);
  return m ? { by: m[1] ?? null, day: m[2]!, start: m[3]!, end: m[4]! } : null;
}

/** What `callSummary` wrote, read back from History's line (the evidence pack's "Calls", readiness plan 3.3). */
export interface CallLine { date: string; facts: string | null; answers: number; kept: number; left: number; wanted: number; notes: string | null;
  /** A call that kept no notes: its own title (`callTitle`). */ asked?: string;
  /** The key the meeting's transcript was kept under. */ transcript?: string }

/**
 * Reads History's line for a call's Save back into what `callSummary` wrote. Since #323 the questions answered may
 * follow it (" · Answered from call notes: …"), so the notes' title is found inside the line, not at its end: it
 * runs to the first quote mark that is followed by " · " or ends the line. Null for any other line, and for a call's
 * line cut inside the title (History keeps 500 characters).
 */
export function readCallSummary(line: string): CallLine | null {
  // A quoted title runs to the first quote mark followed by what can follow it: the transcript's key, " · " or the end.
  const end = '(?=\\. Transcript kept as | · |$)';
  const m = new RegExp(`^Call of (.+?)(?: \\((.+)\\))?: (\\d+) answers?, (\\d+) questions? kept open, (\\d+) left with someone(?:, (\\d+) changes? you want kept)?(?:\\. Notes kept as "([\\s\\S]*?)"${end})?(?:\\. Asked without notes: "([\\s\\S]*?)"${end})?(?:\\. Transcript kept as (call-\\d+))?(?= · |$)`).exec(line);
  if (!m) return null;
  return { date: m[1]!, facts: m[2] ?? null, answers: Number(m[3]), kept: Number(m[4]), left: Number(m[5]), wanted: Number(m[6] ?? 0), notes: m[7] ?? null, ...(m[8] ? { asked: m[8] } : {}), ...(m[9] ? { transcript: m[9] } : {}) };
}

/**
 * What a call's notes source keeps about the call, in its `fileName` (a call's notes come from no file, so it was empty;
 * it is shown under the source on Sources and is never sent to the AI or a server function, `fileName.test.ts`): what
 * was planned and who took part (`callFacts`), and, when Save had nothing to record in the process, that it recorded
 * nothing. So a Save with nothing ticked writes no edit and the draft's edit number does not move, while the evidence
 * pack's "Calls" still says what was planned and who took part (review chat and owner's plan, 9 December 2026).
 */
export const NOTHING_RECORDED = 'nothing recorded in the process at Save';
export function callSourceFacts(facts: string, nothingRecorded: boolean): string {
  return `${facts}${nothingRecorded ? `; ${NOTHING_RECORDED}` : ''}`;
}
/** Reads `callSourceFacts` back; null for any other text (an uploaded file's name, or an older call's empty one). */
export function readCallSourceFacts(fileName: string | null | undefined): { facts: string; nothingRecorded: boolean } | null {
  const m = new RegExp(`^(\\d+ minutes planned(?:, with .+?)?)(; ${NOTHING_RECORDED})?$`).exec(fileName ?? '');
  return m ? { facts: m[1]!, nothingRecorded: Boolean(m[2]) } : null;
}

/** The notes' kind, the start of every call's notes title. */
export const CALL_NOTES_KIND = 'Call notes';

/** The call's notes title (review chat, 28 November 2026: a name, never an email address; none, and it names no one). */
export function callNotesTitle(by: string, when: { day: string; start: string; end: string }): string {
  return `${CALL_NOTES_KIND}${by ? ` by ${by}` : ''}, ${when.day}, ${when.start} to ${when.end}`;
}

/**
 * `callNotesTitle` read back: who saved the call, its day, and its start and end on the saver's clock. Read from the
 * right, since a name can hold a comma. Null for a title of any other kind.
 */
export function readCallNotesTitle(title: string): { by: string | null; day: string; start: string; end: string } | null {
  const m = new RegExp(`^${CALL_NOTES_KIND}(?: by (.+))?, (\\d{1,2} [A-Za-z]+ \\d{4}), (\\d{2}:\\d{2}) to (\\d{2}:\\d{2})$`).exec(title);
  return m ? { by: m[1] ?? null, day: m[2]!, start: m[3]!, end: m[4]! } : null;
}

/** Minutes from a call's start to its end on the same clock ("14:05" to "14:40": 35); past midnight, the next day. */
export function callMinutes(start: string, end: string): number {
  const at = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const d = at(end) - at(start);
  return d < 0 ? d + 24 * 60 : d;
}

/**
 * The call's own facts for History's line (readiness plan 3.1, owner, 6 December 2026): the length it was planned
 * for and the kinds of people on it, counted, never their names.
 */
export function callFacts(minutes: number, kinds: readonly QOwner[]): string {
  const counted = (Object.keys(OWNER_LABEL) as QOwner[]).map(k => ({ k, n: kinds.filter(x => x === k).length })).filter(x => x.n);
  const who = counted.map(x => (x.n > 1 ? `${OWNER_LABEL[x.k]} (${x.n})` : OWNER_LABEL[x.k]));
  const list = who.length <= 1 ? who.join('') : `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}`;
  return `${minutes} minutes planned${list ? `, with ${list}` : ''}`;
}

/** The name of the month after the one `now` falls in (UTC): when the month's AI allowance starts again. */
export const nextMonthName = (now: string): string =>
  new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() + 1, 1)).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
