// A large made-up process for the second chat's screens (night 2 of 9 to 10 December 2026, item 3): 150 steps, about
// 400 open questions and 40 sources. MADE UP FOR AVALA OS: not a real company, person or process. Built by rule from
// the model's own operations, so it is always a valid model; it is deterministic, so a timing measured on it today
// can be compared tomorrow.
import type { ProcessModel } from '../../domain/processModel/types.ts';
import { emptyModel } from '../../domain/processModel/empty.ts';
import { addQuestion, addRole, addStep, addSystem, type OpResult } from '../../domain/processModel/patch.ts';

export const LARGE_PROCESS = 'Claims handling at a made-up insurer (large, made-up)';
export const LARGE = { steps: 150, storedQuestions: 300, sources: 40 } as const;

/** The large made-up process. Every third step has no role and every fourth no application, so they raise gaps. */
export function largeModel(): ProcessModel {
  let m = emptyModel(LARGE_PROCESS);
  const run = <T extends OpResult>(r: T): T => { m = r.model; return r; };
  const roles = Array.from({ length: 12 }, (_, i) => run(addRole(m, { name: `Claims role ${i + 1}`, kind: 'person_role' })).roleId);
  const kinds = ['erp', 'workflow', 'portal', 'other', 'document_store'] as const;
  const systems = Array.from({ length: 10 }, (_, i) => run(addSystem(m, { name: `Claims system ${i + 1}`, kind: kinds[i % kinds.length] })).systemId);
  for (let i = 0; i < LARGE.steps; i++) {
    const roleIds = i % 3 === 0 ? [] : [roles[i % roles.length]!];
    const systemIds = i % 4 === 0 ? [] : [systems[i % systems.length]!];
    run(addStep(m, { step: { name: `Claims step ${String(i + 1).padStart(3, '0')}: check part ${i + 1} of the claim`, taskType: 'user', roleIds, systemIds } }));
  }
  for (let i = 0; i < LARGE.storedQuestions; i++) {
    run(addQuestion(m, { target: { kind: 'meta' }, question: `Made-up large question ${String(i + 1).padStart(3, '0')}: how is case type ${i + 1} handled?` }));
  }
  return m;
}

/** The 40 made-up sources, each six passages, in the shape the in-browser store keeps a source (`addSource`). */
export function largeSources(processId: string, createdAt: string) {
  return Array.from({ length: LARGE.sources }, (_, i) => {
    const key = `doc-${i + 1}`;
    const segments = Array.from({ length: 6 }, (_, j) => ({
      id: `${key}:${j + 1}`, sourceId: key, kind: 'paragraph' as const, locator: { lineStart: j + 1 },
      text: `Note ${i + 1}, passage ${j + 1}: claims step ${(i * 3 + j) % LARGE.steps + 1} is checked by hand before it moves on.`,
    }));
    return {
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, processId, key, title: `Made-up claims note ${String(i + 1).padStart(2, '0')}`,
      fileName: `claims-note-${i + 1}.txt`, format: 'txt' as const, kind: 'Notes', inferred: false, segmentCount: segments.length, warnings: [] as string[],
      createdAt, archived: false, segments,
    };
  });
}
