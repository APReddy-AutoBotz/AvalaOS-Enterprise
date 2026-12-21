// A blank running cost is not a running cost of nothing (homepage review, item A1, 20 December 2026). The payback
// made without it says it is provisional and what is missing, as the three-year tile does; a 0 entered makes it firm;
// and where the costs entered exceed the benefit, the Portfolio says "No payback", not "No costs".
// Fails on next before the change: the tile showed "From 6 months" with no word of the running cost, and the
// Portfolio said "No costs" for a process whose costs were entered.
import { test, expect, type Page } from '@playwright/test';
import { signInAndCreateProcess } from './helpers.ts';

const saved = (page: Page) => expect(page.getByTestId('save-state').first()).not.toHaveText('Saving…');
const stage = (page: Page, name: string) => page.getByRole('navigation', { name: 'Stages' }).getByRole('link', { name }).click();

async function assessedProcess(page: Page) {
  await signInAndCreateProcess(page);
  await stage(page, 'Process');
  await page.getByRole('button', { name: 'Start the process model' }).click();
  await page.getByRole('tab', { name: /^Steps/ }).click();
  await page.getByLabel('New step', { exact: true }).fill('Check invoice totals');
  await page.getByLabel('Type of new step').selectOption({ label: 'Automatic check' });
  await page.getByRole('button', { name: 'Add step' }).click();
  await expect(page.getByLabel(/^Name of step \d+$/).last()).toHaveValue('Check invoice totals');
  await expect(page.getByTestId('save-state')).toHaveText('All changes saved');
  await stage(page, 'Assessment');
  await page.getByRole('tab', { name: /^Inputs/ }).click();
  const inputs = page.getByTestId('assessment-inputs');
  await inputs.getByLabel('Rules stated in full and stable for Check invoice totals').selectOption({ label: 'Yes' });
  await inputs.getByLabel('Form of the input for Check invoice totals').selectOption({ label: 'Structured' });
  await inputs.getByLabel('Handling time', { exact: true }).fill('6');
  await inputs.getByLabel('Handling time', { exact: true }).blur();
  await inputs.getByLabel('Volume', { exact: true }).fill('2000');
  await inputs.getByLabel('Volume', { exact: true }).blur();
  await saved(page);
  await page.getByRole('tab', { name: 'Result' }).click();
  await expect(page.getByTestId('value')).toContainText('Up to 2,400');
  return page.url();
}

async function figures(page: Page, running: string) {
  await page.getByLabel('Currency').fill('inr');
  await page.getByLabel('Cost per hour').fill('500');
  await page.getByLabel('Build cost').fill('600000');
  await page.getByLabel('Running cost a year').fill(running);
  await page.getByRole('button', { name: 'Save figures' }).click();
  await expect(page.getByTestId('benefit-value')).toContainText('INR 1,200,000');
}

async function portfolioPayback(page: Page) {
  await page.getByRole('link', { name: 'Processes' }).first().click();
  await page.getByRole('tab', { name: 'Portfolio' }).click();
  return page.getByTestId('portfolio-row').getByTestId('portfolio-payback');
}

test('a blank running cost makes the payback provisional and says what is missing; 0 makes it firm; costs above the benefit are "No payback"', async ({ page }) => {
  const processUrl = await assessedProcess(page);
  const payback = page.getByTestId('benefit-payback');
  const net = page.getByTestId('benefit-net');

  // The running cost left blank: the months, marked provisional, with what is missing and how to make it firm.
  await figures(page, '');
  await expect(payback).toContainText('From 6 months');
  await expect(payback).toHaveAttribute('data-provisional', 'yes');
  await expect(payback).toContainText('Provisional: no running cost is entered, so it counts as zero. Enter it, or 0 if there is none.');
  await expect(net).toHaveAttribute('data-provisional', 'yes');
  await expect(net).toContainText('Provisional: without the running cost a year.');
  await page.getByRole('button', { name: 'Open the assessment report' }).click();
  await expect(page.getByTestId('assessment-report')).toContainText('Provisional: no running cost is entered, so it counts as zero.');
  await page.keyboard.press('Escape');
  let cell = await portfolioPayback(page);
  await expect(cell).toContainText('From 6 mo');
  await expect(cell).toContainText('Provisional');

  // A running cost of 0 entered: the same months, firm.
  await page.goto(processUrl);
  await page.getByRole('tab', { name: 'Result' }).click();
  await figures(page, '0');
  await expect(payback).toContainText('From 6 months');
  await expect(payback).not.toHaveAttribute('data-provisional', 'yes');
  await expect(payback).not.toContainText('Provisional');
  await expect(net).not.toContainText('Provisional');
  cell = await portfolioPayback(page);
  await expect(cell).toHaveText('From 6 mo');

  // Running costs above the benefit: no payback, said as such, not "No costs".
  await page.goto(processUrl);
  await page.getByRole('tab', { name: 'Result' }).click();
  await figures(page, '1,300,000');
  await expect(payback).toContainText('The savings do not cover the running cost.');
  cell = await portfolioPayback(page);
  await expect(cell).toHaveText('No payback');
});
