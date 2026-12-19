// How long browsers keep the built site's files (the 50-item check of 19 December 2026, item 40). Every file the
// build writes under /assets/ carries a fingerprint of its content in its name (Vite's `name-hash.ext`), so a
// changed file is a new address: those files are kept for a year and never asked for again. The page itself
// (index.html) and everything else keep Netlify's own rule, asked again on each visit, so a release is seen at once.
// Written into the built site's _headers by vite.config.ts, beside the content security policy; checked on the
// built file by scripts/check-built-headers.ts after `npm run build`.

export const ASSETS_PATH = '/assets/*';
export const ASSETS_CACHE = 'public, max-age=31536000, immutable';

/** The _headers block for the fingerprinted files. */
export const assetsCacheBlock = `# The built files are named by their content, so a browser keeps them a year (domain/site/caching.ts).\n${ASSETS_PATH}\n  Cache-Control: ${ASSETS_CACHE}\n`;

/** Vite's fingerprint: a dash and eight letters, digits, `-` or `_` before the extension. */
export const isFingerprinted = (fileName: string): boolean => /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/.test(fileName);

type Rule = { path: string; headers: Record<string, string> };

/** The rules of a Netlify _headers file: a path line, then its indented `Name: value` lines. */
export function headerRules(file: string): Rule[] {
  const rules: Rule[] = [];
  for (const line of file.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { rules.push({ path: line.trim(), headers: {} }); continue; }
    const m = /^\s+([^:]+):\s*(.*)$/.exec(line);
    if (m && rules.length) rules[rules.length - 1].headers[m[1].trim().toLowerCase()] = m[2].trim();
  }
  return rules;
}

/** What is wrong with the built site's caching: the rule for /assets/, a file there with no fingerprint, or a
 *  long cache on anything other than /assets/ (the page would then keep an old release). Empty when right. */
export function cachingProblems(headersFile: string, assetFiles: string[]): string[] {
  const rules = headerRules(headersFile);
  const problems: string[] = [];
  const assets = rules.filter(r => r.path === ASSETS_PATH);
  if (assets.length !== 1) problems.push(`_headers has ${assets.length} rules for ${ASSETS_PATH}, not 1`);
  else if (assets[0].headers['cache-control'] !== ASSETS_CACHE) problems.push(`${ASSETS_PATH} is sent Cache-Control "${assets[0].headers['cache-control'] ?? ''}", not "${ASSETS_CACHE}"`);
  for (const r of rules) if (r.path !== ASSETS_PATH && /immutable|max-age=[1-9]/.test(r.headers['cache-control'] ?? '')) problems.push(`${r.path} is cached long, so the page could keep an old release`);
  for (const f of assetFiles) if (!isFingerprinted(f)) problems.push(`assets/${f} has no fingerprint in its name, so a year's caching could keep an old copy`);
  if (!assetFiles.length) problems.push('no built files under assets/');
  return problems;
}
