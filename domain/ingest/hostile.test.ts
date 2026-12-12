// No file can hang or crash a reading (plan of 12 to 13 December 2026, second chat, block 1). Each hostile file in
// `fixtures/hostile/build.ts` is read in a process of its own, stopped from outside if it runs past `KILL_AFTER_MS`, and
// must end within `HOSTILE_SECONDS` and `HOSTILE_MB`, as the case says, in plain words: no reader's own message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HOSTILE } from './fixtures/hostile/build.ts';
import { READ_LIMITS } from './limits.ts';

/** The time and memory a hostile reading must end within, on a slow machine. Measured on a two-core workspace: the
 *  slowest 1.7 seconds and 650 MB (a text file of 25 MB on one line). */
export const HOSTILE_SECONDS = 8;
export const HOSTILE_MB = 1500;
const KILL_AFTER_MS = 60_000;
const RUN = fileURLToPath(new URL('./fixtures/hostile/run.ts', import.meta.url));

/** Words a reader of our own never shows a person: a library's or a zip reader's message. */
const TECHNICAL = /ZIP|Invalid PDF|archive|undefined|Error|exception|\bnull\b/;

for (const [name, c] of Object.entries(HOSTILE)) {
  test(`hostile file: ${name}`, () => {
    const run = spawnSync(process.execPath, ['--max-old-space-size=3000', RUN, name], { encoding: 'utf8', timeout: KILL_AFTER_MS, maxBuffer: 1 << 20 });
    assert.equal(run.signal, null, `the reading did not end within ${KILL_AFTER_MS / 1000} seconds and was stopped`);
    assert.equal(run.status, 0, `the reading crashed: ${run.stderr.slice(-400)}`);
    const out = JSON.parse(run.stdout) as { ms: number; mb: number; fileBytes: number; status: string; message?: string; passages?: number };
    assert.ok(out.fileBytes <= READ_LIMITS.fileBytes, `the made-up file is ${out.fileBytes} bytes, over the file limit, so it tests nothing past it`);
    assert.ok(out.ms <= HOSTILE_SECONDS * 1000, `took ${out.ms} ms`);
    assert.ok(out.mb <= HOSTILE_MB, `used ${out.mb} MB`);
    assert.equal(out.status, c.status, out.message ?? `${out.passages} passages`);
    if (c.says) assert.match(out.message ?? '', c.says);
    if (c.passages !== undefined) assert.equal(out.passages, c.passages);
    if (out.message) assert.doesNotMatch(out.message, TECHNICAL);
  });
}
