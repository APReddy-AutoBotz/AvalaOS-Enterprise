// The Process Model: the single, editable representation of one business process.
// Assessment, documents, flows and work proposals are all derived from it.
//
// Rules this shape enforces by construction:
// - Every extracted element carries the sources it came from.
// - Unknown is explicit (status 'unknown' or value null), never a default.
// - Access to a system is a list of methods, each with its own confirmation status,
//   so "API-first" never rests on an assumed API.

export const PROCESS_MODEL_SCHEMA_VERSION = 1 as const;

/** How a value came to be in the model. */
export type FactStatus =
  | 'stated' // said or written in a source
  | 'inferred' // derived from sources, not said outright
  | 'user-confirmed' // set or confirmed by a person in the product
  | 'assumed' // a working assumption someone recorded; must be confirmed later
  | 'typical' // from a typical process Avala OS offers as a start (part I); never a fact until a person confirms it
  | 'unknown'; // known to be missing

/** Where in a source a fact was found. Only the fields that apply to the source type are set. */
export interface SourceLocator {
  page?: number;
  section?: string; // e.g. "6.4" in an SOP
  heading?: string;
  lineStart?: number;
  lineEnd?: number;
  timestamp?: string; // "00:12:41" in a transcript
  speaker?: string;
  cell?: string; // "Sheet1!B12"
  shapeId?: string; // a flowchart shape or edge id
}

export interface SourceRef {
  sourceId: string;
  locator: SourceLocator;
  /** Verbatim text from the source. Verified against the source before it is stored. */
  excerpt: string;
}

/** Common to every element in the model. */
export interface Provenance {
  status: FactStatus;
  sources: SourceRef[];
}

/** A single value with its provenance. `value` is null when status is 'unknown'. */
export interface Fact<T> extends Provenance {
  value: T | null;
  note?: string;
}

export interface ScopeItem extends Provenance {
  id: string;
  text: string;
}

export type MetricKind =
  | 'volume'
  | 'handling_time'
  | 'cycle_time'
  | 'fte'
  | 'exception_rate'
  | 'share'
  | 'other';

export interface Metric extends Provenance {
  id: string;
  kind: MetricKind;
  label: string;
  value: number | null;
  /** A range when the source gave one ("10 to 12 minutes"). */
  range?: [number, number];
  unit: string; // "invoices/month", "minutes", "%", "FTE", "working days"
  /** What the metric applies to: the whole process, a step id or a case type. */
  appliesTo?: string;
  period?: string;
}

/** How much change is expected in the next six months. */
export type ChangeLevel = 'none' | 'minor' | 'major';

/**
 * What the assessment needs to know about the process as a whole, beyond its metrics. Each is a
 * Fact: read from the sources where they say it, entered by a person where they do not.
 */
/** The step facts that can be answered once for the whole process. */
export type TypicalTraits = Pick<StepTraits, 'rulesComplete' | 'input' | 'judgment' | 'physical' | 'language' | 'write'>;

export interface ProcessProfile {
  /** Answers given for the process as a whole. A step uses one where it has no fact of its own. */
  typical?: TypicalTraits;
  /** Change expected to the way the process is done in the next six months. */
  processChange?: Fact<ChangeLevel>;
  /** Change expected to the applications it uses in the next six months. */
  systemChange?: Fact<ChangeLevel>;
}

/** Whether the work is done today, by people or systems (docs/effort-first-plan.md, part A). */
export type DoneToday = 'yes' | 'partly' | 'no';
/** What kind of thing the process is. */
export type WorkKind = 'existing_process' | 'new_process' | 'tool' | 'agent';
/** What the team has in mind. An expectation, never the decision: the assessment decides. */
export type InMind = 'rpa' | 'api' | 'ai' | 'agent' | 'open';
/** A document a process can be given: the four built ones and the agent document (part E). */
export type PlannedDoc = 'brd' | 'pdd' | 'frd' | 'sdd' | 'agent';

/**
 * The brief (part A): the few facts that decide how a process is handled, each read from the sources
 * with its passage or given by a person. Absent means not read and not given; unknown means the
 * sources do not say. The applications it touches are the model's systems, not repeated here.
 */
export interface ProcessBrief {
  /** What this is, in two lines. */
  summary?: Fact<string>;
  doneToday?: Fact<DoneToday>;
  kind?: Fact<WorkKind>;
  inMind?: Fact<InMind[]>;
  /** The application being built (a system id), when this is a tool or an agent to be built (part C). It is not an application the process uses. */
  building?: Fact<string>;
  /** The documents wanted. Unset: the delivery plan's rule decides (domain/plan/delivery.ts). */
  documents?: Fact<PlannedDoc[]>;
}

