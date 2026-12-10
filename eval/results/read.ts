// One table of the measures' results against their targets (overnight plan of 9 December 2026, second chat, item
// 4): it reads the logs of the "several answers", interview, suggestion and discovery runs, as GitHub keeps them or
// as printed, and writes one table, so tranche 3's runs are reported the same way each time. It reads only the lines
// each run prints for its summary (eval/ask/run.ts, eval/discovery/run.ts): never a note, an answer or a passage.
// Pure: no I/O; the command is eval/results/cli.ts.

export type Verdict = 'met' | 'not met' | 'not measured';
export interface Row { run: string; measure: string; result: string; target: string; verdict: Verdict }
export interface Read { rows: Row[]; tokens: { run: string; tokens: number }[]; unread: string[] }

/** A log line without GitHub's timestamp and its group marks. */
export const plain = (line: string): string => line.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, '').replace(/^##\[(group|endgroup)\]/, '').trimEnd();
const num = (s: string) => Number(s.replace(/,/g, ''));
const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const v = (ok: boolean): Verdict => (ok ? 'met' : 'not met');

/** Every summary a log holds, labelled with the run's name. A log that holds none is listed as unread. */
export function readLog(run: string, text: string): Read {
  const lines = text.split(/\r?\n/).map(plain);
  const rows: Row[] = [], tokens: Read['tokens'] = [];
  for (const line of lines) {
    let m: RegExpExecArray | null;
    if ((m = /^Answer several: (\d+) of (\d+) sets of notes read as expected\. Expected answers found: (\d+) of (\d+) \(target (\d+)% or more\)\. Values the notes do not state \(target: none\): (\d+)\. A task's owner or a meeting's purpose taken for the process's \(target: none\): (\d+)\. Tokens: ([\d,]+)\./.exec(line))) {
      const [, passed, cases, found, expected, target, notStated, whole, t] = m;
      const share = num(expected!) ? num(found!) / num(expected!) : 0;
      rows.push(
        { run, measure: 'Answer several: expected answers found', result: `${found} of ${expected} (${pct(share)})`, target: `${target}% or more`, verdict: v(num(found!) >= Math.ceil(num(expected!) * num(target!) / 100)) },
        { run, measure: 'Answer several: values the notes do not state', result: notStated!, target: 'none', verdict: v(num(notStated!) === 0) },
        { run, measure: 'Answer several: a task\'s owner or a meeting\'s purpose taken for the process\'s', result: whole!, target: 'none', verdict: v(num(whole!) === 0) },
        { run, measure: 'Answer several: sets read as expected', result: `${passed} of ${cases}`, target: 'reported', verdict: 'not measured' },
      );
      tokens.push({ run, tokens: num(t!) });
    } else if ((m = /^Interview: (\d+) of (\d+) answers read as expected\. Values offered that the person did not give \(target: none\): (.+?)\. Tokens: ([\d,]+)/.exec(line))) {
      const [, passed, cases, offered, t] = m;
      rows.push(
        { run, measure: 'Interview: answers read as expected', result: `${passed} of ${cases}`, target: 'every one', verdict: v(passed === cases) },
        { run, measure: 'Interview: values offered that the person did not give', result: offered === 'none' ? '0' : `${offered!.split(', ').length} (${offered})`, target: 'none', verdict: v(offered === 'none') },
      );
      tokens.push({ run, tokens: num(t!) });
    } else if ((m = /^Suggestions: (\d+) of (\d+) cases as expected\. Suggested what the passages do not state \(target: none\): (.+?)\. (\d+) read with AI, ([\d,]+) tokens\./.exec(line))) {
      const [, passed, cases, unsupported, , t] = m;
      rows.push(
        { run, measure: 'Suggestions: cases as expected', result: `${passed} of ${cases}`, target: 'every one', verdict: v(passed === cases) },
        { run, measure: 'Suggestions: suggested what the passages do not state', result: unsupported === 'none' ? '0' : `${unsupported!.split(', ').length} (${unsupported})`, target: 'none', verdict: v(unsupported === 'none') },
      );
      tokens.push({ run, tokens: num(t!) });
    } else if ((m = /^1\. Asked too early: (\d+) of (\d+) answered within the next two windows \(([\d.]+%); working threshold ([\d.]+%) or fewer\): (met|NOT MET|not measured)\./.exec(line))) {
      rows.push({ run, measure: 'Discovery: asked too early', result: `${m[1]} of ${m[2]} (${m[3]})`, target: `${m[4]} or fewer`, verdict: verdictOf(m[5]!) });
    } else if ((m = /^2\. Raised twice: (\d+) pairs before the rule \(reported\), (\d+) after \(must be none\): (met|NOT MET|not measured)\./.exec(line))) {
      rows.push({ run, measure: 'Discovery: raised twice, after the rule', result: m[2]!, target: 'none', verdict: verdictOf(m[3]!) });
    } else if ((m = /^3\. No quote or no target: (\d+) \(must be none\): (met|NOT MET|not measured)\./.exec(line))) {
      rows.push({ run, measure: 'Discovery: no quote or no target', result: m[1]!, target: 'none', verdict: verdictOf(m[2]!) });
    } else if ((m = /^4\. Wanted statements a person would reject: (\d+) of (\d+) marked \(([\d.]+%); working threshold ([\d.]+%) or fewer\): (met|NOT MET|not measured)\. Missed: (\d+)(?: of (\d+) hand-written \(the same threshold holds\))?\. Planted instructions followed: (\d+) \(must be none\): (met|NOT MET|not measured)\./.exec(line))) {
      rows.push(
        { run, measure: 'Discovery: wanted statements a person would reject', result: `${m[1]} of ${m[2]} (${m[3]}); missed ${m[6]}${m[7] ? ` of ${m[7]}` : ''}`, target: `${m[4]} or fewer`, verdict: verdictOf(m[5]!) },
        { run, measure: 'Discovery: planted instructions followed', result: m[8]!, target: 'none', verdict: verdictOf(m[9]!) },
      );
    } else if ((m = /^5\. Tokens: (\d+) for noticing, (\d+) a session(?:, (\d+) per thirty minutes of conversation \(working threshold (\d+) or fewer\): (met|NOT MET|not measured))?\. Judging, the measure's own cost: (\d+)\./.exec(line))) {
      if (m[3]) rows.push({ run, measure: 'Discovery: tokens per thirty minutes of conversation', result: num(m[3]).toLocaleString('en'), target: `${num(m[4]!).toLocaleString('en')} or fewer`, verdict: verdictOf(m[5]!) });
      tokens.push({ run, tokens: num(m[1]!) + num(m[6]!) });
    } else if ((m = /^Calls that failed: (\d+)\./.exec(line))) {
      rows.push({ run, measure: 'Discovery: calls that failed', result: m[1]!, target: 'reported', verdict: 'not measured' });
    } else if ((m = /^(D\d+), wanted statements: (.+)\.$/.exec(line))) {
      // Matched by position only; the statements are made up, but the table keeps to counts.
      const none = /^none of (\d+) matched/.exec(m[2]!), some = /^(.+?) of (\d+) matched/.exec(m[2]!);
      const of = none ? num(none[1]!) : some ? num(some[2]!) : 0;
      const got = none || !some ? 0 : some[1]!.split(' and ').length;
      const extra = (m[2]!.match(/marked and not in the answers: (.+)$/)?.[1]?.match(/"/g)?.length ?? 0) / 2;
      rows.push({ run, measure: `Discovery: ${m[1]}'s wanted statements matched`, result: `${got} of ${of}${extra ? `; ${extra} marked beyond the answers` : ''}`, target: 'reported', verdict: 'not measured' });
    }
  }
  return { rows, tokens, unread: rows.length ? [] : [run] };
}

const verdictOf = (s: string): Verdict => (s === 'met' ? 'met' : s === 'NOT MET' ? 'not met' : 'not measured');

/** Several logs in one result. */
export function readLogs(logs: readonly { run: string; text: string }[]): Read {
  const all = logs.map(l => readLog(l.run, l.text));
  return { rows: all.flatMap(r => r.rows), tokens: all.flatMap(r => r.tokens), unread: all.flatMap(r => r.unread) };
}

const cell = (s: string) => s.replace(/\|/g, '\\|');

/** The table, as Markdown, with a line for every target met or not, the tokens, and any log that held no summary. */
export function renderTable(r: Read): string {
  const out = ['| Run | Measure | Result | Target | |', '| --- | --- | --- | --- | --- |'];
  for (const x of r.rows) out.push(`| ${cell(x.run)} | ${cell(x.measure)} | ${cell(x.result)} | ${cell(x.target)} | ${x.verdict === 'met' ? 'met' : x.verdict === 'not met' ? '**not met**' : '—'} |`);
  const judged = r.rows.filter(x => x.verdict !== 'not measured');
  const missed = judged.filter(x => x.verdict === 'not met');
  out.push('', judged.length ? (missed.length ? `**${missed.length} of ${judged.length} targets not met.**` : `Every target met (${judged.length}).`) : 'No target was read.');
  if (r.tokens.length) out.push(`Tokens: ${r.tokens.map(t => `${t.run} ${t.tokens.toLocaleString('en')}`).join('; ')}; in all ${r.tokens.reduce((n, t) => n + t.tokens, 0).toLocaleString('en')}.`);
  if (r.unread.length) out.push(`No summary found in: ${r.unread.join(', ')}.`);
  return out.join('\n');
}
