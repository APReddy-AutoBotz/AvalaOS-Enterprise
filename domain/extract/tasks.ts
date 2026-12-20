// The extraction passes. Each is a strict-schema task for the AI provider.
//
// 1. Per source, in parallel: `source_facts` (roles, systems, interface mentions, rules, exceptions,
//    explicit metrics, stated unknowns, the process owner named) and `source_steps` (activities and decisions in order).
//    Every item quotes the segment it came from; the server drops any quote it cannot find.
// 2. Across sources: `merge_flow` (roles, systems, steps, decisions, events and the flow between
//    them) and the facts merge (rules, exceptions, metrics, interfaces, conflicts, questions), asked in
//    parts so each answer stays within the length of one reply (factsParts.ts).
//    These see only the numbered candidates from pass 1, never source text, and may only group
//    and order them: everything they return points at candidate ids.
import type { TaskDefinition } from '../ai/gateway.ts';
import { FACTS_PARTS, type FactsKind } from './factsParts.ts';

const str = { type: 'string' } as const;
const strArr = { type: 'array', items: str } as const;
const numOrNull = { type: ['number', 'null'] } as const;
const obj = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const list = (properties: Record<string, unknown>) => ({ type: 'array', items: obj(properties) });
const quoted = { segmentId: str, excerpt: str };

export const ROLE_KINDS = ['person_role', 'team', 'external', 'system_actor'] as const;
export const SYSTEM_KINDS = ['erp', 'email', 'document_store', 'spreadsheet', 'workflow', 'portal', 'scanner', 'other'] as const;
export const ACCESS_METHODS = ['api', 'ui', 'file', 'database', 'event', 'email'] as const;
export const ACCESS_STATUSES = ['confirmed', 'reported', 'unknown', 'confirmed_absent'] as const;
export const TASK_TYPES = ['user', 'manual', 'service', 'business_rule', 'send', 'receive'] as const;
export const METRIC_KINDS = ['volume', 'handling_time', 'cycle_time', 'fte', 'exception_rate', 'share', 'other'] as const;

export const sourceFacts: TaskDefinition = {
  id: 'source_facts',
  schemaName: 'source_facts',
  maxOutputTokens: 16000,
  verifyArrays: ['roles', 'systems', 'interfaces', 'rules', 'exceptions', 'metrics', 'unknowns', 'owners', 'objectives'],
  instructions: `This source is one of several about the same business process. Extract these facts from it:

roles: people, roles, teams and outside parties that perform a step, decide something or receive work in the process. Name the role, not the person: when a person is named, use their role ("AP Team Lead", not "Karthik"). Leave out people who only took part in the meeting, analyse the process or advise on systems (analysts, architects, IT security, functional leads) unless the source says they do a step.
systems: applications, mailboxes, document libraries, spreadsheets, scanners and portals used in the process, each as a whole application. SAP transactions and screens (MIRO, FB60, FBL1N, MIGO, BP), modules, apps inside an application, APIs, gateways and integration layers belong to their application and are not separate systems; mention them under interfaces instead. Documents, procedures and policies are not systems.
interfaces: every statement about how a system can be accessed or integrated: APIs (with their technical name if given), user interfaces, files, databases, events, email. Set "access":
  - "confirmed" only when someone responsible says it is live and usable today;
  - "reported" when it is said to exist (for example in the product) but not activated, not exposed or not confirmed for use;
  - "unknown" when nobody knows or it still has to be checked;
  - "confirmed_absent" when it is said to be unavailable, disabled or not allowed.
  "operations" are what it does, in a few words each ("read purchase orders").
rules: business rules, policies, thresholds and limits, with the condition and the action. Keep the numbers exactly as stated.
exceptions: things that go wrong or need special handling, with what triggers them, how they are handled, and who handles them ("routedTo", a role name or "").
metrics: only numbers the source states: volumes, handling times, cycle times, team sizes, percentages, counts. Use "low" and "high" for a range and "value" for a single number (the other fields null). Never compute or estimate.
unknowns: things the source says are not known, not measured, not decided, still to be confirmed, or asked without an answer. Phrase each as a question.
owners: who the source names as owning this process as a whole: its process owner, or the person or role accountable for the process (for example a "Process owner" line in a document's control table). Give the name as the source writes it, with the role when it gives one. Not someone who does a step, approves a case, owns a document, a system or a mailbox, or leads a meeting. Most sources name none; then the list is empty.
objectives: what the source says this process is for: its purpose, goal or aim as a whole (for example "so that suppliers are paid accurately and on time"). Quote the sentence that says it. Not the purpose of one step, of a project, of a tool or of a meeting. Most sources state none; then the list is empty.`,
  schema: obj({
    roles: list({ name: str, kind: { type: 'string', enum: ROLE_KINDS }, ...quoted }),
    systems: list({ name: str, kind: { type: 'string', enum: SYSTEM_KINDS }, ...quoted }),
    interfaces: list({ system: str, method: { type: 'string', enum: ACCESS_METHODS }, name: str, operations: strArr, access: { type: 'string', enum: ACCESS_STATUSES }, ...quoted }),
    rules: list({ name: str, condition: str, action: str, ...quoted }),
    exceptions: list({ name: str, kind: { type: 'string', enum: ['business', 'application'] }, trigger: str, handling: str, routedTo: str, ...quoted }),
    metrics: list({ kind: { type: 'string', enum: METRIC_KINDS }, label: str, value: numOrNull, low: numOrNull, high: numOrNull, unit: str, period: str, appliesTo: str, ...quoted }),
    unknowns: list({ question: str, whyItMatters: str, ...quoted }),
    owners: list({ name: str, ...quoted }),
    objectives: list({ text: str, ...quoted }),
  }),
};

