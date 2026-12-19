// Settings → AI, for the platform owner only: what each AI provider has passed of the one list of measures it must
// pass before it is offered to workspaces (tranche 5, `domain/ai/measures.ts`; awaits the owner's decision, so nothing
// a customer sees changes). Not in the demo.
import React from 'react';
import type { JourneyStore, Workspace } from '../store/types.ts';
import { AI_PROVIDERS, type AiProvider } from '../../domain/ai/providers.ts';
import { measureRows, passDate, PROVIDER_MEASURES, standingLine } from '../../domain/ai/measures.ts';
import { CARD, cx } from '../ui.tsx';

export const MEASURES_INTRO = `Shown only to you as the platform owner. A provider is offered to workspaces once it has passed all ${PROVIDER_MEASURES.length} measures below. Until you decide on this list, the providers offered before it stay offered.`;

export function ProviderMeasures({ store, workspace }: { store: JourneyStore; workspace: Workspace }) {
  const [owner, setOwner] = React.useState(false);
  React.useEffect(() => {
    if (store.kind === 'demo' || workspace.role !== 'admin') return;
    store.canCreateOrganization().then(setOwner).catch(() => setOwner(false));
  }, [store, workspace.role]);
  if (!owner) return null;
  const providers = Object.keys(AI_PROVIDERS) as AiProvider[];
  return (
    <section className={cx(CARD, 'p-6')} data-testid="provider-measures" aria-labelledby="provider-measures-h">
      <h2 id="provider-measures-h" className="font-display text-lg font-semibold text-slate-900">What each AI provider has passed</h2>
      <p className="mt-2 text-sm leading-6 text-slate-700">{MEASURES_INTRO}</p>
      <ul className="mt-4 space-y-4">
        {providers.map(p => (
          <li key={p} data-testid={`provider-measures-${p}`}>
            <h3 className="text-sm font-semibold text-slate-900">{AI_PROVIDERS[p].label}</h3>
            <p className="mt-0.5 text-xs leading-5 text-slate-600" data-testid="provider-standing">{standingLine(p)}</p>
            <ul className="mt-1.5 grid gap-x-4 gap-y-0.5 text-xs text-slate-700 sm:grid-cols-2">
              {measureRows(p).map(({ measure, pass }) => (
                <li key={measure.id} title={`${measure.covers}. ${measure.run}. Target: ${measure.target}.`}>
                  <span className="font-medium">{measure.name}:</span>{' '}
                  {pass ? <span className="text-emerald-800">passed {passDate(pass.date)}{pass.run ? `, run ${pass.run}` : ''}</span> : <span className="text-slate-500">to run</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
