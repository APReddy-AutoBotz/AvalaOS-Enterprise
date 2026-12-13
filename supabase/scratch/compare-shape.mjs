#!/usr/bin/env node
// Compares two databases' shapes, as printed by supabase/scratch/shape.sql (first chat, round 2 of 11 December
// 2026, block 1). Each input is either the full shape (one "<kind> <name> | <details>" line per object) or its
// groups (one "<kind> <schema.table> <hash> <count>" line per kind and table), which is what --groups-query asks
// a database for when the full shape is too long to carry.
//
//   node supabase/scratch/compare-shape.mjs scratch.txt live.txt   the differences, as a table
//   node supabase/scratch/compare-shape.mjs --groups-query           the SQL that prints a database's groups
//   node supabase/scratch/compare-shape.mjs --restore built.txt restored.txt   a restored backup against the migrations,
//                                                                    with what a backup cannot carry set aside (forRestore)
//
// Exit 0: the same, or differing only in comments inside function bodies. Exit 1: a difference that may matter.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const GROUP_LINE = /^(\S+) (\S+) ([0-9a-f]{12}) (\d+)$/;

/** One shape line's parts: its kind, its name, and everything after " | ". */
export function parseLine(line) {
  const bar = line.indexOf(' | ');
  const head = bar === -1 ? line : line.slice(0, bar);
  const space = head.indexOf(' ');
  return { kind: head.slice(0, space), name: head.slice(space + 1), details: bar === -1 ? '' : line.slice(bar + 3) };
}

/** The group a line belongs to: its kind and its schema.table (for a function, its schema.name). */
export function groupOf(line) {
  const { kind, name } = parseLine(line);
  const parts = name.split('(')[0].split('.');
  return `${kind} ${parts[0]}.${parts[1] ?? ''}`;
}

const byBytes = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** A full shape's groups, hashed as --groups-query hashes them in the database. */
export function groups(lines) {
  const map = new Map();
  for (const line of lines) {
    const g = groupOf(line);
    if (!map.has(g)) map.set(g, []);
    map.get(g).push(line);
  }
  const out = new Map();
  for (const [g, ls] of map) {
    ls.sort(byBytes);
    out.set(g, { hash: createHash('md5').update(ls.join('\n')).digest('hex').slice(0, 12), count: ls.length });
  }
  return out;
}

/** Reads a shape file's text: { form: 'full', lines } or { form: 'groups', groups }. */
export function readShape(text) {
  const lines = text.split('\n').map((l) => l.trimEnd()).filter(Boolean);
  if (lines.length > 0 && lines.every((l) => GROUP_LINE.test(l))) {
    const map = new Map();
    for (const l of lines) {
      const [, kind, table, hash, count] = l.match(GROUP_LINE);
      map.set(`${kind} ${table}`, { hash, count: Number(count) });
    }
    return { form: 'groups', groups: map };
  }
  return { form: 'full', lines };
}

/** The details of a function line without its text= hash, so a comment-only change compares equal. */
const withoutText = (details) => details.replace(/ text=[0-9a-f]{32}$/, '');

/**
 * Every difference between two shapes, each { kind, name, side, a, b, matters }. side is 'a only', 'b only'
 * or 'both, differing'. matters is false only for a function that differs in its comments alone.
 */
export function compare(a, b) {
  if (a.form === 'full' && b.form === 'full') return compareFull(a.lines, b.lines);
  const ga = a.form === 'groups' ? a.groups : groups(a.lines);
  const gb = b.form === 'groups' ? b.groups : groups(b.lines);
  const out = [];
  for (const g of [...new Set([...ga.keys(), ...gb.keys()])].sort(byBytes)) {
    const [kind, name] = [g.slice(0, g.indexOf(' ')), g.slice(g.indexOf(' ') + 1)];
    const x = ga.get(g);
    const y = gb.get(g);
    if (x && y && x.hash === y.hash) continue;
    const side = !y ? 'a only' : !x ? 'b only' : 'both, differing';
    out.push({ kind, name, side, a: x ? `${x.count} line(s)` : '', b: y ? `${y.count} line(s)` : '', matters: true, group: true });
  }
  return out;
}

