import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRUST, CONTACT_EMAIL, OPERATOR, UPDATED, NIGHTLY_COPY_DAYS, inlineParts, pageText, updatedText } from './trust.ts';
import { COVERAGE_RULE } from '../assess/coverage.ts';
import { TRUST_PAGES } from './pages.ts';
import { keysToForget, NAME_LINE_CLOSED } from './storage.ts';
import { newCall, readCall } from '../meeting/kept.ts';

const pages = TRUST_PAGES.map(p => TRUST[p.id]);

test('every trust page has a title, a summary and sections with unique ids', () => {
  for (const page of pages) {
    assert.ok(page.title && page.summary, page.id);
    assert.ok(page.sections.length >= 5, page.id);
    const ids = page.sections.map(s => s.id);
    assert.equal(new Set(ids).size, ids.length, `${page.id}: duplicate section id`);
    for (const s of page.sections) assert.ok(s.body.length > 0, `${page.id}#${s.id} is empty`);
  }
  for (const d of Object.values(UPDATED)) if (d !== null) assert.match(d, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
});

test('the pages name who runs the service and how to reach them', () => {
  for (const page of pages) assert.ok(pageText(page).includes(CONTACT_EMAIL), `${page.id} has no contact address`);
  assert.ok(pageText(TRUST.privacy).includes(OPERATOR));
  assert.ok(pageText(TRUST.terms).includes(OPERATOR));
});

test('nothing is left to fill in, and no certification or guarantee is claimed', () => {
  for (const page of pages) {
    const text = pageText(page);
    assert.doesNotMatch(text, /\b(TODO|TBD|lorem|placeholder|XX+)\b|\[[A-Z ]+\](?!\()/, page.id);
    assert.doesNotMatch(text, /\b(is|are|we are) (SOC ?2|ISO ?27001|GDPR|HIPAA)[- ]?(compliant|certified)/i, page.id);
    assert.doesNotMatch(text, /\b(99\.\d+%|guarantee[ds]? (uptime|availability)|military[- ]grade|bank[- ]grade|unhackable)\b/i, page.id);
  }
});

test('links are to the other trust pages, security.txt or the contact address', () => {
  const allowed = new Set([...TRUST_PAGES.map(p => p.path), '/.well-known/security.txt', `mailto:${CONTACT_EMAIL}`]);
  for (const page of pages) {
    for (const part of page.sections.flatMap(s => s.body.flatMap(b => (typeof b === 'string' ? [b] : b.list))).flatMap(inlineParts)) {
      if ('href' in part) assert.ok(allowed.has(part.href), `${page.id}: ${part.href}`);
    }
  }
});

test('inline links are split from the text around them', () => {
  assert.deepEqual(inlineParts('See [Security](/security) now.'), [{ text: 'See ' }, { text: 'Security', href: '/security' }, { text: ' now.' }]);
  assert.deepEqual(inlineParts('No links.'), [{ text: 'No links.' }]);
  assert.deepEqual(inlineParts('[a](/x)[b](/y)'), [{ text: 'a', href: '/x' }, { text: 'b', href: '/y' }]);
});

test('security.txt names the same contact and has not expired', async () => {
  const { readFile } = await import('node:fs/promises');
  const txt = await readFile(new URL('../../public/.well-known/security.txt', import.meta.url), 'utf8');
  assert.match(txt, new RegExp(`^Contact: mailto:${CONTACT_EMAIL.replace('.', '\\.')}$`, 'm'));
  assert.match(txt, /^Policy: https:\/\/avalaos\.com\/security$/m);
  const expires = Date.parse(/^Expires: (.+)$/m.exec(txt)?.[1] ?? '');
  assert.ok(expires > Date.now(), 'security.txt has expired: renew its Expires line (at most a year ahead)');
});

// The twenty-third release's lines (the owner's yes of 18 December 2026): the 14 days an invitation lasts, the access
// review and the audit trail's settings, each as the code holds it.
test('the security page: the invitation\'s end, the access review, and settings in the audit trail', async () => {
  const { readFile } = await import('node:fs/promises');
  const { INVITE_DAYS } = await import('../people/inviteEnds.ts');
  const access = JSON.stringify(TRUST.security.sections.find(s => s.id === 'access')!.body);
  assert.ok(access.includes(`An invitation ends ${INVITE_DAYS} days after it was sent.`), access);
  const ends = await readFile(new URL('../../supabase/migrations/20261217101000_invite_ends.sql', import.meta.url), 'utf8');
  assert.match(ends, new RegExp(`interval '${INVITE_DAYS} days'`), 'the database ends an invitation after the same number of days');
  assert.ok(access.includes('An admin can review who has access to each workspace of their organization, in what role, who invited them and when, which invitations are waiting, and who can see a given process, and download that review.'), access);
  assert.ok(access.includes('an audit trail of approvals and of membership and settings changes.'), access);
  assert.ok(pageText(TRUST.privacy).includes('and changes to membership, roles and settings.'));
  const audit = await readFile(new URL('../../supabase/migrations/20261213020000_audit_complete.sql', import.meta.url), 'utf8');
  assert.match(audit, /create trigger workspace_settings_audit/, 'settings changes are written to the audit trail');
  assert.ok(Date.parse(UPDATED.security!) >= Date.parse('18 December 2026'), 'the security page is dated the twenty-third release or later');
});

// The twenty-fourth release's lines (the owner's words, approved 19 December 2026): two-step sign-in (#421) on the
// security page after the sign-in line, and on the privacy page under account details; both pages dated that day.
test('two-step sign-in: the security page\'s line after the sign-in line, the privacy page\'s under account details', async () => {
  const { SETTINGS } = await import('../workspace/route.ts');
  const access = TRUST.security.sections.find(s => s.id === 'access')!.body.flatMap(b => (typeof b === 'object' && b !== null && 'list' in b ? b.list : []) as string[]);
  const signIn = access.findIndex(l => l.startsWith('You can sign in with an email and password'));
  assert.equal(access[signIn + 1], 'You can also turn on two-step sign-in with an authenticator app, in Settings → You; from then on each sign-in asks for a code from the app.');
  assert.ok(SETTINGS.some(s => s.id === 'you' && s.label === 'You'), 'Settings → You is the place the line names');
  const privacy = TRUST.privacy.sections.flatMap(s => s.body.flatMap(b => (typeof b === 'object' && b !== null && 'list' in b ? b.list : []) as string[]));
  const account = privacy.findIndex(l => l.startsWith('Account details:'));
  assert.match(privacy[account], /your password if you set one/);
  assert.equal(privacy[account + 1], 'If you turn on two-step sign-in, our sign-in provider keeps the secret your authenticator app uses, so it can check your codes.');
  assert.equal(UPDATED.security, '19 December 2026');
  assert.ok(Date.parse(UPDATED.privacy!) >= Date.parse('19 December 2026'), 'the privacy page is dated the twenty-fourth release or later');
  assert.equal(UPDATED.terms, '11 December 2026');
});

// The twenty-sixth release's line (the owner's words, approved 20 December 2026): page-load measures on the public
// pages (#618), said once, on the privacy page's Sentry line; the privacy page dated that day.
test('the privacy page says the page-load measures once, on Sentry\'s line (owner, 20 December 2026)', async () => {
  const { TRACE_SAMPLE } = await import('./tracing.ts');
  assert.equal(TRACE_SAMPLE, 0.05, 'one visit in twenty');
  const privacy = TRUST.privacy.sections.flatMap(s => s.body.flatMap(b => (typeof b === 'object' && b !== null && 'list' in b ? b.list : []) as string[]));
  const sentry = privacy.find(l => l.startsWith('Sentry:'))!;
  assert.ok(sentry.endsWith('On the public pages (the homepage, the demo and these pages), for about one visit in twenty, Sentry also receives how long the page took to load and the page\'s address, without anything after "?". Never while you are signed in, and never when your browser asks not to be tracked.'), sentry);
  assert.equal(pageText(TRUST.privacy).split('for about one visit in twenty').length - 1, 1);
  assert.equal(UPDATED.privacy, '20 December 2026');
});

test('the security page says the enforced content security policy once, after the cleaning line (owner, 19 December 2026)', () => {
  const app = TRUST.security.sections.find(s => s.id === 'app')!.body.flatMap(b => (typeof b === 'object' && b !== null && 'list' in b ? b.list : []) as string[]);
  const cleaned = app.findIndex(l => l.startsWith('Text that people edit is cleaned'));
  assert.equal(app[cleaned + 1], 'Browsers are told which scripts may run and where a page may connect: only the site\'s own scripts run, and a page connects only to the site, our database and sign-in provider, our error reports and the visit counter. Anything else is blocked.');
  assert.equal(pageText(TRUST.security).split('Browsers are told which scripts may run').length - 1, 1);
});

test('the privacy notice names every AI provider a workspace may connect, and says its requests go only there', () => {
  const text = pageText(TRUST.privacy);
  for (const p of ['Azure OpenAI', 'Anthropic', 'Amazon Bedrock', 'Mistral AI', 'OpenAI-compatible endpoint']) assert.ok(text.includes(p), p);
  assert.match(text, /only to that provider/);
});

test('the privacy and security pages carry a release date: the coverage notice\'s date or later', () => {
  // The security page changes again with package 14's second release (the line on approved versions, owner,
  // 24 November 2026): until that release's commit sets its date it shows "[release date]".
  if (UPDATED.security === null) assert.equal(updatedText('security'), '[release date]');
  else if (COVERAGE_RULE.since !== null) assert.ok(Date.parse(UPDATED.security) >= Date.parse(COVERAGE_RULE.since), UPDATED.security);
  if (COVERAGE_RULE.since === null) assert.equal(updatedText('privacy'), '[release date]');
  // The privacy page changes again with a later release (the teardowns' counting): until that release's commit
  // sets its date it shows "[release date]"; once set, it is never before the coverage notice's date.
  if (UPDATED.privacy === null) assert.equal(updatedText('privacy'), '[release date]');
  else if (COVERAGE_RULE.since !== null) assert.ok(Date.parse(UPDATED.privacy) >= Date.parse(COVERAGE_RULE.since), UPDATED.privacy);
});

test('the privacy notice lists what the browser keeps, what signing out removes, and the demo\'s copy', () => {
  const text = pageText(TRUST.privacy);
  for (const kept of ['sign-in session', 'last workspace you opened', 'lists and maps shown', 'what was found in their sources and what you set aside']) assert.ok(text.includes(kept), kept);
  // "Your name" (#279): whether the line asking you to set your name was closed (key avala:name-line-closed), removed at sign-out.
  assert.ok(text.includes('what you set aside, whether you closed the line asking you to set your name, the notes of a call'));
  // Readiness 1.2 (6 December 2026): the words typed into "Answer several from notes" are kept until saved or discarded, and go at sign-out.
  assert.ok(text.includes('answers typed into "Answer several from notes" until you save or discard them,'));
  assert.ok(keysToForget(['avala:answers:p1']).length === 1, 'signing out removes them, as the paragraph says');
  // Discovery's measure (#425, avala:discovery-measure:{process}): numbers and fingerprints, no words, and gone at sign-out
  // (the twenty-second release's own commit). Leaving it out of the paragraph or of SIGN_OUT_FORGETS fails here.
  assert.ok(text.includes('and, for a Discovery session, the numbers that measure how it went (counts and times, never its words).'));
  assert.ok(keysToForget(['avala:discovery-measure:p1']).length === 1, 'signing out removes it, as the paragraph says');
  assert.ok(keysToForget([NAME_LINE_CLOSED]).includes(NAME_LINE_CLOSED), 'signing out removes it, as the paragraph says');
  assert.ok(!text.includes('keeps two things'));
  assert.match(text, /except how you like lists and maps shown in general; with a call not saved yet, it asks first\. The demo has no sign-in/);
  assert.match(text, /title, the site you came from/);
  assert.match(text, /the kind of browser and device/);
});

test('the privacy notice says what is counted at a teardown, in the approved words (marketing package, 21 November 2026)', () => {
  const text = pageText(TRUST.privacy);
  assert.ok(text.includes('the opening of the demo and of each published-process teardown in it, without cookies'));
  assert.ok(text.includes('picked a stage of the tour, or opened a teardown\'s documents. Never anything you type. Nothing else is counted inside the demo or the product,'));
  assert.ok(text.includes('which is about the made-up sample or a published teardown only'));
});

// Package C, C4b (owner, 28 November 2026): the notes taken in a call, in three places, for the release with the call screens.
test('the privacy notice says what happens to the notes taken in a call: kept once saved, read to suggest the next question, kept in the browser until saved', () => {
  const text = pageText(TRUST.privacy);
  assert.ok(text.includes('and the notes you take in a call, once you save them.'), 'workspace content');
  assert.ok(text.includes('or read the notes you take in a call to suggest the next question, the text or image needed for that request is sent'), 'what goes to the AI provider');
  assert.ok(text.includes('the notes of a call you have not saved yet,'), 'what the browser keeps');
  // Dated by the fifteenth release's own commit; readiness 1.2 changed the text again, so the eighteenth release's own commit dates it.
  // Dated by the eighteenth release's own commit; a later change to the privacy text empties it until its own release (the hold-back paragraph).
  assert.ok(UPDATED.privacy === null || Date.parse(UPDATED.privacy) >= Date.parse('7 December 2026'), String(UPDATED.privacy));
});

test('the privacy notice says what the hold-back rule holds back, that names and email addresses are sent, and what cannot be held back', () => {
  const text = pageText(pages.find(p => p.id === 'privacy')!);
  assert.ok(text.includes('our server holds back the numbers it recognizes as identifying a payment card, a bank account or a person'));
  assert.ok(text.includes('keys or passwords pasted by mistake'));
  assert.ok(text.includes('Names and email addresses are not held back: they are sent as typed.'));
  assert.ok(text.includes('Speech is sent as audio to be written down, and a picture of a flowchart is sent as an image, so neither can be held back before it is sent.'));
  // The hold-back paragraph (#315) was dated by the nineteenth release's own commit; the spelling change of
  // 10 December 2026 leaves the date to the own commit of the release that carries it.
  assert.ok(UPDATED.privacy === null || Date.parse(UPDATED.privacy) >= Date.parse('10 December 2026'), String(UPDATED.privacy));
});


test('the privacy page says Sentry gets error reports from the website and the server functions, and what they hold', () => {
  const text = pageText(pages.find(p => p.id === 'privacy')!);
  assert.ok(text.includes('Sentry: reports of errors in the website and in our server functions, so we can fix them.'));
  assert.ok(text.includes('our server functions send only the kind of error and where it happened'));
  assert.ok(text.includes('It does not include what you typed, your workspace or your account.'));
});

// The twenty-second release's own commit: the switch that keeps what people type, say or note away from the AI (#417).
test('the privacy page says a workspace can keep what people type, say or note from the AI, and what is still read', () => {
  const text = pageText(TRUST.privacy);
  assert.ok(text.includes('A workspace can stop the AI reading what people type, say or note in Discovery, answers and calls.'));
  assert.ok(text.includes('The documents it uploads are still read, and so is the process record its people have saved.'));
  // Dated by the own commit of the release that carries the switch; a later change to the text empties it until its own release.
  assert.ok(UPDATED.privacy === null || Date.parse(UPDATED.privacy) >= Date.parse('12 December 2026'), String(UPDATED.privacy));
});

// The twenty-third release's own commit: a meeting's transcript added to a call (#446) is kept in this browser with the
// call until it is saved or discarded, and goes at sign-out, which asks first.
test('the privacy page names the meeting\'s transcript a call keeps in the browser, and the call does keep it', () => {
  const text = pageText(TRUST.privacy);
  assert.ok(text.includes("the notes of a call you have not saved yet, a meeting's transcript added to a call until you save or discard it,"));
  const at = '2026-12-16T09:00:00.000Z';
  const call = newCall({ processId: 'p1', at, attendees: [], minutes: 30, askOnly: true });
  const kept = readCall(JSON.parse(JSON.stringify({ ...call, transcript: {
    title: 'A made-up meeting', fileName: 'meeting.vtt', format: 'vtt', kind: 'Transcript', warnings: [], byteSize: 10, addedAt: at, readKeys: [], readings: 0, use: { tokens: 0, calls: 0 },
    segments: [{ id: 's1', sourceId: 'transcript', kind: 'cue', text: 'We post it the same day.', locator: { timestamp: '00:00:04' } }],
  } })), 'p1');
  assert.equal(kept?.transcript?.segments[0]?.text, 'We post it the same day.', 'the transcript is read back with the call this browser kept');
  assert.deepEqual(keysToForget(['avala:call:p1']), ['avala:call:p1'], 'signing out removes it, as the paragraph says');
  // The demo has no sign-out, and a visitor may add a file of their own to a call there: it is not about the sample.
  assert.ok(text.includes('so does what you add yourself to a call there, its notes or a transcript, unless you save or discard it.'));
});

// The security page's lines of the twenty-second release (claude/public-pages-and-guide-plan-12-dec.md, S1 to S5):
// each says only what runs, with its numbers taken from the code that enforces them.
test('the security page: backups, the hold-back and keep-from-AI lines, the limits, "version" and error reports', async () => {
  const { readFile } = await import('node:fs/promises');
  const { AI_RATE_LIMIT } = await import('../ai/usage.ts');
  const { READING_LIMIT } = await import('../extract/startLimit.ts');
  const { INVITE_SEND_LIMIT } = await import('../people/inviteLimit.ts');
  const text = (id: string) => JSON.stringify(TRUST.security.sections.find(s => s.id === id)!.body);
  // S1: the nightly job keeps its encrypted copy as many days as the page says, encrypts with AES-256 and restores it.
  const backup = await readFile(new URL('../../.github/workflows/backup.yml', import.meta.url), 'utf8');
  assert.match(backup, new RegExp(`retention-days: ${NIGHTLY_COPY_DAYS}\\n`));
  assert.match(backup, /--cipher-algo AES256/);
  assert.match(backup, /Restore it into a throwaway database and compare/);
  assert.match(text('hosting'), /Every night the database is copied, encrypted with AES-256 and kept for 30 days outside Supabase\./);
  // The rehearsal is run by hand, so the page does not claim it.
  assert.doesNotMatch(JSON.stringify(TRUST.security), /rehears/i);
  // S2 and S3.
  const ai = text('ai');
  assert.match(ai, /holds back the card, bank account and identity numbers it recognizes/);
  assert.match(ai, /stop the AI reading what its people type, say or note in Discovery, answers and calls/);
  assert.ok(ai.includes(`at most ${AI_RATE_LIMIT.perPerson} AI requests a minute`) && ai.includes(`at most ${AI_RATE_LIMIT.perWorkspace}.`), ai);
  assert.ok(ai.includes(`at most ${READING_LIMIT.perPersonHour} readings of sources an hour`), ai);
  const access = text('access');
  assert.ok(access.includes(`${INVITE_SEND_LIMIT.perAddressDay} times in any 24 hours`) && access.includes(`${INVITE_SEND_LIMIT.perWorkspaceHour} invitations in any hour`), access);
  // S4: the product's word.
  assert.match(access, /approve a version\./);
  assert.doesNotMatch(JSON.stringify(TRUST.security), /approve a revision/);
  // S5: the website only, until the server functions' SENTRY_DSN is set.
  assert.match(text('incidents'), /Errors in the website are reported to Sentry/);
  assert.ok(Date.parse(UPDATED.security!) >= Date.parse('12 December 2026'), UPDATED.security!);
});
