// The public homepage: the product tour, its controls, and accessibility.
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { shot } from './helpers.ts';

const region = (name: string) => `${name}: the product on the sample case`;

test('homepage: the five stages can be picked and the tour paused', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Evaluate before you automate.');
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toHaveAttribute('href', '/signin');
  // A buyer has one thing to ask for, a walkthrough, in the bar and in the opening, beside the demo; who the
  // page is for is said first, and the opening no longer explains invitations (owner, 16 November 2026).
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Book a walkthrough' })).toHaveAttribute('href', /^mailto:.*walkthrough/i);
  await expect(page.getByText('For automation, analysis and delivery teams, and their consulting partners')).toBeVisible();
  await expect(page.getByText('Already have an invitation?')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /pilot/i })).toHaveCount(0);
  // The first screen says what a buyer asks first, and each line leads to where the page shows it.
  const facts = page.getByRole('list', { name: 'In short' }).getByRole('link');
  await expect(facts).toHaveText(['Bring your own AI key (BYOK)', 'Scores come from fixed tables, not from AI', 'A named person signs off']);
  for (const f of await facts.all()) await expect(page.locator(String(await f.getAttribute('href')))).toHaveCount(1);
  // The demo is a sample with its files already read, so it is called that wherever it is offered (review, 20 December 2026).
  await expect(page.getByRole('link', { name: 'Explore the invoice sample' }).first()).toHaveAttribute('href', '/demo');
  await expect(page.getByText(/live demo/i)).toHaveCount(0);
  await expect(page).toHaveTitle('Avala OS | Evaluate before you automate');
  await expect(page.getByText(/AvalaOS/)).toHaveCount(0);
  // The headline and its second line are kept exactly; the paragraph under them names the four results.
  await expect(page.getByText('Not every process needs AI.', { exact: true })).toBeVisible();
  await expect(page.getByText(/^From the documents your team already has, get validated requirements, a recommendation for each step, an estimate of hours and payback, and a plan your team can deliver, with no desktop recorder or data integration needed to start\.$/)).toBeVisible();
  // The opening screen is a real product screen and it loads.
  const hero = page.getByRole('img', { name: /assessment of a vendor invoice process/ });
  await expect(hero).toBeVisible();
  expect(await hero.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

  // Eight sections, in the order of the review of 20 December 2026: the opening above, then these seven.
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
    'Everything before the build, in one record.', 'Your documents answer first', 'Where do you actually need AI?', 'Is it worth the investment?',
    'Follow one requirement from source to delivery', 'Built for enterprise review', 'Start with one process. Decide with evidence.',
  ]);
  // The page says "assistant", never "agent", for what helps the analyst, and never "reduces" before a pilot has measured it.
  const text = await page.getByRole('main').innerText();
  expect(text.match(/\bagents?\b/gi), 'only the approach named Agent').toEqual(['Agent']);
  expect(text).not.toMatch(/\breduc/i);
  await expect(page.locator('#assistant').getByRole('term')).toHaveText(['Before the call', 'During the call', 'After the call']);
  await expect(page.locator('#assistant')).toContainText('nothing is saved until you press Save.');
  // The longer explanation is one click away, not on the page by default.
  await expect(page.locator('#assistant').getByText(/a source on every sentence/)).toBeHidden();
  await page.locator('#assistant').getByText('Read more').click();
  await expect(page.locator('#assistant').getByText(/a source on every sentence/)).toBeVisible();
  await expect(page.getByText(/This looks like/)).toHaveCount(0);

  // Where AI is needed: the approaches every step is scored for, the sample's split, and what would change it.
  await expect(page.getByRole('list', { name: 'The approaches every step is scored for' }).getByRole('listitem')).toHaveCount(5);
  await expect(page.getByText('What went in')).toBeVisible();
  await expect(page.getByText('One step: reading the invoice.')).toBeVisible();
  await expect(page.locator('#why')).toContainText('Five steps could switch to a direct system connection if the system owners confirm access.');
  // Is it worth the investment: an example, labelled so, worked out by the product's own payback rule (worthExample.test.ts).
  const worth = page.getByTestId('worth-example');
  await expect(worth).toContainText('An example, with figures typed in to show the arithmetic');
  await expect(worth).toContainText('About 10 months');
  await expect(worth).toContainText('$150,000');
  // One requirement followed: five steps, each opening the sample's document at the section that holds it.
  const trace = page.getByRole('list', { name: 'The duplicate invoice rule, step by step' }).getByRole('link');
  await expect(trace).toHaveCount(5);
  for (const [i, doc] of ['evidence', 'brd', 'frd', 'sdd', 'tests'].entries()) await expect(trace.nth(i)).toHaveAttribute('href', new RegExp(`^/demo/process/[0-9a-f-]{36}/documents\\?doc=${doc}#s-[0-9-]+$`));
  await expect(page.locator('#trace')).toContainText('See what the documents say, what your team confirmed and what still needs an answer.');
  await expect(page.getByText('Every line traces to a source')).toHaveCount(0);

  // The tour names requirements first, says what each stage does, and what the documents and maps download as.
  await expect(page.locator('#tour')).toContainText('in five stages: Assess, Validate, Assemble, Launch, Audit.');
  await expect(page.locator('#tour')).toContainText('Reads Word, Excel, PowerPoint and PDF files, emails saved as .eml, meeting transcripts, and flowcharts from draw.io, BPMN, Visio or a picture.');
  await expect(page.locator('#tour')).toContainText('Requirements discovery starts from your documents and calls');
  const initials = page.getByRole('list', { name: 'The five stages' }).locator('[data-initial]');
  await expect(initials).toHaveText(['A', 'V', 'A', 'L', 'A']);
  for (let i = 0; i < 5; i++) await expect(initials.nth(i)).toHaveCSS('color', 'rgb(242, 178, 30)');
  await expect(page.locator('#tour [data-initial]')).toHaveCount(5);
  // A stage's name is said whole to a screen reader, though its first letter is coloured on its own.
  await expect(page.getByRole('list', { name: 'The five stages' }).getByRole('button').nth(2)).toHaveAccessibleName(/^Assemble\. \S/);
  await expect(page.getByRole('list', { name: 'The five stages' }).getByRole('button').nth(3)).toHaveAccessibleName(/^Launch\. \S/);
  const stages = page.getByRole('list', { name: 'The five stages' }).getByRole('button');
  await expect(stages).toHaveCount(5);
  await expect(stages.first()).toHaveAttribute('aria-current', 'step');

  await page.getByRole('button', { name: 'Pause the tour' }).click();
  await expect(page.getByRole('button', { name: 'Play the tour' })).toBeVisible();
  await stages.nth(3).click();
  await expect(stages.nth(3)).toHaveAttribute('aria-current', 'step');
  // A stage a visitor picked stays: the tour does not move on until it is played again.
  await expect(page.getByRole('button', { name: 'Play the tour' })).toBeVisible();
  const launch = page.getByRole('region', { name: region('Launch') });
  await expect(launch.getByRole('img')).toHaveCount(2);
  await expect(launch).toContainText('A person chooses what goes to the board, or to Jira or Azure DevOps as CSV.');
  await stages.nth(2).click();
  await expect(page.getByRole('region', { name: region('Assemble') })).toContainText('Download documents in Word and maps as BPMN, draw.io or an image.');
  await stages.nth(3).click();
  for (const img of await launch.getByRole('img').all()) {
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  }
  await page.waitForTimeout(400);
  await shot(page, '70-homepage');
});

