// The browser tests in parts, put back together (.github/workflows/ci.yml, job "Browser tests (process journey)"):
// whether the parts ran the same tests as `playwright test --list` lists, each once, and how they came out. Writes the
// one result a person reads to GITHUB_STEP_SUMMARY (else prints it); exit code 1 unless all is well.
// Rules: domain/site/e2eParts.ts.
//
//   node scripts/e2e-parts.ts <list.json> <part-1.json> <part-2.json> …
import fs from 'node:fs';
import path from 'node:path';
import { checkParts, partsSummary, testsOf, type PwReport } from '../domain/site/e2eParts.ts';

const [listFile, ...partFiles] = process.argv.slice(2);
const read = (f: string): PwReport => JSON.parse(fs.readFileSync(f, 'utf8')) as PwReport;

let summary: string;
let ok = false;
try {
  if (!listFile || !partFiles.length) throw new Error('Give the list and at least one part.');
  const listed = testsOf(read(listFile)).map(t => t.id);
  const parts = partFiles.sort().map(f => ({ part: path.basename(f, '.json').replace(/^part-/, 'Part '), ran: testsOf(read(f)) }));
  const check = checkParts(listed, parts);
  summary = partsSummary(check);
  ok = check.ok;
} catch (e) {
  summary = `## Browser tests\n\n**Could not put the parts together:** ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`;
}
const out = process.env.GITHUB_STEP_SUMMARY;
if (out) fs.appendFileSync(out, `${summary}\n`);
console.log(summary);
process.exit(ok ? 0 : 1);
