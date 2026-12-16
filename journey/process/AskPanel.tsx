// "Ask Avala" on a process: the Avala assistant, read-only (domain/assistant/ask.ts). It answers only from
// this process's record, and every sentence links to the fact it came from. It changes nothing and saves
// nothing; the conversation goes when the panel closes.
import React from 'react';
import type { JourneyStore, SourceRow } from '../store/types.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { answerGroups, AskError, askFailure, askSegments, readAnswer, validateQuestion, type Answer, type Target } from '../../domain/assistant/ask.ts';
import type { AskSubject } from './askSubjects.ts';
import { RECORDED_LABEL } from '../../domain/assistant/recorded.ts';
import { answerAction, citedFacts, figureTiles, followUps, STAGE_ORDER } from '../../domain/assistant/present.ts';
import type { ProcessAssessment } from '../../domain/assess/process.ts';
import type { StageId } from '../../domain/workspace/route.ts';
import { troubleWords } from '../../domain/site/trouble.ts';
import { AskMark, Button, cx, ErrorNote, messageOf, Spinner } from '../ui.tsx';
import { SidePanel, SourceList } from './widgets.tsx';
import { nextQuestion, submitQuestion, waitingNote } from '../../domain/assistant/queue.ts';
import { TEARDOWN_ASK_NOTE } from '../../domain/site/teardowns.ts';
import { DEMO_BASE } from '../../domain/site/pages.ts';
import { useTeardown } from '../teardown.tsx';
import { SENT_LINE } from '../../domain/ai/sentLine.ts';
import { aiFailureOf, canTryAgain, notAskedLine } from '../../domain/ai/unavailable.ts';
import { heldCounts, heldLine } from '../../domain/ai/holdBack.ts';

type Turn = { question: string; answer?: Answer; error?: string; recorded?: boolean };

