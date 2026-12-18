// Excel sweep: dates and times. A number shown as a date, a time, a date and time or an elapsed time is read as Excel
// shows it, from the workbook's own date system; a percentage as Excel shows it (#527); a plain number as stored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../fixtures/excel/build.ts';
import { readBook } from './read.ts';

test('dates, times, an elapsed time, a percentage and a plain number', async () => {
  const { passages, lines } = await readBook(workbook([{ name: 'Log', rows: [
    ['Received', 'At', 'Logged', 'Took', 'Tolerance', 'Count'],
    [{ date: 46387, as: 'date' }, { date: 0.395833333, as: 'time' }, { date: 46387.5, as: 'datetime' }, { date: 1.25, as: 'elapsed' }, { percent: 0.02 }, 12],
  ] }]));
  // 46387 is 31 December 2026.
  assert.deepEqual(passages, [['Log!A1:F1', 'Received | At | Logged | Took | Tolerance | Count'], ['Log!A2:F2', '2026-12-31 | 09:30 | 2026-12-31 12:00 | 30:00 | 2% | 12']]);
  assert.deepEqual(lines, []);
});
