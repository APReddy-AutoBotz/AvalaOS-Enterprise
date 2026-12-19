// Discovery, the fourth tab of Ask Avala on a process (package B, pull request 4b, plan
// `claude/package-b-pr4-plan-24-nov.md`, section 4; approved 24 November 2026). Ask Avala asks one question at a
// time, by rule: the first cards, the shape of the process, conflicts, the questions that could change the
// recommendation, the inputs that would sharpen the assessment, then what sign-off needs. Every rule is in
// domain/discovery/; this screen shows and saves. Nothing joins the process until a person presses Save; a
// person's words are kept as a source before anything is read from them; a value a person confirmed is never
// overwritten. The session (what is not in the record yet) is kept on the server with the version it was read at.
import React from 'react';
import type { ExtractionRow, JourneyStore, ProcessRow, SourceRow, Workspace } from '../store/types.ts';
import { StoreError } from '../store/types.ts';
import type { AccessStatus, ProcessModel, Step } from '../../domain/processModel/types.ts';
import { emptyModel } from '../../domain/processModel/empty.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { triage, type TriageItem } from '../../domain/questions/triage.ts';
import { ACCESS, buildAnswer, namedChoice, type Op } from '../../domain/questions/answer.ts';
import { answeredHow, answeredIn, historyLine, stampAnswered, wordsHow, type Op as HowOp } from '../../domain/questions/answered.ts';
import { emptyNamed, NamedChoice, takesNamed, type NamedValue } from './NamedChoice.tsx';
import { answerFromNotes, type NoteFinding } from '../../domain/questions/notes.ts';
import { interviewAnswer, interviewSegments, readInterview, type Reading } from '../../domain/questions/interview.ts';
import { NO_WAY_IN, NO_WAY_IN_LABEL, waysMissing, waysRecordLine } from '../../domain/questions/ways.ts';
import { offersPurpose } from '../../domain/plan/purpose.ts';
import { ownWordsSource, sourceDate } from '../../domain/plan/start.ts';
import { failedLine } from '../../domain/extract/failure.ts';
import { aiFailureKind, canTryAgain } from '../../domain/ai/unavailable.ts';
import { IN_PROGRESS_LINE, runUnderWay } from '../../domain/extract/startLimit.ts';
import { unreadAnswers, unreadLine, updateReads } from '../../domain/discovery/unread.ts';
import { ReadingEstimate } from './ReadingEstimate.tsx';
import { GROUP_HEADING, originLine, type Card } from '../../domain/discovery/card.ts';
import { canWaitLine, discoveryQueue, nextRound, queueParts, roundPlace } from '../../domain/discovery/queue.ts';
import { cardAnnouncement } from '../../domain/discovery/announce.ts';
import { startCards } from '../../domain/discovery/checklist.ts';
import { inputEdit, type InputCard, type InputValue } from '../../domain/discovery/inputs.ts';
import { answersSource, ANSWER_TO } from '../../domain/discovery/answers.ts';
import { CAP_LINE, canReadWords, canUpdateDraft } from '../../domain/discovery/limits.ts';
import { sessionSummary } from '../../domain/discovery/summary.ts';
import { answeredMeanwhile, meanwhileLine } from '../../domain/questions/meanwhile.ts';
import { resumedLine } from '../../domain/discovery/resumed.ts';
import {
  BUSY_LINE, commitSessionStep, countedReading, countSaved, dropLater, emptyState, FULL_LINE, keepAnswer, keepLater, keysBeingWritten, laterFor, readingsReviewed, readingsStarted, sourcesRead, takingInto, waitingAgainst,
  readState, reviewedReading, savedCount, skip, startedLine, startedReading, tookIntoSource, usedCall, type LaterWords, type SessionStep, type StoredSession,
  dropNoticedWanted, dropRaised, noticedStep, raisedOf, wantedOf, type NoticedWanted,
} from '../../domain/discovery/session.ts';
import { discoveryQuestions, noticeSegments, readNotice, worthNoticing, type NoticeReply, type Said } from '../../domain/discovery/notice.ts';
import {
  cardItem, chooseEdit, confirmedLine, keptLine, readAgainStopped, laterLine, leaveWith, notApplicable, notSavedLine, stageOf, stepsWithWords, updateLabel, updateNote, updateSources, wordsEdit, WORDS,
  answerSaid, descriptionSaid, heldBackSteps, keepWantedEdit, noticeAsked, restKey, restOfAnswer, wishesBesideSteps,
} from '../../domain/discovery/flow.ts';
import { removeStep } from '../../domain/processModel/patch.ts';
import { AnswerBox } from './AnswerFromNotes.tsx';
import { FieldInput } from './InputField.tsx';
import { openCall } from './openCall.ts';
import { CALL_WORDS } from '../../domain/meeting/words.ts';
import { ChangeReview, coarsePatch } from './SourcesStage.tsx';
import { REVIEW_WORDS } from '../../domain/extract/reviewWords.ts';
import { ReadSoFarNote } from './ReadSoFarNote.tsx';
import { archivedSince, archivedSinceLine } from '../../domain/extract/afterTrouble.ts';
import { useVoice, useWorkspaceProvider, voiceProps } from './voice.ts';
import { KeptLine, KeptOnContext, useKeptOn } from './keptOn.tsx';
import { KEPT_LINES } from '../../domain/questions/keptOffers.ts';
import { downloadMeasure, loadRecord, MeasureNote, noteRecord } from './discoveryMeasure.ts';
import { cardEnded, cardShown, corrected, discoveryMeasure, MEASURE_WORDS, noticed, wantedKept, type DiscoveryMeasure, type RecordStep } from '../../domain/discovery/measure.ts';
import { useDiscoveryOpenHere } from './discoveryOpen.ts';
import { announceProcessChanged } from '../processChanged.ts';
import { applyChanges, proposeChanges } from '../../domain/extract/rebase.ts';
import { blockingChanges, refusalKind, refusalLine } from '../../domain/extract/reviewRefused.ts';
import { troubleKind, troubleWords } from '../../domain/site/trouble.ts';
import { Button, cx, ErrorNote, messageOf, Tag } from '../ui.tsx';

const MIN_WORDS = 40;
const MONTH = () => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
const budgetGone = (e: unknown) => e instanceof StoreError && e.code === 'BUDGET_EXCEEDED';

/** The paragraph the demo shows in place of the tab: nothing to press. */
export function DiscoveryDemo() {
  return <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700" data-testid="discovery-demo">{WORDS.demo}</p>;
}

