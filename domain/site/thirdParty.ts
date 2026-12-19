// Third-party notices and the licence check (13 December 2026).
//
// What is listed: every package the site's build can reach from package.json's dependencies, as
// package-lock.json resolves them, with its version and licence. The server functions use no outside package
// (thirdParty.test.ts walks their imports and fails on the first one). The list is written to
// THIRD-PARTY-NOTICES.md by scripts/third-party-notices.ts; the test fails when the file is not what the lock
// file gives, and names any licence not on LICENCES_ALLOWED.
//
// Pure: it reads nothing itself, so the test can hand it a made-up lock file.

export type LockEntry = {
  version?: string;
  license?: string;
  dev?: boolean;
  optional?: boolean;
  os?: string[];
  cpu?: string[];
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};
export type Lock = { packages: Record<string, LockEntry> };

export type Shipped = {
  name: string;
  version: string;
  licence: string;
  /** The packages of package.json's dependencies it comes with, itself included when it is one. */
  comesWith: string[];
  /** A native build for one kind of machine, never part of a web page (pdf.js's canvas under Node). */
  oneMachine: boolean;
  /** Type descriptions for TypeScript only: no code, so nothing of it reaches a browser. */
  typesOnly: boolean;
};

/** Packages of type descriptions only, besides the @types/ ones. */
const TYPES_ONLY = new Set(['undici-types']);
export const isTypesOnly = (name: string) => name.startsWith('@types/') || TYPES_ONLY.has(name);

/** The licences the check allows, as a proposal for the owner. Each only asks that its notice is kept. */
export const LICENCES_ALLOWED: Record<string, string> = {
  'MIT': 'Keep the copyright and licence notice.',
  'ISC': 'Keep the copyright and licence notice.',
  '0BSD': 'Nothing asked.',
  'BSD-2-Clause': 'Keep the copyright and licence notice.',
  'BSD-3-Clause': 'Keep the copyright and licence notice; do not use the authors\' names to promote the product.',
  'Apache-2.0': 'Keep the licence and any NOTICE file; say if a file was changed.',
  'OFL-1.1': 'Fonts only: keep the licence with the fonts; the fonts are not sold on their own.',
};

/**
 * Licences whose whole text goes with the code, and where it is kept in this repository (18 December 2026). The
 * Apache License 2.0 asks that whoever receives the work gets a copy of it (section 4(a)); the file is the text as
 * the Apache Software Foundation publishes it, byte for byte the file #517 keeps at the same path, whose terms are
 * word for word those pdfjs-dist and htm publish.
 */
export const LICENCE_TEXTS: Record<string, string> = {
  'Apache-2.0': 'LICENSES/Apache-2.0.txt',
};

/**
 * Each Apache 2.0 package the site ships, with its copyright as the package states it and whether it has a NOTICE
 * file (the licence asks that one be kept). The test fails on an Apache 2.0 package not here, so its copyright and
 * NOTICE are read before it is taken.
 */
export const APACHE_PACKAGES: Record<string, { copyright: string; notice: boolean }> = {
  'htm': { copyright: 'Copyright 2018 Google Inc. (its LICENSE file)', notice: false },
  'pdfjs-dist': { copyright: 'Copyright 2024 Mozilla Foundation (the header of its files)', notice: false },
};

/** Packages whose licence is not a standard name, each allowed by name with what its licence asks. */
export const LICENCES_BY_PACKAGE: Record<string, { licence: string; asks: string }> = {
  'bpmn-js': {
    licence: 'bpmn.io License',
    asks: 'MIT terms, and the bpmn.io logo the map editor draws on each map stays fully visible, unchanged and not covered by anything (tests/e2e/bpmn-logo.spec.ts).',
  },
};

/** #517 (scanned pages read on the device), kept open: the packages it adds if the owner takes it, from its own
 * package-lock.json at 9ebd886. Removed from here when it is merged, as its packages are then in the list itself. */
