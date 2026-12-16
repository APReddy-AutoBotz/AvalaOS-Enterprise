// The order of a discovery session's cards (package B, plan sections 1 and 6), decided by rules only:
// the first cards; the shape of the process in step order; open conflicts; the questions that could
// change the recommendation (or settle the decided approach); questions raised from what was said, in the
// order said; the inputs that would sharpen the assessment; then what is needed for sign-off. An open question with
// no card of its own is asked as a plain question in its group's place (`plainCard`). A skipped card goes to the end. The same inputs give the same cards in the same order.
import type { ProcessModel } from '../processModel/types.ts';
import type { ProcessAssessment } from '../assess/process.ts';
import { contentWords, groupLabel, triage, type Triage, type TriageItem } from '../questions/triage.ts';
import { planQuestions } from '../questions/firstList.ts';
import { purposeOf } from '../plan/purpose.ts';
import { whyItMatters } from '../questions/interview.ts';
import { NO_WAY_IN, NO_WAY_IN_LABEL, WAYS } from '../questions/ways.ts';
import { makeCard, type Card, type CardGroup, type CardOrigin } from './card.ts';
import { conflictCards, shapeCards, startCards } from './checklist.ts';
import { inputCards } from './inputs.ts';

export interface QueueInput {
  model: ProcessModel;
  assessment: ProcessAssessment;
  /** Whether the organisation's set-up asks what is wanted from the process. */
  asksPurpose: boolean;
  /** Questions raised from what was said and not yet acted on, in the order said (notice.ts). */
  raised?: Card[];
  /** Card keys the person skipped in this session, in the order skipped. */
  skipped?: string[];
  /** The triage, when the screen already has it. */
  triage?: Triage;
  /** What the person said they want to change, noticed and still waiting on Keep or Not wanted (`wantedOf`). */
  wishes?: readonly string[];
}

/**
 * Whether a stored question is about a wish still waiting on Keep or Not wanted: at least three of its content words,
 * and at least two-thirds of them, are in the wish's words. A stored question keeps no passage, so its words are what
 * tie it to the wish (guide chat's notes, 29 November 2026: "How will receipts be read automatically in the future?"
 * was asked while the wish it came from still waited).
 */
export function aboutAWish(question: string, wishes: readonly string[]): boolean {
  const q = [...contentWords(question)];
  if (q.length < 3) return false;
  return wishes.some(w => {
    const ww = contentWords(w);
    const shared = q.filter(x => ww.has(x)).length;
    return shared >= 3 && shared * 3 >= q.length * 2;
  });
}

const GROUP_RANK: Record<CardGroup, number> = { start: 0, shape: 1, conflict: 2, decides: 3, settles: 3, said: 4, input: 5, signoff: 6 };

/** What is missing, in words, for a question the triage lists. */
function gapFor(item: TriageItem, m: ProcessModel): string {
  const t = item.target;
  const name = (list: { id: string; name: string }[]) => list.find(x => x.id === t.id)?.name;
  if (t.kind === 'system' && t.field === 'access') return `Not confirmed yet: how the automation can use ${name(m.systems) ?? 'this application'}.`;
  if (t.kind === 'step') return `Not recorded yet for "${name(m.steps) ?? 'this step'}".`;
  if (t.kind === 'meta' && (t.field === 'objective' || t.field === 'owner')) return `Not recorded yet: the process ${t.field}.`;
  if (t.kind === 'rule') return `Not recorded yet for the rule "${name(m.rules) ?? 'this rule'}".`;
  if (t.kind === 'metric') return 'Not recorded yet: this figure.';
  return 'Asked, and not answered yet.';
}

/** The choices of a ways-in card: each way by its index, then "No way in". */
const waysChoices = (): [string, string][] => [...WAYS.map((w, i) => [String(i), w.label] as [string, string]), [NO_WAY_IN, NO_WAY_IN_LABEL]];

