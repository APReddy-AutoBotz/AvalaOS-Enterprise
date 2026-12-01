// The Discovery tab's rules (package B, pull request 4b, plan `claude/package-b-pr4-plan-24-nov.md`, section 4;
// approved 24 November 2026): who sees the tab, where a session stands, and what each answer on a card writes.
// The screen (journey/process/DiscoveryPanel.tsx) holds no rule of its own. Every write goes through the existing
// operations (domain/processModel/patch.ts), a person's Save only; a value a person confirmed is never overwritten.
import { SESSION_CAP, type SessionUse } from './limits.ts';
import type { AccessStatus, ElementTarget, ProcessModel, RaisedBy, SourceLocator, Step } from '../processModel/types.ts';
import { addQuestion, closeQuestions, deferQuestion, keepWanted, resolveConflict, setBriefFact, setPurpose } from '../processModel/patch.ts';
import type { Said } from './notice.ts';
import { raisedOf, wantedOf, type NoticedWanted, type SessionState } from './session.ts';
import { heldBack, insideWanted, type WantedQuote } from './wanted.ts';
import { orderedSteps } from '../processModel/selectors.ts';
import { buildAnswer, record, type Named, type Op } from '../questions/answer.ts';
import { OWNER_LABEL, type Triage, type TriageItem } from '../questions/triage.ts';
import { ANSWER_TO, answersKey, answerAgainstConfirmed, type AnswerOutcome } from './answers.ts';
import type { Card } from './card.ts';
import { coveringItem } from './queue.ts';
import type { Proposal } from '../questions/notes.ts';
import { interviewEdit } from '../questions/interview.ts';
import { conflictValue } from '../questions/conflictValue.ts';

// ---- Who sees the tab -----------------------------------------------------------------------------

export type DiscoveryTab =
  /** A fourth tab beside Ask, Questions and Suggestions. */
  | 'tab'
  /** The only tab: the process has no steps yet. */
  | 'only'
  /** No tab; on a process with no steps, one line says who can start it. */
  | 'viewer'
  /** The demo: one paragraph, nothing to press. */
  | 'demo'
  /** Nothing: the workspace has no AI here. */
  | 'none';

/** People who can edit the process run a session, where the workspace has AI (plan, decision 3). */
export function discoveryTab(a: { canEdit: boolean; aiAvailable: boolean; demo: boolean; hasSteps: boolean }): DiscoveryTab {
  if (a.demo) return 'demo';
  if (!a.aiAvailable) return 'none';
  if (!a.canEdit) return 'viewer';
  return a.hasSteps ? 'tab' : 'only';
}

export const WORDS = {
  intro: 'Describe how the work goes today, or how it should go, in your own words. Ask Avala reads it, shows you the steps it understood, then asks one question at a time about what you said. Nothing joins the process until you press Save.',
  kept: 'Your words are kept as a source, so everything read from them can quote them.',
  reading: 'Reading what you said. This takes a minute or two; you can close this panel and come back.',
  updating: 'Updating the draft from your answers. This takes two or three minutes. Nothing changes until you review what it found.',
  shapeWaits: 'Your answer is kept with this session. It does not change the draft yet: the steps change only when you press Update the draft from your answers.',
  nothing: 'Nothing is recorded until you press Save.',
  /** Skip on the only card left (guide chat's notes, 29 November 2026: Skip seemed to do nothing). */
  onlyLeft: 'This is the only question left.',
  /** Questions noticing added, said where the person is looking (guide chat's notes: the count did not move). */
  raised: (n: number) => n === 1 ? '1 question raised from what you said.' : `${n} questions raised from what you said.`,
  /** A wish that holds back no step, on the first reading (guide chat's notes: no sign of it before starting). */
  wishes: (n: number) => `You also said what you want to change (${n}). You keep or set ${n === 1 ? 'it' : 'each'} aside once you start the process from this.`,
  /** An answer that says more than what is recorded (guide chat's notes, 29 November 2026: a sentence dropped unsaid). */
  rest: (words: string) => `The rest of what you said is kept and read when you update the draft: “${words}”`,
  viewer: 'Someone who can edit this process can start Discovery.',
  otherTabs: 'Ask, Questions and Suggestions open once the process has steps.',
  demo: 'Discovery asks about a process in conversation. It reads what people say, so it needs the AI, which the demo does not call. In a workspace, start a process with "Add and start with Ask Avala".',
  decided: 'An approach already decided is set in The brief, with who decided it and why.',
  allowance: (month: string) => `This workspace has used its AI allowance for the month, so Ask Avala cannot read words until it starts again on 1 ${month}. Questions with a choice or a number still save.`,
  // A first reading with no steps (owner, 27 November 2026; plan `claude/discovery-no-steps-plan-27-nov.md`).
  noSteps: 'I did not find any steps in what you said. Your words are kept. Read them again, or add who does what, one step after another.',
  noStepsAgain: 'If it still finds none, adding a few steps in your own words usually helps.',
  allHeld: 'Everything I found is something you want in future, so there is no step of the work done today yet. Add one of them as a step below, or add what is done today.',
  readingsUsed: `This session has used its ${['no', 'one', 'two', 'three', 'four', 'five'][SESSION_CAP.readings] ?? SESSION_CAP.readings} readings. Add to what I said is still open; the words you add are kept for the next reading.`,
  addedNotRead: 'Your words are kept as a source. This session cannot read them now; they are read at the next reading.',
} as const;

