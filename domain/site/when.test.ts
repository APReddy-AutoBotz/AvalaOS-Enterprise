// A moment in the product's own form with its time zone (review chat, 11 December 2026: Settings → AI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whenWithZone, zoneWords } from './when.ts';

test('the product\'s date, the 24-hour clock and the zone as its distance from UTC', () => {
  assert.equal(whenWithZone('2026-12-11T08:24:00Z', 'Asia/Kolkata'), '11 December 2026 at 13:54 (UTC+5:30)');
  assert.equal(whenWithZone('2026-12-09T13:50:00Z', 'Asia/Kolkata'), '9 December 2026 at 19:20 (UTC+5:30)');
  assert.equal(whenWithZone('2026-12-11T08:24:00Z', 'UTC'), '11 December 2026 at 08:24 (UTC)');
  assert.equal(whenWithZone('2026-12-11T00:05:00Z', 'Europe/London'), '11 December 2026 at 00:05 (UTC)');
  assert.equal(whenWithZone('2026-07-11T00:05:00Z', 'Europe/London'), '11 July 2026 at 01:05 (UTC+1)');
  assert.equal(whenWithZone('2026-12-11T03:30:00Z', 'America/New_York'), '10 December 2026 at 22:30 (UTC-5)');
});

test('never the browser\'s own form: no AM or PM, no abbreviated month, a clock of 00 to 23', () => {
  const s = whenWithZone('2026-12-11T13:05:00Z', 'UTC');
  assert.equal(s, '11 December 2026 at 13:05 (UTC)');
  assert.doesNotMatch(whenWithZone('2026-12-11T00:30:00Z', 'UTC'), /AM|PM|24:|Dec /);
  assert.match(whenWithZone('2026-12-11T00:30:00Z', 'UTC'), / at 00:30 /);
});

test('no date, or one that cannot be read, gives nothing', () => {
  assert.equal(whenWithZone(null), '');
  assert.equal(whenWithZone(''), '');
  assert.equal(whenWithZone('not a date'), '');
});

test('the zone alone', () => {
  assert.equal(zoneWords(new Date('2026-12-11T00:00:00Z'), 'Asia/Kathmandu'), 'UTC+5:45');
  assert.equal(zoneWords(new Date('2026-12-11T00:00:00Z'), 'UTC'), 'UTC');
});
