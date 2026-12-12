// A path's label on the map never runs into another path's label or onto a shape (third chat, block 2 of the review
// of 12 December 2026's second pass; #430's finding: on the big process's simple flow, three long "No" labels of
// decisions that skip steps ran across the "Yes" below them). Measured on every made-up process the repository holds,
// down the page, in both shapes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { bigModel } from '../docs/bigModel.ts';
import { largeModel } from '../docs/largeModel.ts';
import { flowPicture, verticalLayout } from './svg.ts';

type Box = { id: string; x0: number; y0: number; x1: number; y1: number };
const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const read = (p: string): ProcessModel => JSON.parse(fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8'));
const MODELS: [string, ProcessModel][] = [
  ['big', bigModel()], ['large', largeModel()],
  ...['ap-invoice', 'badge-tool', 'onboarding', 'refunds'].map((c): [string, ProcessModel] => [c, read(`eval/corpus/${c}/expected.model.json`)]),
  ['demo', (JSON.parse(fs.readFileSync(new URL('../../public/demo-data/sample.json', import.meta.url), 'utf8')) as { revisions: { model: ProcessModel }[] }).revisions[0]!.model],
];

/** Each line of each path's label as the picture draws it: 10 pixels semi-bold, about 6 pixels a character. */
function pathLabels(svg: string): (Box & { label: string; end: boolean; lines: string[] })[] {
  const out: (Box & { label: string; end: boolean; lines: string[] })[] = [];
  for (const [n, t] of [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"( text-anchor="end")? font-size="10" font-weight="600"[^>]*><title>([^<]*)<\/title>((?:<tspan[^>]*>[^<]*<\/tspan>)+)<\/text>/g)].entries()) {
    const x = Number(t[1]);
    let y = Number(t[2]);
    const lines = [...t[5]!.matchAll(/<tspan x="[\d.-]+" dy="(\d+)">([^<]*)<\/tspan>/g)];
    for (const [k, s] of lines.entries()) {
      if (k) y += Number(s[1]);
      const w = s[2]!.length * 6;
      out.push({ id: `${n}:${k}`, label: t[4]!, end: Boolean(t[3]), lines: lines.map(l => l[2]!), x0: t[3] ? x - w : x, y0: y - 7, x1: t[3] ? x : x + w, y1: y + 2 });
    }
  }
  return out;
}

test('down the page, no path\'s label runs into another path\'s label or onto a shape, on every made-up process', () => {
  for (const [name, m] of MODELS) for (const shape of ['simple', 'swimlanes'] as const) {
    const p = flowPicture(m, { shape });
    const L = verticalLayout(m, { shape });
    const shapes: Box[] = L.graph.nodes.map(n => { const c = L.centre(n), h = L.half(n); return { id: n.id, x0: c.x - h.w, y0: c.y - h.h, x1: c.x + h.w, y1: c.y + h.h }; });
    const labels = pathLabels(p.svg);
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        if (labels[i]!.id.split(':')[0] === labels[j]!.id.split(':')[0]) continue;
        assert.ok(!hit(labels[i]!, labels[j]!), `${name}, ${shape}: "${labels[i]!.label}" runs into "${labels[j]!.label}"`);
      }
      for (const s of shapes) assert.ok(!hit(labels[i]!, s), `${name}, ${shape}: "${labels[i]!.label}" lies on ${s.id}`);
    }
  }
});

test('a long label of a path that skips rows ends left of its drop, shortened to the room there and whole on hover; a short one stays where it was', () => {
  const p = flowPicture(bigModel(), { shape: 'simple' });
  const moved = pathLabels(p.svg).filter(l => l.end);
  assert.equal(new Set(moved.map(l => l.id.split(':')[0])).size, 3, 'the three long "No" labels of #430');
  for (const l of moved) {
    // Whole on hover, shortened on the map, never more than three lines.
    assert.equal(l.label, 'No, the supplier is asked for the missing papers');
    assert.ok(l.lines.length <= 3);
    assert.ok(l.lines.join(' ').replace(/…$/, '').length < l.label.length);
    assert.ok(l.x0 >= 0, 'inside the picture');
  }
  // No other made-up process has a label long enough to move: their maps are the same as before.
  for (const [name, m] of MODELS.filter(([n]) => n !== 'big')) for (const shape of ['simple', 'swimlanes'] as const) {
    assert.equal(pathLabels(flowPicture(m, { shape }).svg).filter(l => l.end).length, 0, `${name}, ${shape}`);
  }
  // Across the page, nothing changes.
  assert.ok(!flowPicture(bigModel(), { shape: 'simple', across: true }).svg.includes('text-anchor="end" font-size="10" font-weight="600"'));
});
