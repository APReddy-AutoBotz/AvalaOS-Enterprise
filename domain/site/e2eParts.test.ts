// The browser tests in parts (domain/site/e2eParts.ts): the ids read from Playwright's JSON, the proof that the parts
// ran the listed tests each once, the one summary a person reads, and the workflow that runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkParts, PARTS, partsSummary, testsOf, type PwReport } from './e2eParts.ts';

const root = new URL('../../', import.meta.url);

/** A made-up report in Playwright's shape: two files, a describe, one project. */
const report = (status: (id: string) => string | null): PwReport => {
  const t = (file: string, path: string[], title: string) => {
    const id = [file, ...path, title].join('/');
    const s = status(id);
    return { title, file, tests: [{ projectName: 'chromium', status: s ?? undefined, results: s ? [{ status: s === 'unexpected' ? 'failed' : 'passed' }] : [] }] };
  };
  return {
    suites: [
      { title: 'a.spec.ts', file: 'a.spec.ts', specs: [t('a.spec.ts', [], 'one'), t('a.spec.ts', [], 'two')], suites: [
        { title: 'a group', file: 'a.spec.ts', specs: [t('a.spec.ts', ['a group'], 'three')] },
      ] },
      { title: 'b.spec.ts', file: 'b.spec.ts', specs: [t('b.spec.ts', [], 'four')] },
    ],
  };
};
const only = (ids: string[], s = 'expected') => (id: string) => ids.includes(id) ? s : null;
const keep = (r: PwReport, ids: string[]) => testsOf(r).filter(x => ids.some(i => x.id.endsWith(i)));

test('each test is read as project › file › title path, the file\'s own title left out', () => {
  assert.deepEqual(testsOf(report(() => 'expected')).map(t => t.id), [
    'chromium › a.spec.ts › one',
    'chromium › a.spec.ts › two',
    'chromium › a.spec.ts › a group › three',
    'chromium › b.spec.ts › four',
  ]);
});

test('four parts that together ran each listed test once, all passing, are all well', () => {
  const listed = testsOf(report(() => null)).map(t => t.id);
  const all = report(() => 'expected');
  const parts = [
    { part: 'Part 1', ran: keep(all, ['› one']) },
    { part: 'Part 2', ran: keep(all, ['› two']) },
    { part: 'Part 3', ran: keep(all, ['› three']) },
    { part: 'Part 4', ran: keep(all, ['› four']) },
  ];
  const c = checkParts(listed, parts);
  assert.equal(c.ok, true);
  assert.equal(c.listed, 4);
  assert.equal(c.ranOnce, 4);
  assert.deepEqual(c.perPart.map(p => p.tests), [1, 1, 1, 1]);
  assert.match(partsSummary(c), /\*\*All 4 tests ran, each once, in 4 parts, and every one passed\*\*/);
});

test('a test in no part, one in two parts, one not listed, and one failed are each named', () => {
  const listed = testsOf(report(() => null)).map(t => t.id);
  const all = report(() => 'expected');
  const failed = report(only(['a.spec.ts/a group/three'], 'unexpected'));
  const stray = [{ id: 'chromium › c.spec.ts › stray', results: 1, status: 'expected' }];
  const c = checkParts(listed, [
    { part: 'Part 1', ran: keep(all, ['› one']) },
    { part: 'Part 2', ran: [...keep(all, ['› one']), ...stray] },
    { part: 'Part 3', ran: keep(failed, ['› three']) },
  ]);
  assert.equal(c.ok, false);
  assert.deepEqual(c.missing, ['chromium › a.spec.ts › two', 'chromium › b.spec.ts › four']);
  assert.deepEqual(c.twice, ['chromium › a.spec.ts › one']);
  assert.deepEqual(c.extra, ['chromium › c.spec.ts › stray']);
  assert.deepEqual(c.failed, ['chromium › a.spec.ts › a group › three']);
  const s = partsSummary(c);
  assert.match(s, /^## Browser tests\n\n\*\*Not all well:\*\* 1 failed, 2 listed but not run, 1 run but not listed, 1 run more than once\./);
  assert.match(s, /### Failed \(1\)\n\n- chromium › a\.spec\.ts › a group › three/);
});

test('a test passed only on a retry, or run twice within one part, is not all well; an empty list never is', () => {
  const listed = ['x'];
  assert.equal(checkParts(listed, [{ part: 'Part 1', ran: [{ id: 'x', results: 2, status: 'flaky' }] }]).ok, false);
  assert.deepEqual(checkParts(listed, [{ part: 'Part 1', ran: [{ id: 'x', results: 2, status: 'expected' }] }]).twice, ['x']);
  assert.equal(checkParts([], []).ok, false);
  // A test marked to skip still counts once.
  const c = checkParts(listed, [{ part: 'Part 1', ran: [{ id: 'x', results: 1, status: 'skipped' }] }]);
  assert.equal(c.ok, true);
  assert.equal(c.skipped, 1);
});

test('the workflow runs four parts, each a shard of the same run, and one last job under the check\'s old name', () => {
  const ci = fs.readFileSync(new URL('.github/workflows/ci.yml', root), 'utf8');
  assert.equal(PARTS, 4);
  assert.match(ci, /part: \[1, 2, 3, 4\]/);
  // The required run is Chromium's alone (Firefox and WebKit run in .github/workflows/other-browsers.yml).
  assert.match(ci, /npx playwright test --project=chromium --shard=\$\{\{ matrix\.part \}\}\/4/);
  assert.match(ci, /PLAYWRIGHT_PART: \$\{\{ matrix\.part \}\}/);
  assert.match(ci, /fail-fast: false/);
  // The check keeps its name, waits for every part and fails when one did not finish well.
  assert.match(ci, /  e2e:\n    name: Browser tests \(process journey\)\n    needs: e2e-part\n    if: \$\{\{ always\(\)/);
  assert.match(ci, /npx playwright test --project=chromium --list --reporter=json/, 'the list names the same browser as the parts');
  assert.equal((ci.match(/npx playwright test /g) ?? []).length, (ci.match(/npx playwright test --project=chromium /g) ?? []).length, 'every run in ci.yml names chromium');
  assert.match(ci, /node scripts\/e2e-parts\.ts/);
  assert.match(ci, /needs\.e2e-part\.result != 'success'/);
  // A part run again replaces its own file (17 December 2026: the last job read the first attempt's and stayed red).
  const keep = /- name: Keep this part's screenshots and reports\n([\s\S]*?)\n\n/.exec(ci);
  assert.ok(keep, 'the step that keeps a part\'s files');
  assert.match(keep[1]!, /name: e2e-results-part-\$\{\{ matrix\.part \}\}/);
  assert.match(keep[1]!, /^ {10}overwrite: true$/m);
  // Each part keeps its own reports; the config writes a JSON report per part.
  const cfg = fs.readFileSync(new URL('playwright.config.ts', root), 'utf8');
  assert.match(cfg, /test-results\/parts\/part-\$\{process\.env\.PLAYWRIGHT_PART\}\.json/);
  assert.match(cfg, /\['blob'\]/);
});
