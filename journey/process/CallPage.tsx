// The call page (package C, C3b; plan `claude/package-c-c3-plan-28-nov.md`, and revision 2 of the package C plan,
// sections 3 to 5), at /process/{id}/call in a window of its own, without the top bar. It opens on a call not
// finished on this device ("Continue · Discard"), else on the briefing; Start opens the panel; End reads the notes
// once more and opens the review; Save writes one "Call notes" source and one edit of the record. Nothing is written
// to the server before Save, and the call is kept on this device only (callNotes.ts).
import { answeredHow } from '../../domain/questions/answered.ts';
import React from 'react';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { triage as triageOf } from '../../domain/questions/triage.ts';
import { offersPurpose } from '../../domain/plan/purpose.ts';
import { meetingResult } from '../../domain/questions/result.ts';
import { readState } from '../../domain/discovery/session.ts';
import { stagesForProcess } from '../../domain/plan/purpose.ts';
import { GAPS_MARK, questionsLanding } from '../../domain/work/home.ts';
import type { StageId } from '../../domain/workspace/route.ts';
import { buildBriefing } from '../../domain/meeting/briefing.ts';
import { addDraftAtEnd, addNote, continueCall, editNote, keepDraft, meetingIsOver, mergeCalls, newCall, notesFile, notesFileName, removeNote, unfinishedLine, type CallState } from '../../domain/meeting/kept.ts';
import { askedList, askNow, dismissFound, leaveWithName, markAsked, readingDue, skipQuestion, type Readings } from '../../domain/meeting/panel.ts';
import { askedNotListed, buildReview, callNotesSource, type SaveChoice } from '../../domain/meeting/review.ts';
import { saveCall, savedBy } from '../../domain/meeting/save.ts';
import { callAsked } from '../../domain/meeting/asked.ts';
import { CALL_WORDS as W, day, nextMonthName } from '../../domain/meeting/words.ts';
import type { JourneyStore, Me, RevisionRow, SourceRow, Workspace } from '../store/types.ts';
import { Button, CARD, cx, troubleOf as messageOf, troubleOf, Spinner } from '../ui.tsx';
import { useModelEditor } from './useModelEditor.ts';
import { useVoice, useWorkspaceProvider, voiceProps } from './voice.ts';
import { notMeasuredFor } from '../../domain/meeting/measured.ts';
import { callMeasure, MEASURE_WORDS, measureFileName, measureJson, noteShown, type CallMeasure } from '../../domain/meeting/measure.ts';
import { CallBriefing, type BriefingChoices } from './CallBriefing.tsx';
import { CallPanel, type ReadStatus } from './CallPanel.tsx';
import { CallReview } from './CallReview.tsx';
import { useProcessChanged } from '../processChanged.ts';
import { aiDownAfter, aiDownWordsAfter, followOtherTab, forgetCall, keepCall, loadCall, withOtherTab, minuteLimitLine, readingsAfter, runEnd, runReading, runRest, runTranscript } from './callNotes.ts';
import { AskOnlyPanel } from './AskOnlyPanel.tsx';
import { CallTranscriptBox, type TranscriptStatus } from './CallTranscript.tsx';
import { hasNotes } from '../../domain/meeting/signOut.ts';
import { TRANSCRIPT_ACCEPT, afterSaveCall, askOnlyOpening, dropTranscript, prepareTranscript, transcriptAnswered, transcriptEstimate, transcriptFileRefusal, transcriptFromFile } from '../../domain/meeting/transcript.ts';
import { endQuestions } from '../../domain/meeting/panel.ts';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import { readingFailedLine } from '../../domain/questions/several.ts';
import { StoreError } from '../store/types.ts';
import { restEstimate, roomForRest } from '../../domain/meeting/panel.ts';
import { endReadOf, type EndRead } from '../../domain/meeting/readFailures.ts';
import { readRecording, recordingFits, RECORDING_MARK, RECORDING_WORDS, SAMPLE_CALL_URL, type Recording } from '../../domain/meeting/recorded.ts';
import { inDemo } from './openCall.ts';
import { RecordedCall } from './RecordedCall.tsx';

const ZONE = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
const nowIso = () => new Date().toISOString();

interface Loaded {
  name: string; workspace: Workspace; model: ProcessModel; working: { id: string; seq: number } | null;
  sources: SourceRow[]; session: ReturnType<typeof readState> | null; myName: string;
}

/** The record as it stands now (the working draft, else the approved revision); null when it cannot be read. */
async function readRecordNow(store: JourneyStore, processId: string): Promise<ProcessModel | null> {
  try {
    const revisions = await store.listRevisions(processId);
    const current = revisions.find((r: RevisionRow) => r.state === 'working') ?? revisions.find((r: RevisionRow) => r.state === 'approved');
    return current ? await store.getModel(current.id) : null;
  } catch { return null; }
}

