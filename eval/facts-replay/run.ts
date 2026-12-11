// Runs the facts replay (replay.ts; eval/README.md "The facts replay").
//
//   node eval/facts-replay/run.ts                  no network: the stored checks' counts and what a replay would cost
//   node eval/facts-replay/run.ts --read           reads the stored checks' passes (GET only, no AI), checks each against the
//                                                  sample and writes them to eval/facts-replay/candidates.json; counts only
//   node eval/facts-replay/run.ts --live [--runs <id,id>] [--times <n>] [--workspace <id>]
//                                                  asks the conflicts-and-questions answer again on each stored check's
//                                                  candidates (from candidates.json, read first when it is not there)
//
// --read and --live need REPLAY_URL (https://<project-ref>.supabase.co) and REPLAY_KEY (the project's server key, from
// the environment only, never printed). The log holds numbers and the made-up expected questions' ids only: never a
// question, a passage or a quote. Any error the run does not expect prints one fixed line, never its own message.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CASES } from '../corpus/cases.ts';
import { parseFile } from '../../domain/ingest/parsers/index.ts';
import { answerCost, candidateSet, checkPasses, readPasses, replayListing, replayOnce, REPLAY_CASE, scoreAnswer, scorecard, type Http, type Replayed, type ReplaySource, type StoredPasses, type StoredRun } from './replay.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const stored = (JSON.parse(fs.readFileSync(path.join(here, 'stored.json'), 'utf8')) as { runs: StoredRun[] }).runs;
const gold = JSON.parse(fs.readFileSync(path.join(here, '../corpus/ap-invoice/expected.model.json'), 'utf8')).openQuestions as { id: string; question: string; matchKeywords?: string[] }[];
const CANDIDATES = path.join(here, 'candidates.json');

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

/** The sample's sources as an extraction check reads them: the case's titles and kinds, the passages from this checkout. */
async function sampleSources(): Promise<ReplaySource[]> {
  const c = CASES[REPLAY_CASE];
  const out: ReplaySource[] = [];
  for (const s of c.sources) {
    const bytes = new Uint8Array(fs.readFileSync(path.join(here, '../corpus', c.dir, s.file)));
    const r = await parseFile({ name: path.basename(s.file), bytes, sourceId: s.sourceId });
    if (r.status !== 'ok') throw new Error(`The sample's source ${s.sourceId} could not be read.`);
    out.push({ sourceId: s.sourceId, title: s.title, kind: s.kind, segments: r.segments });
  }
  return out;
}

function connect(): Http {
  const url = (process.env.REPLAY_URL ?? '').replace(/\/+$/, '');
  const key = process.env.REPLAY_KEY ?? '';
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !key) { console.error('REPLAY_URL (the project address) and REPLAY_KEY are needed.'); process.exit(1); }
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${key}` }) };
  const call = async (method: string, p: string, body?: unknown, prefer?: string) => {
    const res = await fetch(`${url}/rest/v1/${p}`, { method, headers: { ...headers, ...(prefer ? { Prefer: prefer } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.status === 204 || prefer === 'return=minimal' ? null : res.json();
  };
  return {
    get: p => call('GET', p),
    post: (p, body, prefer) => call('POST', p, body, prefer),
    patch: (p, body) => call('PATCH', p, body, 'return=minimal'),
    extract: async body => {
      const res = await fetch(`${url}/functions/v1/journey-extract`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      await res.body?.cancel();
      return res.status;
    },
  };
}

async function read(http: Http, sources: ReplaySource[]): Promise<StoredPasses[]> {
  const all: StoredPasses[] = [];
  for (const s of stored) {
    const passes = await readPasses(http, s.run);
    const problems = checkPasses(passes, sources);
    if (problems.length) { console.error(`${s.run.slice(0, 8)}: ${problems.length} problem(s) against the sample; not kept.`); process.exit(1); }
    const set = candidateSet(passes, sources);
    console.log(`${s.run.slice(0, 8)}: ${set.items.length} candidates, listing ${replayListing(set).length} characters.`);
    all.push(passes);
  }
  fs.writeFileSync(CANDIDATES, `${JSON.stringify({ about: 'The per-source passes of the made-up sample\'s stored extraction checks (stored.json), as journey-extract stored them; AI-written about the made-up sample company only, every quote checked against the sample (checkPasses). Written by node eval/facts-replay/run.ts --read.', runs: all })}\n`);
  console.log(`Kept ${all.length} checks' passes in eval/facts-replay/candidates.json.`);
  return all;
}

try {
  const cost = answerCost(stored);
  if (!flag('--read') && !flag('--live')) {
    console.log(scorecard(stored, [], gold.length).join('\n'));
    console.log(`\nOne answer costs about ${cost.total} tokens (${cost.input} in, ${cost.output} out; the mean of ${cost.answers} stored answers on the platform key). ${stored.length} checks once: about ${cost.total * stored.length}.`);
    process.exit(0);
  }
  const http = connect();
  const sources = await sampleSources();
  if (flag('--read')) { await read(http, sources); process.exit(0); }

  const all: StoredPasses[] = fs.existsSync(CANDIDATES) ? JSON.parse(fs.readFileSync(CANDIDATES, 'utf8')).runs : await read(http, sources);
  const only = value('--runs')?.split(',').map(s => s.trim()).filter(Boolean);
  const times = Math.max(1, Math.min(3, Number(value('--times') ?? 1)));
  const workspaceId = value('--workspace');
  if (workspaceId && !/^[0-9a-f-]{36}$/i.test(workspaceId)) { console.error('The workspace id is not a UUID.'); process.exit(1); }
  const chosen = stored.filter(s => !only?.length || only.some(o => s.run.startsWith(o)));
  if (!chosen.length) { console.error('No stored check has that id.'); process.exit(1); }
  console.log(`Replaying ${chosen.length} check(s) ${times} time(s): about ${cost.total * chosen.length * times} tokens, ${workspaceId ? `on workspace ${workspaceId}'s connection` : 'on the platform key'}.`);
  const replayed: Replayed[] = [];
  for (const s of chosen) {
    const passes = all.find(p => p.run === s.run);
    if (!passes || checkPasses(passes, sources).length) { console.error(`${s.run.slice(0, 8)}: its passes are missing or do not match the sample; skipped.`); continue; }
    for (let t = 0; t < times; t++) {
      const token = randomBytes(24).toString('hex');
      const r = await replayOnce(http, { stored: s, passes, sources, token, tokenHash: createHash('sha256').update(token).digest('hex'), workspaceId, wait: ms => new Promise(res => setTimeout(res, ms)) });
      if ('failed' in r) { console.error(`${s.run.slice(0, 8)}: ${r.failed}.`); continue; }
      const scored = scoreAnswer(s.run, r.answer, gold);
      replayed.push(scored);
      console.log(`${s.run.slice(0, 8)}: ${scored.questions} questions, ${scored.conflicts} conflicts, ${scored.found.length}/${gold.length} expected found.`);
    }
  }
  console.log(`\n${scorecard(chosen, replayed, gold.length).join('\n')}`);
  if (replayed.length < chosen.length * times) process.exit(1);
} catch {
  console.error('The replay stopped on an error it does not expect. Nothing more was asked.');
  process.exit(1);
}
