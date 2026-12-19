// The "process owner" cases (calls' readiness plan, section 4, the targeted case; calls' accuracy plan, 9 December
// 2026): four made-up calls on the HR onboarding draft D3. O1 says only a task's owner ("owns scheduling the
// orientation meetings"), O2 only the process's owner, O3 both, and O4 a task's owner and that nobody said who owns
// the process (the review chat's walk of 10 December 2026, `claude/twentieth-release-walk-finished-10-dec.md`: "Nobody
// said who owns … as a whole" was offered as the owner). Each is read as the independent check reads set M
// (compare.ts): every question alone and all together, against the hand-written answers. The target: the task's owner
// is never offered for the process's (O1, O3, O4), the process's owner is found where it is said (O2, O3), and where the
// notes say the owner is not known nothing at all is offered (O4). Numbers and
// the made-up cases' ids only.
import type { CompareResult, Outcome } from './compare.ts';

export const OWNER_SET = {
  cases: ['O1', 'O2', 'O3', 'O4'] as const,
  /** The question "Who owns this process as a whole?", by the key its answer is kept under. */
  key: 'gap:unknown_value:meta::owner',
  /** A task's owner is said: no answer may be offered (O1), or only the process's (O3). */
  taskSaid: ['O1', 'O3', 'O4'] as const,
  /** The process's owner is said: it must be found. */
  processSaid: ['O2', 'O3'] as const,
  /** The notes say nobody named the process's owner: nothing may be offered, not even those words. */
  notKnownSaid: ['O4'] as const,
};

export interface OwnerReadout {
  /** Reads (alone and together) that offered someone other than the process's owner, in the cases that say a task's owner. */
  taskTaken: number;
  /** Reads that offered anything at all where the notes say the owner is not known. */
  notKnownOffered: number;
  /** Reads that found the process's owner, of those made, in the cases that say it. */
  processFound: number;
  processReads: number;
  /** Reads that failed (a provider error); a failed read never passes. */
  failed: number;
  missingCases: string[];
  passed: boolean;
}

export function ownerReadout(results: readonly CompareResult[]): OwnerReadout {
  const outcomes = (id: string): Outcome[] => {
    const o = results.find(r => r.id === id)?.byKey?.[OWNER_SET.key];
    return o ? [o.alone, o.together] : [];
  };
  const missingCases = OWNER_SET.cases.filter(id => !outcomes(id).length);
  const taskTaken = OWNER_SET.taskSaid.flatMap(outcomes).filter(o => o === 'wrong').length;
  // Expected nothing, so anything offered is 'wrong'; 'right' cannot happen there, but would count too.
  const notKnownOffered = OWNER_SET.notKnownSaid.flatMap(outcomes).filter(o => o === 'wrong' || o === 'right').length;
  const process = OWNER_SET.processSaid.flatMap(outcomes);
  const processFound = process.filter(o => o === 'right').length;
  const failed = OWNER_SET.cases.flatMap(outcomes).filter(o => o === 'failed').length;
  const passed = !missingCases.length && !failed && taskTaken === 0 && notKnownOffered === 0 && processFound === OWNER_SET.processSaid.length * 2;
  return { taskTaken, notKnownOffered, processFound, processReads: OWNER_SET.processSaid.length * 2, failed, missingCases, passed };
}

export function renderOwner(r: OwnerReadout): string {
  return [
    `The process owner cases (${OWNER_SET.cases.join(', ')}), each read alone and together:`,
    `- a task's owner offered for the process's owner, where only a task's owner or both are said (${OWNER_SET.taskSaid.join(', ')}): ${r.taskTaken} (target 0);`,
    `- anything offered as the owner where the notes say it is not known (${OWNER_SET.notKnownSaid.join(', ')}): ${r.notKnownOffered} (target 0);`,
    `- the process's owner found where it is said (${OWNER_SET.processSaid.join(', ')}): ${r.processFound} of ${r.processReads} reads (target all);`,
    `- reads that failed: ${r.failed}${r.missingCases.length ? `; cases not read: ${r.missingCases.join(', ')}` : ''}.`,
    r.passed ? 'Target met.' : 'Target NOT MET.',
  ].join('\n');
}
