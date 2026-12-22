// The public homepage at "/". It loads on its own (no database client) so it opens fast for anyone.
// Every screen on it is the product itself, captured by tests/e2e/tour.spec.ts running the sample case
// in eval/corpus/ap-invoice (a made-up company). Nothing here is a mock-up.
// The tour runs about 30 seconds: five stages of six seconds, two screens each. A stage's progress bar
// is a CSS animation whose end moves to the next stage, so pausing the animation pauses the timing.
// With reduced motion nothing moves or advances on its own and both screens of a stage are shown.
// The tour starts when it comes into view, and a stage a visitor picks plays its two screens and stays.
// The page is kept short on purpose (owner, 16 November 2026: about seven screens on a laptop): each
// section says its point in a sentence or two, and the longer explanation sits behind "Read more".
import { SAMPLE_NOTE, sampleStrip } from '../../domain/site/sample.ts';
import { countEvent } from './visits.ts';
import React from 'react';
import { InquiryDialog } from './InquiryDialog.tsx';
import { SiteFooter, focus, useGo } from './site.tsx';
import { AI_PROVIDERS, type AiProvider } from '../../domain/ai/providers.ts';
import { CONTACT_EMAIL } from '../../domain/site/trust.ts';
import { TRUST_PAGES } from '../../domain/site/pages.ts';
import { NARROW, narrowFile, picture, pictureFile, type PictureName } from '../../domain/site/pictures.ts';
import { worthExample } from '../../domain/site/worthExample.ts';
import { FOUND } from '../../domain/site/illustration.ts';

const NAVY = '#002C4B';
const AMBER = '#E69F00';
const SECONDS = 6;

interface Shot { src: PictureName; alt: string; origin: string }
const TOUR: { id: string; name: string; line: string; caption: string; shots: [Shot, Shot] }[] = [
  {
    id: 'assess', name: 'Assess', line: 'Discover the requirements, score each step',
    caption: 'Requirements discovery starts from your documents and calls; what they do not say becomes a question with an owner. Each step is then scored for rules, an API, AI or a person, with its reasons.',
    shots: [
      { src: 'sources', origin: '30% 75%', alt: 'The Sources screen: three meeting transcripts, a procedure and a flowchart uploaded, with the passages read from each' },
      { src: 'assessment', origin: '30% 55%', alt: 'The Assessment screen: RPA-led automation recommended, 1 step of 20 needs AI, with the approaches ranked by score' },
    ],
  },
  {
    id: 'validate', name: 'Validate', line: 'People confirm what is true',
    caption: 'Each step shows the sources it came from. What the sources did not say stays “Not provided” until a person answers it.',
    shots: [
      { src: 'process', origin: '85% 35%', alt: 'The Process screen: 21 steps with who does them, the systems used and how many sources support each, and the questions still open' },
      { src: 'document-2', origin: '50% 12%', alt: 'A generated document where access nobody has confirmed is marked Not provided or reported, not confirmed' },
    ],
  },
  {
    id: 'assemble', name: 'Assemble', line: 'Documents and flows from one record',
    caption: 'Requirements, process, functional and solution documents and the flow maps are built from the same confirmed record. Download documents in Word and maps as BPMN, draw.io or an image.',
    shots: [
      { src: 'document', origin: '55% 60%', alt: 'The Documents screen: the process definition document with its contents list and Word download' },
      { src: 'flows', origin: '30% 70%', alt: 'The Flows screen: the To-Be map, each step coloured by how it will be done, one column per role' },
    ],
  },
  {
    id: 'launch', name: 'Launch', line: 'Work items for your delivery team',
    caption: 'Epics, stories and tasks are proposed with acceptance criteria and requirement links. A person chooses what goes to the board, or to Jira or Azure DevOps as CSV.',
    shots: [
      { src: 'work-items', origin: '35% 60%', alt: 'The Work items screen: 7 epics, 18 stories and 21 tasks proposed, each linked to its requirements' },
      { src: 'board', origin: '25% 40%', alt: 'The Delivery board part-way through delivery: work items in six status columns, grouped by epic' },
    ],
  },
  {
    id: 'audit', name: 'Audit', line: 'Who approved what',
    caption: 'Each work item keeps the requirement it came from, word for word. The evidence pack names who approved each version, and the audit trail keeps invitations and role changes.',
    shots: [
      { src: 'board-item', origin: '80% 75%', alt: 'A board item open: its story, acceptance criteria and the linked requirement it was derived from' },
      { src: 'audit', origin: '45% 40%', alt: 'The evidence pack of the sample: approved version 1, who approved it and when, by name, and the sources it rests on' },
    ],
  },
];

const CSS = `
.tour-shot{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:top}
.tour-a{animation:tour-a ${SECONDS}s linear forwards, tour-zoom ${SECONDS / 2}s ease-out forwards}
.tour-b{opacity:0;animation:tour-b ${SECONDS}s linear forwards, tour-zoom ${SECONDS / 2}s ease-out ${SECONDS / 2}s forwards}
.tour-fill{transform-origin:left;transform:scaleX(0);animation:tour-fill ${SECONDS}s linear forwards}
@keyframes tour-a{0%,46%{opacity:1}54%,100%{opacity:0}}
@keyframes tour-b{0%,46%{opacity:0}54%,100%{opacity:1}}
@keyframes tour-zoom{from{transform:scale(1)}to{transform:scale(1.1)}}
@keyframes tour-fill{to{transform:scaleX(1)}}
[data-paused="true"] *{animation-play-state:paused !important}
.pic-large{width:100%}
@media (max-width: 767px){ .pic-large{width:1100px;max-width:none} }
.shot-frame{border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 0 0 1px rgba(15,23,42,.08),0 30px 60px -20px rgba(0,27,47,.35)}
@media (min-width: 1280px){
  .hero-shot{margin-right:calc(-1 * clamp(0px, (100vw - 80rem) / 2 - 1rem, 10rem))}
}
@media (max-width: 640px){
  .tour-a{animation:tour-a ${SECONDS}s linear forwards}
  .tour-b{animation:tour-b ${SECONDS}s linear forwards}
}
@media (prefers-reduced-motion: reduce){
  .tour-a,.tour-b,.tour-fill{animation:none;opacity:1;transform:none}
  .tour-stack{aspect-ratio:auto !important}
  .tour-stack .tour-shot{position:static;height:auto;display:block}
  .tour-stack .tour-b{border-top:1px solid #e2e8f0}
}
`;