/** Why "Read it again" is not offered in this session, or null when it is: the readings, or the session's tokens. */
export function readAgainStopped(u: SessionUse): string | null {
  if (u.readings >= SESSION_CAP.readings) return WORDS.readingsUsed;
  if (u.tokens >= SESSION_CAP.tokens) return 'This session has used what it may read. Add to what I said is still open; the words you add are kept for the next reading.';
  return null;
}

/** Under a card whose words were kept to read later: when they were kept. */
export const laterLine = (at: string) => `Your words, kept on ${new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })} to read later. Read them when you like, or clear them.`;

/** "Kept. The draft is unchanged until you update it (3 answers waiting)." */
export const keptLine = (k: number) => `Kept. The draft is unchanged until you update it (${k} ${k === 1 ? 'answer' : 'answers'} waiting).`;

/** The update button's words. */
export const updateLabel = (k: number) => `Update the draft from your answers (${k})`;

/** Before an update that reads uploaded files again. */
export const updateNote = (sources: number, files: number) =>
  files > 0 ? `This reads ${sources} sources again, your answers and ${files} ${files === 1 ? 'file' : 'files'}, and takes about three minutes.` : '';

// ---- Where a session stands ---------------------------------------------------------------------

export type Stage =
  /** No description yet: the description and the first cards. */
  | 'describe'
  /** A reading is running. */
  | 'reading'
  /** The first reading is done and not brought in yet: "What I understand so far". */
  | 'first'
  /** The process has steps: one card at a time. */
  | 'cards';

export function stageOf(a: { hasSteps: boolean; sources: number; run: { status: string; model: unknown } | null }): Stage {
  const running = a.run && a.run.status !== 'done' && a.run.status !== 'failed';
  if (running) return 'reading';
  if (a.hasSteps) return 'cards';
  if (a.run?.status === 'done' && a.run.model) return 'first';
  return a.sources ? 'first' : 'describe';
}

/** The steps the reading understood, in order, each with who, where, and the words it came from. */
export function stepsWithWords(m: ProcessModel): { name: string; role: string | null; app: string | null; words: string | null }[] {
  const name = (list: { id: string; name: string }[], ids: string[]) => ids.map(id => list.find(x => x.id === id)?.name).filter(Boolean).join(', ') || null;
  return orderedSteps(m).map(s => ({ name: s.name, role: name(m.roles, s.roleIds), app: name(m.systems, s.systemIds), words: s.sources[0]?.excerpt?.trim() || null }));
}

/** The sources an update of the draft reads: those the last reading read, then the new answers source. */
export function updateSources(lastRead: readonly string[], active: readonly { id: string }[], answersId: string): string[] {
  const live = new Set(active.map(s => s.id));
  const base = lastRead.filter(id => live.has(id) && id !== answersId);
  return [...(base.length ? base : active.map(s => s.id).filter(id => id !== answersId)), answersId];
}

// ---- What an answer on a card writes --------------------------------------------------------------

/** The triage item a card stands for, when it stands for one. */
export const cardItem = (card: Card, t: Triage): TriageItem | undefined => coveringItem(card, t);

export interface Edit { op: Op; summary: string; line?: string }

