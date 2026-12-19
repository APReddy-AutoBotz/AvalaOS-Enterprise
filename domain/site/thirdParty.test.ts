// Third-party notices and the licence check (domain/site/thirdParty.ts): the file in the repository is what the lock
// file gives, every licence is on the list allowed, the server functions use no outside package, and #517's
// packages (scanned pages) are in the list, each allowed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  APACHE_PACKAGES, isTypesOnly, LICENCE_TEXTS, LICENCES_ALLOWED, NOTES_BY_PACKAGE, LICENCES_BY_PACKAGE, licenceProblems, noticesMarkdown, shippedPackages, type Lock,
} from './thirdParty.ts';

const root = new URL('../../', import.meta.url);
const read = (f: string) => fs.readFileSync(new URL(f, root), 'utf8');
const lock: Lock = JSON.parse(read('package-lock.json'));

test('THIRD-PARTY-NOTICES.md is what package-lock.json gives (run `node scripts/third-party-notices.ts` when it is not)', () => {
  assert.equal(read('THIRD-PARTY-NOTICES.md'), noticesMarkdown(shippedPackages(lock)));
});

test('every package the site ships has a licence on the list allowed', () => {
  assert.deepEqual(licenceProblems(shippedPackages(lock)), []);
});

test('#517\'s packages (scanned pages read on the device) are in the list, each on the list allowed', () => {
  const shipped = new Map(shippedPackages(lock).map(p => [p.name, p]));
  for (const name of ['tesseract.js', 'tesseract.js-core', '@tesseract.js-data/eng']) assert.ok(shipped.has(name), name);
  assert.deepEqual(licenceProblems([...shipped.values()].filter(p => /tesseract/.test(p.name))), []);
});

test('the list follows package.json\'s dependencies and leaves out what only builds and tests the site', () => {
  const list = shippedPackages(lock);
  const names = new Set(list.map(p => p.name));
  const pkg = JSON.parse(read('package.json'));
  for (const dep of Object.keys(pkg.dependencies)) assert.ok(names.has(dep), dep);
  // A package of type descriptions may be reached from a shipped one too (supabase-js names @types/node); it holds
  // no code. Anything else only for building and testing is not listed.
  for (const dev of Object.keys(pkg.devDependencies)) assert.ok(!names.has(dev) || isTypesOnly(dev), `${dev} is only for building and testing`);
  for (const p of list) assert.ok(p.version && p.comesWith.length, p.name);
});

test('the server functions use no outside package', () => {
  const dir = path.join(root.pathname, 'supabase/functions');
  const fns = fs.readdirSync(dir).filter(d => fs.existsSync(path.join(dir, d, 'index.ts')));
  assert.ok(fns.length >= 5);
  const re = /(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  const outside: string[] = [];
  for (const f of fns) {
    const seen = new Set<string>();
    const stack = [path.join(dir, f, 'index.ts')];
    while (stack.length) {
      const file = stack.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const m of fs.readFileSync(file, 'utf8').matchAll(re)) {
        const spec = m[1] ?? m[2];
        if (!spec.startsWith('.')) { outside.push(`${f}: ${spec} in ${path.relative(root.pathname, file)}`); continue; }
        const base = path.resolve(path.dirname(file), spec);
        const hit = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find(c => fs.existsSync(c) && fs.statSync(c).isFile());
        if (hit) stack.push(hit);
      }
    }
  }
  assert.deepEqual(outside, [], 'a server function now uses an outside package: list it in THIRD-PARTY-NOTICES.md first');
});

test('on a made-up lock file: nested copies are found, devDependencies left out, and an unknown licence named', () => {
  const made: Lock = { packages: {
    '': { dependencies: { app: '1' }, peerDependencies: {} },
    'node_modules/app': { version: '1.0.0', license: 'MIT', dependencies: { lib: '2', gone: '1' } },
    'node_modules/app/node_modules/lib': { version: '2.0.0', license: 'GPL-3.0-only' },
    'node_modules/lib': { version: '1.0.0', license: 'ISC' },
    'node_modules/tool': { version: '9.0.0', license: 'MIT', dev: true },
    'node_modules/native-x64': { version: '1.0.0', license: 'MIT', os: ['linux'], cpu: ['x64'] },
  } };
  made.packages['node_modules/app'].optionalDependencies = { 'native-x64': '1' };
  const list = shippedPackages(made);
  assert.deepEqual(list.map(p => `${p.name}@${p.version}`), ['app@1.0.0', 'lib@2.0.0', 'native-x64@1.0.0']);
  assert.deepEqual(list.map(p => p.comesWith), [['app'], ['app'], ['app']]);
  assert.equal(list.find(p => p.name === 'native-x64')!.oneMachine, true);
  assert.equal(isTypesOnly('@types/node') && isTypesOnly('undici-types') && !isTypesOnly('types'), true);
  assert.deepEqual(licenceProblems(list), [
    'lib 2.0.0: its licence, "GPL-3.0-only", is not on the list allowed (domain/site/thirdParty.ts). Read it, then add it to the list or leave the package out.',
  ]);
  assert.deepEqual(licenceProblems([{ name: 'x', version: '1', licence: '' }]), [
    'x 1: its licence, not stated, is not on the list allowed (domain/site/thirdParty.ts). Read it, then add it to the list or leave the package out.',
  ]);
});

