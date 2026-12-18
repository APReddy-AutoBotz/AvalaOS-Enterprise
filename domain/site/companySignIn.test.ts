// Company sign-in's words and rules (domain/site/companySignIn.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  CompanySignInError, COMPANY_WORDS, companySignInOn, moveDone, notMoved, outOfReach, outOfReachLine, peopleLine, readKind, readStatus,
  signInMark, workDomain, youLines, type CompanySignInStatus,
} from './companySignIn.ts';
import { redirectError, withoutRedirectError } from '../auth/providers.ts';

const acme = { id: 'o1', name: 'Acme made-up', required: true, owner: false, reached: false, secondStep: false, domains: ['acme-made-up.test'] };

test('a work email gives its domain, lower case; anything else is refused in plain words', () => {
  assert.equal(workDomain('  Meera@ACME-made-up.test '), 'acme-made-up.test');
  assert.equal(workDomain('a@b.co.uk'), 'b.co.uk');
  for (const bad of ['', 'meera', 'meera@', '@acme.test', 'meera@acme', 'me era@acme.test', 'meera@-acme.test']) {
    assert.throws(() => workDomain(bad), CompanySignInError, bad);
  }
});

test('People marks each way of signing in, and "not moved" only where company sign-in is required', () => {
  assert.equal(signInMark('company'), 'Signs in with your company account');
  assert.equal(signInMark('password'), 'Signs in with a password');
  assert.equal(signInMark('microsoft'), 'Signs in with Microsoft');
  assert.equal(notMoved('password', true), true);
  assert.equal(notMoved('company', true), false);
  assert.equal(notMoved('password', false), false);
  assert.equal(notMoved(undefined, true), false);
  assert.match(peopleLine({ required: true, domains: ['acme.test', 'acme.co.uk'] }, 'Acme'), /^Acme signs in with its company account \(acme\.test and acme\.co\.uk\)\. Only/);
  assert.match(peopleLine({ required: false, domains: [] }, 'Acme'), /^Acme can sign in with its company account\. A password still works\.$/);
});

test('the move says where it happened and where an admin of another workspace must do it', () => {
  assert.equal(moveDone('Meera', { moved: 1, left: 0 }), 'Meera now signs in with their company account, in 1 workspace.');
  assert.equal(moveDone('Meera', { moved: 2, left: 1 }), 'Meera now signs in with their company account, in 2 workspaces. In 1 other workspace, an admin of each moves them.');
});

test('an organization out of reach is named once, with what to do', () => {
  const s: CompanySignInStatus = { session: 'other', account: 'other', organizations: [acme, { ...acme, id: 'o2', name: 'Beta', required: false }] };
  assert.deepEqual(outOfReach(s).map(o => o.name), ['Acme made-up']);
  assert.equal(outOfReachLine(outOfReach(s)), `Acme made-up signs in with its company account, so its workspaces are not shown. Sign out, then choose “${COMPANY_WORDS.button}”.`);
  assert.deepEqual(outOfReach({ ...s, organizations: [{ ...acme, reached: true }] }), []);
  assert.deepEqual(outOfReach(null), []);
});

test('Settings → Your name: how the person signed in, and the password and second step only where they are not needed', () => {
  const company = youLines({ session: 'company', account: 'company', organizations: [{ ...acme, reached: true, secondStep: true }] });
  assert.equal(company[0], 'You signed in with your company account.');
  assert.match(company[1]!, /Your password and an authenticator app are not needed for it/);
  const noSecond = youLines({ session: 'company', account: 'company', organizations: [{ ...acme, reached: true }] });
  assert.doesNotMatch(noSecond[1]!, /authenticator/);
  const password = youLines({ session: 'other', account: 'other', organizations: [acme] });
  assert.match(password[1]!, /Sign out, then choose “Sign in with your company account”/);
  const optional = youLines({ session: 'other', account: 'other', organizations: [{ ...acme, required: false }] });
  assert.match(optional[1]!, /can use its company account \(acme-made-up\.test\)\. Your password still works\.$/);
});

test('the database\'s answers are read defensively', () => {
  assert.equal(readStatus(null), null);
  assert.equal(readStatus({ session: 'company' }), null);
  assert.deepEqual(readStatus({ session: 'company', account: 'x', organizations: [{ id: 'o1', name: 'Acme', required: true, reached: 1, domains: ['a.test', 3] }, { name: 'no id' }] }),
    { session: 'company', account: 'other', organizations: [{ id: 'o1', name: 'Acme', required: true, owner: false, reached: false, secondStep: false, domains: ['a.test'] }] });
  assert.equal(readKind('company'), 'company');
  assert.equal(readKind('sso'), undefined);
});

test('a company sign-in sent back refused says the plan\'s line; the marker leaves the address with the error', () => {
  assert.equal(redirectError('?company=1&error=server_error&error_description=Database+error+saving+new+user', ''), COMPANY_WORDS.noInvitation);
  assert.match(redirectError('?error=server_error&error_description=Database+error+saving+new+user', '') ?? '', /^Sign-up is by invitation/);
  assert.equal(withoutRedirectError('/signin', '?company=1&error=x&error_description=y', ''), '/signin');
});

test('the database\'s codes and the words agree: the migration raises the plan\'s line', () => {
  const sql = fs.readFileSync(new URL('../../supabase/migrations/20261219010000_company_sign_in.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes(`NO_INVITATION: ${COMPANY_WORDS.noInvitation}`));
});

test('the sign-in page offers company sign-in only where SAML is switched on', () => {
  assert.equal(companySignInOn({ saml_enabled: true, external: {} }), true);
  assert.equal(companySignInOn({ saml_enabled: false }), false);
  assert.equal(companySignInOn({}), false);
  assert.equal(companySignInOn(null), false);
});