test('homepage: with reduced motion nothing moves on its own, and every stage is accessible', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Pause the tour' })).toBeHidden();
  await page.waitForTimeout(1500);
  const stages = page.getByRole('list', { name: 'The five stages' }).getByRole('button');
  await expect(stages.first()).toHaveAttribute('aria-current', 'step');
  // Both screens of the stage are shown, one under the other.
  for (const img of await page.getByRole('region', { name: region('Assess') }).getByRole('img').all()) await expect(img).toBeVisible();

  const bad: string[] = [];
  for (let i = 0; i < 5; i++) {
    await stages.nth(i).click();
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    for (const v of result.violations.filter(x => x.impact === 'serious' || x.impact === 'critical')) bad.push(`stage ${i + 1}: ${v.id}: ${v.nodes[0]?.target.join(' ')}`);
  }
  expect(bad).toEqual([]);
});

test('homepage: the opening picture is whole at laptop and desktop widths, never cut off by the edge of the window', async ({ page }) => {
  for (const [width, height] of [[1024, 700], [1280, 720], [1366, 650], [1440, 800], [1536, 730], [1920, 950]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const box = (await page.getByRole('img', { name: /assessment of a vendor invoice process/ }).boundingBox())!;
    const inner = await page.evaluate(() => document.documentElement.clientWidth);
    expect(box.x + box.width, `at ${width} wide the picture ends inside the page`).toBeLessThanOrEqual(inner - 16);
    expect(box.width, `at ${width} wide the picture is still large enough to read`).toBeGreaterThanOrEqual(480);
  }
});

test('the sign-in page still opens from the homepage link', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await expect(page).toHaveURL(/\/signin$/);
});

