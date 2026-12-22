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

/**
 * Whether a Netlify rule path matches a path, as Netlify does: a trailing slash aside, `/*` below, and capitals as
 * written. Rules are case-sensitive (Netlify's documentation; on avalaos.com /Work answered 404, 22 December 2026);
 * only files answer in any spelling.
 */
export function ruleMatches(rule: string, pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (rule.endsWith('/*')) { const base = rule.slice(0, -2); return path === base || path.startsWith(`${base}/`); }
  return path === rule;
}

/** Whether the site answers this path with its page (the homepage is index.html itself). */
export const servesApp = (pathname: string): boolean => (pathname.replace(/\/+$/, '') || '/') === '/' || APP_PATHS.some(r => ruleMatches(r, pathname));

/** The usual ways a page's address is typed with capitals: /Work, /WORK, /Reset-Password, /SignIn. */
function spellings(path: string): string[] {
  const word = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  const name = path.slice(1).replace(/\/\*$/, ''), below = path.endsWith('/*') ? '/*' : '';
  const all = [word(name), name.split('-').map(word).join('-'), name.toUpperCase(), ...(name === 'signin' ? ['SignIn'] : [])];
  return [...new Set(all)].map(n => `/${n}${below}`);
}

/** Each such spelling and the page's own address, which it is sent on to. */
export const CAPITAL_REDIRECTS: { from: string; to: string }[] =
  APP_PATHS.flatMap(path => spellings(path).map(from => ({ from, to: path.replace(/\/\*$/, '/:splat') })));

/**
 * The built site's _redirects file (written by vite.config.ts), which Netlify reads before netlify.toml's rules. It
 * holds only addresses netlify.toml answers 404: everything else is as netlify.toml says.
 */
export const capitalRedirectsFile = `# A page's address typed with capitals goes to the page (domain/site/appPaths.ts).\n${CAPITAL_REDIRECTS.map(r => `${r.from} ${r.to} 301`).join('\n')}\n`;

/**
 * A page's address in small letters, when it was opened with capitals; null when it is right as it is or is no page.
 * Every address of the application is in small letters, so what follows the first word is put right too
 * (/settings/People, /demo/Work), which no redirect can do.
 */
export function smallLetters(pathname: string): string | null {
  const small = pathname.toLowerCase();
  return small !== pathname && servesApp(small) ? small : null;
}
