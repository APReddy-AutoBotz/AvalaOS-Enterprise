// Every place my screens send a person's words or voice to the AI is listed, and each says so up front when the
// workspace keeps them from it (night of 11 to 12 December 2026, block 1). A screen that gains a microphone or a
// call reading a person's words fails here until it is listed and given its line.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KEPT_LINES, KEPT_OFFERS } from './keptOffers.ts';

const root = new URL('../../', import.meta.url);
const read = (rel: string) => fs.readFileSync(new URL(rel, root), 'utf8');
const count = (text: string, marker: string) => text.split(marker).length - 1;
const MARKERS = ['runAiTask(', 'noticeSaid(', 'startExtraction(', 'callAi(', 'voiceProps('];

/**
 * Files in journey/process that send to the AI but are not mine tonight, or send no person's words, each with why.
 * The call screens are the third chat's (their own block 1 covers them).
 */
const NOT_MINE: Record<string, string> = {
  'journey/process/CallPage.tsx': 'the call screens (third chat)',
  'journey/process/CallPanel.tsx': 'the call screens (third chat)',
  'journey/process/callNotes.ts': 'the call screens (third chat)',
  'journey/process/AskPanel.tsx': 'Ask Avala\'s Ask tab: a question typed there is sent by design; its passages leave a person\'s own sources out (#383)',
  'journey/process/sourceLook.ts': 'the look in the sources: documents only, a person\'s own sources left out (#383)',
  'journey/process/AssessmentStage.tsx': 'step and profile facts: documents only (#383)',
  'journey/process/DocumentsStage.tsx': 'drafting a section: the record\'s facts, not a person\'s words',
  'journey/process/SourcesStage.tsx': 'a reading of ticked sources: a person\'s own sources unticked (#383)',
  'journey/process/voice.ts': 'the microphone\'s own rule, shared with the call screens',
};

test('every file of journey/process that sends to the AI is listed, here or as not a place for a person\'s words', () => {
  const found: Record<string, Record<string, number>> = {};
  for (const name of fs.readdirSync(new URL('journey/process/', root))) {
    if (!/\.tsx?$/.test(name) || /\.test\./.test(name) || name === 'keptOn.tsx') continue;
    const rel = `journey/process/${name}`;
    const text = read(rel);
    const calls = Object.fromEntries(MARKERS.map(m => [m, count(text, m)]).filter(([, n]) => (n as number) > 0));
    if (Object.keys(calls).length) found[rel] = calls as Record<string, number>;
  }
  for (const rel of Object.keys(found)) assert.ok(rel in KEPT_OFFERS || rel in NOT_MINE, `${rel} sends to the AI and is not listed: add it to KEPT_OFFERS with its line`);
  for (const [rel, offer] of Object.entries(KEPT_OFFERS)) assert.deepEqual(found[rel], offer.calls, `${rel}: the calls listed are not the calls it makes`);
});

test('each listed screen reads the setting and shows the line for each of its places', () => {
  for (const [rel, offer] of Object.entries(KEPT_OFFERS)) {
    const text = read(rel);
    assert.match(text, /useKeptOn\(|KeptOnContext/, `${rel} does not read the setting`);
    for (const place of offer.places) {
      if (place === 'noticing') { assert.match(text, /if \(keptOn \|\|/, `${rel}: noticing is not stopped`); continue; }
      if (place === 'several' && rel !== 'journey/process/GapsAssistant.tsx') continue; // shown where the tab is
      if (place === 'voice') { assert.match(text, /keptVoiceProps\(|KEPT_LINES\.voice/, `${rel}: the microphone stays`); continue; }
      assert.ok(text.includes(`KEPT_LINES.${place}`), `${rel}: no line for ${place}`);
    }
  }
});

test('every line says why and what still works, in plain words, with no promise beyond its own screen', () => {
  for (const [key, line] of Object.entries(KEPT_LINES)) {
    assert.match(line, /^(This workspace does not let the AI|Your words are kept)/, key);
    assert.doesNotMatch(line, /organisation|never|always|anything/i, key);
    assert.ok(line.length < 260, key);
  }
});
