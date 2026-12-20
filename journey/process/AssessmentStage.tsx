// The Assessment stage: one assessment per process, computed from the model by a fixed scoring
// model. It shows the recommended approach, the ranking of the alternatives, why, and the result
// for every step. People change it by correcting the facts it rests on, or by overriding a step
// with a rationale; both persist, and the scoring's own answer stays visible.
import { coverageNotice } from '../../domain/assess/coverage.ts';
import React from 'react';
import type { ProcessModel, SystemRef } from '../../domain/processModel/types.ts';
import { answeredHow } from '../../domain/questions/answered.ts';
import { addQuestion, answerApiCoverage, setStepTrait, setSystemUiAllowed, setSystemUiStable, type TraitName } from '../../domain/processModel/patch.ts';
import { hashModel } from '../../domain/processModel/hash.ts';
import { orderedSteps } from '../../domain/processModel/selectors.ts';
import { APPROACH_LABEL, COMPLEXITY_PENALTY, MODEL_VERSION, type Approach, type ApproachScore, type FactorScore, type StepScore } from '../../domain/assess/scoring.ts';
import { apiHeldText, assessProcess, type ProcessAssessment } from '../../domain/assess/process.ts';
import { stagePart, stageViews } from '../../domain/assess/stageViews.ts';
import type { AssessmentSettings } from '../../domain/assess/settings.ts';
import { DeliveryPlanPanel } from './DeliveryPlanPanel.tsx';
import { EffortCard } from './EffortCard.tsx';
import { readyDocuments } from '../../domain/work/effort.ts';
import { deliveryPlan } from '../../domain/plan/delivery.ts';
import { provisionalNote } from '../../domain/reference/typical.ts';
import { useQuestionPlan } from './sourceLook.ts';
import { assessmentResult } from '../../domain/assess/record.ts';
import { followChoices } from './requirementsFollow.ts';
import { DecisionError, whoChose, effectiveApproach, emptyDecisions, withCosts, withOverride, withoutOverride, withRate, type Decisions } from '../../domain/assess/decisions.ts';
import { enteredByName, enteredByShown } from '../../domain/assess/enteredBy.ts';
import { PAYBACK_YEARS, PROVISIONAL_LINE, paybackOf } from '../../domain/assess/payback.ts';
import { applyTraitFindings, batches, stepTraits, traitSegments, type TraitFinding } from '../../domain/assess/traits.ts';
import { applyProfileFindings, profileFacts, profileSegments, type ProfileFinding } from '../../domain/assess/profileFacts.ts';
import type { JourneyStore, SourceRow } from '../store/types.ts';
import { troubleWords } from '../../domain/site/trouble.ts';
import { Button, cx, ErrorNote, messageOf } from '../ui.tsx';
import { useModelEditor, type ModelEditor } from './useModelEditor.ts';
import { coarsePatch } from './SourcesStage.tsx';
import { ChooserContext, chosenBy, Select, SidePanel, SourceList, StatusBadge } from './widgets.tsx';
import { AssessmentReport } from './AssessmentReport.tsx';
import { DecisionsConflictNote, useDecisionsStamp, type DecisionsRefusal, type WriteDecisions } from './DecisionsConflict.tsx';
import { AssessmentWhy } from './AssessmentWhy.tsx';
import { AbsentOperations, ApiCoverageAnswer } from './ApiCoverageAnswer.tsx';
import { AssessmentInputs } from './AssessmentInputs.tsx';
import { LastChangeImpact, useImpactContext } from './ImpactNote.tsx';
import { AssessmentPriority } from './AssessmentPriority.tsx';
import { GapsAssistant } from './GapsAssistant.tsx';
import { useOpenGaps, type GapsMode } from './openGaps.ts';
import { assessmentLine } from '../../domain/questions/result.ts';
import { DEFAULT_DOCUMENT_SETTINGS, type DocumentSettings } from '../../domain/docs/branding.ts';
import { APPROACH_TONE, CONFIDENCE_LABEL, HUMAN_LABEL, RANK_LABEL, ScoreBar, pct, range, stepLabel } from './assessmentShared.tsx';
import { sourcesToRead } from './keptSources.ts';

const APPROACHES = Object.keys(APPROACH_LABEL) as Approach[];

export function ApproachChip({ approach, label }: { approach: Approach; label?: string }) {
  return <span data-testid="recommendation" className={cx('inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', APPROACH_TONE[approach].chip)}>{label ?? APPROACH_LABEL[approach]}</span>;
}

function AiBadge({ s, approach }: { s: StepScore; approach: Approach }) {
  const cls = 'whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold';
  if (!s.alreadyAutomated && (approach === 'ai_assist' || approach === 'agent')) return <span data-testid="ai-badge" className={cx(cls, 'bg-violet-100 text-violet-900')}>AI needed</span>;
  if (!s.alreadyAutomated && (approach === 'rpa' || approach === 'api')) return <span data-testid="ai-badge" className={cx(cls, 'bg-emerald-100 text-emerald-900')}>AI unnecessary</span>;
  return <span data-testid="ai-badge" className={cx(cls, 'bg-slate-100 text-slate-600')}>No AI</span>;
}

