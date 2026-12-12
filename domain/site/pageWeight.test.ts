// What each page downloads (domain/site/pageWeight.ts), on a made-up build: a page's weight is the site's entry and
// its own chunk with what they import and their style sheets; a heavy reader reached only by import() is loaded only
// when used, and one a page imports is named; the budget only reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUDGET_KB, closure, heavyStates, largestParts, packageOf, pageWeightReport, pageWeights, PAGES, type BuiltChunk } from './pageWeight.ts';

const chunk = (fileName: string, o: Partial<BuiltChunk> = {}): BuiltChunk => ({
  fileName, bytes: 1024, gzip: 512, facade: null, isEntry: false, imports: [], dynamicImports: [], css: [], modules: {}, ...o,
});

const build = (journeyImportsPdf = false) => [
  chunk('index.js', { isEntry: true, facade: 'index.tsx', imports: ['vendor-react.js'], dynamicImports: ['Home.js', 'Journey.js', 'Demo.js'], css: ['index.css'], bytes: 10240, gzip: 4096 }),
  chunk('vendor-react.js', { bytes: 190 * 1024, gzip: 60 * 1024, modules: { '/x/node_modules/react-dom/index.js': 190 * 1024 } }),
  chunk('Home.js', { facade: 'journey/home/HomePage.tsx', bytes: 30 * 1024, gzip: 10 * 1024, modules: { '/x/journey/home/HomePage.tsx': 30 * 1024 } }),
  chunk('Journey.js', { facade: 'journey/JourneyApp.tsx', imports: journeyImportsPdf ? ['pdf.js'] : [], dynamicImports: ['pdf.js', 'Bpmn.js'], bytes: 1400 * 1024, gzip: 420 * 1024,
    modules: { '/x/node_modules/pdfjs-dist/build/pdf.worker.min.mjs?url': 80, '/x/journey/process/DocumentsStage.tsx': 300 * 1024, '/x/domain/docs/pdd.ts': 200 * 1024, '/x/domain/docs/brd.ts': 100 * 1024, '/x/node_modules/@supabase/auth-js/x.js': 50 * 1024 } }),
  chunk('Demo.js', { facade: 'journey/demo/DemoApp.tsx', imports: ['Journey.js'], bytes: 2048, gzip: 1024 }),
  chunk('pdf.js', { facade: 'node_modules/pdfjs-dist/build/pdf.mjs', bytes: 427 * 1024, gzip: 127 * 1024, modules: { '/x/node_modules/pdfjs-dist/build/pdf.mjs': 427 * 1024 } }),
  chunk('Bpmn.js', { facade: 'journey/process/BpmnCanvas.tsx', css: ['Bpmn.css'], bytes: 577 * 1024, gzip: 166 * 1024, modules: { '/x/node_modules/bpmn-js/lib/Modeler.js': 400 * 1024, '/x/node_modules/diagram-js/lib/x.js': 177 * 1024 } }),
];
const assets = [{ fileName: 'index.css', bytes: 80 * 1024, gzip: 15 * 1024 }, { fileName: 'Bpmn.css', bytes: 118 * 1024, gzip: 51 * 1024 }];

test('a page needs the site\'s entry and its own chunk, with what they import and their style sheets', () => {
  const pages = pageWeights(build(), assets);
  assert.deepEqual(pages.map(p => p.name), ['Homepage', 'The demo', 'The product (sign-in and every screen after it)']);
  const home = pages[0];
  assert.deepEqual(home.files, ['index.js', 'vendor-react.js', 'Home.js', 'index.css']);
  assert.equal(home.gzip, 4096 + 60 * 1024 + 10 * 1024 + 15 * 1024);
  assert.equal(home.over, false);
  assert.deepEqual(home.packages, ['react-dom']);
  // The demo imports the product, so it needs it too.
  assert.ok(pages[1].files.includes('Journey.js'));
  assert.equal(pages[2].over, false);
});

test('a heavy reader reached only by import() is loaded only when used; one a page imports is named, with the page', () => {
  const ok = pageWeightReport(build(), assets);
  assert.deepEqual(ok.warnings, []);
  assert.ok(ok.lines.includes('  The PDF reader (pdf.js): 127.0 kB gzipped in 1 file(s); only when a PDF is added on Sources'));
  assert.ok(ok.lines.includes('  The map editor (bpmn-js): 166.0 kB gzipped in 1 file(s); only when a flow is edited on Flows'));
  const bad = pageWeightReport(build(true), assets);
  assert.deepEqual(bad.warnings.filter(w => w.startsWith('The PDF')), [
    'The PDF reader (pdf.js) is loaded with The demo, The product (sign-in and every screen after it), not only when a PDF is added on Sources.',
  ]);
  // The product's own chunk holds pdf.js's worker only as an address (`?url`): that is not the reader.
  assert.ok(!ok.lines.some(l => l.includes('LOADED WITH')));
  // A reader not in the build (the scan reader, #517 not taken) is not listed.
  assert.equal(heavyStates(build(), pageWeights(build(), assets)).some(h => h.name.startsWith('The scan reader')), false);
});

test('over the soft budget, the report says so and gives a warning; it never throws or fails', () => {
  const heavy = build().map(c => c.fileName === 'Home.js' ? { ...c, gzip: 200 * 1024 } : c);
  const r = pageWeightReport(heavy, assets);
  assert.match(r.lines.find(l => l.startsWith('  Homepage'))!, /: OVER; 4 files$/);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /^Homepage needs 279\.0 kB gzipped to open, over its soft budget of 130 kB/);
});

test('the largest parts of a chunk: a package, or a folder of ours two levels deep', () => {
  const j = build().find(c => c.fileName === 'Journey.js')!;
  assert.deepEqual(largestParts(j), [['domain/docs', 300 * 1024], ['journey/process', 300 * 1024], ['@supabase/auth-js', 50 * 1024], ['pdfjs-dist', 80]]);
  assert.equal(packageOf('/a/node_modules/@tiptap/core/dist/index.js'), '@tiptap/core');
  assert.equal(packageOf('/a/node_modules/docx/build/index.mjs'), 'docx');
  assert.equal(packageOf('/a/domain/docs/pdd.ts'), null);
});

test('closure follows imports once each, in order, and skips a file not in the build', () => {
  const m = new Map(build().map(c => [c.fileName, c]));
  assert.deepEqual(closure(m, ['Demo.js', 'missing.js']), ['Demo.js', 'Journey.js']);
});

test('every page has a budget', () => {
  for (const p of PAGES) assert.ok(BUDGET_KB[p.name] > 0, p.name);
});
