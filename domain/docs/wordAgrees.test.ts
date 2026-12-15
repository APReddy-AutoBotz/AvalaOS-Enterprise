// The documents, swept (second chat, overnight plan of 16 December 2026, block 2): each document's Word download says
// what the document says, word for word (headings, paragraphs, tables, lists, numbers, warnings and open items),
// with and without a company template, and after a person's edits in it; making it again keeps a person's edits or
// says plainly that it does not. MADE UP FOR AVALA OS: every process and edit here is made up.
//
// Word is read back with Avala OS's own Word reader, as any added .docx is. The screen draws the same tree with the
// same words (domain/docs/words.ts); tests/e2e/documents-word.spec.ts holds the screen to the Word file itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { assessProcess } from '../assess/process.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { buildBrd } from './brd.ts';
import { buildPdd } from './pdd.ts';
import { buildFrd } from './frd.ts';
import { buildSdd } from './sdd.ts';
import { buildAgent } from './agent.ts';
import { buildTests } from './tests.ts';
import { buildEvidence } from './evidence.ts';
import { docxDocument, docxStyleFrom, type DocxStyle } from './docx.ts';
import { readWordTemplate } from './branding.ts';
import { applyEdits, makeEdit, narrativeHtml, hashText, type SectionEdit } from './edits.ts';
import { bodyLines, blockLines, editsNotShown, STATUS_NOTE } from './words.ts';
import { toMarkdown } from './markdown.ts';
import { parseFile } from '../ingest/parsers/index.ts';
import { setProcessMetric, setPurpose } from '../processModel/patch.ts';
import { loadSample } from './fixtures/keepSample.ts';
import { deriveRequirements } from '../requirements/derive.ts';
import type { DocInput } from './common.ts';
import type { DocTree } from './tree.ts';
import type { ProcessModel } from '../processModel/types.ts';

