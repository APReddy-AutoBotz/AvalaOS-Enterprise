// Two people change the same thing on the Process stage at once (the review of the evening of 12 December 2026,
// third chat, block 3). An edit whose draft moved on is applied again to the newer draft (`useModelEditor`), which
// keeps both people's changes when they changed different things. When both changed the same thing (a step's name,
// its role, a rule's wording), applying the second again would write over the first with no word to either. Here the
// second is not written: the person is told what was changed meanwhile and shown it, as `answeredMeanwhile` does for
// a question. Only things that were there before are compared: something added by both (two new steps) is simply
// both added. A move in a list is not compared. Pure: no I/O.
import type { OpResult } from './patch.ts';
import type { ProcessModel } from './types.ts';

type Flat = Map<string, string>;

/** Every value of the model by where it sits: an element of a list by its id, a list of plain values whole. */
function flatten(v: unknown, at: string, out: Flat): void {
  if (Array.isArray(v)) {
    if (v.length && v.every(x => x && typeof x === 'object' && !Array.isArray(x) && typeof (x as { id?: unknown }).id === 'string')) {
      for (const x of v) flatten(x, `${at}[${(x as { id: string }).id}]`, out);
      out.set(`${at}#ids`, '');
    } else out.set(at, JSON.stringify(v));
    return;
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v).filter(k => (v as Record<string, unknown>)[k] !== undefined);
    if (!keys.length) out.set(at, '{}');
    for (const k of keys) flatten((v as Record<string, unknown>)[k], `${at}.${k}`, out);
    return;
  }
  out.set(at, JSON.stringify(v ?? null));
}
const flat = (m: ProcessModel) => { const out: Flat = new Map(); flatten(m, '', out); return out; };

export interface EditedMeanwhile {
  /** Where it sits, for tests: `.steps[S3].name`. */
  at: string;
  /** In words: `the name of step "Check the invoice"`. */
  what: string;
  /** What it reads now, when it is a short text or number; null otherwise. */
  now: string | null;
  /** The thing itself was removed meanwhile. */
  gone: boolean;
}

const KIND: Record<string, string> = {
  steps: 'step', roles: 'role', systems: 'application', gateways: 'decision', events: 'event', flows: 'path', rules: 'rule',
  exceptions: 'exception', openQuestions: 'question', conflicts: 'conflict', requirements: 'requirement',
};
const FIELD: Record<string, string> = {
  name: 'the name', question: 'the question', label: 'the label', description: 'the description', roleIds: 'the role', systemIds: 'the applications',
  taskType: 'the kind of task', condition: 'the condition', action: 'the action', trigger: 'what starts it', handling: 'how it is handled', from: 'where it starts', to: 'where it goes',
};

type Listed = { id: string; name?: string; question?: string; label?: string };
const listOf = (m: ProcessModel, kind: string) => (m as unknown as Record<string, Listed[] | undefined>)[kind];

function describe(at: string, seen: ProcessModel, now: ProcessModel): { what: string; gone: boolean } | null {
  const m = /^\.(\w+)\[([^\]]+)\]\.?(\w+)?/.exec(at);
  if (m && KIND[m[1]!]) {
    const el = listOf(seen, m[1]!)?.find(x => x.id === m[2]);
    const title = el?.name ?? el?.question ?? el?.label;
    const thing = `${KIND[m[1]!]}${title ? ` "${title}"` : ''}`;
    if (!listOf(now, m[1]!)?.some(x => x.id === m[2])) return { what: thing, gone: true };
    // Whether it is confirmed follows from a change; it is not the change itself.
    if (m[3] === 'status') return null;
    const field = m[3] ? FIELD[m[3]] ?? 'a detail' : null;
    return { what: field ? `${field} of ${thing}` : thing, gone: false };
  }
  const meta = /^\.meta\.(\w+)/.exec(at);
  if (meta) return { what: meta[1] === 'name' ? 'the process\'s name' : meta[1] === 'objective' ? 'the objective' : meta[1] === 'owner' ? 'the process owner' : 'the process\'s details', gone: false };
  return { what: 'a detail of the process', gone: false };
}

/**
 * What this edit changes on the draft the person saw that someone else changed differently since. None when the edit
 * cannot be applied to what they saw, or when they changed different things.
 */
export function editedMeanwhile(seen: ProcessModel, now: ProcessModel, edit: (m: ProcessModel) => OpResult): EditedMeanwhile[] {
  let mine: ProcessModel;
  try { mine = edit(seen).model; } catch { return []; }
  const a = flat(seen), b = flat(mine), c = flat(now);
  const out: EditedMeanwhile[] = [];
  const said = new Set<string>();
  for (const [at, was] of a) {
    if (at.endsWith('#ids')) continue;
    const m = b.get(at), t = c.get(at);
    if (m === was || t === was || m === t) continue;
    const d = describe(at, seen, now);
    if (!d || said.has(d.what)) continue;
    said.add(d.what);
    const value = t === undefined ? null : JSON.parse(t) as unknown;
    out.push({ at, what: d.what, gone: d.gone, now: typeof value === 'string' && value.length <= 120 ? value : typeof value === 'number' ? String(value) : null });
  }
  return out;
}

/** What the person is told: what someone else changed, that theirs was not saved, and what to do. */
export function editedMeanwhileLine(items: readonly EditedMeanwhile[]): string {
  const first = items[0];
  if (!first) return '';
  const reads = first.now !== null ? `: it now reads "${first.now}"` : '';
  const more = items.length > 1 ? ` (and ${items.length - 1} more ${items.length === 2 ? 'thing' : 'things'})` : '';
  const did = first.gone ? `removed ${first.what}` : `changed ${first.what}`;
  return `Someone else ${did} a moment ago, in another window or by someone else${first.gone ? '' : reads}${more}. Your change was not saved, so theirs stands and is shown here. Make your change again if it should still stand.`;
}