async function load(store: JourneyStore, processId: string, me: Me): Promise<Loaded | string> {
  const process = await store.getProcess(processId);
  if (!process) return 'This process could not be found, or you are not a member of its workspace.';
  const [revisions, workspaces, sources, session, members] = await Promise.all([
    store.listRevisions(processId), store.listWorkspaces(), store.listSources(processId),
    store.getDiscoverySession(processId).catch(() => null), store.listMembers(process.workspaceId).catch(() => []),
  ]);
  const workspace = workspaces.find(w => w.id === process.workspaceId);
  if (!workspace) return 'This process could not be found, or you are not a member of its workspace.';
  const current = revisions.find((r: RevisionRow) => r.state === 'working') ?? revisions.find((r: RevisionRow) => r.state === 'approved');
  const model = current ? await store.getModel(current.id) : null;
  if (!model) return 'This process has no record to prepare a call from yet.';
  const working = revisions.find((r: RevisionRow) => r.state === 'working');
  const mine = members.find(m => m.userId === me.id)?.name;
  return {
    name: process.name, workspace, model, working: working ? { id: working.id, seq: working.seq } : null, sources: sources.filter(s => !s.archived),
    session: session ? readState(session.state) : null, myName: mine && mine !== 'Unnamed member' ? mine : '',
  };
}

/**
 * `stageHref` gives the address of one of the process's stages, under the prefix the journey runs under; the call's
 * links open it in the main window when there is one (the window that opened this one), else here.
 */
/** After Save, focus starts on what was saved (readiness plan 7.4). */
function FocusedLine({ children }: { children: React.ReactNode }) {
  const ref = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => { ref.current?.focus(); }, []);
  return <p ref={ref} tabIndex={-1} role="status" className="text-base font-semibold text-slate-900 outline-none" data-testid="saved-line">{children}</p>;
}

/** What the saved screen says: what Save recorded, else what it kept. */
function savedLine(counts: { answers: number; kept: number; left: number; wanted?: number }, result: string, keys: { notes: string | null; transcript: string | null }): string {
  const any = counts.answers || counts.kept || counts.left || counts.wanted;
  if (any || keys.notes) return W.saved(counts, result);
  return keys.transcript ? `${W.savedTranscript} ${result}.` : `${W.savedNothing} ${result}.`;
}

/** "Add the meeting's transcript" on the saved screen: a file chooser behind a button. */
function AfterSaveTranscript({ busy, onAdd }: { busy: boolean; onAdd: (f: File) => void }) {
  const input = React.useRef<HTMLInputElement>(null);
  return <>
    <input ref={input} type="file" accept={TRANSCRIPT_ACCEPT} className="sr-only" aria-label={W.addTranscript} data-testid="transcript-file"
      onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onAdd(f); }} />
    <div className="mt-2"><Button variant="secondary" disabled={busy} className="min-h-11" onClick={() => input.current?.click()} data-testid="add-transcript">{W.addTranscript}</Button></div>
  </>;
}

/** Opens an address in the main window, when it opened this one, so the call's window stays where it is. */
const openThere = (href: string) => {
  const main = window.opener && !window.opener.closed ? window.opener as Window : null;
  if (main) { main.location.href = href; main.focus(); } else window.location.href = href;
};

export function CallPage({ store, processId, me, stageHref }: { store: JourneyStore; processId: string; me: Me; stageHref: (stage: StageId) => string }) {
  const [loaded, setLoaded] = React.useState<Loaded | string | null>(null);
  const reload = React.useCallback(() => { load(store, processId, me).then(setLoaded).catch(e => setLoaded(messageOf(e))); }, [store, processId, me]);
  React.useEffect(reload, [reload]);
  useProcessChanged(processId, reload);
  // The demo's recorded sample call (domain/meeting/recorded.ts): read in the demo only, offered only on the process
  // it was written for. The address's mark opens the page on it.
  const demo = store.kind === 'demo' && inDemo();
  const [rec, setRec] = React.useState<Recording | null | 'loading'>(demo ? 'loading' : null);
  const [playing, setPlaying] = React.useState(() => typeof location !== 'undefined' && new URLSearchParams(location.search).get(RECORDING_MARK.name) === RECORDING_MARK.value);
  React.useEffect(() => {
    if (!demo) return;
    let live = true;
    fetch(SAMPLE_CALL_URL).then(r => (r.ok ? r.json() : null)).then(raw => { if (live) setRec(readRecording(raw)); }).catch(() => { if (live) setRec(null); });
    return () => { live = false; };
  }, [demo]);
  if (loaded === null || (playing && rec === 'loading')) return <Spinner />;
  if (typeof loaded === 'string') return <main className="mx-auto max-w-3xl px-6 py-10"><p className="text-sm text-slate-700">{loaded}</p></main>;
  const fits = rec && rec !== 'loading' && recordingFits(rec, { id: processId, name: loaded.name }) ? rec : null;
  const landing = questionsLanding(stagesForProcess(loaded.workspace.modules, loaded.model));
  const toQuestions = () => openThere(`${stageHref(landing.stage)}${landing.gaps ? `?${GAPS_MARK.name}=${GAPS_MARK.value}` : ''}`);
  if (playing && fits) return (
    <main className="mx-auto max-w-3xl px-6 py-8" data-testid="recorded-call">
      <RecordedCall rec={fits} processId={processId} name={loaded.name} model={loaded.model} sources={loaded.sources.length}
        asksPurpose={offersPurpose(loaded.workspace.modules)} onBack={toQuestions} onOpenFiles={toQuestions} />
    </main>
  );
  const card = fits ? (
    <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-5 py-4" data-testid="recording-card">
      <div className="max-w-xl">
        <h2 className="font-display text-base font-semibold text-slate-900">{RECORDING_WORDS.cardHeading}</h2>
        <p className="mt-0.5 text-sm text-slate-700">{RECORDING_WORDS.cardLine}</p>
      </div>
      <Button variant="accent" onClick={() => setPlaying(true)} data-testid="play-recording">{RECORDING_WORDS.play}</Button>
    </section>
  ) : null;
  return <Call store={store} processId={processId} me={me} data={loaded} onReload={reload} stageHref={stageHref} recordingCard={card} />;
}

