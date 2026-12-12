// Editing a map on the canvas, swept (night plan 2 of 13 December 2026, third chat, task 3), as a person does it on
// Flows, "Edit the As-Is flow", on the invoice sample. Every kind of edit the editor allows: a step added in a lane and
// connected, moved into another lane, renamed and taken out; a decision added with labelled paths and one changed; a
// path added with its label, relabelled and taken out; a lane renamed; the start renamed. Undo first: every edit undone
// on the canvas, "Review changes" lists nothing; redone, each is listed in words. Saved, each is checked in the process
// as kept, in the process document (Markdown) and in both downloads (BPMN and draw.io). The rules and every kind one at
// a time: domain/flowchart/editSweep.test.ts. Made-up edits.
import fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';
import { parseBpmn } from '../../domain/flowchart/bpmn.ts';
import { parseDrawio } from '../../domain/flowchart/drawio.ts';
import { drawioPages } from '../../domain/flowchart/drawioOut.ts';
import type { FlowGraph } from '../../domain/flowchart/graph.ts';

const KEY = 'avala.journey.memory.v1';
const gold = JSON.parse(fs.readFileSync('eval/corpus/ap-invoice/expected.model.json', 'utf8'));
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();
const text = async (d: { path(): Promise<string | null> }) => fs.readFileSync((await d.path())!, 'utf8');
/** Every name a map file holds, read back as Avala OS reads one: shapes, lanes and path labels. */
const names = (g: FlowGraph) => new Set([...g.nodes.map(n => n.label.trim()), ...g.lanes.map(l => l.name.trim()), ...g.edges.map(e => e.label?.trim() ?? '')].filter(Boolean));

