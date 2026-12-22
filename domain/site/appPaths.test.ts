import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP_PATHS, CAPITAL_REDIRECTS, capitalRedirectsFile, NOT_FOUND_PAGE, ruleMatches, servesApp, smallLetters } from './appPaths.ts';
import { journeyPath, parseJourneyPath, SETTINGS, STAGES } from '../workspace/route.ts';
import { publicPage, TRUST_PAGES, UNSUBSCRIBE_PATH, DEMO_BASE } from './pages.ts';
import { teardownBase } from './teardownPath.ts';

const read = (f: string) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
const redirects = () => [...read('netlify.toml').matchAll(/\[\[redirects\]\]\n\s+from = "([^"]+)"\n\s+to = "([^"]+)"\n\s+status = (\d+)/g)].map(m => ({ from: m[1], to: m[2], status: Number(m[3]) }));

test('netlify.toml serves the page at the listed addresses, in order, and answers 404 for anything else', () => {
  const rules = redirects();
  assert.deepEqual(rules.slice(0, -1), APP_PATHS.map(from => ({ from, to: '/index.html', status: 200 })));
  assert.deepEqual(rules.at(-1), { from: '/*', to: NOT_FOUND_PAGE, status: 404 }, 'the last rule: everything else is not found');
  assert.equal(rules.filter(r => r.from === '/*' && r.status === 200).length, 0, 'no rule serves the page for every address');
});

const ID = '5b0c0f9e-3b1a-4c55-9f2e-0d8a1c2b3e4f';

test('every address the application builds is served the page', () => {
  const built = [
    '/', ...TRUST_PAGES.map(p => p.path), UNSUBSCRIBE_PATH, DEMO_BASE, `${DEMO_BASE}/work`, `${DEMO_BASE}/process/x/assessment`, teardownBase('ap-invoice'),
    journeyPath({ page: 'signin' }), journeyPath({ page: 'reset-password' }), journeyPath({ page: 'work' }), journeyPath({ page: 'processes' }),
    ...SETTINGS.map(s => journeyPath({ page: 'settings', section: s.id })), '/settings',
    ...STAGES.map(s => journeyPath({ page: 'process', processId: ID, stage: s.id })), journeyPath({ page: 'call', processId: ID }), `/process/${ID}`,
    journeyPath({ page: 'board' }), journeyPath({ page: 'board', projectId: ID }), journeyPath({ page: 'board', projectId: ID, itemId: ID }),
    '/work/', '/settings/requests',
  ];
  for (const p of built) assert.ok(servesApp(p), p);
});

test('whatever the application itself accepts, the site serves; addresses it does not have answer 404', () => {
  const probes = ['/', '/work', '/signin/extra', '/process', `/process/${ID}/documents`, '/board/not-an-id', '/settings/nope', '/demo/anything/at/all',
    '/wp-admin', '/index.php', '/.env', '/assess', '/old-page', '/pricing', '/privacy-policy', '/workspaces', '/api/x', '/terms/2026'];
  for (const p of probes) if (parseJourneyPath(p) || publicPage(p)) assert.ok(servesApp(p), `${p} is a page of the application`);
  for (const p of ['/wp-admin', '/index.php', '/.env', '/assess', '/old-page', '/pricing', '/privacy-policy', '/workspaces', '/api/x', '/terms/2026', '/signin/extra']) {
    assert.equal(servesApp(p), false, `${p} answers 404`);
  }
});

test('the sitemap\'s addresses are all served the page', () => {
  for (const [, loc] of read('public/sitemap.xml').matchAll(/<loc>https:\/\/avalaos\.com([^<]*)<\/loc>/g)) assert.ok(servesApp(loc || '/'), loc);
});

test('a rule matches as Netlify does: capitals as written, a trailing slash aside, and /* for everything under it', () => {
  assert.ok(ruleMatches('/signin', '/signin/'));
  // On avalaos.com /Work, /WORK, /Privacy and /Demo answered 404 (22 December 2026): rules are case-sensitive.
  for (const [rule, typed] of [['/work', '/Work'], ['/work', '/WORK'], ['/privacy', '/Privacy'], ['/demo/*', '/Demo/work']]) assert.equal(ruleMatches(rule, typed), false, typed);
  assert.ok(ruleMatches('/demo/*', '/demo'));
  assert.ok(ruleMatches('/demo/*', '/demo/teardowns/x'));
  assert.equal(ruleMatches('/demo/*', '/demos'), false);
  assert.equal(ruleMatches('/work', '/work/x'), false);
});

test('the not-found page has no script, names itself not found, and links home, to My work and to the demo', () => {
  const html = read(`public${NOT_FOUND_PAGE}`);
  assert.doesNotMatch(html, /<script/i, 'the content security policy allows no inline script');
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
  assert.match(html, /<title>Page not found \| Avala OS<\/title>/);
  for (const href of ['/', '/work', '/demo']) assert.match(html, new RegExp(`href="${href}"`));
});

/** Where the built _redirects file sends an address, as Netlify does: the first rule that matches. */
const sentTo = (pathname: string): string | null => {
  const rule = CAPITAL_REDIRECTS.find(r => ruleMatches(r.from, pathname));
  if (!rule) return null;
  return rule.from.endsWith('/*') ? rule.to.replace(':splat', pathname.slice(rule.from.length - 1)).replace(/\/$/, '') : rule.to;
};

test('a page\'s address typed with a capital first letter or in capitals is sent to the page', () => {
  for (const path of APP_PATHS.filter(p => !p.endsWith('/*'))) {
    for (const typed of [`/${path.charAt(1).toUpperCase()}${path.slice(2)}`, path.toUpperCase()]) assert.equal(sentTo(typed), path, typed);
  }
  assert.equal(sentTo('/SignIn'), '/signin');
  assert.equal(sentTo('/Reset-Password'), '/reset-password');
  assert.equal(sentTo('/Settings/people'), '/settings/people');
  assert.equal(sentTo(`/Process/${ID}/documents`), `/process/${ID}/documents`);
  assert.equal(sentTo('/DEMO/work'), '/demo/work');
});

test('no redirect touches an address in small letters or an unknown one, and each leads to a served page', () => {
  for (const p of ['/', '/work', '/signin', '/demo/work', '/privacy', '/pricing', '/Pricing', '/WP-ADMIN', '/Work/x', '/Privacy-policy', '/Workspaces', '/Demos']) assert.equal(sentTo(p), null, p);
  for (const r of CAPITAL_REDIRECTS) {
    assert.equal(servesApp(r.from.replace('/*', '/x')), false, `${r.from} is not served as it is`);
    assert.ok(servesApp(r.to.replace(':splat', 'x')), r.to);
  }
  assert.equal(new Set(CAPITAL_REDIRECTS.map(r => r.from)).size, CAPITAL_REDIRECTS.length);
  assert.ok(capitalRedirectsFile.includes('\n/Work /work 301\n') && capitalRedirectsFile.includes('\n/Settings/* /settings/:splat 301\n'));
});

test('the application puts an address with capitals right, whichever letters they are, and leaves unknown ones alone', () => {
  assert.equal(smallLetters('/settings/People'), '/settings/people');
  assert.equal(smallLetters('/demo/Work'), '/demo/work');
  assert.equal(smallLetters('/wOrk'), '/work');
  for (const p of ['/', '/work', '/settings/people', '/Pricing']) assert.equal(smallLetters(p), null, p);
});
