// A reading run on its own tasks' answers, given by a test (18 December 2026): the AI is stood in task by task, and
// everything the server does with the answers runs as it does there (the quotes checked word for word, the candidates,
// the merges, assembly). Unit tests and the browser tests' stand-in (journey/store/standIns.ts) use it; nothing else.
// The answers: per source task, by the source's id; per other task, one answer. A task or list not given answers with
// empty lists, as its schema asks.
import type { TaskDefinition } from '../ai/gateway.ts';
import { extractProcessModel, type RunTask, type SourceInput } from './pipeline.ts';

export type TaskAnswers = Partial<Record<string, unknown>>;

const SOURCE_TASKS = new Set(['source_facts', 'source_steps']);
const emptyAnswer = (task: TaskDefinition) => Object.fromEntries(Object.keys((task.schema as { properties: Record<string, unknown> }).properties).map(k => [k, []]));

/** A RunTask that gives the answers a test wrote, or empty lists. */
export function answersRun(answers: TaskAnswers): RunTask {
  return async (task, input) => {
    const given = answers[task.id];
    const sourceId = 'segments' in input ? input.segments[0]?.sourceId ?? '' : '';
    const data = SOURCE_TASKS.has(task.id) ? (given as Record<string, unknown> | undefined)?.[sourceId] : given;
    // A list the test did not write is empty, as the schema asks for every list.
    return { data: structuredClone({ ...emptyAnswer(task), ...(data as object | undefined) }), usage: { input: 0, output: 0 } };
  };
}

/** The process a reading of these sources gives, on the answers a test wrote. */
export async function readOnAnswers(processName: string, sources: SourceInput[], answers: TaskAnswers) {
  return extractProcessModel(answersRun(answers), processName, sources);
}
