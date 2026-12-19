// The Visio reader on awkward files (night of 11 to 12 December 2026, block 3). MADE UP FOR AVALA OS: every file
// here is built in the test from its description (no file is added), with made-up steps about visitor badges. For
// each: what is read, what is named and left out, and what is refused. Nothing is guessed: a test fails if anything
// left out turns up as a step, a lane or a path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVsdx, VISIO_WORDS } from './visio.ts';
import { graphSignature, type FlowGraph } from './graph.ts';
import { parseFile, MAX_FILE_BYTES } from '../ingest/parsers/index.ts';
import { zipStored } from './fixtures/visio/build.ts';

// --- A drawing, part by part, as Visio lays out a .vsdx file. ---
const NS = 'xmlns="http://schemas.microsoft.com/office/visio/2012/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Page { name: string; background?: boolean; shapes: string; connects?: string }
interface Drawing { pages: Page[]; masters?: { name: string; text?: string }[]; extra?: [string, string][] }

/** Master ids are 2, 3, … in the order listed. */
const MASTERS = ['Start/End', 'Process', 'Decision', 'Swimlane', 'CFF Container', 'Dynamic connector', 'Rectangle', 'Off-page reference'];
const mid = (name: string, list = MASTERS) => String(list.indexOf(name) + 2);

function drawing(d: Drawing): [string, string][] {
  const masters: { name: string; text?: string }[] = d.masters ?? MASTERS.map(name => ({ name }));
  const pageXml = (p: Page) => `<PageContents ${NS}><Shapes>${p.shapes}</Shapes><Connects>${p.connects ?? ''}</Connects></PageContents>`;
  return [
    ['[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'],
    ['_rels/.rels', `<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="http://schemas.microsoft.com/visio/2010/relationships/document" Target="visio/document.xml"/></Relationships>`],
    ['visio/document.xml', `<VisioDocument ${NS}/>`],
    ['visio/pages/pages.xml', `<Pages ${NS}>${d.pages.map((p, i) => `<Page ID="${i}" NameU="${esc(p.name)}"${p.background ? ' Background="1"' : ''}><PageSheet/><Rel r:id="rId${i + 1}"/></Page>`).join('')}</Pages>`],
    ['visio/pages/_rels/pages.xml.rels', `<Relationships xmlns="${REL}">${d.pages.map((_, i) => `<Relationship Id="rId${i + 1}" Target="page${i + 1}.xml"/>`).join('')}</Relationships>`],
    ...d.pages.map((p, i) => [`visio/pages/page${i + 1}.xml`, pageXml(p)] as [string, string]),
    ['visio/masters/masters.xml', `<Masters ${NS}>${masters.map((m, i) => `<Master ID="${i + 2}" NameU="${esc(m.name)}"><Rel r:id="rId${i + 1}"/></Master>`).join('')}</Masters>`],
    ['visio/masters/_rels/masters.xml.rels', `<Relationships xmlns="${REL}">${masters.map((_, i) => `<Relationship Id="rId${i + 1}" Target="master${i + 1}.xml"/>`).join('')}</Relationships>`],
    ...masters.map((m, i) => [`visio/masters/master${i + 1}.xml`, `<MasterContents ${NS}><Shapes><Shape ID="5" Type="Shape">${m.text !== undefined ? `<Text>${esc(m.text)}</Text>` : ''}</Shape></Shapes></MasterContents>`] as [string, string]),
    ...(d.extra ?? []),
  ];
}
const file = (d: Drawing) => zipStored(drawing(d));

interface At { x: number; y: number; w?: number; h?: number; angle?: number; lx?: number; ly?: number }
const cells = (a: At) => {
  const w = a.w ?? 1, h = a.h ?? 0.75;
  return [['PinX', a.x], ['PinY', a.y], ['Width', w], ['Height', h], ['LocPinX', a.lx ?? w / 2], ['LocPinY', a.ly ?? h / 2], ...(a.angle ? [['Angle', a.angle]] : [])]
    .map(([n, v]) => `<Cell N="${n}" V="${v}"/>`).join('');
};
/** A shape from a stencil (or none, with master ''), with its text unless `text` is undefined. */
const shape = (id: number, master: string, text: string | undefined, a: At, more = '') =>
  `<Shape ID="${id}" Type="Shape"${master ? ` Master="${mid(master)}"` : ''}>${cells(a)}${more}${text !== undefined ? `<Text><cp IX="0"/>${esc(text)}</Text>` : ''}</Shape>`;
