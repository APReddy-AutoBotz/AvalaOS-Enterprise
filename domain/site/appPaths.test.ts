import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP_PATHS, NOT_FOUND_PAGE, ruleMatches, servesApp } from './appPaths.ts';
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
    '/work/', '/Privacy', '/settings/requests',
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

test('a rule matches as Netlify does: case and a trailing slash aside, and /* for everything under it', () => {
  assert.ok(ruleMatches('/signin', '/SignIn/'));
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