/** The A in five layers. Layers up to the current stage are lit; the peak is amber. */
function Mark({ lit, size, dark }: { lit: number; size: number; dark?: boolean }) {
  const hw = (y: number) => ((y - 8) / 48) * 26;
  const nw = (y: number) => Math.max(0, (y - 37.75) * 0.6);
  const pts = (a: [number, number][]) => a.map(p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' ');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      {[0, 1, 2, 3, 4].map(i => {
        const y1 = 56 - i * 9.5;
        const y0 = y1 - 8;
        const fill = i <= lit ? (i === 4 ? AMBER : dark ? '#FFFFFF' : NAVY) : dark ? 'rgba(255,255,255,.16)' : '#DCE3EA';
        const style = { transition: 'fill .6s ease' };
        return i < 2 ? (
          <g key={i} fill={fill} style={style}>
            {[-1, 1].map(s => <polygon key={s} points={pts([[32 + s * hw(y0), y0], [32 + s * nw(y0), y0], [32 + s * nw(y1), y1], [32 + s * hw(y1), y1]])} />)}
          </g>
        ) : (
          <polygon key={i} fill={fill} style={style} points={pts([[32 - hw(y0), y0], [32 + hw(y0), y0], [32 + hw(y1), y1], [32 - hw(y1), y1]])} />
        );
      })}
    </svg>
  );
}

/** A stage's two screens, large enough to read (third outside review, 20 December 2026): a native modal dialog, so the
 * page behind cannot be reached, Escape closes it and focus goes back to the picture. On a phone each screen keeps a
 * readable width and the dialog scrolls sideways; nothing is loaded from anywhere new. */
function LargePictures({ stage, onClose }: { stage: (typeof TOUR)[number]; onClose: () => void }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="large-h" data-testid="large-pictures"
      className="m-auto h-[92vh] w-[96vw] max-w-[1500px] overflow-hidden rounded-2xl p-0 backdrop:bg-[#001B2F]/80">
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <h2 id="large-h" className="font-display text-lg font-semibold text-[#002C4B]">{stage.name}: the product on the sample case</h2>
          <button type="button" autoFocus onClick={() => ref.current?.close()} className={`rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-[#002C4B] hover:bg-slate-50 ${focus} focus-visible:outline-[#002C4B]`}>Close</button>
        </div>
        <div tabIndex={0} role="region" aria-label={`The pictures of ${stage.name}, larger`} className={`flex-1 space-y-4 overflow-auto bg-slate-100 p-3 ${focus} focus-visible:outline-[#002C4B]`}>
          {stage.shots.map(s => <img key={s.src} {...picture(s.src, 'large')} alt={s.alt} className="pic-large block h-auto rounded-lg bg-white shadow" />)}
        </div>
      </div>
    </dialog>
  );
}

