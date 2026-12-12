// The Ask Avala interview (docs/product-plan.md, stage 2), in the Ask Avala panel on a process: the open
// questions one at a time in triage's order, each with why it matters; the person answers in their own
// words; the answer is read by the existing notes task and, by rule (domain/questions/interview.ts),
// offered as "This will record: …" with their words and what it changes, asked back when only
// inferred, or followed by one question when it holds no value. Nothing is written until they press
// Save, and then only through the same edit Closing the gaps makes, with their words kept.
import { answeredHow, wordsHow } from '../../domain/questions/answered.ts';
import React from 'react';
import type { JourneyStore, ProcessRow, Workspace } from '../store/types.ts';
import { StoreError } from '../store/types.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import type { TriageItem } from '../../domain/questions/triage.ts';
import { askingOrder, holdReason, nowHeading, planSummary } from '../../domain/questions/firstList.ts';
import { lookSummary } from '../../domain/assistant/sourceLook.ts';
import { useQuestionPlan } from './sourceLook.ts';
import { FoundAnswers } from './FoundAnswers.tsx';
import { answerFromNotes, type NoteFinding } from '../../domain/questions/notes.ts';
import {
  followUpFor, interviewAnswer, interviewEdit, interviewSegments, INTERVIEW_LIMITS, questionHeading, readInterview,
  UNANSWERED, whoCanAnswer, whyItMatters, willRecord, type Reading,
} from '../../domain/questions/interview.ts';
import { impactSummary } from '../../domain/docs/impact.ts';
import { earlierAnswers } from '../../domain/questions/ways.ts';
import { useModelEditor } from './useModelEditor.ts';
import { previewImpact, useImpactContext } from './ImpactNote.tsx';
import { announceProcessChanged } from '../processChanged.ts';
import { troubleWords } from '../../domain/site/trouble.ts';
import { Button, ErrorNote, messageOf } from '../ui.tsx';
import { AnswerBox } from './AnswerFromNotes.tsx';
import { buildAnswer, namedChoice } from '../../domain/questions/answer.ts';
import { emptyNamed, NamedChoice, takesNamed, type NamedValue } from './NamedChoice.tsx';
import { useVoice, voiceProps } from './voice.ts';
import { KeptLine, keptVoiceProps, useKeptOn } from './keptOn.tsx';
import { KEPT_LINES } from '../../domain/questions/keptOffers.ts';

type Phase =
  | { kind: 'answer'; attempt: 1 | 2; first: string; followUp?: string }
  | { kind: 'reading' }
  | { kind: 'read'; reading: Reading; attempt: 1 | 2; first: string; from?: string }
  | { kind: 'saved'; what: string };

const SERVER = 'Reading answers needs the server. Sign in to Avala OS to answer questions here; in the demo they can be read but not answered.';