export function AskPanel({ store, workspaceId, subject, about, stages = STAGE_ORDER, onOpen, onClose }: {
  store: JourneyStore; workspaceId: string;
  /** What is asked about (a process, a board) and how its facts are built: journey/process/askSubjects.ts. */
  subject: AskSubject;
  /** What the panel is asking about, and the choice of another (the top bar's panel, journey/AskAvala.tsx). */
  about?: React.ReactNode;
  /** The stages this workspace uses: the answer's action opens only one of them. */
  stages?: StageId[];
  onOpen: (target: Target) => void; onClose: () => void;
}) {
  const teardown = useTeardown();
  const [record, setRecord] = React.useState<unknown>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [question, setQuestion] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Questions asked before the panel could answer them: kept, shown, and asked in order once it can.
  const [waiting, setWaiting] = React.useState<string[]>([]);
  const waitingNow = React.useRef(waiting);
  waitingNow.current = waiting;
  const end = React.useRef<HTMLDivElement>(null);
  // The line under the box (#311's follow-up, 7 December 2026): a question is sent to the workspace's AI provider, except
  // in the demo, which answers from recordings, and where the workspace has no AI.
  const sent = store.aiAvailable && store.kind !== 'demo';
  const sentId = React.useId();
  // What the server will hold back of the question, as it is typed (the hold-back rule, as AnswerBox has it since #315).
  const held = React.useMemo(() => (sent ? heldLine(heldCounts(question)) : ''), [sent, question]);

  // The record the answers come from: read once when the panel opens.
  React.useEffect(() => {
    let live = true;
    subject.load().then(r => { if (live) setRecord(r); })
      .catch(e => { if (live) setLoadError(troubleWords(e)); });
    return () => { live = false; };
  }, [subject]);

  React.useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns, waiting]);

  const ask = (text: string) => {
    setError(null);
    let q: string;
    try { q = validateQuestion(text, subject.noun); } catch (x) { setError(x instanceof AskError ? x.message : troubleWords(x)); return; }
    setQuestion('');
    const step = submitQuestion({ ready: Boolean(record), busy, waiting }, q);
    if (step.ask) run(step.ask); else setWaiting(step.waiting);
  };
  React.useEffect(() => {
    const step = nextQuestion({ ready: Boolean(record), busy, waiting });
    if (step.ask) { setWaiting(step.waiting); run(step.ask); }
  }, [record, busy, waiting]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (q: string) => {
    if (!record) return;
    // The last answered turns go along so a follow-up ("and who owns it?") is understood; they are never cited.
    const earlier = turns.filter(t => t.answer).map(t => ({ question: t.question, answer: t.answer! }));
    setBusy(true);
    setTurns(t => [...t, { question: q }]);
    try {
      const facts = await subject.facts(q, record);
      const r = await store.runAiTask(workspaceId, subject.task.id, askSegments(q, facts, earlier) as never);
      const answer = readAnswer(r.data, facts);
      setTurns(t => t.map((x, i) => (i === t.length - 1 ? { ...x, answer, recorded: r.recorded } : x)));
    } catch (x) {
      const line = askFailure(troubleWords(x), typeof (x as { code?: unknown })?.code === 'string' ? (x as { code: string }).code : undefined);
      setTurns(t => t.map((y, i) => (i === t.length - 1 ? { ...y, error: line } : y)));
      // The question goes back into the box, unless something else has been typed there since (overnight plan of
      // 9 December 2026: what the person typed stays in the box).
      setQuestion(cur => (cur.trim() ? cur : q));
      // After a failure that trying again cannot mend (the AI unavailable, a key, the allowance), the questions
      // waiting are not sent one after another to fail the same way: each is shown, not asked, with the line.
      const left = waitingNow.current;
      if (!canTryAgain(aiFailureOf(x)) && left.length) {
        setWaiting([]);
        setTurns(t => [...t, ...left.map(question => ({ question, error: notAskedLine(line) }))]);
      }
    } finally { setBusy(false); }
  };

  return (
    <SidePanel title="Ask Avala" onClose={onClose} wide brand={<AskMark />}>
      <div className="flex min-h-full flex-col" data-testid="ask-panel">
        {about}
        <p className="text-sm leading-6 text-slate-600">{subject.intro}</p>
        {teardown && <p data-testid="ask-teardown-note" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">{TEARDOWN_ASK_NOTE.text} <a href={DEMO_BASE} className="font-semibold underline">{TEARDOWN_ASK_NOTE.link}</a>.</p>}
        <ErrorNote message={loadError} />
        {!record && !loadError && <div className="mt-6"><Spinner /></div>}
        <div className="mt-5 flex-1 space-y-6" aria-live="polite">
          {record && !turns.length && (
            <div role="group" className="flex flex-wrap gap-2" aria-label="Questions to start with">
              {subject.suggested.map(s => <button key={s} type="button" onClick={() => ask(s)} className="rounded-full bg-slate-100 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-200">{s}</button>)}
            </div>
          )}
          {turns.map((t, n) => {
            // Two questions to ask next, by rule from what the last answer cited, never one already asked.
            // After a recorded answer (the demo), the other suggested questions, which are recorded too.
            const asked = turns.map(x => x.question.toLowerCase());
            const next = !t.answer || n !== turns.length - 1 || busy ? []
              : t.recorded ? subject.suggested.filter(s => !asked.includes(s.toLowerCase())).slice(0, 2)
              : followUps(t.answer, turns.map(x => x.question), stages, 2, subject.kind);
            return (
              <section key={n} aria-label={`Question ${n + 1}`} data-testid="ask-turn">
                <p className="ml-auto w-fit max-w-[90%] rounded-xl bg-[#002C4B] px-3.5 py-2 text-sm text-white">{t.question}</p>
                {!t.answer && !t.error && <p className="mt-3 text-sm text-slate-500">Reading the record…</p>}
                {t.error && <p role="alert" className="mt-3 text-sm text-red-700">{t.error}</p>}
                {t.answer && t.recorded && <p className="mt-3 text-xs font-medium text-slate-500" data-testid="ask-recorded">{RECORDED_LABEL}</p>}
                {t.answer && <AnswerView answer={t.answer} assessment={record ? subject.assessment(record) : null} stages={stages} onOpen={onOpen} />}
                {next.length > 0 && (
                  <div role="group" aria-label="Ask next" className="mt-4 flex flex-wrap gap-2">
                    {next.map(q => <button key={q} type="button" onClick={() => ask(q)} className="rounded-full border border-slate-300 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50">{q}</button>)}
                  </div>
                )}
              </section>
            );
          })}
          {waiting.map((q, n) => (
            <section key={`w${n}`} aria-label={`Waiting question ${n + 1}`} data-testid="ask-waiting">
              <p className="ml-auto w-fit max-w-[90%] rounded-xl bg-[#002C4B]/80 px-3.5 py-2 text-sm text-white">{q}</p>
              <p role="status" className="mt-3 text-sm text-slate-600">{waitingNote({ ready: Boolean(record), failed: Boolean(loadError) })}</p>
            </section>
          ))}
          <div ref={end} />
        </div>
        <form className="sticky bottom-0 mt-6 border-t border-slate-100 bg-white pt-4" onSubmit={e => { e.preventDefault(); ask(question); }}>
          <label htmlFor="ask-question" className="sr-only">Your question</label>
          <textarea id="ask-question" rows={2} value={question} maxLength={500} placeholder={subject.placeholder} aria-describedby={sent ? sentId : undefined}
            onChange={e => setQuestion(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(question); } }}
            className="block w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm leading-6 focus:border-[#002C4B] focus:outline-none focus:ring-2 focus:ring-[#002C4B]/20" />
          {sent && <p id={sentId} className="mt-1.5 text-xs text-slate-500" data-testid="sent-line">{SENT_LINE}</p>}
          {sent && <p className="text-xs font-medium text-slate-600" aria-live="polite" data-testid="held-line">{held}</p>}
          <ErrorNote message={error} />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">Enter to ask, Shift + Enter for a new line</span>
            <Button type="submit" disabled={!question.trim()}>{busy || !record ? 'Ask when ready' : 'Ask'}</Button>
          </div>
        </form>
      </div>
    </SidePanel>
  );
}