export const sourceSteps: TaskDefinition = {
  id: 'source_steps',
  schemaName: 'source_steps',
  maxOutputTokens: 12000,
  verifyArrays: ['steps', 'decisions'],
  instructions: `This source is one of several about the same business process. List the activities and decisions it describes, in the order they happen.

steps: one per business activity of the process as it runs today, at the level of a procedure step ("Check for duplicates", "Post goods receipt"). Name it with a verb and an object, at most six words. "actors" are the roles that do it (use role names, not people's names) and "systems" the applications used as a whole (SAP, not MIRO), only as the source states them. "taskType": "user" (a person using a system), "manual" (no system), "service" (a system on its own), "business_rule" (an automatic check), "send" or "receive" (a message to or from outside). Include activities by other teams that the process waits for (posting a goods receipt, investigating a variance, approving).
Do not list as steps: small actions inside a step (opening the email, saving the file, attaching the PDF belong to the step they serve); reminders, escalations and waiting (those are rules or exception handling); work outside the process scope (for example payment runs by another team); discussions of systems, APIs, integrations or possible future designs; meeting chatter and opinions.
decisions: points where the path splits, as a yes/no or short question ("Duplicate?"), with each outcome and what happens next in a few words.
When the source is a flowchart, each segment is one shape: the first line is its label, then its kind, its lane and the shapes that follow it. Quote the label line as the excerpt. A task shape is a step done by its lane; a decision shape is a decision whose outcomes are the labelled arrows after it. Start and end shapes are not steps.`,
  schema: obj({
    steps: list({ name: str, description: str, actors: strArr, systems: strArr, taskType: { type: 'string', enum: TASK_TYPES }, ...quoted }),
    decisions: list({ question: str, outcomes: { type: 'array', items: obj({ label: str, then: str }) }, ...quoted }),
  }),
};