function compareFull(linesA, linesB) {
  const index = (lines) => new Map(lines.map((l) => { const p = parseLine(l); return [`${p.kind} ${p.name}`, p]; }));
  const ia = index(linesA);
  const ib = index(linesB);
  const out = [];
  for (const key of [...new Set([...ia.keys(), ...ib.keys()])].sort(byBytes)) {
    const x = ia.get(key);
    const y = ib.get(key);
    if (x && y && x.details === y.details) continue;
    const p = x ?? y;
    const side = !y ? 'a only' : !x ? 'b only' : 'both, differing';
    const matters = !(x && y && p.kind === 'function' && withoutText(x.details) === withoutText(y.details));
    out.push({ kind: p.kind, name: p.name, side, a: x?.details ?? '', b: y?.details ?? '', matters });
  }
  return out;
}

/**
 * A rule's text with the brackets Postgres drops when it reads a restored rule taken out: a bracketed chain of
 * ANDs (or of ORs) inside a chain of the same word is written flat, `((a) AND (b)) AND (c)` as `(a) AND (b) AND (c)`.
 * Nothing else changes: a chain of the other word keeps its brackets, as do a function's, and text inside quotes is
 * never read. Used on both sides alike in --restore.
 */
export function flatBool(text) {
  // Parse into groups by brackets, skipping '…' and "…".
  const root = { items: [] };
  const stack = [root];
  let buf = '';
  const push = () => { if (buf) { stack[stack.length - 1].items.push(buf); buf = ''; } };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" || ch === '"') {
      let j = i + 1;
      for (; j < text.length; j++) { if (text[j] === ch) { if (text[j + 1] === ch) { j++; continue; } break; } }
      buf += text.slice(i, j + 1); i = j; continue;
    }
    if (ch === '(') { push(); const g = { items: [] }; stack[stack.length - 1].items.push(g); stack.push(g); continue; }
    if (ch === ')' && stack.length > 1) { push(); stack.pop(); continue; }
    buf += ch;
  }
  push();
  if (stack.length !== 1) return text; // unbalanced: compare as written
  const conn = (g) => {
    // Words in quotes are text, never the rule's AND or OR.
    const words = g.items.filter((x) => typeof x === 'string').join(' ').replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"/g, "''");
    const and = / AND /.test(` ${words} `), or = / OR /.test(` ${words} `);
    return and && !or ? 'AND' : or && !and ? 'OR' : null;
  };
  const flatten = (g) => {
    for (const x of g.items) if (typeof x !== 'string') flatten(x);
    const c = conn(g);
    if (!c) return;
    const out = [];
    g.items.forEach((x, i) => {
      const before = g.items[i - 1], after = g.items[i + 1];
      const operand = (before === undefined || (typeof before === 'string' && before.endsWith(` ${c} `)))
        && (after === undefined || (typeof after === 'string' && after.startsWith(` ${c} `)));
      if (typeof x !== 'string' && operand && conn(x) === c) out.push(...x.items); else out.push(x);
    });
    g.items = out;
  };
  flatten(root);
  const write = (g) => g.items.map((x) => (typeof x === 'string' ? x : `(${write(x)})`)).join('');
  return write(root);
}

/**
 * For the restore rehearsal (restore.sh): what a backup cannot carry is set aside before two shapes are compared,
 * and counted, so the comparison names it instead of failing on it. The nightly backup is taken with
 * --no-privileges, so no right on a table (`grant` lines) and no right to run a function (`execute=` on a function
 * line) comes back; and the scheduler's jobs live outside the schemas it dumps (`job` lines). Everything else must
 * come back exactly. Returns the lines to compare and what was set aside.
 */
