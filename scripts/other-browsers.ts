// The browser tests in Firefox and WebKit (.github/workflows/other-browsers.yml): reads each part's JSON report and
// says, per browser, how many passed and which failed, as annotations on the run and in its summary. Fails when any
// test failed, so the check says so; it is not a required check. Usage:
//   node scripts/other-browsers.ts <report.json> [<report.json> ...]
import { appendFileSync, readFileSync } from 'node:fs';
import { testsOf, type PwReport, type Ran } from '../domain/site/e2eParts.ts';

const ran: Ran[] = process.argv.slice(2).flatMap(f => testsOf(JSON.parse(readFileSync(f, 'utf8')) as PwReport));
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
  lines.push(`### ${head}`, '', ...failed.map(f => `- ${f.id.slice(b.length + 3)}`), '');
  console.log(head);
  // Annotations can be read back through GitHub's API; one per file keeps each short.
  const byFile = new Map<string, string[]>();
  for (const f of failed) { const [, file, ...title] = f.id.split(' › '); byFile.set(file, [...(byFile.get(file) ?? []), title.join(' › ')]); }
  for (const [file, titles] of byFile) console.log(`::notice title=${b}: ${titles.length} failed in ${file}::${titles.join(' | ')}`);
}
if (!ran.length) { console.log('::error::No report was read.'); process.exit(1); }
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
if (failedAll) { console.log(`::error::${failedAll} tests failed in Firefox or WebKit. Not a required check: the failures are listed for fixing.`); process.exit(1); }
