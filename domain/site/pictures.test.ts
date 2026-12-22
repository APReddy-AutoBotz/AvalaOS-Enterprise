import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NARROW, narrowFile, PICTURES, PICTURE_WIDTHS, SHOWN, picture, pictureFile, type PictureName } from './pictures.ts';

const root = new URL('../../', import.meta.url);
const read = (f: string) => fs.readFileSync(new URL(f.replace(/^\//, ''), root));
const file = (served: string) => read(`public${served}`);

/** A WebP file's width and height, from its header (lossy VP8, lossless VP8L, or extended VP8X). */
function webpSize(b: Buffer): { w: number; h: number } {
  assert.equal(b.toString('ascii', 0, 4), 'RIFF');
  assert.equal(b.toString('ascii', 8, 12), 'WEBP');
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
  if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) }; }
  if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  throw new Error(`not a WebP header: ${kind}`);
}

test('every picture is listed with its own width and height', () => {
  for (const [name, { w, h }] of Object.entries(PICTURES)) assert.deepEqual(webpSize(file(pictureFile(name as PictureName))), { w, h }, name);
  // And every picture in the folder that is not a copy is listed.
  const originals = fs.readdirSync(new URL('public/marketing/tour/', root)).filter(f => !/-(960|1280|narrow)\.webp$/.test(f)).map(f => f.replace(/\.webp$/, ''));
  assert.deepEqual(originals.sort(), Object.keys(PICTURES).sort());
});

test('each copy is there, at its width, with the picture\'s own shape', () => {
  for (const [name, { w, h }] of Object.entries(PICTURES)) {
    for (const x of PICTURE_WIDTHS) {
      if (x >= w) { assert.equal(fs.existsSync(new URL(`public${pictureFile(name as PictureName, x)}`, root)), false, `${name} has no copy at ${x}: it is not wider`); continue; }
      const got = webpSize(file(pictureFile(name as PictureName, x)));
      assert.equal(got.w, x, `${name} at ${x}`);
      assert.ok(Math.abs(got.h - h * x / w) <= 1, `${name} at ${x} keeps its shape`);
    }
  }
});

test('every picture of the tour has its phone crop, at the one size, and no other picture has one', () => {
  const page = read('journey/home/HomePage.tsx').toString();
  const tour = [...page.matchAll(/\{ src: '([a-z0-9-]+)', origin:/g)].map(m => m[1] as PictureName);
  assert.equal(tour.length, 10);
  for (const name of tour) assert.deepEqual(webpSize(file(narrowFile(name))), { w: NARROW.w, h: NARROW.h }, name);
  const crops = fs.readdirSync(new URL('public/marketing/tour/', root)).filter(f => f.endsWith('-narrow.webp')).map(f => f.replace('-narrow.webp', ''));
  assert.deepEqual(crops.sort(), [...tour].sort());
});

test('what an <img> gets: every size, smallest first, the original last, its own width and height, and how wide it shows', () => {
  assert.deepEqual(picture('assessment', 'hero'), {
    src: '/marketing/tour/assessment.webp',
    srcSet: '/marketing/tour/assessment-960.webp 960w, /marketing/tour/assessment-1280.webp 1280w, /marketing/tour/assessment.webp 2000w',
    sizes: SHOWN.hero, width: 2000, height: 1250,
  });
  assert.equal(picture('assessment-phone', 'hero').srcSet, '/marketing/tour/assessment-phone.webp 780w', 'no copy of a picture narrower than the copies');
});

test('the homepage uses only these pictures, each with its sizes, width and height', () => {
  const page = read('journey/home/HomePage.tsx').toString();
  assert.doesNotMatch(page, /src=\{?["'`]\/marketing\/tour/, 'no picture by its bare address');
  for (const img of page.match(/<img\b[^>]*>/g) ?? []) {
    assert.ok(/\{\.\.\.picture\(/.test(img) || (/width=\{\d+\}/.test(img) && /height=\{\d+\}/.test(img)), `an <img> without its size: ${img.slice(0, 80)}`);
  }
});
