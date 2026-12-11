// One way for every screen that saves the stored decisions (a person's choices of approach for steps, the costs, the
// maps' shape) to save them without overwriting someone else's silently (overnight plan, round 2 of 10 to 11
// December 2026, block 1): the Assessment stage and the decided-approach panel on Documents. The decisions and the
// stamp of the row they came from are read together, so the screen never saves on decisions older than its stamp; a
// save names that stamp; a refusal reads theirs, shows them, and keeps mine to put over theirs or to drop. Rules in
// domain/docs/decisionsChange.ts and readStamp.ts; the panel is SaveConflict.
import React from 'react';
import type { Decisions } from '../../domain/assess/decisions.ts';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { CHANGED_MEANWHILE } from '../../domain/docs/readStamp.ts';
import { DECISIONS_WORDS, decisionsChanged, mineOverTheirs, stepNamer } from '../../domain/docs/decisionsChange.ts';
import { StoreError, type AssessmentStamp, type JourneyStore } from '../store/types.ts';
import { SaveConflict } from './SaveConflict.tsx';

/** A refused save: what I read, what I saved, what they had saved meanwhile, and the stamp of theirs. */
export interface DecisionsRefusal { read: Decisions; mine: Decisions; theirs: Decisions; stamp: AssessmentStamp | null }

/** How a screen writes the decisions: its own `saveAssessment` call, given the stamp to name when there is one. */
export type WriteDecisions = (decisions: Decisions, stamp: { read?: AssessmentStamp | null }) => Promise<AssessmentStamp | void>;

export function useDecisionsStamp(store: JourneyStore, processId: string, take: (d: Decisions) => void, failed?: (e: unknown) => void) {
  // undefined: a store that cannot tell, or not read yet, so nothing is checked (as before).
  const [stamp, setStamp] = React.useState<AssessmentStamp | null | undefined>(undefined);
  const [refusal, setRefusal] = React.useState<DecisionsRefusal | null>(null);
  const [busy, setBusy] = React.useState(false);
  const takeRef = React.useRef(take);
  takeRef.current = take;
  const failedRef = React.useRef(failed);
  failedRef.current = failed;
  React.useEffect(() => {
    let live = true;
    // A store without the stamp, or a failed read: the decisions alone, as before, and nothing is checked.
    const plain = () => store.getAssessmentDecisions(processId).then(d => { if (live) takeRef.current(d); }).catch(e => { if (live) failedRef.current?.(e); });
    if (store.getAssessmentRead) store.getAssessmentRead(processId).then(r => { if (live) { setStamp(r.stamp); takeRef.current(r.decisions); } }).catch(() => plain());
    else void plain();
    return () => { live = false; };
  }, [store, processId]);

  /**
   * Saves `next`, made from `read`, naming the stamp; or, with `over`, puts my change on top of theirs and names their
   * stamp. Gives back what was saved and what it replaced; null when it was refused (theirs are then on the screen and
   * the refusal is shown). Any other failure is thrown, for the screen's own words.
   */
  const save = async (read: Decisions, next: Decisions, write: WriteDecisions, over?: DecisionsRefusal): Promise<{ saved: Decisions; before: Decisions } | null> => {
    const at = over ? over.stamp : stamp;
    const before = over ? over.theirs : read;
    const payload = over ? mineOverTheirs(over.read, over.mine, over.theirs) : next;
    setBusy(true);
    try {
      const saved = await write(payload, at !== undefined ? { read: at } : {});
      if (saved && at !== undefined) setStamp(saved);
      setRefusal(null);
      return { saved: payload, before };
    } catch (e) {
      if (e instanceof StoreError && e.code === CHANGED_MEANWHILE && store.getAssessmentRead) {
        const now = await store.getAssessmentRead(processId).catch(() => null);
        if (now) {
          setStamp(now.stamp);
          takeRef.current(now.decisions);
          setRefusal({ read: before, mine: payload, theirs: now.decisions, stamp: now.stamp });
          return null;
        }
      }
      throw e;
    } finally { setBusy(false); }
  };
  return { stamp, refusal, busy, save, dismiss: () => setRefusal(null) };
}

/** The refusal in words: what they changed, what I changed, and the two ways on. */
export function DecisionsConflictNote({ refusal, model, busy, onSaveMine, onTakeTheirs }: {
  refusal: DecisionsRefusal; model: ProcessModel; busy: boolean; onSaveMine?: () => void; onTakeTheirs: () => void;
}) {
  const name = React.useMemo(() => stepNamer(model), [model]);
  const theirs = decisionsChanged(refusal.read, refusal.theirs, name);
  const mine = decisionsChanged(refusal.read, refusal.mine, name);
  const lines = (l: string[]) => (l.length ? <ul className="list-disc space-y-0.5 pl-5">{l.map(x => <li key={x}>{x}</li>)}</ul> : <p>{DECISIONS_WORDS.nothing}</p>);
  return (
    <SaveConflict theirsLabel={DECISIONS_WORDS.theirs} mine={lines(mine)} busy={busy} onSaveMine={onSaveMine} onTakeTheirs={onTakeTheirs}>
      {lines(theirs)}
    </SaveConflict>
  );
}