export function DiscoveryPanel({ store, workspace, process, model, sources, onOpenStage }: {
  store: JourneyStore; workspace: Workspace; process: ProcessRow; model: ProcessModel | null; sources: SourceRow[];
  /** Leaves the panel for a stage of the process (the Sources stage, Closing the gaps). */
  onOpenStage: (stage: 'sources' | 'process' | 'gaps') => void;
}) {
  useDiscoveryOpenHere(process.id);
  const voice = useVoice(store, workspace.id);
  // The workspace keeps a person's words from the AI (night of 11 to 12 December 2026, block 1): nothing they say is
  // read or heard here; each place says so in one line, and what is already kept stays kept.
  const keptOn = useKeptOn(store, workspace.id) === true;
  // The session's measure (block 2, night of 11 to 12 December 2026): numbers only, counted in this browser.
  const provider = useWorkspaceProvider(store, workspace.id);
  const [finishedMeasure, setFinishedMeasure] = React.useState<{ m: DiscoveryMeasure; startedAt: string } | null>(null);
  const [session, setSession] = React.useState<StoredSession | null | undefined>(undefined);
  const [run, setRun] = React.useState<ExtractionRow | null | undefined>(undefined);
  const [names, setNames] = React.useState<Record<string, string>>({});
  // Who chooses, kept with every choice as the other screens keep it (review, 24 November 2026).
  const [me, setMe] = React.useState<string | null>(null);
  const who = { me, name: me && names[me] && names[me] !== 'Unnamed member' ? names[me]! : '' };
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [allowanceGone, setAllowanceGone] = React.useState(false);
  const [resumed, setResumed] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const [s, r] = await Promise.all([store.getDiscoverySession(process.id), store.latestExtraction(process.id)]);
    setSession(s);
    setRun(r);
    // A session opened again after the draft changed under it says so once (readiness 1.5); a failed read says nothing.
    if (s?.status === 'open') store.history(process.id).then(h => setResumed(resumedLine(s, h.revisions.find(x => x.state === 'working')?.updatedAt))).catch(() => {});
  }, [store, process.id]);
  React.useEffect(() => { load().catch(e => setError(troubleWords(e))); }, [load]);
  React.useEffect(() => {
    store.listMembers(workspace.id).then(ms => setNames(Object.fromEntries(ms.map(m => [m.userId, m.name])))).catch(() => {});
    store.currentUser().then(u => setMe(u?.id ?? null)).catch(() => {});
  }, [store, workspace.id]);

  // A reading someone else started, which this tab follows (it was refused a second one meanwhile).
  const [following, setFollowing] = React.useState(false);
  // Follow a running reading; once it is done, count it against the session's cap (once).
  const running = Boolean(run && run.status !== 'done' && run.status !== 'failed');
  React.useEffect(() => {
    if (!running) return;
    const t = setInterval(() => { store.latestExtraction(process.id).then(setRun).catch(() => {}); }, 4000);
    return () => clearInterval(t);
  }, [running, store, process.id]);

  const state = session ? readState(session.state) : emptyState();
  /** One step on this browser's record of the open session, for its measure (numbers only). */
  const note = (step: RecordStep) => { if (session?.id) noteRecord(process.id, session.id, step); };
  const measureNow = (finished = false): DiscoveryMeasure | null =>
    session && session.id ? discoveryMeasure(session, readState(session.state), loadRecord(process.id, session.id), { provider, at: new Date().toISOString(), finished }) : null;

  /** The open session, started when the person first does something that needs it. */
  const ensure = async (): Promise<StoredSession> => {
    if (session && session.status === 'open') return session;
    const made = await store.startDiscoverySession(process.id, workspace.id, emptyState());
    const s = made ?? await store.getDiscoverySession(process.id);
    if (!s) throw new Error('The session could not be started. Try again.');
    setSession(s);
    return s;
  };
  /** A step on the session, applied to the server's latest copy with the version it was read at. */
  // `say` is where a refusal is said: the top of the panel, or the card that asked (review, 25 November 2026).
  const commit = async (step: SessionStep, say: Say = setError): Promise<boolean> => {
    await ensure();
    const r = await commitSessionStep({ get: () => store.getDiscoverySession(process.id), save: (id, next, v) => store.saveDiscoverySession(id, next, v) }, step);
    if (r.kind === 'saved') { setSession(r.session); return true; }
    if (r.kind === 'full') say(FULL_LINE);
    else if (r.kind === 'busy') say(BUSY_LINE);
    else { setSession(null); say(FINISHED_LINE); }
    return false;
  };
  React.useEffect(() => {
    if (run?.status === 'done' && session && readingsStarted(readState(session.state)).includes(run.id) && !(readState(session.state).runs as string[] | undefined)?.includes(run.id)) {
      commit(countedReading(run.id, run.tokens ?? 0)).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.id, run?.status, session?.id]);

  /** One edit on the working draft, read again if another page wrote first. */
  // `count`: an answer to a card counts in "Recorded: N answers"; the choices on the opening form do not (guide chat's notes).
  const saveOp = async (op: Op, summary: string, say: Say = setError, count = true): Promise<boolean> => {
    say(null);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const d = await store.startDraft(process.id);
        // Someone else answered or set aside the same question since this screen last read the draft (readiness
        // 1.4): theirs stands, the person is shown it, and the screen reads the draft again.
        const taken = model ? answeredMeanwhile(model, d.model, op) : [];
        if (taken.length) { say(meanwhileLine(taken)); announceProcessChanged(process.id); return false; }
        // Who answered, when and how (3.1), on what this edit answers or leaves with someone.
        const r = stampAnswered(op, { by: me, at: new Date().toISOString() })(d.model);
        if (r.patch.length) await store.savePatch(d.revisionId, d.seq, r.patch, 'user', historyLine(summary, answeredIn(d.model, r.model), (op as HowOp).how));
        if (count) await commit(countSaved).catch(() => {});
        announceProcessChanged(process.id);
        return true;
      } catch (e) {
        if (!(e instanceof StoreError && e.status === 409) || attempt === 1) { say(troubleKind(e) ? troubleWords(e) : notSavedLine(messageOf(e))); return false; }
      }
    }
    return false;
  };

  /** A call of the panel's own (reading an answer, voice), counted against the session's cap. */
  const callAi = async (segments: unknown) => {
    const r = await store.runAiTask(process.workspaceId, answerFromNotes.id, segments as never);
    await commit(usedCall(r.usage)).catch(() => {});
    return r;
  };
  /**
   * Noticing (pull request 5b): what the person said, read for questions about it and for what they want to change.
   * Only their words go; the passages read are kept so they are never sent again. It never stops the session: a
   * call refused or failed simply raises nothing, and the cards by rule go on.
   */
  const noticeSaid = async (said: Said[], against?: ProcessModel) => {
    if (keptOn || !said.some(x => x.text.trim()) || !store.aiAvailable || allowanceGone || !canReadWords(state.use)) return;
    try {
      // What was read is checked against the session as stored now, not as this screen last drew it.
      const latest = readState((await store.getDiscoverySession(process.id))?.state);
      const fresh = said.filter(x => x.text.trim() && !latest.read.includes(x.ref));
      if (!fresh.length || !canReadWords(latest.use)) return;
      const draft = against ?? model ?? emptyModel(process.name);
      const call = noticeSegments(draft, fresh, noticeAsked(draft, latest));
      const r = await store.runAiTask(process.workspaceId, discoveryQuestions.id, call.segments as never);
      await commit(usedCall(r.usage)).catch(() => {});
      const read = readNotice(draft, call, (r.data ?? { questions: [], wanted: [] }) as NoticeReply, { asked: noticeAsked(draft, latest), wantedSoFar: [...wantedOf(latest).map(w => w.excerpt), ...(draft.meta.wanted ?? []).map(w => w.statement)] });
      const known = new Set(raisedOf(latest).map(c => c.key));
      await commit(noticedStep(read.cards, read.wanted, fresh.map(x => x.ref), new Date().toISOString())).catch(() => {});
      note(noticed(((r.data as { questions?: unknown[] } | null)?.questions ?? []).length, read.cards.length, read.wanted.length, new Date().toISOString()));
      const added = read.cards.filter(c => !known.has(c.key)).length;
      // Said on the cards only: on the first reading the raised questions are simply the cards to come.
      if (added && !against) setNotice(n => n ? `${n} ${WORDS.raised(added)}` : WORDS.raised(added));
    } catch (e) { if (budgetGone(e)) setAllowanceGone(true); }
  };
  // The description is noticed once its reading is done, against what that reading understood, so a question
  // names the step it is about; the first reading waits for it before it can start the process (a step the
  // person wants in future must be held back first). A description already read is never sent again.
  const [noticing, setNoticing] = React.useState(false);
  const noticingFor = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (run?.status !== 'done' || !run.model || !session || noticingFor.current === run.id) return;
    const st = readState(session.state);
    if (!readingsStarted(st).includes(run.id)) return;
    const own = sources.filter(x => /^own-\d+$/.test(x.key) && sourcesRead(st, run.id).includes(x.id));
    if (!own.length) return;
    noticingFor.current = run.id;
    const against = model?.steps.length ? model : run.model;
    setNoticing(true);
    (async () => {
      const said = (await Promise.all(own.map(async x => descriptionSaid({ key: x.key, segments: await store.getSourceSegments(x.id) })))).flat();
      await noticeSaid(said, against);
    })().catch(() => {}).finally(() => setNoticing(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.id, run?.status, session?.id, sources]);
  const speak = voiceProps(voice, store, workspace.id);
  const boxVoice: BoxVoice = keptOn ? { voiceLine: KEPT_LINES.voice } : speak.transcribe ? { transcribe: async (audio: string) => { const t = await speak.transcribe!(audio); await commit(usedCall(null)).catch(() => {}); return t; } } : speak;

  /** Reads sources as the Sources stage does, and remembers that this session started it. */
  const read = async (ids: string[]) => {
    let runId: string;
    try { ({ runId } = await store.startExtraction(workspace.id, process.id, ids)); }
    catch (e) {
      // A reading of this process is already under way (one at a time, domain/extract/startLimit.ts): follow it.
      // It is not this session's, so it is not kept as one the session started.
      const under = runUnderWay(e);
      if (!under) throw e;
      setFollowing(true);
      setRun({ id: under, status: 'queued', error: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), model: null });
      return;
    }
    setFollowing(false);
    // The session keeps which sources it read: the browser may not read a run's own list (review, 25 November 2026).
    await commit(startedReading(runId, ids));
    setRun({ id: runId, status: 'queued', error: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), model: null });
  };

  // A load that failed says so, with a way to try again (review, 25 November 2026), never "Opening…" for ever.
  if (session === undefined || run === undefined) {
    if (!error) return <p className="text-sm text-slate-500">Opening Discovery…</p>;
    return (
      <div className="space-y-2" data-testid="discovery-load-failed">
        <ErrorNote message={`Discovery could not be opened: ${error}`} />
        <Button variant="secondary" onClick={() => { setError(null); load().catch(e => setError(troubleWords(e))); }}>Try again</Button>
      </div>
    );
  }

  const hasSteps = Boolean(model?.steps.length);
  const stage = stageOf({ hasSteps, sources: sources.filter(s => !s.archived).length, run: run ?? null });
  const m = model ?? emptyModel(process.name);
  const asksPurpose = offersPurpose(workspace.modules);
  const capped = !canReadWords(state.use);
  const active = sources.filter(s => !s.archived);

  const header = session && session.status === 'open' && (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600" data-testid="discovery-session">
      <span>{startedLine(session.startedBy ? names[session.startedBy] : null, sourceDate(new Date(session.startedAt)))}</span>
      <FinishButton store={store} process={process} session={session} waiting={state.waiting.length} busy={busy}
        onDone={() => { const done = measureNow(true); if (done && session) setFinishedMeasure({ m: done, startedAt: session.startedAt }); setSession(null); setNotice('The session is finished. Start a new one whenever you like.'); }}
        keepAsSource={async () => (await keepWaiting()) !== 'failed'} onError={setError} />
    </div>
  );

  /**
   * The waiting answers become one "Discovery answers" source (review, 25 November 2026). They stay in the session,
   * marked with the source's key, until the source is saved, and only then leave it: closing the tab between the
   * two writes loses nothing, and answers whose source an earlier attempt saved are taken out, never written again.
   * Gives the ids of the answers sources to read.
   */
  async function keepWaiting(): Promise<{ ids: string[] } | 'none' | 'failed'> {
    const s = readState((await store.getDiscoverySession(process.id))?.state);
    const latest = await store.listSources(process.id);
    const { done, pending, doneKeys } = waitingAgainst(s, latest.map(x => x.key));
    const ids = latest.filter(x => doneKeys.includes(x.key)).map(x => x.id);
    if (done.length && !(await commit(tookIntoSource(done)))) return 'failed';
    const src = answersSource(pending, latest.map(x => x.key), sourceDate());
    if (!src) return ids.length ? { ids } : 'none';
    // Refused (full or busy): the line is shown and nothing is written.
    if (!(await commit(takingInto(pending, src.key)))) return 'failed';
    const row = await store.addSource(process.id, { key: src.key, title: src.title, fileName: '', format: 'txt', kind: src.kind, segments: src.segments, inferred: false, warnings: [], byteSize: new TextEncoder().encode(src.segments.map(x => x.text).join('\n')).length });
    announceProcessChanged(process.id);
    // Refused here, the source is saved and the answers still marked: the next update takes them out without writing them again.
    if (!(await commit(tookIntoSource(pending)))) return 'failed';
    return { ids: [...ids, row.id] };
  }

  const update = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const kept = await keepWaiting();
      if (kept === 'failed') return;
      // Answers saved by an earlier update whose reading did not start are read with the new ones (unread.ts).
      const latest = await store.listSources(process.id);
      const fresh = readState((await store.getDiscoverySession(process.id))?.state);
      const unread = unreadAnswers(fresh, session?.startedAt, latest).ids;
      const keptIds = kept === 'none' ? [] : kept.ids;
      const answers = updateReads([], unread, keptIds);
      if (!answers.length) return;
      const base = updateSources(sourcesRead(fresh, run?.id), latest.filter(s => !s.archived), answers[answers.length - 1]!);
      await read(updateReads(base.slice(0, -1), unread, keptIds));
    } catch (e) { if (budgetGone(e)) setAllowanceGone(true); else setError(troubleWords(e)); } finally { setBusy(false); }
  };

  const reviewing = run?.status === 'done' && run.model && hasSteps && readingsStarted(state).includes(run.id) && !readingsReviewed(state).includes(run.id) ? run : null;
  // A source archived after the update read it: the review still offers what came from it, and says so, as Sources does.
  const archivedLine = reviewing ? archivedSinceLine(archivedSince(reviewing.model, sources), 'elsewhere') : null;
  const waiting = state.waiting.length;
  // Answers saved but not read into the draft: the reading of an update did not start (unread.ts).
  const unread = session && session.status === 'open' ? unreadAnswers(state, session.startedAt, sources) : { ids: [], answers: 0 };
  const files = active.filter(s => !/^own-|^ans-/.test(s.key)).length;

  return (
    <KeptOnContext.Provider value={keptOn}>
    <MeasureNote.Provider value={note}>
    <section aria-label="Discovery" data-testid="discovery">
      {header}
      {finishedMeasure && !session && <MeasureButton onDownload={() => downloadMeasure(finishedMeasure.m, finishedMeasure.startedAt)} testId="discovery-finished-measure" />}
      {notice && stage !== 'cards' && <Notice text={notice} />}
      {resumed && <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-700 ring-1 ring-inset ring-slate-200" data-testid="discovery-resumed">{resumed}</p>}
      <ErrorNote message={error} />
      {allowanceGone && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-950 ring-1 ring-inset ring-amber-200" data-testid="discovery-allowance">{WORDS.allowance(MONTH())}</p>}
      {capped && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-950 ring-1 ring-inset ring-amber-200" data-testid="discovery-cap">{CAP_LINE}</p>}

      {stage === 'describe' && (
        <Describe store={store} process={process} m={m} asksPurpose={asksPurpose} boxVoice={boxVoice} capped={!canUpdateDraft(state.use)} busy={busy}
          onSave={async (words, picks) => {
            setBusy(true); setError(null);
            try {
              // The first cards' choices join the process with this Save, never on a click (review, 24 November 2026).
              for (const [card, pick] of picks) {
                const e = chooseEdit(card, m, pick, { ...who, at: new Date().toISOString() });
                if (e && !(await saveOp(e.op, e.summary, setError, false))) return;
              }
              const own = ownWordsSource(words, sources.map(s => s.key), sourceDate());
              const row = await store.addSource(process.id, own);
              announceProcessChanged(process.id);
              // What was said is noticed once this reading is done (5b), from the stored words.
              await read([row.id]);
            } catch (e) { if (budgetGone(e)) setAllowanceGone(true); else setError(troubleWords(e)); } finally { setBusy(false); }
          }}
          onSources={() => onOpenStage('sources')} />
      )}

      {stage === 'reading' && <p role="status" className="rounded-lg bg-sky-50 px-3 py-2 text-sm leading-6 text-sky-950" data-testid="discovery-reading">{hasSteps ? WORDS.updating : WORDS.reading}</p>}
      {stage === 'reading' && following && <p className="text-sm text-slate-600" data-testid="reading-under-way">{IN_PROGRESS_LINE}</p>}

      {stage === 'first' && (
        <FirstReading store={store} process={process} run={run ?? null} lastRead={sourcesRead(state, run?.id)} boxVoice={boxVoice} busy={busy} active={active}
          heldBack={run?.model ? heldBackSteps(m, run.model, state) : []} wishes={run?.model ? wishesBesideSteps(m, run.model, state) : []} noticing={noticing}
          readings={readingsStarted(state).length} stopped={readAgainStopped(state.use)}
          onRead={async ids => { setBusy(true); setError(null); try { await read(ids); } catch (e) { if (budgetGone(e)) setAllowanceGone(true); else setError(troubleWords(e)); } finally { setBusy(false); } }}
          onReadAgain={async ids => {
            // "Read it again" on a reading with no steps: the hourly limit is said in its own box (#258's words);
            // a reading already under way is followed (read); anything else is the panel's error.
            setBusy(true); setError(null);
            try { await read(ids); return null; } catch (e) {
              if (e instanceof StoreError && e.code === 'READINGS_PER_HOUR') return e.message;
              if (budgetGone(e)) setAllowanceGone(true); else setError(troubleWords(e));
              return null;
            } finally { setBusy(false); }
          }}
          onAdd={async words => {
            setBusy(true); setError(null);
            try {
              const row = await store.addSource(process.id, ownWordsSource(words, sources.map(s => s.key), sourceDate()));
              // With no reading left in the session, the words are kept as a source and read at the next reading.
              if (readAgainStopped(state.use)) { setNotice(WORDS.addedNotRead); return; }
              const latest = await store.listSources(process.id);
              await read(updateSources(sourcesRead(state, run?.id), latest.filter(s => !s.archived), row.id));
            } catch (e) { if (budgetGone(e)) setAllowanceGone(true); else setError(troubleWords(e)); } finally { setBusy(false); }
          }}
          onStarted={() => { announceProcessChanged(process.id); if (run) void commit(reviewedReading(run.id)); }} />
      )}

      {stage === 'cards' && (
        <>
          {(waiting > 0 || unread.answers > 0) && !reviewing && (
            <div className="mb-4 space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3" data-testid="discovery-waiting">
              {waiting > 0 && <p className="text-sm text-amber-950">{waiting} {waiting === 1 ? 'answer is' : 'answers are'} not in the draft yet.</p>}
              {unread.answers > 0 && !running && <p className="text-sm text-amber-950" data-testid="discovery-unread">{unreadLine(unread.answers)}</p>}
              {updateNote(active.length + 1, files) && <p className="text-xs text-amber-900">{updateNote(active.length + 1, files)}</p>}
              {/* About what the update's reading will use: the sources the last reading read, the answers saved and not read, and the waiting answers' words (block 2, 10 December 2026). */}
              {!running && store.aiAvailable && !keptOn && <ReadingEstimate store={store} workspaceId={workspace.id}
                sourceIds={[...new Set([...sourcesRead(state, run?.id).filter(id => active.some(a => a.id === id)), ...unread.ids])]}
                extra={waiting > 0 ? [{ passages: waiting, characters: state.waiting.reduce((n, a) => n + a.words.length, 0) }] : []} />}
              {keptOn ? <KeptLine line={KEPT_LINES.update} testId="kept-update" />
                : <Button variant="accent" onClick={update} disabled={busy || running || !canUpdateDraft(state.use)}>{updateLabel(waiting + unread.answers)}</Button>}
            </div>
          )}
          {/* A reading the AI could not do because of a key or the allowance says so, with no "Try again": trying again cannot work (overnight plan, 9 December 2026). */}
          {run?.status === 'failed' && readingsStarted(state).includes(run.id) && <div className="mb-4"><ErrorNote message={failedLine(run.error)} />{canTryAgain(aiFailureKind(undefined, run.error ?? '')) && <Button variant="secondary" onClick={() => { const ids = sourcesRead(state, run.id); void read(ids.length ? ids : active.map(x => x.id)); }}>Try again</Button>}</div>}
          {reviewing && (
            <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4" data-testid="discovery-review">
              <p className="mb-2 text-sm font-semibold text-slate-900">{REVIEW_WORDS.heading}</p>
              {archivedLine && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-950 ring-1 ring-inset ring-amber-200" data-testid="discovery-archived-since">{archivedLine}</p>}
              <ChangeReview store={store} processId={process.id} extracted={reviewing.model!} finishedAt={reviewing.updatedAt} withAnswers
                onApplied={() => { void commit(reviewedReading(reviewing.id)); announceProcessChanged(process.id); }} />
              <button type="button" className="mt-2 text-xs font-medium text-slate-500 underline" onClick={() => void commit(reviewedReading(reviewing.id))}>Close this review</button>
            </div>
          )}
          <WantedNoticed wanted={wantedOf(state)} kept={m.meta.wanted?.length ?? 0} busy={busy}
            onKeep={async w => { if (await saveOp(keepWantedEdit(w).op, keepWantedEdit(w).summary)) { note(wantedKept); await commit(dropNoticedWanted(w.excerpt)); } }}
            onDrop={async w => { await commit(dropNoticedWanted(w.excerpt)); }} />
          <Cards onMeasure={() => { const now = measureNow(); if (now && session) downloadMeasure(now, session.startedAt); }} store={store} process={process} model={m} asksPurpose={asksPurpose} skipped={state.skipped} raised={raisedOf(state)} wishes={wantedOf(state).map(w => w.excerpt)}
            onActed={async card => { const keys = raisedOf(state).filter(r => r.key === card.key || sameTarget(r.target, card.target)).map(r => r.key); if (keys.length) await commit(dropRaised(keys)); }}
            onSaid={(card, words) => { if (worthNoticing(words)) void noticeSaid([answerSaid(card.key, card.question, words, new Date().toISOString())]); }} waitingKeys={state.waiting.map(w => w.key)} keys={[...sources.map(s => s.key), ...keysBeingWritten(state)]}
            capped={capped || allowanceGone} boxVoice={boxVoice} saved={savedCount(state)} later={state.later} who={who} callAi={callAi} saveOp={saveOp} commit={commit}
            onAllowance={() => setAllowanceGone(true)} notice={notice} onNotice={setNotice} onError={setError} onOpenStage={onOpenStage}
            addWords={async (key, question, words) => {
              await store.addSource(process.id, { key, title: `Discovery answers, ${sourceDate()}`, fileName: '', format: 'txt', kind: 'Discovery answers', inferred: false, warnings: [], byteSize: words.length,
                segments: [{ id: `${key}:1`, sourceId: key, kind: 'paragraph', text: words.trim(), locator: { heading: `${ANSWER_TO}${question}`, lineStart: 1 } }] });
            }} />
        </>
      )}
    </section>
    </MeasureNote.Provider>
    </KeptOnContext.Provider>
  );
}

/**
 * What the person wants to change, as noticed in what they said (5b): each statement with its words, Keep (into
 * the record under What you want to change) or Not wanted. Nothing is kept until Keep.
 */
function WantedNoticed({ wanted, kept, busy, onKeep, onDrop }: { wanted: NoticedWanted[]; kept: number; busy: boolean; onKeep: (w: NoticedWanted) => Promise<void>; onDrop: (w: NoticedWanted) => Promise<void> }) {
  const [working, setWorking] = React.useState<string | null>(null);
  if (!wanted.length) return null;
  const act = async (w: NoticedWanted, f: (w: NoticedWanted) => Promise<void>) => { setWorking(w.excerpt); try { await f(w); } finally { setWorking(null); } };
  return (
    <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4" data-testid="discovery-wanted">
      <p className="text-sm font-semibold text-slate-900">What you want to change</p>
      <p className="text-sm text-slate-600">You said these should happen in future. Kept, they stay in The brief under "What you want to change", never as steps of the work done today.{kept ? ` ${kept} kept so far.` : ''}</p>
      <ul className="mt-2 divide-y divide-slate-100">
        {wanted.map(w => (
          <li key={w.excerpt} className="flex flex-wrap items-start justify-between gap-2 py-2" data-testid="discovery-wanted-item">
            <p className="text-sm text-slate-800">“{w.excerpt}”</p>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={busy || working !== null} onClick={() => void act(w, onKeep)}>Keep</Button>
              <Button variant="ghost" disabled={busy || working !== null} onClick={() => void act(w, onDrop)}>Not wanted</Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const sameTarget = (a: Card['target'], b: Card['target']) => a.kind === b.kind && (a.id ?? '') === (b.id ?? '') && (a.field ?? '') === (b.field ?? '');

type BoxVoice = { transcribe?: (audio: string) => Promise<string>; voiceLine?: string };
type Who = { me: string | null; name: string };
type Say = (line: string | null) => void;
const FINISHED_LINE = 'This session was finished. Start a new one to carry on.';

function Choices({ card, value, onChange }: { card: Card; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="sr-only">{card.question}</legend>
      {(card.choices ?? []).map(([v, label]) => (
        <label key={v} className="flex items-center gap-2 text-sm text-slate-800">
          <input type="radio" name={card.key} className="h-4 w-4 accent-[#002C4B]" checked={value === v} onChange={() => onChange(v)} />{label}
        </label>
      ))}
    </fieldset>
  );
}

function Describe({ m, asksPurpose, boxVoice, capped, busy, onSave, onSources }: {
  store: JourneyStore; process: ProcessRow; m: ProcessModel; asksPurpose: boolean; boxVoice: BoxVoice; capped: boolean; busy: boolean;
  onSave: (words: string, picks: [Card, string][]) => void; onSources: () => void;
}) {
  const [words, setWords] = React.useState('');
  const first = startCards(m, { asksPurpose });
  const [picks, setPicks] = React.useState<Record<string, string>>({});
  // Nothing said here can be read: the line, and the way that still works (the Sources stage).
  if (React.useContext(KeptOnContext) === true) return (
    <div className="space-y-4" data-testid="discovery-describe">
      <h3 className="font-display text-lg font-semibold text-slate-900">Tell Ask Avala about the process</h3>
      <KeptLine line={KEPT_LINES.describe} testId="kept-describe" />
      <button type="button" onClick={onSources} className="text-sm font-medium text-[#002C4B] underline decoration-[#FFBC03] decoration-2 underline-offset-4">Add documents on the Sources stage</button>
    </div>
  );
  return (
    <div className="space-y-4" data-testid="discovery-describe">
      <div>
        <h3 className="font-display text-lg font-semibold text-slate-900">Tell Ask Avala about the process</h3>
        <p className="mt-1 text-sm leading-6 text-slate-600">{WORDS.intro}</p>
      </div>
      {first.map(card => (
        <div key={card.key} className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-sm font-semibold text-slate-900">{card.question}</p>
          <div className="mt-2"><Choices card={card} value={picks[card.key] ?? ''} onChange={v => setPicks(p => ({ ...p, [card.key]: v }))} /></div>
          {card.key === 'start:purpose' && picks[card.key] === 'decided' && <p className="mt-2 text-sm text-slate-600" data-testid="discovery-decided">{WORDS.decided}</p>}
        </div>
      ))}
      <AnswerBox label="In your own words" value={words} onChange={setWords} rows={7} sent placeholder="For example: Supplier invoices arrive by email. Someone in accounts payable checks them against the purchase order…" {...boxVoice} />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="accent" disabled={busy || capped || words.trim().length < MIN_WORDS} onClick={() => onSave(words, first.filter(c => picks[c.key]).map(c => [c, picks[c.key]!] as [Card, string]))}>{busy ? 'Saving…' : 'Save and read it'}</Button>
        <span className="text-xs text-slate-500">{words.trim().length < MIN_WORDS ? 'A few sentences at least. Your choices above are saved with it.' : `${WORDS.kept} Your choices above are saved with it.`}</span>
      </div>
      <button type="button" onClick={onSources} className="text-sm font-medium text-[#002C4B] underline decoration-[#FFBC03] decoration-2 underline-offset-4">Have documents too? Add them on the Sources stage.</button>
    </div>
  );
}

function FirstReading({ store, process, run, lastRead, heldBack, wishes, noticing, readings, stopped, boxVoice, busy, active, onRead, onReadAgain, onAdd, onStarted }: {
  store: JourneyStore; process: ProcessRow; run: ExtractionRow | null; lastRead: string[]; boxVoice: BoxVoice; busy: boolean; active: SourceRow[];
  /** Steps whose every quote lies inside what the person said they want in future (5b): not steps of today's work. */
  heldBack: Step[];
  /** What the person wants to change that holds back no step: shown here, before the process is started. */
  wishes: string[];
  /** While what was said is being noticed, the process cannot be started from the reading. */
  noticing: boolean;
  /** Readings this session started, and why another cannot start (the session's cap), or null. */
  readings: number; stopped: string | null;
  onRead: (ids: string[]) => void; onAdd: (words: string) => void; onStarted: () => void;
  /** "Read it again": the hourly limit's words when it was refused for that, else null. */
  onReadAgain: (ids: string[]) => Promise<string | null>;
}) {
  const keptOn = React.useContext(KeptOnContext) === true;
  const [limited, setLimited] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [words, setWords] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [addBack, setAddBack] = React.useState<string[]>([]);
  if (!run || !run.model) {
    return (
      <div className="space-y-2" data-testid="discovery-first">
        {run?.status === 'failed' && <><ErrorNote message={failedLine(run.error)} /><ReadSoFarNote readSoFar={run.readSoFar} sources={active} /></>}
        <p className="text-sm text-slate-700">{active.length} {active.length === 1 ? 'source is' : 'sources are'} ready to read.</p>
        {keptOn ? <KeptLine line={KEPT_LINES.describe} testId="kept-describe" /> : <>
        {store.aiAvailable && <ReadingEstimate store={store} workspaceId={process.workspaceId} sourceIds={lastRead.length ? lastRead : active.map(s => s.id)} />}
        {/* After a failure trying again cannot mend, the button reads the words again without promising it will work. */}
        <Button variant="accent" disabled={busy} onClick={() => onRead(lastRead.length ? lastRead : active.map(s => s.id))}>{run && canTryAgain(aiFailureKind(undefined, run.error ?? '')) ? 'Try again' : 'Read it'}</Button>
        </>}
      </div>
    );
  }
  const held = heldBack.filter(s => !addBack.includes(s.id));
  // The reading without what is held back: the draft starts from today's work only.
  // A step that cannot be taken out (a reading the check refuses) stays in, rather than stopping the screen.
  const extracted = held.reduce((x, s) => { try { return removeStep(x, { stepId: s.id }).model; } catch { return x; } }, run.model!);
  const rows = stepsWithWords(extracted);
  // No step of today's work: the reading found none, or everything it found is what the person wants in future.
  const none = run.model.steps.length === 0;
  const empty = extracted.steps.length === 0;
  const again = () => void onReadAgain(lastRead.length ? lastRead : active.map(s => s.id)).then(setLimited);
  const start = async () => {
    setSaving(true); setError(null);
    // A refused start says in plain words what happened, never the merge's or the database's own line
    // (domain/extract/reviewRefused.ts); nothing was saved, and the reading stays on screen.
    let tried: { model: ProcessModel; set: ReturnType<typeof proposeChanges>; picked: Set<string> } | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const d = await store.startDraft(process.id);
        const set = proposeChanges(d.model, extracted);
        const picked = new Set(set.changes.filter(c => c.defaultSelected).map(c => c.id));
        tried = { model: d.model, set, picked };
        const next = applyChanges(d.model, extracted, picked);
        const patch = coarsePatch(d.model, next);
        if (patch.length) await store.savePatch(d.revisionId, d.seq, patch, 'extraction', 'Model extracted from sources');
        setSaving(false);
        onStarted();
        return;
      } catch (e) {
        if (!(e instanceof StoreError && e.status === 409) || attempt === 1) {
          const kind = refusalKind(e);
          const blocking = kind === 'incomplete' && tried ? blockingChanges(tried.model, extracted, tried.picked, tried.set.changes).map(c => c.label) : [];
          setError(refusalLine(kind, { ticks: false, blocking }));
          setSaving(false);
          return;
        }
      }
    }
  };
  return (
    <div className="space-y-3" data-testid="discovery-first">
      <h3 className="font-display text-lg font-semibold text-slate-900">What I understand so far</h3>
      {empty && (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3" data-testid="discovery-no-steps">
          <p className="text-sm leading-6 text-amber-950">{none ? WORDS.noSteps : WORDS.allHeld}</p>
          {none && readings > 1 && <p className="text-sm leading-6 text-amber-950" data-testid="discovery-no-steps-again">{WORDS.noStepsAgain}</p>}
          {none && stopped && <p className="text-sm leading-6 text-amber-950" data-testid="discovery-readings-used">{stopped}</p>}
          {none && limited && <p role="alert" className="text-sm leading-6 text-amber-950" data-testid="discovery-read-limit">{limited}</p>}
        </div>
      )}
      {!empty && <p className="text-sm leading-6 text-slate-600">From what you said: {extracted.steps.length} {extracted.steps.length === 1 ? 'step' : 'steps'}, {extracted.roles.length} {extracted.roles.length === 1 ? 'role' : 'roles'} and {extracted.systems.length} {extracted.systems.length === 1 ? 'application' : 'applications'}. Each step shows the words it came from.</p>}
      {!empty && <ol className="space-y-2" data-testid="discovery-steps">
        {rows.map((r, i) => (
          <li key={i} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <p className="text-sm font-semibold text-slate-900">{i + 1}. {r.name}</p>
            {(r.role || r.app) && <p className="text-xs text-slate-600">{[r.role, r.app].filter(Boolean).join(' · ')}</p>}
            {r.words && <p className="mt-1 text-sm leading-6 text-slate-700">From your words: “{r.words}”</p>}
          </li>
        ))}
      </ol>}
      {!noticing && wishes.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3" data-testid="discovery-wishes">
          <p className="text-sm text-slate-700">{WORDS.wishes(wishes.length)}</p>
          <ul className="mt-1 space-y-1">{wishes.map(w => <li key={w} className="text-xs text-slate-600">“{w}”</li>)}</ul>
        </div>
      )}
      {heldBack.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3" data-testid="discovery-held-back">
          <p className="text-sm font-semibold text-amber-950">Held back: what you want to change</p>
          <p className="text-sm text-amber-950">You said these should happen in future, so they are not steps of the work done today.</p>
          <ul className="mt-2 space-y-2">
            {heldBack.map(s => (
              <li key={s.id} className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-amber-950">{s.name}</p>
                  {s.sources[0] && <p className="text-xs text-amber-900">“{s.sources[0].excerpt}”</p>}
                </div>
                <Button variant="secondary" aria-pressed={addBack.includes(s.id)} onClick={() => setAddBack(a => (a.includes(s.id) ? a.filter(x => x !== s.id) : [...a, s.id]))}>
                  {addBack.includes(s.id) ? 'Hold it back again' : 'Add it as a step instead'}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {noticing && <p role="status" className="text-sm text-slate-600" data-testid="discovery-noticing">Looking at what you said for questions and for what you want to change…</p>}
      <ErrorNote message={error} />
      <div className="flex flex-wrap items-center gap-2">
        {!empty && <Button variant="accent" onClick={start} disabled={saving || noticing}>Start the process from this</Button>}
        {empty && none && !stopped && !keptOn && <Button variant="accent" onClick={again} disabled={busy}>Read it again</Button>}
        {!keptOn && <Button variant="secondary" onClick={() => setAdding(a => !a)}>Add to what I said</Button>}
      </div>
      {keptOn && <KeptLine line={KEPT_LINES.again} testId="kept-again" />}
      {!empty && <p className="text-xs text-slate-500">It becomes a working draft you can edit. Nothing is approved yet.</p>}
      {adding && !keptOn && (
        <div className="space-y-2">
          <AnswerBox label="What to add" value={words} onChange={setWords} rows={4} sent placeholder="What else happens, who does it, in which application…" {...boxVoice} />
          <Button disabled={busy || words.trim().length < 2} onClick={() => onAdd(words)}>{stopped ? 'Save my words' : 'Save and read it again'}</Button>
        </div>
      )}
    </div>
  );
}

function Cards({ process, model, asksPurpose, skipped, raised, wishes, onActed, onSaid, waitingKeys, keys, capped, boxVoice, saved, later, who, callAi, saveOp, commit, addWords, onAllowance, notice, onNotice, onError, onOpenStage , onMeasure}: {
  /** What the last action recorded, shown just above the card, where the person is looking (guide chat's notes). */
  notice: string | null;
  /** Questions raised from what was said, not yet acted on (5b). */
  raised: Card[]; onActed: (card: Card) => Promise<void>;
  /** What the person said they want to change, still waiting on Keep or Not wanted: questions about it wait too. */
  wishes: string[]; onSaid: (card: Card, words: string) => void;
  store: JourneyStore; process: ProcessRow; model: ProcessModel; asksPurpose: boolean; skipped: string[]; waitingKeys: string[]; keys: string[];
  capped: boolean; boxVoice: BoxVoice; saved: number; later: LaterWords[]; who: Who;
  callAi: (segments: unknown) => Promise<{ data: unknown }>; saveOp: (op: Op, summary: string, say?: Say) => Promise<boolean>; commit: (step: SessionStep, say?: Say) => Promise<boolean>;
  addWords: (key: string, question: string, words: string) => Promise<void>;
  onAllowance: () => void; onNotice: (n: string | null) => void; onError: (e: string | null) => void; onOpenStage: (stage: 'sources' | 'process' | 'gaps') => void;
  /** "Download this session's measure" (numbers only), from where discovery stands. */
  onMeasure?: () => void;
}) {
  const assessment = React.useMemo(() => assessProcess(model), [model]);
  const t = React.useMemo(() => triage(model, assessment), [model, assessment]);
  const wishKey = wishes.join('\n');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = React.useMemo(() => discoveryQueue({ model, assessment, asksPurpose, skipped, triage: t, raised, wishes }).filter(c => !waitingKeys.includes(c.key)), [model, assessment, asksPurpose, skipped, t, waitingKeys, raised, wishKey]);
  // Discovery at size (review of 12 December 2026): the first list and what could change the recommendation first;
  // what can wait until sign-off only once the person chooses to go on (`queueParts`, `canWaitLine`). Kept on this
  // screen only, as the round is, so after a reload the screen offers it again.
  const parts = React.useMemo(() => queueParts(all, model, t), [all, model, t]);
  const [goOn, setGoOn] = React.useState(false);
  const queue = goOn ? all : parts.now;
  const waits = goOn ? 0 : parts.canWait.length;
  // The offer shows once the first part is asked: answered, left with someone or set aside, or every card of it skipped
  // once (a person who skips round the first part is offered the rest too, not sent round again without it).
  const offerWait = waits > 0 && (parts.now.length === 0 || parts.now.every(c => skipped.includes(c.key)));
  // The closing line counts the cards this screen asks, as "Question 1 of N" does.
  const summary = sessionSummary(model, assessment, saved, later.length, queue);
  const [showSummary, setShowSummary] = React.useState(false);
  const card = queue[0];
  // Its place in the round shown: 1, 2, 3 … M in the order the cards come, 1 again when the round comes back
  // (review chat's walk, 1 December 2026). Kept on this screen only, so a reload starts a new round.
  const roundRef = React.useRef<string[] | null>(null);
  const round = React.useMemo(() => (roundRef.current = nextRound(roundRef.current, queue.map(c => c.key))), [queue]);
  const place = card ? roundPlace(round, card.key) : 1;
  // Readiness 7.2: after Skip, Save, Leave it with them or Not applicable, the next card's question takes the focus and
  // is announced once, politely, with its place and group. The first card shown here takes it only when the focus was
  // lost (the button that started the session is gone), so opening the tab does not move it.
  const firstKey = React.useRef(card?.key);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const announce = React.useMemo(() => (card && card.key !== firstKey.current ? cardAnnouncement(place, queue.length, GROUP_HEADING[card.group], card.question) : ''), [card?.key]);
  return (
    <>
      <p className="sr-only" aria-live="polite" data-testid="discovery-announce">{announce}</p>
      {notice && <Notice text={notice} />}
      {offerWait && card && !showSummary && <CanWait line={canWaitLine(model, waits)} onGoOn={() => setGoOn(true)} />}
      {card && !showSummary ? (
        <React.Fragment key={card.key}><CardView card={card} item={cardItem(card, t)} model={model} focusOnShow={card.key !== firstKey.current} n={place} of={queue.length} keys={keys} capped={capped} boxVoice={boxVoice} later={laterFor({ ...emptyState(), later }, card.key)} who={who}
          callAi={callAi} saveOp={saveOp} commit={commit} addWords={addWords} onAllowance={onAllowance} onNotice={onNotice} onError={onError} onOpenStage={onOpenStage} waiting={waitingKeys.length}
          onActed={() => onActed(card)} onSaid={words => onSaid(card, words)} /></React.Fragment>
      ) : (
        <>
          {offerWait && !showSummary && <CanWait line={canWaitLine(model, waits)} onGoOn={() => setGoOn(true)} />}
          <Summary summary={summary} onOpenStage={onOpenStage} onPrepareCall={() => openCall(process.id)} onMeasure={onMeasure} />
        </>
      )}
      {card && <button type="button" className="mt-4 text-sm font-medium text-[#002C4B] underline decoration-[#FFBC03] decoration-2 underline-offset-4" onClick={() => setShowSummary(s => !s)}>{showSummary ? 'Back to the questions' : 'Where discovery stands'}</button>}
    </>
  );
}

/** Once the first part is asked: how many questions can wait until sign-off, and the offer to go on with them. */
function CanWait({ line, onGoOn }: { line: { line: string; button: string }; onGoOn: () => void }) {
  return (
    <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 p-4" data-testid="discovery-can-wait">
      <p className="text-sm leading-6 text-sky-950">{line.line}</p>
      <Button className="mt-3" onClick={onGoOn}>{line.button}</Button>
    </div>
  );
}

function Notice({ text }: { text: string }) {
  return <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="discovery-notice">{text}</p>;
}

/** "Download this session's measure", with its line: numbers only. */
function MeasureButton({ onDownload, testId }: { onDownload: () => void; testId: string }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" data-testid={testId}>
      <Button variant="secondary" onClick={onDownload} aria-describedby={`${testId}-help`}>{MEASURE_WORDS.button}</Button>
      <span id={`${testId}-help`} className="text-xs text-slate-500">{MEASURE_WORDS.help}</span>
    </div>
  );
}

function Summary({ summary, onOpenStage, onPrepareCall, onMeasure }: { summary: ReturnType<typeof sessionSummary>; onOpenStage: (stage: 'sources' | 'process' | 'gaps') => void; onPrepareCall: () => void; onMeasure?: () => void }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4" data-testid="discovery-summary">
      <h3 className="font-display text-lg font-semibold text-slate-900">Where discovery stands</h3>
      <p className="mt-1 text-sm leading-6 text-slate-700">{summary.line}</p>
      <p className="mt-2 text-sm leading-6 text-slate-700">{summary.closing}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => onOpenStage('gaps')}>Send questions to the people who know</Button>
        <Button variant="secondary" onClick={onPrepareCall}>{CALL_WORDS.prepare}</Button>
      </div>
      {/* Package C, C4a: a call with the people who know, from where discovery stands. */}
      <p className="mt-2 text-xs leading-5 text-slate-500" data-testid="discovery-prepare-call">{CALL_WORDS.prepareFromDiscovery}</p>
      {onMeasure && <div className="mt-3"><MeasureButton onDownload={onMeasure} testId="discovery-measure" /></div>}
    </div>
  );
}

function CardView({ card, item, model, focusOnShow, n, of, keys, capped, boxVoice, later, who, callAi, saveOp: saveOnPanel, commit: commitOnPanel, addWords, onAllowance, onNotice, onOpenStage, waiting, onActed, onSaid }: {
  card: Card; item: TriageItem | undefined; model: ProcessModel; n: number; of: number; keys: string[];
  /** Move the focus to the question when the card is shown (readiness 7.2). */
  focusOnShow: boolean; capped: boolean; boxVoice: BoxVoice; waiting: number;
  /** The card was acted on (a raised question leaves the session's list); words were saved (they may be noticed). */
  onActed: () => Promise<void>; onSaid: (words: string) => void;
  /** Words kept on this card to read later: shown again in the box. */
  later: LaterWords | undefined; who: Who;
  callAi: (segments: unknown) => Promise<{ data: unknown }>; saveOp: (op: Op, summary: string, say?: Say) => Promise<boolean>; commit: (step: SessionStep, say?: Say) => Promise<boolean>;
  addWords: (key: string, question: string, words: string) => Promise<void>;
  onAllowance: () => void; onNotice: (n: string | null) => void; onError: (e: string | null) => void; onOpenStage: (stage: 'sources' | 'process' | 'gaps') => void;
}) {
  const keptOn = React.useContext(KeptOnContext) === true;
  // This browser's record for the session's measure (numbers only): the card shown, and how it ends.
  const note = React.useContext(MeasureNote);
  const ended = (how: Parameters<typeof cardEnded>[1]) => note(cardEnded(card.key, how, new Date().toISOString()));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => { note(cardShown(card.key, new Date().toISOString())); }, [card.key]);
  const [text, setText] = React.useState(later?.words ?? '');
  // Any words from the microphone make the answer spoken in the record (3.1).
  const [spoken, setSpoken] = React.useState(false);
  // A refused write is said on the card that asked, in plain words (review, 25 November 2026), not at the top.
  const [refused, setRefused] = React.useState<string | null>(null);
  // Skip on the only card left: said, since nothing else can come up (guide chat's notes).
  const [onlyLeft, setOnlyLeft] = React.useState(false);
  const saveOp = (op: Op, summary: string) => saveOnPanel(op, summary, setRefused);
  const commit = (step: SessionStep) => commitOnPanel(step, setRefused);
  const onError = setRefused;
  const [pick, setPick] = React.useState('');
  const [statuses, setStatuses] = React.useState<Record<number, AccessStatus>>(() => Object.fromEntries((item?.interfaces ?? []).map(x => [x.index, x.access])));
  const [reading, setReading] = React.useState<{ r: Reading; said: string; attempt: 1 | 2; first: string } | null>(null);
  const [followUp, setFollowUp] = React.useState<{ question: string; first: string } | null>(null);
  const [asking, setAsking] = React.useState(false);
  const [asked, setAsked] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [field, setField] = React.useState<InputValue>({});
  // "Someone else" (owner's walk, 28 November 2026): who does it, or which application, when the words did not say one in the process.
  const [named, setNamed] = React.useState<NamedValue>(emptyNamed);
  const ways = item && (item.kind === 'ways' || item.kind === 'access');
  const way = card.answer === 'words' && !item ? 'waits' : card.answer;
  const heading = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (focusOnShow || lost) heading.current?.focus();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const done = (line: string | null, acted = true) => { onNotice(line); if (acted) void onActed(); };
  const run = async (f: () => Promise<void>) => { setBusy(true); onError(null); try { await f(); } catch (e) { if (e instanceof StoreError && e.code === 'BUDGET_EXCEEDED') onAllowance(); else onError(troubleWords(e)); } finally { setBusy(false); } };

  const readWords = () => run(async () => {
    const said = followUp ? interviewAnswer(followUp.first, text) : interviewAnswer(text);
    const { segments, ids } = interviewSegments(model, item!, said);
    const r = await callAi(segments);
    const findings = ((r.data as { answers?: NoteFinding[] } | null)?.answers ?? []);
    const attempt: 1 | 2 = followUp ? 2 : 1;
    const out = readInterview(model, item!, ids, findings, attempt, said);
    if (out.kind === 'followUp') { setFollowUp({ question: out.question, first: said }); setText(''); setReading(null); return; }
    setReading({ r: out, said, attempt, first: followUp?.first ?? '' });
  });
  const saveWords = (r: Extract<Reading, { kind: 'record' | 'confirm' }>) => run(async () => {
    const e = wordsEdit(model, item!, r.proposal, keys);
    if (!e) { onError('This answer cannot be recorded for this question.'); return; }
    if (e.keepWords) await addWords(e.keepWords.key, e.keepWords.question, e.keepWords.words);
    if (await saveOp(answeredHow(e.op, wordsHow(spoken, true)), e.summary)) {
      if (later) await commit(dropLater(card.key));
      // An answer that says more than the passage recorded is kept whole, to read with the update (note 6).
      const said = reading?.said ?? text;
      if (restOfAnswer(said, r.proposal.quote)) await commit(keepAnswer({ key: restKey(card.key), words: said.trim(), question: card.question, at: new Date().toISOString() })).catch(() => false);
      ended('readByAi'); onSaid(said); done(e.line ?? `Recorded: ${r.proposal.display}`);
    }
  });
  const wordsPreview = reading && (reading.r.kind === 'record' || reading.r.kind === 'confirm') ? wordsEdit(model, item!, reading.r.proposal, keys) : null;

  const choose = () => run(async () => {
    if (card.key === 'start:purpose' && pick === 'decided') { if (await commit(skip(card.key))) onNotice(WORDS.decided); return; }
    const e = chooseEdit(card, model, pick, { ...who, at: new Date().toISOString(), item, statuses });
    if (!e) { await commit(skip(card.key)); return; }
    if (await saveOp(answeredHow(e.op, 'typed'), e.summary)) { ended('chosen'); done(null); }
  });
  const keep = () => run(async () => {
    if (await commit(keepAnswer({ key: card.key, words: text.trim(), question: card.question, at: new Date().toISOString() }))) { ended('typed'); onSaid(text); done(keptLine(waiting + 1)); }
  });
  const fieldSave = () => run(async () => {
    const op = inputEdit(card as InputCard, field);
    if (!op) { onError('Fill in the answer first.'); return; }
    if (await saveOp(op, `Discovery: ${card.question}`)) { ended('typed'); done(null); }
  });
  const chosenReady = ways ? Boolean(waysRecordLine(model, item!, { pick, statuses })) : Boolean(pick);
  const showNamed = way === 'words' && takesNamed(item) && (Boolean(followUp) || reading?.r.kind === 'unanswered');
  const namedHeld = showNamed ? confirmedLine(model, item!.target) : null;
  const namedReady = showNamed && !namedHeld && Boolean(buildAnswer(item!, model, named));
  const saveNamed = () => run(async () => {
    const what = namedChoice(item!, model, named)?.name;
    const e = chooseEdit(card, model, named.pick, { ...who, at: new Date().toISOString(), item, named: named.named, words: followUp?.first ?? reading?.said });
    if (!e || !what) { onError('Choose who does it, or type the name.'); return; }
    if (await saveOp(answeredHow(e.op, 'typed'), e.summary)) { ended('chosen'); if (later) await commit(dropLater(card.key)); done(`Recorded: ${what}`); }
  });

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4" data-testid="discovery-card" data-kind={way === 'field' ? (card as InputCard).field.kind : way === 'choose' && ways ? 'ways' : way}>
      <p className="text-xs font-medium text-slate-500">Question {n} of {of} · {GROUP_HEADING[card.group]}</p>
      <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-700" data-testid="discovery-origin">{originLine(card.origin)}</p>
      <h3 ref={heading} tabIndex={-1} className="mt-2 font-display text-lg font-semibold leading-7 text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#002C4B]/40 rounded" data-testid="discovery-question">{card.question}</h3>
      {card.why && <p className="mt-1 text-sm leading-6 text-slate-600">Why it matters: {card.why}</p>}
      {card.updates.length > 0 && <p className="mt-1 text-sm leading-6 text-slate-600">Your answer will update: {card.updates.join(', ')}.</p>}

      <div className="mt-4 space-y-3">
        {way === 'choose' && !ways && <Choices card={card} value={pick} onChange={setPick} />}
        {way === 'choose' && ways && (
          <div className="space-y-2">
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" aria-label="Ways in">
              {item!.interfaces!.map(x => (
                <li key={x.index} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="text-sm text-slate-800">{x.label}</span>
                  <select aria-label={`Status of ${x.label}`} value={statuses[x.index]} onChange={e => { setStatuses({ ...statuses, [x.index]: e.target.value as AccessStatus }); setPick(''); }}
                    className="rounded-lg border border-slate-300 px-2 py-1 text-sm">
                    {ACCESS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </li>
              ))}
            </ul>
            {item!.kind === 'ways' && (
              <button type="button" aria-pressed={pick === NO_WAY_IN} onClick={() => setPick(pick === NO_WAY_IN ? '' : NO_WAY_IN)}
                className={cx('rounded-lg px-3 py-1.5 text-sm font-semibold ring-1 ring-inset', pick === NO_WAY_IN ? 'bg-[#002C4B] text-white ring-[#002C4B]' : 'bg-white text-slate-800 ring-slate-300')}>{NO_WAY_IN_LABEL}</button>
            )}
            {waysMissing({ pick, statuses }) && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status" data-testid="ways-missing">{waysMissing({ pick, statuses })}</p>}
            {waysRecordLine(model, item!, { pick, statuses }) && <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-950" role="status" data-testid="ways-record">{waysRecordLine(model, item!, { pick, statuses })}</p>}
          </div>
        )}
        {way === 'field' && <FieldInput name={card.key} field={(card as InputCard).field} model={model} value={field} onChange={setField} />}
        {way === 'waits' && <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm leading-6 text-sky-950" data-testid="discovery-waits">{WORDS.shapeWaits}</p>}
        {way === 'words' && keptOn && <KeptLine line={KEPT_LINES.card} testId="kept-card" />}
        {((way === 'words' && !keptOn) || way === 'waits') && (
          <>
            {followUp && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-950" data-testid="discovery-follow-up">{followUp.question}</p>}
            {later && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2" data-testid="discovery-later">
                <p className="text-sm text-slate-700">{laterLine(later.at)}</p>
                <Button variant="ghost" disabled={busy} onClick={() => run(async () => { if (await commit(dropLater(card.key))) setText(''); })}>Clear my kept words</Button>
              </div>
            )}
            <AnswerBox label="Or answer in your own words" value={text} onChange={v => { if (reading) note(corrected); setText(v); setReading(null); }} onSpoken={() => setSpoken(true)} rows={3} sent={!keptOn} maxLength={2000} placeholder="Type, or press the microphone and speak" {...boxVoice} />
          </>
        )}
        {reading?.r.kind === 'unanswered' && <p className="text-sm text-slate-700">{reading.r.message}</p>}
        {showNamed && (namedHeld
          ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-950" data-testid="discovery-confirmed">{namedHeld}</p>
          : <NamedChoice item={item!} model={model} value={named} onChange={setNamed} id={`named-${card.key}`} />)}
        {reading && (reading.r.kind === 'record' || reading.r.kind === 'confirm') && (
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2" data-testid="discovery-record">
            <p className="text-sm font-semibold text-sky-950">This will record</p>
            <p className="mt-1 text-sm text-sky-950">{reading.r.proposal.display} <Tag tone={reading.r.kind === 'record' ? 'neutral' : 'warn'}>{reading.r.kind === 'record' ? 'You said it' : 'Inferred: check it'}</Tag></p>
            <p className="mt-1 text-xs text-sky-900">“{reading.r.proposal.quote}”</p>
            {wordsPreview?.line && <p className="mt-2 text-sm text-amber-950" data-testid="discovery-confirmed">{wordsPreview.line}</p>}
            {restOfAnswer(reading.said ?? text, reading.r.proposal.quote) && <p className="mt-2 text-xs text-sky-900" data-testid="discovery-rest">{WORDS.rest(restOfAnswer(reading.said ?? text, reading.r.proposal.quote)!)}</p>}
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {way === 'choose' && <Button onClick={choose} disabled={busy || !chosenReady}>Save</Button>}
        {way === 'field' && <Button onClick={fieldSave} disabled={busy}>Save</Button>}
        {way === 'waits' && <Button onClick={keep} disabled={busy || text.trim().length < 2}>Save</Button>}
        {showNamed && !namedHeld && <Button onClick={saveNamed} disabled={busy || !namedReady}>Save</Button>}
        {way === 'words' && !reading && !keptOn && <Button variant={showNamed ? 'secondary' : undefined} onClick={readWords} disabled={busy || capped || text.trim().length < 2}>Read my answer</Button>}
        {way === 'words' && capped && text.trim().length > 1 && <Button variant="secondary" onClick={() => run(async () => { if (await commit(keepLater({ key: card.key, question: card.question, words: text.trim(), at: new Date().toISOString() }))) done('Your words are kept with this session, to read later.', false); })}>Keep my words to read later</Button>}
        {reading && (reading.r.kind === 'record' || reading.r.kind === 'confirm') && <>
          <Button onClick={() => saveWords(reading.r as Extract<Reading, { kind: 'record' | 'confirm' }>)} disabled={busy}>Save</Button>
          <Button variant="secondary" onClick={() => { note(corrected); setReading(null); }}>Change my answer</Button>
        </>}
        <Button variant="ghost" onClick={() => setAsking(a => !a)}>Not known, ask someone</Button>
        <Button variant="ghost" disabled={busy} onClick={() => run(async () => { const e = notApplicable(card, item); if (await saveOp(answeredHow(e.op, 'typed'), e.summary)) { ended('notApplicable'); if (later) await commit(dropLater(card.key)); done(null); } })}>Not applicable</Button>
        <Button variant="ghost" disabled={busy} onClick={() => { if (of === 1) { setOnlyLeft(true); return; } void run(async () => { if (await commit(skip(card.key))) ended('skipped'); }); }}>Skip</Button>
      </div>
      {onlyLeft && <p role="status" className="mt-3 text-sm text-slate-600" data-testid="discovery-only-left">{WORDS.onlyLeft}</p>}
      {asking && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-sm font-medium text-slate-700">Who would know?
            <input value={asked} onChange={e => setAsked(e.target.value)} maxLength={120} className="mt-1 block rounded-lg border border-slate-300 px-3 py-1.5 text-sm" />
          </label>
          <Button disabled={busy || !asked.trim()} onClick={() => run(async () => { const e = leaveWith(card, item, asked); if (e && await saveOp(e.op, e.summary)) { ended('leftWithSomeone'); if (later) await commit(dropLater(card.key)); done(e.line ?? null); } })}>Leave it with them</Button>
        </div>
      )}
      {refused && <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-950 ring-1 ring-inset ring-amber-200" data-testid="discovery-card-refused">{refused}</p>}
      <p className="mt-3 text-xs text-slate-500">{WORDS.nothing}</p>
    </article>
  );
}

function FinishButton({ store, process, session, waiting, busy, onDone, keepAsSource, onError }: {
  store: JourneyStore; process: ProcessRow; session: StoredSession; waiting: number; busy: boolean;
  onDone: () => void; keepAsSource: () => Promise<boolean>; onError: (e: string | null) => void;
}) {
  const [asking, setAsking] = React.useState(false);
  const finish = async (keep: boolean) => {
    onError(null);
    try {
      // A session is finished only once its waiting answers are safely in a source.
      if (keep && !(await keepAsSource())) return;
      for (let i = 0; i < 3; i++) {
        const s = await store.getDiscoverySession(process.id);
        if (!s) { onDone(); return; }
        const r = await store.finishDiscoverySession(s.id, s.version);
        if (r !== 'stale') { onDone(); return; }
      }
      onError(BUSY_LINE);
    } catch (e) { onError(troubleWords(e)); }
  };
  if (asking) return (
    <span className="flex flex-wrap items-center gap-2" data-testid="discovery-finish-ask">
      <span>{waiting} {waiting === 1 ? 'answer is' : 'answers are'} not in the draft yet.</span>
      <Button variant="secondary" disabled={busy} onClick={() => void finish(true)}>Keep them as a source and finish</Button>
      <Button variant="ghost" onClick={() => setAsking(false)}>Update the draft first</Button>
    </span>
  );
  return <Button variant="ghost" disabled={busy || session.id === ''} onClick={() => (waiting > 0 ? setAsking(true) : void finish(false))}>Finish</Button>;
}
