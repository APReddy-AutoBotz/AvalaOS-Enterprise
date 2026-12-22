// What each page downloads (13 December 2026): the weight of the code a page needs to open, read from the build,
// whether the heavy readers stay out of it until they are used, and a soft budget that reports and never blocks.
// The build prints it (`pageWeightReport`, called by vite.config.ts); tests/e2e/page-weight.spec.ts measures what a
// browser actually fetches on each screen.
//
// Pure: vite.config.ts hands it the build's chunks with their sizes already counted.

export type BuiltChunk = {
  fileName: string;
  bytes: number;
  gzip: number;
  /** The module the chunk stands for, when it is an entry or is loaded on its own (`import()`). */
  facade: string | null;
  isEntry: boolean;
  /** Chunks it loads before it runs. */
  imports: string[];
  /** Chunks it may load later, when asked (`import()`). */
  dynamicImports: string[];
  /** Style sheets it needs before it shows. */
  css: string[];
  /** Each module in it with the bytes it adds. */
  modules: Record<string, number>;
};
export type BuiltAsset = { fileName: string; bytes: number; gzip: number };

/** The pages of the site: each is loaded by index.tsx from the address, as its own chunk. */
export const PAGES: { name: string; module: string }[] = [
  { name: 'Homepage', module: 'journey/home/HomePage.tsx' },
  { name: 'Trust pages (privacy, terms, security)', module: 'journey/home/TrustPage.tsx' },
  { name: 'Unsubscribe', module: 'journey/home/UnsubscribePage.tsx' },
  { name: 'The demo', module: 'journey/demo/DemoApp.tsx' },
  { name: 'The product (sign-in and every screen after it)', module: 'journey/JourneyApp.tsx' },
];

/** The heavy readers and editors: each must be loaded only when a person uses it, never with a page. */
export const HEAVY: { name: string; packages: string[]; usedWhen: string }[] = [
  { name: 'The PDF reader (pdf.js)', packages: ['pdfjs-dist'], usedWhen: 'a PDF is added on Sources' },
  { name: 'The Word export (docx)', packages: ['docx'], usedWhen: 'a Word file is downloaded' },
  { name: 'The map editor (bpmn-js)', packages: ['bpmn-js', 'diagram-js', 'bpmn-moddle'], usedWhen: 'a flow is edited on Flows' },
  { name: 'The section editor (Tiptap)', packages: ['@tiptap/core', 'prosemirror-view'], usedWhen: 'a document section is edited' },
  { name: 'Error reporting (Sentry)', packages: ['@sentry/core'], usedWhen: 'the build has a Sentry address, and the page has an error or a policy breach to send' },
  { name: 'The scan reader (tesseract.js, #517, if taken)', packages: ['tesseract.js'], usedWhen: 'a scanned page is read' },
];

/** The soft budget: gzip kilobytes of code and styles a page needs to open, set on 13 December 2026 about 15% above
 * what each needed then (homepage 107, trust pages 92, the demo 331, the product 330; the product needed 541 before
 * its pages were split). Over it, the build says so as a warning; it never fails. */
export const BUDGET_KB: Record<string, number> = {
  'Homepage': 125,
  'Trust pages (privacy, terms, security)': 105,
  'Unsubscribe': 105,
  'The demo': 380,
  'The product (sign-in and every screen after it)': 380,
};

export const packageOf = (id: string) => id.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1] ?? null;

/** The chunks a chunk needs before it runs: itself and every chunk it imports, and theirs, in a stable order. */
export function closure(chunks: Map<string, BuiltChunk>, start: string[]): string[] {
  const seen: string[] = [];
  const stack = [...start].reverse();
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.includes(f) || !chunks.has(f)) continue;
    seen.push(f);
    for (const i of [...chunks.get(f)!.imports].reverse()) stack.push(i);
  }
  return seen;
}

export type PageWeight = { name: string; files: string[]; bytes: number; gzip: number; budgetKb: number; over: boolean; packages: string[] };

/** For each page: what it needs to open (the site's entry and the page's own chunk, each with what it imports, and
 * their style sheets), in bytes and gzip bytes. Fonts and pictures are left out: they load when a page draws them. */
