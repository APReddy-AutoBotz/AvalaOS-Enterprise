// The AI use report, for an admin (Settings → AI; the first chat's night of 12 to 13 December 2026, kept open for the
// owner). It reads only what the product already records:
// - every AI request, summed by the database (`ai_use_report`, migration ai_use_report) by month, person, task, key and
//   model;
// - the readings of the sources (extraction_runs), the only AI work the records tie to a process.
// Other AI work (Ask Avala, answers from notes, a call's readings) is recorded by workspace and person, not by process,
// so the report says so rather than guess. No money is shown: what a token costs depends on the provider, the model
// and the contract, none of which the product records. People are named from the members' list, never by an address.
import { csv } from '../workitems/export.ts';
import { workOf } from './usage.ts';

export interface UseRow {
  /** 'YYYY-MM', in UTC, as the monthly allowance counts. */
  month: string;
  userId: string | null;
  task: string;
  keySource: 'platform' | 'workspace';
  model: string;
  provider: string;
  calls: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
}
export interface ReadingRow { month: string; processId: string; process: string; runs: number; failed: number; inputTokens: number; outputTokens: number }
export interface UseReport {
  /** The first month covered, 'YYYY-MM'. */
  from: string;
  use: UseRow[];
  readings: ReadingRow[];
  /**
   * True when the database cannot sum the months yet (the migration is not applied): the store then reads this
   * month row by row, as "AI use this month" does, and the page says only this month is covered.
   */
  thisMonthOnly?: boolean;
  /** True when this month had more requests than were read row by row (thisMonthOnly only). */
  partial?: boolean;
}

/** How far back an admin may look, in months including this one; the database holds to the same. */
export const REPORT_MONTHS = 24;

export const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
export function monthWords(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
/** The first day of the month `back` months before `now`'s, as the database takes it ('YYYY-MM-01'). */
export function firstMonth(now: Date, back: number): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - Math.min(Math.max(back, 0), REPORT_MONTHS - 1), 1));
  return `${monthKey(d)}-01`;
}
/** Every month the report covers, newest first, from its first month to `now`'s. */
export function monthsCovered(report: Pick<UseReport, 'from'>, now: Date): string[] {
  const out: string[] = [];
  const [y, m] = report.from.split('-').map(Number);
  for (let d = new Date(Date.UTC(y!, m! - 1, 1)); monthKey(d) <= monthKey(now); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) out.unshift(monthKey(d));
  return out;
}

export interface Tally { calls: number; failed: number; inputTokens: number; outputTokens: number; tokens: number }
const empty = (): Tally => ({ calls: 0, failed: 0, inputTokens: 0, outputTokens: 0, tokens: 0 });
const add = (t: Tally, r: { calls?: number; runs?: number; failed: number; inputTokens: number; outputTokens: number }) => {
  t.calls += r.calls ?? r.runs ?? 0; t.failed += r.failed; t.inputTokens += r.inputTokens; t.outputTokens += r.outputTokens;
  t.tokens = t.inputTokens + t.outputTokens;
};

export interface MonthTally extends Tally { month: string; platform: number; own: number }
/** Each month covered, newest first, with its totals; a month with no use is listed with nothing. */
export function byMonth(report: UseReport, now: Date): MonthTally[] {
  return monthsCovered(report, now).map(month => {
    const t: MonthTally = { month, ...empty(), platform: 0, own: 0 };
    for (const r of report.use.filter(x => x.month === month)) {
      add(t, r);
      if (r.keySource === 'workspace') t.own += r.inputTokens + r.outputTokens; else t.platform += r.inputTokens + r.outputTokens;
    }
    return t;
  });
}

const inMonth = <T extends { month: string }>(rows: T[], month: string | null) => (month ? rows.filter(r => r.month === month) : rows);
const sorted = <T extends Tally>(m: Map<string, T>) => [...m.values()].sort((a, b) => b.tokens - a.tokens);

/** The use of one month (or of every month covered, `null`), by person, most first. `userId` null: tied to nobody. */
export function byPerson(report: UseReport, month: string | null): (Tally & { userId: string | null })[] {
  const m = new Map<string, Tally & { userId: string | null }>();
  for (const r of inMonth(report.use, month)) {
    const k = r.userId ?? '';
    if (!m.has(k)) m.set(k, { userId: r.userId, ...empty() });
    add(m.get(k)!, r);
  }
  return sorted(m);
}
/** The same, by kind of work, in the words "AI use this month" uses (`workOf`). */
export function byWork(report: UseReport, month: string | null): (Tally & { work: string })[] {
  const m = new Map<string, Tally & { work: string }>();
  for (const r of inMonth(report.use, month)) {
    const work = workOf(r.task);
    if (!m.has(work)) m.set(work, { work, ...empty() });
    add(m.get(work)!, r);
  }
  return sorted(m);
}
/** The readings of the sources, by process, most first. A run counts as one request here. */
export function byProcess(report: UseReport, month: string | null): (Tally & { processId: string; process: string })[] {
  const m = new Map<string, Tally & { processId: string; process: string }>();
  for (const r of inMonth(report.readings, month)) {
    if (!m.has(r.processId)) m.set(r.processId, { processId: r.processId, process: r.process, ...empty() });
    add(m.get(r.processId)!, r);
  }
  return sorted(m);
}

/** How the report names a person: their name in the workspace, never an email address. */
export function personWords(userId: string | null, names: ReadonlyMap<string, string>): string {
  if (userId === null) return 'Not tied to a person';
  const name = names.get(userId);
  if (!name || name.includes('@')) return name ? 'Name not recorded' : 'Someone no longer in this workspace';
  return name;
}
export const KEY_WORDS: Record<UseRow['keySource'], string> = { platform: "Avala OS's AI", workspace: 'Your own key' };

