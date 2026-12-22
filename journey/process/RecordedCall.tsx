// The recorded sample call (third chat, 20 December 2026; `claude/demo-recorded-call-plan-20-dec.md`): the demo's
// call page played from a recording (domain/meeting/recorded.ts), through the call's own screens: the briefing, the
// panel one note at a time, and the review. The readings are the product's own rules applied to the answers the
// recording holds, so nothing calls the AI. Nothing is kept: the call lives in this component's memory only, never in
// the device's storage under `avala:call:…`, never through the store, and the review offers no Save.
import React from 'react';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { triage as triageOf } from '../../domain/questions/triage.ts';
import { buildBriefing } from '../../domain/meeting/briefing.ts';
import { buildReview } from '../../domain/meeting/review.ts';
import { endRecording, playRecording, RECORDING_WORDS as R, type Recording } from '../../domain/meeting/recorded.ts';
import type { PanelActions } from './CallPanel.tsx';
import { CallBriefing } from './CallBriefing.tsx';
import { CallPanel } from './CallPanel.tsx';
import { CallReview } from './CallReview.tsx';

const ZONE = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;

/** Nothing the visitor does changes the recorded call: the panel's own buttons for it are not offered. */
const NO_ACTIONS: PanelActions = {
  addNote: () => null, editNote: () => {}, removeNote: () => {}, asked: () => {}, skip: () => {}, leave: () => {},
  askNow: () => {}, dismiss: () => {}, readNow: () => {}, end: () => {}, download: () => {},
};

/** The line on every screen of the recording. */
export function RecordingBanner() {
  return (
    <p className="mb-5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950" role="note" data-testid="recording-banner">
      {R.banner}
    </p>
  );
}

export function RecordedCall({ rec, processId, name, model, sources, asksPurpose, onBack, onOpenFiles }: {
  rec: Recording; processId: string; name: string; model: ProcessModel; sources: number; asksPurpose: boolean;
  /** "Back to the sample": the process's questions, in the main window. */
  onBack: () => void;
  onOpenFiles: () => void;
}) {
  const assessment = React.useMemo(() => assessProcess(model), [model]);
  const triage = React.useMemo(() => triageOf(model, assessment), [model, assessment]);
  const choices = React.useMemo(() => ({ attendees: rec.attendees, minutes: rec.minutes, arranged: { order: [], leftOut: [] }, own: [] }), [rec]);
  const briefing = React.useMemo(() => buildBriefing({ model, assessment, asksPurpose, ...choices, sources, waitingInDiscovery: 0, triage }),
    [model, assessment, asksPurpose, choices, sources, triage]);
  const list = React.useMemo(() => [...briefing.forCall, ...briefing.ifTime], [briefing]);
  const ctx = React.useMemo(() => ({ model, list, triage, timeZone: ZONE }), [model, list, triage]);
  const played = React.useMemo(() => playRecording(rec, processId, ctx), [rec, processId, ctx]);
  const ended = React.useMemo(() => ('frames' in played ? endRecording(rec, played.frames.at(-1)!, ctx) : null), [rec, played, ctx]);
  const [view, setView] = React.useState<'briefing' | 'review' | number>('briefing');
  // Each play of the review starts with the product's own ticks.
  const [play, setPlay] = React.useState(0);
  const top = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { top.current?.scrollIntoView?.({ block: 'start' }); }, [view]);

  if ('refused' in played || !ended || 'refused' in ended) {
    return <><RecordingBanner /><p className="text-sm text-slate-700" data-testid="recording-not-offered">{R.notOffered}</p></>;
  }
  const frames = played.frames;

  if (view === 'briefing') return (
    <div ref={top}>
      <RecordingBanner />
      <CallBriefing process={name} briefing={briefing} choices={choices} onChoices={() => {}} canRun noReadingLine={null}
        onStart={() => setView(0)} onOpenFiles={onOpenFiles} recording={{ start: R.play }} />
    </div>
  );

  if (typeof view === 'number') {
    const f = frames[view]!;
    const last = view === frames.length - 1;
    return (
      <div ref={top}>
        <RecordingBanner />
        <CallPanel process={name} modelName={model.meta.name} s={f.s} list={list} triage={triage} now={f.now} readings="ok"
          status={{ kind: 'read', at: f.readAt }} zone={ZONE} voice={{}} actions={NO_ACTIONS}
          recording={{ step: R.step(view + 1, frames.length), next: () => setView(last ? 'review' : view + 1), nextLabel: last ? R.toReview : R.next, line: R.notesLine }} />
      </div>
    );
  }

  const review = buildReview(ended.s, { model, list, triage, timeZone: ZONE, recordNow: model });
  return (
    <div ref={top}>
      <RecordingBanner />
      <CallReview key={play} review={review} model={model} notesTitle="" limited={null} busy={false} error={null} opening={R.reviewLine}
        onSave={() => {}} onDiscard={() => {}}
        recording={{ line: R.nothingSaved, again: R.again, onAgain: () => { setPlay(p => p + 1); setView('briefing'); }, back: R.back, onBack }} />
    </div>
  );
}
