// The browser tests in parts (16 December 2026): CI runs them in PARTS parallel jobs (Playwright's --shard), then
// one job, under the check's old name "Browser tests (process journey)", proves that the parts ran the same tests as
// one run would, each once, and writes one result a person can read. Everything together (#537, 509 tests) took
// 27.6 minutes in one job; in four parts the whole of it ends in about 12.
//
// Pure: scripts/e2e-parts.ts reads the files. The list is `playwright test --list --reporter=json`; each part writes
// its own JSON report (playwright.config.ts, PLAYWRIGHT_PART).

export const PARTS = 4;

/** Playwright's JSON report, the parts this needs. */
export type PwSpec = { title: string; file?: string; tests: { projectName: string; status?: string; results: { status: string }[] }[] };
export type PwSuite = { title: string; file?: string; specs?: PwSpec[]; suites?: PwSuite[] };
export type PwReport = { suites?: PwSuite[] };

export type Ran = { id: string; results: number; status: string };

/** Each test of a report: its id (project, file, title path) and what happened to it. */
export function testsOf(report: PwReport): Ran[] {
  const out: Ran[] = [];
  const visit = (s: PwSuite, path: string[], file: string) => {
    const f = s.file ?? file;
    const here = s.title && s.title !== f ? [...path, s.title] : path;
    for (const spec of s.specs ?? []) {
      for (const t of spec.tests) {
        out.push({
          id: `${t.projectName} › ${spec.file ?? f} › ${[...here, spec.title].join(' › ')}`,
          results: t.results.length,
          status: t.status ?? (t.results.length ? t.results[t.results.length - 1]!.status : 'not run'),
        });
      }
    }
    for (const c of s.suites ?? []) visit(c, here, f);
  };
  for (const s of report.suites ?? []) visit(s, [], s.file ?? s.title);
  return out;
}

export type PartsCheck = {
  listed: number;
  ranOnce: number;
  /** Listed, and in no part. */
  missing: string[];
  /** In a part, and not listed. */
  extra: string[];
  /** Run more than once, across the parts or within one. */
  twice: string[];
  /** Ran and did not pass (Playwright's "unexpected"), and passed only on a retry ("flaky"). */
  failed: string[];
  flaky: string[];
  skipped: number;
  perPart: { part: string; tests: number }[];
  ok: boolean;
};

/** Whether the parts together ran exactly the listed tests, each once, and how each came out. */
export function checkParts(listed: readonly string[], parts: readonly { part: string; ran: readonly Ran[] }[]): PartsCheck {
  const seen = new Map<string, { count: number; status: string }>();
  for (const p of parts) {
    for (const r of p.ran) {
      const prev = seen.get(r.id);
      seen.set(r.id, { count: (prev?.count ?? 0) + Math.max(1, r.results), status: r.status });
    }
  }
  const want = new Set(listed);
  const missing = listed.filter(id => !seen.has(id));
  const extra = [...seen.keys()].filter(id => !want.has(id));
  const twice = [...seen].filter(([, v]) => v.count > 1).map(([id]) => id);
  const failed = [...seen].filter(([, v]) => v.status === 'unexpected').map(([id]) => id);
  const flaky = [...seen].filter(([, v]) => v.status === 'flaky').map(([id]) => id);
  const skipped = [...seen.values()].filter(v => v.status === 'skipped').length;
  const ranOnce = [...seen].filter(([id, v]) => want.has(id) && v.count === 1).length;
  const duplicatesInList = listed.length - want.size;
  return {
    listed: listed.length, ranOnce, missing, extra, twice, failed, flaky, skipped,
    perPart: parts.map(p => ({ part: p.part, tests: p.ran.length })),
    ok: !missing.length && !extra.length && !twice.length && !failed.length && !flaky.length && duplicatesInList === 0 && listed.length > 0,
  };
}

const bullets = (xs: readonly string[], max = 30) => [...xs.slice(0, max).map(x => `- ${x.replace(/[|<>]/g, ' ')}`), ...(xs.length > max ? [`- … and ${xs.length - max} more`] : [])];

/** The one result a person reads, in the check's summary. */
export function partsSummary(c: PartsCheck): string {
  const lines = [
    '## Browser tests',
    '',
    c.ok
      ? `**All ${c.listed} tests ran, each once, in ${c.perPart.length} parts, and every one passed**${c.skipped ? ` (${c.skipped} marked to skip)` : ''}.`
      : `**Not all well:** ${[
        c.failed.length && `${c.failed.length} failed`,
        c.flaky.length && `${c.flaky.length} passed only on a second try`,
        c.missing.length && `${c.missing.length} listed but not run`,
        c.extra.length && `${c.extra.length} run but not listed`,
        c.twice.length && `${c.twice.length} run more than once`,
      ].filter(Boolean).join(', ')}.`,
    '',
    '| Part | Tests |',
    '| --- | --- |',
    ...c.perPart.map(p => `| ${p.part} | ${p.tests} |`),
    `| **Together** | **${c.perPart.reduce((n, p) => n + p.tests, 0)}**, against **${c.listed}** listed by \`playwright test --list\`; ${c.ranOnce} ran exactly once |`,
    '',
  ];
  for (const [title, xs] of [['Failed', c.failed], ['Passed only on a second try', c.flaky], ['Listed but not run', c.missing], ['Run but not listed', c.extra], ['Run more than once', c.twice]] as const) {
    if (xs.length) lines.push(`### ${title} (${xs.length})`, '', ...bullets(xs), '');
  }
  lines.push('The report of every test, with traces of any failure, is the artifact "e2e-report" (one HTML report merged from the parts).');
  return lines.join('\n');
}