export const mergeFlow: TaskDefinition = {
  id: 'merge_flow',
  schemaName: 'merge_flow',
  maxOutputTokens: 16000,
  verifyArrays: [],
  instructions: `You receive numbered candidates extracted from several sources about one business process. Different sources describe the same things in different words. Merge them into one process.

roles: group candidates that mean the same role, including a team and the role that does its work when the sources use them interchangeably (for example "AP team" doing what the AP Clerk does) and a named person with their role. Leave out roles that perform no step, decide nothing and receive no work in this process (meeting participants, analysts, architects, IT security). Name each group with its clearest role name.
systems: one group per application. Transactions, screens, modules, apps, APIs, gateways and integration layers of an application go into that application's group (MIRO, FB60, FBL1N, MIGO, SAP GUI, the Fiori app, SAP Gateway and SAP APIs all belong to SAP S/4HANA). A generic "email" belongs to the mailbox the process uses. Documents and policies are not systems; leave them out. Every role and system you return must have at least one member; list the candidate ids in "members".
steps: one per business activity, in process order, at the level of a numbered procedure step. A typical process has 10 to 30 steps. Candidates marked with § come from a numbered procedure section (§6.12). Each numbered procedure section that describes work gets its own step, even a short one (closing the record), and the steps follow the section order; where a source has a numbered procedure, its steps are the backbone; add the activities other roles perform that the process waits for, and the handling steps of exceptions. A check, lookup or decision made while doing a step (checking bank details while validating a vendor, choosing the GL account while entering an invoice, checking an approver's authority) belongs to that step. When another role can resolve an exception in different ways (for example amending the order, or obtaining a corrected document from the vendor), each way is its own step. Saving, attaching or recording something right after an action is part of that action; updating a record to close the case is its own step when the procedure lists it.
Not steps: receiving the item that starts the process (that is the start event, unless work is done on it, such as scanning paper); outcomes that end or pause the case, such as rejecting, holding or returning it (those are end events or decision outcomes, unless the procedure lists them as a numbered step with its own work, or a flowchart draws them as a task of their own before the event that ends the case); special cases of a step (posting part of an invoice); and work done by teams outside the process scope even when the process waits for it (for example a master data team verifying a change).
Automatic checks a system performs as part of the flow (for example matching an invoice against the order and the receipt) are steps of type "service" or "business_rule".
Name steps in the sources' own words: reuse their terms ("credit note", "goods receipt", "four-eyes review") rather than paraphrasing them.
Before answering, check every step once more: if it is a part of another step's work, merge it into that step. Group every candidate that is part of the same activity into one step, even across sources and wordings: small actions inside an activity (open the email, save the PDF, attach the file, update the status) belong to the activity they serve. Reminders, escalations and follow-ups are not steps. Leave out activities outside the process scope (payment runs, master data changes done by another team, unless the process waits for them) and anything that is a discussion of systems, APIs or future designs. Keep different activities apart: work by different roles is never one step (sending an invoice for approval and approving it are two steps). Name each step with a verb and an object.
"roles" on a step are the role groups that perform it, usually one; do not add a team that contains the performer, or roles that are only informed or consulted. "systems" are all the system groups used in it. Use only what members state, in their "systems" or in their words: a member that says the work is done by email (an email sent to someone, or an approval given by reply), or that it starts by opening the email that brings the case (an invoice received by email), states the mailbox group. Every step must have at least one member.
gateways: one per distinct decision, grouped the same way, with a short question.
events: one start event and one end event per distinct way the process can finish (for example "Invoice posted", "Invoice returned to vendor"), with candidate ids that mention them in "members" (may be empty).
flows: the sequence between events, steps and gateways, using their keys. Every gateway has a flow for each outcome, labelled with the outcome. Use only orderings and branches the candidates describe; where the order is not stated, follow the numbered procedure. Candidates from a flowchart state the order and the branches directly.
Keys are short: r1, y1, s1, g1, e1. Use only the candidate ids given.`,
  schema: obj({
    roles: list({ key: str, name: str, kind: { type: 'string', enum: ROLE_KINDS }, members: strArr }),
    systems: list({ key: str, name: str, kind: { type: 'string', enum: SYSTEM_KINDS }, members: strArr }),
    steps: list({ key: str, name: str, description: str, taskType: { type: 'string', enum: TASK_TYPES }, roles: strArr, systems: strArr, members: strArr }),
    gateways: list({ key: str, question: str, members: strArr }),
    events: list({ key: str, kind: { type: 'string', enum: ['start', 'end'] }, name: str, members: strArr }),
    flows: list({ from: str, to: str, label: str }),
  }),
};

