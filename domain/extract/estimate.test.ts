import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { allowanceLeft, estimateLine, READING_COST, readingEstimate, roundTokens, sizeOf } from './estimate.ts';
import { CASES } from '../../eval/corpus/cases.ts';
import { looksLikeTranscript, parsePlainText, parseSrt, parseTranscriptText, parseVtt } from '../ingest/parsers/text.ts';
import { parseDocx } from '../ingest/parsers/docx.ts';
import { parseDrawio } from '../flowchart/drawio.ts';
import { graphToSegments } from '../flowchart/graph.ts';

/** A case's sources as the check reads them (the PNG is left out: it is read by a picture task, not by passages). */
async function sizesOf(caseId: string) {
  const c = CASES[caseId];
  const out = [];
  for (const s of c.sources.filter(x => !x.file.endsWith('.png'))) {
    const bytes = new Uint8Array(fs.readFileSync(new URL(`../../eval/corpus/${c.dir}/${s.file}`, import.meta.url)));
    const text = new TextDecoder().decode(bytes);
    const seg = s.file.endsWith('.docx') ? await parseDocx(bytes, s.sourceId) : s.file.endsWith('.drawio') ? graphToSegments(await parseDrawio(text), s.sourceId)
      : s.file.endsWith('.vtt') ? parseVtt(text, s.sourceId) : s.file.endsWith('.srt') ? parseSrt(text, s.sourceId)
      : looksLikeTranscript(text) ? parseTranscriptText(text, s.sourceId) : parsePlainText(text, s.sourceId, s.file.endsWith('.md'));
    out.push(sizeOf(seg));
  }
  return out;
}

test('the recorded extraction checks of the sample fall inside the range, near its middle', async () => {
  // 23 November to 7 December 2026, platform key, after the reading split: tokens in and out together.
  const recorded = [115_492, 117_518, 117_403, 120_276, 119_314];
  const sizes = await sizesOf('ap-invoice');
  assert.deepEqual(sizes.reduce((a, s) => [a[0] + s.passages, a[1] + s.characters], [0, 0]), [276, 30_790], 'the sample as the check reads it');
  const e = readingEstimate(sizes)!;
  for (const r of recorded) {
    assert.ok(r >= e.low && r <= e.high, `${r} in ${e.low} to ${e.high}`);
    assert.ok(Math.abs(r - e.middle) / r < 0.05, `${r} within 5% of the middle ${e.middle}`);
  }
  assert.deepEqual([e.low, e.high], [100_000, 160_000]);
});

test('the owner\'s walk: two short sources come to about 50,000, not the 10,000 to 35,000 once expected', () => {
  // A spoken description of about 800 characters in one passage and a PDF of about 5,000 in 40 (the walk's sizes
  // were not recorded; these are what "short" means here). It cost about 51,000 tokens.
  const e = readingEstimate([{ passages: 1, characters: 800 }, { passages: 40, characters: 5_000 }])!;
  assert.ok(e.low <= 51_000 && 51_000 <= e.high, `${e.low} to ${e.high}`);
  assert.ok(e.low > 35_000, 'the old estimate\'s top is below this low');
});

test('more sources, passages or characters never give a smaller estimate; nothing to read gives none', () => {
  const base = readingEstimate([{ passages: 10, characters: 2_000 }])!;
  for (const more of [[{ passages: 10, characters: 2_000 }, { passages: 1, characters: 10 }], [{ passages: 11, characters: 2_000 }], [{ passages: 10, characters: 2_500 }]]) {
    const e = readingEstimate(more)!;
    assert.ok(e.middle > base.middle && e.high >= base.high && e.low >= base.low);
  }
  assert.equal(readingEstimate([]), null);
  // The smallest reading: one tiny source still costs the merges and the review.
  const tiny = readingEstimate([{ passages: 1, characters: 50 }])!;
  assert.ok(tiny.middle >= READING_COST.fixed + READING_COST.perSource);
  assert.ok(tiny.low >= 28_000 && tiny.high <= 50_000, `${tiny.low} to ${tiny.high}`);
});

test('figures are rounded as a person reads them', () => {
  assert.equal(roundTokens(43_421), 43_000);
  assert.equal(roundTokens(117_925), 120_000);
  assert.equal(roundTokens(201_100), 200_000);
  assert.equal(roundTokens(12), 1_000);
});

test('what is left: only on the platform\'s allowance, and only when the server said', () => {
  assert.equal(allowanceLeft({ budget: 6_000_000, used: 1_509_260 }), 4_490_740);
  assert.equal(allowanceLeft({ budget: 100, used: 300 }), 0);
  assert.equal(allowanceLeft({ budget: null, used: 50 }), null, 'a workspace\'s own key has no allowance');
  assert.equal(allowanceLeft({ budget: 6_000_000, used: null }), null);
  assert.equal(allowanceLeft(null), null);
});

test('the line, plain and against what is left', () => {
  const e = { low: 43_000, middle: 50_500, high: 68_000 };
  assert.deepEqual(estimateLine(e, null), { text: 'This reading will use about 43,000 to 68,000 tokens.', tone: 'plain' });
  assert.deepEqual(estimateLine(e, 4_490_740), { text: 'This reading will use about 43,000 to 68,000 tokens. About 4,490,000 are left of this month\'s allowance.', tone: 'plain' });
  const after = 'A reading that has started always finishes; once the allowance is used up, other AI work in this workspace stops until next month.';
  assert.deepEqual(estimateLine(e, 50_000), { text: `This reading will use about 43,000 to 68,000 tokens. About 50,000 are left of this month's allowance. It may use more than is left. ${after}`, tone: 'may' });
  assert.deepEqual(estimateLine(e, 20_300), { text: `This reading will use about 43,000 to 68,000 tokens. About 20,000 are left of this month's allowance. That is more than is left. ${after}`, tone: 'will' });
  assert.equal(estimateLine(e, 400).text, `This reading will use about 43,000 to 68,000 tokens. Less than 1,000 are left of this month's allowance. That is more than is left. ${after}`);
  assert.deepEqual(estimateLine(e, 0), { text: 'This reading will use about 43,000 to 68,000 tokens. None is left of this month\'s allowance, so the reading cannot start until next month.', tone: 'none' });
});
