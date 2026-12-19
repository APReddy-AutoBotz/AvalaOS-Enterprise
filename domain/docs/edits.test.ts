import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProcessModel } from '../processModel/types.ts';
import { assessProcess } from '../assess/process.ts';
import { emptyDecisions } from '../assess/decisions.ts';
import { updateFact } from '../processModel/patch.ts';
import { buildPdd } from './pdd.ts';
import { toMarkdown } from './markdown.ts';
import { applyLayout } from './layout.ts';
import { applyEdits, EditError, htmlToShow, newEdit, richMarkdown, richParas, sanitizeHtml, savesNothing, TOO_LONG_TO_SHOW } from './edits.ts';

const gold: ProcessModel = JSON.parse(readFileSync(new URL('../../eval/corpus/ap-invoice/expected.model.json', import.meta.url), 'utf8'));
const pdd = (m: ProcessModel) => buildPdd({ model: m, assessment: assessProcess(m), decisions: emptyDecisions(), sources: [], revision: { label: 'r', state: 'working', date: 'd' } });
const sec = (d: ReturnType<typeof pdd>, n: string) => d.sections.find(s => s.number === n)!;

test('sanitising keeps only the editor\'s tags and drops attributes, scripts and comments', () => {
  assert.equal(sanitizeHtml('<p onclick="x()">Hi <strong class="a">there</strong><script>alert(1)</script><!-- c --><img src=x onerror=y></p>'), '<p>Hi <strong>there</strong></p>');
  assert.equal(sanitizeHtml('<a href="javascript:x">link</a>'), 'link');
  assert.throws(() => sanitizeHtml('x'.repeat(100_001)), EditError);
});

test('text read back from the database is cleaned again before it is shown', () => {
  // What someone could save by writing to the database directly, not through the editor.
  const planted = [
    '<p>Hi<img src=x onerror=alert(1)></p>',
    '<p onmouseover="alert(1)">Hi</p>',
    '<svg/onload=alert(1)>',
    '<scr<script>x</script>ipt>alert(1)</script>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<p>Hi</p><img src=x onerror=alert(1)',
    '<details open ontoggle=alert(1)>',
    '<a href="javascript:alert(1)">x</a>',
  ];
  for (const html of planted) {
    const shown = htmlToShow(html);
    assert.doesNotMatch(shown, /<(?!\/?(?:p|ul|ol|li|strong|em|b|i|br|h3|h4)>)/, `${html} → ${shown}`);
    assert.doesNotMatch(shown, /<[a-z0-9]+\s[^>]*>/i, `no tag keeps an attribute: ${html} → ${shown}`);
  }
  assert.equal(htmlToShow('<p>Hi</p><img src=x onerror=alert(1)'), '<p>Hi</p>&lt;img src=x onerror=alert(1)');
  // What the editor itself saves shows exactly as before.
  const edited = '<p>We <strong>always</strong> post <em>same day</em> &amp; 2 &lt; 3.</p><ul><li><p>First</p></li></ul><h3>Next</h3><p>a<br>b</p>';
  assert.equal(htmlToShow(edited), edited);
  assert.equal(htmlToShow('x'.repeat(100_001)), TOO_LONG_TO_SHOW);
});

test('edited HTML reads back as paragraphs, list items and runs for Word and Markdown', () => {
  const html = '<p>We <strong>always</strong> post <em>same day</em>.</p><ul><li><p>First</p></li><li><p>Second</p></li></ul><ol><li><p>One</p></li></ol>';
  const p = richParas(html);
  assert.deepEqual(p.map(x => x.kind), ['p', 'li', 'li', 'li']);
  assert.deepEqual(p[0].runs, [{ text: 'We ' }, { text: 'always', bold: true }, { text: ' post ' }, { text: 'same day', italic: true }, { text: '.' }]);
  assert.equal(p[3].ordered, true);
  assert.equal(richMarkdown(html), 'We **always** post *same day*.\n\n- First\n- Second\n1. One');
  assert.equal(richMarkdown('<p>Cut it.<strong> Always.</strong></p>'), 'Cut it. **Always.**');
});

test('an edit replaces the narrative, keeps the tables, survives a rebuild and a layout, and needs review when the generated text changes', () => {
  const d = pdd(gold);
  const s = sec(d, '2.1');
  const e = newEdit('pdd', s, '<p>Our own overview of the AP process.</p>');
  const once = applyEdits(d, [e]);
  const edited = sec(once.doc, '2.1');
  assert.equal(once.status[s.id].state, 'edited');
  assert.equal(edited.blocks.filter(b => b.kind === 'rich').length, 1);
  assert.equal(edited.blocks.filter(b => b.kind === 'paragraph').length, 0);
  assert.equal(edited.blocks.filter(b => b.kind !== 'rich').length, s.blocks.filter(b => !['paragraph', 'list', 'callout'].includes(b.kind)).length);
  assert.match(toMarkdown(once.doc), /Our own overview of the AP process\./);
  // Rebuilt from the same model and moved by a layout: still edited, same section.
  const laid = applyLayout(pdd(gold), { sections: { '2.1': { title: 'Overview' } }, order: ['2', '1'], custom: [] });
  const again = applyEdits(laid, [e]);
  assert.equal(again.status[s.id].state, 'edited');
  assert.ok(again.doc.sections.find(x => x.id === s.id)!.blocks.some(b => b.kind === 'rich'));
  // The model changes what section 1.2 says: an edit made before is flagged, and the generated text is offered.
  const s12 = sec(d, '1.2');
  const e12 = newEdit('pdd', s12, '<p>Objectives as we see them.</p>');
  const m2 = updateFact(gold, { target: { kind: 'meta', field: 'objective' }, value: 'Post every invoice within two days.' }).model;
  const after = applyEdits(pdd(m2), [e, e12]);
  assert.equal(after.status[s12.id].state, 'needs_review');
  assert.match(after.status[s12.id].generatedHtml, /within two days/);
  assert.equal(after.status[s.id].state, 'edited');
  // Edits for another document type are ignored.
  assert.equal(applyEdits(d, [{ ...e, docType: 'brd' }]).status[s.id].state, 'generated');
});

test('an empty edit is refused', () => {
  assert.throws(() => newEdit('pdd', sec(pdd(gold), '2.1'), '<p> </p>'), EditError);
});

test('Save with no change saves nothing, except where the section waits for review', () => {
  const opened = '<p>Invoices are checked <strong>twice</strong>.</p><ul><li><p>One</p></li></ul>';
  assert.equal(savesNothing(opened, opened, 'generated'), true);
  assert.equal(savesNothing(opened, opened, 'edited'), true);
  // The same words as the editor writes them back: attributes and tags the documents do not keep fall away.
  assert.equal(savesNothing('<p class="x">Invoices are checked <strong>twice</strong>.</p><ul><li><p>One</p></li></ul>', opened, 'edited'), true);
  assert.equal(savesNothing('<p>Invoices are checked <strong>twice</strong>!</p><ul><li><p>One</p></li></ul>', opened, 'edited'), false, 'a word changed');
  assert.equal(savesNothing('<p>Invoices are checked twice.</p><ul><li><p>One</p></li></ul>', opened, 'edited'), false, 'bold taken off');
  assert.equal(savesNothing(opened, opened, 'needs_review'), false, 'saving records that the new generated text was seen');
  assert.equal(savesNothing('x'.repeat(100_001), opened, 'edited'), false, 'too long is for the save to refuse, not to skip');
});
