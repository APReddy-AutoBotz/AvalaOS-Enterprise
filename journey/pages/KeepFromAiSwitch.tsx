// Settings → AI: "Keep what people type, say or note away from the AI" (the owner's yes to #383, choice 4A,
// 11 December 2026). A workspace admin switches it on or off; the database records who and when, and the line says
// so by name. Everyone in the workspace sees whether it is on. The server functions do the keeping
// (domain/ai/keepFromAi.ts); the words are in domain/ai/keepSwitch.ts. It is merged only once both migrations,
// keep_from_ai and keep_from_ai_who, are applied to the live database.
import React from 'react';
import type { JourneyStore, Workspace } from '../store/types.ts';
import { KEEP_SWITCH, keepStateLine, type KeepSetting } from '../../domain/ai/keepSwitch.ts';
import { whenWithZone } from '../../domain/site/when.ts';
import { Button, ErrorNote, troubleOf } from '../ui.tsx';

export function KeepFromAiSwitch({ store, workspace }: { store: JourneyStore; workspace: Workspace }) {
  const isAdmin = workspace.role === 'admin';
  const [setting, setSetting] = React.useState<KeepSetting | null | undefined>(undefined);
  const [names, setNames] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    let live = true;
    store.getKeepFromAi(workspace.id).then(s => { if (live) setSetting(s); }).catch(e => { if (live) { setSetting(null); setError(troubleOf(e)); } });
    // Names only, never an address: the line says who switched it by the name they go by in this workspace.
    store.listMembers(workspace.id).then(ms => { if (live) setNames(Object.fromEntries(ms.map(m => [m.userId, m.name]))); }).catch(() => undefined);
    return () => { live = false; };
  }, [store, workspace.id]);

  if (setting === undefined) return null;
  if (setting === null) return error ? <ErrorNote message={error} /> : null;

  const flip = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const next = await store.setKeepFromAi(workspace.id, !setting.on);
      setSetting(next);
      setNotice(next.on ? KEEP_SWITCH.nowOn : KEEP_SWITCH.nowOff);
    } catch (e) {
      setError(troubleOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-card" data-testid="keep-from-ai">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 id="keep-from-ai-title" className="font-display text-lg font-semibold text-slate-900">{KEEP_SWITCH.title}</h2>
        {isAdmin && (
          <Button variant={setting.on ? 'secondary' : 'primary'} role="switch" aria-checked={setting.on} aria-labelledby="keep-from-ai-title keep-from-ai-button"
            disabled={busy} onClick={flip}>
            <span id="keep-from-ai-button">{setting.on ? KEEP_SWITCH.turnOff : KEEP_SWITCH.turnOn}</span>
          </Button>
        )}
      </div>
      <p className="mt-2 text-sm font-medium text-slate-900" data-testid="keep-from-ai-state">
        {keepStateLine(setting, id => names[id], iso => whenWithZone(iso))}
      </p>
      <p className="mt-2 text-sm leading-6 text-slate-700">{KEEP_SWITCH.what}</p>
      <p className="mt-1 text-sm leading-6 text-slate-700" data-testid="keep-from-ai-still">{KEEP_SWITCH.stillWorks}</p>
      {!isAdmin && <p className="mt-2 text-xs text-slate-500">{KEEP_SWITCH.adminsOnly}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-emerald-700">{notice}</p>}
      {error && <div className="mt-3"><ErrorNote message={error} /></div>}
    </div>
  );
}
