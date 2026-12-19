// The browser tests in Firefox and WebKit (.github/workflows/other-browsers.yml): reads each part's JSON report and
// says, per browser, how many passed and which failed, as annotations on the run and in its summary. Fails when any
// test failed, so the check says so; it is not a required check. Usage:
//   node scripts/other-browsers.ts <report.json> [<report.json> ...]
import { appendFileSync, readFileSync } from 'node:fs';
import { testsOf, type PwReport, type Ran } from '../domain/site/e2eParts.ts';

const reports = process.argv.slice(2).map(f => JSON.parse(readFileSync(f, 'utf8')) as PwReport);
const ran: Ran[] = reports.flatMap(r => testsOf(r));

/** The first line of each failed test's error, by the same id as testsOf gives (project › file › title path). */
type Res = { status: string; error?: { message?: string } };
type Suite = { title: string; file?: string; specs?: { title: string; file?: string; tests: { projectName: string; results: Res[] }[] }[]; suites?: Suite[] };
const whyOf = new Map<string, string>();
const plain = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 2).join(' / ').slice(0, 300);
const visit = (s: Suite, path: string[], file: string) => {
  const f = s.file ?? file;
  const here = s.title && s.title !== f ? [...path, s.title] : path;
  for (const spec of s.specs ?? []) for (const t of spec.tests) {
    const err = [...t.results].reverse().find(r => r.error?.message)?.error?.message;
    if (err) whyOf.set(`${t.projectName} › ${spec.file ?? f} › ${[...here, spec.title].join(' › ')}`, plain(err));
  }
  for (const c of s.suites ?? []) visit(c, here, f);
};
for (const r of reports) for (const s of (r as { suites?: Suite[] }).suites ?? []) visit(s, [], s.file ?? s.title);
const browsers = [...new Set(ran.map(r => r.id.split(' › ')[0]))].sort();
const lines: string[] = ['## Browser tests in Firefox and WebKit', ''];
let failedAll = 0;
for (const b of browsers) {
  const mine = ran.filter(r => r.id.startsWith(`${b} › `));
  const failed = mine.filter(r => r.status === 'unexpected' || r.status === 'failed' || r.status === 'timedOut');
  const passed = mine.filter(r => r.status === 'expected' || r.status === 'passed').length;
  const skipped = mine.filter(r => r.status === 'skipped').length;
  failedAll += failed.length;
  const head = `${b}: ${mine.length} tests, ${passed} passed, ${failed.length} failed, ${skipped} skipped`;
  lines.push(`### ${head}`, '', ...failed.map(f => `- ${f.id.slice(b.length + 3)}${whyOf.get(f.id) ? `: ${whyOf.get(f.id)}` : ''}`), '');
  console.log(head);
  // Every failure in the log, with its file and the first line of its error, so the run can be read in full.
  for (const f of failed) console.log(`  ${f.id.slice(b.length + 3)} :: ${whyOf.get(f.id) ?? 'no error recorded'}`);
  // Annotations can be read back through GitHub's API; one per file keeps each short.
  const byFile = new Map<string, string[]>();
  for (const f of failed) { const [, file, ...title] = f.id.split(' › '); byFile.set(file, [...(byFile.get(file) ?? []), title.join(' › ')]); }
  for (const [file, titles] of byFile) console.log(`::notice title=${b}: ${titles.length} failed in ${file}::${titles.join(' | ')}`);
}
if (!ran.length) { console.log('::error::No report was read.'); process.exit(1); }
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
if (failedAll) { console.log(`::error::${failedAll} tests failed in Firefox or WebKit. Not a required check: the failures are listed for fixing.`); process.exit(1); }