test('homepage on a phone: nothing spills off the side', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // The opening picture on a phone is the product's own phone screen, shown whole.
  const hero = page.getByRole('img', { name: /assessment of a vendor invoice process/ });
  await expect.poll(() => hero.evaluate((img: HTMLImageElement) => img.complete && img.currentSrc)).toContain('assessment-phone');
  const box = (await hero.boundingBox())!;
  const frame = (await hero.locator('xpath=ancestor::div[contains(@class,"shot-frame")]').boundingBox())!;
  expect(Math.round(box.width)).toBeLessThanOrEqual(Math.round(frame.width));
  await shot(page, '71-homepage-phone');
});

test('homepage: built for enterprise review, the AI providers from the product\'s own list, and the close', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('navigation', { name: 'Main' });
  await main.getByRole('link', { name: 'Trust' }).click();
  await expect(page).toHaveURL(/#trust$/);
  await expect(page.getByRole('heading', { name: 'Built for enterprise review' })).toBeVisible();
  const review = page.locator('#trust');
  await expect(review.getByRole('term')).toHaveText(['A named person signs off', 'An evidence pack', 'Numbers held back', 'AI use you can see']);
  await expect(review).toContainText('An estimate before each reading of your sources, and AI use by process as a report.');
  // Two-step sign-in and the access review in one line, with the written detail on the trust pages.
  await expect(review).toContainText('Two-step sign-in and an access review for admins.');
  for (const name of ['Privacy', 'Terms', 'Security']) await expect(review.getByRole('link', { name })).toHaveAttribute('href', `/${name.toLowerCase()}`);
  await expect(page.getByRole('heading', { name: 'Your AI, your key' })).toBeVisible();
  await expect(page.locator('#ai')).toContainText('Bring your own AI key (BYOK)');
  await expect(page.locator('#ai')).toContainText('to no other AI provider');
  // Only providers the extraction check has been run with are called available.
  await expect(page.getByRole('list', { name: 'AI providers available now' }).getByRole('listitem')).toHaveText(['OpenAI', 'Azure OpenAI']);
  await expect(page.getByRole('list', { name: 'AI providers coming' }).getByRole('listitem')).toHaveText(['Anthropic', 'OpenAI-compatible endpoint', 'Amazon Bedrock (Claude)', 'Mistral AI']);
  // The close asks for one thing, and shows the address for anyone whose mail program does not open.
  await expect(page.getByRole('heading', { name: 'Start with one process. Decide with evidence.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Book a walkthrough' }).last()).toHaveAttribute('href', /^mailto:/);
  await expect(page.getByRole('main').getByRole('link', { name: 'hello@avalaos.com' })).toHaveAttribute('href', 'mailto:hello@avalaos.com');
  // The five words read as five words, not one.
  await expect(page.getByText('Assess. Validate. Assemble. Launch. Audit.')).toBeVisible();
  await expect(page.getByText('Built by a practitioner.')).toBeVisible();
  const result = await new AxeBuilder({ page }).include('#tour').include('#assistant').include('#why').include('#worth').include('#trace').include('#trust').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);
  await shot(page, '72-homepage-parts-ai');
});

