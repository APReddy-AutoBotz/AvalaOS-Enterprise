// When a person's save is refused because someone else changed the same thing first (overnight plan of 10 December
// 2026, block 1; rule in domain/docs/readStamp.ts): the one rule's words for it (domain/site/trouble.ts), the other
// person's version to compare, and two ways on: save mine over it, or take theirs. What the person typed stays where
// it was until they choose. Used by Documents, Flows and Work items.
import React from 'react';
import { Button } from '../ui.tsx';
import { TROUBLE_WORDS } from '../../domain/site/trouble.ts';
import { THEIRS_WORDS } from '../../domain/docs/readStamp.ts';

export function SaveConflict({ theirsLabel, children, mine, onSaveMine, onTakeTheirs, busy = false }: {
  /** What their version is, in a few words ("Their version of this section:"). */
  theirsLabel: string;
  /** Their version, as the screen shows it. */
  children?: React.ReactNode;
  /** Mine, when the screen does not already show it (a work item's edit form has closed). */
  mine?: React.ReactNode;
  onSaveMine?: () => void;
  onTakeTheirs: () => void;
  busy?: boolean;
}) {
  return (
    <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-950" data-testid="save-conflict">
      <p>{TROUBLE_WORDS.changed}</p>
      <p className="font-medium">{theirsLabel}</p>
      {children && <div className="rounded-md bg-white px-3 py-2 text-slate-800" data-testid="theirs">{children}</div>}
      {mine && <><p className="font-medium">Yours:</p><div className="rounded-md bg-white px-3 py-2 text-slate-800" data-testid="mine">{mine}</div></>}
      <div className="flex flex-wrap gap-2">
        {onSaveMine && <Button onClick={onSaveMine} disabled={busy}>{THEIRS_WORDS.saveMine}</Button>}
        <Button variant="secondary" onClick={onTakeTheirs} disabled={busy}>{THEIRS_WORDS.takeTheirs}</Button>
      </div>
    </div>
  );
}