/** A choice on a card. Null when nothing is written (an approach already decided is set in The brief; "Not sure yet"). */
export function chooseEdit(card: Card, m: ProcessModel, pick: string, ctx: {
  /** The signed-in person's id, and their name as the other screens store a chooser's (`chosenBy`): who chose is kept. */
  me: string | null; name: string; at: string; item?: TriageItem; statuses?: Record<number, AccessStatus>;
  /** "Someone else" on a role or application card: the typed name (and a role's kind), with the person's words if any. */
  named?: Named; words?: string;
}): Edit | null {
  if (card.key === 'start:purpose') {
    if (pick !== 'assess' && pick !== 'as_is') return null;
    return { op: x => setPurpose(x, { value: pick, by: ctx.me, at: ctx.at }), summary: 'What is wanted from the process, from Discovery' };
  }
  if (card.key === 'start:doneToday') {
    if (pick !== 'yes' && pick !== 'partly' && pick !== 'no') return null;
    return { op: x => setBriefFact(x, { fact: 'doneToday', value: pick }), summary: 'Whether the work is done today, from Discovery' };
  }
  if (card.origin.kind === 'conflict') {
    const c = m.conflicts.find(x => x.id === (card.origin as { conflictId: string }).conflictId);
    if (!c || !c.values.some(v => v.value === pick)) return null;
    return { op: x => resolveConflict(x, { conflictId: c.id, chosen: pick, by: ctx.name.trim() || 'Not recorded', ...(ctx.me ? { byId: ctx.me } : {}), reason: 'Chosen in a discovery session.', ...conflictValue(x, c, pick) }), summary: `Conflict resolved: ${c.summary}` };
  }
  if (ctx.item) {
    const words = (ctx.words ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
    const built = buildAnswer(ctx.item, m, { pick, statuses: ctx.statuses, ...(ctx.named ? { named: ctx.named } : {}) }, words ? `in their words: "${words}"` : '');
    return built && { op: built.op, summary: built.summary };
  }
  return null;
}

/**
 * An answer read from a person's words, through the existing interview's edit. When it differs from a value a
 * person confirmed it never overwrites it: the card says so before Save, and Save records the difference
 * (answerAgainstConfirmed). `answersKey` names the source the words will be kept in for that case.
 */
export function wordsEdit(m: ProcessModel, item: TriageItem, p: Proposal, keys: readonly string[]): (Edit & { outcome: AnswerOutcome['kind']; keepWords?: { key: string; question: string; words: string } }) | null {
  const edit = interviewEdit(m, item, p);
  if (!edit) return null;
  const key = answersKey(keys);
  const quote = { sourceId: key, excerpt: p.quote.replace(/\s+/g, ' ').trim(), locator: { heading: `${ANSWER_TO}${item.question}`, lineStart: 1 } };
  const out = answerAgainstConfirmed(m, { target: item.target, label: item.question, said: { value: p.display, quote }, write: edit.op });
  if (out.kind === 'write') return { op: edit.op, summary: edit.summary, outcome: 'write' };
  return { op: out.op, summary: `Answer differs from a confirmed value: ${item.question}`, line: confirmedLine(m, item.target) ?? out.line ?? undefined, outcome: out.kind, keepWords: { key, question: item.question, words: p.quote } };
}

/**
 * A step or an application is confirmed by a person as a whole, not field by field (review, 23 November 2026):
 * an answer about any field of a confirmed element is held back, and the card says so in plain words.
 */
export function confirmedLine(m: ProcessModel, t: ElementTarget): string | null {
  const el = t.kind === 'step' ? m.steps.find(x => x.id === t.id) : t.kind === 'system' ? m.systems.find(x => x.id === t.id) : t.kind === 'role' ? m.roles.find(x => x.id === t.id) : null;
  if (!el || el.status !== 'user-confirmed') return null;
  const what = t.kind === 'step' ? `The step "${el.name}"` : t.kind === 'system' ? `The application ${el.name}` : `The role ${el.name}`;
  return `${what} was confirmed by a person, so this answer does not change it. Saving keeps what was confirmed and records the difference to settle on the Process stage.`;
}

const raisedByOf = (card: Card): RaisedBy | undefined => (card.origin.kind === 'quote' ? card.origin.quote : undefined);
const asked = (card: Card) => ({ target: card.target, question: card.question, ...(raisedByOf(card) ? { raisedBy: raisedByOf(card)! } : {}) });

/** "Not known, ask someone": the question is left with the named person, and goes into the question file for their kind. */
export function leaveWith(card: Card, item: TriageItem | undefined, name: string): Edit | null {
  const who = name.trim().slice(0, 120);
  if (!who) return null;
  const file = OWNER_LABEL[item?.owner ?? 'business'];
  return {
    op: x => deferQuestion(x, { questionIds: item?.questionIds ?? [], owner: who, gap: asked(card) }),
    summary: `Set aside for ${who}: ${card.question}`,
    line: `Left with ${who}. It is in the question file for the ${/^[A-Z][a-z]/.test(file) ? file.charAt(0).toLowerCase() + file.slice(1) : file}.`,
  };
}

export const NOT_APPLICABLE = 'Not applicable to this process.';

/** Said on a card whose write was refused: what the server or the edit said, and that nothing changed. */
export const notSavedLine = (message: string) => `Not saved: ${message.trim().replace(/\.?$/, '.')} Nothing was changed.`;

/** "Not applicable": the question is closed with that answer; a card with no stored question records it first. */
export function notApplicable(card: Card, item: TriageItem | undefined): Edit {
  if (item) return { op: record(item, NOT_APPLICABLE, 'answered', raisedByOf(card)), summary: `Not applicable: ${card.question}` };
  return {
    op: x => {
      const a = addQuestion(x, { target: card.target, question: card.question, whyItMatters: card.why || 'Asked in a discovery session.', ...(raisedByOf(card) ? { raisedBy: raisedByOf(card)! } : {}) });
      const b = closeQuestions(a.model, { questionIds: [a.questionId], answer: NOT_APPLICABLE });
      return { model: b.model, patch: [...a.patch, ...b.patch] };
    },
    summary: `Not applicable: ${card.question}`,
  };
}

// ---- Noticing: questions about what was said, and what is wanted (package B, pull request 5b) ---------------------

/** The description's passages as said by the person, for noticing: the source's own passages, quoted by key. */
export function descriptionSaid(source: { key: string; segments: { id: string; text: string; locator?: SourceLocator }[] }): Said[] {
  return source.segments.map(s => ({ ref: s.id, text: s.text, sourceId: source.key, ...(s.locator ? { locator: s.locator } : {}) }));
}

/** A saved answer as said, for noticing: the person's words, with the question it answered beside them. */
export const answerSaid = (key: string, question: string, words: string, at: string): Said => ({ ref: `answer:${key}:${at}`, text: words.trim(), answerTo: question });

/**
 * What noticing must not ask again: every question the record holds (open, left with someone, answered or not
 * applicable, so a target a person closed or left is known), the questions raised in the session, and those whose
 * answers wait for an update.
 */
export function noticeAsked(m: ProcessModel, s: Pick<SessionState, 'waiting' | 'later'> & { raised?: unknown }): string[] {
  return [...new Set([...m.openQuestions.map(q => q.question), ...raisedOf(s as SessionState).map(c => c.question), ...s.waiting.map(w => w.question), ...s.later.map(l => l.question)])];
}

/** The quotes of the wanted statements noticed, for the held-back rule (wanted.ts). */
export const wantedQuotes = (s: SessionState): WantedQuote[] => wantedOf(s).flatMap(w => (w.sourceId ? [{ sourceId: w.sourceId, excerpt: w.excerpt }] : []));

/**
 * The steps of a first reading held back as what the person wants to change: when the work is done today (or
 * partly), a step whose every quote lies inside a statement marked wanted is not a step of today's work.
 */
export const heldBackSteps = (current: ProcessModel, extracted: ProcessModel, s: SessionState): Step[] =>
  heldBack({ ...current, meta: { ...current.meta, brief: current.meta.brief ?? extracted.meta.brief } }, extracted.steps, [
    ...wantedQuotes(s),
    // A statement already kept under What you want to change still holds its step back.
    ...(current.meta.wanted ?? []).flatMap(w => w.sources.map(x => ({ sourceId: x.sourceId, excerpt: x.excerpt }))),
  ]);

/**
 * What the person said they want to change that holds back no step of the reading (a wish beside a step of today's
 * work): shown on the first reading, so it is seen before the process is started (guide chat's notes, 29 November 2026).
 */
export function wishesBesideSteps(current: ProcessModel, extracted: ProcessModel, s: SessionState): string[] {
  const held = heldBackSteps(current, extracted, s);
  return wantedOf(s).filter(w => !w.sourceId || !held.some(st => st.sources.some(x => insideWanted(x, [{ sourceId: w.sourceId!, excerpt: w.excerpt }])))).map(w => w.excerpt);
}

/** "Keep" on a noticed wanted statement: kept in the record under What you want to change, with its quote. */
export function keepWantedEdit(w: NoticedWanted): Edit {
  return {
    op: x => keepWanted(x, { statement: w.excerpt, ...(w.sourceId ? { sources: [{ sourceId: w.sourceId, excerpt: w.excerpt, locator: w.locator ?? {} }] } : {}) }),
    summary: `What you want to change: ${w.excerpt}`,
  };
}

/**
 * What an answer says beyond the passage recorded: its sentences of three words or more that neither hold the passage
 * nor lie inside it, joined. Null when the passage holds it all. The whole answer is then kept to read when the draft is updated
 * (`restKey`), so nothing the person said is lost when only part of it answers the card.
 */
export function restOfAnswer(answer: string, recorded: string): string | null {
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const held = norm(recorded);
  // A sentence that holds the passage recorded, or lies inside it, is what was recorded, not the rest.
  const rest = (answer.match(/[^.!?]+[.!?]*/g) ?? []).map(x => x.trim())
    .filter(x => { const n = norm(x); return n.split(' ').filter(Boolean).length >= 3 && !held.includes(n) && !(held && n.includes(held)); });
  return rest.length ? rest.join(' ') : null;
}

/** The key the whole of an answer with more in it is kept under, to read with the update (not a card's key). */
export const restKey = (cardKey: string): string => `rest:${cardKey}`;
