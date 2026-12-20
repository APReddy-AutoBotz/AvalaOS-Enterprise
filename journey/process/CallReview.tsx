// The review at the end of the call (package C, C3b; revision 2, section 4.3): tick what to keep, then Save writes
// the notes as one "Call notes" source and one edit of the record (domain/meeting/review.ts). An answer stated in the
// notes is ticked; one only inferred is not; a choice is kept only with the answer the analyst picks.
import React from 'react';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import type { InputValue, Period } from '../../domain/discovery/inputs.ts';
import type { Review, SaveChoice } from '../../domain/meeting/review.ts';
import { figureText, type TimeUnit } from '../../domain/meeting/figures.ts';
import { CALL_WORDS as W } from '../../domain/meeting/words.ts';
import { MEASURE_WORDS } from '../../domain/meeting/measure.ts';
import { reviewOpening, type EndRead } from '../../domain/meeting/readFailures.ts';
import { Button, CARD, cx } from '../ui.tsx';
import { FieldInput } from './InputField.tsx';

const PERIODS: [string, string][] = [['day', 'a day'], ['week', 'a week'], ['month', 'a month'], ['quarter', 'a quarter'], ['year', 'a year']];
const UNITS: [TimeUnit, string][] = [['minutes', 'minutes'], ['hours', 'hours']];

