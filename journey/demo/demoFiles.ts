// The demo's files, asked for as soon as the page starts (index.tsx) rather than once the demo's code has come, so
// the two arrive side by side (the cold load measured on 22 December 2026). Each early answer is used once, by
// DemoApp; without one, the file is asked for as usual. Small: index.tsx loads this on every page.
import { TEARDOWN_INDEX_URL, teardownDataUrl, teardownSlug } from '../../domain/site/teardownPath.ts';

export const DEMO_DATA = '/demo-data/sample.json';
/** Ask Avala's recorded answers to the suggested questions on the sample case (domain/assistant/recorded.ts). */
export const DEMO_ANSWERS = '/demo-data/ask-answers.json';

const early = new Map<string, Promise<Response>>();

/** Asks for the files the demo opens with: the sample's, or the teardown's at a teardown's address. */
export function askForDemoFiles(pathname: string): void {
  const slug = teardownSlug(pathname);
  for (const url of [TEARDOWN_INDEX_URL, ...(slug ? [teardownDataUrl(slug)] : [DEMO_DATA, DEMO_ANSWERS])]) {
    const reply = fetch(url);
    // A failure is DemoApp's to meet, when it takes the answer.
    reply.catch(() => {});
    early.set(url, reply);
  }
}

/** A demo file's answer: the one asked for early, once, else a new one. */
export function demoFile(url: string): Promise<Response> {
  const reply = early.get(url);
  early.delete(url);
  return reply ?? fetch(url);
}
