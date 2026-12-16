// Finding a step on the map (block 1 of the review of 12 December 2026's second pass): a search above a long map on
// Flows, and the outline that marks the step found. The rule is domain/flowchart/find.ts; the map itself is unchanged.
import React from 'react';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import type { FlowPicture } from '../../domain/flowchart/svg.ts';
import { FIND_FROM, FIND_WORDS as W, findSteps } from '../../domain/flowchart/find.ts';

/** The search; `onFound` gets the step picked, or null when cleared. */
export function FindStep({ model, picture, found, onFound }: { model: ProcessModel; picture: FlowPicture; found: string | null; onFound: (id: string | null) => void }) {
  const [typed, setTyped] = React.useState('');
  const r = React.useMemo(() => findSteps(model, picture.places, typed), [model, picture, typed]);
  if (model.steps.length < FIND_FROM) return null;
  const pick = (id: string) => onFound(id);
  const picked = found ? picture.places.find(p => p.id === found) : undefined;
  const pickedName = found ? model.steps.find(s => s.id === found)?.name : undefined;
  return (
    <div className="space-y-2" data-testid="find-step">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="find-step-input" className="text-sm font-semibold text-slate-700">{W.label}</label>
        <input id="find-step-input" type="search" value={typed} placeholder={W.placeholder} autoComplete="off"
          onChange={e => { setTyped(e.target.value); if (!e.target.value.trim()) onFound(null); }}
          onKeyDown={e => { if (e.key === 'Enter' && r.found[0]) { e.preventDefault(); pick(r.found[0].id); } }}
          className="min-h-9 w-full max-w-md rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-[#002C4B] focus:outline-none focus:ring-2 focus:ring-[#002C4B]/30 pointer-coarse:min-h-11" />
        {(typed || found) && <button type="button" className="text-sm font-semibold text-[#002C4B] hover:underline pointer-coarse:min-h-11" onClick={() => { setTyped(''); onFound(null); }}>{W.clear}</button>}
      </div>
      {typed.trim() && (r.total === 0
        ? <p className="text-sm text-slate-600" role="status" data-testid="find-none">{W.none(typed)}</p>
        : (
          <ul className="flex flex-wrap gap-1.5" aria-label="Steps found" data-testid="find-results">
            {r.found.map(f => (
              <li key={f.id}>
                <button type="button" onClick={() => pick(f.id)} aria-pressed={found === f.id}
                  className={`max-w-xs truncate rounded-md px-2 py-1 text-left text-sm ring-1 ring-inset pointer-coarse:min-h-11 ${found === f.id ? 'bg-amber-50 ring-amber-500 text-slate-900' : 'bg-white ring-slate-300 text-slate-800 hover:ring-[#002C4B]'}`}
                  title={f.role ? `${f.name} (${f.role})` : f.name}>
                  {f.no ? <span className="mr-1 font-semibold tabular-nums">{f.no}</span> : null}{f.name}
                </button>
              </li>
            ))}
            {r.total > r.found.length && <li className="self-center text-sm text-slate-600">{W.more(r.total - r.found.length)}</li>}
          </ul>
        ))}
      {picked && pickedName && <p className="text-sm text-slate-700" role="status" data-testid="find-shown">{W.shown(picked.no, pickedName)}</p>}
    </div>
  );
}

/** The outline over the step found, placed in the picture's own proportions, and brought into view when it changes. */
/** `pick` counts the picks, so picking the same step again brings it into view again (the page may have moved). */
export function FoundOutline({ picture, found, pick = 0 }: { picture: FlowPicture; found: string | null; pick?: number }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const p = found ? picture.places.find(x => x.id === found) : undefined;
  React.useEffect(() => { if (p) ref.current?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' }); }, [p, pick]);
  if (!p) return null;
  const pad = 6;
  return (
    <span ref={ref} aria-hidden data-testid="found-step" className="pointer-events-none absolute rounded-xl ring-4 ring-amber-500"
      style={{ left: `${((p.x - pad) / picture.width) * 100}%`, top: `${((p.y - pad) / picture.height) * 100}%`, width: `${((p.w + pad * 2) / picture.width) * 100}%`, height: `${((p.h + pad * 2) / picture.height) * 100}%` }} />
  );
}