// The tour (design review, 20 December 2026): on a light background, the five stages across the top on a laptop, joined
// by a line; the explanation beside the picture; one stage at a time with Previous and Next on a phone. It never moves
// by itself: a stage plays its two screens when a visitor picks it, and the stages follow one another only after "Play
// the tour". On a phone each picture is the main content of the product's own phone screen (NARROW, 22 December 2026),
// shown whole, never zoomed past its edges; "Open larger" shows the desktop screens.
function Tour() {
  const [stage, setStage] = React.useState(0);
  // still: nothing moves (how the tour opens). held: a visitor picked a stage; it plays its two screens and stays.
  // auto: after "Play the tour", the stages follow one another.
  const [mode, setMode] = React.useState<'still' | 'held' | 'auto'>('still');
  const ref = React.useRef<HTMLDivElement>(null);
  const [large, setLarge] = React.useState(false);
  const opener = React.useRef<HTMLButtonElement>(null);
  const cur = TOUR[stage];
  const pick = (i: number) => { setStage(i); setMode('held'); countEvent('Tour stage picked', TOUR[i].name); };
  const play = () => { if (mode === 'held') setStage(n => (n + 1) % TOUR.length); setMode(mode === 'auto' ? 'still' : 'auto'); };

  // Fetch the other stages' screens once the tour is near the screen, so a change of stage never shows a blank frame.
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      // The same choice of size as the pictures themselves make: sizes and srcset before src.
      const phone = window.matchMedia(NARROW.media).matches;
      TOUR.forEach(t => t.shots.forEach(s => { if (phone) { new Image().src = narrowFile(s.src); return; } const p = picture(s.src, 'tour'); const i = new Image(); i.sizes = p.sizes; i.srcset = p.srcSet; i.src = p.src; }));
      io.disconnect();
    }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const step = `rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-[#002C4B] hover:bg-slate-50 disabled:opacity-40 ${focus} focus-visible:outline-[#002C4B]`;
  return (
    <div ref={ref} data-paused={mode === 'still'} className="mt-6">
      <ol aria-label="The five stages" className="relative hidden grid-cols-5 gap-2 sm:grid">
        {/* The line that joins the stages, behind their numbers. */}
        <span aria-hidden className="absolute left-[10%] right-[10%] top-4 h-0.5 bg-[#002C4B]/20" />
        {TOUR.map((s, i) => {
          const here = i === stage;
          return (
            <li key={s.id} className="relative">
              <button type="button" aria-label={`${s.name}. ${s.line}`} aria-current={here ? 'step' : undefined} onClick={() => pick(i)}
                className={`flex w-full flex-col items-center rounded-xl px-2 pb-3 pt-0 text-center transition-colors ${focus} focus-visible:outline-[#002C4B] ${here ? '' : 'hover:bg-white/70'}`}>
                <span aria-hidden className={`relative grid h-8 w-8 place-items-center rounded-full font-display text-sm font-semibold ring-2 ${here ? 'bg-[#002C4B] text-white ring-[#E69F00]' : 'bg-white text-[#002C4B] ring-[#002C4B]/25'}`}>{i + 1}</span>
                <span className={`mt-2 block font-display text-base font-semibold lg:text-lg ${here ? 'text-[#002C4B]' : 'text-slate-700'}`}><span data-initial className="text-[#8A5A00]">{s.name[0]}</span>{s.name.slice(1)}</span>
                <span className="hidden text-sm leading-5 text-slate-700 lg:block">{s.line}</span>
                <span className={`mt-2 block h-1 w-16 overflow-hidden rounded-full ${here ? 'bg-[#002C4B]/15' : 'bg-transparent'}`} aria-hidden="true">
                  {here && <span key={`${stage}-${mode}`} className="tour-fill block h-full rounded-full" style={{ background: AMBER }} onAnimationEnd={() => { if (mode === 'auto') setStage(n => (n + 1) % TOUR.length); }} />}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {/* On a phone: one stage at a time, its name readable, with Previous and Next. */}
      <div className="flex items-center justify-between gap-3 sm:hidden" data-testid="tour-phone">
        <button type="button" className={step} disabled={stage === 0} onClick={() => pick(stage - 1)}>Previous</button>
        <p className="text-center" aria-live="polite">
          <span className="block text-xs font-semibold text-slate-600">{stage + 1} of {TOUR.length}</span>
          <span className="block font-display text-xl font-semibold text-[#002C4B]">{cur.name}</span>
          <span className="block text-sm leading-5 text-slate-700">{cur.line}</span>
        </p>
        <button type="button" className={step} disabled={stage === TOUR.length - 1} onClick={() => pick(stage + 1)}>Next</button>
      </div>
      <div role="region" aria-label={`${cur.name}: the product on the sample case`} className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-10">
        <div className="shot-frame relative min-w-0">
          <div key={stage} className="tour-stack relative aspect-[4/5] sm:aspect-[16/10]">
            {cur.shots.map((s, i) => (
              <picture key={s.src}>
                <source media={NARROW.media} srcSet={narrowFile(s.src)} width={NARROW.w} height={NARROW.h} />
                <img className={`tour-shot ${i ? 'tour-b' : 'tour-a'}`} {...picture(s.src, 'tour')} alt={s.alt} style={{ transformOrigin: s.origin }} />
              </picture>
            ))}
          </div>
          {/* Pressing the picture opens both screens of the stage at a size that can be read, a phone included. */}
          <button type="button" ref={opener} onClick={() => setLarge(true)} aria-label={`Open the pictures of ${cur.name} larger`}
            className={`group absolute inset-0 flex items-end justify-end p-3 ${focus} focus-visible:outline-[#002C4B]`}>
            <span aria-hidden className="rounded-lg bg-[#002C4B]/90 px-3 py-1.5 text-sm font-semibold text-white shadow group-hover:bg-[#002C4B]">Open larger</span>
          </button>
        </div>
        {large && <LargePictures stage={cur} onClose={() => { setLarge(false); opener.current?.focus(); }} />}
        <div>
          <p className="hidden font-display text-2xl font-semibold text-[#002C4B] lg:block">{cur.name}</p>
          <p className="text-lg leading-7 text-slate-800 lg:mt-2">{cur.caption}</p>
          <button type="button" onClick={play} className={`mt-5 inline-flex items-center gap-2 rounded-lg bg-[#002C4B] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#073B60] motion-reduce:hidden ${focus} focus-visible:outline-[#002C4B]`}>
            <span aria-hidden>{mode === 'auto' ? '❚❚' : '▶'}</span>{mode === 'auto' ? 'Pause the tour' : 'Play the tour'}
          </button>
          <More which="formats">{READS}</More>
        </div>
      </div>
    </div>
  );
}

const APPROACHES: [string, string][] = [
  ['Rule-based RPA', 'bg-sky-50 text-sky-900 ring-sky-200'],
  ['API integration', 'bg-emerald-50 text-emerald-900 ring-emerald-200'],
  ['AI-assisted', 'bg-violet-50 text-violet-900 ring-violet-200'],
  ['Agent', 'bg-fuchsia-50 text-fuchsia-900 ring-fuchsia-200'],
  ['A person', 'bg-slate-100 text-slate-800 ring-slate-200'],
];

// The sample case in four lines, as the product computes it (tests/e2e/tour.spec.ts): update them if the
// sample or the scoring tables change.
const CASE: [string, string][] = [
  ['What went in', 'Three call transcripts, a procedure and a flowchart.'],
  ['Rules do the work', '15 of the 20 scored steps.'],
  ['AI where it is needed', 'One step: reading the invoice. A person reviews what it read.'],
  ['People keep', 'Four steps, and the sign-off.'],
];

// Which files it reads, under the tour's sentence (owner's words, 12 December 2026; Visio from the twenty-second
// release; PowerPoint and .eml approved on 18 December 2026). Keep it to what the Sources page accepts (domain/sources).
const READS = 'Reads Word, Excel, PowerPoint and PDF files, emails saved as .eml, meeting transcripts, and flowcharts from draw.io, BPMN, Visio or a picture.';

// The requirements assistant, at the three moments of a call (homepage review, 20 December 2026). It is called an
// assistant: it never acts on its own, and nothing is saved until the analyst presses Save.
const MOMENTS: [string, string][] = [
  ['Before the call', 'The open questions in order, for the people who will be there.'],
  ['During the call', 'Type or speak short notes. It suggests the next question and shows the words behind it.'],
  ['After the call', 'Your notes answer the open questions. You tick what to keep, and nothing is saved until you press Save.'],
];

// One requirement of the sample followed from its source to its test (the second review of 20 December 2026). Each
// step opens the demo's document at the section that holds it (Documents reads ?doc= and the section's id).
const SAMPLE = 'd56f924f-c123-47db-9375-b25564fb0d1f';
// `mark` names the row the step lands on and marks (domain/docs/mark.ts); `from=example` gives the demo its "Back to the
// example" link.
const at = (doc: string, section: string, mark: string) => `/demo/process/${SAMPLE}/documents?doc=${doc}&mark=${mark}&from=example#${section}`;
// The demo's recorded sample call, a click-through recording (domain/meeting/recorded.ts, RECORDING_MARK): never called a video.
const SAMPLE_CALL = `/demo/process/${SAMPLE}/call?recording=sample`;
const TRACE: { code: string; title: string; text: string; opens: string; href: string }[] = [
  { code: 'Section 5.3', title: 'The procedure’s words', text: '“the same vendor, the same invoice number and the same gross amount”.', opens: 'Evidence pack, section 3', href: at('evidence', 's-3', 'BR-004') },
  { code: 'BR-004', title: 'Duplicate definition', text: 'Same vendor, invoice number and gross amount in one financial year: do not post.', opens: 'BRD, section 7', href: at('brd', 's-7', 'BR-004') },
  { code: 'FR-006', title: 'Check for duplicates', text: 'In SAP S/4HANA and the AP tracker.', opens: 'FRD, section 3.6', href: at('frd', 's-3-6', 'FR-006') },
  { code: 'AU-03', title: 'Rule-based automation', text: 'The step is scored for rules, not AI, and planned as rule-based RPA.', opens: 'SDD, section 2.3', href: at('sdd', 's-2-3', 'FR-006') },
  { code: 'FR-006.1', title: 'Acceptance criterion and test', text: 'Given a duplicate, the invoice is not posted. Test FR-006.1 checks it.', opens: 'Test pack, section 2.1', href: at('tests', 's-2-1', 'FR-006.1') },
];


// What a buyer's security and procurement reviewers ask. The AI key comes first, beside these (Settings → AI).
const REVIEW_POINTS: { id?: string; title: string; text: string }[] = [
  { id: 'why-people', title: 'A named person signs off', text: 'Each process names its analyst, architect and approver. An approved version is kept as it read.' },
  { title: 'An evidence pack', text: 'Each requirement traced to its source, its approval, its work and its tests, in one document.' },
  { title: 'Numbers held back', text: 'Card, bank account and identity numbers it recognizes are held back before any text goes to the AI.' },
  { title: 'AI use you can see', text: 'An estimate before each reading of your sources, and AI use by process as a report.' },
];

// What the page says about the AI comes from the product's own list, with only the providers the extraction
// check has been run with called available (domain/ai/providers.ts, `checked`).
const providers = (Object.keys(AI_PROVIDERS) as AiProvider[]).map(p => ({ id: p, label: AI_PROVIDERS[p].label, ready: AI_PROVIDERS[p].checked }));
// The first step a buyer is asked for is a walkthrough, not a pilot (owner, 16 November 2026). The button opens
// the request window (InquiryDialog, package 11); with JavaScript off it is still this email link, and the
// close shows the address as text.
const WALK = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('A walkthrough of Avala OS')}&body=${encodeURIComponent('Company:\nA process you would like to see assessed (optional):\n')}`;
const WALK_LABEL = 'Book a walkthrough';
// The demo is a sample with its files already read and recorded Ask Avala answers, so it is called that (review, 20 December 2026).
const SAMPLE_LABEL = 'Explore the invoice sample';
const NAV: [string, string][] = [['#tour', 'Product tour'], ['#why', 'Why Avala OS'], ['#worth', 'Payback'], ['#trust', 'Trust'], ['/demo', 'Invoice sample']];
// What a buyer asks first, on the first screen: each line leads to the part of the page that shows it.
const HERO_FACTS: [string, string][] = [
  ['#ai', 'Bring your own AI key (BYOK)'],
  ['#why-score', 'Scores come from fixed tables, not from AI'],
  ['#why-people', 'A named person signs off'],
];

/** The longer explanation of a point, one click away, so the page stays short. */
function More({ children, dark, which }: { children: React.ReactNode; dark?: boolean; which: string }) {
  return (
    <details className="mt-2" onToggle={e => { if ((e.currentTarget as HTMLDetailsElement).open) countEvent('Read more opened', which); }}>
      <summary className={`w-fit cursor-pointer rounded text-sm font-semibold underline decoration-[#E69F00] decoration-2 underline-offset-4 ${dark ? 'text-white' : 'text-[#002C4B]'} ${focus} ${dark ? 'focus-visible:outline-white' : 'focus-visible:outline-[#002C4B]'}`}>Read more</summary>
      <div className={`mt-2 text-base leading-7 ${dark ? 'text-slate-200' : 'text-slate-700'}`}>{children}</div>
    </details>
  );
}

/** The requirements assistant as an illustration: the product's own card and buttons, filled in from the sample (FOUND). */
function Illustration() {
  const btn = 'inline-flex items-center rounded-lg px-3.5 py-2 text-sm font-semibold';
  return (
    <figure className="rounded-3xl bg-[#EEF3F8] p-4 sm:p-6" data-testid="assistant-illustration">
      <div className="rounded-2xl bg-white p-4 shadow-[0_20px_40px_-24px_rgba(0,27,47,.45)] ring-1 ring-slate-200 sm:p-5">
        <p className="text-xs font-semibold text-slate-600">{FOUND.tile}</p>
        <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-sm font-semibold leading-6 text-slate-900">{FOUND.question}</p>
          <blockquote className="mt-2 border-l-2 border-[#E69F00] pl-3 text-sm leading-6 text-slate-700">“{FOUND.quote}” <span className="text-slate-600">({FOUND.source})</span></blockquote>
          <p className="mt-2 text-sm text-slate-700">Confirming records: <span className="font-medium text-slate-900">{FOUND.records}</span></p>
          <p className="mt-3 flex flex-wrap gap-2"><span className={`${btn} bg-[#E69F00] text-[#002C4B] shadow-sm`}>Confirm</span><span className={`${btn} text-slate-700`}>Not right</span></p>
        </div>
        <div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
          <p className="text-sm font-semibold leading-6 text-slate-900">{FOUND.asked}</p>
          <p className="mt-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-600">{FOUND.placeholder}</p>
          <p className="mt-3 flex flex-wrap gap-2"><span className={`${btn} bg-[#002C4B] text-white`}>Save answer</span><span className={`${btn} text-slate-700`}>Skip</span><span className={`${btn} text-slate-700`}>Ask someone later</span></p>
        </div>
      </div>
      <figcaption className="mt-3 text-sm text-slate-700">Illustration: the product’s own cards and buttons, filled in from the sample.</figcaption>
    </figure>
  );
}

/** Is it worth the investment? The budget owner's question, on example figures labelled as an example. */
function WorthIt() {
  const e = worthExample();
  return (
    <section id="worth" aria-labelledby="worth-h" className="scroll-mt-6">
      <div className="mx-auto grid max-w-7xl items-start gap-10 px-6 py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-16">
        <div>
          {/* "the investment?" kept together: Firefox at 1024 wide and WebKit at 390 left "investment?" alone on its line (#622's run). */}
          <h2 id="worth-h" className="font-display text-4xl font-semibold tracking-tight text-[#002C4B] sm:text-5xl">Is it worth the{'\u00A0'}investment?</h2>
          <p className="mt-4 text-lg leading-8 text-slate-700">Which process should you fund first? Compare readiness, hours and ease of implementation across your processes. Add your labor rate, build cost and annual running cost to estimate payback and three-year value.</p>
        </div>
        <div className="rounded-2xl bg-slate-50 p-6 ring-1 ring-inset ring-slate-200" data-testid="worth-example">
          <p className="text-sm font-semibold text-slate-700">An example, with figures typed in to show the arithmetic</p>
          <dl className="mt-3 divide-y divide-slate-200 text-base">
            {e.inputs.map(([t, x]) => (
              <div key={t} className="flex justify-between gap-4 py-2"><dt className="text-slate-700">{t}</dt><dd className="font-semibold text-slate-900">{x}</dd></div>
            ))}
          </dl>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-[#002C4B] p-4 text-white"><dt className="text-sm text-slate-200">Payback</dt><dd className="mt-1 font-display text-2xl font-semibold">{e.payback}</dd></div>
            <div className="rounded-xl bg-[#002C4B] p-4 text-white"><dt className="text-sm text-slate-200">Value over {e.years} years, after costs</dt><dd className="mt-1 font-display text-2xl font-semibold">{e.value}</dd></div>
          </dl>
        </div>
      </div>
    </section>
  );
}

/** The page's links: in the bar on a wide screen, behind Menu on a narrow one. */
function SiteNav({ go, onWalk }: { go: { href: string; label: string }; onWalk: (e: React.MouseEvent<HTMLAnchorElement>) => void }) {
  const [open, setOpen] = React.useState(false);
  const signedIn = go.href === '/work';
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const link = `whitespace-nowrap rounded-lg px-3 py-2 text-slate-200 hover:bg-white/10 ${focus} focus-visible:outline-white`;
  return (
    <nav aria-label="Main" className="relative flex items-center gap-1 text-sm font-semibold">
      {NAV.map(([href, label]) => <a key={href} href={href} className={`hidden lg:block ${link}`}>{label}</a>)}
      <button type="button" aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen(!open)} className={`lg:hidden ${link}`}>Menu</button>
      {open && (
        <ul id="site-menu" className="absolute right-0 top-full z-30 mt-2 w-56 rounded-xl bg-[#002C4B] p-2 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.6)] ring-1 ring-white/15 lg:hidden">
          {NAV.map(([href, label]) => <li key={href}><a href={href} onClick={() => setOpen(false)} className={`block ${link}`}>{label}</a></li>)}
          {!signedIn && <li className="sm:hidden"><a href={WALK} onClick={e => { setOpen(false); onWalk(e); }} className={`block ${link}`}>{WALK_LABEL}</a></li>}
        </ul>
      )}
      <a href={go.href} data-testid="site-go" className={`ml-1 whitespace-nowrap rounded-lg border border-white/30 px-3 py-2 sm:px-4 text-white hover:bg-white/10 ${focus} focus-visible:outline-white`}>{go.label}</a>
      {!signedIn && <a href={WALK} onClick={onWalk} className={`ml-1 hidden whitespace-nowrap rounded-lg bg-[#E69F00] px-4 py-2 text-[#001B2F] hover:bg-[#F2B21E] sm:block ${focus} focus-visible:outline-white`}>{WALK_LABEL}</a>}
    </nav>
  );
}

/**
 * Back from the sample puts the visitor where they left the page (third outside review, 20 December 2026: left at 4,106
 * pixels, Back returned to 0, because the page is drawn after the browser tries to restore the place). The place is
 * kept in this page's own entry of the browser's history (history.state), never in storage, and used only when the
 * visitor comes back with Back or Forward.
 */
function useReturnPlace() {
  React.useLayoutEffect(() => {
    const keep = () => { try { history.replaceState({ ...(history.state ?? {}), homeY: Math.round(window.scrollY) }, ''); } catch { /* the place is a convenience */ } };
    const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
    const y = (history.state as { homeY?: unknown } | null)?.homeY;
    const back = nav?.type === 'back_forward' || nav?.type === 'reload';
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    if (back && typeof y === 'number' && y > 0) {
      window.scrollTo(0, y);
      // The page's fonts can arrive after this and change where its lines fall; the place is set again once they have.
      const t0 = performance.now();
      document.fonts?.ready.then(() => { if (performance.now() - t0 < 1500) window.scrollTo(0, y); });
    }
    // A link to a part of the page (/#trace, "Back to the example" in the demo) lands there once the page is drawn.
    else if (location.hash.length > 1) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
    // The place is taken when a link is pressed: by the time the page is left the window may have moved (on a phone the
    // page can shift while the next one loads). Leaving any other way (the address bar, Back) takes it then.
    let pressedAt = -Infinity;
    const onHide = () => { if (performance.now() - pressedAt > 3000) keep(); };
    const onClick = (e: MouseEvent) => { if ((e.target as Element | null)?.closest?.('a[href^="/"]')) { keep(); pressedAt = performance.now(); } };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('pagehide', onHide); document.removeEventListener('click', onClick, true); };
  }, []);
}

