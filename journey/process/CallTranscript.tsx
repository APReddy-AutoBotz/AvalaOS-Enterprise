// "Add the meeting's transcript" in the call's review and on a saved call (plan `claude/plan-12-to-13-dec.md`, third
// chat, block 1): the file is read here in the browser, kept with the call on this device until Save, and read against
// the questions (domain/meeting/transcript.ts); what it answers joins the review above. This screen only shows the
// transcript's state and passes on the file and the presses.
import React from 'react';
import type { CallTranscript } from '../../domain/meeting/kept.ts';
import { transcriptLines, TRANSCRIPT_ACCEPT } from '../../domain/meeting/transcript.ts';
import { CALL_WORDS as W } from '../../domain/meeting/words.ts';
import { Button, CARD, cx } from '../ui.tsx';

/** What the transcript's last press came to, in the words the screen shows. */
export type TranscriptStatus =
  | { kind: 'idle' } | { kind: 'reading'; questions: number } | { kind: 'read'; read: number; found: number }
  /** A line that says why it was not read, or not read whole: the workspace's choice, the demo, the allowance, a failure. */
  | { kind: 'line'; line: string; warn?: boolean }
  /** The file was not taken: its words. */
  | { kind: 'refused'; line: string };

export function CallTranscriptBox({ transcript, status, busy, onAdd, onRemove, other }: {
  transcript: CallTranscript | undefined; status: TranscriptStatus; busy: boolean;
  onAdd: (file: File) => void; onRemove: () => void;
  /** Questions not read against it yet, with about what reading them takes. */
  other: { left: number; tokens: number | null; onRead: () => void } | null;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  const passages = transcript ? transcriptLines(transcript).length : 0;
  return (
    <section className={cx(CARD, 'p-5')} data-testid="call-transcript">
      <h2 className="text-sm font-semibold text-slate-900">{W.transcriptHeading}</h2>
      {!transcript ? <>
        <p className="mt-1 text-xs text-slate-600">{W.transcriptHelp}</p>
        {/* Reached through the button below, so it is not a Tab stop of its own: an unseen stop with the button's name. */}
        <input ref={input} type="file" accept={TRANSCRIPT_ACCEPT} className="sr-only" tabIndex={-1} aria-label={W.addTranscript} data-testid="transcript-file"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onAdd(f); }} />
        <div className="mt-3"><Button variant="secondary" disabled={busy} onClick={() => input.current?.click()} className="min-h-11" data-testid="add-transcript">{W.addTranscript}</Button></div>
      </> : <>
        <p className="mt-1 text-sm text-slate-800" data-testid="transcript-added">{W.transcriptAdded(transcript.title, passages)}</p>
        <p className="mt-1 text-xs text-slate-600">{W.transcriptKeptAs(transcript.title)}</p>
      </>}
      {status.kind === 'reading' && <p className="mt-2 text-sm text-slate-700" role="status" data-testid="transcript-status">{W.transcriptReading(status.questions)}</p>}
      {status.kind === 'read' && <p className="mt-2 text-sm text-slate-700" role="status" data-testid="transcript-status">{W.transcriptRead(status.read, status.found)}</p>}
      {(status.kind === 'line' || status.kind === 'refused') && (
        <p className={cx('mt-2 text-sm', status.kind === 'refused' || status.warn ? 'text-amber-900' : 'text-slate-700')} role="status" data-testid="transcript-status">{status.line}</p>
      )}
      {transcript && (
        <div className="mt-3 flex flex-wrap gap-2">
          {other && other.left > 0 && <Button variant="secondary" disabled={busy} onClick={other.onRead} className="min-h-11" data-testid="transcript-read-other">{W.transcriptReadOther(other.left, other.tokens)}</Button>}
          <Button variant="ghost" disabled={busy} onClick={onRemove} className="min-h-11" data-testid="transcript-remove">{W.transcriptRemove}</Button>
        </div>
      )}
    </section>
  );
}
