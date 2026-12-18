// Settings → "Your name": how the person signed in, and, for each of their organizations with company sign-in, what
// it means for them (domain/site/companySignIn.ts, youLines): where it is required and reached, their password (and,
// once its owner confirmed a second factor, an authenticator app) is not needed for it. Nothing shows where there is
// no company sign-in, so the page is as before.
import React from 'react';
import type { JourneyStore } from '../store/types.ts';
import { youLines, type CompanySignInStatus } from '../../domain/site/companySignIn.ts';
import { CARD, cx } from '../ui.tsx';

export function HowYouSignIn({ store }: { store: JourneyStore }) {
  const [status, setStatus] = React.useState<CompanySignInStatus | null>(null);
  React.useEffect(() => {
    let live = true;
    store.companySignInStatus().then(s => { if (live) setStatus(s); }).catch(() => { /* nothing to say */ });
    return () => { live = false; };
  }, [store]);
  if (!status || !status.organizations.length) return null;
  return (
    <section className={cx(CARD, 'p-6')} data-testid="how-you-sign-in" aria-labelledby="how-you-sign-in-title">
      <h2 id="how-you-sign-in-title" className="font-display text-lg font-semibold text-slate-900">How you sign in</h2>
      <ul className="mt-2 space-y-1.5 text-sm leading-6 text-slate-700">
        {youLines(status).map(l => <li key={l}>{l}</li>)}
      </ul>
    </section>
  );
}
