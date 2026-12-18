// The Sources stage: upload files, see what was read from each, and extract the process model.
// A finished extraction is reviewed as a change set before anything reaches the model.
import { DemoFilesNote } from '../demo/DemoFilesNote.tsx';
import React from 'react';
import { applyChanges, notTickedLine, proposeChanges, type ChangeSet, type ProposedChange } from '../../domain/extract/rebase.ts';
import { readingWhen, REVIEW_WORDS } from '../../domain/extract/reviewWords.ts';
import { failedLine, isStalled } from '../../domain/extract/failure.ts';
import { blockingChanges, refusalKind, refusalLine } from '../../domain/extract/reviewRefused.ts';
import { ReadSoFarNote } from './ReadSoFarNote.tsx';
import { deepEqual, type JsonPatchOp } from '../../domain/processModel/jsonPatch.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { emptyModel } from '../../domain/processModel/empty.ts';
import { assessProcess } from '../../domain/assess/process.ts';
import { triage } from '../../domain/questions/triage.ts';
import { planQuestions } from '../../domain/questions/firstList.ts';
import { FORMAT_LABEL } from '../../domain/workspace/sources.ts';
import type { ExtractionRow, JourneyStore, SourceRow } from '../store/types.ts';
import { StoreError } from '../store/types.ts';
import { troubleWords } from '../../domain/site/trouble.ts';
import { aiFailureOf } from '../../domain/ai/unavailable.ts';
import { allowanceAtStartLine, allowanceStands, archivedSince, archivedSinceLine, type AllowanceRefusal } from '../../domain/extract/afterTrouble.ts';
import { nextMonthName } from '../../domain/meeting/words.ts';
import { ago, Button, cx, EmptyState, ErrorNote, messageOf, Tag, when } from '../ui.tsx';
import { ACCEPT, ingestFile } from './ingestFile.ts';
import { BATCH_WORDS, candidates, matchKept, type KeptSource } from '../../domain/ingest/batch.ts';
import type { IngestSegment } from '../../domain/ingest/segment.ts';
import { keepUnderFreeKey } from '../../domain/workspace/keepFile.ts';
import { pressOnce, readAsDocument, readAsTranscript } from './readAs.ts';
import { chosenTranscript, offersTranscript } from '../../domain/ingest/readAs.ts';
import { READER_WORDS } from '../../domain/ingest/parsers/words.ts';
import { InlineText } from './widgets.tsx';
import { StartInOwnWords } from './StartInOwnWords.tsx';
import { StartFromTypical } from './StartFromTypical.tsx';
import { ReadingEstimate } from './ReadingEstimate.tsx';
import { IN_PROGRESS_LINE, runUnderWay } from '../../domain/extract/startLimit.ts';
import { KEPT_SOURCES_LINE, sourcesForAi } from '../../domain/ai/keepFromAi.ts';

const STATUS_TEXT: Record<ExtractionRow['status'], string> = {
  queued: 'Starting…', running: 'Reading each source…', merging: 'Combining what the sources say…', reviewing: 'Checking the flow…',
  assembling: 'Putting the process together…', done: 'Done', failed: 'Failed',
};

/** One replace per top-level part that changed: small enough to store, exact enough to replay. */
export function coarsePatch(before: ProcessModel, after: ProcessModel): JsonPatchOp[] {
  const ops: JsonPatchOp[] = [];
  for (const k of Object.keys(after) as (keyof ProcessModel)[]) {
    if (!deepEqual(before[k], after[k])) ops.push({ op: 'replace', path: `/${k}`, value: after[k] });
  }
  return ops;
}

