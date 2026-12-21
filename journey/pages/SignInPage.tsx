import React from 'react';
import type { JourneyStore } from '../store/types.ts';
import { Button, ErrorNote, Field, troubleOf } from '../ui.tsx';
import { providerLabel, type ProviderId } from '../../domain/auth/providers.ts';
import { CodeStep } from './TwoStepSignIn.tsx';
import { PASSWORD_HINT, PASSWORD_MIN } from '../../domain/auth/password.ts';
import { InquiryDialog } from '../home/InquiryDialog.tsx';

/** The sign-in page; `codeNeeded` shows two-step sign-in's code step in its place (journey/pages/TwoStepSignIn.tsx). */
export function SignInPage({ store, initialError = null, codeNeeded = false }: { store: JourneyStore; initialError?: string | null; codeNeeded?: boolean }) {
  return codeNeeded ? <CodeStep store={store} /> : <PasswordSignIn store={store} initialError={initialError} />;
}

function PasswordSignIn({ store, initialError = null }: { store: JourneyStore; initialError?: string | null }) {
  const [mode, setMode] = React.useState<'signin' | 'signup' | 'reset'>('signin');
  const switchTo = (m: 'signin' | 'signup' | 'reset') => { setMode(m); setError(null); setNotice(null); };
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(initialError);
  const [providers, setProviders] = React.useState<ProviderId[]>([]);
  const [leaving, setLeaving] = React.useState<ProviderId | null>(null);

  React.useEffect(() => {
    let live = true;
    store.signInProviders().then(p => { if (live) setProviders(p); }).catch(() => { /* email and password still work */ });
    return () => { live = false; };
  }, [store]);

  const withProvider = async (p: ProviderId) => {
    setError(null);
    setNotice(null);
    setLeaving(p);
    try {
      await store.signInWithProvider(p);
    } catch (err) {
      setError(troubleOf(err));
      setLeaving(null);
    }
  };
  const [notice, setNotice] = React.useState<string | null>(null);
  // "Create an account" says first that sign-up is by invitation (review of 20 December 2026), and offers someone
  // with no invitation the walkthrough and the sample. The walkthrough window is the homepage's own.
  const [asking, setAsking] = React.useState(false);
  const walkButton = React.useRef<HTMLButtonElement>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'signin') await store.signIn(email.trim(), password);
      else if (mode === 'reset') {
        await store.requestPasswordReset(email.trim());
        setNotice('If an account uses this address, we have emailed it a link to choose a new password. The link works once.');
      } else {
        const r = await store.signUp(email.trim(), password);
        if (r.needsConfirmation) setNotice('Check your email to confirm the address, then sign in.');
      }
    } catch (err) {
      setError(troubleOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto mt-10 max-w-sm">
      {asking && <InquiryDialog onClose={() => { setAsking(false); walkButton.current?.focus(); }} />}
      <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">{mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create an account' : 'Reset your password'}</h1>
      <p className="mt-1 text-sm text-slate-600">Assess a process from its sources through to delivery.</p>
      <div className="mt-6 space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        {mode === 'signup' && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm leading-6 text-slate-800" data-testid="signup-by-invitation">
            <p><span className="font-semibold">Sign-up is by invitation.</span> Use the email address your invitation was sent to.</p>
            <p className="mt-1">No invitation?{' '}
              <button type="button" ref={walkButton} onClick={() => setAsking(true)} className="font-semibold text-[#002C4B] underline underline-offset-2">Book a walkthrough</button>
              {' '}or{' '}<a href="/demo" className="font-semibold text-[#002C4B] underline underline-offset-2">explore the invoice sample</a>.
            </p>
          </div>
        )}
        {mode === 'reset' && <p className="text-sm leading-6 text-slate-600">Enter the address you sign in with. If you use Google or Microsoft to sign in, you have no password here: use that button instead.</p>}
        {providers.length > 0 && mode !== 'reset' && (
          <>
            <div className="space-y-2" role="group" aria-label="Sign in with Google or Microsoft">
              {providers.map(p => (
                <button key={p} type="button" onClick={() => withProvider(p)} disabled={busy || leaving !== null}
                  className="flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#002C4B]">
                  {leaving === p ? `Opening ${providerLabel(p)}…` : `Continue with ${providerLabel(p)}`}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500" aria-hidden="true">
              <span className="h-px flex-1 bg-slate-200" />or with email<span className="h-px flex-1 bg-slate-200" />
            </div>
          </>
        )}
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
          {mode !== 'reset' && <Field label="Password" type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required minLength={mode === 'signup' ? PASSWORD_MIN : undefined} value={password} onChange={e => setPassword(e.target.value)} hint={mode === 'signup' ? PASSWORD_HINT : undefined} />}
          {mode === 'signin' && (
            <p className="-mt-2 text-right text-sm"><button type="button" className="font-medium text-[#002C4B] underline-offset-2 hover:underline" onClick={() => switchTo('reset')}>Forgot password?</button></p>
          )}
          <ErrorNote message={error} />
          {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{notice}</p>}
          <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Email me a link'}</Button>
        </form>
      </div>
      <p className="mt-4 text-center text-sm text-slate-600">
        {mode === 'signin' ? 'New here?' : mode === 'signup' ? 'Already have an account?' : 'Remembered it?'}{' '}
        <button type="button" className="font-semibold text-[#002C4B] underline-offset-2 hover:underline" onClick={() => switchTo(mode === 'signin' ? 'signup' : 'signin')}>
          {mode === 'signin' ? 'Create an account' : 'Sign in'}
        </button>
      </p>
      <p className="mt-6 text-center text-xs leading-5 text-slate-500">
        By using Avala OS you agree to the <a href="/terms" className="font-medium text-slate-700 underline underline-offset-2 hover:text-[#002C4B]">Terms of service</a> and
        the <a href="/privacy" className="font-medium text-slate-700 underline underline-offset-2 hover:text-[#002C4B]">Privacy notice</a>.
      </p>
    </div>
  );
}