function Call({ store, processId, me, data, onReload, stageHref, recordingCard = null }: { store: JourneyStore; processId: string; me: Me; data: Loaded; onReload: () => void; stageHref: (stage: StageId) => string; recordingCard?: React.ReactNode }) {
  const editor = useModelEditor(store, processId, { model: data.model, working: data.working }, onReload);
  const model = editor.model;
  const canEdit = data.workspace.role !== 'viewer';
  const voice = useVoice(store, data.workspace.id);
  const provider = useWorkspaceProvider(store, data.workspace.id);
  const assessment = React.useMemo(() => assessProcess(model), [model]);
  const triage = React.useMemo(() => triageOf(model, assessment), [model, assessment]);
  const asksPurpose = offersPurpose(data.workspace.modules);
  const [call, setCallState] = React.useState<CallState | null>(() => loadCall(processId));
  const [view, setView] = React.useState<'unfinished' | 'briefing' | 'panel' | 'review' | 'saved'>(() => (loadCall(processId) ? 'unfinished' : 'briefing'));
  const [choices, setChoices] = React.useState<BriefingChoices>({ attendees: [], minutes: 30, arranged: { order: [], leftOut: [] }, own: [] });
  const [readingsAsRead, setReadings] = React.useState<Readings>(store.aiAvailable ? 'ok' : 'noAi');
  // Whether the workspace keeps notes away from the AI (domain/ai/keepFromAi.ts; night of 11 to 12 December 2026,
  // block 1): read once for the page, a failed read counting as on, as the readings do (keptSources.ts). Until it is
  // known, no reading starts. With it on, no reading is made, no microphone is offered, and the screens say why.
  const [kept, setKept] = React.useState<boolean | null>(store.aiAvailable ? null : false);
  React.useEffect(() => {
    if (!store.aiAvailable) return;
    let live = true;
    store.getKeepFromAi(data.workspace.id).then(k => { if (live) setKept(k.on); }, () => { if (live) setKept(true); });
    return () => { live = false; };
  }, [store, data.workspace.id]);
  const readings: Readings = kept ? 'kept' : readingsAsRead;
  const [status, setStatus] = React.useState<ReadStatus>(null);
  // Readings that failed in a row, and when the last good one ended (readiness plan 1.1); for this page only.
  const inRow = React.useRef(0);
  const lastGood = React.useRef<string | null>(null);
  const [now, setNow] = React.useState(nowIso);
  const [ending, setEnding] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [limited, setLimited] = React.useState<number | null>(null);
  const [noticeFailed, setNoticeFailed] = React.useState(false);
  // How far the end reading read the notes, and the usual words when it failed because the AI is unavailable.
  const [endRead, setEndRead] = React.useState<EndRead>('read');
  const [endDown, setEndDown] = React.useState<string | null>(null);
  // The record as it stands at End, read again (readiness plan 1.5): a question someone answered since is not ticked.
  const [recordNow, setRecordNow] = React.useState<ProcessModel | null>(null);
  // Past 60 questions (readiness plan 5.4): what the end reading read, so "Read the other N" reads the rest.
  const [rest, setRest] = React.useState<{ keys: Set<string>; left: number; read: number; tokens: number } | null>(null);
  const [savedKey, setSavedKey] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ReturnType<typeof meetingResult> | null>(null);
  const [recorded, setRecorded] = React.useState({ answers: 0, kept: 0, left: 0 });
  // The draft this call opened on was approved by someone else while the call ran: said after Save.
  const [approvedMeanwhile, setApprovedMeanwhile] = React.useState(false);
  // The "Call measure" as saved, for its download after Save (numbers only, domain/meeting/measure.ts).
  const [savedMeasure, setSavedMeasure] = React.useState<CallMeasure | null>(null);
  // The meeting's transcript (block 1 of 12 to 13 December 2026): what its last press came to, the transcript's source
  // kept by a Save whose edit then failed (reused, never kept twice), and the call as saved, for a transcript added after.
  const [tStatus, setTStatus] = React.useState<TranscriptStatus>({ kind: 'idle' });
  const [savedTranscriptKey, setSavedTranscriptKey] = React.useState<string | null>(null);
  const savedCall = React.useRef<CallState | null>(null);
  const [savedKeys, setSavedKeys] = React.useState<{ notes: string | null; transcript: string | null }>({ notes: null, transcript: null });
  const savedStart = React.useRef<string | null>(null);
  const latest = React.useRef<CallState | null>(call);
  const reading = React.useRef(false);

  const setCall = React.useCallback((f: (s: CallState) => CallState) => {
    const cur = latest.current;
    if (!cur) return;
    const next = f(cur);
    latest.current = next;
    setCallState(next);
    keepCall(next);
  }, []);

  // A call open in two tabs: the other tab's notes join this one as it keeps them (overnight plan, round 2).
  React.useEffect(() => followOtherTab(processId, theirs => {
    const cur = latest.current;
    if (!cur || cur.startedAt !== theirs.startedAt || Date.parse(theirs.changedAt) <= Date.parse(cur.changedAt)) return;
    const next = mergeCalls(cur, theirs);
    latest.current = next;
    setCallState(next);
  }), [processId]);

  // The briefing, from the call's own choices once one is running, else from the briefing's.
  const using = call ? { attendees: call.attendees, minutes: call.minutes, arranged: call.arranged, own: call.own } : choices;
  const waiting = data.session?.waiting.length ?? 0;
  const briefing = React.useMemo(() => buildBriefing({ model, assessment, asksPurpose, attendees: using.attendees, minutes: using.minutes, arranged: using.arranged, own: using.own, sources: data.sources.length, waitingInDiscovery: waiting, triage }),
    [model, assessment, asksPurpose, using.attendees, using.minutes, using.arranged, using.own, data.sources.length, waiting, triage]);
  const list = React.useMemo(() => [...briefing.forCall, ...briefing.ifTime], [briefing]);
  const asked = React.useMemo(() => callAsked(model, data.session), [model, data.session]);
  const ctx = { model, list, triage, asked, timeZone: ZONE };
  // The main window, when it opened this one: the call's links open there, so the call stays where it is.
  const openThere = (href: string) => {
    const main = window.opener && !window.opener.closed ? window.opener as Window : null;
    if (main) { main.location.href = href; main.focus(); } else window.location.href = href;
  };
  const landing = questionsLanding(stagesForProcess(data.workspace.modules, model));
  const onOpenFiles = () => openThere(`${stageHref(landing.stage)}${landing.gaps ? `?${GAPS_MARK.name}=${GAPS_MARK.value}` : ''}`);
  const onReadIntoDraft = () => openThere(stageHref('sources'));

  // The minute readings: due when a note is added and a minute has passed, at once while the panel is checking.
  const read = React.useCallback(async (manual: boolean) => {
    const s = latest.current;
    if (!s || reading.current || readings !== 'ok' || kept === null) return;
    const at = nowIso();
    if (!readingDue(s, at, manual, { list, triage })) return;
    reading.current = true;
    setStatus({ kind: 'reading' });
    let failed: unknown = null;
    // The AI-unavailable words from whichever of the reading's calls met them (both meet the same key in use).
    let downSeen: string | null = null;
    try {
      // The Discovery session is read again before each reading, so a question asked there in another tab counts.
      const session = await store.getDiscoverySession(processId).catch(() => null);
      const askedNow = session ? callAsked(model, readState(session.state)) : ctx.asked;
      const apply = await runReading(store, data.workspace.id, s, { ...ctx, asked: askedNow, now: at, at: nowIso }, e => { failed = failed ?? e; downSeen = downSeen ?? aiDownAfter(e); });
      setCall(apply);
      const stop = failed ? readingsAfter(failed) : null;
      if (stop) setReadings(stop);
      const minute = failed ? minuteLimitLine(failed) : null;
      const down = minute ? null : downSeen;
      const at2 = nowIso();
      if (failed) inRow.current += 1; else { inRow.current = 0; lastGood.current = at2; }
      const row = { inRow: inRow.current, lastGood: lastGood.current };
      setStatus(minute ? { kind: 'minute', line: minute, ...row } : down ? { kind: 'down', line: down, ...row } : failed ? { kind: 'failed', ...row } : { kind: 'read', at: at2 });
    } finally { reading.current = false; }
  }, [store, data.workspace.id, readings, list, triage, ctx.asked, model, setCall]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    if (view !== 'panel') return;
    const t = window.setInterval(() => { setNow(nowIso()); void read(false); }, 5_000);
    return () => window.clearInterval(t);
  }, [view, read]);

  // Closing the window with notes not saved: the browser's own question.
  React.useEffect(() => {
    if (view !== 'panel' && view !== 'review') return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [view]);

  const downloadMeasure = (m: CallMeasure, startedAt: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([measureJson(m)], { type: 'application/json;charset=utf-8' }));
    a.download = measureFileName({ startedAt });
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const download = () => {
    const s = latest.current;
    if (!s) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([notesFile(s, ZONE)], { type: 'text/plain;charset=utf-8' }));
    a.download = notesFileName(data.name, s, ZONE);
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const discard = () => {
    if (!window.confirm(W.discardAsk)) return;
    forgetCall(processId); latest.current = null; setCallState(null); setView('briefing');
  };
  const start = () => {
    const s = newCall({ processId, at: nowIso(), attendees: choices.attendees, minutes: choices.minutes, arranged: choices.arranged, own: choices.own, askOnly: Boolean(choices.askOnly) });
    latest.current = s; setCallState(s); keepCall(s); setView('panel');
  };
  const end = async () => {
    // Words still in the notes box are the last note: nothing typed is lost at End (overnight plan of 13 December 2026).
    const s = latest.current ? addDraftAtEnd(withOtherTab(latest.current), nowIso()) : null;
    if (!s) return;
    setBusy(true); setError(null);
    try {
      setRecordNow(await readRecordNow(store, processId));
      if (!s.askOnly && readings === 'ok' && kept === false) {
        let failed: unknown = null;
        let down: string | null = null;
        const r = await runEnd(store, data.workspace.id, s, { model, list, triage, asked, timeZone: ZONE, at: nowIso() }, e => { failed = failed ?? e; down = down ?? aiDownWordsAfter(e); });
        latest.current = r.call; setCallState(r.call); keepCall(r.call);
        setLimited(r.total > r.read ? r.read : null);
        setRest(r.total > r.read ? { keys: new Set(r.keys), left: r.total - r.read, read: r.read, tokens: Math.max(0, r.call.use.tokens - s.use.tokens) } : null);
        setNoticeFailed(r.noticeFailed);
        setEndRead(endReadOf(r.endFailed));
        setEndDown(down);
        const stop = failed ? readingsAfter(failed) : null;
        if (stop) setReadings(stop);
      } else {
        // No reading could run: the month's allowance is used up, or the workspace keeps notes away from the AI (the
        // demo, with no AI, has its own line). An "Ask only" call has no notes to read: its review asks for the transcript.
        setEndRead(s.askOnly ? 'read' : endReadOf(null, readings !== 'noAi'));
        setEndDown(null);
        const ended = { ...s, endedAt: nowIso(), changedAt: nowIso() };
        latest.current = ended; setCallState(ended); keepCall(ended);
      }
      setEnding(false); setView('review');
    } finally { setBusy(false); }
  };
  const readRest = async () => {
    const s = latest.current;
    if (!s || !rest || readings !== 'ok' || kept !== false) return;
    setBusy(true); setError(null);
    try {
      let failed: unknown = null;
      let down: string | null = null;
      const r = await runRest(store, data.workspace.id, s, { model, list, triage, at: nowIso() }, rest.keys, e => { failed = failed ?? e; down = down ?? aiDownWordsAfter(e); });
      latest.current = r.call; setCallState(r.call); keepCall(r.call);
      const read = rest.read + r.read;
      setLimited(r.left > 0 ? read : null);
      setRest(r.left > 0 ? { keys: new Set([...rest.keys, ...r.keys]), left: r.left, read, tokens: rest.tokens + Math.max(0, r.call.use.tokens - s.use.tokens) } : null);
      if (r.endFailed.failed) setEndRead('partly');
      if (down) setEndDown(down);
      const stop = failed ? readingsAfter(failed) : null;
      if (stop) setReadings(stop);
    } finally { setBusy(false); }
  };
  const save = async (choice: SaveChoice) => {
    const s = latest.current ? withOtherTab(latest.current) : null;
    if (!s) return;
    setBusy(true); setError(null);
    const rctx = { model, list, triage, timeZone: ZONE, recordNow };
    try {
      // The keys taken now, read at each press, not when the call opened: another call on this process, or answers from
      // notes, may have taken the next one meanwhile, and the notes' source would be refused on every press (overnight
      // plan of 13 December 2026, block 1). The keys read when the call opened count too.
      const keysNow = await store.listSources(processId).catch(() => []);
      const takenKeys = [...new Set([...data.sources.map(x => x.key), ...keysNow.map(x => x.key)])];
      // The notes are kept as a source first, then the one edit (domain/meeting/save.ts); a retry reuses that source.
      const r = await saveCall({
        s, review: buildReview(s, rctx), choice, ctx: rctx, takenKeys, keptKey: savedKey, keptTranscript: savedTranscriptKey,
        by: { id: me.id, name: data.myName }, endedAt: s.endedAt ?? nowIso(), at: nowIso(), date: day(s.startedAt, ZONE),
      }, {
        addSource: async src => { await store.addSource(processId, { key: src.key, title: src.title, fileName: src.fileName ?? '', format: 'txt', kind: src.kind, segments: src.segments, inferred: false, warnings: [], byteSize: src.byteSize }); },
        addTranscript: async src => { await store.addSource(processId, { key: src.key, title: src.title, fileName: src.fileName, format: src.format, kind: src.kind, segments: src.segments, inferred: false, warnings: src.warnings, byteSize: src.byteSize }); },
        apply: async (op, summary) => {
          // The record as saved: the editor's own state is not yet updated inside this handler.
          let after: ProcessModel | null = null;
          const ok = await editor.apply(answeredHow(m => { const x = op(m); after = x.model; return x; }, 'call'), summary);
          return ok && after ? { model: after } : { error: null };
        },
      });
      if (r.key) setSavedKey(r.key);
      if (r.transcriptKey) setSavedTranscriptKey(r.transcriptKey);
      if (r.ok === false) { setError(r.error); return; }
      const measure = callMeasure(s, { review: buildReview(s, rctx), ticked: choice.ticked, saved: true, provider, at: nowIso() });
      // A transcript added after Save: the call's own measure stays as it was saved, with the transcript's numbers.
      if (s.afterSave) setSavedMeasure(m => (m ? { ...m, transcript: measure.transcript } : measure));
      else { savedStart.current = s.startedAt; setSavedMeasure(measure); }
      savedCall.current = s;
      setSavedKeys({ notes: r.key, transcript: r.transcriptKey });
      setSavedKey(null); setSavedTranscriptKey(null); setTStatus({ kind: 'idle' });
      forgetCall(processId); latest.current = null; setCallState(null);
      setResult(meetingResult(r.before, r.after));
      setRecorded(r.counts);
      const opened = data.working?.id;
      if (opened) setApprovedMeanwhile(await store.listRevisions(processId).then(rs => rs.some(x => x.id === opened && x.state !== 'working')).catch(() => false));
      setView('saved');
    } finally { setBusy(false); }
  };

  // ------------------------------------------------ the meeting's transcript (block 1 of 12 to 13 December 2026)
  const canRead = readings === 'ok' && kept === false;
  /** Why the transcript is not read now, in words: the workspace's choice, the demo, or the month's allowance. */
  const notReadLine = (): TranscriptStatus | null =>
    readings === 'kept' || kept ? { kind: 'line', line: W.transcriptKept } : readings === 'noAi' ? { kind: 'line', line: W.transcriptNoAi } : readings === 'allowance' ? { kind: 'line', line: W.transcriptAllowance(nextMonthName(nowIso())), warn: true } : null;
  const readTranscript = async () => {
    const s = latest.current;
    if (!s?.transcript || !canRead) return;
    const prep = prepareTranscript(s, { model, list, triage });
    if (!prep) { setTStatus({ kind: 'read', read: 0, found: transcriptAnswered(s) }); return; }
    setBusy(true); setError(null); setTStatus({ kind: 'reading', questions: prep.read });
    try {
      let failed: unknown = null;
      const r = await runTranscript(store, data.workspace.id, s, { model, list, triage, at: nowIso() }, e => { failed = failed ?? e; });
      if (!r) return;
      // Kept with any change made meanwhile: the transcript's answers join the call as it now stands.
      const now = latest.current ?? s;
      const next = { ...now, found: r.call.found, transcript: r.call.transcript, changedAt: r.call.changedAt };
      latest.current = next; setCallState(next); keepCall(next);
      const stop = failed ? readingsAfter(failed) : null;
      if (stop) setReadings(stop);
      if (stop === 'kept') { setKept(true); setTStatus({ kind: 'line', line: W.transcriptKept }); return; }
      const why = failed ? aiDownWordsAfter(failed) ?? (failed instanceof StoreError ? readingFailedLine(failed.code, failed.message) : troubleOf(failed)) : null;
      if (why && r.read === 0) setTStatus({ kind: 'line', line: W.transcriptNotRead(why), warn: true });
      else if (why) setTStatus({ kind: 'line', line: W.transcriptPartly(r.read, r.asked, why), warn: true });
      else setTStatus({ kind: 'read', read: r.read, found: transcriptAnswered(next) });
    } finally { setBusy(false); }
  };
  const addTranscript = async (file: File, base?: CallState) => {
    const refused = transcriptFileRefusal(file);
    if (refused) { setTStatus({ kind: 'refused', line: refused }); return; }
    setBusy(true);
    let t: ReturnType<typeof transcriptFromFile>;
    try {
      const read = await parseFile({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), sourceId: 'transcript' });
      t = transcriptFromFile({ name: file.name, size: file.size }, read, nowIso());
    } catch (e) { t = { refused: troubleOf(e) }; } finally { setBusy(false); }
    if ('refused' in t) { setTStatus({ kind: 'refused', line: t.refused }); return; }
    const s = base ?? latest.current;
    if (!s) return;
    const next = { ...s, transcript: t, changedAt: nowIso() };
    latest.current = next; setCallState(next); keepCall(next);
    if (base) setView('review');
    const not = notReadLine();
    if (not) { setTStatus(not); return; }
    await readTranscript();
  };
  const removeTranscript = () => { setCall(s => dropTranscript(s, nowIso())); setTStatus({ kind: 'idle' }); };
  // A transcript added once the call is saved: the call as saved, with what Save recorded taken out.
  const addAfterSave = (file: File) => {
    const was = savedCall.current;
    if (!was) return;
    setRecordNow(null); setLimited(null); setRest(null); setNoticeFailed(false); setEndRead('read'); setEndDown(null); setError(null);
    void addTranscript(file, afterSaveCall(was, nowIso()));
  };
  const discardTranscriptCall = () => {
    if (!window.confirm(W.discardTranscriptAsk)) return;
    forgetCall(processId); latest.current = null; setCallState(null); setTStatus({ kind: 'idle' }); setView('saved');
  };

  // Opened here because the browser blocked a new window (CALL_WORDS.blockedWindow).
  const here = typeof location !== 'undefined' && new URLSearchParams(location.search).get('opened') === 'here';
  const shell = (child: React.ReactNode) => <main className="mx-auto max-w-3xl px-6 py-8">{here && <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="opened-here">{W.blockedWindow}</p>}{child}</main>;

  const endDialog = (
    <div role="dialog" aria-modal="true" aria-label={W.endCall} className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/40 p-4">
      <div className={cx(CARD, 'max-w-md p-6')}>
        <p className="text-sm text-slate-800">{call?.askOnly ? W.endAskOnly : W.endAsk}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={end} disabled={busy} className="min-h-11" data-testid="end-and-review">{W.endAndReview}</Button>
          <Button variant="secondary" onClick={() => setEnding(false)} disabled={busy} className="min-h-11">{W.backToCall}</Button>
        </div>
      </div>
    </div>
  );

  if (view === 'unfinished' && call) return shell(
    <section className={cx(CARD, 'p-6')} data-testid="call-unfinished">
      <p className="text-sm text-slate-800">{unfinishedLine(call, nowIso(), ZONE)}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {/* An ended call goes back to its review, never to the panel, where End would read the notes again. */}
        <Button onClick={() => { setCall(s => continueCall(s, nowIso())); setView(call.endedAt ? 'review' : 'panel'); }}>{W.continue}</Button>
        <Button variant="secondary" onClick={discard}>{W.discard}</Button>
        {hasNotes(call) && <Button variant="ghost" onClick={download}>{W.download}</Button>}
      </div>
    </section>);

  if (view === 'briefing') return shell(<>{recordingCard}
    <CallBriefing process={data.name} briefing={briefing} choices={choices} onChoices={setChoices} canRun={canEdit} noReadingLine={readings === 'ok' ? null : readings === 'kept' ? W.keptBriefing : readings === 'noAi' ? W.noAiDemo : W.allowanceUsed(nextMonthName(nowIso()))} notMeasured={notMeasuredFor(provider)} onStart={start} onOpenFiles={onOpenFiles} /></>);

  if (view === 'panel' && call?.askOnly) return shell(<>
    <AskOnlyPanel process={data.name} s={call} list={list} triage={triage} now={now} zone={ZONE}
      actions={{
        asked: sug => setCall(s => markAsked(s, sug, nowIso())),
        skip: key => setCall(s => skipQuestion(s, key, nowIso())),
        leave: (key, name) => setCall(s => leaveWithName(s, key, name, nowIso())),
        end: () => setEnding(true),
        shown: sug => setCall(s => noteShown(s, sug, nowIso())),
      }} />
    {ending && endDialog}
  </>);

  if (view === 'panel' && call) return shell(<>
    <CallPanel process={data.name} modelName={model.meta.name} s={call} list={list} triage={triage} now={now} readings={readings} status={status} zone={ZONE}
      voice={readings === 'kept' ? {} : voiceProps(voice, store, data.workspace.id)}
      actions={{
        addNote: (text, speaker, spoken) => {
          const s = latest.current!;
          const r = addNote(s, { id: `n-${Date.now()}`, at: nowIso(), text, ...(speaker ? { speaker } : {}), ...(spoken ? { spoken: true } : {}) });
          if (typeof r === 'string') return r;
          setCall(() => r); return null;
        },
        editNote: (id, text) => setCall(s => { const r = editNote(s, id, text, nowIso()); return typeof r === 'string' ? s : r; }),
        removeNote: id => setCall(s => removeNote(s, id, nowIso())),
        asked: sug => setCall(s => markAsked(s, sug, nowIso())),
        skip: key => setCall(s => skipQuestion(s, key, nowIso())),
        leave: (key, name) => setCall(s => leaveWithName(s, key, name, nowIso())),
        askNow: key => setCall(s => askNow(s, key, nowIso())),
        dismiss: (itemKey, noteId) => setCall(s => dismissFound(s, { itemKey, noteId }, nowIso())),
        readNow: () => void read(true),
        end: () => setEnding(true),
        download,
        shown: sug => setCall(s => noteShown(s, sug, nowIso())),
        meetingOver: () => setCall(s => meetingIsOver(s, nowIso())),
        keepDraft: text => setCall(s => keepDraft(s, text)),
      }} />
    {ending && endDialog}
  </>);

  if (view === 'review' && call) {
    const review = buildReview(call, { model, list, triage, timeZone: ZONE, recordNow });
    const title = callNotesSource(call, { takenKeys: data.sources.map(x => x.key), by: savedBy(data.myName), endedAt: call.endedAt ?? nowIso(), timeZone: ZONE })?.title ?? '';
    const shown = error && editor.error ? `${error} ${troubleOf(new Error(editor.error))}` : error;
    const onMeasure = (ticked: ReadonlySet<string>) => downloadMeasure(callMeasure(call, { review, ticked, saved: false, provider, at: nowIso() }), call.startedAt);
    const noNotes = Boolean(call.askOnly || call.afterSave) && call.notes.length === 0;
    // "Asked in the call": when the notes were not read, or there were none, what was asked and not answered.
    const askedOnly = readings === 'kept' || noNotes ? askedNotListed(review, askedList(call, list, triage).filter(a => !a.answered)) : [];
    const nothing = [review.answers, review.choose, review.keepOpen, review.own, review.leftWith, review.wanted].every(x => x.length === 0);
    const left = call.transcript ? endQuestions(call, { list, triage }, new Set(call.transcript.readKeys)).length : 0;
    const box = (
      <CallTranscriptBox transcript={call.transcript} status={tStatus} busy={busy}
        onAdd={f => void addTranscript(f)} onRemove={removeTranscript}
        other={call.transcript && canRead && call.transcript.readings > 0 && left > 0 ? { left, tokens: transcriptEstimate(call.transcript, left), onRead: () => void readTranscript() } : null} />
    );
    return shell(<CallReview review={review} model={model} notesTitle={call.notes.length ? title : ''} limited={limited} noticeFailed={noticeFailed} endRead={endRead} endDown={endDown} kept={readings === 'kept'} askedOnly={askedOnly}
      askedHelp={noNotes ? W.askedHelpAskOnly : W.askedHelp} opening={askOnlyOpening(call, nothing)} transcript={box}
      rest={rest && readings === 'ok' ? { left: rest.left, tokens: restEstimate(rest.tokens, rest.read, rest.left), room: roomForRest(call), onRead: () => void readRest() } : null} noAi={readings === 'noAi'} busy={busy} error={shown} onSave={save}
      onDiscard={call.afterSave ? discardTranscriptCall : discard} {...(call.notes.length ? { onDownload: download } : {})} onMeasure={call.afterSave ? undefined : onMeasure} />);
  }

  return shell(
    <section className={cx(CARD, 'space-y-3 p-6')} data-testid="call-saved">
      <FocusedLine>{savedLine(recorded, result?.text ?? '', savedKeys)}</FocusedLine>
      {result && result.left.length > 0 && <>
        <p className="text-sm text-slate-700">{W.stillOpen}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{result.left.map(g => <li key={g.owner}>{g.label}: {g.items.length}</li>)}</ul>
      </>}
      {approvedMeanwhile && <p className="text-sm text-amber-900" data-testid="approved-meanwhile">{W.approvedMeanwhile}</p>}
      <div className="flex flex-wrap gap-2 pt-2">
        <Button variant="secondary" onClick={onOpenFiles}>{W.sendFiles}</Button>
        <Button variant="secondary" onClick={onReadIntoDraft}>{W.readIntoDraft}</Button>
        {savedMeasure && <Button variant="secondary" onClick={() => downloadMeasure(savedMeasure, savedStart.current ?? nowIso())} aria-describedby="call-measure-help" data-testid="download-measure">{MEASURE_WORDS.button}</Button>}
        <Button variant="ghost" onClick={() => window.close()}>{W.closeWindow}</Button>
      </div>
      {savedMeasure && <p id="call-measure-help" className="text-xs text-slate-500">{MEASURE_WORDS.help}</p>}
      {savedCall.current && !savedCall.current.transcript && canEdit && (
        <div className="border-t border-slate-200 pt-3" data-testid="after-save-transcript">
          <p className="text-sm text-slate-700">{W.afterSaveHelp}</p>
          <AfterSaveTranscript busy={busy} onAdd={addAfterSave} />
          {tStatus.kind === 'refused' && <p className="mt-2 text-sm text-amber-900" role="status" data-testid="transcript-status">{tStatus.line}</p>}
        </div>
      )}
    </section>);
}

