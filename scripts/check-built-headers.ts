// The built site's caching, read from the built files themselves (domain/site/caching.ts). Run after
// `npm run build`: `node scripts/check-built-headers.ts dist`. Fails when _headers lacks the year's caching for
// /assets/, caches anything else long, or when a file under assets/ has no fingerprint in its name.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { cachingProblems } from '../domain/site/caching.ts';
import { capitalRedirectsFile } from '../domain/site/appPaths.ts';

const dir = process.argv[2] ?? 'dist';
const headers = join(dir, '_headers');
if (!existsSync(headers)) { console.error(`No ${headers}: run the build first.`); process.exit(1); }
const assets = join(dir, 'assets');
const files: string[] = [];
const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else files.push(relative(assets, p)); } };
if (existsSync(assets)) walk(assets);
const problems = cachingProblems(readFileSync(headers, 'utf8'), files);
if (problems.length) { console.error(`The built site's caching is not right:\n${problems.join('\n')}`); process.exit(1); }
// And its redirects for a page's address typed with capitals (domain/site/appPaths.ts).
const redirects = join(dir, '_redirects');
if (!existsSync(redirects) || readFileSync(redirects, 'utf8') !== capitalRedirectsFile) { console.error('The built _redirects file is missing or is not the one domain/site/appPaths.ts gives.'); process.exit(1); }
console.log('A page\'s address typed with capitals is sent to the page (_redirects).');
console.log(`The built files under assets/ are cached for a year (${files.length} files, each fingerprinted); the page is not.`);
