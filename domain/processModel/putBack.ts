// Put a process back as it was before a change (night plan 3 of 13 December 2026, third chat, task 2; kept open for the
// owner). History names each saved edit; from any of them a person may put the process back as it was just before it.
// The earlier state is rebuilt from the record itself: the revision's starting point (the approved revision it was
// started from, else an empty model) and every edit's patch before that one, in order. Putting it back is one more edit
// on the working draft, so an approved version is never touched, nothing of History is lost, and the put-back can
// itself be put back. Before anything is saved the person reads what will change, in words: steps, roles,
// applications, rules, exceptions, decisions, and answers.
import type { ProcessModel } from './types.ts';
import { applyPatch, deepEqual, diff, type JsonPatchOp } from './jsonPatch.ts';

/** One saved edit as the record keeps it: its place in the revision and its patch. */
export interface KeptEdit { seq: number; patch: JsonPatchOp[] }

/**
 * The model as it was just before edit `seq` of a revision: the revision's starting model with every earlier edit
 * applied in order. Null when an earlier edit's patch is missing (an edit kept before patches were), so a state that
 * cannot be rebuilt exactly is never offered as if it could.
 */
export function stateBefore(start: ProcessModel, edits: (KeptEdit | { seq: number; patch?: JsonPatchOp[] | null })[], seq: number): ProcessModel | null {
  let m = structuredClone(start);
  const before = edits.filter(e => e.seq < seq).sort((a, b) => a.seq - b.seq);
  for (let i = 0; i < before.length; i++) {
    const e = before[i]!;
    if (e.seq !== i + 1 || !e.patch) return null;
    m = applyPatch(m, e.patch);
  }
  return m;
}

/** The edit that puts `current` back to `earlier`: one patch, empty when they are the same. */
export function putBackPatch(current: ProcessModel, earlier: ProcessModel): JsonPatchOp[] {
  return diff(current, earlier);
}

/** The summary History shows for the put-back itself. */
export const putBackSummary = (seq: number, revNo: number) => `Put back as it was before edit ${seq} of revision ${revNo}`;

/** The words of the action and its window. */
export const PUT_BACK_WORDS = {
  action: 'Put the process back as it was before this change',
  heading: 'Put the process back as it was before this change',
  lead: 'This makes one more change to the working draft. The approved version is not touched, and this change can itself be put back from History.',
  confirm: 'Put it back',
  cancel: 'Cancel',
  nothing: 'The process is already as it was before this change: nothing to put back.',
  cannot: 'This change cannot be put back: an earlier edit of this revision is not kept in full.',
  done: (n: number) => `Put back: ${n} change${n === 1 ? '' : 's'} saved to the working draft.`,
  others: (n: number) => `${n} other detail${n === 1 ? '' : 's'} of the process (descriptions, facts and figures) ${n === 1 ? 'goes' : 'go'} back too.`,
} as const;

type Named = { id: string; name: string };
const q = (s: string) => `"${s}"`;

function byId<T extends Named>(kind: string, now: T[], then: T[], detail?: (a: T, b: T) => boolean): string[] {
  const lines: string[] = [];
  const thenIds = new Map(then.map(x => [x.id, x])), nowIds = new Map(now.map(x => [x.id, x]));
  for (const x of then) if (!nowIds.has(x.id)) lines.push(`Brings back the ${kind} ${q(x.name)}`);
  for (const x of now) if (!thenIds.has(x.id)) lines.push(`Takes out the ${kind} ${q(x.name)}`);
  for (const x of now) {
    const y = thenIds.get(x.id);
    if (!y) continue;
    if (x.name !== y.name) lines.push(`Renames the ${kind} ${q(x.name)} back to ${q(y.name)}`);
    else if (detail?.(x, y)) lines.push(`Puts back the details of the ${kind} ${q(y.name)}`);
  }
  return lines;
}

/**
 * What putting `current` back to `earlier` changes, in words, grouped as a person reads a process. Every difference
 * is counted: what no line names is said as "other details", so nothing changes unannounced.
 */
export function putBackLines(current: ProcessModel, earlier: ProcessModel): string[] {
  const roleName = (m: ProcessModel, id: string | undefined) => m.roles.find(r => r.id === id)?.name ?? 'no role';
  const lines: string[] = [
    ...byId('step', current.steps, earlier.steps, (a, b) => !deepEqual({ ...a, roleIds: [] }, { ...b, roleIds: [] })),
  ];
  // Who does a step, as its first role.
  for (const s of earlier.steps) {
    const now = current.steps.find(x => x.id === s.id);
    if (now && now.roleIds[0] !== s.roleIds[0]) lines.push(`Gives the step ${q(s.name)} back to ${roleName(earlier, s.roleIds[0])}`);
  }
  lines.push(
    ...byId('role', current.roles, earlier.roles),
    ...byId('application', current.systems, earlier.systems, (a, b) => !deepEqual(a, { ...b, name: a.name })),
    ...byId('rule', current.rules, earlier.rules, (a, b) => a.condition !== b.condition || a.action !== b.action),
    ...byId('exception', current.exceptions, earlier.exceptions, (a, b) => !deepEqual(a, { ...b, name: a.name })),
    ...byId('decision', current.gateways.map(g => ({ id: g.id, name: g.question })), earlier.gateways.map(g => ({ id: g.id, name: g.question }))),
  );
  // Answers: a question answered or left with someone since, and one answered then that is open now.
  for (const now of current.openQuestions) {
    const then = earlier.openQuestions.find(x => x.id === now.id);
    if (!then) { if (now.status !== 'open') lines.push(`Takes out the answer to ${q(now.question)}`); continue; }
    if (then.status === now.status && then.answer === now.answer && then.owner === now.owner) continue;
    if (then.status === 'open') lines.push(`Opens again the question ${q(now.question)}`);
    else if (then.status === 'answered') lines.push(`Puts back the answer to ${q(then.question)}${then.answer ? `: ${then.answer}` : ''}`);
    else lines.push(`Leaves the question ${q(then.question)} with ${then.owner ?? 'someone'} again`);
  }
  for (const then of earlier.openQuestions) {
    if (!current.openQuestions.some(x => x.id === then.id) && then.status !== 'open') lines.push(`Puts back the answer to ${q(then.question)}${then.answer ? `: ${then.answer}` : ''}`);
  }
  if (!deepEqual(current.flows, earlier.flows) && !lines.some(l => /step|decision/.test(l))) lines.push('Puts back the paths between the steps as they were');
  // Whatever else differs (the brief, figures, facts, paths beside a named change): counted, never left unsaid.
  const named = new Set(['steps', 'roles', 'systems', 'rules', 'exceptions', 'gateways', 'openQuestions', 'flows']);
  const others = diff(current, earlier).filter(op => !named.has(op.path.split('/')[1] ?? '')).length;
  if (others) lines.push(PUT_BACK_WORDS.others(others));
  return lines;
}