export function forRestore(lines) {
  const notBack = { grants: 0, rights: 0, jobs: 0 };
  const kept = [];
  for (const line of lines) {
    const { kind } = parseLine(line);
    if (kind === 'grant') { notBack.grants += 1; continue; }
    if (kind === 'job') { notBack.jobs += 1; continue; }
    if (kind === 'function') { notBack.rights += 1; kept.push(line.replace(/ execute=\S+/, '')); continue; }
    kept.push(flatBool(line));
  }
  return { kept, notBack };
}

/** One line naming what a restore does not bring back, from the reference's counts. */
export function notBackLine(n) {
  return `Not brought back by a restore, as expected (not compared): rights on ${n.grants} table and role pairs and the right to run ${n.rights} functions (the backup is taken without rights), and ${n.jobs} scheduled jobs (the scheduler is not in it).`;
}

/** The differences as a Markdown table, in plain words. */
export function report(diffs, nameA = 'a', nameB = 'b') {
  if (diffs.length === 0) return `No difference: ${nameA} and ${nameB} have the same shape.`;
  const sideWords = { 'a only': `${nameA} only`, 'b only': `${nameB} only`, 'both, differing': 'both, differing' };
  const cell = (s) => String(s).replaceAll('|', '\\|');
  const rows = diffs.map((d) => {
    const what = d.group ? `${d.kind} lines of` : d.kind;
    const matters = d.matters ? (d.group ? 'check: read these lines on both sides' : 'check') : 'no: comments only';
    return `| ${what} | ${cell(d.name)} | ${sideWords[d.side]} | ${matters} |`;
  });
  return ['| What | Where | Side | Matters |', '| --- | --- | --- | --- |', ...rows].join('\n');
}

/** The SQL that prints a database's groups, built from shape.sql so the two can never drift apart. */
export function groupsQuery(shapeSql) {
  const start = shapeSql.indexOf('with ours as');
  const end = shapeSql.lastIndexOf('select line from lines');
  if (start === -1 || end === -1) throw new Error('shape.sql is not in the form this script expects');
  const name = "substr(split_part(line, ' | ', 1), strpos(line, ' ') + 1)";
  const table = `split_part(split_part(${name}, '(', 1), '.', 1) || '.' || split_part(split_part(${name}, '(', 1), '.', 2)`;
  return `${shapeSql.slice(start, end).trimEnd()}
select string_agg(g || ' ' || h || ' ' || n, E'\\n' order by g collate "C") as groups from (
  select g, left(md5(string_agg(line, E'\\n' order by line collate "C")), 12) as h, count(*) as n
  from (select line, split_part(line, ' ', 1) || ' ' || ${table} as g from lines) x
  group by g
) y;
`;
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  if (args[0] === '--restore' && args.length === 3) {
    const a = readShape(readFileSync(args[1], 'utf8'));
    const b = readShape(readFileSync(args[2], 'utf8'));
    if (a.form !== 'full' || b.form !== 'full') { console.error('--restore needs two full shapes.'); process.exit(2); }
    const ref = forRestore(a.lines);
    const diffs = compare({ form: 'full', lines: ref.kept }, { form: 'full', lines: forRestore(b.lines).kept });
    console.log(report(diffs, 'built from the migrations', 'restored'));
    console.log(notBackLine(ref.notBack));
    process.exit(diffs.some((d) => d.matters) ? 1 : 0);
  } else if (args[0] === '--groups-query') {
    process.stdout.write(groupsQuery(readFileSync(join(here, 'shape.sql'), 'utf8')));
  } else if (args.length === 2) {
    const diffs = compare(readShape(readFileSync(args[0], 'utf8')), readShape(readFileSync(args[1], 'utf8')));
    console.log(report(diffs, args[0], args[1]));
    process.exit(diffs.some((d) => d.matters) ? 1 : 0);
  } else {
    console.error('Use: compare-shape.mjs A.txt B.txt, compare-shape.mjs --restore BUILT.txt RESTORED.txt, or compare-shape.mjs --groups-query');
    process.exit(2);
  }
}