/** A group drawn by hand: no stencil, its shapes in its own coordinates. */
const group = (id: number, a: At, inner: string) => `<Shape ID="${id}" Type="Group">${cells(a)}<Shapes>${inner}</Shapes></Shape>`;
/** A connector; where its ends lie is drawn, but only glue says what it joins. */
const line = (id: number, text?: string, from = { x: 0, y: 0 }, to = { x: 1, y: 1 }) =>
  `<Shape ID="${id}" Type="Shape" Master="${mid('Dynamic connector')}"><Cell N="BeginX" V="${from.x}"/><Cell N="BeginY" V="${from.y}"/><Cell N="EndX" V="${to.x}"/><Cell N="EndY" V="${to.y}"/>${text ? `<Text>${esc(text)}</Text>` : ''}</Shape>`;
const glue = (c: number, from?: number, to?: number) =>
  (from !== undefined ? `<Connect FromSheet="${c}" FromCell="BeginX" ToSheet="${from}" ToCell="PinX"/>` : '') + (to !== undefined ? `<Connect FromSheet="${c}" FromCell="EndX" ToSheet="${to}" ToCell="PinX"/>` : '');

const read = async (bytes: Uint8Array): Promise<FlowGraph> => { const r = await parseVsdx(bytes); if (!r.ok) throw new Error(r.message); return r.graph; };
const laneOf = (g: FlowGraph) => Object.fromEntries(g.nodes.map(n => [n.label, g.lanes.find(l => l.id === n.laneId)?.name ?? '']));
const labels = (g: FlowGraph) => [...g.nodes.map(n => n.label), ...g.lanes.map(l => l.name), ...g.edges.map(e => e.label ?? '')];

// The made-up visitor badges, as a cross-functional flowchart: three bands of 10 by 2.5, five steps.
const STEPS: [number, string, string, number, number][] = [
  [5, 'Start/End', 'Visit booked', 1.5, 8.5], [6, 'Process', 'Send the visitor details', 3.5, 8.5],
  [7, 'Process', 'Check the visitor in', 5.5, 6], [8, 'Process', 'Approve the site access', 7.5, 3.5], [9, 'Start/End', 'Visitor on site', 9, 6],
];
const BANDS: [number, string, number][] = [[2, 'Host', 8.5], [3, 'Reception', 6], [4, 'Security office', 3.5]];
const PATHS = line(20) + line(21) + line(22) + line(23);
const PATH_GLUE = glue(20, 5, 6) + glue(21, 6, 7) + glue(22, 7, 8) + glue(23, 8, 9);
const IN_BANDS = { 'Visit booked': 'Host', 'Send the visitor details': 'Host', 'Check the visitor in': 'Reception', 'Approve the site access': 'Security office', 'Visitor on site': 'Reception' };
const steps = (move = (x: number, y: number) => ({ x, y }), angle = 0) => STEPS.map(([id, m, t, x, y]) => shape(id, m, t, { ...move(x, y), angle })).join('');
const CONTAINER = '<Section N="User"><Row N="msvStructureType"><Cell N="Value" V="Container"/></Row></Section>';

test('swimlanes as containers, on the page: three lanes in order from the top, each step in its lane', async () => {
  const bands = BANDS.map(([id, t, y]) => shape(id, 'Swimlane', t, { x: 5, y, w: 10, h: 2.5 }, CONTAINER)).join('');
  const g = await read(file({ pages: [{ name: 'Badges', shapes: bands + steps() + PATHS, connects: PATH_GLUE }] }));
  assert.deepEqual(g.lanes.map(l => l.name), ['Host', 'Reception', 'Security office']);
  assert.deepEqual(laneOf(g), IN_BANDS);
  assert.equal(g.edges.length, 4);
  assert.deepEqual(g.warnings, []);
});