const gold = (dir: string): ProcessModel => JSON.parse(fs.readFileSync(new URL(`../../eval/corpus/${dir}/expected.model.json`, import.meta.url), 'utf8'));
// A made-up logo: a one-pixel PNG.
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function companyTemplate(): Promise<DocxStyle> {
  const company = new Document({
    styles: { default: { document: { run: { font: 'Georgia' } } }, paragraphStyles: [{ id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', run: { color: '7A1F5C', bold: true, font: 'Georgia' } }] },
    sections: [{ children: [new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Made-up company heading')] }), new Paragraph({ text: 'Made-up body text' })] }],
  });
  const read = await readWordTemplate('Made-up company template.docx', new Uint8Array(await Packer.toBuffer(company)));
  return docxStyleFrom({ organisation: 'Made-up Company', font: read.font!, accent: read.accent!, logo: LOGO, template: read.template });
}

/** Word's body as read back: from the first section's heading to the end, one line a paragraph or table row. */
async function wordBody(doc: DocTree, style?: DocxStyle): Promise<string[]> {
  // The browser draws each map as a picture before the download (DocumentsStage.tsx, withPngFigures): so here.
  const drawn: DocTree = { ...doc, sections: doc.sections.map(s => ({ ...s, blocks: s.blocks.map(b => (b.kind === 'figure' ? { ...b, png: LOGO } : b)) })) };
  const bytes = new Uint8Array(await Packer.toBuffer(docxDocument(drawn, { draft: true, style })));
  const r = await parseFile({ name: 'made-up.docx', bytes, sourceId: 'w' });
  assert.equal(r.status, 'ok');
  if (r.status !== 'ok') return [];
  const lines = r.segments.map(s => s.text);
  const first = doc.sections[0] ? `${doc.sections[0].number} ${doc.sections[0].title}` : '';
  // The body starts after the contents: Word may keep the contents' own lines, headings among them, in the file.
  const toc = lines.findIndex(l => l.startsWith('If the contents are empty'));
  const at = lines.findIndex((l, i) => i > toc && norm(l) === norm(first));
  assert.ok(at >= 0, `the first heading "${first}" is in the Word file`);
  return lines.slice(at);
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Lines as a reader of the Word file gets them: Avala OS's reader keeps no empty line, and splits a very long one. */
const lines = (xs: string[]) => xs.map(norm).filter(Boolean).join('\n');

/** A person's edit with every kind of text the editor makes: bold, italic, a list, a numbered list, a heading, a line break. */
const EDIT = '<p>Made-up: the clerk <strong>checks</strong> each invoice <em>twice</em>.<br>A second line after a break.</p><ul><li>First made-up point</li><li>Second made-up point</li></ul><h3>A made-up heading</h3><ol><li>One</li><li>Two</li></ol>';

async function processes() {
  const sample = await loadSample();
  const input = (model: ProcessModel, decisions = emptyDecisions()): DocInput => {
    const assessment = assessProcess(model, { decisions });
    return { model, assessment, decisions, sources: [], requirements: deriveRequirements(model, assessment).map((r, i) => ({ ...r, id: `r${i}`, code: `${r.kind}-${String(i + 1).padStart(3, '0')}`, state: 'active' })) as never, revision: { label: 'Working draft', state: 'working', date: '16 December 2026' } };
  };
  const onboarding = setPurpose(gold('onboarding'), { value: 'as_is', by: null, at: '2026-12-16T00:00:00Z' }).model;
  // A figure only assumed, so the documents show a status in words.
  const assumed = setProcessMetric(gold('refunds'), { kind: 'volume', value: 300, period: 'month' }).model;
  assumed.meta.metrics.forEach(x => { if (x.kind === 'volume') x.status = 'assumed'; });
  return [
    { name: 'the demo\'s sample', input: { ...input(sample.model, sample.decisions ?? emptyDecisions()), sources: sample.sources } },
    { name: 'invoice processing (gold)', input: input(gold('ap-invoice')) },
    { name: 'employee onboarding, documented as it is (gold)', input: input(onboarding) },
    { name: 'customer refunds, a figure assumed (gold)', input: input(assumed) },
    { name: 'visitor badges, a tool to be built (gold)', input: input(gold('badge-tool')) },
  ];
}

const BUILDERS: { type: string; build: (i: DocInput) => DocTree }[] = [
  { type: 'BRD', build: buildBrd }, { type: 'PDD', build: buildPdd }, { type: 'FRD', build: buildFrd }, { type: 'SDD', build: buildSdd },
  { type: 'Agent', build: buildAgent }, { type: 'Tests', build: i => buildTests(i) },
  { type: 'Evidence pack', build: i => buildEvidence({ ...i, revisions: [{ revNo: 1, state: 'working', createdAt: '2026-12-16T00:00:00Z', approvedAt: null, approvedBy: null }], revNo: 1, allSources: [], proposals: [], boardStatus: {}, testEdits: [], comments: [], names: {} }) },
];

test('every block reads the same in the document and in Word: a warning says "Caution.", a status in the screen\'s words', async () => {
  const doc: DocTree = { type: 'pdd', title: 'Made-up', subtitle: 'Made-up process', control: [], openItems: [], sections: [{ id: 'a', number: '1', title: 'Made-up section', level: 1, blocks: [
    { kind: 'paragraph', text: 'A made-up paragraph.' },
    { kind: 'list', items: ['First', 'Second'] },
    { kind: 'callout', tone: 'warning', text: 'A made-up warning.' },
    { kind: 'callout', tone: 'info', text: 'A made-up note.' },
    { kind: 'openItem', item: { text: 'Who approves made-up refunds?', owner: null } },
    { kind: 'keyValue', caption: 'Made-up facts', rows: [{ key: 'Volume', value: { text: '1,200 a month', status: 'assumed' } }, { key: 'Owner', value: { text: 'Not provided', missing: true } }] },
    { kind: 'table', caption: 'Made-up steps', columns: ['#', 'Step', 'Who'], rows: [[{ text: '1' }, { text: 'Log it', status: 'inferred' }, { text: 'Clerk', status: 'typical' }], [{ text: '2' }, { text: 'Check it' }, { text: 'Unknown', status: 'unknown' }]], empty: '' },
    { kind: 'table', caption: 'Made-up exceptions', columns: ['Exception'], rows: [], empty: 'None recorded.' },
    { kind: 'rich', html: EDIT },
  ] }] };
  assert.equal(lines(await wordBody(doc)), lines(bodyLines(doc)));
  assert.deepEqual(blockLines(doc.sections[0]!.blocks[2]!), ['Caution. A made-up warning.']);
  assert.deepEqual(blockLines(doc.sections[0]!.blocks[5]!), ['Made-up facts', 'Volume | 1,200 a month (Assumption)', 'Owner | Not provided']);
  // Markdown says the same words.
  const md = toMarkdown(doc);
  for (const w of ['**Caution.** A made-up warning.', '1,200 a month *(Assumption)*', 'Log it *(Inferred)*', 'Clerk *(Typical, not confirmed)*', 'Unknown *(Unknown)*']) assert.ok(md.includes(w), w);
  // The screen's badges say the same words (journey/process/widgets.tsx reads STATUS_NOTE).
  assert.deepEqual(STATUS_NOTE, { stated: null, 'user-confirmed': null, inferred: 'Inferred', assumed: 'Assumption', typical: 'Typical, not confirmed', unknown: 'Unknown' });
});

test('a line break a person typed is a line break in Word, not a run-on line', async () => {
  const doc: DocTree = { type: 'pdd', title: 'T', subtitle: 'S', control: [], openItems: [], sections: [{ id: 'a', number: '1', title: 'One', level: 1, blocks: [{ kind: 'rich', html: '<p>Line one<br>line two</p>' }] }] };
    const bytes = new Uint8Array(await Packer.toBuffer(docxDocument(doc, { draft: false })));
  const zip = (await import('../ingest/zip.ts')).openZip(bytes);
  const body = new TextDecoder().decode((await zip.read('word/document.xml'))!);
  assert.match(body, /Line one<\/w:t>(?:(?!line two)[\s\S])*<w:br\/>(?:(?!line two)[\s\S])*line two/);
  assert.doesNotMatch(body, /Line one\nline two/);
});

test('each document of every made-up process says in Word what it says on screen, with and without a company template, and after a person\'s edit', async () => {
  const template = await companyTemplate();
  const looks: { name: string; style?: DocxStyle }[] = [{ name: 'the plain look' }, { name: 'a company template, an organisation and a logo', style: template }];
  const found: string[] = [];
  let checked = 0;
  for (const p of await processes()) {
    for (const b of BUILDERS) {
      const raw = b.build(p.input);
      // A person edits the first section with words of its own.
      const first = raw.sections.find(s => s.blocks.some(x => x.kind === 'paragraph' || x.kind === 'list'));
      const edits: SectionEdit[] = first ? [makeEdit(raw.type, first.id, EDIT, hashText(narrativeHtml(first)))] : [];
      for (const [label, doc] of [['as made', raw], ['after a person\'s edit', applyEdits(raw, edits).doc]] as const) {
        for (const look of looks) {
          checked++;
          const want = lines(bodyLines(doc)), got = lines(await wordBody(doc, look.style));
          if (want !== got) {
            const a = want.split('\n'), w = got.split('\n');
            const i = a.findIndex((x, k) => x !== w[k]);
            found.push(`${p.name}, ${b.type}, ${label}, ${look.name}: line ${i + 1} reads "${a[i]}" on screen and "${w[i]}" in Word`);
          }
        }
      }
    }
  }
  assert.ok(checked >= 120, `only ${checked} documents`);
  assert.deepEqual(found, []);
});

test('making a document again keeps a person\'s edit, says it needs review when the generated text moved, and says so when its section went', async () => {
  for (const p of await processes()) {
    const raw = buildPdd(p.input);
    const first = raw.sections.find(s => s.blocks.some(x => x.kind === 'paragraph'))!;
    const edit = makeEdit(raw.type, first.id, EDIT, hashText(narrativeHtml(first)));
    // Made again from the same process: the edit stays, as edited.
    const again = applyEdits(buildPdd(p.input), [edit]);
    assert.equal(again.status[first.id]!.state, 'edited', p.name);
    assert.ok(bodyLines(again.doc).includes('A made-up heading'), p.name);
    // Its section's generated text moved: the edit stays and the section says it needs review.
    const moved = applyEdits(buildPdd(p.input), [{ ...edit, baseHash: 'an older text' }]);
    assert.equal(moved.status[first.id]!.state, 'needs_review', p.name);
    assert.ok(bodyLines(moved.doc).includes('A made-up heading'), p.name);
  }
  // A process documented as it is drops the To-Be sections: an edit to one is named, not dropped from sight.
  const sample = (await processes())[0]!.input;
  const pdd = buildPdd(sample);
  const toBe = pdd.sections.find(s => s.title === 'In scope for automation')!;
  const edit = makeEdit('pdd', toBe.id, '<p>Made-up: only invoices under 50,000 are in scope.</p>', hashText(narrativeHtml(toBe)));
  const asIs = buildPdd({ ...sample, model: setPurpose(sample.model, { value: 'as_is', by: null, at: '2026-12-16T00:00:00Z' }).model });
  assert.equal(applyEdits(asIs, [edit]).doc.sections.some(s => s.id === toBe.id), false, 'the section is gone');
  assert.deepEqual(editsNotShown(asIs, [edit]), [{ sectionKey: toBe.id, opening: 'Made-up: only invoices under 50,000 are in scope.' }]);
  assert.deepEqual(editsNotShown(pdd, [edit]), []);
});
