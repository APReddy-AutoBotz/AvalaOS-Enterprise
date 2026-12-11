// Two-step sign-in required by an organization (round 2, block 2 of claude/review-and-overnight-round-2-12-dec.md).
// - `useSetupFirst`: whether the signed-in person must set up an authenticator app before anything else opens.
// - `SetupFirst`: that page: why, the setup card, and Sign out. Nothing of the product loads behind it.
// - `RequireTwoStep`, in Settings → You for the organization's owner: require it of everyone, or stop.
// The wall is the database's (migration two_step_required); these screens only say what it does. Every line is in
// domain/site/twoStepRequired.ts.
import React from 'react';
import type { JourneyStore } from '../store/types.ts';
import { NO_REQUIREMENT, REQUIRED, requiredTrouble, setupFirst, type TwoStepStatus } from '../../domain/site/twoStepRequired.ts';
import { whenWithZone } from '../../domain/site/when.ts';
import { Button, CARD, cx, ErrorNote, troubleOf } from '../ui.tsx';
import { TwoStepCard } from './TwoStepSignIn.tsx';

const sayTrouble = (e: unknown) => requiredTrouble(e) ?? troubleOf(e);

/**
 * For a signed-in person: the names of the organizations that require two-step sign-in when the person has no
 * authenticator app (the setup comes first), null when nothing is required of them, undefined while it is read.
 * Anything that cannot be read requires nothing here: the database still refuses what it must.
 */
export function useSetupFirst(store: JourneyStore, meId: string | null): { names: string[] | null | undefined; check: () => void } {
  const [names, setNames] = React.useState<string[] | null | undefined>(undefined);
  const check = React.useCallback(() => {
    if (!meId) { setNames(null); return; }
    Promise.all([store.twoStepStatus().catch(() => NO_REQUIREMENT), store.listTwoStep().catch(() => [])])
      .then(([status, apps]) => setNames(setupFirst(status, apps.length)));
  }, [store, meId]);
  React.useEffect(() => { setNames(undefined); check(); }, [check]);
  return { names, check };
}

/** The page a person in a requiring organization sees first when they have no authenticator app. */
export function SetupFirst({ store, names, onDone }: { store: JourneyStore; names: string[]; onDone: () => void }) {
  return (
    <div className="mx-auto max-w-xl" data-testid="two-step-setup-first">
      <h1 className="font-display text-2xl font-semibold text-slate-900">{REQUIRED.setupTitle}</h1>
      <p className="mt-2 text-sm leading-6 text-slate-700">{REQUIRED.setupWhy(names)}</p>
      <div className="mt-6"><TwoStepCard store={store} onChanged={onDone} /></div>
      <div className="mt-4"><Button variant="secondary" onClick={() => void store.signOut()}>{REQUIRED.setupSignOut}</Button></div>
    </div>
  );
}

/** Settings → You, for the owner of the workspace's organization: two-step sign-in for everyone in it. */
export function RequireTwoStep({ store, organizationId }: { store: JourneyStore; organizationId: string | undefined }) {
  const [status, setStatus] = React.useState<TwoStepStatus | null>(null);
  const [apps, setApps] = React.useState(0);
  const [asking, setAsking] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(() => Promise.all([store.twoStepStatus().catch(() => NO_REQUIREMENT), store.listTwoStep().catch(() => [])])
    .then(([s, a]) => { setStatus(s); setApps(a.length); }), [store]);
  React.useEffect(() => { void load(); }, [load]);

  const org = status?.organizations.find(o => o.id === organizationId && o.owner);
  if (!org) return null;
  // Only an owner who has an app and signed in with its code may change it; the database checks the same.
  const ready = apps > 0 && status?.level === 'aal2';
  const change = async () => {
    setBusy(true); setError(null);
    try { await store.setTwoStepRequired(org.id, !org.required); setAsking(false); await load(); } catch (e) { setError(sayTrouble(e)); } finally { setBusy(false); }
  };
  return (
    <div className={cx(CARD, 'mt-6 p-6')} data-testid="two-step-required">
      <h2 className="font-display text-lg font-semibold text-slate-900">{REQUIRED.settingTitle(org.name)}</h2>
      <p className="mt-2 text-sm font-medium text-slate-900" data-testid="two-step-required-state">
        {org.required ? REQUIRED.settingOn(org.setAt ? whenWithZone(org.setAt) : 'now') : REQUIRED.settingOff}
      </p>
      {!ready ? (
        <p className="mt-2 text-sm leading-6 text-slate-700" data-testid="two-step-required-own-first">{REQUIRED.ownFirst}</p>
      ) : asking ? (
        <div className="mt-3">
          <p className="text-sm leading-6 text-slate-700">{org.required ? REQUIRED.stopWhat : REQUIRED.whatChanges}</p>
          <div className="mt-3 flex gap-2">
            <Button disabled={busy} onClick={() => void change()}>{org.required ? REQUIRED.confirmStop : REQUIRED.confirmRequire}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => { setAsking(false); setError(null); }}>{REQUIRED.cancel}</Button>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          {!org.required && <p className="mb-3 text-sm leading-6 text-slate-700">{REQUIRED.whatChanges}</p>}
          <Button variant="secondary" onClick={() => setAsking(true)}>{org.required ? REQUIRED.stopRequiring : REQUIRED.require}</Button>
        </div>
      )}
      <ErrorNote message={error} />
    </div>
  );
}

/** Settings → You: the person's own two-step sign-in, then, for the owner, the organization's setting below it. */
export function YouTwoStep({ store, organizationId }: { store: JourneyStore; organizationId: string | undefined }) {
  // Turning one's own on (or removing it) changes what the owner may do, so the setting reads again.
  const [round, setRound] = React.useState(0);
  return (
    <>
      <TwoStepCard store={store} onChanged={() => setRound(n => n + 1)} />
      <RequireTwoStep key={round} store={store} organizationId={organizationId} />
    </>
  );
}
