// Documents at size with a company's Word template (third chat, block 4 of the review of 12 December 2026). The big
// made-up process (bigModel.ts: 150 steps, 60 rules, 40 exceptions, 280 questions) gives its seven documents (BRD,
// PDD, FRD, SDD, agent definition, test pack, a question pack) and the evidence pack; each is written as Word with our
// own look and with three made-up company templates (fixtures/wordTemplates.ts). Each file is timed and measured, and
// read back: every section's heading is there; every style the document names is in the file's styles; no style
// numbers itself on top of our numbers; the PDD holds every step. What a template would break without
// wordTemplate.ts is printed beside it. Needs the docx library: where it is not installed, the test says so and skips.
// The map pictures are added by the browser, so they are not in these files (big.test.ts measures the slices).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bigModel, bigSources } from './bigModel.ts';
import { assessProcess } from '../assess/process.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { deriveRequirements } from '../requirements/derive.ts';
import { reconcile } from '../requirements/register.ts';
import { buildPdd } from './pdd.ts';
import { buildBrd } from './brd.ts';
import { buildFrd } from './frd.ts';
import { buildSdd } from './sdd.ts';
import { buildAgent } from './agent.ts';
import { buildTests } from './tests.ts';
import { buildEvidence, type EvidenceInput } from './evidence.ts';
import { deriveProposals } from '../workitems/derive.ts';
import type { Proposal } from '../workitems/register.ts';
import { triage } from '../questions/triage.ts';
import { buildPacks, packDocument } from '../questions/packs.ts';
import { openZip } from '../ingest/zip.ts';
import type { DocxStyle } from './docx.ts';
import type { DocTree } from './tree.ts';
import { TEMPLATES } from './fixtures/wordTemplates.ts';

const m = bigModel();
const assessment = assessProcess(m);
const requirements = reconcile(deriveRequirements(m, assessment), []).requirements;
const input = { model: m, assessment, decisions: emptyDecisions(), sources: bigSources(), requirements, revision: { label: 'Revision 1', state: 'working' as const, date: '12 December 2026' } };