export const IF_TAKEN_517: { name: string; version: string; licence: string; note?: string }[] = [
  { name: 'tesseract.js', version: '7.0.0', licence: 'Apache-2.0' },
  { name: 'tesseract.js-core', version: '7.0.0', licence: 'Apache-2.0' },
  { name: '@tesseract.js-data/eng', version: '1.0.0', licence: 'MIT', note: 'The English data itself is the Tesseract project\'s trained data; its own licence to be read in the package before it is taken.' },
  { name: 'bmp-js', version: '0.1.0', licence: 'MIT' },
  { name: 'idb-keyval', version: '6.3.0', licence: 'Apache-2.0' },
  { name: 'is-url', version: '1.2.4', licence: 'MIT' },
  { name: 'node-fetch', version: '2.7.0', licence: 'MIT' },
  { name: 'opencollective-postinstall', version: '2.0.3', licence: 'MIT' },
  { name: 'regenerator-runtime', version: '0.13.11', licence: 'MIT' },
  { name: 'tr46', version: '0.0.3', licence: 'MIT' },
  { name: 'wasm-feature-detect', version: '1.10.1', licence: 'Apache-2.0' },
  { name: 'webidl-conversions', version: '3.0.1', licence: 'BSD-2-Clause' },
  { name: 'whatwg-url', version: '5.0.0', licence: 'MIT' },
  { name: 'zlibjs', version: '0.3.1', licence: 'MIT' },
];

const nameOf = (path: string) => path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);

/** Where Node finds `dep` from the package installed at `from`: its own node_modules first, then each folder up. */
function resolve(lock: Lock, from: string, dep: string): string | null {
  let at = from;
  for (;;) {
    const path = at ? `${at}/node_modules/${dep}` : `node_modules/${dep}`;
    if (lock.packages[path]) return path;
    if (!at) return null;
    const i = at.lastIndexOf('/node_modules/');
    at = i < 0 ? '' : at.slice(0, i);
  }
}