// The facts merge, asked in parts (factsParts.ts): each answer returns some of the six lists, with the
// paragraphs of the instructions that concern them. The lists and their schemas are those of the
// single answer they replace.
const FACTS_SCHEMA: Record<FactsKind, unknown> = {
  rules: list({ name: str, condition: str, action: str, members: strArr }),
  exceptions: list({ name: str, kind: { type: 'string', enum: ['business', 'application'] }, trigger: str, handling: str, routedTo: str, members: strArr }),
  interfaces: list({ system: str, method: { type: 'string', enum: ACCESS_METHODS }, name: str, operations: strArr, access: { type: 'string', enum: ACCESS_STATUSES }, members: strArr }),
  metrics: list({ label: str, chosen: str, members: strArr }),
  conflicts: list({ summary: str, about: { type: 'string', enum: ['rule', 'metric', 'interface', 'other'] }, members: strArr }),
  questions: list({ question: str, whyItMatters: str, members: strArr }),
  objective: list({ text: str, members: strArr }),
};
const GROUPED: readonly FactsKind[] = ['rules', 'exceptions', 'interfaces', 'metrics'];

/**
 * The conflicts paragraph. "Each disagreement once" (owner, night of 18 to 19 December 2026): the extraction check of
 * 18 December listed 17 conflicts on the made-up sample, against 7 to 13 in the 15 checks before, with the same
 * candidates, instructions and model, and every expected conflict found. The extra ones are the same disagreement listed
 * again. Assembly joins any left (joinSameDisagreements in assemble.ts). Ways in (walk of the twenty-fourth release,
 * 19 December 2026, finding 2): an application's screens and its API not switched on were listed as a conflict, with the
 * stored words "confirmed_absent" and "reported" shown; assembly leaves such a conflict out and puts the words in
 * words (conflictWords.ts).
 */
export const CONFLICTS_LINE = [
  'conflicts: where candidates give different values for the same thing (for example two different tolerances, or two different monthly volumes), add a conflict with a one-sentence summary that a person can read, naming both values. The candidate ids that disagree go in "members", never in the summary. Do not pick a winner.',
  'Each disagreement once: candidates from different sources that disagree about the same thing are one conflict, with all their ids in "members".',
  'Different ways in of one application (for example its screens, and an API that is not switched on) are not a conflict: list one about a way in only when sources disagree about that same way in.',
  'Say a way in\'s state in plain words ("can be used", "exists, not confirmed for use", "not available"), never a stored word such as confirmed_absent.',
].join(' ');

/**
 * The questions paragraph (plan claude/plan-fewer-questions-11-dec.md, block 4 of 12 to 13 December 2026): each thing
 * asked once, candidates from different sources about the same thing joined, one question for every path that lacks a
 * volume or a handling time, and, in the answer that also lists the conflicts, no disagreement asked again. No number:
 * a process with more real unknowns would lose some, chosen by the answer's own guess at their importance.
 */
export const QUESTIONS_LINE = (withConflicts: boolean) => [
  'questions: what someone would still need to know to assess and automate this process.',
  'Ask each thing once: candidates from different sources that ask about the same thing are one question, with all their ids in "members".',
  'Take every "unknowns" candidate, then add what is missing: volumes or handling times (one question naming every path that lacks them), unclear owners or turnaround times, unconfirmed interfaces, and unhandled cases.',
  ...(withConflicts ? ['A disagreement listed under conflicts is not also a question.'] : []),
  'One question each, with why it matters. "members" are the candidate ids it comes from (may be empty).',
].join(' ');