/** The seven documents and the evidence pack, built as the Documents stage builds them. */
function documents(): { name: string; doc: DocTree }[] {
  const proposals = deriveProposals(input, []).proposals.map((p, i) => ({ ...p, state: 'proposed', rejectedReason: null, edited: false, order: i, workItemId: null }) as unknown as Proposal);
  const evidence = {
    ...input, revisions: [{ revNo: 1, state: 'working', createdAt: '2026-12-12T00:00:00Z', approvedAt: null, approvedBy: null }], revNo: 1,
    allSources: bigSources().map(s => ({ ...s, kind: 'Text', createdAt: '2026-12-12T00:00:00Z', passages: 6, archived: false })),
    proposals, boardStatus: {}, testEdits: [], comments: [], names: {},
  } as unknown as EvidenceInput;
  const packs = buildPacks(triage(m, assessment), m);
  const biggest = [...packs].sort((a, b) => b.items.length - a.items.length)[0]!;
  return [
    { name: 'BRD', doc: buildBrd(input) }, { name: 'PDD', doc: buildPdd(input) }, { name: 'FRD', doc: buildFrd(input) }, { name: 'SDD', doc: buildSdd(input) },
    { name: 'Agent definition', doc: buildAgent(input) }, { name: 'Test pack', doc: buildTests(input) },
    { name: `Question pack (${biggest.label}, ${biggest.items.length} questions)`, doc: packDocument(biggest, m.meta.name, '12 December 2026') },
    { name: 'Evidence pack', doc: buildEvidence(evidence) },
  ];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const inWord = (xml: string, text: string) => xml.includes(esc(text)) || xml.includes(text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
const ids = (xml: string, tag: string) => new Set([...xml.matchAll(new RegExp(`<w:${tag} w:val="([^"]*)"`, 'g'))].map(x => x[1]!));
const defined = (styles: string) => new Set([...styles.matchAll(/<w:style\b[^>]*w:styleId="([^"]*)"/g)].map(x => x[1]!));
const numberedStyles = (styles: string) => [...styles.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)].filter(x => /w:type="paragraph"/.test(x[1]!) && /<w:numPr\b/.test(x[2]!)).map(x => /w:styleId="([^"]*)"/.exec(x[1]!)![1]!);

test('the seven documents and the evidence pack of the big process are built, each with its sections', () => {
  const docs = documents();
  assert.equal(docs.length, 8);
  for (const { name, doc } of docs) assert.ok(doc.sections.length >= 2, name);
  assert.ok(docs.find(d => d.name === 'Agent definition')!.doc.sections.length > 0);
});

test('the big process\'s seven documents and evidence pack as Word, with our look and three company templates: times, sizes, and nothing broken', async (t) => {
  const docx = await import('docx').catch(() => null);
  if (!docx) { t.skip('the docx library is not installed here'); return; }
  const { docxDocument, DEFAULT_DOCX_STYLE } = await import('./docx.ts');
  const looks: { name: string; style: DocxStyle; raw: string | null }[] = [
    { name: 'our own look', style: DEFAULT_DOCX_STYLE, raw: null },
    ...TEMPLATES.map(x => ({ name: x.name, style: { ...DEFAULT_DOCX_STYLE, font: x.font, ...(x.accent ? { accent: x.accent } : {}), organisation: x.name, stylesXml: x.styles }, raw: x.styles })),
  ];
  const docs = documents();
  const rows: string[] = [];
  let worst = 0;
  for (const { name, doc } of docs) {
    for (const look of looks) {
      const t0 = performance.now();
      const buf = await docx.Packer.toBuffer(docxDocument(doc, { draft: true, style: look.style }));
      const ms = performance.now() - t0;
      worst = Math.max(worst, ms);
      const zip = openZip(new Uint8Array(buf));
      const body = (await zip.readText('word/document.xml')) ?? '';
      const styles = (await zip.readText('word/styles.xml')) ?? '';
      const header = (await zip.readText('word/header1.xml')) ?? '';
      const where = `${name}, ${look.name}`;
      // Every section's heading, in its number and title.
      for (const s of doc.sections) assert.ok(inWord(body, s.title), `${where}: "${s.title}"`);
      // Every style the document names is in the file.
      const named = new Set([...ids(body, 'pStyle'), ...ids(body, 'rStyle'), ...ids(body, 'tblStyle'), ...ids(header, 'pStyle')]);
      const have = defined(styles);
      const missing = [...named].filter(id => !have.has(id));
      assert.deepEqual(missing, [], `${where}: styles named but not in the file`);
      // No style numbers itself on top of our numbers.
      assert.deepEqual(numberedStyles(styles), [], `${where}: a style numbers itself`);
      // What the template alone would have broken.
      let broke = '';
      if (look.raw) {
        const rawHave = defined(look.raw);
        const rawMissing = [...named].filter(id => !rawHave.has(id));
        const rawNumbered = numberedStyles(look.raw).filter(id => named.has(id));
        broke = ` · without the fix: ${rawMissing.length ? `missing ${rawMissing.join(', ')}` : 'no style missing'}; ${rawNumbered.length ? `numbering itself: ${rawNumbered.join(', ')}` : 'no style used numbers itself'}`;
      }
      rows.push(`${where}: ${Math.round(buf.length / 1024)} KB in ${Math.round(ms)} ms, ${doc.sections.length} sections${broke}`);
      assert.ok(buf.length < 5_000_000, `${where}: ${buf.length} bytes`);
      if (name === 'PDD') for (const s of m.steps) assert.ok(inWord(body, s.name), `${where}: step ${s.id}`);
    }
  }
  for (const r of rows) t.diagnostic(r);
  t.diagnostic(`slowest: ${Math.round(worst)} ms`);
  assert.ok(worst < 10_000, `the slowest file took ${Math.round(worst)} ms`);
});