test('swimlanes inside the frame, in its own coordinates, and a step inside it too: read where they lie on the page', async () => {
  // The frame is pinned at (5, 6), 10 by 7.5, so its own coordinates start at (0, 2.25) on the page.
  const bands = BANDS.map(([id, t, y]) => shape(id, 'Swimlane', t, { x: 5, y: y - 2.25, w: 10, h: 2.5 }, CONTAINER)).join('');
  const first = STEPS[0]!;
  const inFrame = shape(first[0], first[1], first[2], { x: first[3], y: first[4] - 2.25 });
  const frame = `<Shape ID="1" Type="Group" Master="${mid('CFF Container')}">${cells({ x: 5, y: 6, w: 10, h: 7.5 })}<Text>Made-up visitor badges</Text><Shapes>${bands}${inFrame}</Shapes></Shape>`;
  const others = STEPS.slice(1).map(([id, m, t, x, y]) => shape(id, m, t, { x, y })).join('');
  const g = await read(file({ pages: [{ name: 'Badges', shapes: frame + others + PATHS, connects: PATH_GLUE }] }));
  assert.equal(g.title, 'Made-up visitor badges');
  assert.deepEqual(g.lanes.map(l => l.name), ['Host', 'Reception', 'Security office']);
  assert.deepEqual(laneOf(g), IN_BANDS);
  assert.equal(g.edges.length, 4);
  assert.deepEqual(g.warnings, []);
});

test('lanes drawn as plain rectangles behind the steps: no lanes are made; each rectangle is named, with the steps it lies behind', async () => {
  const boxes = BANDS.map(([id, t, y]) => shape(id, 'Rectangle', t, { x: 5, y, w: 10, h: 2.5 })).join('');
  const g = await read(file({ pages: [{ name: 'Badges', shapes: boxes + steps() + PATHS, connects: PATH_GLUE }] }));
  assert.deepEqual(g.lanes, []);
  assert.ok(g.nodes.every(n => !n.laneId), 'no step is put in a lane the file does not draw');
  assert.deepEqual(g.warnings, [
    VISIO_WORDS.behindSteps('Host', 'Rectangle', 2),
    VISIO_WORDS.behindSteps('Reception', 'Rectangle', 2),
    VISIO_WORDS.behindSteps('Security office', 'Rectangle', 1),
  ]);
  assert.equal(g.warnings[0], 'Left out: "Host", a Visio "Rectangle" shape lying behind 2 steps. If it marks a lane, draw it with Visio\'s Swimlane shape and it is read as one.');
  assert.equal(g.nodes.length, 5);
});

test('connectors glued at both ends, at one, and only lying near a shape: only the first is a path', async () => {
  const shapes = shape(1, 'Process', 'Check the visitor details', { x: 1, y: 1 }) + shape(2, 'Process', 'Print the visitor badge', { x: 3, y: 1 })
    + shape(3, 'Process', 'File the badge request', { x: 5, y: 1 })
    + line(10) + line(11, 'Later') + line(12, 'Near', { x: 3.5, y: 1 }, { x: 4.5, y: 1 });
  // Connector 12's ends lie on the edges of steps 2 and 3, but it is glued to neither.
  const g = await read(file({ pages: [{ name: 'Badges', shapes, connects: glue(10, 1, 2) + glue(11, 2) }] }));
  assert.deepEqual(g.edges.map(e => [e.from, e.to]), [['1', '2']]);
  assert.deepEqual(g.warnings, [VISIO_WORDS.connectorLoose('Later'), VISIO_WORDS.connectorLoose('Near')]);
});