test('homepage on a phone: the links are behind Menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const main = page.getByRole('navigation', { name: 'Main' });
  await expect(main.getByRole('link', { name: 'Invoice sample' })).toBeHidden();
  await main.getByRole('button', { name: 'Menu' }).click();
  await expect(main.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'true');
  await main.getByRole('link', { name: 'Trust' }).click();
  await expect(page).toHaveURL(/#trust$/);
  await expect(main.getByRole('link', { name: 'Invoice sample' })).toBeHidden();
  await main.getByRole('button', { name: 'Menu' }).click();
  await page.keyboard.press('Escape');
  await expect(main.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
});

test('homepage: no heading leaves one word alone on its last line', async ({ page }) => {
  // Found by the owner on his laptop (17 November 2026): "…and their consulting / partners", "AI is not the
  // answer to every / step". Headings and the line above the headline wrap balanced; the opening headline
  // keeps its own breaks.
  for (const width of [1536, 1366, 1280, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 864 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Built for enterprise review' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const found = await page.evaluate(() => {
      const linesOf = (el: Element) => {
        const boxes: DOMRect[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
          const re = /\S+/g;
          for (let m = re.exec(n.data); m; m = re.exec(n.data)) {
            const r = document.createRange();
            r.setStart(n, m.index);
            r.setEnd(n, m.index + m[0].length);
            const b = r.getClientRects()[0];
            if (b && b.width) boxes.push(b);
          }
        }
        const lines: DOMRect[][] = [];
        for (const b of boxes) {
          const last = lines[lines.length - 1];
          if (!last || b.left < last[last.length - 1].right - 1) lines.push([b]);
          else last.push(b);
        }
        return { words: boxes.length, lines: lines.length, last: lines.length ? lines[lines.length - 1].length : 0 };
      };
      const wrap = (el: Element) => { const cs = getComputedStyle(el) as CSSStyleDeclaration & { textWrapStyle?: string; textWrap?: string }; return cs.textWrapStyle || cs.textWrap || ''; };
      const checked = [...document.querySelectorAll('h2, [data-balanced]')];
      return {
        count: checked.length,
        notBalanced: [...checked, ...document.querySelectorAll('h3')].filter(el => !wrap(el).includes('balance')).map(el => el.textContent!.slice(0, 40)),
        alone: checked.map(el => ({ text: el.textContent!.slice(0, 60), ...linesOf(el) })).filter(x => x.words >= 4 && x.lines >= 2 && x.last === 1).map(x => x.text),
      };
    });
    // Seven section headings, the line above the headline and the second headline (eight sections since 20 December 2026).
    expect(found.count, `headings checked at ${width}`).toBeGreaterThanOrEqual(9);
    expect(found.notBalanced, `not wrapped balanced at ${width}`).toEqual([]);
    expect(found.alone, `a word alone on the last line at ${width}`).toEqual([]);
  }
});

test('homepage: it stays short, under eight screens on a laptop and about 1,000 words before "Read more"', async ({ page }) => {
  // The owner's laptop (15.6 inch): the page had grown to 11 screens and 1,440 words (16 November 2026).
  await page.setViewportSize({ width: 1536, height: 864 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Built for enterprise review' })).toBeVisible();
  const size = await page.evaluate(() => ({
    screens: document.documentElement.scrollHeight / window.innerHeight,
    words: (document.querySelector('main')!.innerText.match(/\S+/g) ?? []).length,
    sections: [...document.querySelectorAll('main > section')].map(x => `${x.querySelector('h2')?.textContent?.slice(0, 24)}: ${Math.round(x.getBoundingClientRect().height)}`),
  }));
  console.log(`HOME_SIZE ${size.screens.toFixed(2)} screens, ${size.words} words | ${size.sections.join(' | ')}`);
  expect(size.screens).toBeLessThanOrEqual(8);
  expect(size.words).toBeLessThanOrEqual(1050);
});

test.describe('the card a shared link shows', () => {
  // 1440 by 756, the card's own shape: the opening's paragraph names four results since 20 December 2026, and at 1280 wide
  // it pushed the two actions below the card's edge.
  test.use({ viewport: { width: 1440, height: 756 }, deviceScaleFactor: 2 });
  test('homepage: a shared link has a card, taken from the opening of the page', async ({ page }) => {
    await page.goto('/');
    expect(await page.locator('meta[property="og:image"]').getAttribute('content')).toBe('https://avalaos.com/marketing/share-card.jpg');
    expect(await page.locator('meta[name="twitter:card"]').getAttribute('content')).toBe('summary_large_image');
    // The card is the opening itself (public/marketing/share-card.jpg, 1200 by 630): the name, the headline, the two
    // actions and the product screen. The smaller links are left out of the picture.
    await page.addStyleTag({ content: 'ul[aria-label="In short"]{display:none!important}' });
    const hero = page.getByRole('img', { name: /assessment of a vendor invoice process/ });
    await expect.poll(() => hero.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await page.screenshot({ path: 'test-results/screens/share-card.jpg', type: 'jpeg', quality: 90 });
  });
});