/** A card for a question the triage lists: its quote when a session raised it, else its gap in words. */
export function triageCard(item: TriageItem, m: ProcessModel): Card | null {
  const stored = m.openQuestions.find(q => item.questionIds.includes(q.id) && q.raisedBy);
  const origin: CardOrigin = stored?.raisedBy ? { kind: 'quote', quote: stored.raisedBy } : { kind: 'gap', gap: gapFor(item, m) };
  const label = groupLabel(item);
  const group: CardGroup = item.group === 'decides' ? (label === 'Settles the decided approach' ? 'settles' : 'decides') : stored?.raisedBy ? 'said' : 'signoff';
  return makeCard({
    key: `item:${item.key}`, itemKey: item.key, group, origin, question: item.question, why: whyItMatters(item), target: item.target, updates: item.affects,
    // An application with no way in recorded is chosen, way by way or "No way in", never asked in plain words.
    answer: item.kind === 'choice' || item.kind === 'ways' ? 'choose' : 'words',
    ...(item.kind === 'ways' ? { choices: waysChoices() } : item.choices ? { choices: item.choices } : {}),
  });
}

/**
 * An open question Discovery gives no card of its own (owner's preview walk, 28 November 2026: a reading's questions
 * about the process as a whole, target `meta` with no field, q-1 to q-12, were asked only in Closing the gaps): a plain
 * question answered in words, as Closing the gaps answers it. Its card stands for the triage item by key (`itemKey`),
 * so the session reads the answer from the person's words and Save records it on the stored question; the target
 * stays the question's own. A choice, or an application's ways in, always has a card of its own, so is never plain.
 * The call briefing takes these from `discoveryQueue`, so the two ask the same questions (plan
 * `claude/discovery-plain-questions-plan-28-nov.md`; the rule was the briefing's in package C, C3b).
 */
export function plainCard(item: TriageItem, m: ProcessModel): Card | null {
  if (item.kind === 'choice' || item.kind === 'ways') return null;
  const c = triageCard({ ...item, target: { kind: 'meta', field: 'flow' } }, m);
  return c ? { ...c, target: item.target, answer: 'words' } : null;
}

/** The session's cards in the order they are asked. */
type Target = { kind: string; id?: string | null; field?: string | null };
const at = (x: Target) => `${x.kind}:${x.id ?? ''}:${x.field ?? ''}`;

/**
 * The triage item a card answers: the one with its key; for a card built from a gap, else the open item on the same
 * target (kind, id, field). A first reading may store the gap's own question (owner's walk, 25 November 2026: "Who
 * does …?" stored as q-14), which triage then lists under the question's id, not the gap's key. Answering, leaving
 * or closing the card then acts on that stored question, and never adds a second copy.
 */
export function coveringItem(card: Card, t: Triage): TriageItem | undefined {
  if (!card.itemKey) return undefined;
  const byKey = t.items.find(x => x.key === card.itemKey);
  if (byKey || card.origin.kind !== 'gap') return byKey;
  return t.items.find(x => !x.deferred && x.target && at(x.target) === at(card.target) && x.questionIds.length > 0);
}

/**
 * What the session still asks, before ordering: the shape cards and the triage items given cards of their own. The
 * queue and the summary both count from this (review, 25 November 2026), so "still to ask" is what the queue asks.
 */
export function askedParts(m: ProcessModel, t: Triage): { shape: Card[]; items: TriageItem[] } {
  // A question about the shape that a person closed ("Not applicable") or left with someone is not asked again: its
  // stored question on the same target (who does the step, or in which application) is no longer open, while the
  // gap itself stays in the model, so its card is dropped by target.
  const settled = new Set(m.openQuestions.filter(q => q.status !== 'open').map(q => at(q.target)));
  const shape = shapeCards(m).filter(c => !settled.has(at(c.target)));
  // The item a shape card answers is asked by that card alone.
  const inShape = new Set(shape.map(c => coveringItem(c, t)?.key).filter((k): k is string => Boolean(k)));
  // A gap with no stored question whose target a person closed or left (above) is not asked again as an item either.
  const items = t.items.filter(x => !x.deferred && !inShape.has(x.key) && !(x.questionIds.length === 0 && x.target && settled.has(at(x.target))));
  return { shape, items };
}

