// A Visio flowchart read as a source (overnight plan, round 2 of 10 to 11 December 2026, block 3). The made-up files
// in fixtures/visio are built by fixtures/visio/build.ts; each gives the steps, lanes, decision points and paths it was
// built with, what the reader does not understand is named and left out, a file that is not a flowchart says so, and
// a damaged one is refused in plain words. No AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parseVsdx, VISIO_WORDS } from './visio.ts';
import { graphSignature, graphToSegments } from './graph.ts';
import { parseFile } from '../ingest/parsers/index.ts';
import { CROSS_FUNCTIONAL, DECISION, FIXTURES, NOT_A_FLOWCHART, PLAIN, damaged, sha256, vsdx, vsdxParts, zipStored, type VisioSpec } from './fixtures/visio/build.ts';
import { formatFromName, FORMAT_LABEL, sourceKey } from '../workspace/sources.ts';

const file = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/visio/${name}`, import.meta.url)));
const read = async (bytes: Uint8Array) => { const r = await parseVsdx(bytes); if (!r.ok) throw new Error(r.message); return r.graph; };

/** What a spec was built with, as the graph's signature: steps by kind and lane, paths by label. */
function expected(spec: VisioSpec, kinds: Record<number, string>, lanes: Record<number, string> = {}) {
  const label = (id: number) => `${kinds[id]}:${spec.shapes.find(s => s.id === id)!.text}`;
  return {
    nodes: Object.keys(kinds).map(Number).map(id => `${label(id)}@${lanes[id] ?? ''}`).sort(),
    edges: spec.connectors.filter(c => kinds[c.from] && kinds[c.to]).map(c => `${label(c.from)} -> ${label(c.to)}${c.text ? ` [${c.text}]` : ''}`).sort(),
  };
}

test('the made-up files in the folder are exactly what the build script makes', () => {
  for (const f of FIXTURES) assert.equal(sha256(file(`${f.name}.vsdx`)), sha256(vsdx(f)), f.name);
  assert.equal(sha256(file('damaged.vsdx')), sha256(damaged(vsdx(CROSS_FUNCTIONAL))));
  for (const f of FIXTURES) assert.ok(f.shapes.every(s => !s.text || !/@|\d{6,}/.test(s.text)), 'made-up words only');
});

test('a plain flow: its start, its two steps, its end and the paths between them', async () => {
  const g = await read(file('plain.vsdx'));
  assert.deepEqual(graphSignature(g), expected(PLAIN, { 1: 'start', 2: 'task', 3: 'task', 4: 'end' }));
  assert.deepEqual(g.lanes, []);
  assert.deepEqual(g.warnings, []);
});

test('a cross-functional flowchart: three bands as lanes, in order from the top, each step in its band, and the title', async () => {
  const g = await read(file('cross-functional.vsdx'));
  assert.deepEqual(g.lanes.map(l => l.name), ['Host', 'Reception', 'Security office']);
  assert.deepEqual(graphSignature(g), expected(CROSS_FUNCTIONAL, { 5: 'start', 6: 'task', 7: 'task', 8: 'task', 9: 'end' },
    { 5: 'Host', 6: 'Host', 7: 'Reception', 8: 'Security office', 9: 'Reception' }));
  assert.equal(g.title, 'Made-up visitor badges, as it is today');
  assert.deepEqual(g.warnings, [], 'the frame and the bands are read, not left out');
  // Read as a draw.io file is: one passage per lane and per shape, the lane as who said it.
  const segments = graphToSegments(g, 'flow-1');
  assert.equal(segments.filter(s => s.locator.shapeId && ['2', '3', '4'].includes(s.locator.shapeId)).length, 3);
  assert.equal(segments.find(s => s.locator.shapeId === '8')!.locator.speaker, 'Security office');
});

test('a decision with labelled paths; a shape from another stencil, a note, their connectors and the second page are named and left out', async () => {
  const g = await read(file('decision.vsdx'));
  assert.deepEqual(graphSignature(g), expected(DECISION, { 1: 'start', 2: 'task', 3: 'gateway', 4: 'task', 5: 'subprocess', 6: 'end' }));
  assert.deepEqual(g.edges.filter(e => e.from === '3').map(e => e.label), ['Yes', 'No']);
  assert.deepEqual(g.warnings, [
    VISIO_WORDS.pages(2, 'Page-1'),
    'Left out: "Visitor register", a Visio "Database" shape, which is not a flowchart step.',
    'Left out: "Note: made up for Avala OS", text or a shape from no flowchart stencil.',
    'Left out: the connector "Read", which joins a shape that was left out.',
    'Left out: the connector "Later", which is not attached to a shape at both ends.',
  ]);
  // Nothing left out is guessed into the graph.
  assert.ok(!g.nodes.some(n => /Visitor register|Note:/.test(n.label)));
});

test('a file that is not a flowchart says so; a damaged one, an old .vsd and a ZIP that is not Visio are refused in plain words', async () => {
  assert.deepEqual(await parseVsdx(file('not-a-flowchart.vsdx')), { ok: false, reason: 'not_flowchart', message: VISIO_WORDS.notFlowchart });
  assert.deepEqual(await parseVsdx(file('damaged.vsdx')), { ok: false, reason: 'damaged', message: VISIO_WORDS.damaged });
  assert.deepEqual(await parseVsdx(zipStored([['word/document.xml', '<w:document/>']])), { ok: false, reason: 'not_visio', message: VISIO_WORDS.notVisio });
  // A page part missing from an otherwise whole file is damage, not an empty flowchart.
  const noPage = zipStored(vsdxParts(PLAIN).filter(([n]) => n !== 'visio/pages/page1.xml'));
  assert.equal((await parseVsdx(noPage)).ok, false);
  // Through the one entry point every upload takes.
  const up = (name: string, bytes: Uint8Array) => parseFile({ name, bytes, sourceId: 'flow-1' });
  const ok = await up('visitor-badges.vsdx', file('cross-functional.vsdx'));
  assert.equal(ok.status, 'ok');
  assert.equal(ok.status === 'ok' && ok.format, 'vsdx');
  assert.deepEqual(await up('floor-plan.vsdx', file('not-a-flowchart.vsdx')), { status: 'unsupported', format: 'vsdx', message: VISIO_WORDS.notFlowchart });
  assert.deepEqual(await up('broken.vsdx', file('damaged.vsdx')), { status: 'error', format: 'vsdx', message: VISIO_WORDS.damaged });
  const old = await up('old.vsd', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]));
  assert.deepEqual(old, { status: 'unsupported', format: 'unknown', message: VISIO_WORDS.oldFormat });
  // Stored as a flowchart source.
  assert.equal(formatFromName('visitor-badges.vsdx'), 'vsdx');
  assert.equal(sourceKey('vsdx', ['flow-1']), 'flow-2');
  assert.equal(FORMAT_LABEL.vsdx, 'Flowchart (Visio)');
});

test('the database accepts the format the browser stores: the migration lists it beside every format before', () => {
  // Found by the end of their names, so a file renamed to the version the live database recorded is still found.
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const migration = (end: string) => {
    const found = readdirSync(dir).filter(f => f.endsWith(end));
    assert.equal(found.length, 1, `one migration ending ${end}: ${found.join(', ')}`);
    return readFileSync(new URL(found[0]!, dir), 'utf8');
  };
  const before = migration('_process_sources.sql');
  const vsdx = migration('_process_sources_vsdx.sql');
  const pptx = migration('_process_sources_pptx.sql');
  // The newest list: email's (kept open for the owner, overnight plan of 12 to 13 December 2026, block 4).
  const now = migration('_process_sources_eml.sql');
  const list = (sql: string) => [...(/format in \(([^)]*)\)/.exec(sql)?.[1] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1]!);
  const formats: string[] = Object.keys(FORMAT_LABEL);
  assert.deepEqual(list(now).sort(), formats.sort());
  assert.deepEqual(list(now).filter(f => f !== 'eml').sort(), list(pptx).sort());
  assert.deepEqual(list(pptx).filter(f => f !== 'pptx').sort(), list(vsdx).sort());
  assert.deepEqual(list(vsdx).filter(f => f !== 'vsdx').sort(), list(before).sort());
});
