// The call panel when the call runs "Ask only" (plan `claude/plan-12-to-13-dec.md`, third chat, block 1; the owner's
// question of 11 December 2026: an analyst cannot type and run a meeting): the next question in large type, with
// Asked, Skip and "Someone else knows", in the list's order. No notes box, no microphone and no reading: nothing is
// read during the call. After the call the review takes the meeting's transcript. The rules are the panel's own
// (domain/meeting/panel.ts); this screen only shows them and passes on what the analyst does.
import React from 'react';
import type { BriefItem } from '../../domain/meeting/briefing.ts';
import { itemHeading } from '../../domain/meeting/briefing.ts';
import type { CallState } from '../../domain/meeting/kept.ts';
import { askedList, nextQuestion } from '../../domain/meeting/panel.ts';
import { CALL_WORDS as W, clock } from '../../domain/meeting/words.ts';
import { GROUP_HEADING } from '../../domain/discovery/card.ts';
import type { Triage } from '../../domain/questions/triage.ts';
import { Button, CARD, cx } from '../ui.tsx';
import type { PanelActions } from './CallPanel.tsx';

export function AskOnlyPanel({ process, s, list, triage, now, zone, actions }: {
  process: string; s: CallState; list: BriefItem[]; triage: Triage; now: string; zone?: string;
  actions: Pick<PanelActions, 'asked' | 'skip' | 'leave' | 'end' | 'shown'>;
}) {
  const [leaving, setLeaving] = React.useState<string | null>(null);
  const [who, setWho] = React.useState('');
  const [gotIt, setGotIt] = React.useState(false);
  const sug = nextQuestion(s, list, triage, now);
  const asked = askedList(s, list, triage);
  const left = list.filter(x => !s.asked.includes(x.card.key) && !s.leftWith.some(l => l.key === x.card.key)).length;
  const minutes = Math.max(0, Math.round((Date.parse(now) - Date.parse(s.startedAt)) / 60_000));
  // After Asked, focus moves to the next question, or to the line saying nothing is left (readiness plan 7.4).
  const next = React.useRef<HTMLParagraphElement>(null);
  const focusNext = React.useRef(false);
  const sugKey = sug?.card.key ?? null;
  React.useEffect(() => { if (focusNext.current) { focusNext.current = false; next.current?.focus(); } }, [sugKey]);
  // Each question is recorded once as it shows, for the "Call measure" download (numbers only).
  const shownKey = sug ? `${sug.card.key}|${sug.from}` : null;
  React.useEffect(() => { if (sug) actions.shown?.(sug); }, [shownKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const heading = sug ? (sug.own ? W.ownHeading : GROUP_HEADING[sug.card.group] ?? itemHeading({ card: sug.card })) : '';
  // Large enough to press on a tablet without looking twice.
  const big = 'min-h-12 px-5! text-base!';

  return (
    <div className="space-y-5" data-testid="call-panel" data-mode="ask-only">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="font-display text-xl font-semibold text-[#002C4B]">{W.panelHeading(process)}</h1>
        <span className="text-sm text-slate-600">{W.started(clock(s.startedAt, zone), minutes)}</span>
        <span className="ml-auto"><Button variant="secondary" onClick={actions.end} className={big} data-testid="end-call">{W.endCall}</Button></span>
      </header>
      {!gotIt && (
        <p className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700" data-testid="private-line">
          {W.privateLine}<button type="button" onClick={() => setGotIt(true)} className="min-h-11 font-semibold text-[#002C4B] underline">{W.gotIt}</button>
        </p>
      )}
      <p className="text-sm text-slate-600" role="status" data-testid="panel-line">{W.askOnlyLine}</p>

      <section className={cx(CARD, 'border-l-4 border-l-[#FFBC03] p-6')} aria-label="Ask next" data-testid="ask-next">
        {!sug ? <p ref={next} tabIndex={-1} className="text-lg text-slate-700 outline-none" data-testid="nothing-left">{W.nothingLeft}</p> : <>
          <p className="text-sm font-semibold text-slate-500">{W.askNext(heading)}</p>
          {/* Announced when it changes (readiness plan 7.2); focused after Asked (7.4). Large: read across a room. */}
          <p ref={next} tabIndex={-1} aria-live="polite" className="mt-2 text-2xl font-semibold leading-snug text-slate-900 outline-none sm:text-3xl" data-testid="ask-next-question">{sug.card.question}</p>
          {sug.card.why?.trim() && <p className="mt-2 text-sm text-slate-600">{W.whyItMatters(sug.card.why)}</p>}
          <p className="mt-1 text-sm text-slate-600">{W.whoCanAnswer(sug.owner, sug.name)}</p>
          {leaving === sug.card.key ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <input aria-label={W.whoKnows} placeholder={W.whoKnows} value={who} onChange={e => setWho(e.target.value)} className="min-h-12 rounded-lg border border-slate-300 px-3 text-base" />
              <Button variant="secondary" className={big} disabled={!who.trim()} onClick={() => { actions.leave(sug.card.key, who.trim()); setLeaving(null); setWho(''); }}>{W.leaveWithThem}</Button>
            </div>
          ) : (
            <div className="mt-5 flex flex-wrap gap-3">
              <Button className={big} onClick={() => { focusNext.current = true; actions.asked(sug); }} data-testid="asked">{W.asked}</Button>
              <Button variant="secondary" className={big} onClick={() => actions.skip(sug.card.key)}>{W.skip}</Button>
              <Button variant="ghost" className={big} onClick={() => setLeaving(sug.card.key)}>{W.someoneElse}</Button>
            </div>
          )}
        </>}
        <p className="mt-4 text-sm text-slate-600" data-testid="ask-only-progress">{W.askOnlyProgress(s.asked.length, left)}</p>
      </section>

      <section className={cx(CARD, 'p-4')} data-testid="asked-list">
        <h2 className="text-sm font-semibold text-slate-900">{W.askedHeading(asked.length)}</h2>
        <ul className="mt-2 space-y-1 text-sm">{asked.map(a => <li key={a.key}>{a.question}</li>)}</ul>
      </section>
    </div>
  );
}