/** What the page and the download say about the parts of the work the records do not tie to a process. */
export const PROCESS_NOTE = 'Only the readings of the sources are recorded against a process. Ask Avala, answers from notes and the other AI work are recorded against the workspace and the person who asked, so they are counted above but not here.';
export const MONEY_NOTE = 'No cost in money is shown: what a token costs depends on the provider, the model and your agreement with them. The download lists the provider and model of every line, so it can be priced.';

/** A cell a spreadsheet would take for a formula (a name typed by a person) is kept as text. */
const text = (s: string) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

/** The AI use as a CSV file: one line per month, person, kind of work, key and model. */
export function useCsv(report: UseReport, names: ReadonlyMap<string, string>): string {
  const rows = [...report.use].sort((a, b) => b.month.localeCompare(a.month) || workOf(a.task).localeCompare(workOf(b.task)));
  return csv([
    ['Month', 'Person', 'Kind of work', 'AI used', 'Provider', 'Model', 'Requests', 'Did not complete', 'Tokens sent', 'Tokens received', 'Tokens'],
    ...rows.map(r => [monthWords(r.month), text(personWords(r.userId, names)), workOf(r.task), KEY_WORDS[r.keySource], text(r.provider), text(r.model),
      r.calls, r.failed, r.inputTokens, r.outputTokens, r.inputTokens + r.outputTokens]),
  ]);
}
/** The readings of the sources by process, as a CSV file. Their tokens are already in the AI use, as "Reading sources". */
export function readingsCsv(report: UseReport): string {
  const rows = [...report.readings].sort((a, b) => b.month.localeCompare(a.month) || a.process.localeCompare(b.process));
  return csv([
    ['Month', 'Process', 'Readings', 'Did not complete', 'Tokens sent', 'Tokens received', 'Tokens'],
    ...rows.map(r => [monthWords(r.month), text(r.process), r.runs, r.failed, r.inputTokens, r.outputTokens, r.inputTokens + r.outputTokens]),
  ]);
}
export const csvFileName = (workspace: string, what: 'AI use' | 'Readings by process', report: Pick<UseReport, 'from'>, now: Date) =>
  `${workspace.replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'Workspace'} - ${what} ${report.from} to ${monthKey(now)}.csv`;

/**
 * This month's rows as "AI use this month" reads them, summed into the report's shape, for when the database cannot sum
 * the months yet. Rows carry no model or provider there, so those read "Not recorded here".
 */
export function reportFromThisMonth(rows: { createdAt: string; task: string; userId: string | null; inputTokens: number; outputTokens: number; status: string; keySource: 'platform' | 'workspace' }[],
  readings: { createdAt: string; processId: string; process: string; status: string; inputTokens: number; outputTokens: number }[], now: Date, partial: boolean): UseReport {
  const month = monthKey(now);
  const use = new Map<string, UseRow>();
  for (const r of rows) {
    if (monthKey(new Date(r.createdAt)) !== month) continue;
    const k = [r.userId ?? '', r.task, r.keySource].join('|');
    if (!use.has(k)) use.set(k, { month, userId: r.userId, task: r.task, keySource: r.keySource, model: 'Not recorded here', provider: 'Not recorded here', calls: 0, failed: 0, inputTokens: 0, outputTokens: 0 });
    const u = use.get(k)!;
    u.calls += 1; u.failed += r.status === 'ok' ? 0 : 1; u.inputTokens += r.inputTokens; u.outputTokens += r.outputTokens;
  }
  const read = new Map<string, ReadingRow>();
  for (const r of readings) {
    if (monthKey(new Date(r.createdAt)) !== month) continue;
    if (!read.has(r.processId)) read.set(r.processId, { month, processId: r.processId, process: r.process, runs: 0, failed: 0, inputTokens: 0, outputTokens: 0 });
    const x = read.get(r.processId)!;
    x.runs += 1; x.failed += r.status === 'failed' ? 1 : 0; x.inputTokens += r.inputTokens; x.outputTokens += r.outputTokens;
  }
  return { from: month, use: [...use.values()], readings: [...read.values()], thisMonthOnly: true, partial };
}

/** Reads the database's answer; anything not in its shape is left out rather than guessed. */
export function readUseReport(data: unknown): UseReport | null {
  const d = data as { from?: unknown; use?: unknown; readings?: unknown } | null;
  if (!d || typeof d.from !== 'string' || !/^\d{4}-\d{2}$/.test(d.from) || !Array.isArray(d.use) || !Array.isArray(d.readings)) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    from: d.from,
    use: d.use.filter(r => r && typeof r === 'object' && /^\d{4}-\d{2}$/.test(str((r as any).month))).map((r: any) => ({
      month: r.month, userId: typeof r.userId === 'string' ? r.userId : null, task: str(r.task), keySource: r.keySource === 'workspace' ? 'workspace' as const : 'platform' as const,
      model: str(r.model), provider: str(r.provider), calls: num(r.calls), failed: num(r.failed), inputTokens: num(r.inputTokens), outputTokens: num(r.outputTokens),
    })),
    readings: d.readings.filter(r => r && typeof r === 'object' && typeof (r as any).processId === 'string').map((r: any) => ({
      month: str(r.month), processId: r.processId, process: str(r.process), runs: num(r.runs), failed: num(r.failed), inputTokens: num(r.inputTokens), outputTokens: num(r.outputTokens),
    })),
  };
}