/** The open questions of one process, asked one at a time. */
export function InterviewPanel({ store, process, workspace, model, working, start, onAnswerSeveral }: {
  store: JourneyStore; process: ProcessRow; workspace: Workspace; model: ProcessModel; working: { id: string; seq: number } | null;
  /** An answer Ask Avala found in a source (a suggestion): opened on its question, ready to review and Save. */
  start?: { itemKey: string; proposal: import('../../domain/questions/notes.ts').Proposal; source: string } | null;
  /** Opens Closing the gaps on "Several at once" (package 16); absent where the process has no stage for it. */
  onAnswerSeveral?: () => void;
}) {
  const voice = useVoice(store, workspace.id);
  // The workspace keeps a person's words from the AI: the answer is not read here, and the tab says so up front
  // (night of 11 to 12 December 2026, block 1).
  const kept = useKeptOn(store, workspace.id) === true;
  const canEdit = workspace.role !== 'viewer';
  const editor = useModelEditor(store, process.id, { model, working }, () => announceProcessChanged(process.id), { plainFailures: true });
  const ctx = useImpactContext(store, process.id, process.workspaceId, editor.lastChange?.at);
  // The first list (part D): only what people must answer is asked first; what the sources answer is
  // offered to confirm; what can wait comes after, when the person goes on.
  const { plan, found, triage: t, look, looking } = useQuestionPlan(process.id, editor.model);
  const [goOn, setGoOn] = React.useState(false);
  const [showFound, setShowFound] = React.useState(false);
  const queue = React.useMemo(() => askingOrder(plan, goOn), [plan, goOn]);
  const [skipped, setSkipped] = React.useState<string[]>([]);
  const [analyst, setAnalyst] = React.useState<string | null>(null);
  const [text, setText] = React.useState('');
  // Any words from the microphone make the answer spoken in the record (3.1).
  const [spoken, setSpoken] = React.useState(false);
  const [phase, setPhase] = React.useState<Phase>({ kind: 'answer', attempt: 1, first: '' });
  const [error, setError] = React.useState<string | null>(null);
  const [recorded, setRecorded] = React.useState(0);
  // "Someone else" (owner's walk, 28 November 2026): on a role or application question that the words did not settle.
  const [named, setNamed] = React.useState<NamedValue>(emptyNamed);

  React.useEffect(() => {
    let live = true;
    if (process.analystId) store.listMembers(process.workspaceId).then(ms => { if (live) setAnalyst(ms.find(m => m.userId === process.analystId)?.name ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [store, process.workspaceId, process.analystId]);

  const pending = queue.filter(i => !skipped.includes(i.key));
  // A suggestion opens its own question first, with the answer the source gave ready to review (it may be one the list holds back).
  const opening = React.useRef(start ?? null);
  const item: TriageItem | null = (opening.current && t.items.find(i => i.key === opening.current!.itemKey && !i.deferred)) || pending[0] || null;
  const lookLine = looking ? 'Looking in your sources for answers…' : lookSummary(look, found.length);
  const head = (
    <div className="mb-4 rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-inset ring-slate-200" data-testid="interview-plan">
      <p className="text-sm font-semibold text-slate-900" data-testid="interview-plan-heading">{nowHeading(plan)}</p>
      {planSummary(plan) && <p className="mt-0.5 text-sm leading-6 text-slate-600">{planSummary(plan)}</p>}
      {lookLine && <p className="mt-0.5 text-xs text-slate-500" role="status" data-testid="source-look">{lookLine}</p>}
      {plan.found.length > 0 && canEdit && (
        <Button variant="secondary" className="mt-2" onClick={() => setShowFound(v => !v)} aria-expanded={showFound}>
          {showFound ? 'Hide the answers found' : `Confirm ${plan.found.length === 1 ? 'the answer' : `${plan.found.length} answers`} found in your sources`}
        </Button>
      )}
      {showFound && <div className="mt-3"><FoundAnswers processId={process.id} model={editor.model} items={t.items} found={found} canEdit={canEdit} onApply={(op, summary) => editor.apply(op, summary)} /></div>}
      {canEdit && store.aiAvailable && !kept && onAnswerSeveral && (
        <button type="button" onClick={onAnswerSeveral} data-testid="interview-several"
          className="mt-2 block text-sm font-semibold text-[#002C4B] underline decoration-[#FFBC03] decoration-2 underline-offset-4">Answer several from notes or a transcript</button>
      )}
    </div>
  );
  // A new question starts clean (after Save, Skip, or the answer closing it).
  const key = item?.key ?? '';
  React.useEffect(() => {
    setText(''); setError(null); setSpoken(false);
    const o = opening.current;
    if (o && o.itemKey === key) {
      setPhase({ kind: 'read', reading: { kind: 'record', proposal: o.proposal }, attempt: 1, first: '', from: o.source });
      opening.current = null;
      return;
    }
    setPhase(p => (p.kind === 'saved' ? p : { kind: 'answer', attempt: 1, first: '' }));
  }, [key]);

  if (!item) {
    const firstDone = !goOn && plan.wait.length > 0;
    return (
      <>
        {head}
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900" data-testid="interview-done">
          {queue.length === 0
            ? firstDone ? 'Nothing only your people can tell us is left.' : plan.found.length ? 'No questions are left to ask; confirm the answers found in your sources above.' : 'No open questions are left on this process.'
            : `No more questions for now: ${queue.length} ${queue.length === 1 ? 'was' : 'were'} skipped.`}
          {recorded > 0 && ` ${recorded} ${recorded === 1 ? 'answer was' : 'answers were'} recorded.`}
          {firstDone && ` ${plan.wait.length} can wait until sign-off.`}
          <div className="mt-2 flex flex-wrap gap-2">
            {skipped.length > 0 && <Button variant="secondary" onClick={() => setSkipped([])}>Go through the skipped ones</Button>}
            {firstDone && <Button variant="secondary" onClick={() => { setGoOn(true); setSkipped([]); }} data-testid="interview-go-on">Go on with what can wait ({plan.wait.length})</Button>}
          </div>
        </div>
      </>
    );
  }

  const position = Math.max(1, queue.indexOf(item) + 1);
  const waits = plan.held[item.key] ? holdReason(plan.held[item.key]) : '';
  const skip = () => { setSkipped(s => [...s, item.key]); setPhase({ kind: 'answer', attempt: 1, first: '' }); setNamed(emptyNamed()); };
  const saveNamed = async (first: string) => {
    const words = first.replace(/\s+/g, ' ').trim().slice(0, 160);
    const edit = buildAnswer(item, editor.model, named, words ? `in their words: "${words}"` : '');
    if (!edit) { setError('Choose who does it, or type their name.'); return; }
    const what = namedChoice(item, editor.model, named)?.name ?? '';
    if (await editor.apply(answeredHow(edit.op, 'typed'), edit.summary)) {
      setRecorded(n => n + 1);
      setNamed(emptyNamed());
      setPhase({ kind: 'saved', what });
    }
  };
  const namedBlock = (first: string) => takesNamed(item) && (
    <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4" data-testid="interview-named">
      <NamedChoice item={item} model={editor.model} value={named} onChange={setNamed} id="interview-named" />
      <Button variant="accent" onClick={() => saveNamed(first)} disabled={editor.saving || !buildAnswer(item, editor.model, named)}>{editor.saving ? 'Saving…' : 'Save'}</Button>
    </div>
  );

  const read = async (attempt: 1 | 2, first: string) => {
    const said = attempt === 1 ? interviewAnswer(text) : interviewAnswer(first, text);
    if (said.length < 2) { setError('Write an answer first.'); return; }
    setError(null);
    setPhase({ kind: 'reading' });
    try {
      const { segments, ids } = interviewSegments(editor.model, item, said);
      const r = await store.runAiTask(process.workspaceId, answerFromNotes.id, segments as never);
      const findings = ((r.data as { answers?: NoteFinding[] } | null)?.answers ?? []);
      const reading = readInterview(editor.model, item, ids, findings, attempt, said);
      // No value in the first answer: the one follow-up, straight into the answer box.
      if (reading.kind === 'followUp') { setText(''); setPhase({ kind: 'answer', attempt: 2, first: said, followUp: reading.question }); }
      else setPhase({ kind: 'read', reading, attempt, first: said });
    } catch (x) {
      setError(x instanceof StoreError && x.status === 501 ? SERVER : troubleWords(x));
      setPhase({ kind: 'answer', attempt, first });
    }
  };

  const save = async (reading: Extract<Reading, { kind: 'record' | 'confirm' }>, from?: string) => {
    const edit = interviewEdit(editor.model, item, reading.proposal, from);
    if (!edit) { setError('This answer cannot be recorded for this question.'); return; }
    if (await editor.apply(answeredHow(edit.op, from ? 'source' : wordsHow(spoken, true)), edit.summary)) {
      setRecorded(n => n + 1);
      setPhase({ kind: 'saved', what: reading.proposal.display });
    }
  };

  return (
    <section aria-label="Open questions" data-testid="interview">
      {head}
      {phase.kind === 'saved' && <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="interview-saved">Recorded: {phase.what}</p>}
      <p className="text-xs font-medium text-slate-500">{questionHeading(item, position, Math.max(queue.length, position))}</p>
      <h3 className="mt-1 font-display text-lg font-semibold leading-7 text-slate-900" data-testid="interview-question">{item.question}</h3>
      <p className="mt-1 text-sm leading-6 text-slate-600">{whyItMatters(item)}</p>
      {earlierAnswers(editor.model, item).map((x, i) => <p key={i} className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700" data-testid="earlier-answer">You answered earlier: “{x}”</p>)}
      {goOn && waits && <p className="mt-1 text-xs text-slate-500">Why it could wait: {waits}</p>}
      <ErrorNote message={error ?? editor.error} />

      {!canEdit && (
        <div className="mt-4 space-y-3">
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-700 ring-1 ring-inset ring-slate-200" data-testid="interview-who">{whoCanAnswer(item, analyst)}</p>
          <Button variant="secondary" onClick={skip}>Next question</Button>
        </div>
      )}

      {canEdit && kept && (phase.kind === 'answer' || phase.kind === 'saved') && (
        <div className="mt-4 space-y-3">
          <KeptLine line={KEPT_LINES.interview} testId="kept-interview" />
          <Button type="button" variant="ghost" onClick={skip}>Skip</Button>
        </div>
      )}
      {canEdit && !kept && (phase.kind === 'answer' || phase.kind === 'saved') && (
        <form className="mt-4 space-y-3" onSubmit={e => { e.preventDefault(); read(phase.kind === 'answer' ? phase.attempt : 1, phase.kind === 'answer' ? phase.first : ''); }}>
          {phase.kind === 'answer' && phase.followUp && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-950 ring-1 ring-inset ring-amber-200" data-testid="interview-follow-up">{phase.followUp}</p>}
          <label htmlFor="interview-answer" className="block text-sm font-medium text-slate-700">Your answer, in your own words</label>
          {/* Typed, or spoken (owner, 24 November 2026): the words go into the box; nothing is read until "Read my answer". */}
          {/* The line under the box (#311's follow-up): where the answer is read by the AI, not in the demo. */}
          <AnswerBox id="interview-answer" label="Your answer, in your own words" value={text} onChange={setText} onSpoken={() => setSpoken(true)} rows={3} maxLength={INTERVIEW_LIMITS.answer}
            sent={store.aiAvailable && store.kind !== 'demo'} placeholder="Type, or press the microphone and speak" {...keptVoiceProps(kept, voiceProps(voice, store, workspace.id))} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="accent">Read my answer</Button>
            <Button type="button" variant="ghost" onClick={skip}>Skip</Button>
          </div>
          <p className="text-xs text-slate-500">Nothing is recorded until you press Save.</p>
        </form>
      )}
      {canEdit && phase.kind === 'answer' && phase.followUp && namedBlock(phase.first)}

      {canEdit && phase.kind === 'reading' && <p className="mt-4 text-sm text-slate-500" role="status">Reading your answer…</p>}

      {canEdit && phase.kind === 'read' && (phase.reading.kind === 'record' || phase.reading.kind === 'confirm') && (() => {
        const reading = phase.reading;
        const from = phase.from;
        const edit = interviewEdit(editor.model, item, reading.proposal, from);
        const impact = edit ? previewImpact(ctx, editor.model, edit.op) : null;
        return reading.kind === 'confirm' ? (
          <div className="mt-4 space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4" data-testid="interview-confirm">
            <p className="text-sm font-semibold text-slate-900">{reading.question}</p>
            <p className="text-sm leading-6 text-slate-600">From your words: “{reading.proposal.quote}”</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="accent" onClick={() => setPhase({ kind: 'read', reading: { kind: 'record', proposal: reading.proposal }, attempt: phase.attempt, first: phase.first })}>Yes</Button>
              <Button variant="secondary" onClick={() => {
                setText('');
                setPhase(phase.attempt === 1
                  ? { kind: 'answer', attempt: 2, first: phase.first, followUp: followUpFor(item, editor.model) }
                  : { kind: 'read', reading: { kind: 'unanswered', message: UNANSWERED }, attempt: 2, first: phase.first });
              }}>No</Button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-card" data-testid="interview-record">
            <p className="border-l-[3px] border-[#E69F00] pl-3 text-[15px] font-semibold leading-7 text-slate-900">{willRecord(reading.proposal)}</p>
            <p className="text-sm leading-6 text-slate-600">{from ? <>From {from}: “{reading.proposal.quote}”</> : <>Your words: “{reading.proposal.quote}”</>}</p>
            {from && <p className="text-xs text-slate-500" data-testid="interview-suggested">Suggested by Ask Avala from a source. Check it against what you know before saving.</p>}
            {impact && <p className="text-sm leading-6 text-slate-600" data-testid="interview-impact">What it changes: {impactSummary(impact)}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="accent" onClick={() => save(reading, from)} disabled={editor.saving}>{editor.saving ? 'Saving…' : 'Save'}</Button>
              <Button variant="secondary" onClick={() => { setText(phase.first); setPhase({ kind: 'answer', attempt: 1, first: '' }); }}>Change my answer</Button>
              <Button variant="ghost" onClick={skip}>Skip</Button>
            </div>
          </div>
        );
      })()}

      {canEdit && phase.kind === 'read' && phase.reading.kind === 'unanswered' && (
        <div className="mt-4 space-y-3" data-testid="interview-unanswered">
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-700 ring-1 ring-inset ring-slate-200">{phase.reading.message}</p>
          {namedBlock(phase.first)}
          <Button variant="secondary" onClick={skip}>Next question</Button>
        </div>
      )}
    </section>
  );
}

