import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASSETS_CACHE, assetsCacheBlock, cachingProblems, headerRules, isFingerprinted } from './caching.ts';
import { cspHeadersFile } from './csp.ts';

// The built _headers as vite.config.ts writes it: the policy for every page, then the year's caching for /assets/.
const built = `${cspHeadersFile("default-src 'self'")}\n${assetsCacheBlock}`;

test('the built _headers caches /assets/ for a year, immutable, and leaves the page to be asked again', () => {
  const rules = headerRules(built);
  assert.deepEqual(rules.map(r => r.path), ['/*', '/assets/*']);
  assert.equal(rules[1].headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(rules[0].headers['cache-control'], undefined, 'the page itself keeps Netlify\'s own rule');
  assert.deepEqual(cachingProblems(built, ['index-CmE05PSX.js', 'BpmnCanvas-CF1x61c8.css', 'bpmn-Cyvp-fAH.eot', 'pdf.worker.min-CHFwMXne.mjs']), []);
});

test('Vite\'s fingerprinted names pass; a name with no fingerprint does not', () => {
  for (const n of ['AskPanel-CmE05PSX.js', 'bpmn-Cyvp-fAH.eot', 'pdf.worker.min-CHFwMXne.mjs', 'tesseract_core-a_b-C1d2.wasm']) assert.ok(isFingerprinted(n), n);
  for (const n of ['logo.svg', 'index.js', 'site-abc.js', 'fonts/inter.woff2']) assert.equal(isFingerprinted(n), false, n);
});

test('each fault is named: no rule, the wrong value, a long cache on the page, a file with no fingerprint', () => {
  assert.match(cachingProblems(cspHeadersFile("default-src 'self'"), ['a-12345678.js']).join('\n'), /0 rules for \/assets\/\*/);
  assert.match(cachingProblems(built.replace(ASSETS_CACHE, 'max-age=60'), ['a-12345678.js']).join('\n'), /not "public, max-age=31536000, immutable"/);
  assert.match(cachingProblems(`${built}/*\n  Cache-Control: ${ASSETS_CACHE}\n`, ['a-12345678.js']).join('\n'), /\/\* is cached long/);
  assert.match(cachingProblems(built, ['a-12345678.js', 'logo.svg']).join('\n'), /assets\/logo\.svg has no fingerprint/);
  assert.match(cachingProblems(built, []).join('\n'), /no built files under assets/);
});
