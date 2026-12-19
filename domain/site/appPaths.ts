// The addresses the site answers with its page (index.html), and so with status 200 (the 50-item check's item 50,
// 19 December 2026). Anything else, a file aside, answers 404 with public/404.html, so a mistyped or old address is
// not shown as a page of the site (a "soft 404"). netlify.toml lists the same rules; a test keeps the two equal and
// checks every address the application and its emails build against them.
// Pure: the test reads netlify.toml.

/** Netlify's rule paths: an exact path, or a path ending in `/*` for everything under it. */
export const APP_PATHS = [
  '/signin',
  '/reset-password',
  '/work',
  '/processes',
  '/settings',
  '/settings/*',
  '/board',
  '/board/*',
  '/process/*',
  '/demo',
  '/demo/*',
  '/privacy',
  '/terms',
  '/security',
  '/unsubscribe',
] as const;

/** The page an unknown address gets, with status 404. */
export const NOT_FOUND_PAGE = '/404.html';

/** Whether a Netlify rule path matches a path, as Netlify does: case aside, a trailing slash aside, `/*` below. */
export function ruleMatches(rule: string, pathname: string): boolean {
  const path = (pathname.replace(/\/+$/, '') || '/').toLowerCase();
  const r = rule.toLowerCase();
  if (r.endsWith('/*')) { const base = r.slice(0, -2); return path === base || path.startsWith(`${base}/`); }
  return path === r;
}

/** Whether the site answers this path with its page (the homepage is index.html itself). */
export const servesApp = (pathname: string): boolean => (pathname.replace(/\/+$/, '') || '/') === '/' || APP_PATHS.some(r => ruleMatches(r, pathname));
