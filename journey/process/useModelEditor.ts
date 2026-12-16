// Edits to the Process Model: each is an operation from domain/processModel/patch.ts, applied to
// the working draft (started on the first edit), shown at once, and saved as a JSON Patch.
// Saves run one at a time so each carries the sequence number of the one before. When the server
// says the draft moved on (409), the draft is reloaded and the operation is run again once.
import { troubleWords } from '../../domain/site/trouble.ts';
import { answeredMeanwhile, answeringCount, meanwhileLine } from '../../domain/questions/meanwhile.ts';
import React from 'react';
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { ModelOpError, type OpResult } from '../../domain/processModel/patch.ts';
import { StoreError, type JourneyStore } from '../store/types.ts';
import { answeredIn, historyLine, stampAnswered, type Op } from '../../domain/questions/answered.ts';
import { editedMeanwhile, editedMeanwhileLine } from '../../domain/processModel/editedMeanwhile.ts';

export type ModelOp = (m: ProcessModel) => OpResult;

export interface ModelEditor {
  model: ProcessModel;
  saving: boolean;
  error: string | null;
  clearError(): void;
  /** Applies an edit; resolves true when it was saved. */
  apply(op: ModelOp, summary: string): Promise<boolean>;
  /** The last saved edit, for showing what it changed downstream. */
  lastChange: LastChange | null;
}
export interface LastChange { before: ProcessModel; after: ProcessModel; summary: string; at: number }

interface Draft { revisionId: string; seq: number; model: ProcessModel }

/**
 * `plainFailures` (night 2, item 1): a failed save says in the one set of plain words (`troubleWords`,
 * domain/site/trouble.ts) that the server could not be reached, the session ended, someone changed it first or access
 * is gone. The screens that ask for it are the second chat's; the others keep the server's own words as before.
 */
export function useModelEditor(store: JourneyStore, processId: string, initial: { model: ProcessModel; working: { id: string; seq: number } | null }, onSaved: () => void, options: { plainFailures?: boolean } = {}): ModelEditor {
  const failed = (e: unknown) => (options.plainFailures ? troubleWords(e) : (e as Error).message);
  const [model, setModel] = React.useState(initial.model);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [lastChange, setLastChange] = React.useState<LastChange | null>(null);
  const draft = React.useRef<Draft | null>(initial.working ? { revisionId: initial.working.id, seq: initial.working.seq, model: initial.model } : null);
  const queue = React.useRef<Promise<unknown>>(Promise.resolve());
  const pending = React.useRef(0);
  // Who is editing, by id: an edit that answers or sets aside a question records it (3.1). Never an email address.
  const me = React.useRef<string | null>(null);
  React.useEffect(() => { let live = true; store.currentUser().then(u => { if (live) me.current = u?.id ?? null; }).catch(() => {}); return () => { live = false; }; }, [store]);

  // Adopt a model loaded by the page (for example after History or approval) when nothing is pending.
  React.useEffect(() => {
    if (pending.current > 0) return;
    setModel(initial.model);
    draft.current = initial.working ? { revisionId: initial.working.id, seq: initial.working.seq, model: initial.model } : null;
  }, [initial.model, initial.working?.id, initial.working?.seq]);

  const ensureDraft = async (fresh = false): Promise<Draft> => {
    if (draft.current && !fresh) return draft.current;
    const d = await store.startDraft(processId);
    draft.current = { revisionId: d.revisionId, seq: d.seq, model: d.model };
    return draft.current;
  };

  const run = async (edit: ModelOp, summary: string): Promise<boolean> => {
    if (!me.current) me.current = await store.currentUser().then(u => u?.id ?? null).catch(() => null);
    const op = stampAnswered(edit, { by: me.current, at: new Date().toISOString() });
    let d: Draft;
    try { d = await ensureDraft(); } catch (e) { setError(failed(e)); return false; }
    for (let attempt = 0; attempt < 2; attempt++) {
      let r: OpResult;
      try { r = op(d.model); } catch (e) {
        setError(e instanceof ModelOpError ? e.message : 'This change could not be made.');
        return false;
      }
      if (r.patch.length === 0) return true;
      setModel(r.model);
      // History names the questions an edit answered and how (3.3).
      const line = historyLine(summary, answeredIn(d.model, r.model), (edit as Op).how);
      try {
        const { seq } = await store.savePatch(d.revisionId, d.seq, r.patch, 'user', line);
        draft.current = { revisionId: d.revisionId, seq, model: r.model };
        setLastChange({ before: d.model, after: r.model, summary: line, at: Date.now() });
        return true;
      } catch (e) {
        if (e instanceof StoreError && e.status === 409 && attempt === 0) {
          const seen = d.model;
          try { d = await ensureDraft(true); } catch (again) { setError(failed(again)); setModel(seen); return false; }
          // Someone else answered or set aside the same question in between (readiness 1.4): theirs stands, and
          // the person is shown it, rather than a second answer written over the first.
          const taken = answeredMeanwhile(seen, d.model, edit);
          if (taken.length) { setError(meanwhileLine(taken, answeringCount(seen, edit))); setModel(d.model); return false; }
          const moved = editedMeanwhile(seen, d.model, edit); if (moved.length) { setError(editedMeanwhileLine(moved)); setModel(d.model); return false; }
          continue;
        }
        setError(failed(e));
        try { const again = await ensureDraft(true); setModel(again.model); } catch { setModel(d.model); }
        return false;
      }
    }
    return false;
  };

  const apply = (op: ModelOp, summary: string) => {
    pending.current++;
    setSaving(true);
    setError(null);
    const p = queue.current.then(() => run(op, summary)).finally(() => {
      pending.current--;
      if (pending.current === 0) { setSaving(false); onSaved(); }
    });
    queue.current = p.catch(() => undefined);
    return p;
  };

  return { model, saving, error, clearError: () => setError(null), apply, lastChange };
}