export function discoveryQueue(i: QueueInput): Card[] {
  const m = i.model;
  const t = i.triage ?? triage(m, i.assessment);
  const parts = askedParts(m, t);
  const shape = parts.shape;
  const items = parts.items.map(x => triageCard(x, m)).filter((c): c is Card => c !== null);
  // Every question the session asks with no card of its own joins as a plain question, in its group's place, after
  // the questions of that group that have a card (the order the call briefing gave them, unchanged by the move).
  const plain = parts.items.filter(x => !triageCard(x, m)).map(x => plainCard(x, m)).filter((c): c is Card => c !== null);
  // Questions raised from what was said (pull request 5b): one card per target. A raised question on a field another
  // card already asks about becomes that card, with the person's words as where it came from; one on a target a
  // person closed or left is not asked; the rest are cards of their own.
  // Only a target that holds one answer (who does a step, its application, an application's access, a figure's
  // unit) is "the same question": raised questions about the process as a whole, or a step's description, share a
  // target and are told apart by their words (notice.ts drops repeats).
  const oneAnswer = (t: Card['target']) => t.kind !== 'meta' && ['roleIds', 'systemIds', 'access', 'unit'].includes(t.field ?? '');
  const settledAt = new Set(m.openQuestions.filter(q => q.status !== 'open').map(q => at(q.target)));
  const fielded = [...shape, ...items];
  const raised: Card[] = [];
  for (const r of i.raised ?? []) {
    if (oneAnswer(r.target) && settledAt.has(at(r.target))) continue;
    const same = oneAnswer(r.target) ? fielded.find(c => at(c.target) === at(r.target)) : undefined;
    if (same) { if (same.origin.kind === 'gap') same.origin = r.origin; continue; }
    raised.push(r);
  }
  // An input card a person left with someone or closed is not asked again (owner's walk, 28 November 2026: "About how
  // many cases …?" left with a named person came back as the first card): its stored question on the same target is
  // no longer open, while the input itself is still missing from the assessment.
  const inputs = inputCards(m, i.assessment).filter(c => !settledAt.has(at(c.target)));
  // A stored question about a wish still waiting is asked once the wish is kept or set aside; nothing is closed.
  const waits = (c: Card) => {
    if (!i.wishes?.length || !c.itemKey) return false;
    const it = t.items.find(x => x.key === c.itemKey);
    return Boolean(it && it.questionIds.length && aboutAWish(it.question, i.wishes));
  };
  // A conflict left with someone, or marked not applicable, is not asked again (night 2, item 4: the card said "Left
  // with …" and stayed, since the conflict itself is still to resolve on the Process stage): its own question, in the
  // card's words on the conflict's target, is on the record and no longer open.
  const putAside = new Set(m.openQuestions.filter(q => q.status !== 'open').map(q => `${at(q.target)}|${q.question}`));
  const conflicts = conflictCards(m).filter(c => !putAside.has(`${at(c.target)}|${c.question}`));
  // A first card left with someone ("Is the work done today?", "What do you want from this process?") is not asked
  // again (found by Discovery at size's browser test, 12 December 2026: the card stayed, and each Leave it with them
  // added another question for that person): its question is on the record and no longer open.
  const start = startCards(m, { asksPurpose: i.asksPurpose }).filter(c => !settledAt.has(at(c.target)));
  const all = [...start, ...shape, ...conflicts, ...items, ...plain, ...raised, ...inputs].filter(c => !waits(c));
  // One card per key, the first kept; a stable sort by group keeps each group's own order.
  const seen = new Set<string>();
  const unique = all.filter(c => (seen.has(c.key) ? false : (seen.add(c.key), true)));
  const ordered = unique.map((c, n) => ({ c, n })).sort((a, b) => GROUP_RANK[a.c.group] - GROUP_RANK[b.c.group] || a.n - b.n).map(x => x.c);
  const skipped = i.skipped ?? [];
  return [...ordered.filter(c => !skipped.includes(c.key)), ...skipped.map(k => ordered.find(c => c.key === k)).filter((c): c is Card => Boolean(c))];
}

