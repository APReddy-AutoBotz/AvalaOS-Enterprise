/**
 * Nothing a person confirmed is missing from the documents (overnight plan of 12 to 13 December 2026, second chat,
 * block 3). `factsOf` lists every fact a Process Model holds, each with the words a reader would look for;
 * `missingFrom` gives those that none of the documents carries. Used by `completeness.test.ts` only: nothing on screen
 * and no server function reads it.
 */
import type { ProcessModel } from '../processModel/types.ts';

export interface HeldFact {
  /** Where it is in the model, as a path a person can follow ("steps[s-receive].description"). */
  path: string;
  /** What kind of fact, for the list of what is left out on purpose. */
  kind: string;
  /** The words a reader would look for. */
  text: string;
  /** The fact's status, when it has one (`stated`, `user-confirmed` …). */
  status?: string;
}

const say = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  if (Array.isArray(v)) return v.length ? v.join(', ') : null;
  return String(v);
};

/** Every fact the model holds, in the order the model holds them. Unknown facts are not held, so not listed. */
export function factsOf(m: ProcessModel): HeldFact[] {
  const out: HeldFact[] = [];
  const add = (path: string, kind: string, v: unknown, status?: string) => {
    const text = say(v);
    if (text && status !== 'unknown') out.push({ path, kind, text, ...(status ? { status } : {}) });
  };
  add('meta.name', 'process name', m.meta.name);
  add('meta.objective', 'objective', m.meta.objective.value, m.meta.objective.status);
  add('meta.owner', 'owner', m.meta.owner.value, m.meta.owner.status);
  for (const s of m.meta.scopeIn) add(`meta.scopeIn[${s.id}]`, 'in scope', s.text, s.status);
  for (const s of m.meta.scopeOut) add(`meta.scopeOut[${s.id}]`, 'out of scope', s.text, s.status);
  for (const x of m.meta.metrics) {
    add(`meta.metrics[${x.id}].label`, 'figure label', x.label, x.status);
    add(`meta.metrics[${x.id}].value`, 'figure', x.value ?? (x.range ? `${x.range[0]} to ${x.range[1]}` : null), x.status);
  }
  const p = m.meta.profile;
  if (p?.processChange) add('meta.profile.processChange', 'change expected', p.processChange.value, p.processChange.status);
  if (p?.systemChange) add('meta.profile.systemChange', 'change expected', p.systemChange.value, p.systemChange.status);
  for (const [k, f] of Object.entries(p?.typical ?? {})) if (f) add(`meta.profile.typical.${k}`, 'step fact for the whole process', f.value, f.status);
  const b = m.meta.brief;
  if (b?.summary) add('meta.brief.summary', 'brief summary', b.summary.value, b.summary.status);
  for (const w of m.meta.wanted ?? []) add(`meta.wanted[${w.id}]`, 'wanted in future', w.statement, w.status);
  if (m.meta.decidedApproach) add('meta.decidedApproach.reason', 'decided approach reason', m.meta.decidedApproach.reason);
  for (const r of m.roles) add(`roles[${r.id}]`, 'role', r.name, r.status);
  for (const s of m.systems) {
    add(`systems[${s.id}]`, 'application', s.name, s.status);
    for (const [i, a] of s.access.entries()) {
      if (a.name) add(`systems[${s.id}].access[${i}].name`, 'way in name', a.name, a.status);
      for (const [j, o] of a.operations.entries()) add(`systems[${s.id}].access[${i}].operations[${j}]`, 'way in operation', o, a.status);
      if (a.note) add(`systems[${s.id}].access[${i}].note`, 'way in note', a.note, a.status);
    }
  }
  for (const e of m.events) add(`events[${e.id}]`, 'event', e.name, e.status);
  for (const s of m.steps) {
    add(`steps[${s.id}].name`, 'step name', s.name, s.status);
    add(`steps[${s.id}].description`, 'step description', s.description, s.status);
    for (const [i, x] of s.inputs.entries()) add(`steps[${s.id}].inputs[${i}]`, 'step input', x, s.status);
    for (const [i, x] of s.outputs.entries()) add(`steps[${s.id}].outputs[${i}]`, 'step output', x, s.status);
    const t = s.traits;
    if (t?.effortMinutes) add(`steps[${s.id}].traits.effortMinutes`, 'step time', t.effortMinutes.value, t.effortMinutes.status);
  }
  for (const g of m.gateways) add(`gateways[${g.id}]`, 'decision point', g.question, g.status);
  for (const f of m.flows) if (f.label) add(`flows[${f.id}].label`, 'path label', f.label);
  for (const r of m.rules) {
    add(`rules[${r.id}].name`, 'rule name', r.name, r.status);
    add(`rules[${r.id}].condition`, 'rule condition', r.condition, r.status);
    add(`rules[${r.id}].action`, 'rule action', r.action, r.status);
  }
  for (const x of m.exceptions) {
    add(`exceptions[${x.id}].name`, 'exception name', x.name, x.status);
    add(`exceptions[${x.id}].trigger`, 'exception trigger', x.trigger, x.status);
    add(`exceptions[${x.id}].handling`, 'exception handling', x.handling, x.status);
  }
  for (const d of m.dataObjects) {
    add(`dataObjects[${d.id}].name`, 'data name', d.name, d.status);
    add(`dataObjects[${d.id}].format`, 'data format', d.format, d.status);
    if (d.classification) add(`dataObjects[${d.id}].classification`, 'data classification', d.classification, d.status);
  }
  for (const n of m.painPoints) add(`painPoints[${n.id}]`, 'pain point', n.text, n.status);
  for (const n of m.controls) add(`controls[${n.id}]`, 'control', n.text, n.status);
  for (const n of m.risks) add(`risks[${n.id}]`, 'risk', n.text, n.status);
  for (const q of m.openQuestions) {
    add(`openQuestions[${q.id}].question`, q.status === 'open' ? 'open question' : q.status === 'deferred' ? 'question left with someone' : 'question answered', q.question);
    if (q.status === 'deferred') add(`openQuestions[${q.id}].owner`, 'who a question is left with', q.owner);
    if (q.status === 'answered') add(`openQuestions[${q.id}].answer`, 'answer', q.answer);
  }
  for (const c of m.conflicts) {
    add(`conflicts[${c.id}].summary`, 'conflict', c.summary);
    if (c.resolution) add(`conflicts[${c.id}].resolution`, 'conflict resolution', c.resolution.chosen);
  }
  return out;
}

/** How a document's text is compared: words only, in lower case, so a table's pipes and Markdown's marks do not count. */
export const flat = (s: string): string => s.toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, '$1').replace(/[^\p{L}\p{N}%]+/gu, ' ').trim();

/** The facts no document carries in its words. */
export function missingFrom(facts: HeldFact[], documents: string[]): HeldFact[] {
  const all = ` ${documents.map(flat).join(' ')} `;
  return facts.filter(f => !all.includes(` ${flat(f.text)} `));
}
