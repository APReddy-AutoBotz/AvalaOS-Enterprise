// A call's notes keep what was planned and who took part in the source's `fileName` (`callSourceFacts`, overnight plan
// of 9 December 2026, choice 1). That field must never reach the AI or a server function: no server function, nor any
// file one loads, reads `file_name` or `fileName`; the browser's AI call takes passages only; and a source's passages,
// which are what a reading sends, are read without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FUNCTIONS = readdirSync(resolve(root, 'supabase/functions'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);

/** Every file a server function loads, following its relative imports. */
function loaded(fn: string): string[] {
  const seen = new Set<string>();
  const stack = [resolve(root, `supabase/functions/${fn}/index.ts`)];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f) || !existsSync(f)) continue;
    seen.add(f);
    for (const m of readFileSync(f, 'utf8').matchAll(/(?:import|export)[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) {
      const p = resolve(dirname(f), m[1] ?? m[2]!);
      if (/\.(ts|tsx|js|mjs)$/.test(p)) stack.push(p);
    }
  }
  return [...seen];
}

test('no server function, and no file one loads, reads a source\'s file name', () => {
  assert.deepEqual(FUNCTIONS.sort(), ['journey-ai', 'journey-extract', 'journey-inquiry', 'journey-invite', 'journey-notify']);
  for (const fn of FUNCTIONS) {
    const files = loaded(fn);
    assert.ok(files.length > 1, `${fn} loads its files`);
    const reading = files.filter(f => /\bfile_name\b|\bfileName\b/.test(readFileSync(f, 'utf8'))).map(f => relative(root, f));
    assert.deepEqual(reading, [], `${fn} must not read a source's file name`);
  }
});

test('the browser\'s AI call sends passages only, and a source\'s passages are read without its file name', () => {
  const types = readFileSync(resolve(root, 'journey/store/types.ts'), 'utf8');
  const run = /runAiTask\(([^)]*)\)/.exec(types)?.[1] ?? '';
  assert.equal(run.replace(/\s+/g, ' '), 'workspaceId: string, task: string, segments: Segment[]');
  // The live store reads a source's passages by their own column only.
  const live = readFileSync(resolve(root, 'journey/store/supabaseStore.ts'), 'utf8');
  assert.match(live, /from\('process_sources'\)\.select\('segments'\)/);
  // A call's notes are passages of the notes alone: the facts are not among them (domain/meeting/review.ts).
  const review = readFileSync(resolve(root, 'domain/meeting/review.ts'), 'utf8');
  assert.match(review, /const segments: IngestSegment\[\] = s\.notes\.map\(/);
});