test('every kind of map edit: undone on the canvas, then saved and found in the process, the document and both downloads', async ({ page }) => {
  test.setTimeout(240_000);
  await signInAndCreateProcess(page);
  await stage(page, 'Process');
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await expect(page.getByTestId('save-state')).toBeVisible();
  await page.evaluate(({ gold, KEY }) => {
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.revisions.find((r: { state: string }) => r.state === 'working').model = gold;
    localStorage.setItem(KEY, JSON.stringify(s));
  }, { gold, KEY });
  await page.reload();
  await stage(page, 'Flows');
  await page.getByRole('tab', { name: 'Edit the As-Is flow' }).click();
  const canvas = page.getByTestId('bpmn-canvas');
  await expect(canvas).toContainText('Log invoice');

  // Every kind of edit, made with the editor's own commands, as dragging, typing and deleting make them.
  const made = await page.evaluate(() => {
    const m = (window as any).__bpmnModeler;
    const reg = m.get('elementRegistry'), modeling = m.get('modeling'), factory = m.get('elementFactory');
    const named = (n: string) => reg.filter((e: any) => e.businessObject?.name === n && e.type !== 'label' && !e.waypoints)[0];
    const lane = (n: string) => reg.filter((e: any) => e.type === 'bpmn:Lane' && e.businessObject.name === n)[0];
    const centreX = (e: any) => e.x + e.width / 2;
    const log = named('Log invoice'), validate = named('Validate vendor'), returned = named('Invoice returned to vendor');
    const parent = log.parent;
    const before = m.get('commandStack')._stack.length;
    // A step renamed.
    modeling.updateLabel(log, 'Made-up: log the invoice');
    // A step moved into another lane (the lanes are columns: the editor draws top to bottom).
    const lead = lane('AP Team Lead');
    modeling.moveElements([validate], { x: centreX(lead) - centreX(validate), y: 0 }, parent);
    // A step added in the AP Clerk's lane, connected from the renamed step.
    const clerk = lane('AP Clerk');
    // Inside the lane's column, near its foot, where nothing is drawn.
    const added = modeling.createShape(factory.createShape({ type: 'bpmn:Task' }), { x: centreX(clerk), y: clerk.y + clerk.height - 220 }, parent);
    modeling.updateLabel(added, 'Made-up: stamp the invoice');
    modeling.connect(log, added);
    modeling.connect(added, returned);
    // A decision added, with a labelled path.
    const gate = modeling.createShape(factory.createShape({ type: 'bpmn:ExclusiveGateway' }), { x: centreX(clerk), y: clerk.y + clerk.height - 80 }, parent);
    modeling.updateLabel(gate, 'Made-up: over the limit?');
    modeling.connect(added, gate);
    modeling.updateLabel(modeling.connect(gate, returned), 'Made-up: yes');
    // A decision changed.
    const paper = named('Paper invoice?');
    modeling.updateLabel(paper, 'Made-up: is it on paper?');
    // A path relabelled, and one taken out.
    // The "No" path, from "Paper invoice?" to "Log invoice".
    const labelled = reg.filter((e: any) => e.type === 'bpmn:SequenceFlow' && e.source === paper && e.target === log)[0];
    modeling.updateLabel(labelled, 'Made-up: on paper');
    const out = reg.filter((e: any) => e.type === 'bpmn:SequenceFlow' && e.source === log && e.target !== added)[0];
    const outTarget = out.target.businessObject.name;
    modeling.removeElements([out]);
    // A path added with its label.
    modeling.updateLabel(modeling.connect(validate, returned), 'Made-up: vendor blocked');
    // A lane renamed; the start renamed.
    modeling.updateLabel(lane('Buyer (Procurement)'), 'Made-up: Purchasing');
    modeling.updateLabel(named('Invoice sent by vendor'), 'Made-up: invoice arrives');
    // A step taken out. The editor joins its neighbours, here "Paper invoice?" and "Log invoice", which were already
    // joined: two paths between them, saved as one (#520).
    const goneName = 'Scan paper invoice';
    modeling.removeElements([named(goneName)]);
    return { commands: m.get('commandStack')._stack.length - before, outTarget, goneName };
  });
  expect(made.commands).toBeGreaterThan(10);

  // Undo, every edit: nothing to save.
  await page.evaluate(() => { const s = (window as any).__bpmnModeler.get('commandStack'); while (s.canUndo()) s.undo(); });
  await page.getByRole('button', { name: 'Review changes' }).click();
  const changes = page.getByTestId('flow-changes');
  await expect(changes.getByRole('heading')).toHaveText('No changes to the process');
  // Redo, every edit: each listed in words.
  await page.evaluate(() => { const s = (window as any).__bpmnModeler.get('commandStack'); while (s.canRedo()) s.redo(); });
  await page.getByRole('button', { name: 'Review changes' }).click();
  for (const line of [
    'Rename the step "Log invoice" to "Made-up: log the invoice"',
    'Move "Validate vendor" to AP Team Lead',
    'Add the step "Made-up: stamp the invoice" for AP Clerk',
    'Add the decision "Made-up: over the limit?"',
    'Change the decision "Paper invoice?" to "Made-up: is it on paper?"',
    `Disconnect "Log invoice" from "${made.outTarget}"`,
    'Connect "Validate vendor" to "Invoice returned to vendor" (Made-up: vendor blocked)',
    'Rename the role "Buyer (Procurement)" to "Made-up: Purchasing"',
    'Rename the start "Invoice sent by vendor" to "Made-up: invoice arrives"',
    `Remove the step "${made.goneName}"`,
  ]) await expect(changes).toContainText(line);
  await expect(changes).toContainText('Label the flow from "Paper invoice?" to "Log invoice" "Made-up: on paper"');
  await expect(changes).toContainText('Two paths are drawn from "Paper invoice?" to "Log invoice": they are saved as one, labelled "Made-up: on paper".');
  await changes.getByRole('button', { name: /^Save \d+ changes$/ }).click();
  await expect(page.getByTestId('flows-stage')).toContainText(/Saved \d+ changes to the process\./);

  // The process as kept.
  const model = await page.evaluate(KEY => JSON.parse(localStorage.getItem(KEY)!).revisions.find((r: { state: string }) => r.state === 'working').model, KEY);
  const role = (n: string) => model.roles.find((r: { id: string; name: string }) => r.name === n)?.id;
  const stepNamed = (n: string) => model.steps.find((s: { name: string }) => s.name === n);
  expect(stepNamed('Made-up: log the invoice')).toBeTruthy();
  expect(stepNamed('Validate vendor').roleIds).toEqual([role('AP Team Lead')]);
  expect(stepNamed('Made-up: stamp the invoice').roleIds).toEqual([role('AP Clerk')]);
  expect(stepNamed(made.goneName)).toBeUndefined();
  expect(model.gateways.map((g: { question: string }) => g.question)).toEqual(expect.arrayContaining(['Made-up: over the limit?', 'Made-up: is it on paper?']));
  expect(model.flows.map((f: { label?: string }) => f.label)).toEqual(expect.arrayContaining(['Made-up: yes', 'Made-up: on paper', 'Made-up: vendor blocked']));
  expect(role('Made-up: Purchasing')).toBeTruthy();
  expect(model.events.map((e: { name: string }) => e.name)).toContain('Made-up: invoice arrives');

  // Both downloads, from the maps.
  await page.getByRole('tab', { name: 'As-Is map' }).click();
  const [bpmn] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download BPMN' }).click()]);
  const [drawio] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download draw.io' }).click()]);
  expect(drawio.suggestedFilename()).toMatch(/As-Is and To-Be\.drawio$/);
  const pages = drawioPages(await text(drawio));
  const files: [string, Set<string>][] = [['BPMN', names(parseBpmn(await text(bpmn)))], ...await Promise.all(pages.map(async (p): Promise<[string, Set<string>]> => [`draw.io ${p.name}`, names(await parseDrawio(p.file))]))];
  expect(files.length).toBe(3);
  for (const [file, held] of files) {
    for (const name of ['Made-up: log the invoice', 'Made-up: stamp the invoice', 'Made-up: over the limit?', 'Made-up: is it on paper?', 'Made-up: on paper', 'Made-up: vendor blocked', 'Made-up: yes', 'Made-up: invoice arrives']) expect(held.has(name), `${file}: ${name}`).toBe(true);
    for (const name of [made.goneName, 'Log invoice', 'Paper invoice?', 'Invoice sent by vendor']) expect(held.has(name), `${file} still has ${name}`).toBe(false);
  }
  // The lane renamed, where lanes are drawn: the BPMN file and the As-Is page.
  expect(files[0]![1].has('Made-up: Purchasing')).toBe(true);
  expect(files[1]![1].has('Made-up: Purchasing')).toBe(true);
  expect(files[1]![1].has('Buyer (Procurement)')).toBe(false);

  // The process document.
  await stage(page, 'Documents');
  await page.getByRole('tab', { name: /^PDD/ }).click();
  const [md] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Markdown' }).click()]);
  const doc = await text(md);
  for (const name of ['Made-up: log the invoice', 'Made-up: stamp the invoice', 'Made-up: over the limit?', 'Made-up: is it on paper?', 'Made-up: Purchasing', 'Made-up: invoice arrives']) expect(doc, name).toContain(name);
  expect(doc).toMatch(/\| Validate vendor \| [^|]+ \| AP Team Lead \|/);
  expect(doc).not.toContain(`| ${made.goneName} |`);
});