function factsInstructions(kinds: readonly FactsKind[]): string {
  const grouped = kinds.filter(k => GROUPED.includes(k));
  // "each once" (plan claude/plan-fewer-questions-11-dec.md): since the reading split the answer that writes the
  // questions no longer opens with "Merge duplicates", and wrote 20 to 30 questions on the sample, against 16 to 22.
  const finds = [kinds.includes('conflicts') && 'find disagreements', kinds.includes('questions') && 'find what is still unknown', kinds.includes('objective') && 'say what the process is for'].filter(Boolean).join(' and ');
  const lines = [`You receive numbered candidates extracted from several sources about one business process. ${grouped.length ? 'Merge duplicates.' : `${finds[0].toUpperCase()}${finds.slice(1)}${kinds.includes('questions') ? ', each once' : ''}.`}`, ''];
  if (grouped.length) {
    lines.push(`${grouped.join(', ')}: group candidates that state the same thing; list their ids in "members". Keep different things apart.${
      grouped.includes('metrics') ? ' For metrics, "chosen" is the member whose value best represents the group.' : ''}${
      grouped.includes('interfaces') ? ' For interfaces, keep the most cautious access status among the members unless a member clearly states a newer confirmation.' : ''}`);
  }
  if (kinds.includes('conflicts')) lines.push(CONFLICTS_LINE);
  if (kinds.includes('questions')) lines.push(QUESTIONS_LINE(kinds.includes('conflicts')));
  if (kinds.includes('objective')) lines.push('objective: what this process is for, as the OBJECTIVES candidates say it. Return at most one: one sentence in the sources\' own words, with the ids it rests on in "members". Join candidates that say the same purpose in different words. When they give different purposes, return none. Never add a purpose no candidate states.');
  lines.push('Use only the candidate ids given.');
  return lines.join('\n');
}

/** The task for one part of the facts merge (`merge_facts_rules_exceptions`, …, `merge_facts_questions`). */
function factsTask(part: string): TaskDefinition {
  const id = `merge_facts_${part.replace(/-/g, '_')}`;
  const kinds = FACTS_PARTS[part].kinds;
  return {
    id,
    schemaName: id,
    // Each part is well under this: the whole answer was about 8,000 tokens at most on OpenAI.
    maxOutputTokens: 12000,
    verifyArrays: [],
    instructions: factsInstructions(kinds),
    schema: obj(Object.fromEntries(kinds.map(k => [k, FACTS_SCHEMA[k]]))),
  };
}

export const FACTS_TASKS: Readonly<Record<string, TaskDefinition>> = Object.fromEntries(Object.keys(FACTS_PARTS).map(p => [p, factsTask(p)]));

export const reviewFlow: TaskDefinition = {
  id: 'review_flow',
  schemaName: 'review_flow',
  // A short input and the judgement that most affects precision, so more reasoning here.
  reasoningEffort: 'medium',
  maxOutputTokens: 6000,
  verifyArrays: [],
  instructions: `You review the step list of a merged business process before it is shown to analysts. Each step shows its key, name, description, roles and the candidate statements it was built from.

A good step list has one step per business activity at the level of a numbered procedure step. Check every step and return only the corrections:
merges: a step that is part of another step's work goes into that step ("into" is the other step's key). Typical cases: a check, lookup or choice made while doing a step; saving, attaching or recording right after an action; a request that is the second half of the same action (park the invoice and request the receipt).
removals: a step that is not an activity of this process. "kind" is "outcome" (the case ends, waits or is turned away: rejected, held, returned when nothing else is done), "outside_scope" (work done by a team outside the process, for example verifying a master data change), or "not_an_activity" (a special case of another step, a discussion, or a duplicate of the start event).
Rules for corrections:
- Merge only into a step performed by the same role. Work by one role never goes into another role's step (saving the approval evidence is the clerk's work, not part of the approver's step).
- Never merge or remove a step that has its own number in a procedure (for example "6.12 Close the record"), or one that raises a request in another system.
- Remove a step whose only work is to end, hold or turn away the case (rejecting a duplicate, putting an invoice on hold, returning a rejected approval), even when someone is told, unless the procedure describes it as a separate activity with its own instructions.
- Keep steps that the process waits on from other roles (posting a goods receipt, approving, investigating a variance, amending an order, requesting a corrected document) and automatic checks a system performs.
- When in doubt, keep the step. Give a short reason for each correction.`,
  schema: obj({
    merges: list({ step: str, into: str, reason: str }),
    removals: list({ step: str, kind: { type: 'string', enum: ['outcome', 'outside_scope', 'not_an_activity'] }, reason: str }),
  }),
};

export const EXTRACTION_TASKS: Readonly<Record<string, TaskDefinition>> = {
  sourceFacts, sourceSteps, mergeFlow, reviewFlow,
  ...Object.fromEntries(Object.entries(FACTS_TASKS).map(([part, task]) => [`facts:${part}`, task])),
};