export function CallReview({ review, model, notesTitle, limited, noticeFailed = false, endRead = 'read', endDown = null, kept = false, askedOnly = [], askedHelp = W.askedHelp, opening: openingLine = null, transcript = null, rest = null, noAi = false, busy, error, onSave, onDiscard, onDownload, onMeasure, recording = null }: {
  review: Review;
  /** The record, for the names of the steps an input's field lists. */
  model: ProcessModel;
  notesTitle: string;
  /** The end reading read against fewer questions than were open: how many it read. */
  limited: number | null;
  /** The end's noticing call failed: the last notes were not read for wishes or new questions. */
  noticeFailed?: boolean;
  /** How far the end reading read the notes: a review with nothing to tick never says they answered nothing when they were not read. */
  endRead?: EndRead;
  /** The usual words when the end reading failed because the AI is unavailable. */
  endDown?: string | null;
  /** The workspace keeps notes away from the AI (night of 11 to 12 December 2026, block 1): nothing was read, by choice. */
  kept?: boolean;
  /** With `kept`, or an "Ask only" call: the questions asked in the call that no other list names (`askedNotListed`), shown read-only. */
  askedOnly?: { key: string; question: string }[];
  /** The line under "Asked in the call": the notes', or an "Ask only" call's. */
  askedHelp?: string;
  /** The opening line in place of the notes' (an "Ask only" call, or a transcript added after Save: `askOnlyOpening`). */
  opening?: string | null;
  /** "Add the meeting's transcript" (block 1 of 12 to 13 December 2026), shown under the opening. */
  transcript?: React.ReactNode;
  /** Past 60 questions (readiness plan 5.4): how many were not read, about what reading them takes, and whether the cap leaves room. */
  rest?: { left: number; tokens: number | null; room: boolean; onRead: () => void } | null;
  /** The store has no AI, which is only the demo: the line when there is nothing to tick says why. */
  noAi?: boolean;
  busy: boolean; error: string | null;
  /** `onDownload`: "Download my notes", only when there are notes. */
  onSave: (choice: SaveChoice) => void; onDiscard: () => void; onDownload?: () => void;
  /** The "Call measure" download, with the entries ticked as they stand (numbers only, domain/meeting/measure.ts). */
  onMeasure?: (ticked: ReadonlySet<string>) => void;
  /**
   * A recorded call (the demo's, domain/meeting/recorded.ts): the answers can be ticked, but Save is not offered and
   * nothing is saved; the footer says so, with "Play it again" and "Back to the sample".
   */
  recording?: { line: string; again: string; onAgain: () => void; back: string; onBack: () => void } | null;
}) {
  const initial = () => new Set([...review.answers, ...review.keepOpen, ...review.own, ...review.leftWith].filter(x => x.ticked).map(x => x.id));
  const [ticked, setTicked] = React.useState<Set<string>>(initial);
  // Answers found later ("Read the other N") come in ticked as the review ticks them; the analyst's ticks stay.
  const seen = React.useRef(new Set([...review.answers, ...review.keepOpen, ...review.own, ...review.leftWith].map(x => x.id)));
  React.useEffect(() => {
    const fresh = [...review.answers, ...review.keepOpen, ...review.own, ...review.leftWith].filter(x => !seen.current.has(x.id));
    if (!fresh.length) return;
    for (const x of fresh) seen.current.add(x.id);
    const on = fresh.filter(x => x.ticked).map(x => x.id);
    if (on.length) setTicked(t => new Set([...t, ...on]));
  }, [review]);
  const [periods, setPeriods] = React.useState<Record<string, string>>({});
  const [picks, setPicks] = React.useState<Record<string, string>>({});
  const [units, setUnits] = React.useState<Record<string, TimeUnit>>({});
  const [inputs, setInputs] = React.useState<Record<string, InputValue>>({});
  const tick = (id: string, on: boolean) => { const n = new Set(ticked); on ? n.add(id) : n.delete(id); setTicked(n); };
  const box = (id: string, disabled = false) => <input type="checkbox" className="mt-1" checked={ticked.has(id)} disabled={disabled} onChange={e => tick(id, e.target.checked)} />;
  const save = () => onSave({ ticked, periods: periods as SaveChoice['periods'], picks, units, inputs });
  // After End and review, focus starts on the review's heading (readiness plan 7.4).
  const heading = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => { heading.current?.focus(); }, []);
  const nothing = [review.answers, review.choose, review.keepOpen, review.own, review.leftWith, review.wanted].every(x => x.length === 0) && askedOnly.length === 0;
  const opening = reviewOpening(nothing, endRead, noAi, limited !== null, kept);

  return (
    <div className="space-y-5" data-testid="call-review">
      <header>
        <h1 ref={heading} tabIndex={-1} className="font-display text-2xl font-semibold text-[#002C4B] outline-none">{W.reviewHeading}</h1>
        <p className="mt-1 text-sm text-slate-600" data-testid="review-line">{openingLine ?? opening.line}</p>
        {!openingLine && opening.partly && <p className="mt-1 text-sm text-amber-900" data-testid="review-partly-read">{opening.partly}</p>}
        {endDown && <p className="mt-1 text-sm text-amber-900" data-testid="review-ai-down">{endDown}</p>}
        {noticeFailed && <p className="mt-1 text-sm text-amber-900" data-testid="end-notice-failed">{W.endNoticeFailed}</p>}
        {limited !== null && <p className="mt-1 text-sm text-slate-600" data-testid="end-limited">{W.endReadingLimited(limited)}</p>}
        {rest && rest.left > 0 && (rest.room
          ? <div className="mt-2"><Button variant="secondary" disabled={busy} onClick={rest.onRead} data-testid="read-rest">{busy ? W.readingRest : W.readRest(rest.left, rest.tokens)}</Button></div>
          : <p className="mt-1 text-sm text-amber-900" data-testid="rest-no-room">{W.restNoRoom(rest.left)}</p>)}
      </header>

      {transcript}

      {review.answers.length > 0 && (
        <section className={cx(CARD, 'p-5')} data-testid="review-answers">
          <h2 className="text-sm font-semibold text-slate-900">{W.answersHeading(review.answers.length)}</h2>
          <ul className="mt-2 space-y-3">
            {review.answers.map(a => (
              <li key={a.id}>
                <label className="flex gap-3">
                  {box(a.id, (a.needsPeriod && !periods[a.key]) || (a.needsUnit && !units[a.key]))}
                  <span className="text-sm">
                    <span className="block font-semibold text-slate-900">{a.question}</span>
                    <span className="block text-slate-800">{W.willRecord(a.needsPeriod || a.needsUnit ? figureText(a.key, a.display, { period: (periods[a.key] || null) as Period | null, unit: units[a.key] ?? null }) : a.record)} <span className={cx('ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset', a.certainty === 'stated' ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-amber-50 text-amber-900 ring-amber-200')}>{a.certainty === 'stated' ? W.stated : W.inferred}</span></span>
                    <span className="block text-xs italic text-slate-500">{a.transcript ? W.quoteInTranscript(a.quote, a.time) : W.quoteAt(a.quote, a.time)}</span>
                    {a.line && <span className="block text-xs text-amber-900">{a.line}</span>}
                    {a.input && <span className="block text-xs text-slate-500">{W.inputNoQuote}</span>}
                    {a.heldBack && <span className="block text-xs text-amber-900" data-testid="held-back">{W.heldBackLine}</span>}
                    {a.checkWhole && <span className="block text-xs text-amber-900" data-testid="check-whole">{W.wholeProcessLine}</span>}
                    {a.answeredSince !== undefined && <span className="block text-xs text-amber-900" data-testid="answered-since">{W.answeredSince(a.answeredSince)}</span>}
                  </span>
                </label>
                {a.needsUnit && (
                  <label className="ml-7 mt-1 flex items-center gap-2 text-xs text-slate-700">{W.needsUnit}
                    <select aria-label="Unit" value={units[a.key] ?? ''} onChange={e => setUnits({ ...units, [a.key]: e.target.value as TimeUnit })} className="rounded border border-slate-300 px-1.5 py-1 pointer-coarse:min-h-11">
                      <option value="">Choose</option>{UNITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                )}
                {a.needsPeriod && (
                  <label className="ml-7 mt-1 flex items-center gap-2 text-xs text-slate-700">{W.needsPeriod}
                    <select aria-label="Period" value={periods[a.key] ?? ''} onChange={e => setPeriods({ ...periods, [a.key]: e.target.value })} className="rounded border border-slate-300 px-1.5 py-1 pointer-coarse:min-h-11">
                      <option value="">Choose</option>{PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {review.choose.length > 0 && (
        <section className={cx(CARD, 'p-5')} data-testid="review-choose">
          <h2 className="text-sm font-semibold text-slate-900">{W.chooseHeading(review.choose.length, answersFrom(review.choose))}</h2>
          <p className="mt-1 text-xs text-slate-600">{W.chooseLine(answersFrom(review.choose))}</p>
          <ul className="mt-2 space-y-3">
            {review.choose.map(c => (
              <li key={c.id} className="text-sm">
                <p className="font-semibold text-slate-900">{c.question}</p>
                <p className="text-xs italic text-slate-500">{c.transcript ? W.quoteInTranscript(c.quote, c.time) : W.quoteAt(c.quote, c.time)}</p>
                {c.heldBack && <p className="text-xs text-amber-900" data-testid="held-back">{W.heldBackLine}</p>}
                {c.field ? (
                  <div className="mt-2" data-testid="review-field">
                    <FieldInput name={c.id} field={c.field} model={model} value={inputs[c.key] ?? {}} onChange={v => setInputs({ ...inputs, [c.key]: v })} />
                    <p className="mt-1 text-xs text-slate-500">{W.inputNoQuote}</p>
                  </div>
                ) : <div className="mt-1 flex flex-wrap gap-2">
                  {c.choices.map(([v, l]) => (
                    <button key={v} type="button" aria-pressed={picks[c.key] === v} onClick={() => setPicks({ ...picks, [c.key]: picks[c.key] === v ? '' : v })}
                      className={cx('rounded-lg px-2.5 py-1 text-xs font-semibold ring-1 ring-inset pointer-coarse:min-h-11', picks[c.key] === v ? 'bg-[#002C4B] text-white ring-[#002C4B]' : 'bg-white text-slate-700 ring-slate-300')}>{l}</button>
                  ))}
                </div>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {review.keepOpen.length > 0 && (
        <section className={cx(CARD, 'p-5')} data-testid="review-keep">
          <h2 className="text-sm font-semibold text-slate-900">{W.keepOpenHeading(review.keepOpen.length)}</h2>
          <ul className="mt-2 space-y-2">
            {review.keepOpen.map(k => (
              <li key={k.id}><label className="flex gap-3 text-sm pointer-coarse:min-h-11">{box(k.id)}<span><span className="block text-slate-900">{k.question}</span>
                {k.quote && <span className="block text-xs italic text-slate-500">{W.quoteAt(k.quote, k.time ?? '')}</span>}
                {k.asked && <span className="block text-xs text-slate-600">{W.askedNotAnswered}</span>}</span></label></li>
            ))}
          </ul>
        </section>
      )}

      {askedOnly.length > 0 && (
        <section className={cx(CARD, 'p-5')} data-testid="review-asked">
          <h2 className="text-sm font-semibold text-slate-900">{W.askedInCallHeading(askedOnly.length)}</h2>
          <p className="mt-1 text-xs text-slate-600">{askedHelp}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-800">{askedOnly.map(a => <li key={a.key}>{a.question}</li>)}</ul>
        </section>
      )}
      {review.leftWith.length > 0 && (
        <section className={cx(CARD, 'p-5')} data-testid="review-left">
          <h2 className="text-sm font-semibold text-slate-900">{W.leftWithHeading(review.leftWith.length)}</h2>
          <ul className="mt-2 space-y-2">{review.leftWith.map(l => <li key={l.id}><label className="flex gap-3 text-sm pointer-coarse:min-h-11">{box(l.id)}<span>{W.leftWithLine(l.question, l.name)}</span></label></li>)}</ul>
        </section>
      )}

      {review.own.length > 0 && (
        <section className={cx(CARD, 'p-5')} data-testid="review-own">
          <h2 className="text-sm font-semibold text-slate-900">{W.ownHeadingReview(review.own.length)}</h2>
          <ul className="mt-2 space-y-2">{review.own.map(o => <li key={o.id}><label className="flex gap-3 text-sm pointer-coarse:min-h-11">{box(o.id)}<span>{o.question}</span></label></li>)}</ul>
        </section>
      )}

      {review.wanted.length > 0 && (
        <section className={cx(CARD, 'p-5')} data-testid="review-wanted">
          <h2 className="text-sm font-semibold text-slate-900">{W.wantedHeading(review.wanted.length)}</h2>
          <p className="mt-1 text-xs text-slate-600">{W.wantedLine}</p>
          <ul className="mt-2 space-y-2">{review.wanted.map(w => (
            <li key={w.id}><label className="flex gap-3 text-sm pointer-coarse:min-h-11">{box(w.id)}<span><span className="block text-slate-900">{w.excerpt}</span>
              <span className="block text-xs text-slate-500">{W.noteAt(w.time)}</span></span></label></li>
          ))}</ul>
        </section>
      )}

      {review.shape && (
        <section className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700" data-testid="review-shape">
          <h2 className="font-semibold text-slate-900">{W.shapeHeading}</h2>
          <p className="mt-1">{W.shapeLine}</p>
        </section>
      )}

      {notesTitle && <p className="text-sm text-slate-600" data-testid="notes-kept">{W.notesKept(notesTitle)}</p>}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      {recording ? <footer className="space-y-3" data-testid="recording-footer">
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status" data-testid="nothing-saved">{recording.line}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="accent" onClick={recording.onAgain} className="pointer-coarse:min-h-11" data-testid="recording-again">{recording.again}</Button>
          <Button variant="secondary" onClick={recording.onBack} className="pointer-coarse:min-h-11" data-testid="recording-back">{recording.back}</Button>
        </div>
      </footer> : <footer className="flex flex-wrap gap-2">
        <Button variant="accent" onClick={save} disabled={busy} className="pointer-coarse:min-h-11" data-testid="save-call">{W.save}</Button>
        {onDownload && <Button variant="secondary" onClick={onDownload} disabled={busy}>{W.download}</Button>}
        {onMeasure && <Button variant="secondary" onClick={() => onMeasure(ticked)} disabled={busy} aria-describedby="call-measure-help" data-testid="download-measure">{MEASURE_WORDS.button}</Button>}
        <Button variant="ghost" onClick={onDiscard} disabled={busy}>{W.discardCall}</Button>
      </footer>}
      {onMeasure && !recording && <p id="call-measure-help" className="text-xs text-slate-500">{MEASURE_WORDS.help}</p>}
    </div>
  );
}

/** Where the answers to pick come from, by their quotes: an "Ask only" call's come from the transcript alone. */
function answersFrom(xs: readonly { transcript?: unknown }[]): 'notes' | 'transcript' | 'both' {
  const t = xs.filter(x => x.transcript).length;
  return t === 0 ? 'notes' : t === xs.length ? 'transcript' : 'both';
}
