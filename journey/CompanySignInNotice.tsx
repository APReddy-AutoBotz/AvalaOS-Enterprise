// Company sign-in (single sign-on; domain/site/companySignIn.ts) once a person is signed in: after a sign-in through a
// company's provider, the invitations this account may take are taken up and the workspaces read again; and while an
// organization of theirs requires its company account and this session did not come through it, a line above every
// page says why its workspaces are not shown, and how to reach them. Nothing shows where there is no company sign-in.
import React from 'react';
import type { JourneyStore } from './store/types.ts';
import { outOfReach, outOfReachLine, type CompanySignInStatus } from '../domain/site/companySignIn.ts';

export function useCompanySignIn(store: JourneyStore, meId: string | null, reload: () => Promise<void>): CompanySignInStatus | null {
  const [status, setStatus] = React.useState<CompanySignInStatus | null>(null);
  React.useEffect(() => {
    if (!meId) { setStatus(null); return; }
    let live = true;
    (async () => {
      const s = await store.companySignInStatus().catch(() => null);
      if (!live) return;
      setStatus(s);
      if (s?.session === 'company') {
        const taken = await store.takeCompanyInvitations().catch(() => 0);
        if (live && taken > 0) await reload().catch(() => { /* the list is read again on the next visit */ });
      }
    })();
    return () => { live = false; };
  }, [store, meId, reload]);
  return status;
}

export function CompanySignInNotice({ store, status }: { store: JourneyStore; status: CompanySignInStatus | null }) {
  const orgs = outOfReach(status);
  if (!orgs.length) return null;
  return (
    <div data-testid="company-sign-in-notice" role="note" className="border-b border-amber-200 bg-amber-50 px-6 py-2.5 text-center text-sm text-amber-950">
      {outOfReachLine(orgs)}{' '}
      <button type="button" onClick={() => { void store.signOut(); }} className="font-semibold underline underline-offset-2">Sign out</button>
    </div>
  );
}