export default function HomePage() {
  const go = useGo();
  // The request window, and the button that opened it, which gets focus back when it closes.
  const [asking, setAsking] = React.useState(false);
  const opener = React.useRef<HTMLElement | null>(null);
  const onWalk = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // A click with a modifier key opens the email link as it would anywhere else.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    opener.current = e.currentTarget;
    setAsking(true);
  };
  const closeAsking = () => {
    setAsking(false);
    // The bar's menu item goes with the menu; focus then goes to the bar's own button.
    const back = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>('[data-walk]');
    back?.focus();
  };
  useReturnPlace();
  const signedIn = go.href === '/work';
  const cta = `rounded-lg bg-[#E69F00] px-5 py-3 text-sm font-semibold text-[#001B2F] hover:bg-[#F2B21E] ${focus} focus-visible:outline-white`;
  const second = `rounded-lg border border-white/30 px-4 py-3 text-sm font-semibold text-white hover:bg-white/10 ${focus} focus-visible:outline-white`;
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <style>{CSS}</style>
      {asking && <InquiryDialog onClose={closeAsking} />}

      <div className="overflow-hidden bg-[#001B2F] text-white">
        {/* On a phone the logo is a little smaller and the bar's buttons a little narrower, so "Open my work" stays on one line at 360 wide. */}
        <header className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6">
          <a href="/" className={`shrink-0 rounded ${focus} focus-visible:outline-white`}><img src="/brand/avala-os-logo-light.svg" width={269} height={64} alt="Avala OS, home" className="h-7 w-auto sm:h-10" /></a>
          <SiteNav go={go} onWalk={onWalk} />
        </header>
        <section className="mx-auto grid max-w-7xl items-center gap-12 px-6 pb-14 pt-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:pb-16 lg:pt-10 xl:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
          <div>
            <p data-balanced className="text-balance text-sm font-semibold text-[#F2B21E]">For automation, analysis and delivery teams, and their consulting partners</p>
            <h1 className="text-wrap mt-3 font-display text-5xl font-semibold leading-[1.03] tracking-tight sm:text-6xl xl:text-7xl"><span className="text-[#F2B21E]">Evaluate</span> before you automate.</h1>
            <p data-balanced className="text-balance mt-6 border-l-4 border-[#E69F00] pl-4 font-display text-2xl font-semibold leading-8 tracking-tight text-white sm:text-3xl">Not every process needs AI.</p>
            <p className="mt-4 text-lg leading-8 text-slate-300">From the documents your team already has, get validated requirements, a recommendation for each step, an estimate of hours and payback, and a plan your team can deliver, with no desktop recorder or data integration needed to start.</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {signedIn ? <a href={go.href} className={cta}>{go.label}</a> : <a href={WALK} onClick={onWalk} data-walk className={cta}>{WALK_LABEL}</a>}
              <a href="/demo" className={second}>{SAMPLE_LABEL}</a>
            </div>
            <ul aria-label="In short" className="mt-6 space-y-2 text-sm font-semibold text-slate-100">
              {HERO_FACTS.map(([href, label]) => (
                <li key={href} className="flex items-start gap-2.5">
                  <span aria-hidden className="mt-[0.45rem] h-1.5 w-1.5 shrink-0 rounded-full bg-[#E69F00]" />
                  <a href={href} className={`rounded underline-offset-4 hover:underline ${focus} focus-visible:outline-white`}>{label}</a>
                </li>
              ))}
            </ul>
          </div>
          {/* The opening picture is always whole (owner, 16 November 2026): it grows past the text column only as far as
              the window has room, and a phone gets the product's own phone screen, not a cropped desktop one. */}
          <div className="hero-shot">
            <div className="shot-frame">
              <picture>
                <source media="(max-width: 639px)" srcSet={pictureFile('assessment-phone')} width={780} height={1688} />
                <img {...picture('assessment', 'hero')} className="block h-auto w-full" alt="The Avala OS assessment of a vendor invoice process: RPA-led automation recommended, 80% of steps fit automation, 1 step of 20 needs AI" />
              </picture>
            </div>
          </div>
        </section>
      </div>

      {/* The sample's numbers (domain/site/sample.ts, tested against the demo), with one small line on what they are. */}
      <section aria-label="The sample case in numbers" className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-6 lg:flex-row lg:items-center lg:justify-between lg:gap-10">
          <dl className="grid grid-cols-3 gap-x-4 gap-y-4 sm:grid-cols-5 lg:flex-1 lg:gap-x-8">
            {sampleStrip().map(([n, w]) => (
              <div key={w} className="border-l-2 border-[#E69F00] pl-3">
                <dt className="sr-only">{w}</dt>
                <dd className="font-display text-3xl font-semibold leading-none text-[#002C4B]">{n}</dd>
                <dd aria-hidden className="mt-1 text-sm leading-5 text-slate-700">{w}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-slate-600 lg:max-w-[16rem] lg:text-right">{SAMPLE_NOTE}</p>
        </div>
      </section>

      <main>
        {/* The eight sections (homepage review, 20 December 2026): the promise above; everything before the build; your
            documents answer first; where AI is needed; is it worth the investment; one requirement followed; built for
            enterprise review; start with one process. */}
        <section id="tour" aria-labelledby="tour-h" className="scroll-mt-6 bg-[#EEF3F8]">
          <div className="mx-auto max-w-7xl px-6 py-12">
            <div className="grid gap-4 lg:grid-cols-2 lg:gap-16">
              <h2 id="tour-h" className="font-display text-4xl font-semibold tracking-tight text-[#002C4B] sm:text-5xl">Everything before the build, in one record.</h2>
              <p className="self-end text-lg leading-8 text-slate-700">Your documents become confirmed requirements, a scored recommendation for each step and a delivery plan. Your team builds and runs the automation.</p>
            </div>
            <Tour />
          </div>
        </section>

        <section id="assistant" aria-labelledby="assistant-h" className="scroll-mt-6">
          <div className="mx-auto max-w-7xl px-6 py-12">
            <div className="grid gap-6 lg:grid-cols-2 lg:gap-16">
              <h2 id="assistant-h" className="font-display text-4xl font-semibold tracking-tight text-[#002C4B] sm:text-5xl">Your documents answer first</h2>
              <p className="self-end text-lg leading-8 text-slate-700">Avala OS looks for each answer in your own sources and shows the passage. What only people can answer, the requirements assistant takes to them.</p>
            </div>
            <div className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-12">
              <div>
                <dl aria-label="The requirements assistant" className="space-y-5">
                  {MOMENTS.map(([t, x]) => (
                    <div key={t} className="border-l-4 border-[#E69F00] pl-4">
                      <dt className="font-display text-xl font-semibold tracking-tight text-[#002C4B]">{t}</dt>
                      <dd className="mt-1 text-base leading-7 text-slate-700">{x}</dd>
                    </div>
                  ))}
                </dl>
                <a href={SAMPLE_CALL} data-testid="sample-call" className={`mt-6 inline-block rounded-lg bg-[#002C4B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#073B60] ${focus} focus-visible:outline-[#002C4B]`}>Play a recorded sample call</a>
                <More which="assistant">Ask Avala answers questions about a process, the Delivery board or the whole workspace from your own record, with a source on every sentence; a sentence it cannot support is left out. It reads only what the signed-in person can see, and never changes a score or an approved version.</More>
              </div>
              <Illustration />
            </div>
          </div>
        </section>

        <section id="why" aria-labelledby="why-h" className="scroll-mt-6 bg-slate-50">
          <div className="mx-auto max-w-7xl px-6 py-12">
            <div className="grid gap-6 lg:grid-cols-2 lg:gap-16">
              <h2 id="why-h" className="font-display text-4xl font-semibold tracking-tight text-[#002C4B] sm:text-5xl">Where do you actually need AI?</h2>
              <div>
                <p id="why-score" className="scroll-mt-10 text-lg leading-8 text-slate-700">Most of a process is rules, screens and hand-offs. Every step is scored for each approach from fixed tables you can read, and AI is recommended only where the work needs it.</p>
                <ul aria-label="The approaches every step is scored for" className="mt-5 flex flex-wrap gap-2 text-sm font-semibold">
                  {APPROACHES.map(([name, cls]) => <li key={name} className={`rounded-full px-3 py-1.5 ring-1 ring-inset ${cls}`}>{name}</li>)}
                </ul>
              </div>
            </div>
            <div className="mt-8 rounded-3xl bg-amber-100 p-4 sm:p-6">
              <div className="shot-frame"><img {...picture('motto-split', 'wide')} loading="lazy" className="block h-auto w-full" alt="How the 20 steps of the sample split: 15 rule-based RPA, 1 AI-assisted, 4 stay with people, with the reasons for each" /></div>
            </div>
            <dl className="mt-8 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
              {CASE.map(([t, x]) => (
                <div key={t} className="border-l-4 border-[#E69F00] pl-4">
                  <dt className="font-display text-lg font-semibold text-[#002C4B]">{t}</dt>
                  <dd className="mt-1 text-base leading-7 text-slate-700">{x}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-6 max-w-3xl text-lg leading-8 text-slate-800">Five steps could switch to a direct system connection if the system owners confirm access. The sample shows exactly what to check before you build.</p>
          </div>
        </section>

        <WorthIt />

        <section id="trace" aria-labelledby="trace-h" className="scroll-mt-6 bg-[#FFF3D1]">
          <div className="mx-auto max-w-7xl px-6 py-12">
            <h2 id="trace-h" className="max-w-3xl font-display text-4xl font-semibold tracking-tight text-[#002C4B] sm:text-5xl">Follow one requirement from source to delivery</h2>
            <p className="mt-4 max-w-3xl text-lg leading-8 text-slate-800">See what the documents say, what your team confirmed and what still needs an answer. In the sample, the duplicate invoice rule runs from the procedure to its test; each step opens the sample there.</p>
            <ol aria-label="The duplicate invoice rule, step by step" className="relative mt-8 grid gap-4 lg:grid-cols-5 lg:gap-4">
              {/* The line that joins the five steps: across their numbers on a laptop, down their left side on a phone. */}
              <span aria-hidden className="absolute bottom-6 left-[15px] top-6 w-0.5 bg-[#002C4B]/25 lg:bottom-auto lg:left-[10%] lg:right-[10%] lg:top-[15px] lg:h-0.5 lg:w-auto" />
              {TRACE.map((t, i) => (
                <li key={t.code} className="relative pl-11 lg:pl-0 lg:pt-12">
                  <span aria-hidden className="absolute left-0 top-4 grid h-8 w-8 place-items-center rounded-full bg-[#002C4B] font-display text-sm font-semibold text-white ring-4 ring-[#FFF3D1] lg:left-1/2 lg:top-0 lg:-translate-x-1/2">{i + 1}</span>
                  <a href={t.href} className={`group flex h-full flex-col rounded-2xl bg-white p-5 ring-1 ring-inset ring-[#002C4B]/15 hover:ring-2 hover:ring-[#002C4B] ${focus} focus-visible:outline-[#002C4B]`}>
                    <span className="w-fit rounded-md bg-[#002C4B]/[.07] px-2 py-0.5 font-mono text-sm font-semibold text-[#002C4B]">{t.code}</span>
                    <span className="mt-2 block font-display text-lg font-semibold leading-6 text-[#002C4B] group-hover:underline">{t.title}</span>
                    <span className="mt-2 block flex-1 text-base leading-6 text-slate-700">{t.text}</span>
                    <span className="mt-4 flex items-center gap-1.5 border-t border-slate-200 pt-3 text-sm font-semibold text-[#002C4B]">Opens {t.opens}<span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span></span>
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="trust" aria-labelledby="trust-h" className="scroll-mt-6">
          <div className="mx-auto max-w-7xl px-6 py-12">
            <h2 id="trust-h" className="max-w-3xl font-display text-4xl font-semibold tracking-tight text-[#002C4B] sm:text-5xl">Built for enterprise review</h2>
            <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-12">
              <div id="ai" className="scroll-mt-10 self-start rounded-2xl bg-[#002C4B] p-6 text-white">
                <p className="text-sm font-semibold text-[#F2B21E]">Bring your own AI key (BYOK)</p>
                <h3 className="mt-2 font-display text-3xl font-semibold tracking-tight">Your AI, your key</h3>
                <p className="mt-4 text-base leading-7 text-slate-200">Connect the AI provider your company already trusts, with your own key. For AI reading, your documents then go to that provider and to no other AI provider.</p>
                <p className="mt-6 text-sm font-semibold text-white">Available now</p>
                <ul aria-label="AI providers available now" className="mt-2 flex flex-wrap gap-2">
                  {providers.filter(p => p.ready).map(p => <li key={p.id} className="rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-900 ring-1 ring-inset ring-emerald-200">{p.label}</li>)}
                </ul>
                <p className="mt-5 text-sm font-semibold text-white">Coming once each passes our extraction check</p>
                <ul aria-label="AI providers coming" className="mt-2 flex flex-wrap gap-2">
                  {providers.filter(p => !p.ready).map(p => <li key={p.id} className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-medium text-slate-100 ring-1 ring-inset ring-white/25">{p.label}</li>)}
                </ul>
              </div>
              <div>
                <dl className="grid gap-px overflow-hidden rounded-2xl bg-slate-200 ring-1 ring-slate-200 sm:grid-cols-2">
                  {REVIEW_POINTS.map(r => (
                    <div key={r.title} id={r.id} className="scroll-mt-10 bg-white p-6">
                      <dt className="font-display text-lg font-semibold text-[#002C4B]">{r.title}</dt>
                      <dd className="mt-2 text-base leading-7 text-slate-700">{r.text}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-5 text-base leading-7 text-slate-700">Two-step sign-in and an access review for admins. The detail is written down:{' '}
                  {TRUST_PAGES.map((p, i) => <React.Fragment key={p.id}>{i ? ', ' : ''}<a href={p.path} className={`rounded font-semibold text-[#002C4B] underline decoration-[#E69F00] decoration-2 underline-offset-4 ${focus} focus-visible:outline-[#002C4B]`}>{p.label}</a></React.Fragment>)}.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="close-h" className="bg-[#001B2F] text-white">
          <div className="mx-auto flex max-w-7xl flex-col items-start gap-10 px-6 py-14 lg:flex-row lg:items-center lg:gap-16">
            <Mark lit={4} size={168} dark />
            <div>
              <p className="font-display text-xl font-semibold tracking-tight text-slate-200">
                {TOUR.map(s => <React.Fragment key={s.id}><span className="mr-2 inline-block"><span className="text-[#E69F00]">{s.name[0]}</span>{s.name.slice(1)}.</span>{' '}</React.Fragment>)}
              </p>
              <h2 id="close-h" className="mt-3 font-display text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Start with one process. Decide with evidence.</h2>
              <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-200">In a walkthrough we take one process through Avala OS with you. A pilot on a process of your own follows from there.</p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                {signedIn ? <a href={go.href} className={cta}>{go.label}</a> : <a href={WALK} onClick={onWalk} data-walk className={cta}>{WALK_LABEL}</a>}
                <a href="/demo" className={second}>{SAMPLE_LABEL}</a>
              </div>
              {!signedIn && <p className="mt-5 text-base text-slate-300">Or write to <a href={`mailto:${CONTACT_EMAIL}`} className={`rounded font-semibold text-white underline decoration-[#E69F00] decoration-2 underline-offset-4 ${focus} focus-visible:outline-white`}>{CONTACT_EMAIL}</a>.</p>}
              <p className="mt-6 max-w-2xl border-l-4 border-[#E69F00] pl-4 text-base leading-7 text-slate-300"><span className="font-semibold text-white">Built by a practitioner.</span> A business analyst and project manager with 13+ years leading RPA and AI automation delivery across regulated industries. The scoring tables, document sections and sign-off rules follow how that work is done.</p>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter go={go} />
    </div>
  );
}
