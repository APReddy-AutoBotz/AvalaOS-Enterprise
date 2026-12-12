// Answers from notes or voice: the person types, pastes or speaks; the AI proposes which open
// questions the text answers, each with the words that answer it; the person ticks what is right
// and applies. The text is kept as a source of the process, so every answer can be traced to it.
import { answeredHow, wordsHow } from '../../domain/questions/answered.ts';
import { microphoneProblem } from '../../domain/site/microphone.ts';
import React from 'react';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import type { IngestSegment } from '../../domain/ingest/segment.ts';
import type { TriageItem } from '../../domain/questions/triage.ts';
import { answerFromNotes, notesSegments, proposalsFrom, type NoteFinding, type Proposal } from '../../domain/questions/notes.ts';
import type { JourneyStore } from '../store/types.ts';
import { troubleWords } from '../../domain/site/trouble.ts';
import { Button, cx, messageOf } from '../ui.tsx';
import type { ModelEditor } from './useModelEditor.ts';
import { buildAnswer } from '../../domain/questions/answer.ts';
import { checksWhole, WHOLE_PROCESS_LINE } from '../../domain/questions/wholeProcess.ts';
import type { OpResult } from '../../domain/processModel/patch.ts';
import type { JsonPatchOp } from '../../domain/processModel/jsonPatch.ts';
import { useVoice, voiceProps } from './voice.ts';
import { KeptLine, keptVoiceProps, useKeptOn } from './keptOn.tsx';
import { KEPT_LINES } from '../../domain/questions/keptOffers.ts';
import { cutLine } from '../../domain/ai/voice.ts';
import { SENT_LINE } from '../../domain/ai/sentLine.ts';
import { heldCounts, heldLine } from '../../domain/ai/holdBack.ts';
import { voiceFailedLine } from '../../domain/ai/unavailable.ts';
import { partlyReadLine, readInBatches, readingFailedLine, readingLine, SEVERAL_LIMIT, SEVERAL_WORDS, severalKey, sourceToReuse } from '../../domain/questions/several.ts';
import { answersTitle } from '../../domain/questions/answersTitle.ts';
import { ChooserContext } from './widgets.tsx';

export interface NotesContext { store: JourneyStore; workspaceId: string; processId: string; me: string; sourceKeys: string[]; onSourcesChanged: () => void }

const MAX_SECONDS = 600;

const readAsDataUrl = (blob: Blob) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => bad(r.error); r.readAsDataURL(blob); });

function useRecorder(onAudio: (dataUrl: string) => void, maxSeconds = MAX_SECONDS) {
  const [state, setState] = React.useState<'idle' | 'recording' | 'unsupported'>(() => (typeof MediaRecorder === 'undefined' ? 'unsupported' : 'idle'));
  const [seconds, setSeconds] = React.useState(0);
  const rec = React.useRef<MediaRecorder | null>(null);
  const timer = React.useRef<number | null>(null);
  const stop = () => { rec.current?.state === 'recording' && rec.current.stop(); };
  const start = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t)) ?? '';
    const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    r.ondataavailable = e => chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      if (timer.current) clearInterval(timer.current);
      setState('idle');
      const blob = new Blob(chunks, { type: (r.mimeType || 'audio/webm').split(';')[0] });
      onAudio(await readAsDataUrl(blob));
    };
    rec.current = r;
    r.start();
    setSeconds(0);
    setState('recording');
    timer.current = window.setInterval(() => setSeconds(s => { if (s + 1 >= maxSeconds) stop(); return s + 1; }), 1000);
  };
  React.useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);
  return { state, seconds, start, stop };
}

const Mic = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0" /><path d="M12 17v4" /><path d="M8 21h8" />
  </svg>
);

