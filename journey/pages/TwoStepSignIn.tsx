// Two-step sign-in with an authenticator app (overnight plan of 11 December 2026, first chat, block 1; plan
// claude/plan-two-step-sign-in-11-dec.md, pull request 1 of 3): offered to everyone, forced on nobody.
// - `TwoStepCard`, in Settings → You: set it up (the QR picture Supabase returns and the key to type, shown once),
//   confirm with one code, then "On since …" with Remove, which needs a current code.
// - `CodeStep`, at sign-in: when the session has a confirmed app and no code yet, before any page of the product.
// The rules and every line are in domain/site/twoStep.ts. The key lives in this page's state only while it is shown:
// it is never logged, stored or shown again.
import React from 'react';
import type { JourneyStore, TwoStepFactor, TwoStepSetup } from '../store/types.ts';
import { cleanCode, codeTrouble, TWO_STEP } from '../../domain/site/twoStep.ts';
import { whenWithZone } from '../../domain/site/when.ts';
import { Button, CARD, cx, ErrorNote, troubleOf } from '../ui.tsx';

const INPUT = 'mt-1.5 block w-40 rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-[0.3em] text-slate-900 focus:border-[#002C4B] focus:outline-none focus:ring-2 focus:ring-[#002C4B]/20 disabled:bg-slate-50';
const sayTrouble = (e: unknown) => codeTrouble(e) ?? troubleOf(e);

/** The six-digit field, shared by setup, removal and the sign-in step. */
function CodeField({ id, value, onChange, disabled }: { id: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <>
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">{TWO_STEP.codeLabel}</label>
      <input id={id} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={9} value={value} disabled={disabled}
        onChange={e => onChange(e.target.value)} className={INPUT} />
    </>
  );
}

export function TwoStepCard({ store, onChanged }: { store: JourneyStore; /** Called once it is turned on or removed, so a page can check again what it needs. */ onChanged?: () => void }) {
  const [factors, setFactors] = React.useState<TwoStepFactor[] | null>(null);
  const [setup, setSetup] = React.useState<TwoStepSetup | null>(null);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  // An unfinished setup is dropped when the page is left; a later "Set it up" drops any left over too.
  const pending = React.useRef<string | null>(null);

  const load = React.useCallback(() => store.listTwoStep().then(setFactors, e => { setFactors([]); setError(troubleOf(e)); }), [store]);
  React.useEffect(() => { void load(); }, [load]);
  React.useEffect(() => () => { if (pending.current) void store.cancelTwoStep(pending.current).catch(() => undefined); }, [store]);

  const act = async (f: () => Promise<void>) => {
    setBusy(true); setError(null); setNotice(null);
    try { await f(); } catch (e) { setError(sayTrouble(e)); } finally { setBusy(false); }
  };
  const typed = cleanCode(code);
  const start = () => act(async () => {
    const s = await store.startTwoStep();
    pending.current = s.factorId;
    setSetup(s); setCode('');
  });
  const confirm = () => act(async () => {
    if (!setup || !typed) return;
    await store.confirmTwoStep(setup.factorId, typed);
    pending.current = null;
    setSetup(null); setCode('');
    await load();
    setNotice(TWO_STEP.turnedOn);
    onChanged?.();
  });
  const cancel = () => act(async () => {
    if (setup) await store.cancelTwoStep(setup.factorId);
    pending.current = null;
    setSetup(null); setCode('');
  });
  const remove = () => act(async () => {
    if (!removing || !typed) return;
    await store.removeTwoStep(removing, typed);
    setRemoving(null); setCode('');
    await load();
    setNotice(TWO_STEP.removed);
    onChanged?.();
  });

  const on = (factors ?? []).length > 0;
  return (
    <div className={cx(CARD, 'p-6')} data-testid="two-step">
      <h2 className="font-display text-lg font-semibold text-slate-900">{TWO_STEP.title}</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600">{TWO_STEP.why}</p>
      {factors === null ? null : on ? (
        <div className="mt-4 space-y-3">
          {factors.map(f => (
            <div key={f.id} className="flex flex-wrap items-center gap-3">
              <p className="text-sm font-medium text-slate-900" data-testid="two-step-state">{TWO_STEP.on(whenWithZone(f.createdAt))}</p>
              {removing !== f.id && <Button variant="secondary" disabled={busy} onClick={() => { setRemoving(f.id); setCode(''); setError(null); setNotice(null); }}>{TWO_STEP.remove}</Button>}
            </div>
          ))}
          {removing && (
            <form className="mt-2" onSubmit={e => { e.preventDefault(); void remove(); }}>
              <p className="mb-2 text-sm text-slate-700">{TWO_STEP.removeAsk}</p>
              <CodeField id="two-step-remove-code" value={code} onChange={v => { setCode(v); setError(null); }} disabled={busy} />
              {code && !typed && <p className="mt-1 text-sm text-slate-600">{TWO_STEP.shape}</p>}
              <div className="mt-3 flex gap-2">
                <Button type="submit" disabled={busy || !typed}>{TWO_STEP.removeConfirm}</Button>
                <Button variant="secondary" disabled={busy} onClick={() => { setRemoving(null); setCode(''); setError(null); }}>{TWO_STEP.cancel}</Button>
              </div>
            </form>
          )}
        </div>
      ) : setup ? (
        <form className="mt-4" onSubmit={e => { e.preventDefault(); void confirm(); }}>
          <p className="text-sm leading-6 text-slate-700">{TWO_STEP.scan}</p>
          <img src={setup.qrCode} alt="QR code to scan with an authenticator app" className="mt-3 h-44 w-44 rounded-lg border border-slate-200 bg-white p-2" data-testid="two-step-qr" />
          <p className="mt-3 text-sm font-medium text-slate-800">{TWO_STEP.keyLabel}</p>
          <code className="mt-1 block break-all rounded-lg bg-slate-100 px-3 py-2 font-mono text-sm text-slate-900" data-testid="two-step-key">{setup.secret}</code>
          <p className="mt-1 text-xs text-slate-500">{TWO_STEP.keyOnce}</p>
          <div className="mt-4"><CodeField id="two-step-setup-code" value={code} onChange={v => { setCode(v); setError(null); }} disabled={busy} /></div>
          {code && !typed && <p className="mt-1 text-sm text-slate-600">{TWO_STEP.shape}</p>}
          <div className="mt-3 flex gap-2">
            <Button type="submit" disabled={busy || !typed}>{TWO_STEP.turnOn}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void cancel()}>{TWO_STEP.cancel}</Button>
          </div>
        </form>
      ) : (
        <div className="mt-4">
          <p className="text-sm font-medium text-slate-900" data-testid="two-step-state">{TWO_STEP.off}</p>
          <p className="mt-2 text-sm leading-6 text-slate-700" data-testid="two-step-lost-phone">{TWO_STEP.lostPhone}</p>
          <div className="mt-3"><Button disabled={busy} onClick={() => void start()}>{TWO_STEP.setUp}</Button></div>
        </div>
      )}
      {notice && <p role="status" className="mt-3 text-sm text-emerald-700">{notice}</p>}
      <ErrorNote message={error} />
    </div>
  );
}