/** Every package reachable from the root's dependencies (not devDependencies), with where it comes from. */
export function shippedPackages(lock: Lock): Shipped[] {
  const root = lock.packages[''] ?? {};
  const found = new Map<string, Shipped>();
  for (const top of Object.keys(root.dependencies ?? {}).sort()) {
    const start = resolve(lock, '', top);
    if (!start) continue;
    const stack = [start];
    const seen = new Set<string>();
    while (stack.length) {
      const path = stack.pop()!;
      if (seen.has(path)) continue;
      seen.add(path);
      const e = lock.packages[path];
      const key = `${nameOf(path)}@${e.version ?? ''}`;
      const s = found.get(key) ?? {
        name: nameOf(path), version: e.version ?? '', licence: e.license ?? '', comesWith: [],
        oneMachine: Boolean(e.os?.length || e.cpu?.length), typesOnly: isTypesOnly(nameOf(path)),
      };
      if (!s.comesWith.includes(top)) s.comesWith.push(top);
      found.set(key, s);
      for (const dep of Object.keys({ ...e.dependencies, ...e.optionalDependencies, ...e.peerDependencies })) {
        const next = resolve(lock, path, dep);
        if (next) stack.push(next);
      }
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/** Whether a package's licence is allowed: a name on LICENCES_ALLOWED, or the package named in LICENCES_BY_PACKAGE. */
export const licenceAllowed = (p: { name: string; licence: string }) =>
  Object.hasOwn(LICENCES_ALLOWED, p.licence) || Object.hasOwn(LICENCES_BY_PACKAGE, p.name);

/** One plain line per package whose licence is not allowed; none when all are. */
export function licenceProblems(list: { name: string; version: string; licence: string }[]): string[] {
  return list.filter(p => !licenceAllowed(p))
    .map(p => `${p.name} ${p.version}: its licence, ${p.licence ? `"${p.licence}"` : 'not stated'}, is not on the list allowed (domain/site/thirdParty.ts). Read it, then add it to the list or leave the package out.`);
}

const shownLicence = (p: { name: string; licence: string }) => LICENCES_BY_PACKAGE[p.name]?.licence ?? (p.licence || 'not stated');
const cell = (s: string) => s.replace(/\|/g, '\\|');

/** The Apache 2.0 packages shipped, with their copyright and NOTICE, and where the licence's text is; none: nothing. */
function apacheSection(list: Shipped[]): string[] {
  const apache = list.filter(p => p.licence === 'Apache-2.0');
  if (!apache.length) return [];
  const notices = apache.filter(p => APACHE_PACKAGES[p.name]?.notice);
  return [
    '## The packages under the Apache License 2.0',
    '',
    `Each is used under the Apache License, Version 2.0. Its whole text: [${LICENCE_TEXTS['Apache-2.0']}](${LICENCE_TEXTS['Apache-2.0']}). ${
      notices.length ? `A NOTICE file comes with ${notices.map(p => p.name).join(', ')}, and is kept with it.` : (apache.length === 1 ? 'It has no NOTICE file.' : 'None has a NOTICE file.')
    } No file of ${apache.length === 1 ? 'it' : 'theirs'} is changed: the build only bundles and minifies ${apache.length === 1 ? 'it' : 'them'} as published.`,
    '',
    '| Package | Version | Copyright |',
    '| --- | --- | --- |',
    ...apache.map(p => `| ${cell(p.name)} | ${p.version} | ${cell(APACHE_PACKAGES[p.name]?.copyright ?? 'not read yet')} |`),
    '',
  ];
}

/** THIRD-PARTY-NOTICES.md, as the lock file gives it. */
export function noticesMarkdown(list: Shipped[]): string {
  const counts = new Map<string, number>();
  for (const p of list) counts.set(shownLicence(p), (counts.get(shownLicence(p)) ?? 0) + 1);
  const lines = [
    '# Third-party notices',
    '',
    'Avala OS is built with the open-source packages below. Each is the work of its authors and is used under its own licence.',
    '',
    '<!-- Written by scripts/third-party-notices.ts from package-lock.json. Do not edit by hand: run',
    '     `node scripts/third-party-notices.ts` after a package changes. domain/site/thirdParty.test.ts fails while',
    '     this file is not what the lock file gives, and names any licence not on the list allowed. -->',
    '',
    '**What is listed:** every package the site\'s build can reach from `package.json`\'s dependencies, as `package-lock.json` resolves them. The tools used only to build and test the site are not listed, as none of their code is sent to a browser.',
    '',
    '**The server functions** use no outside package: they are built from this repository\'s own files only, and the test above fails on the first outside import.',
    '',
    `**${list.length} packages**, by licence: ${[...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([l, n]) => `${l} ${n}`).join(', ')}.`,
    '',
    '| Package | Version | Licence | Comes with | Note |',
    '| --- | --- | --- | --- | --- |',
    ...list.map(p => `| ${cell(p.name)} | ${p.version} | ${cell(shownLicence(p))} | ${p.comesWith.includes(p.name) ? 'itself' : p.comesWith.map(cell).join(', ')} | ${[
      p.oneMachine ? 'A native build for one kind of machine, used by pdf.js under Node only; never part of a web page.' : '',
      p.typesOnly ? 'Type descriptions only: no code, never part of a web page.' : '',
      LICENCES_BY_PACKAGE[p.name]?.asks ?? '',
    ].filter(Boolean).join(' ')} |`),
    '',
    '## The licences allowed',
    '',
    'A proposal for the owner. The check names any package whose licence is not one of these.',
    '',
    '| Licence | What it asks |',
    '| --- | --- |',
    ...Object.entries(LICENCES_ALLOWED).map(([l, asks]) => `| ${l} | ${cell(asks)}${LICENCE_TEXTS[l] ? ` The whole text: [${LICENCE_TEXTS[l]}](${LICENCE_TEXTS[l]}).` : ''} |`),
    ...Object.entries(LICENCES_BY_PACKAGE).map(([name, v]) => `| ${v.licence} (${name} only) | ${cell(v.asks)} |`),
    '',
    ...apacheSection(list),
    '## If the owner takes #517 (scanned pages read on the device)',
    '',
    'Not part of the site today. These would join the list above, each on the list allowed:',
    '',
    '| Package | Version | Licence | Note |',
    '| --- | --- | --- | --- |',
    ...IF_TAKEN_517.map(p => `| ${cell(p.name)} | ${p.version} | ${p.licence} | ${cell(p.note ?? '')} |`),
    '',
  ];
  return lines.join('\n');
}
