// What may start the nightly backup. Each run reads the live database and keeps an encrypted copy of it for 30 days,
// so it starts at its hour or by hand, and never because a branch was pushed or a pull request was opened (the runs
// of 16 December 2026, started by taking `next` into older branches).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

/** The events that start a workflow, read from its text: `on: push`, `on: [push, …]`, a list or a block. */
function startedBy(workflow: string): string[] {
  const lines = workflow.split(/\r?\n/).map(l => l.replace(/(^|\s)#.*$/, '').trimEnd()).filter(l => l.trim());
  const at = lines.findIndex(l => /^(on|'on'|"on")\s*:/.test(l));
  if (at < 0) return [];
  const name = (s: string) => s.trim().replace(/^['"]|['"]$/g, '');
  const inline = lines[at].slice(lines[at].indexOf(':') + 1).trim();
  if (inline.startsWith('{')) return ['not read: written in braces'];
  if (inline) return inline.replace(/^\[|\]$/g, '').split(',').map(name).filter(Boolean).sort();
  const block: string[] = [];
  for (const l of lines.slice(at + 1)) { if (!/^[\s-]/.test(l)) break; block.push(l); }
  const indent = Math.min(...block.map(l => l.length - l.trimStart().length));
  return block.filter(l => l.length - l.trimStart().length === indent).map(l => name(l.trim().replace(/^-\s*/, '').replace(/\s*:.*$/, ''))).sort();
}

test('the events of a workflow are read however they are written', () => {
  const was = "name: x\non:\n  schedule:\n    - cron: '1 2 * * *' # at night\n  workflow_dispatch:\n  # a note: push\n  push:\n    branches: ['claude/**']\npermissions:\n  contents: read\n";
  assert.deepEqual(startedBy(was), ['push', 'schedule', 'workflow_dispatch']);
  assert.deepEqual(startedBy('on: push\njobs:\n'), ['push']);
  assert.deepEqual(startedBy('on: [schedule, "pull_request"]\njobs:\n'), ['pull_request', 'schedule']);
  assert.deepEqual(startedBy('"on":\n- schedule\n- push\njobs:\n'), ['push', 'schedule']);
  assert.deepEqual(startedBy("on:\n    'push' :\n        branches: [a]\n    schedule:\njobs:\n"), ['push', 'schedule']);
  assert.notDeepEqual(startedBy('on: { schedule: [], push: {} }\n'), ['schedule', 'workflow_dispatch']);
});

test('the nightly backup starts at its hour or by hand, never on a push', async () => {
  const backup = await readFile(new URL('../../.github/workflows/backup.yml', import.meta.url), 'utf8');
  assert.deepEqual(startedBy(backup), ['schedule', 'workflow_dispatch'],
    'each run reads the live database and keeps a copy: nothing else may start it');
  assert.match(backup, /^ {4}- cron: '41 20 \* \* \*'/m, 'the nightly hour stands');
});