test('bpmn-js is allowed by name only, with what its licence asks; no standard name is allowed twice', () => {
  assert.equal(licenceProblems([{ name: 'other', version: '1', licence: 'SEE LICENSE IN LICENSE' }]).length, 1);
  assert.equal(licenceProblems([{ name: 'bpmn-js', version: '18.31.1', licence: 'SEE LICENSE IN LICENSE' }]).length, 0);
  assert.match(LICENCES_BY_PACKAGE['bpmn-js'].asks, /logo .* fully visible/);
  assert.ok(!('GPL-3.0-only' in LICENCES_ALLOWED) && !('AGPL-3.0-only' in LICENCES_ALLOWED) && !('UNLICENSED' in LICENCES_ALLOWED));
});

test('the Tesseract English data is named under Apache 2.0, with the licence text it links kept in LICENSES/', () => {
  const row = read('THIRD-PARTY-NOTICES.md').split('\n').find(l => l.startsWith('| @tesseract.js-data/eng |'));
  assert.ok(row, 'the row for @tesseract.js-data/eng');
  assert.match(row!, /Tesseract project's, from tesseract-ocr\/tessdata_best .* under Apache-2\.0/);
  for (const note of Object.values(NOTES_BY_PACKAGE)) {
    for (const [, path] of note.matchAll(/\]\(([^)]+)\)/g)) {
      const text = read(path);
      assert.match(text, /^\s*Apache License\s+Version 2\.0, January 2004/, path);
      assert.match(text, /END OF TERMS AND CONDITIONS/, path);
    }
  }
});

test('the Apache 2.0 text is in the repository, linked from the notices, and every Apache 2.0 package shipped has its copyright and NOTICE read', () => {
  const file = LICENCE_TEXTS['Apache-2.0'];
  const text = read(file);
  assert.match(text, /Apache License\s+Version 2\.0, January 2004/);
  assert.match(text, /TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION/);
  assert.match(text, /END OF TERMS AND CONDITIONS/);
  const notices = read('THIRD-PARTY-NOTICES.md');
  assert.ok(notices.includes(`](${file})`), 'THIRD-PARTY-NOTICES.md links the Apache 2.0 text');
  const apache = shippedPackages(lock).filter(p => p.licence === 'Apache-2.0');
  assert.deepEqual(apache.filter(p => !Object.hasOwn(APACHE_PACKAGES, p.name)).map(p => p.name), [],
    'an Apache 2.0 package is shipped whose copyright and NOTICE are not read: read them and add it to APACHE_PACKAGES');
  for (const p of apache) {
    assert.equal(fs.existsSync(new URL(`node_modules/${p.name}/NOTICE`, root)) || fs.existsSync(new URL(`node_modules/${p.name}/NOTICE.txt`, root)), APACHE_PACKAGES[p.name].notice,
      `${p.name}: whether it has a NOTICE file is not what APACHE_PACKAGES says`);
  }
});

test('on a made-up list: the Apache 2.0 section names each package and its copyright, and is left out when none is shipped', () => {
  const one = { name: 'pdfjs-dist', version: '6.2.108', licence: 'Apache-2.0', comesWith: ['pdfjs-dist'], oneMachine: false, typesOnly: false };
  const other = { name: 'other', version: '1.0.0', licence: 'MIT', comesWith: ['other'], oneMachine: false, typesOnly: false };
  const withIt = noticesMarkdown([one, other]);
  assert.match(withIt, /## The packages under the Apache License 2\.0/);
  assert.match(withIt, /\| pdfjs-dist \| 6\.2\.108 \| Copyright 2024 Mozilla Foundation/);
  assert.match(withIt, /It has no NOTICE file\. No file of it is changed/);
  assert.match(noticesMarkdown([one, { ...one, name: 'htm', version: '3.1.1' }]), /None has a NOTICE file\. No file of theirs is changed/);
  assert.doesNotMatch(noticesMarkdown([other]), /## The packages under the Apache License 2\.0/);
});