export function AssessmentStage({ store, processId, workspaceId, model, working, revisionId, canEdit, me, sources, onSaved, onSourcesChanged, documents = true }: {
  store: JourneyStore; processId: string; workspaceId: string; model: ProcessModel; working: { id: string; seq: number } | null;
  revisionId: string; canEdit: boolean; me: string; sources: SourceRow[]; onSaved: () => void;
  /** Answers from notes are kept as a source of the process (package 16): the page reloads its sources. */
  onSourcesChanged?: () => void;
  /** Whether the organisation uses the documents (Closing the gaps says nothing of them otherwise). */
  documents?: boolean;
}) {
  const editor = useModelEditor(store, processId, { model, working }, onSaved, { plainFailures: true });
  const [decisions, setDecisions] = React.useState<Decisions | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const [reading, setReading] = React.useState<string | null>(null);
  const [view, setView] = React.useState<'assessment' | 'inputs' | 'report'>('assessment');

  const [settings, setSettings] = React.useState<AssessmentSettings | undefined>(undefined);
  // The decisions with the stamp of the row they came from (round 2 of 10 to 11 December, block 1): a save names it.
  const stamped = useDecisionsStamp(store, processId, setDecisions, e => setError(troubleWords(e)));
  React.useEffect(() => { store.getSettings(workspaceId).then(r => setSettings(r.settings)).catch(e => setError(troubleWords(e))); }, [store, workspaceId]);

  const d = decisions ?? emptyDecisions();
  // Two assessments of the same process, and which part of the stage shows which (domain/assess/stageViews.ts):
  // `result` is the scoring alone (the step rows, the ranking, why each step got its recommendation), `chosen`
  // follows people's choices (the headline, readiness, ease, hours, priority, payback and the inputs), as the
  // Portfolio, the cards and the documents do.
  const views = React.useMemo(() => stageViews(editor.model, { settings, decisions: d }), [editor.model, settings, d]);
  const result = stagePart(views, 'steps');
  const chosen = stagePart(views, 'headline');
  const chooser = React.useContext(ChooserContext);
  const questionPlanNow = useQuestionPlan(processId, editor.model).plan;
  const firstQuestions = questionPlanNow.now.length;
  // Closing the gaps on this stage (package 16): from the line below, from Ask Avala, or from My work.
  const [gaps, setGaps] = React.useState<GapsMode | null>(null);
  useOpenGaps(processId, 'assessment', setGaps);
  // The open questions that could change the recommendation, read by the same triage Closing the gaps lists them with.
  const questionsLine = React.useMemo(() => assessmentLine(editor.model, assessProcess(editor.model)), [editor.model]);
  const [docSettings, setDocSettings] = React.useState<DocumentSettings>(DEFAULT_DOCUMENT_SETTINGS);
  React.useEffect(() => { if (gaps) store.getDocumentSettings(workspaceId).then(setDocSettings).catch(() => { /* the question files keep the plain look */ }); }, [store, workspaceId, gaps]);
  // The preview reads the decisions as they are on screen, overrides made here included.
  const loadedImpact = useImpactContext(store, processId, workspaceId);
  const impact = React.useMemo(() => (loadedImpact && decisions ? { ...loadedImpact, decisions, ...(settings ? { settings } : {}) } : null), [loadedImpact, decisions, settings]);

  const write: WriteDecisions = (next, read) => store.saveAssessment(processId, {
    revisionId: working?.id ?? revisionId, modelHash: hashModel(editor.model), rulesVersion: MODEL_VERSION, decisions: next,
    result: assessmentResult(result, next), ...read,
  });
  const save = async (next: Decisions, over?: DecisionsRefusal) => {
    setError(null);
    const prev = decisions;
    if (!over) setDecisions(next);
    try {
      const done = await stamped.save(prev ?? emptyDecisions(), next, write, over);
      if (!done) return; // refused: theirs are on the screen, mine waits in the note
      setDecisions(done.saved);
      // A person's choice for a step withdrawn or changed: the requirements follow at once (requirementsFollow.ts).
      if (prev) await followChoices(store, processId, editor.model, done.before, done.saved);
    } catch (e) { setDecisions(prev); setError(troubleWords(e)); }
  };

  const readTraits = async () => {
    setError(null);
    try {
      const steps = orderedSteps(editor.model);
      setReading(`Reading the sources for ${steps.length} steps…`);
      // A person's own words are left out when the workspace keeps them from the AI; the documents are read (#383).
      const loaded = await Promise.all((await sourcesToRead(store, workspaceId, sources.filter(s => !s.archived))).map(async s => ({ key: s.key, segments: await store.getSourceSegments(s.id) })));
      const groups = batches(steps, 5);
      // The process-level facts (change expected, remote desktop) are read in parallel, from the passages that mention them.
      const profile = profileSegments(editor.model, loaded);
      const profileRun: Promise<ProfileFinding[]> = profile.segments.length
        ? store.runAiTask(workspaceId, profileFacts.id, profile.segments).then(r => ((r.data as { findings?: ProfileFinding[] })?.findings) ?? []).catch(() => [])
        : Promise.resolve([]);
      let done = 0;
      const findings: TraitFinding[] = [];
      const ingest = new Map();
      const owners = new Map<string, Set<string>>();
      await Promise.all(groups.map(async group => {
        const { segments, ingest: map, owners: own } = traitSegments(editor.model, group, loaded);
        for (const [k, v] of map) ingest.set(k, v);
        for (const [k, v] of own) owners.set(k, v);
        const r = await store.runAiTask(workspaceId, stepTraits.id, segments);
        findings.push(...(((r.data as { findings?: TraitFinding[] })?.findings) ?? []));
        done++;
        setReading(`Reading the sources: ${done} of ${groups.length} groups of steps done…`);
      }));
      const profileFound = await profileRun;
      const count = { n: 0 };
      await editor.apply(m => {
        const { model: withTraits, changes } = applyTraitFindings(m, findings, ingest, { owners, replace: true });
        const { model: next, changes: more } = applyProfileFindings(withTraits, profileFound, profile.ingest);
        count.n = changes.length + more.length;
        return { model: next, patch: count.n ? coarsePatch(m, next) : [] };
      }, 'Read assessment facts from the sources');
      setReading(count.n ? `Done: ${count.n} facts read from the sources, each with its quote.` : 'Done: the sources settle no further facts.');
    } catch (e) {
      setReading(null);
      setError(troubleWords(e));
    }
  };

  const newApiQuestions = result.questions.filter(q => !editor.model.openQuestions.some(x => x.question === q.question));
  const addApiQuestions = () => editor.apply(m => {
    let cur: { model: ProcessModel; patch: ReturnType<typeof coarsePatch> } = { model: m, patch: [] };
    for (const q of newApiQuestions) {
      if (cur.model.openQuestions.some(x => x.question === q.question)) continue;
      const r = addQuestion(cur.model, { target: q.target, question: q.question, whyItMatters: q.whyItMatters });
      cur = { model: r.model, patch: [...cur.patch, ...r.patch] };
    }
    return cur;
  }, `Asked ${newApiQuestions.length} API question${newApiQuestions.length === 1 ? '' : 's'}`);

  // A person's answer to "Does X have an API that covers <step>?" (package 13 B).
  const answerApi = (systemId: string, covers: string[], notCovers: string[]) => {
    const name = editor.model.systems.find(s => s.id === systemId)?.name ?? 'an application';
    return editor.apply(answeredHow(m => answerApiCoverage(m, { systemId, covers, notCovers }), 'typed'), covers.length ? `API of ${name} does ${covers.length} ${covers.length === 1 ? 'step' : 'steps'}` : `API of ${name} does not do ${notCovers.length === 1 ? 'the step' : `${notCovers.length} steps`}`);
  };

  const steps = orderedSteps(editor.model);
  const byStep = new Map<string, StepScore>(result.steps.map(r => [r.stepId, r] as [string, StepScore]));
  const current = open ? byStep.get(open) : undefined;

  if (gaps) return (
    <>
      <ErrorNote message={editor.error} />
      <React.Fragment key={gaps}><GapsAssistant processId={processId} model={editor.model} editor={editor} canEdit={canEdit} onClose={() => setGaps(null)} opening={gaps} backLabel="Back to the assessment" documents={documents}
        notes={{ store, workspaceId, processId, me, sourceKeys: sources.map(s => s.key), onSourcesChanged: onSourcesChanged ?? (() => {}), aiAvailable: store.aiAvailable }} branding={docSettings.branding} /></React.Fragment>
    </>
  );
  if (view === 'report') return <AssessmentReport model={editor.model} result={stagePart(views, 'report')} scoring={result} decisions={d} onBack={() => setView('assessment')} />;

  // How many of the Inputs view's lines have a value. Not the same figure as "N% of the facts are known"
  // under the confidence (the facts behind the recommendations), so the tab does not say "known".
  const known = Math.round(stagePart(views, 'inputs').priority.inputs.share * 100);
  const tabs = (
    <div role="tablist" aria-label="Assessment views" className="inline-flex rounded-lg bg-slate-200/70 p-0.5">
      {([['assessment', 'Result'], ['inputs', `Inputs · ${known}% complete`]] as const).map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}
          className={cx('rounded-md px-4 py-1.5 text-sm font-semibold transition', view === id ? 'bg-white text-[#002C4B] shadow-sm' : 'text-slate-600 hover:text-slate-900')}>{label}</button>
      ))}
    </div>
  );

  if (view === 'inputs') return (
    <div className="space-y-6">
      {tabs}
      <ErrorNote message={error ?? editor.error} />
      <LastChangeImpact editor={editor} context={impact} />
      <AssessmentInputs model={editor.model} result={stagePart(views, 'inputs')} editor={editor} canEdit={canEdit} aiAvailable={store.aiAvailable} reading={reading} onRead={readTraits} />
    </div>
  );

  return (
    <div className="space-y-6">
      {tabs}
      <ErrorNote message={error ?? editor.error} />
      {stamped.refusal && (
        <DecisionsConflictNote refusal={stamped.refusal} model={editor.model} busy={stamped.busy}
          onSaveMine={() => void save(stamped.refusal!.mine, stamped.refusal!)} onTakeTheirs={stamped.dismiss} />
      )}
      {/* A process started from a typical one is assessed provisionally until its steps are confirmed (part I). */}
      {provisionalNote(editor.model) && <p className="rounded-xl bg-orange-50 px-4 py-3 text-sm leading-6 text-orange-950 ring-1 ring-inset ring-orange-200" data-testid="provisional">{provisionalNote(editor.model)}</p>}
      {/* The stricter API rule of 18 November 2026 changed figures here: said, not done silently (package 13 B). */}
      {coverageNotice(result.coverageNarrowed, 'assessment') && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950 ring-1 ring-inset ring-amber-200" data-testid="coverage-notice">{coverageNotice(result.coverageNarrowed, 'assessment')}</p>}
      {/* An approach decided for the whole process stays in effect here until a person removes it (package 9). */}
      {editor.model.meta.decidedApproach && (
        <p className="rounded-xl bg-sky-50 px-4 py-2.5 text-sm leading-6 text-sky-950 ring-1 ring-inset ring-sky-200" data-testid="decided-in-effect">
          <span className="font-semibold">{APPROACH_LABEL[editor.model.meta.decidedApproach.approach]} was decided for the whole process</span> and is in effect for every step a person has not set themselves, where it can do the step. The scoring's own recommendation is shown beside it. To go back to the scoring alone, remove the decided approach in The brief, on the Process page.
        </p>
      )}
      <Hero result={chosen} scoring={result} onReport={() => setView('report')} />
      {/* The delivery plan follows the approach in effect, people's choices included (part B). */}
      <DeliveryPlanPanel model={editor.model} result={chosen} firstQuestions={firstQuestions} />
      {/* What it took to get here, counted from what is recorded (part H). */}
      <EffortCard store={store} processId={processId} model={editor.model} sources={sources} plan={{ now: questionPlanNow.now.length, found: questionPlanNow.found.length, wait: questionPlanNow.wait.length, deferred: questionPlanNow.deferred.length }} documents={readyDocuments(deliveryPlan(editor.model, chosen).docs)} />
      {result.assessed > 0 && <Ranking result={stagePart(views, 'ranking')} />}
      {result.assessed > 0 && <AssessmentPriority model={editor.model} result={stagePart(views, 'priority')} onInputs={() => setView('inputs')} onOpenStep={setOpen}
        questions={questionsLine && { text: questionsLine.text, onAnswer: canEdit ? () => setGaps('focused') : undefined }} />}
      {result.assessed > 0 && (
        <AssessmentWhy model={editor.model} result={stagePart(views, 'why')} onOpenStep={setOpen} canEdit={canEdit} aiAvailable={store.aiAvailable} reading={reading} onRead={readTraits}
          newApiQuestions={newApiQuestions.length} onAddQuestions={addApiQuestions} onAnswerApi={answerApi} />
      )}
      <Benefit result={stagePart(views, 'benefit')} decisions={d} canEdit={canEdit && decisions !== null} onSave={save} />

      <section aria-label="Steps">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">Step by step</h3>
            <p className="text-sm text-slate-500">Select a step to see its scores and the facts behind them, and to correct or override.</p>
          </div>
          <span className="text-xs text-slate-500" data-testid="save-state">{editor.saving ? 'Saving…' : ''}</span>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
              <tr>{['#', 'Step', 'Recommendation', 'Score', 'Next best', 'AI', 'Person', 'Confidence'].map(h => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {steps.map((s, i) => {
                const r = byStep.get(s.id)!;
                const eff = effectiveApproach(r, d);
                const top = r.scores.find(x => x.approach === eff.approach);
                const next = r.scores.find(x => x.approach !== eff.approach && x.approach !== 'human');
                return (
                  <tr key={s.id} data-testid="assessment-row" className="cursor-pointer align-top transition-colors hover:bg-slate-50" onClick={() => setOpen(s.id)}>
                    <td className="px-4 py-3 text-xs tabular-nums text-slate-500">{i + 1}</td>
                    <td className="px-4 py-3">
                      <button type="button" className="text-left font-medium text-slate-900 hover:text-[#002C4B] hover:underline" aria-label={`Assessment of ${s.name}`}>{s.name}</button>
                      <p className="mt-0.5 max-w-md text-xs leading-5 text-slate-500">{eff.override ? eff.override.rationale : r.reason}</p>
                    </td>
                    <td className="px-4 py-3">
                      <ApproachChip approach={eff.approach} label={stepLabel(r, eff.approach)} />
                      {eff.override && <p className="mt-1 text-[11px] text-slate-500" data-testid="overridden">Overridden by {whoChose(eff.override, chooser.names)}</p>}
                    </td>
                    <td className="w-28 px-4 py-3">
                      {top ? <><span className="text-sm font-semibold tabular-nums text-slate-900">{top.score}</span><span className="text-xs text-slate-500"> / 100</span><ScoreBar score={top.score} approach={top.approach} className="mt-1.5" /></> : <span className="text-xs text-slate-500">Not scored</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{next && !r.alreadyAutomated ? <>{APPROACH_LABEL[next.approach]} <span className="tabular-nums text-slate-500">{next.score}</span></> : ''}</td>
                    <td className="px-4 py-3"><AiBadge s={r} approach={eff.approach} /></td>
                    <td className="px-4 py-3 text-xs text-slate-700">{HUMAN_LABEL[eff.override && eff.approach === 'human' ? 'does_it' : r.human]}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{r.alreadyAutomated ? '' : CONFIDENCE_LABEL[r.confidence]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {current && (
        <SidePanel wide title={steps.find(s => s.id === current.stepId)?.name ?? ''} onClose={() => setOpen(null)}>
          <StepDetail model={editor.model} result={current} decisions={d} canEdit={canEdit} editor={editor}
            onOverride={(approach, rationale) => { try { save(withOverride(d, current, { approach, rationale, ...chosenBy(chooser) })); return true; } catch (e) { return e instanceof DecisionError ? e.message : false; } }}
            onClearOverride={() => save(withoutOverride(d, current.stepId))} />
        </SidePanel>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the process

/** The headline follows people's choices; when they change it, the scoring's own verdict is said underneath. */
function Hero({ result, scoring, onReport }: { result: ProcessAssessment; scoring: ProcessAssessment; onReport: () => void }) {
  const differs = result.verdict !== scoring.verdict || result.split !== scoring.split;
  const fired = result.cautions.filter(c => c.fired);
  const stats: [string, string, string][] = [
    [`${Math.round(result.automationFit * 100)}%`, 'of steps fit automation', `${result.assessed - result.counts.human} of ${result.assessed}`],
    [String(result.aiSteps), result.aiSteps === 1 ? 'step needs AI' : 'steps need AI', result.aiSteps === 0 ? 'Rules do the work' : `of ${result.assessed}`],
    [CONFIDENCE_LABEL[result.confidence], 'confidence', `${Math.round(result.knownShare * 100)}% of the facts are known`],
  ];
  return (
    <section aria-label="Recommended approach" className="relative overflow-hidden rounded-xl bg-[#002C4B] p-7 text-white shadow-lg sm:p-9">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#FFBC03]/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 left-1/3 h-72 w-72 rounded-full bg-sky-400/10 blur-3xl" />
      <div className="relative flex flex-wrap items-start justify-between gap-6">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold text-[#FFBC03]">{differs ? 'Approach, with people\'s choices' : 'Recommended approach'}</p>
          <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl" data-testid="verdict">{result.verdict}</h2>
          <p className="mt-3 text-base leading-7 text-slate-200" data-testid="split">{result.split}</p>
          {apiHeldText(result, 'headline') && <p className="mt-2 rounded-lg bg-amber-400/15 px-3 py-2 text-sm leading-6 text-amber-100 ring-1 ring-inset ring-amber-300/30" data-testid="api-held">{apiHeldText(result, 'headline')}</p>}
          {differs && <p className="mt-2 text-sm leading-6 text-slate-300" data-testid="scoring-alone">The scoring alone recommends {scoring.verdict}. {scoring.split}</p>}
        </div>
        {result.assessed > 0 && <button type="button" onClick={onReport} className="rounded-xl bg-[#FFBC03] px-4 py-2.5 text-sm font-semibold text-[#002C4B] shadow-sm transition hover:bg-[#ffc933] focus:outline-none focus-visible:ring-2 focus-visible:ring-white">Open the assessment report</button>}
      </div>
      {result.assessed > 0 && (
        <dl className="relative mt-7 grid gap-3 sm:grid-cols-3">
          {stats.map(([value, label, sub]) => (
            <div key={label} className="flex flex-col rounded-xl bg-white/[0.07] p-4 ring-1 ring-inset ring-white/10">
              <dt className="order-2 mt-0.5 text-sm text-slate-200">{label}</dt>
              <dd className="order-1 font-display text-2xl font-semibold">{value}</dd>
              <dd className="order-3 mt-1 text-xs text-slate-200">{sub}</dd>
            </div>
          ))}
        </dl>
      )}
      {fired.length > 0 && (
        <ul className="relative mt-5 space-y-2">
          {fired.map(c => <li key={c.id} className="rounded-xl bg-amber-400/15 px-4 py-2.5 text-sm text-amber-100 ring-1 ring-inset ring-amber-300/30"><span className="font-semibold">{c.label}.</span> {c.reason}</li>)}
        </ul>
      )}
    </section>
  );
}

function Ranking({ result }: { result: ProcessAssessment }) {
  return (
    <section aria-label="Ranking of approaches">
      <h3 className="font-display text-base font-semibold text-slate-900">How the approaches rank for this process</h3>
      <p className="text-sm text-slate-500">Average fit across the {result.candidates} {result.candidates === 1 ? 'step' : 'steps'} open to automation (not needing a person's judgment or hands), from fixed weights. The same facts always give the same ranking.</p>
      {/* A ranking is a list: one row per approach, the scores on one scale so they can be compared at a glance. */}
      <ol className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {result.ranking.map((r, i) => {
          const lead = i === 0 && result.lead === r.approach;
          return (
            <li key={r.approach} data-testid="ranked-approach" className={cx('relative grid items-start gap-x-6 gap-y-3 px-5 py-4 md:grid-cols-[minmax(12rem,15rem)_minmax(9rem,13rem)_minmax(0,1fr)]', i > 0 && 'border-t border-slate-100', lead && 'bg-[#FFFBEB]')}>
              {lead && <span className="absolute inset-y-0 left-0 w-1 bg-[#FFBC03]" aria-hidden />}
              <div>
                <p className={cx('text-xs font-semibold', i === 0 ? 'text-[#002C4B]' : 'text-slate-500')}>{RANK_LABEL[i]}</p>
                <p className="mt-0.5 flex items-center gap-2 font-display text-[17px] font-semibold text-slate-900"><span className={cx('h-2.5 w-2.5 shrink-0 rounded-full', APPROACH_TONE[r.approach].dot)} aria-hidden />{APPROACH_LABEL[r.approach]}</p>
                <p className="mt-1 text-sm text-slate-700">Best for <span className="tabular-nums">{r.stepsWon}</span> {r.stepsWon === 1 ? 'step' : 'steps'}{r.stepsFit > r.stepsWon ? <span className="text-slate-500">, could do {r.stepsFit}</span> : null}</p>
              </div>
              <div>
                <p><span className="font-display text-2xl font-semibold tabular-nums text-slate-900">{r.score}</span><span className="text-sm text-slate-500"> / 100</span></p>
                <ScoreBar score={r.score} approach={r.approach} className="mt-1.5" />
              </div>
              <dl className="space-y-1.5 text-[13px] leading-5">
                {r.strength && <div><dt className="inline font-semibold text-emerald-700">Strongest where: </dt><dd className="inline text-slate-700">{r.strength.text} <span className="text-slate-500">({r.strength.steps} {r.strength.steps === 1 ? 'step' : 'steps'})</span></dd></div>}
                {r.heldBack && <div><dt className="inline font-semibold text-amber-700">Held back where: </dt><dd className="inline text-slate-700">{r.heldBack.text} <span className="text-slate-500">({r.heldBack.steps} {r.heldBack.steps === 1 ? 'step' : 'steps'})</span></dd></div>}
                {r.toWin && !(r.approach === 'api' && result.apiSwitch.steps > 0) && <div><dt className="inline font-semibold text-slate-600">Would rank higher: </dt><dd className="inline text-slate-700">{r.toWin.replace(/^It (would rank|ranks) higher (only )?/, '').replace(/^It is justified only /, 'only ').replace(/^./, c => c.toUpperCase())}</dd></div>}
              </dl>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Benefit({ result, decisions, canEdit, onSave }: { result: ProcessAssessment; decisions: Decisions; canEdit: boolean; onSave: (d: Decisions) => void }) {
  // Who enters the figures is recorded by name, never by address (`enteredByName`, domain/assess/enteredBy.ts).
  const chooser = React.useContext(ChooserContext);
  const text = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
  const [currency, setCurrency] = React.useState(decisions.rate?.currency ?? '');
  const [rate, setRate] = React.useState(text(decisions.rate?.amount));
  const [build, setBuild] = React.useState(text(decisions.costs?.build));
  const [running, setRunning] = React.useState(text(decisions.costs?.running));
  const [problem, setProblem] = React.useState<string | null>(null);
  React.useEffect(() => { setCurrency(decisions.rate?.currency ?? ''); setRate(text(decisions.rate?.amount)); setBuild(text(decisions.costs?.build)); setRunning(text(decisions.costs?.running)); }, [decisions.rate, decisions.costs]);
  const pb = paybackOf(result.priority.value, decisions.rate, decisions.costs);
  const v = result.priority.value;
  const cur = pb.computable ? pb.value!.currency : decisions.rate?.currency ?? '';
  const money = (n: number) => `${cur} ${Math.round(n).toLocaleString('en')}`;
  const span = (r: [number, number], exact: boolean) => (exact ? (Math.round(r[0]) === Math.round(r[1]) ? money(r[0]) : `${money(r[0])} – ${Math.round(r[1]).toLocaleString('en')}`) : `Up to ${money(r[1])}`);
  const months = (m: number) => (m < 1 ? 'under a month' : `${m.toLocaleString('en', { maximumFractionDigits: 1 })} months`);
  const tile = (label: string, body: React.ReactNode, note?: React.ReactNode, testid?: string, provisional = false) => (
    <div className="bg-white p-4" data-testid={testid} data-provisional={provisional ? 'yes' : undefined}>
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      {/* The note is part of the value: a list's group holds only its term and its value (axe, night 2, item 2). */}
      <dd className="mt-1.5 text-sm leading-6 text-slate-900">{body}{note && <p className="mt-1 text-xs leading-5 text-slate-500">{note}</p>}</dd>
    </div>
  );
  const big = (t: string) => <span className="font-display text-2xl font-semibold">{t}</span>;
  const missing = (t: string) => <span className="text-slate-500">{t}</span>;
  const num = (t: string) => (t.trim() === '' ? null : Number(t.replace(/,/g, '')));
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setProblem(null);
    try {
      const amount = num(rate);
      let next = withRate(decisions, amount === null ? null : { amount, currency: currency.trim().toUpperCase(), enteredBy: enteredByName(chooser.name) });
      next = withCosts(next, { build: num(build), running: num(running), enteredBy: enteredByName(chooser.name) });
      onSave(next);
    } catch (err) { setProblem((err as Error).message); }
  };
  const input = 'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm tabular-nums focus:border-[#002C4B] focus:outline-none focus:ring-2 focus:ring-[#002C4B]/20';
  const p = pb.computable ? pb.value! : null;
  // A payback made without the running cost counts it as nothing: provisional, named, as the three-year tile does.
  const paybackNote = (q: typeof p) => {
    if (!q || q.months.best === null) return undefined;
    const range = q.months.worst === 'never' ? 'At the low end of the hours the savings do not cover the running cost.' : q.months.worst === null ? 'The soonest it could be. The latest needs a calculated range of hours.' : null;
    return [q.provisional ? PROVISIONAL_LINE : null, range].filter(Boolean).join(' ') || undefined;
  };
  return (
    <section aria-label="Benefit" className="rounded-xl border border-slate-200 bg-white p-6">
      <h3 className="font-display text-base font-semibold text-slate-900">Benefit and payback</h3>
      <p className="mt-1 text-sm text-slate-500">From the hours above and the figures you enter here. Nothing is assumed; where the hours are an upper bound, so is everything that follows.</p>
      <dl className="mt-4 grid gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 md:grid-cols-2 xl:grid-cols-4">
        {tile('Hours a year', v.computable ? big(v.value!.exact ? range(v.value!.hours) : `Up to ${Math.round(v.value!.hours[1]).toLocaleString('en')}`) : missing(v.reason ?? ''), v.computable && !v.value!.exact ? 'An upper bound. Step times and shares would make it a calculated range.' : undefined)}
        {tile('Value a year', p ? big(span(p.value, p.exact)) : missing(pb.reason ?? ''), p ? `At ${cur} ${decisions.rate!.amount.toLocaleString('en')} an hour${enteredByShown(decisions.rate!.enteredBy) ? `, entered by ${enteredByShown(decisions.rate!.enteredBy)}` : ''}.` : undefined, 'benefit-value')}
        {tile('Payback', p ? (p.months.best === null ? missing(p.missing.includes('the build cost') ? 'Enter the build cost.' : 'The savings do not cover the running cost.') : big(p.months.worst === null ? `From ${months(p.months.best)}` : p.months.worst === 'never' ? `${months(p.months.best)} at best` : p.months.best === p.months.worst ? months(p.months.best) : `${months(p.months.best)} – ${months(p.months.worst)}`)) : missing('Needs the value a year and the build cost.'),
          paybackNote(p), 'benefit-payback', p !== null && p.months.best !== null && p.provisional)}
        {tile(`Net over ${PAYBACK_YEARS} years`, p ? big(p.exact ? span(p.net3y, true) : `Up to ${money(p.net3y[1])}`) : missing('Needs the value a year.'), p && p.missing.length ? `${p.provisional ? 'Provisional: without' : 'Without'} ${p.missing.join(' and ')}.` : undefined, 'benefit-net', p !== null && p.provisional)}
      </dl>
      {canEdit && (
        <form className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-[6rem_repeat(3,minmax(0,1fr))_auto] lg:items-end" onSubmit={submit}>
          <label className="text-xs font-semibold text-slate-600">Currency<input aria-label="Currency" placeholder="INR" value={currency} onChange={e => setCurrency(e.target.value)} className={cx(input, 'mt-1 w-full uppercase')} /></label>
          <label className="text-xs font-semibold text-slate-600">Cost of an hour of this work<input aria-label="Cost per hour" inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} className={cx(input, 'mt-1 w-full')} /></label>
          <label className="text-xs font-semibold text-slate-600">Build cost, once<input aria-label="Build cost" inputMode="decimal" value={build} onChange={e => setBuild(e.target.value)} className={cx(input, 'mt-1 w-full')} /></label>
          <label className="text-xs font-semibold text-slate-600">Running cost a year<input aria-label="Running cost a year" inputMode="decimal" value={running} onChange={e => setRunning(e.target.value)} placeholder="Licences, hosting, support" className={cx(input, 'mt-1 w-full')} /></label>
          <Button type="submit" variant="secondary">Save figures</Button>
          {problem && <p className="text-sm text-red-700 sm:col-span-2 lg:col-span-5">{problem}</p>}
        </form>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- one step

const yesNo = () => [{ value: '', label: 'Unknown' }, { value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }];
const TRAIT_CONTROLS: { trait: TraitName; label: string; options: { value: string; label: string }[] }[] = [
  { trait: 'rulesComplete', label: 'Rules stated in full and stable', options: yesNo() },
  { trait: 'input', label: 'Form of the input', options: [{ value: '', label: 'Unknown' }, { value: 'structured', label: 'Structured data' }, { value: 'semi_structured', label: 'Semi-structured (emails, varying forms)' }, { value: 'unstructured', label: 'Unstructured documents' }, { value: 'paper', label: 'Paper' }] },
  { trait: 'judgment', label: 'Needs a judgment or accountable decision', options: yesNo() },
  { trait: 'physical', label: 'Needs a physical action', options: yesNo() },
  { trait: 'language', label: 'Drafts, summarises or classifies free text', options: yesNo() },
  { trait: 'write', label: 'What it changes', options: [{ value: '', label: 'Unknown' }, { value: 'none', label: 'Nothing' }, { value: 'record', label: 'A record' }, { value: 'financial', label: 'Money (posts, pays, blocks)' }, { value: 'irreversible', label: 'Something that cannot be undone' }] },
  { trait: 'rework', label: 'Rework or duplicate entry', options: yesNo() },
];

function traitValue(model: ProcessModel, stepId: string, trait: TraitName): string {
  const t = model.steps.find(s => s.id === stepId)?.traits ?? {};
  const f: any = trait.startsWith('agent.') ? (t.agent as any)?.[trait.slice(6)] : (t as any)[trait];
  return f && f.status !== 'unknown' && f.value !== null ? String(f.value) : '';
}
const parse = (trait: TraitName, v: string): unknown => (v === '' ? null : ['input', 'write'].includes(trait) ? v : v === 'true');

function StepDetail({ model, result, decisions, canEdit, editor, onOverride, onClearOverride }: {
  model: ProcessModel; result: StepScore; decisions: Decisions; canEdit: boolean; editor: ModelEditor;
  onOverride: (a: Approach, rationale: string) => true | string | false; onClearOverride: () => void;
}) {
  const chooser = React.useContext(ChooserContext);
  const step = model.steps.find(s => s.id === result.stepId)!;
  const override = decisions.overrides[result.stepId];
  const [approach, setApproach] = React.useState<Approach | ''>('');
  const [rationale, setRationale] = React.useState('');
  const [problem, setProblem] = React.useState<string | null>(null);
  // The recommendation's breakdown is open until the person opens or closes one themselves.
  const [choice, setChoice] = React.useState<Approach | 'none' | null>(null);
  const expanded = choice === null ? result.scores[0]?.approach ?? null : choice === 'none' ? null : choice;
  const setExpanded = (a: Approach | null) => setChoice(a ?? 'none');
  const setTrait = (trait: TraitName, v: string) => editor.apply(m => setStepTrait(m, { stepId: step.id, trait, value: parse(trait, v) }), `Assessment fact of "${step.name}"`);
  const systems = step.systemIds.map(id => model.systems.find(s => s.id === id)).filter((s): s is SystemRef => Boolean(s));

  return (
    <div className="space-y-6" data-testid="step-assessment">
      <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          <ApproachChip approach={result.winner} label={stepLabel(result)} />
          <AiBadge s={result} approach={result.winner} />
          {!result.alreadyAutomated && <span className="text-xs text-slate-600">Person: {HUMAN_LABEL[result.human]} · Confidence: {CONFIDENCE_LABEL[result.confidence]}</span>}
        </div>
        <p className="mt-2 text-sm leading-6 text-slate-700" data-testid="step-reason">{result.reason}</p>
        {result.human === 'approve' && result.winner !== 'human' && result.winner !== 'agent' && <p className="mt-1 text-sm text-slate-700">A person approves before it takes effect, because the step moves money or cannot be undone.</p>}
      </div>

      {override && (
        <div className="rounded-xl border border-slate-300 bg-white p-4 text-sm" data-testid="override-note">
          <p><span className="font-semibold">Overridden by {whoChose(override, chooser.names)}:</span> {APPROACH_LABEL[override.approach]}. {override.rationale}</p>
          <p className="mt-1 text-xs text-slate-500">The scoring recommends {stepLabel(result)}.</p>
          {canEdit && <Button variant="ghost" className="mt-1 px-2 py-1 text-xs" onClick={onClearOverride}>Remove override</Button>}
        </div>
      )}

      {result.scores.length > 0 && (
        <section>
          <h3 className="text-xs font-semibold text-slate-500">Scores for this step</h3>
          <ul className="mt-2 space-y-2">
            {result.scores.map((a, i) => (
              <li key={a.approach} className="rounded-xl bg-white ring-1 ring-slate-200" data-testid="approach-score">
                <button type="button" aria-expanded={expanded === a.approach} onClick={() => setExpanded(expanded === a.approach ? null : a.approach)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                  <span className="w-5 text-xs font-semibold tabular-nums text-slate-500">{i + 1}</span>
                  <span className="w-44 text-sm font-medium text-slate-900">{APPROACH_LABEL[a.approach]}</span>
                  <ScoreBar score={a.score} approach={a.approach} className="flex-1" />
                  <span className="w-10 text-right text-sm font-semibold tabular-nums text-slate-900">{a.score}</span>
                  <span aria-hidden className="text-slate-500">{expanded === a.approach ? '−' : '+'}</span>
                </button>
                {expanded === a.approach && <Breakdown a={a} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      {result.questions.length > 0 && (
        <section>
          <h3 className="text-xs font-semibold text-slate-500">To confirm</h3>
          <ul className="mt-2 space-y-3 text-sm text-slate-700" data-testid="api-question">{result.questions.map(q => {
            const system = model.systems.find(s => s.id === q.target.id);
            return (
              <li key={q.question}>
                {q.question}{result.apiWouldWin ? ' A confirmed API would make integration the first choice here.' : ''}
                {system && <AbsentOperations system={system} />}
                {canEdit && system && <ApiCoverageAnswer system={system.name} steps={[{ id: step.id, name: step.name }]}
                  onSave={(covers, notCovers) => editor.apply(answeredHow(m => answerApiCoverage(m, { systemId: system.id, covers, notCovers }), 'typed'), covers.length ? `API of ${system.name} does "${step.name}"` : `API of ${system.name} does not do "${step.name}"`)} />}
              </li>
            );
          })}</ul>
        </section>
      )}

      {!result.alreadyAutomated && (
        <section>
          <h3 className="text-xs font-semibold text-slate-500">Facts about this step</h3>
          <div className="mt-2 divide-y divide-slate-100 rounded-xl bg-white px-4 ring-1 ring-slate-200">
            {TRAIT_CONTROLS.map(c => (
              <label key={c.trait} className="flex items-center justify-between gap-3 py-2.5 text-sm text-slate-700">
                <span>{c.label}</span>
                <Select value={traitValue(model, step.id, c.trait)} options={c.options} label={`${c.label} for ${step.name}`} disabled={!canEdit} onChange={v => setTrait(c.trait, v)} />
              </label>
            ))}
            {systems.map(s => (
              <label key={`${s.id}-allowed`} className="flex items-center justify-between gap-3 py-2.5 text-sm text-slate-700">
                <span>Robots allowed on the screens of {s.name}</span>
                <Select value={s.uiAllowed && s.uiAllowed.status !== 'unknown' && s.uiAllowed.value !== null ? String(s.uiAllowed.value) : ''} options={yesNo()} label={`Robots allowed on the screens of ${s.name}`} disabled={!canEdit}
                  onChange={v => editor.apply(m => setSystemUiAllowed(m, { systemId: s.id, value: v === '' ? null : v === 'true' }), `Robots on the screens of ${s.name}`)} />
              </label>
            ))}
            {systems.map(s => (
              <label key={s.id} className="flex items-center justify-between gap-3 py-2.5 text-sm text-slate-700">
                <span>Screens of {s.name} are stable</span>
                <Select value={s.uiStable && s.uiStable.status !== 'unknown' && s.uiStable.value !== null ? String(s.uiStable.value) : ''} options={yesNo()} label={`Screens of ${s.name} are stable`} disabled={!canEdit}
                  onChange={v => editor.apply(m => setSystemUiStable(m, { systemId: s.id, value: v === '' ? null : v === 'true' }), `Screens of ${s.name}`)} />
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">A value you set is recorded as confirmed by you, and the step is scored again at once.</p>
        </section>
      )}

      {canEdit && !override && !result.alreadyAutomated && (
        <section>
          <h3 className="text-xs font-semibold text-slate-500">Override</h3>
          <form className="mt-2 space-y-2" onSubmit={e => { e.preventDefault(); if (!approach) return; const r = onOverride(approach, rationale); if (r === true) { setRationale(''); setApproach(''); setProblem(null); } else if (typeof r === 'string') setProblem(r); }}>
            <Select value={approach} label="Override recommendation" onChange={v => setApproach(v as Approach | '')} options={[{ value: '', label: 'Choose an approach' }, ...APPROACHES.filter(m => m !== result.winner).map(m => ({ value: m, label: APPROACH_LABEL[m] }))]} />
            <textarea aria-label="Rationale" required placeholder="Why the recommendation should be different" value={rationale} onChange={e => setRationale(e.target.value)} rows={3}
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            {problem && <p className="text-xs text-red-700">{problem}</p>}
            <Button type="submit" variant="secondary" disabled={!approach || !rationale.trim()}>Override</Button>
          </form>
        </section>
      )}
    </div>
  );
}

function Breakdown({ a }: { a: ApproachScore }) {
  const binding = a.caps.filter(c => c.to < a.raw - a.penalty);
  return (
    <div className="border-t border-slate-100 px-4 pb-4 pt-3">
      <ul className="space-y-3">
        {a.factors.map(f => <li key={f.id}><FactorLine f={f} approach={a.approach} /></li>)}
      </ul>
      <dl className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
        <div className="flex justify-between"><dt>Sum of the factors</dt><dd className="tabular-nums">{a.raw}</dd></div>
        {a.penalty > 0 && <div className="flex justify-between"><dt>Less the fixed complexity penalty for {a.approach === 'agent' ? 'agents' : 'AI'}</dt><dd className="tabular-nums">−{COMPLEXITY_PENALTY[a.approach as 'ai_assist' | 'agent']}</dd></div>}
        {binding.map((c, i) => <div key={i} className="flex justify-between gap-4 text-amber-800"><dt>{c.reason}</dt><dd className="whitespace-nowrap tabular-nums">at most {c.to}</dd></div>)}
        {a.floor && <div className="flex justify-between gap-4"><dt>{a.floor.reason}</dt><dd className="whitespace-nowrap tabular-nums">at least {a.floor.to}</dd></div>}
        <div className="flex justify-between font-semibold text-slate-900"><dt>Score</dt><dd className="tabular-nums">{a.score}</dd></div>
      </dl>
    </div>
  );
}

function FactorLine({ f, approach }: { f: FactorScore; approach: Approach }) {
  const [show, setShow] = React.useState(false);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="font-medium text-slate-800">{f.label}</span>
        <span className="tabular-nums text-slate-500">{Math.round(f.points)} of {f.weight}</span>
      </div>
      <ScoreBar score={f.weight ? (f.points / f.weight) * 100 : 0} approach={approach} className="mt-1 h-1" />
      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
        {f.text} {f.status && <StatusBadge status={f.status} />}
        {f.sources.length > 0 && <button type="button" className="font-medium text-[#002C4B] hover:underline" onClick={() => setShow(!show)}>{show ? 'Hide sources' : `${f.sources.length} source${f.sources.length === 1 ? '' : 's'}`}</button>}
      </p>
      {show && <div className="mt-2"><SourceList sources={f.sources} /></div>}
    </div>
  );
}