test('text on a connector is the path\'s label; a step with no text of its own takes its master\'s', async () => {
  const masters = MASTERS.map(name => ({ name, ...(name === 'Process' ? { text: 'Made-up step from the master' } : {}) }));
  const shapes = shape(1, 'Decision', 'Visited before?', { x: 1, y: 1 }) + shape(2, 'Process', undefined, { x: 3, y: 2 })
    + shape(3, 'Process', 'Register a new visitor', { x: 3, y: 0 }) + line(10, 'Yes') + line(11, 'No');
  const g = await read(file({ masters, pages: [{ name: 'Badges', shapes, connects: glue(10, 1, 2) + glue(11, 1, 3) }] }));
  assert.deepEqual(graphSignature(g).edges, ['gateway:Visited before? -> task:Made-up step from the master [Yes]', 'gateway:Visited before? -> task:Register a new visitor [No]']);
  assert.deepEqual(g.warnings, []);
});

test('grouped shapes: the steps of a group are read, and a turned group puts them where they lie on the page', async () => {
  const bands = BANDS.map(([id, t, y]) => shape(id, 'Swimlane', t, { x: 5, y, w: 10, h: 2.5 })).join('');
  // A group 2 by 4, pinned in Reception and turned a quarter turn: its steps, one above and one below its pin in its
  // own coordinates (in Host and in Security office, were it not turned), lie left and right of the pin, in Reception.
  const inner = shape(31, 'Process', 'Scan the visitor ID', { x: 1, y: 0 }) + shape(32, 'Process', 'Print the visitor badge', { x: 1, y: 4 }) + line(33);
  const g = await read(file({ pages: [{ name: 'Badges', shapes: bands + shape(30, 'Start/End', 'Visitor arrives', { x: 1, y: 6 }) + group(40, { x: 5, y: 6, w: 2, h: 4, angle: Math.PI / 2 }, inner) + line(34), connects: glue(33, 31, 32) + glue(34, 30, 31) }] }));
  assert.deepEqual(laneOf(g), { 'Visitor arrives': 'Reception', 'Scan the visitor ID': 'Reception', 'Print the visitor badge': 'Reception' });
  assert.deepEqual(g.edges.map(e => [e.from, e.to]).sort(), [['30', '31'], ['31', '32']]);
  assert.deepEqual(g.warnings, []);
});

test('a page turned a quarter turn: the lanes stand upright, listed left to right, each step still in its lane', async () => {
  // Every point (x, y) of the badges drawing is turned to (12 - y, x), and every shape carries the turn.
  const turn = (x: number, y: number) => ({ x: 12 - y, y: x });
  const bands = BANDS.map(([id, t, y]) => shape(id, 'Swimlane', t, { ...turn(5, y), w: 10, h: 2.5, angle: Math.PI / 2 })).join('');
  const g = await read(file({ pages: [{ name: 'Badges', shapes: bands + steps(turn, Math.PI / 2) + PATHS, connects: PATH_GLUE }] }));
  assert.deepEqual(g.lanes.map(l => l.name), ['Host', 'Reception', 'Security office']);
  assert.deepEqual(laneOf(g), IN_BANDS);
});

test('several pages, the first a background: the first page in front is read and named; the background is not', async () => {
  const flow = shape(1, 'Start/End', 'Badge request received', { x: 1, y: 1 }) + shape(2, 'Process', 'Print the visitor badge', { x: 3, y: 1 }) + line(10);
  const g = await read(file({ pages: [
    { name: 'Made-up frame', background: true, shapes: shape(1, 'Process', 'Not a step: the background', { x: 1, y: 1 }) },
    { name: 'Overview', shapes: flow, connects: glue(10, 1, 2) },
    { name: 'Detail', shapes: shape(1, 'Process', 'Not read: the second page', { x: 1, y: 1 }) },
  ] }));
  assert.deepEqual(g.nodes.map(n => n.label), ['Badge request received', 'Print the visitor badge']);
  assert.deepEqual(g.warnings, [VISIO_WORDS.pages(2, 'Overview')]);
  assert.equal(g.warnings[0], 'The file has 2 pages; only the first, "Overview", was read.');
});