/**
 * One answer: the sentences with their numbers, what the record does not hold, one action that opens where
 * most of the facts live, and the sources as compact chips that show their quote when opened. The layout
 * is decided by rule (domain/assistant/present.ts); nothing here is written by the AI.
 */
function AnswerView({ answer, assessment, stages, onOpen }: { answer: Answer; assessment?: ProcessAssessment | null; stages: StageId[]; onOpen: (t: Target) => void }) {
  const cited = citedFacts(answer);
  const num = (id: string) => cited.findIndex(f => f.id === id) + 1;
  const [shown, setShown] = React.useState<string | null>(null);
  if (!answer.sentences.length) {
    return <p className="mt-3 rounded-lg bg-amber-50 px-3.5 py-2.5 text-sm leading-6 text-amber-950 ring-1 ring-inset ring-amber-200">{answer.missing || 'The record of this process does not answer that.'}</p>;
  }
  const action = answerAction(answer, stages);
  const open = cited.find(f => f.id === shown) ?? null;
  const tiles = figureTiles(answer, assessment);
  const cite = (x: Answer['sentences'][number]) => (
    <sup className="ml-0.5"><a href={`#cite-${x.fact.id}`} onClick={() => setShown(x.fact.id)} className="font-semibold text-[#002C4B] no-underline hover:underline" aria-label={`Source ${num(x.fact.id)}: ${x.fact.label}`}>{num(x.fact.id)}</a></sup>
  );
  return (
    <div className="mt-3" data-testid="ask-answer">
      {answer.lead ? (
        <>
          {/* The direct answer first; the figures beside it are worked out by rule, never by the AI. */}
          <p className="border-l-[3px] border-[#E69F00] pl-3 text-[15px] font-semibold leading-7 text-slate-900" data-testid="ask-lead">{answer.lead.text}{cite(answer.lead)}</p>
          {tiles.length > 0 && (
            <dl className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}>
              {tiles.map(t => (
                <div key={t.label} className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-inset ring-slate-200">
                  <dt className="text-xs text-slate-500">{t.label}</dt>
                  <dd className="font-display text-lg font-semibold text-[#002C4B]">{t.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {answerGroups(answer).map((g, gi) => (
            <div key={gi} className="mt-3">
              {g.heading && <p className="text-xs font-semibold text-slate-500">{g.heading}</p>}
              <ul className="mt-1 space-y-1">
                {g.sentences.map((x, i) => <li key={i} className="flex gap-2 text-sm leading-6 text-slate-800"><span aria-hidden="true" className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-slate-400" /><span>{x.text}{cite(x)}</span></li>)}
              </ul>
            </div>
          ))}
        </>
      ) : (
        <p className="text-sm leading-7 text-slate-800">
          {answer.sentences.map((x, i) => <React.Fragment key={i}>{i > 0 && ' '}{x.text}{cite(x)}</React.Fragment>)}
        </p>
      )}
      {answer.missing && <p className="mt-2 text-sm text-amber-900"><span className="font-semibold">Not in the record:</span> {answer.missing}</p>}
      {action && (
        <Button variant="secondary" className="mt-3" onClick={() => onOpen(action.target)}>
          {action.label}<svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8h10M9 4l4 4-4 4" /></svg>
        </Button>
      )}
      <div className="mt-3 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-slate-500" id={`sources-${cited[0]!.id}`}>Sources</span>
          <ul className="contents" aria-labelledby={`sources-${cited[0]!.id}`}>
            {cited.map((f, i) => (
              <li key={f.id} id={`cite-${f.id}`} data-testid="ask-citation">
                <button type="button" aria-expanded={shown === f.id} onClick={() => setShown(shown === f.id ? null : f.id)}
                  className={cx('max-w-[16rem] truncate rounded-md px-2 py-1 text-left text-xs', shown === f.id ? 'bg-[#002C4B] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>
                  <span className="font-semibold">{i + 1}</span> · {f.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
        {open && (
          <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-600 ring-1 ring-inset ring-slate-200" data-testid="ask-quote">
            <p className="font-semibold text-slate-700">{num(open.id)} · {open.label}</p>
            {open.target.kind === 'source'
              ? <div className="mt-1"><SourceList sources={[open.target.ref]} sourceTitle={() => open.label} /></div>
              : <p className="mt-1">“{answer.sentences.find(s => s.fact.id === open.id)!.quote}”</p>}
            {open.target.kind !== 'source' && <button type="button" onClick={() => onOpen(open.target)} className="mt-1.5 font-medium text-[#002C4B] hover:underline">Open where this is</button>}
          </div>
        )}
      </div>
    </div>
  );
}