/** At sign-in, after the password or a provider: the code, before anything of the product. */
export function CodeStep({ store }: { store: JourneyStore }) {
  const [factors, setFactors] = React.useState<TwoStepFactor[] | null>(null);
  const [which, setWhich] = React.useState('');
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    let live = true;
    store.listTwoStep().then(f => { if (live) { setFactors(f); setWhich(f[0]?.id ?? ''); } }, e => { if (live) { setFactors([]); setError(troubleOf(e)); } });
    return () => { live = false; };
  }, [store]);
  const typed = cleanCode(code);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!typed || !which) return;
    setBusy(true); setError(null);
    try { await store.signInCode(which, typed); } catch (x) { setError(sayTrouble(x)); setCode(''); } finally { setBusy(false); }
  };
  return (
    <div className="mx-auto mt-10 max-w-sm" data-testid="code-step">
      <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">{TWO_STEP.stepTitle}</h1>
      <p className="mt-1 text-sm leading-6 text-slate-600">{TWO_STEP.stepWhy}</p>
      <form onSubmit={submit} className="mt-6 space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        {factors && factors.length > 1 && (
          <div>
            <label htmlFor="code-step-app" className="block text-sm font-medium text-slate-800">{TWO_STEP.whichApp}</label>
            <select id="code-step-app" value={which} onChange={e => setWhich(e.target.value)} className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {factors.map(f => <option key={f.id} value={f.id}>{f.name ?? TWO_STEP.title}</option>)}
            </select>
          </div>
        )}
        <div>
          <CodeField id="code-step-code" value={code} onChange={v => { setCode(v); setError(null); }} disabled={busy || factors === null} />
          {code && !typed && <p className="mt-1 text-sm text-slate-600">{TWO_STEP.shape}</p>}
        </div>
        <ErrorNote message={error} />
        <Button type="submit" disabled={busy || !typed || !which}>{TWO_STEP.stepConfirm}</Button>
      </form>
      <button type="button" onClick={() => void store.signOut()} className="mt-4 text-sm font-semibold text-[#002C4B] underline-offset-2 hover:underline">{TWO_STEP.otherAccount}</button>
    </div>
  );
}
