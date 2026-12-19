// A map as a picture to download (the overnight plan of 13 December 2026, third chat, block 3): the picture on Flows
// whole and untouched under its title band; a PNG scale that reaches a slide's width and stays inside the canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { bigModel } from '../docs/bigModel.ts';
import { flowPicture } from './svg.ts';
import { CANVAS_LIMITS, pictureFileName, pngScale, SLIDE_PIXELS, TITLE_BAND, titledPicture, titleLine } from './picture.ts';

const gold: ProcessModel = JSON.parse(fs.readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));

test('the picture on Flows, whole and untouched, under its title', () => {
  for (const shape of ['swimlanes', 'simple'] as const) {
    const p = flowPicture(gold, { shape, title: `As-Is map of ${gold.meta.name}` });
    const t = titledPicture(p, `As-Is map of ${gold.meta.name}`);
    assert.equal(t.width, p.width);
    assert.equal(t.height, p.height + TITLE_BAND);
    // The map's own drawing is inside, every character of it, placed below the band.
    assert.ok(t.svg.includes(p.svg.replace(/^<svg\b/, `<svg x="0" y="${TITLE_BAND}"`)));
    assert.match(t.svg, new RegExp(`<title>As-Is map of ${gold.meta.name.replace(/[()]/g, '\\$&')}</title>`));
    assert.ok(t.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"') && t.svg.endsWith('</svg></svg>'));
  }
  assert.equal(titleLine('Made-up short title', 600), 'Made-up short title');
  assert.ok(titleLine('A made-up title '.repeat(20), 300).endsWith('…'));
  assert.ok(titledPicture({ svg: '<svg/>', width: 100, height: 50 }, 'A & B <c>').svg.includes('A &amp; B &lt;c&gt;'));
});

test('the PNG reaches a slide\'s width, at least twice the picture, and stays inside the canvas', () => {
  const small = pngScale(600, 900);
  assert.equal(Math.round(900 * small), SLIDE_PIXELS);
  assert.equal(pngScale(2000, 1000), 2);
  // The big made-up process (150 steps), down the page: drawn whole, inside the canvas's side and area.
  const big = titledPicture(flowPicture(bigModel(), { shape: 'swimlanes' }), 'As-Is map of the big made-up process');
  const k = pngScale(big.width, big.height);
  assert.ok(big.height * k <= CANVAS_LIMITS.side + 1 && big.width * k <= CANVAS_LIMITS.side + 1, `${big.width}x${big.height} at ${k}`);
  assert.ok(big.width * big.height * k * k <= CANVAS_LIMITS.area + 1);
});

test('the file\'s name', () => {
  assert.equal(pictureFileName('Vendor invoice processing', 'As-Is map', 'png'), 'Vendor invoice processing - As-Is map.png');
  assert.equal(pictureFileName('A/B: made up?', 'To-Be map', 'svg'), 'A B made up - To-Be map.svg');
});