test('an off-page reference: the flow is said to continue on another page; nothing of that page is guessed', async () => {
  const shapes = shape(1, 'Process', 'Check the visitor details', { x: 1, y: 1 }) + shape(2, 'Off-page reference', 'Approvals', { x: 3, y: 1 }) + line(10, 'Needs approval');
  const g = await read(file({ pages: [{ name: 'Badges', shapes, connects: glue(10, 1, 2) }] }));
  assert.deepEqual(g.nodes.map(n => n.label), ['Check the visitor details']);
  assert.deepEqual(g.edges, []);
  assert.deepEqual(g.warnings, [VISIO_WORDS.offPage('Approvals'), VISIO_WORDS.connectorToLeftOut('Needs approval')]);
});

test('a step with a link: the step is read; the link is said and not opened, and its address is not repeated', async () => {
  const link = '<Section N="Hyperlink"><Row N="Row_1"><Cell N="Address" V="https://example.invalid/made-up-badge-policy"/></Row></Section>';
  const g = await read(file({ pages: [{ name: 'Badges', shapes: shape(1, 'Process', 'Check the badge policy', { x: 1, y: 1 }, link) }] }));
  assert.deepEqual(g.nodes.map(n => n.label), ['Check the badge policy']);
  assert.deepEqual(g.warnings, [VISIO_WORDS.link('Check the badge policy')]);
  assert.ok(!JSON.stringify(g).includes('example.invalid'));
});

const PLAIN: Drawing = { pages: [{ name: 'Badges', shapes: shape(1, 'Start/End', 'Badge request received', { x: 1, y: 1 }) + shape(2, 'Process', 'Print the visitor badge', { x: 3, y: 1 }) + line(10), connects: glue(10, 1, 2) }] };
const up = (name: string, bytes: Uint8Array) => parseFile({ name, bytes, sourceId: 'flow-1' });

test('a file with macros (.vsdm): the drawing is read, and the macros are said to be neither run nor read', async () => {
  const r = await up('badges.vsdm', zipStored([...drawing(PLAIN), ['visio/vbaProject.bin', 'MADE UP: stands for a macro project']]));
  assert.equal(r.status, 'ok');
  assert.ok(r.status === 'ok' && r.format === 'vsdx' && r.warnings.includes(VISIO_WORDS.macros));
  assert.ok(!JSON.stringify(r).includes('macro project'));
});

test('refused, in plain words: a file over the size limit, an older .vsd (named .vsd or .vsdx), and files that are not Visio at all', async () => {
  const big = new Uint8Array(MAX_FILE_BYTES + 1);
  big.set([0x50, 0x4b, 0x03, 0x04]);
  assert.deepEqual(await up('badges.vsdx', big), { status: 'unsupported', format: 'unknown', message: 'Files larger than 25 MB are not supported.' });
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
  assert.deepEqual(await up('badges.vsd', ole), { status: 'unsupported', format: 'unknown', message: VISIO_WORDS.oldFormat });
  assert.deepEqual(await up('badges.vsdx', ole), { status: 'unsupported', format: 'unknown', message: VISIO_WORDS.oldFormat });
  const notVisio = { status: 'unsupported', format: 'unknown', message: VISIO_WORDS.notVisio };
  assert.deepEqual(await up('badges.vsdx', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), notVisio, 'an image renamed');
  assert.deepEqual(await up('badges.vsdx', new TextEncoder().encode('Made-up notes, not a drawing')), notVisio, 'text renamed');
  assert.deepEqual(await up('badges.vsdx', zipStored([['word/document.xml', '<w:document/>']])), notVisio, 'a Word file renamed');
  // And the made-up drawing itself is read through the same door.
  assert.equal((await up('badges.vsdx', file(PLAIN))).status, 'ok');
});

test('nothing left out is guessed into the graph, in any of the files above', async () => {
  const boxes = BANDS.map(([id, t, y]) => shape(id, 'Rectangle', t, { x: 5, y, w: 10, h: 2.5 })).join('');
  const g = await read(file({ pages: [{ name: 'Badges', shapes: boxes + steps() + shape(2, 'Off-page reference', 'Approvals', { x: 11, y: 1 }) + PATHS, connects: PATH_GLUE }] }));
  for (const word of ['Host', 'Reception', 'Security office', 'Approvals']) assert.ok(!labels(g).includes(word), word);
});