export function SourcesStage({ store, processId, workspaceId, canEdit, onModelChanged, onSourcesChanged, goToProcess, me = '', processName = '', hasSteps = false, asksInMind = true }: {
  store: JourneyStore; processId: string; workspaceId: string; canEdit: boolean;
  /** Whether the start with no documents asks what the team has in mind (not for a process documented as it is). */
  asksInMind?: boolean;
  onModelChanged: () => void; onSourcesChanged: () => void; goToProcess: () => void; me?: string;
  /** For the typical process the name suggests (part I); offered only while the process has no steps. */
  processName?: string; hasSteps?: boolean;
}) {
  const [sources, setSources] = React.useState<SourceRow[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  // One note per file, in the order dropped, each as its file is read (kept open: many files at once). `info` marks a
  // file not added on purpose (the same file again); `earlier` offers to archive the earlier copy of a newer one.
  const [notes, setNotes] = React.useState<{ file: string; message: string; ok: boolean; info?: boolean; earlier?: { id: string; title: string } }[]>([]);
  const [progress, setProgress] = React.useState<{ at: number; total: number; name: string } | null>(null);
  const [dropping, setDropping] = React.useState(false);
  const [uploading, setUploading] = React.useState<string | null>(null);
  const [run, setRun] = React.useState<ExtractionRow | null>(null);
  const [selected, setSelected] = React.useState<Set<string> | null>(null);
  // With the workspace keeping a person's own words away from the AI (#383), their sources are not ticked for a
  // reading and cannot be: the server would refuse the whole reading. Unread setting: left unticked, the safer side.
  const [keep, setKeep] = React.useState(false);
  React.useEffect(() => { let live = true; store.getKeepFromAi(workspaceId).then(k => { if (live) setKeep(k.on); }, () => { if (live) setKeep(true); }); return () => { live = false; }; }, [store, workspaceId]);
  const fileInput = React.useRef<HTMLInputElement>(null);

  const load = React.useCallback(async () => {
    try {
      const [list, latest] = await Promise.all([store.listSources(processId), store.latestExtraction(processId)]);
      setSources(list);
      setRun(latest);
    } catch (e) { setError(troubleWords(e)); }
  }, [store, processId]);
  React.useEffect(() => { load(); }, [load]);

  // Follow a running extraction. One that has not changed for longer than any step can take was stopped
  // from outside; the server is asked, at most once a minute, to end it with the step and the reason.
  const lookedAt = React.useRef(0);
  React.useEffect(() => {
    if (!run || run.status === 'done' || run.status === 'failed') return;
    const t = setInterval(async () => {
      try {
        const latest = await store.latestExtraction(processId);
        if (latest && isStalled(latest.status, latest.updatedAt, Date.now()) && Date.now() - lookedAt.current > 60_000) {
          lookedAt.current = Date.now();
          await store.lookAtExtraction(latest.id).catch(() => { /* asked again next minute */ });
          setRun(await store.latestExtraction(processId));
        } else setRun(latest);
      } catch { /* keep polling */ }
    }, 4000);
    return () => clearInterval(t);
  }, [run?.id, run?.status, store, processId]);

  const active = (sources ?? []).filter(s => !s.archived);
  const readable = new Set(sourcesForAi(active, keep).map(s => s.id));
  const chosen = new Set([...(selected ?? readable)].filter(id => readable.has(id)));
  const keptOut = active.length - readable.size;

  // Files waiting to be read, and whether a reading of them is under way. A drop while files are being read joins
  // them and waits its turn: read beside the first, it took keys from the list as it stood, the same as the first's,
  // and the store refused one of the two (overnight plan 2 of 13 December 2026, rule 24).
  const waiting = React.useRef<File[]>([]);
  const reading = React.useRef(false);
  const counted = React.useRef({ done: 0, total: 0 });
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const dropped = Array.from(files);
    waiting.current.push(...dropped);
    counted.current.total += dropped.length;
    if (fileInput.current) fileInput.current.value = '';
    if (reading.current) { setProgress(p => (p ? { ...p, total: counted.current.total } : p)); return; }
    reading.current = true;
    counted.current = { done: 0, total: dropped.length };
    setError(null);
    const out: typeof notes = [];
    const taken = (sources ?? []).map(s => s.key);
    // The sources kept, and the passages of those compared so far, to tell the same file again or a newer copy.
    let kept: KeptSource[] = sources ?? [];
    const passages = new Map<string, IngestSegment[]>();
    const passagesOf = async (id: string) => { if (!passages.has(id)) passages.set(id, await store.getSourceSegments(id)); return passages.get(id)!; };
    const say = (note: typeof notes[number]) => { out.push(note); setNotes([...out]); };
    for (let file = waiting.current.shift(); file; file = waiting.current.shift()) {
      setUploading(file.name);
      setProgress({ at: counted.current.done + 1, total: counted.current.total, name: file.name });
      try {
        // The browser tests may slow each file down, to act on the page while files are read (test build only).
        if (__AVALA_STAND_INS__) { const ms = (window as unknown as { __avalaReadDelayMs?: number }).__avalaReadDelayMs; if (ms) await new Promise(res => setTimeout(res, ms)); }
        const r = await ingestFile(store, workspaceId, file, taken);
        if (!r.ok) { say({ file: file.name, message: r.message ?? '', ok: false }); continue; }
        const read = r.source!;
        const compared = await Promise.all(candidates(read, kept).map(async k => ({ source: k, segments: await passagesOf(k.id) })));
        const match = matchKept(read, compared);
        if (match?.kind === 'same') { say({ file: file.name, message: BATCH_WORDS.same(match.source.title), ok: true, info: true }); continue; }
        // Someone else adding files to this process may have taken the key meanwhile: the next free one is taken then.
        const source = await keepUnderFreeKey(read, { add: s => store.addSource(processId, s), keys: async () => (await store.listSources(processId)).map(s => s.key) });
        taken.push(source.key);
        const list = await store.listSources(processId);
        kept = list;
        setSources(list);
        const row = list.find(x => x.key === source.key);
        if (row) passages.set(row.id, source.segments);
        if (match?.kind === 'newer') { say({ file: file.name, message: BATCH_WORDS.newer(match.source.title), ok: true, earlier: { id: match.source.id, title: match.source.title } }); continue; }
        const what = source.format === 'image' ? 'read from the image; check what was read' : `${source.segments.length} passages`;
        say({ file: file.name, message: `Added: ${what}.`, ok: true });
      } catch (e) {
        say({ file: file.name, message: troubleWords(e), ok: false });
      } finally {
        counted.current.done += 1;
      }
    }
    reading.current = false;
    setUploading(null);
    setProgress(null);
    await load();
    onSourcesChanged();
  };
  // The earlier copy of a file just added, archived at the person's press; the note says so.
  const archiveEarlier = async (i: number) => {
    const n = notes[i];
    if (!n?.earlier) return;
    try {
      await store.archiveSource(n.earlier.id);
      setNotes(all => all.map((x, k) => (k === i ? { ...x, message: BATCH_WORDS.archived(n.earlier!.title), earlier: undefined } : x)));
      await load();
      onSourcesChanged();
    } catch (e) { setError(troubleWords(e)); }
  };

  // A reading someone else started, which this page follows: a second one was refused meanwhile (one at a time
  // per process, domain/extract/startLimit.ts).
  const [following, setFollowing] = React.useState(false);
  // The month's allowance found used up at a press of "Read N sources": the button stays unpressable and the line stays
  // until the month ends, or the page is opened again (an admin may have raised the allowance meanwhile).
  const [allowanceOut, setAllowanceOut] = React.useState<AllowanceRefusal | null>(null);
  const allowanceLine = allowanceStands(allowanceOut, new Date().toISOString());
  // Kept with the other hooks, above the early return while sources load (pressOnce, readAs below).
  const pressing = React.useRef(false);
  const [readingAs, setReadingAs] = React.useState(false);
  // What a press of "Read it as one" or its way back did, said where a screen reader reads it out; and the button that
  // takes the press back, which gets the focus once the list is drawn again (the pressed button is gone by then).
  const [said, setSaid] = React.useState('');
  const focusNext = React.useRef<{ title: string; testid: string } | null>(null);
  React.useEffect(() => {
    const f = focusNext.current;
    if (!f) return;
    // Only a source kept shows these buttons; one that is still disabled (the press not yet over) waits for the next drawing.
    const buttons = [...document.querySelectorAll<HTMLButtonElement>(`[data-testid="source-row"] [data-testid="${f.testid}"]`)].filter(b => !b.disabled);
    const target = buttons.find(b => b.closest<HTMLElement>('[data-testid="source-row"]')?.dataset.title === f.title) ?? (buttons.length === 1 ? buttons[0] : undefined);
    if (target) { target.focus(); focusNext.current = null; }
  });
  const extract = async () => {
    setError(null);
    const queued = (id: string) => ({ id, status: 'queued' as const, error: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), model: null });
    try {
      const { runId } = await store.startExtraction(workspaceId, processId, [...chosen]);
      setFollowing(false);
      setRun(queued(runId));
    } catch (e) {
      const under = runUnderWay(e);
      // The month's allowance used up: nothing was read; the line says the sources are kept and what still works.
      const at = new Date().toISOString();
      if (under) { setFollowing(true); setRun(queued(under)); }
      else if (aiFailureOf(e) === 'allowance') setAllowanceOut({ at, line: allowanceAtStartLine(troubleWords(e), nextMonthName(at)) });
      else setError(troubleWords(e));
    }
  };

  if (!sources) return error ? <ErrorNote message={error} /> : <p className="p-6 text-sm text-slate-500">Loading sources…</p>;

  // The other reading of a Word file, at the person's press: added as a source, the one shown archived (readAs.ts).
  // One press at a time: both buttons are disabled while a press is working (pressOnce).
  const readAs = (row: SourceRow, how: typeof readAsTranscript) => pressOnce(pressing, setReadingAs, async () => {
    setError(null);
    try {
      const refused = await how(store, processId, row, sources ?? []);
      if (refused) setError(refused);
      else {
        const asTranscript = how === readAsTranscript;
        setSaid(asTranscript ? `${row.title} is read as a meeting transcript now; its reading as a Word document is archived.` : `${row.title} is read as a Word document again; its reading as a transcript is archived.`);
        focusNext.current = { title: row.title, testid: asTranscript ? 'read-as-document' : 'read-as-transcript' };
      }
      await load();
      onSourcesChanged();
    } catch (e) { setError(troubleWords(e)); }
  });

  return (
    <div className="space-y-6">
      <p className="sr-only" role="status" data-testid="sources-said">{said}</p>
      <ErrorNote message={error} />
      <ErrorNote message={allowanceLine} />
      {canEdit && (
        <div
          onDragOver={e => { e.preventDefault(); if (!dropping) setDropping(true); }}
          onDragLeave={() => setDropping(false)}
          onDrop={e => { e.preventDefault(); setDropping(false); upload(e.dataTransfer.files); }}
          className={cx('rounded-xl border border-dashed p-5 transition-colors', dropping ? 'border-[#002C4B] bg-[#F1F6FB]' : 'border-slate-300 bg-white')}>
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600" aria-hidden>
              <svg viewBox="0 0 20 20" className="h-5 w-5"><path d="M10 13V4m0 0L6.5 7.5M10 4l3.5 3.5M4 13v2.5h12V13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
            <div className="min-w-0 flex-1 basis-56">
              <h3 className="text-sm font-semibold text-slate-900">Add sources</h3>
              <p className="mt-0.5 max-w-3xl text-sm leading-6 text-slate-600">
                Drop files here, or choose them. Meeting transcripts (.vtt, .srt, .txt), procedures (Word, PDF, Markdown), slides (PowerPoint), emails (saved as .eml), trackers (Excel) and flowcharts (draw.io, BPMN, Visio, or an image).
                Files are read in your browser; only the text and where it came from is stored.
              </p>
            </div>
            {/* Files chosen while others are read join the end (kept open: many files at once). */}
            <label data-testid="choose-files" className="inline-flex cursor-pointer items-center rounded-lg bg-[#002C4B] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#073B60] focus-within:ring-2 focus-within:ring-[#FFBC03] focus-within:ring-offset-2">
              {uploading ? 'Add more files' : 'Choose files'}
              <input ref={fileInput} type="file" multiple accept={ACCEPT} className="sr-only" aria-label="Upload source files" onChange={e => upload(e.target.files)} />
            </label>
          </div>
          {progress && (
            <div className="mt-4" data-testid="upload-progress">
              <p className="text-sm text-slate-700" role="status">{BATCH_WORDS.progress(progress.at, progress.total, progress.name)}</p>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                <div className="h-full rounded-full bg-[#002C4B] transition-[width]" style={{ width: `${Math.round(((progress.at - 1) / Math.max(1, progress.total)) * 100)}%` }} />
              </div>
            </div>
          )}
          {notes.length > 0 && (
            <ul className="mt-4 space-y-1.5 border-t border-slate-200 pt-3" aria-live="polite">
              {!progress && notes.length > 1 && <li data-testid="upload-done" className="text-sm font-semibold text-slate-900">{BATCH_WORDS.done(notes.filter(n => n.ok && !n.info).length, notes.length)}</li>}
              {notes.map((n, i) => (
                <li key={i} data-testid="upload-note" className="flex items-start gap-2 text-sm text-slate-700">
                  <span className={cx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-white', n.info ? 'bg-slate-500' : n.ok ? 'bg-emerald-600' : 'bg-red-600')} aria-hidden>
                    <svg viewBox="0 0 12 12" className="h-2.5 w-2.5">{n.info ? <path d="M3 6h6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /> : n.ok ? <path d="M2.8 6.3 5 8.4l4.2-4.7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /> : <path d="m3.2 3.2 5.6 5.6m0-5.6-5.6 5.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}</svg>
                  </span>
                  <span>
                    <span className="font-semibold text-slate-900">{n.file}:</span> <span className={n.ok ? undefined : 'text-red-800'}>{n.message}</span>
                    {n.earlier && (
                      <button type="button" data-testid="archive-earlier" aria-label={`${BATCH_WORDS.archiveEarlier}: ${n.earlier.title}`}
                        className="ml-2 font-medium text-[#002C4B] underline decoration-[#FFBC03] decoration-2 underline-offset-4" onClick={() => archiveEarlier(i)}>{BATCH_WORDS.archiveEarlier}</button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {sources.length === 0 ? (
        <>
          <EmptyState title="No sources yet">Every extracted fact keeps a link back to the passage it came from in these files.</EmptyState>
          {canEdit && <StartInOwnWords store={store} processId={processId} workspaceId={workspaceId} me={me} asksInMind={asksInMind} onSaved={() => { load(); onSourcesChanged(); onModelChanged(); }} />}
          {canEdit && !hasSteps && <StartFromTypical store={store} processId={processId} onStarted={() => { onModelChanged(); goToProcess(); }} />}
        </>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-500">
            <span className="flex-1">{active.length} {active.length === 1 ? 'source' : 'sources'}{canEdit ? `, ${chosen.size} ticked to read` : ''}</span>
            <span className="hidden w-28 text-right sm:block" aria-hidden>Passages</span>
            <span className="hidden w-28 text-right sm:block" aria-hidden>Added</span>
            {canEdit && <span className="hidden w-16 sm:block" aria-hidden />}
          </div>
          {canEdit && keptOut > 0 && <p data-testid="kept-sources" className="border-b border-slate-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">{KEPT_SOURCES_LINE}</p>}
          <ul className="divide-y divide-slate-100">
            {sources.map(s => (
              <li key={s.id} data-testid="source-row" data-title={s.title} className={cx('flex flex-wrap items-center gap-3 px-4 py-3', s.archived && 'opacity-60')}>
                {canEdit && (s.archived ? <span className="w-4" aria-hidden /> : (
                  <input type="checkbox" className="h-4 w-4 accent-[#002C4B]" aria-label={`Use ${s.title} for extraction`} checked={chosen.has(s.id)} disabled={!readable.has(s.id)}
                    onChange={e => { const n = new Set(chosen); if (e.target.checked) n.add(s.id); else n.delete(s.id); setSelected(n); }} />
                ))}
                <KindMark format={s.format} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">{s.title}{s.archived && <Tag>archived</Tag>}{s.inferred && <Tag tone="info">Read from an image</Tag>}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{FORMAT_LABEL[s.format]}<span className="mx-1.5 text-slate-300" aria-hidden>|</span>{s.fileName}</p>
                  {/* On a phone the passages and the date go under the name, not in columns. */}
                  <p className="mt-0.5 text-xs text-slate-500 sm:hidden">{s.segmentCount} passages<span className="mx-1.5 text-slate-300" aria-hidden>|</span>added {ago(s.createdAt)}</p>
                  {s.inferred && <p className="mt-1 text-xs text-slate-600">Everything this source supports is marked Inferred until a person confirms it.</p>}
                  {s.warnings.filter(w => w !== READER_WORDS.looksLikeTranscript).length > 0 && <ul className="mt-1 list-disc pl-4 text-xs text-amber-800">{s.warnings.filter(w => w !== READER_WORDS.looksLikeTranscript).slice(0, 5).map((w, i) => <li key={i}>{w}</li>)}</ul>}
                  {/* A Word file shaped like a meeting transcript is read as a Word document; the person decides (readAs.ts). */}
                  {offersTranscript(s) && (
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-700" data-testid="looks-like-transcript">
                      <span>{READER_WORDS.looksLikeTranscript}</span>
                      {canEdit && <button type="button" className="font-medium text-[#002C4B] underline decoration-[#FFBC03] decoration-2 underline-offset-4 disabled:cursor-wait disabled:opacity-50"
                        data-testid="read-as-transcript" aria-label={`Read it as one: ${s.title}`} disabled={readingAs} onClick={() => readAs(s, readAsTranscript)}>Read it as one</button>}
                    </p>
                  )}
                  {chosenTranscript(s) && canEdit && (
                    <button type="button" className="mt-1 text-xs font-medium text-slate-600 underline underline-offset-4 hover:text-slate-900 disabled:cursor-wait disabled:opacity-50" data-testid="read-as-document"
                      aria-label={`Read it as a Word document again: ${s.title}`} disabled={readingAs} onClick={() => readAs(s, readAsDocument)}>Read it as a Word document again</button>
                  )}
                </div>
                <span className="hidden w-28 whitespace-nowrap text-right text-sm tabular-nums text-slate-700 sm:block">{s.segmentCount} passages</span>
                <span className="hidden w-28 text-right text-xs text-slate-500 sm:block" title={when(s.createdAt)}>{ago(s.createdAt)}</span>
                {canEdit && <span className="w-16 text-right">{!s.archived && (
                  <button type="button" aria-label={`Archive ${s.title}`} className="text-xs font-medium text-slate-500 hover:text-slate-900 hover:underline" onClick={async () => { try { await store.archiveSource(s.id); await load(); onSourcesChanged(); } catch (e) { setError(troubleWords(e)); } }}>Archive</button>
                )}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {canEdit && active.length > 0 && (
        <ExtractionPanel store={store} run={run} chosenCount={chosen.size} chosenIds={[...chosen]} workspaceId={workspaceId} onExtract={extract} processId={processId} following={following} allowanceOut={allowanceLine !== null} sources={sources}
          onApplied={() => { onModelChanged(); goToProcess(); }} />
      )}
    </div>
  );
}

function ExtractionPanel({ store, run, chosenCount, chosenIds = [], workspaceId, onExtract, processId, onApplied, following = false, allowanceOut = false, sources = [] }: {
  store: JourneyStore; run: ExtractionRow | null; chosenCount: number; onExtract: () => void; processId: string; onApplied: () => void; following?: boolean;
  /** A reading was refused for the month's allowance: pressing again would be refused the same way. */
  allowanceOut?: boolean;
  /** The ticked sources and the workspace, for the line on what the reading will use (`ReadingEstimate`). */
  chosenIds?: readonly string[]; workspaceId?: string;
  /** The process's sources, to name those a failed reading had read (`ReadSoFarNote`) and those archived since (`archivedSince`). */
  sources?: readonly { id: string; key: string; title: string; archived: boolean }[];
}) {
  const running = run && run.status !== 'done' && run.status !== 'failed';
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5" aria-label="Extraction">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Read the process from your sources</h3>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
            The AI reads the ticked sources and proposes steps, roles, systems, rules, exceptions, figures and open questions, each with its quote.
            Nothing is added to the process until you bring it in; what you have confirmed is never overwritten.
          </p>
        </div>
        <Button onClick={onExtract} disabled={!store.aiAvailable || !chosenCount || Boolean(running) || allowanceOut}>
          {running ? STATUS_TEXT[run!.status] : `Read ${chosenCount} source${chosenCount === 1 ? '' : 's'}`}
        </Button>
      </div>
      {store.aiAvailable && !running && workspaceId && chosenIds.length > 0 && <ReadingEstimate store={store} workspaceId={workspaceId} sourceIds={chosenIds} />}
      {!store.aiAvailable && (store.kind === 'demo'
        ? <DemoFilesNote />
        : <p className="text-sm text-slate-500">Extraction runs on the server and is not available in local mode.</p>)}
      {running && <p role="status" className="text-sm text-slate-600">{STATUS_TEXT[run!.status]} This takes a few minutes; you can leave this page and come back.</p>}
      {running && following && <p className="text-sm text-slate-600" data-testid="reading-under-way">{IN_PROGRESS_LINE}</p>}
      {run?.status === 'failed' && <><ErrorNote message={failedLine(run.error)} /><ReadSoFarNote readSoFar={run.readSoFar} sources={sources} /></>}
      {run?.status === 'done' && run.model && (() => {
        // A source archived after the reading read it: the review still offers what came from it, and says so.
        const archived = archivedSinceLine(archivedSince(run.model, sources));
        return <>
          {archived && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-950 ring-1 ring-inset ring-amber-200" data-testid="archived-since">{archived}</p>}
          <ChangeReview store={store} processId={processId} extracted={run.model} finishedAt={run.updatedAt} onApplied={onApplied} />
        </>;
      })()}
    </section>
  );
}

const ELEMENT_LABEL: Record<ProposedChange['element'], string> = {
  step: 'Steps', role: 'Roles', system: 'Applications', gateway: 'Decisions', event: 'Start and end', rule: 'Rules', exception: 'Exceptions',
  metric: 'Figures', data: 'Data', question: 'Open questions', conflict: 'Conflicts between sources', meta: 'Process',
};
const KIND_LABEL: Record<ProposedChange['kind'], string> = { add: 'New', update: 'Changed', remove: 'Not found any more', conflict: 'Differs from what you confirmed' };

export function ChangeReview({ store, processId, extracted, finishedAt, onApplied, withAnswers = false }: {
  store: JourneyStore; processId: string; extracted: ProcessModel; finishedAt: string; onApplied: () => void;
  /** Discovery's update, read with the person's answers: its line says so. */
  withAnswers?: boolean;
}) {
  const [current, setCurrent] = React.useState<ProcessModel | null>(null);
  const [set, setSet] = React.useState<ChangeSet | null>(null);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    // Read the current model without starting a draft: looking is not editing.
    const revisions = await store.listRevisions(processId);
    const rev = revisions.find(r => r.state === 'working') ?? revisions.find(r => r.state === 'approved');
    const model = (rev && await store.getModel(rev.id)) || emptyModel(extracted.meta.name);
    const cs = proposeChanges(model, extracted);
    setCurrent(model);
    setSet(cs);
    setPicked(new Set(cs.changes.filter(c => c.defaultSelected).map(c => c.id)));
  }, [store, processId, extracted]);
  React.useEffect(() => { load().catch(e => setError(troubleWords(e))); }, [load]);

  if (error && !set) return <ErrorNote message={error} />;
  if (!set || !current) return <p className="text-sm text-slate-500">{REVIEW_WORDS.comparing}</p>;
  if (!set.changes.length) return <p className="text-sm text-emerald-800" data-testid="no-changes">{REVIEW_WORDS.matches}</p>;
  const at = readingWhen(finishedAt);
  const notTicked = set.first ? null : notTickedLine(set);

  const apply = async () => {
    setBusy(true);
    setError(null);
    // A refused apply says in plain words what happened and what to do, naming the ticked line that caused it where it
    // can; what is ticked stays ticked (domain/extract/reviewRefused.ts).
    let draft: ProcessModel | null = null;
    const refused = (e: unknown) => {
      const kind = refusalKind(e);
      const blocking = kind === 'incomplete' && draft ? blockingChanges(draft, extracted, picked, set.changes).map(c => c.label) : [];
      setError(refusalLine(kind, { ticks: !set.first, blocking }));
      setBusy(false);
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const d = await store.startDraft(processId);
        draft = d.model;
        const next = applyChanges(d.model, extracted, picked);
        const patch = coarsePatch(d.model, next);
        if (patch.length) await store.savePatch(d.revisionId, d.seq, patch, 'extraction', set.first ? 'Model extracted from sources' : `Extraction: ${picked.size} change${picked.size === 1 ? '' : 's'} applied`);
        setBusy(false);
        onApplied();
        return;
      } catch (e) {
        if (!(e instanceof StoreError && e.status === 409) || attempt === 1) { refused(e); return; }
      }
    }
  };

  // Part D: of the questions the sources raise, say how few people will be asked first.
  const firstListLine = (m: ProcessModel) => {
    if (!m.steps.length) return `It raised ${m.openQuestions.length} open ${m.openQuestions.length === 1 ? 'question' : 'questions'}.`;
    const p = planQuestions(triage(m, assessProcess(m)), m);
    return `Of the ${m.openQuestions.length} questions it raised, ${p.now.length} ${p.now.length === 1 ? 'needs' : 'need'} your people first. Avala OS then looks in your sources for answers; the rest can wait until sign-off.`;
  };
  const groups = new Map<string, ProposedChange[]>();
  for (const c of set.changes) groups.set(c.element, [...(groups.get(c.element) ?? []), c]);
  const toggle = (id: string, on: boolean) => { const n = new Set(picked); if (on) n.add(id); else n.delete(id); setPicked(n); };

  return (
    <div className="space-y-3" data-testid="change-review">
      <p className="text-sm text-slate-700">
        {set.first
          ? `${REVIEW_WORDS.first(at, extracted.steps.length, extracted.roles.length, extracted.systems.length)} ${firstListLine(extracted)}`
          : REVIEW_WORDS.again(at, set.changes.length, withAnswers)}
      </p>
      {notTicked && <p className="text-sm text-amber-900" data-testid="not-ticked">{notTicked}</p>}
      {!set.first && (
        <div className="max-h-[28rem] space-y-3 overflow-y-auto rounded-lg border border-slate-200 p-3">
          {[...groups].map(([element, changes]) => (
            <fieldset key={element}>
              <legend className="text-xs font-semibold text-slate-500">{ELEMENT_LABEL[element as ProposedChange['element']]}</legend>
              <ul className="mt-1 space-y-1">
                {changes.map(c => (
                  <li key={c.id}>
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" className="mt-1" checked={picked.has(c.id)} onChange={e => toggle(c.id, e.target.checked)} />
                      <span>
                        <Tag tone={c.kind === 'conflict' ? 'warn' : c.kind === 'remove' ? 'danger' : 'neutral'} className="mr-1.5">{KIND_LABEL[c.kind]}</Tag>
                        <span className="font-medium text-slate-900">{c.label}</span>
                        {c.detail && <span className="block text-xs text-slate-500">{c.kind === 'conflict' ? `${c.detail} ${c.asks ? 'Ticking keeps your value and asks which is right.' : 'Ticking records the difference as a conflict; your value stays.'}` : c.detail}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ))}
        </div>
      )}
      <ErrorNote message={error} />
      <Button onClick={apply} disabled={busy || (!set.first && picked.size === 0)}>{set.first ? 'Start the process from this' : `Apply ${picked.size} change${picked.size === 1 ? '' : 's'}`}</Button>
      {set.first && <p className="text-xs text-slate-500">It becomes a working draft you can edit. Nothing is approved yet.</p>}
    </div>
  );
}

// A small mark for the kind of source, so a list of files can be scanned by what they are.
const KIND: { test: RegExp; cls: string; glyph: React.ReactNode }[] = [
  { test: /transcript|vtt|srt/i, cls: 'bg-sky-100 text-sky-800', glyph: <path d="M3 4.5h10M3 8h10M3 11.5h6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /> },
  { test: /flowchart|bpmn|drawio|image/i, cls: 'bg-violet-100 text-violet-800', glyph: <><rect x="2.5" y="2.5" width="4.5" height="3.5" rx="0.8" fill="none" stroke="currentColor" strokeWidth="1.4" /><rect x="9" y="10" width="4.5" height="3.5" rx="0.8" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M4.8 6v3.8a2 2 0 0 0 2 2H9" fill="none" stroke="currentColor" strokeWidth="1.4" /></> },
  { test: /excel|xlsx|csv|sheet|tracker/i, cls: 'bg-emerald-100 text-emerald-800', glyph: <><rect x="2.5" y="3" width="11" height="10" rx="1" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M2.5 6.5h11M2.5 9.8h11M6.5 3v10" fill="none" stroke="currentColor" strokeWidth="1.2" /></> },
];
const DOC = { cls: 'bg-blue-100 text-blue-800', glyph: <><path d="M4 2.5h5.5L12.5 5.5V13.5H4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><path d="M6 8h4.5M6 10.5h4.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></> };
function KindMark({ format }: { format: SourceRow['format'] }) {
  const k = KIND.find(x => x.test.test(`${format} ${FORMAT_LABEL[format]}`)) ?? DOC;
  return <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', k.cls)} aria-hidden><svg viewBox="0 0 16 16" className="h-4 w-4">{k.glyph}</svg></span>;
}