/** One place to answer: type, or press the microphone and speak. What is said is written into the box to check before saving. */
export function AnswerBox({ value, onChange, label, placeholder, rows = 4, transcribe, voiceLine, maxLength, disabled, id, maxSeconds, onKeyDown, onSpoken, sent }: {
  value: string; onChange: (v: string) => void; label: string; placeholder: string; rows?: number;
  /** Absent when speech cannot be turned into text here (local mode, or a provider that cannot: journey/process/voice.ts). */
  transcribe?: (audioDataUrl: string) => Promise<string>;
  /** Said instead of the microphone where the workspace's provider cannot turn speech into text. */
  voiceLine?: string;
  /** The most characters the answer may hold; spoken words beyond it are cut there. */
  maxLength?: number; disabled?: boolean; id?: string;
  /** The longest a recording may run before it stops by itself (the call's notes: a minute); ten minutes when not given. */
  maxSeconds?: number;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  /** Told when spoken words were written into the box (the call marks such a note "(spoken)"). */
  onSpoken?: () => void;
  /** The box's words are read by the workspace's AI provider: a line under it says so (`SENT_LINE`, readiness 2.1). */
  sent?: boolean;
}) {
  const sentId = React.useId();
  const held = React.useMemo(() => (sent ? heldLine(heldCounts(value)) : ''), [sent, value]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Spoken words past the box's limit are not added, and the box says so (review, 24 November 2026).
  const [cut, setCut] = React.useState(false);
  const latest = React.useRef(value);
  latest.current = value;
  const recorder = useRecorder(async audio => {
    if (!transcribe) return;
    setBusy(true); setError(null);
    try {
      const text = (await transcribe(audio)).trim();
      const next = text ? (latest.current.trim() ? `${latest.current.trim()}\n${text}` : text) : '';
      if (next) { onChange(maxLength ? next.slice(0, maxLength) : next); setCut(Boolean(maxLength && next.length > maxLength)); if (text) onSpoken?.(); }
    }
    // Speaking cannot work again soon after a key or allowance failure: the line says typing still does.
    catch (e) { setError(voiceFailedLine((e as { code?: string })?.code, troubleWords(e))); }
    finally { setBusy(false); }
  }, maxSeconds);
  const recording = recorder.state === 'recording';
  const timeId = React.useId();
  const mmss = (x: number) => `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`;
  const canSpeak = Boolean(transcribe) && recorder.state !== 'unsupported';
  return (
    <div>
      <div className={cx('relative rounded-xl border bg-white transition focus-within:border-[#002C4B] focus-within:ring-2 focus-within:ring-[#002C4B]/20', recording ? 'border-rose-300 ring-2 ring-rose-100' : 'border-slate-300')}>
        <textarea id={id} aria-label={label} aria-describedby={sent ? sentId : undefined} rows={rows} value={value} maxLength={maxLength} onChange={e => { setCut(false); onChange(e.target.value); }} onKeyDown={onKeyDown} disabled={disabled || busy || recording} placeholder={placeholder}
          className="block w-full resize-y rounded-xl bg-transparent px-3.5 py-3 pr-16 text-sm leading-6 focus:outline-none disabled:text-slate-500" />
        {canSpeak && (
          <button type="button" onClick={() => (recording ? recorder.stop() : recorder.start().catch(e => setError(microphoneProblem((e as { name?: string })?.name))))} disabled={disabled || busy}
            aria-label="Speak your answer" aria-pressed={recording} aria-describedby={recording ? timeId : undefined} title={recording ? 'Stop recording' : 'Speak your answer'}
            className={cx('absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full shadow-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
              recording ? 'bg-rose-600 text-white focus-visible:ring-rose-400' : 'bg-[#002C4B] text-white hover:bg-[#003d68] focus-visible:ring-[#002C4B] disabled:opacity-50')}>
            {recording ? <span className="h-3.5 w-3.5 rounded-sm bg-white" /> : <Mic className="h-5 w-5" />}
          </button>
        )}
      </div>
      {/* Readiness 7.3: the button is a toggle (pressed while recording) and its description says "Recording, 0:12" when
          it has the focus. The ticking time is not in the live line, which would read out every second. */}
      {recording && <span id={timeId} className="sr-only">{`Recording, ${mmss(recorder.seconds)}. Press again to stop.`}</span>}
      <p className="mt-1.5 min-h-[1.25rem] text-xs text-slate-500" role="status">
        {recording ? <span className="font-semibold text-rose-700"><span className="sr-only">Recording. Press the microphone button again to stop.</span><span aria-hidden="true"><span className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-rose-600" />Listening {mmss(recorder.seconds)}{maxSeconds ? ` of ${mmss(maxSeconds)}` : ''}. Press the square to stop.</span></span>
          : busy ? 'Writing down what you said…'
          : error ? <span className="text-red-700">{error}</span>
          : cut ? <span className="text-amber-800" data-testid="answer-cut">{cutLine(maxLength!)}</span>
          : canSpeak ? 'Type, or press the microphone and speak. You can check and edit the words before saving.'
          : voiceLine ? <span data-testid="no-voice">{voiceLine}</span> : ''}
      </p>
      {sent && <p id={sentId} className="text-xs text-slate-500" data-testid="sent-line">{SENT_LINE}</p>}
      {/* What the server will hold back of these words (domain/ai/holdBack.ts, the same rule): counts only, never a value. */}
      {sent && <p className="text-xs font-medium text-slate-600" aria-live="polite" data-testid="held-line">{held}</p>}
    </div>
  );
}

/** Answers to several questions at once: the AI proposes which of the listed questions the text answers, with the words that answer each; only ticked ones are written. */
export function SeveralAnswers({ model, items, editor, ctx, initialNotes = '', onSaved }: {
  model: ProcessModel; items: TriageItem[]; editor: ModelEditor; ctx: NotesContext; initialNotes?: string;
  /** After the answers are saved, with the process as it was before them (package 16: the result shows what they closed). */
  onSaved?: (before: ProcessModel) => void;
}) {
  const voice = useVoice(ctx.store, ctx.workspaceId);
  // The workspace keeps a person's words from the AI: Closing the gaps does not offer this then; wherever it is shown,
  // it says so and reads nothing (night of 11 to 12 December 2026, block 1).
  const keptOn = useKeptOn(ctx.store, ctx.workspaceId) === true;
  // Who saves, by name, for the title of the notes kept as a source (never an email address).
  const chooser = React.useContext(ChooserContext);
  // What is typed is kept on this device until it is saved or discarded (readiness 1.2); sign-out removes it.
  const kept = severalKey(ctx.processId);
  const [notes, setNotesState] = React.useState(() => initialNotes || readKept(kept));
  const setNotes = (v: string) => { setNotesState(v); writeKept(kept, v); };
  // The source the notes were saved as, so a retry after a failed save uses it again (readiness 1.3).
  const savedSource = React.useRef<{ key: string; notes: string } | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [proposals, setProposals] = React.useState<Proposal[] | null>(null);
  const [chosen, setChosen] = React.useState<Set<string>>(new Set());
  const [done, setDone] = React.useState<string | null>(null);
  // Any words from the microphone make these answers spoken in the record (3.1); otherwise read by AI from notes.
  const [spoken, setSpoken] = React.useState(false);
  const checkWhole = (p: Proposal) => checksWhole(items.find(i => i.key === p.itemKey)?.target, p.quote, model.meta.name);
  // An answer found for a question that is no longer open (someone else answered it meanwhile) leaves the list: it is
  // neither shown nor saved, and the rest can be saved again (review of 10 December 2026).
  const open = (p: Proposal) => items.some(i => i.key === p.itemKey);
  const shown = proposals?.filter(open) ?? null;
  const gone = proposals ? proposals.length - (shown?.length ?? 0) : 0;
  const ticked = shown ? shown.filter(p => chosen.has(p.itemKey)) : [];

  const find = async () => {
    setError(null); setDone(null);
    try {
      // At most 30 questions a reading (readiness 5.2): a long list is read in parts, one after another.
      const r = await readInBatches(items, async (part, i, parts) => {
        setBusy(readingLine(items.length, i, parts));
        const { segments, ids } = notesSegments(model, part, notes);
        const res = await ctx.store.runAiTask(ctx.workspaceId, answerFromNotes.id, segments);
        return proposalsFrom(model, part, ids, ((res.data as { answers?: NoteFinding[] })?.answers) ?? []);
      });
      // A later part failed: the line says how many were read and how many were not. What the parts before found is
      // shown; with nothing found, the words stay in the box (never "does not answer any" for questions not read).
      if (r.failure !== null) setError(r.read ? partlyReadLine(r.read, items.length, failedLine(r.failure)) : failedLine(r.failure));
      if (r.failure !== null && r.found.length === 0) return;
      setProposals(r.found);
      // An answer to the owner or the objective from a note about one task is not ticked (plan whole-process-check, 1 December 2026).
      setChosen(new Set(r.found.filter(p => p.certainty === 'stated' && !checkWhole(p)).map(p => p.itemKey)));
    } finally { setBusy(null); }
  };

  const apply = async () => {
    if (!proposals) return;
    setBusy('Saving the answers…'); setError(null);
    try {
      const before = model;
      const key = sourceToReuse(savedSource.current, notes) ?? await saveNotesSource(ctx, notes, chooser.name);
      savedSource.current = { key, notes };
      const ops = ticked.map(p => { const item = items.find(i => i.key === p.itemKey); return item ? buildAnswer(item, model, p.answer, `from ${key}: "${p.quote.slice(0, 160)}"`) : null; }).filter((x): x is NonNullable<typeof x> => Boolean(x));
      if (!ops.length) return;
      const ok = await editor.apply(answeredHow(m => ops.reduce<{ model: ProcessModel; patch: JsonPatchOp[] }>((cur, x) => { const r: OpResult = x.op(cur.model); return { model: r.model, patch: [...cur.patch, ...r.patch] }; }, { model: m, patch: [] }), wordsHow(spoken, true)), `Answered ${ops.length} questions (${key})`);
      if (ok) { setDone(`${ops.length} ${ops.length === 1 ? 'answer' : 'answers'} saved. What you said is kept as source ${key}.`); setProposals(null); setNotes(''); setSpoken(false); savedSource.current = null; onSaved?.(before); }
    } catch (e) { setError(failedLine(e)); }
    finally { setBusy(null); }
  };

  if (keptOn) return <KeptLine line={KEPT_LINES.several} testId="kept-several" />;
  return (
    <div className="space-y-3" data-testid="answer-several">
      {!proposals && <>
        <AnswerBox label="Your answers" value={notes} onChange={setNotes} onSpoken={() => setSpoken(true)} rows={7} disabled={Boolean(busy)} maxLength={SEVERAL_LIMIT} sent {...keptVoiceProps(keptOn, voiceProps(voice, ctx.store, ctx.workspaceId))}
          placeholder={'Answer any of the numbered questions, in any order, as you would say it. You can also paste meeting notes or an email reply.\nFor example: MIRO and FB60 can be used by the automation user; MIGO is not available to AP.'} />
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={!notes.trim() || Boolean(busy)} onClick={find}>Find the answers</Button>
          {notes.trim() && <Button variant="ghost" disabled={Boolean(busy)} onClick={() => { setNotes(''); savedSource.current = null; setError(null); }}>{SEVERAL_WORDS.discard}</Button>}
          <span className="text-xs text-slate-500" role="status">{busy ?? ''}</span>
        </div>
        {notes.length >= SEVERAL_LIMIT && <p className="text-xs text-amber-800" data-testid="several-limit">{cutLine(SEVERAL_LIMIT)}</p>}
        {notes.trim() && <p className="text-xs text-slate-500" data-testid="several-kept">{SEVERAL_WORDS.kept}</p>}
      </>}
      {error && <p className="text-sm text-red-700" role="alert" data-testid="several-error">{error}</p>}
      {done && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">{done}</p>}
      {shown && (
        <div className="space-y-3" data-testid="proposals">
          {gone > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950" role="status" data-testid="several-gone">{gone === 1 ? 'One answer found is for a question answered meanwhile; it is no longer listed.' : `${gone} answers found are for questions answered meanwhile; they are no longer listed.`}</p>}
          {shown.length === 0 ? <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-700">What you said does not answer any of the listed questions. Go back and add to it, or answer them one by one.</p> : (
            <ul className="space-y-2">
              {shown.map(p => (
                <li key={p.itemKey} className={cx('rounded-xl border p-4', chosen.has(p.itemKey) ? 'border-[#002C4B] bg-slate-50' : 'border-slate-200')}>
                  <label className="flex gap-3">
                    <input type="checkbox" className="mt-1" checked={chosen.has(p.itemKey)} onChange={e => { const n = new Set(chosen); e.target.checked ? n.add(p.itemKey) : n.delete(p.itemKey); setChosen(n); }} />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900"><span className="mr-1.5 tabular-nums text-slate-500">{items.findIndex(i => i.key === p.itemKey) + 1}.</span>{p.question}</span>
                      <span className="mt-1 block text-sm text-slate-800"><span className="font-semibold text-[#002C4B]">Answer:</span> {p.display}</span>
                      <span className="mt-1 block border-l-2 border-sky-200 pl-2 text-xs italic text-slate-500">“{p.quote}”</span>
                      {p.certainty === 'inferred' && <span className="mt-1 inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-inset ring-amber-200">Read between the lines: check it</span>}
                      {checkWhole(p) && <span className="mt-1 block text-xs text-amber-900" data-testid="check-whole">{WHOLE_PROCESS_LINE}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {shown.length > 0 && <Button disabled={ticked.length === 0 || Boolean(busy)} onClick={apply}>Save {ticked.length} {ticked.length === 1 ? 'answer' : 'answers'}</Button>}
            <Button variant="ghost" disabled={Boolean(busy)} onClick={() => setProposals(null)}>Back to what I said</Button>
            <span className="text-xs text-slate-500" role="status">{busy ?? ''}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** A failed reading in plain words: the server's code decides (`readingFailedLine`). */
export const failedLine = (e: unknown): string => readingFailedLine((e as { code?: string })?.code, troubleWords(e));

/** The words kept on this device; never throws (storage may be off or full). */
function readKept(key: string): string {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}
function writeKept(key: string, value: string): void {
  try { if (value.trim()) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* the words stay in the box */ }
}

/**
 * Keeps what the person said as a source of the process, so answers can name it. Returns its key. The title names
 * the person by `name` (their name in the workspace), never by `ctx.me`, which may be their email address.
 */
export async function saveNotesSource(ctx: NotesContext, notes: string, name = ''): Promise<string> {
  let n = 1; while (ctx.sourceKeys.includes(`ans-${n}`)) n++;
  const key = `ans-${n}`;
  const paras = notes.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const segments: IngestSegment[] = paras.map((text, i) => ({ id: `${key}:${i + 1}`, sourceId: key, kind: 'paragraph', text, locator: { lineStart: i + 1 } }));
  await ctx.store.addSource(ctx.processId, { key, title: answersTitle(name, new Date().toISOString()), fileName: '', format: 'txt', kind: 'Answers session', segments, inferred: false, warnings: [], byteSize: new Blob([notes]).size });
  ctx.sourceKeys.push(key);
  ctx.onSourcesChanged();
  return key;
}
