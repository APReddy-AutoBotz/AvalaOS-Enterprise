// A company's branding for documents (overnight plan, round 2, item 9): checked before saving, read back over the
// defaults with anything invalid falling back, and a logo's size read from its header.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BrandingError, DEFAULT_BRANDING, documentSettingsFrom, imageSize, LIMITS, validateBranding } from './branding.ts';

const PNG_1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

test('branding is checked before saving: names trimmed, colour as six hex digits in capitals, a logo PNG or JPEG only', () => {
  assert.deepEqual(validateBranding({ ...DEFAULT_BRANDING, organisation: '  Made-up Ltd ', accent: '#00aaff' }), { ...DEFAULT_BRANDING, organisation: 'Made-up Ltd', accent: '00AAFF' });
  assert.throws(() => validateBranding({ ...DEFAULT_BRANDING, accent: 'blue' }), BrandingError);
  assert.throws(() => validateBranding({ ...DEFAULT_BRANDING, font: ' ' }), /Choose a font/);
  assert.throws(() => validateBranding({ ...DEFAULT_BRANDING, font: 'Arial"><script>' }), /Choose a font/);
  assert.throws(() => validateBranding({ ...DEFAULT_BRANDING, organisation: 'x'.repeat(LIMITS.organisation + 1) }), /under 120/);
  assert.throws(() => validateBranding({ ...DEFAULT_BRANDING, logo: 'data:image/svg+xml;base64,PHN2Zz4=' }), /PNG or JPEG/);
  assert.equal(validateBranding({ ...DEFAULT_BRANDING, logo: PNG_1x1 }).logo, PNG_1x1);
});

test('stored settings are read over the defaults; invalid branding falls back; layouts are kept', () => {
  assert.deepEqual(documentSettingsFrom(null), { branding: DEFAULT_BRANDING, layouts: {} });
  assert.deepEqual(documentSettingsFrom({ branding: { accent: 'nope' }, layouts: { pdd: { order: [] } } }), { branding: DEFAULT_BRANDING, layouts: { pdd: { order: [] } } });
  assert.equal(documentSettingsFrom({ branding: { organisation: 'Made-up Ltd' } }).branding.organisation, 'Made-up Ltd');
});

test('a logo\'s width and height from its header; anything else is not read', () => {
  assert.deepEqual(imageSize(PNG_1x1), { width: 1, height: 1, type: 'png' });
  assert.equal(imageSize('data:image/gif;base64,R0lGODlh'), null);
  assert.equal(imageSize('not an image'), null);
});