export function pageWeights(chunkList: BuiltChunk[], assets: BuiltAsset[]): PageWeight[] {
  const chunks = new Map(chunkList.map(c => [c.fileName, c]));
  const asset = new Map(assets.map(a => [a.fileName, a]));
  const entry = chunkList.filter(c => c.isEntry).map(c => c.fileName);
  return PAGES.flatMap(p => {
    const own = chunkList.find(c => c.facade?.endsWith(p.module));
    if (!own) return [];
    const js = closure(chunks, [...entry, own.fileName]);
    const css = [...new Set(js.flatMap(f => chunks.get(f)!.css))];
    const bytes = js.reduce((n, f) => n + chunks.get(f)!.bytes, 0) + css.reduce((n, f) => n + (asset.get(f)?.bytes ?? 0), 0);
    const gzip = js.reduce((n, f) => n + chunks.get(f)!.gzip, 0) + css.reduce((n, f) => n + (asset.get(f)?.gzip ?? 0), 0);
    const packages = [...new Set(js.flatMap(f => Object.keys(chunks.get(f)!.modules).map(packageOf).filter((x): x is string => Boolean(x))))].sort();
    const budgetKb = BUDGET_KB[p.name] ?? Infinity;
    return [{ name: p.name, files: [...js, ...css], bytes, gzip, budgetKb, over: gzip / 1024 > budgetKb, packages }];
  });
}

export type HeavyState = { name: string; usedWhen: string; chunks: string[]; gzip: number; inPage: string[] };

/** For each heavy reader: the chunks it is built into, their weight, and the pages that would load it on opening
 * (none, when it is loaded only when used). A reader not in the build (#517 not taken) is left out. */
export function heavyStates(chunkList: BuiltChunk[], pages: PageWeight[]): HeavyState[] {
  return HEAVY.flatMap(h => {
    // A module asked for as an address only (`…?url`, pdf.js's worker) carries the address, not the reader.
    const mine = chunkList.filter(c => Object.keys(c.modules).some(id => !id.includes('?') && h.packages.includes(packageOf(id) ?? '')));
    if (!mine.length) return [];
    const files = mine.map(c => c.fileName);
    return [{
      name: h.name, usedWhen: h.usedWhen, chunks: files, gzip: mine.reduce((n, c) => n + c.gzip, 0),
      inPage: pages.filter(p => p.files.some(f => files.includes(f))).map(p => p.name),
    }];
  });
}

/** The largest parts of a chunk by the bytes their modules add: a package, or a folder of ours two levels deep. */
export function largestParts(chunk: BuiltChunk, top = 20): [string, number][] {
  const parts = new Map<string, number>();
  for (const [id, n] of Object.entries(chunk.modules)) {
    const pkg = packageOf(id);
    const rel = id.replace(/^.*?\/(journey|domain|services)\//, '$1/');
    const key = pkg ?? (rel.match(/^(journey|domain|services)\/[^/]+/)?.[0] ?? rel.split('/').slice(-2).join('/'));
    parts.set(key, (parts.get(key) ?? 0) + n);
  }
  return [...parts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, top);
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} kB`;

/** The report the build prints: one line a page, the heavy readers, the largest chunks' parts, and the budget. */
export function pageWeightReport(chunkList: BuiltChunk[], assets: BuiltAsset[]): { lines: string[]; warnings: string[] } {
  const pages = pageWeights(chunkList, assets);
  const heavy = heavyStates(chunkList, pages);
  const lines = ['What each page downloads to open (code and styles; fonts and pictures load as drawn):'];
  const sizeOf = new Map<string, number>([...chunkList.map(c => [c.fileName, c.gzip] as const), ...assets.map(a => [a.fileName, a.gzip] as const)]);
  for (const p of pages) {
    lines.push(`  ${p.name}: ${kb(p.gzip)} gzipped (${kb(p.bytes)}), budget ${p.budgetKb} kB${p.over ? ': OVER' : ''}; ${p.files.length} files`);
    // For a page past 200 kB, its files, largest first, so the next cut is easy to find.
    if (p.gzip > 200 * 1024) lines.push(`    ${[...p.files].sort((a, b) => (sizeOf.get(b) ?? 0) - (sizeOf.get(a) ?? 0)).map(f => `${f.replace(/^assets\//, '')} ${kb(sizeOf.get(f) ?? 0)}`).join(', ')}`);
  }
  lines.push('The heavy readers, loaded only when used:');
  for (const h of heavy) lines.push(`  ${h.name}: ${kb(h.gzip)} gzipped in ${h.chunks.length} file(s); ${h.inPage.length ? `LOADED WITH ${h.inPage.join(', ')}` : `only when ${h.usedWhen}`}`);
  const big = [...chunkList].sort((a, b) => b.bytes - a.bytes).filter(c => c.bytes > 200 * 1024);
  for (const c of big) {
    lines.push(`The largest parts of ${c.fileName} (${kb(c.gzip)} gzipped):`);
    for (const [part, n] of largestParts(c)) lines.push(`  ${part}: ${kb(n)}`);
  }
  const warnings = [
    ...pages.filter(p => p.over).map(p => `${p.name} needs ${kb(p.gzip)} gzipped to open, over its soft budget of ${p.budgetKb} kB (domain/site/pageWeight.ts).`),
    ...heavy.filter(h => h.inPage.length).map(h => `${h.name} is loaded with ${h.inPage.join(', ')}, not only when ${h.usedWhen}.`),
  ];
  return { lines, warnings };
}
