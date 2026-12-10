import React from 'react';
import { allowanceLeft, estimateLine, readingEstimate, sizeOf, type SourceSize } from '../../domain/extract/estimate.ts';
import type { JourneyStore } from '../store/types.ts';
import { cx } from '../ui.tsx';

// Before a reading starts: about how many tokens it will use, and what is left of this month's allowance
// (domain/extract/estimate.ts). It never stops a reading. The passages of a source do not change once it is stored,
// so their size is kept for the page; the allowance is read again when the line first shows, alone (round 2,
// 11 December 2026: `getAiAllowance`, one call, in place of the month's usage rows page by page).
const sizes = new Map<string, Promise<SourceSize | null>>();
function sizeOfSource(store: JourneyStore, id: string): Promise<SourceSize | null> {
  let p = sizes.get(id);
  if (!p) {
    p = store.getSourceSegments(id).then(sizeOf, () => null);
    sizes.set(id, p);
    p.then(s => { if (!s) sizes.delete(id); });
  }
  return p;
}

export function ReadingEstimate({ store, workspaceId, sourceIds, extra = [] }: {
  store: JourneyStore; workspaceId: string; sourceIds: readonly string[];
  /** Text read with the sources that is not stored yet (Discovery's waiting answers). */
  extra?: readonly SourceSize[];
}) {
  const [read, setRead] = React.useState<SourceSize[] | null>(null);
  const [left, setLeft] = React.useState<number | null>(null);
  const key = [...sourceIds].sort().join(',');
  React.useEffect(() => {
    let live = true;
    setRead(null);
    Promise.all(sourceIds.map(id => sizeOfSource(store, id))).then(all => {
      // A source whose passages could not be read leaves the line out rather than understating it.
      if (live) setRead(all.every(Boolean) ? (all as SourceSize[]) : null);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, store]);
  React.useEffect(() => {
    let live = true;
    store.getAiAllowance(workspaceId).then(a => { if (live) setLeft(allowanceLeft(a)); }, () => {});
    return () => { live = false; };
  }, [store, workspaceId]);
  const e = read ? readingEstimate([...read, ...extra]) : null;
  if (!e) return null;
  const { text, tone } = estimateLine(e, left);
  return (
    <p data-testid="reading-estimate" role="note"
      className={cx('text-sm', tone === 'plain' ? 'text-slate-600' : 'rounded-lg bg-amber-50 px-3 py-2 text-amber-950')}>
      {text}
    </p>
  );
}