export interface ProcessMeta {
  name: string;
  objective: Fact<string>;
  owner: Fact<string>;
  scopeIn: ScopeItem[];
  scopeOut: ScopeItem[];
  metrics: Metric[];
  profile?: ProcessProfile;
  brief?: ProcessBrief;
  /** The typical process this one was started from (domain/reference), if any; part I. */
  startedFrom?: string;
  /**
   * What a person wants from this process (domain/plan/purpose.ts). Unset: assess it and document it.
   * Kept here, beside the brief, because the released site ignores a new entry of `meta`.
   */
  purpose?: ProcessPurpose;
  /**
   * One approach a person decided for the whole process, with the reason (package 9). Kept apart from
   * `purpose`, so it stays in effect when the answer goes back to "assess" until a person removes it.
   */
  decidedApproach?: DecidedApproach;
  /**
   * What people said should happen in future, kept by a person in a discovery session (package B):
   * never a step, rule or figure of the work done today, and in no document until a person makes one a
   * requirement. Kept here, beside the brief, because the released site ignores a new entry of `meta`.
   */
  wanted?: WantedStatement[];
  /**
   * What a person took out of the process on the Process stage: its kind, its name, who by id and when. A later reading
   * that still finds it offers it unticked, and ticking it brings it back and clears its entry (domain/extract/rebase.ts).
   * Kept here, beside the brief, because the released site ignores a new entry of `meta`; the database's own check of
   * a model reads only the keys it names (supabase/tests/model_taken_out.sql).
   */
  takenOut?: TakenOut[];
}

/** One thing a person took out of the process (`ProcessMeta.takenOut`). */
export interface TakenOut {
  kind: 'step' | 'role' | 'system' | 'rule' | 'exception' | 'data';
  name: string;
  /** Who took it out, by id; null where the person's id is not known. */
  byId: string | null;
  at: string;
}

/** A statement of what should happen in future: in the person's words with its quote, or as a person edited it. */
export interface WantedStatement extends Provenance {
  id: string;
  statement: string;
}

/** An approach decided for the whole process: who decided (the person's id, never an email address), when and why. */
export interface DecidedApproach {
  approach: 'rpa' | 'api' | 'ai_assist' | 'agent';
  reason: string;
  by: string | null;
  at: string;
}

/** What a person wants from a process, who said so (the person's id, never an email address) and when. */
export interface ProcessPurpose {
  value: 'assess' | 'as_is' | 'decided';
  by: string | null;
  at: string;
}

export type RoleKind = 'person_role' | 'team' | 'external' | 'system_actor';

export interface Role extends Provenance {
  id: string;
  name: string;
  kind: RoleKind;
  inScope: boolean;
}

export type AccessMethodKind = 'api' | 'ui' | 'file' | 'database' | 'event' | 'email';

export type AccessStatus =
  | 'confirmed' // someone accountable confirmed it exists and can be used
  | 'reported' // mentioned as existing, not confirmed for use
  | 'unknown' // nobody has said
  | 'confirmed_absent'; // confirmed not available

export interface AccessMethod extends Provenance {
  method: AccessMethodKind;
  /** A named interface where one was given, e.g. an OData service name. */
  name?: string;
  operations: string[];
  access: AccessStatus;
  note?: string;
}

export type SystemKind =
  | 'erp'
  | 'email'
  | 'document_store'
  | 'spreadsheet'
  | 'workflow'
  | 'portal'
  | 'scanner'
  | 'other';

export interface SystemRef extends Provenance {
  id: string;
  name: string;
  kind: SystemKind;
  version?: string;
  inScope: boolean;
  access: AccessMethod[];
  /** Whether the screens are stable enough for UI automation; absent means unknown. */
  uiStable?: Fact<boolean>;
  /** Whether robots may drive its screens. False when policy or security forbids UI automation (for example SAP GUI scripting disabled). */
  uiAllowed?: Fact<boolean>;
  /** Reached through a remote desktop (Citrix or similar), where a robot sees only an image of the screen. */
  remote?: Fact<boolean>;
}

export type TaskType = 'user' | 'manual' | 'service' | 'business_rule' | 'send' | 'receive';

export type InputForm = 'structured' | 'semi_structured' | 'unstructured' | 'paper';
export type WriteImpact = 'none' | 'record' | 'financial' | 'irreversible';

/**
 * What the assessment needs to know about a step. Every trait is a Fact: absent or unknown means
 * nobody has said, and the assessment reports it as something that could change the result.
 */
