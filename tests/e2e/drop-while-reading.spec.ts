// Files dropped on Sources while earlier ones are still being read (overnight plan 2 of 13 December 2026, second chat,
// task 4; rule 24: a fault live today). Before, a second drop started reading at once beside the first, each giving
// keys from the list as it stood: both gave the first file "doc-1", and the store refused the second ("A source with
// this key exists"), so a file the person dropped was not added. Now a drop while files are being read waits its turn.
// Every file is made up and built in the page; the two drops are sent in one go, so the second always comes while the
// first is being read.
import { test, expect } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

test('a second drop while the first is being read waits its turn: every file is added, each once', async ({ page }) => {
  test.setTimeout(90_000);
  await signInAndCreateProcess(page);
  await page.evaluate(() => {
    const target = [...document.querySelectorAll('h3')].find(h => h.textContent === 'Add sources')!;
    const drop = (names: string[]) => {
      const dt = new DataTransfer();
      for (const n of names) dt.items.add(new File([`Made-up procedure ${n}.\n\nThe made-up clerk checks ${n} before it is posted.`], n, { type: 'text/plain' }));
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    };
    drop(Array.from({ length: 30 }, (_, i) => `made-up-${String(i + 1).padStart(2, '0')}.txt`));
    drop(['made-up-late-1.txt', 'made-up-late-2.txt']);
  });
  await expect(page.getByTestId('source-row')).toHaveCount(32, { timeout: 60_000 });
  await expect(page.getByTestId('upload-note').filter({ hasText: 'exists' })).toHaveCount(0);
  for (const name of ['made up 01', 'made up 30', 'made up late 1', 'made up late 2']) await expect(page.getByTestId('source-row').filter({ hasText: name })).toHaveCount(1);
});
