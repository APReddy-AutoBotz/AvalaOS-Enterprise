// Writes THIRD-PARTY-NOTICES.md from package-lock.json (rules: domain/site/thirdParty.ts). Run it after a
// package changes:
//
//   node scripts/third-party-notices.ts           writes the file, and names any licence not allowed
//   node scripts/third-party-notices.ts --check   writes nothing; fails when the file is not current or a licence
//                                                 is not allowed (the same as domain/site/thirdParty.test.ts)
import fs from 'node:fs';
import { licenceProblems, noticesMarkdown, shippedPackages, type Lock } from '../domain/site/thirdParty.ts';

const root = new URL('../', import.meta.url);
const lock: Lock = JSON.parse(fs.readFileSync(new URL('package-lock.json', root), 'utf8'));
const list = shippedPackages(lock);
const text = noticesMarkdown(list);
const file = new URL('THIRD-PARTY-NOTICES.md', root);
const problems = licenceProblems(list);

if (process.argv.includes('--check')) {
  const current = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text;
  if (!current) console.log('THIRD-PARTY-NOTICES.md is not what package-lock.json gives: run `node scripts/third-party-notices.ts`.');
} else {
  fs.writeFileSync(file, text);
  console.log(`THIRD-PARTY-NOTICES.md: ${list.length} packages.`);
}
for (const p of problems) console.log(p);
if (problems.length || (process.argv.includes('--check') && !(fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text))) process.exit(1);
