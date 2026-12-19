// MADE UP FOR AVALA OS: the big made-up process (domain/docs/bigModel.ts: 150 steps, 80 open questions and 200
// answered) with as many open questions as a test asks for, the rest of the same kind (plan of 12 to 13 December
// 2026, second chat, block 3). Used by domain/questions/size.test.ts and tests/e2e/questions-size.spec.ts.
import { BIG, bigModel } from '../../docs/bigModel.ts';
import type { OpenQuestion, ProcessModel } from '../../processModel/types.ts';

export function withOpen(open: number): ProcessModel {
  const m = bigModel();
  const more = Array.from({ length: Math.max(0, open - BIG.open) }, (_, i): OpenQuestion => ({
    id: `q-more-${i + 1}`, target: { kind: 'step', id: m.steps[(i * 7) % m.steps.length]!.id, field: 'description' },
    question: `What happens in made-up claims case ${BIG.open + BIG.answered + i + 1}?`, whyItMatters: 'Made up for the questions-at-size test.', owner: null, status: 'open',
  }) as OpenQuestion);
  return { ...m, openQuestions: [...m.openQuestions, ...more] };
}
