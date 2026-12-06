import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardAnnouncement } from './announce.ts';
import { GROUP_HEADING } from './card.ts';

test('the next card is announced with its place, its group and its question', () => {
  assert.equal(cardAnnouncement(3, 14, GROUP_HEADING.decides, 'Does SAP have an API that covers posting?'),
    'Question 3 of 14 · Changes the recommendation: Does SAP have an API that covers posting?');
});