/**
 * Discovery at size (review of 12 December 2026, from #455: on a process with 400 open questions Discovery asked all
 * 450, one card at a time). The session asks first what only people can tell us (the first list, `planQuestions`) and
 * everything that could change the recommendation, with the shape of the process, its conflicts, what was said and the
 * inputs, as before; the rest (questions for sign-off that are not on the first list) can wait. Once the first part is
 * asked, the screen says how many can wait and offers to go on (`canWaitLine`). Nothing is closed or dropped: a
 * question that can wait is still in Closing the gaps and the documents, and the call briefing still takes them all.
 */
export interface QueueParts { now: Card[]; canWait: Card[] }

export function queueParts(queue: readonly Card[], m: ProcessModel, t: Triage): QueueParts {
  const first = new Set(planQuestions(t, m).now.map(i => i.key));
  const waits = (c: Card) => c.group === 'signoff' && !(c.itemKey && first.has(c.itemKey));
  return { now: queue.filter(c => !waits(c)), canWait: queue.filter(waits) };
}

/** What the screen says once the first part is asked, and its button (words proposed for the owner). */
export function canWaitLine(m: ProcessModel, n: number): { line: string; button: string } {
  const first = purposeOf(m) === 'as_is'
    ? 'Asked first: what only your people can tell us, and the shape of the process.'
    : 'Asked first: what only your people can tell us, and what could change the recommendation.';
  const rest = n === 1 ? '1 more question can wait until sign-off.' : `${n.toLocaleString('en-GB')} more questions can wait until sign-off.`;
  return { line: `${first} ${rest} You can go on with ${n === 1 ? 'it' : 'them'} now, or send ${n === 1 ? 'it' : 'them'} to the people who know.`, button: n === 1 ? 'Go on with the one that can wait' : `Go on with the ${n.toLocaleString('en-GB')} that can wait` };
}

/**
 * The current round of cards: the queue as it stood when the round began, kept in step with the queue. "Question N of
 * M" counts in the order the cards are shown (review chat's walk, 1 December 2026: numbered by the session's full
 * order, a session with earlier skips read 1, 3, 6, 7, … 2, 4, 5). Skip moves the card shown to the end of the queue,
 * so the queue is always the round turned round; a card answered, left with someone or set aside leaves the round, and
 * a card that joins (a question raised from an answer) goes in where the queue shows it, just before the card that
 * follows it. Nothing is stored: a new round begins when the cards are opened again, so after a reload the card on
 * screen is number 1.
 */
export function nextRound(round: readonly string[] | null, queue: readonly string[]): string[] {
  // No round yet, or one that has emptied (every card asked, then "Go on with the … that can wait"): a new round in the
  // queue's own order. From an empty round the insertion below turned the order round, so the first card read "6 of 6".
  if (!round || !round.length) return [...queue];
  const inQueue = new Set(queue);
  const next = round.filter(k => inQueue.has(k));
  queue.forEach((k, at) => {
    if (next.includes(k)) return;
    // Before the first card after it in the queue that the round already holds; else at the end.
    const after = [...queue.slice(at + 1), ...queue.slice(0, at)].find(x => next.includes(x));
    if (after === undefined) next.push(k);
    else next.splice(next.indexOf(after), 0, k);
  });
  return next;
}

/** A card's number in the round: its place, counted from 1 (1 when the round does not hold it). */
export function roundPlace(round: readonly string[], key: string): number {
  const at = round.indexOf(key);
  return at < 0 ? 1 : at + 1;
}
