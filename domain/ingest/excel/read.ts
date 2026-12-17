// The Excel sweep's one helper (overnight plan 3 of 13 December 2026, task 2): a made-up workbook read as the Sources
// stage reads it, as [label, text] pairs and the lines under the source. Each case has a test file of its own beside it.
import assert from 'node:assert/strict';
import { parseFile } from '../parsers/index.ts';
import { locatorLabel } from '../segment.ts';

export async function readBook(bytes: Uint8Array, name = 'made-up.xlsx'): Promise<{ passages: [string, string][]; lines: string[] }> {
  const r = await parseFile({ name, bytes, sourceId: 'sheet-1' });
  assert.equal(r.status, 'ok', r.status === 'ok' ? '' : r.message);
  if (r.status !== 'ok') throw new Error('not read');
  // Every passage of a workbook is labelled with its sheet and cells, and nothing else.
  for (const s of r.segments) assert.deepEqual(Object.keys(s.locator), ['cell']);
  return { passages: r.segments.map(s => [locatorLabel(s.locator), s.text]), lines: r.warnings };
}