export interface StepTraits {
  /** Rework, duplicate entry, or work with no output of its own. */
  rework?: Fact<boolean>;
  /** A physical action: handling paper, signing, scanning, moving goods. */
  physical?: Fact<boolean>;
  /** Policy or legal judgment, or a decision someone is accountable for. */
  judgment?: Fact<boolean>;
  /** The form of the step's main input. */
  input?: Fact<InputForm>;
  /** The rules the step follows are stated in full and stable. */
  rulesComplete?: Fact<boolean>;
  /** The step drafts, summarises or classifies free text. */
  language?: Fact<boolean>;
  /** The most serious thing the step changes. */
  write?: Fact<WriteImpact>;
  /** Hands-on effort per case, in minutes. */
  effortMinutes?: Fact<number>;
  /** Share of cases that pass through the step, 0 to 100. */
  sharePercent?: Fact<number>;
  /** The five conditions that all have to hold before an agent is worth considering. */
  agent?: {
    /** The right next action cannot be written down as rules in advance. */
    ambiguity?: Fact<boolean>;
    /** The next step depends on what the previous one found. */
    adaptive?: Fact<boolean>;
    /** The work needs a choice between tools or lines of investigation. */
    toolChoice?: Fact<boolean>;
    /** An agent adds value over rules plus a person. */
    value?: Fact<boolean>;
    /** Its actions can be bounded, logged and reversed. */
    controllable?: Fact<boolean>;
  };
}

export interface Step extends Provenance {
  id: string;
  name: string; // verb + object
  description: string;
  roleIds: string[];
  systemIds: string[];
  taskType: TaskType;
  inputs: string[];
  outputs: string[];
  ruleIds: string[];
  exceptionIds: string[];
  traits?: StepTraits;
}

export interface ProcessEvent extends Provenance {
  id: string;
  kind: 'start' | 'end';
  name: string;
}

export interface Gateway extends Provenance {
  id: string;
  type: 'exclusive' | 'parallel';
  question: string;
}

export interface Flow {
  id: string;
  from: string;
  to: string;
  label?: string;
  isException?: boolean;
}

export interface BusinessRule extends Provenance {
  id: string;
  name: string;
  condition: string;
  action: string;
}

export interface ExceptionPath extends Provenance {
  id: string;
  kind: 'business' | 'application';
  name: string;
  trigger: string;
  stepIds: string[];
  handling: string;
  routedToRoleId?: string;
}

export interface DataObject extends Provenance {
  id: string;
  name: string;
  format: string;
  structured: boolean | null;
  classification?: string;
}

export interface Note extends Provenance {
  id: string;
  text: string;
  stepIds: string[];
}

export interface Control extends Note {
  ruleIds: string[];
}

export interface ElementTarget {
  kind: 'meta' | 'role' | 'system' | 'step' | 'gateway' | 'rule' | 'exception' | 'metric' | 'data';
  id?: string;
  field?: string;
}

export interface OpenQuestion {
  id: string;
  target: ElementTarget;
  question: string;
  whyItMatters: string;
  owner: string | null;
  status: 'open' | 'answered' | 'deferred';
  answer?: string;
  /** What a person said that raised the question, in a discovery session (package B). Absent for every other question. */
  raisedBy?: RaisedBy;
  /**
   * Who answered the question or left it with someone, by their id (never an email address), and when (ISO time).
   * Written by the edit that answered or set it aside (`stampAnswered` in domain/questions/answered.ts), taken off
   * when it is reopened. Absent on questions closed before 7 December 2026 and on those a reading closed.
   */
  answeredBy?: string;
  answeredAt?: string;
  /** How an answered question was answered (`ANSWERED_HOW`). Absent on a question left with someone, and when not known. */
  answeredHow?: AnsweredHow;
}

/**
 * How a person answered a question: typed or picked it (`typed`); spoke it, turned into text and read by AI
 * (`spoken`); AI read it from words they wrote, notes or one answer (`notes`); a call's review (`call`); a
 * suggestion from a source (`source`); an answer found in the sources by the look (`found`).
 */
export const ANSWERED_HOW = ['typed', 'spoken', 'notes', 'call', 'source', 'found'] as const;
export type AnsweredHow = typeof ANSWERED_HOW[number];

/**
 * The words that raised a question, verbatim: in a source of the process (its key and place), or in an
 * answer not yet kept as a source, with the question that answer was given to.
 */
export interface RaisedBy {
  excerpt: string;
  sourceId?: string;
  locator?: SourceLocator;
  answerTo?: string;
}

export interface Conflict {
  id: string;
  target: ElementTarget;
  summary: string;
  values: { value: string; sources: SourceRef[] }[];
  /** `by` is who chose, by name (an email address before 17 November 2026); `byId` their id, from then. */
  resolution: { chosen: string; by: string; byId?: string; reason: string } | null;
}

export interface ProcessModel {
  schemaVersion: typeof PROCESS_MODEL_SCHEMA_VERSION;
  meta: ProcessMeta;
  roles: Role[];
  systems: SystemRef[];
  events: ProcessEvent[];
  steps: Step[];
  gateways: Gateway[];
  flows: Flow[];
  rules: BusinessRule[];
  exceptions: ExceptionPath[];
  dataObjects: DataObject[];
  painPoints: Note[];
  controls: Control[];
  risks: Note[];
  openQuestions: OpenQuestion[];
  conflicts: Conflict[];
}
