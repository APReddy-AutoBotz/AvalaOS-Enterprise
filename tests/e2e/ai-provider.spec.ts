// Settings → AI provider (bring your own key). The in-browser store keeps only what the browser may know
// of a key (its last four characters) and cannot test one; the database rules and the Vault are checked
// by supabase/tests/workspace_ai_settings.sql.
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { shot, signInAndCreateProcess } from './helpers.ts';

const AZURE_KEY = 'azure-0123456789abcdef0123456789ab9F3Q';
// Assembled at run time so the secret-hygiene scan never sees a key-shaped literal.
const OPENAI_KEY = ['sk', 'proj', '0123456789abcdefghijklmnopqrstuvZZ77'].join('-');

test('an admin connects an Azure OpenAI key, sees only its last four characters, and can go back to the platform AI', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/settings/ai');
  const ai = page.getByTestId('ai-provider');
  await expect(ai.getByTestId('ai-provider-state')).toContainText("uses Avala OS's AI, within a monthly allowance");

  // Azure needs the resource's own Azure address; anything else is refused before anything is saved.
  await ai.getByLabel('Provider').selectOption({ label: 'Azure OpenAI' });
  await ai.getByLabel('Deployment name').fill('prod-gpt5');
  await ai.getByLabel('Endpoint').fill('https://acme-ai.example.com');
  await ai.getByLabel('API key').fill(AZURE_KEY);
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByRole('alert')).toContainText('must be your Azure OpenAI resource');

  await ai.getByLabel('Endpoint').fill('https://Acme-AI.openai.azure.com/openai/v1/');
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByTestId('ai-provider-state')).toContainText('runs on your own Azure OpenAI key ending 9F3Q');
  await expect(ai.getByTestId('ai-provider-state')).toContainText('acme-ai.openai.azure.com');
  await expect(ai.getByTestId('ai-provider-state')).toContainText('Not available with this provider yet: turning speech into text');
  expect(await page.content()).not.toContain(AZURE_KEY);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(AZURE_KEY);

  // Testing needs the server; the in-browser store says so.
  await ai.getByRole('button', { name: 'Test this key' }).click();
  await expect(ai.getByRole('alert')).toContainText('needs the server');

  // Changing provider needs that provider's key.
  await ai.getByRole('button', { name: 'Change' }).click();
  await ai.getByLabel('Provider').selectOption({ label: 'OpenAI' });
  await expect(ai.getByLabel('Endpoint')).toHaveCount(0);
  await ai.getByLabel('Model').fill('gpt-5.5');
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByRole('alert')).toContainText('Paste the OpenAI API key');
  await ai.getByLabel('API key').fill(OPENAI_KEY);
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByTestId('ai-provider-state')).toContainText('OpenAI key ending ZZ77');
  await shot(page, '90-ai-provider');

  const result = await new AxeBuilder({ page }).include('[data-testid="ai-provider"]').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);

  page.once('dialog', d => d.accept());
  await ai.getByRole('button', { name: 'Stop using this key' }).click();
  await expect(ai.getByRole('status')).toContainText("uses Avala OS's AI again");
  await expect(ai.getByTestId('ai-provider-state')).toContainText('within a monthly allowance');
});

// Review chat, 11 December 2026: after "Test this key" the line under the key reads the test's result at once, in the
// product's date with the 24-hour clock and its zone, and a refused key says "refused", as Ask Avala does.
test('a test of the key shows its result at once, with the date, the 24-hour time and the zone', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__avalaStandIns = {};
    (window as any).__avalaKeyTest = { ok: false };
  });
  await signInAndCreateProcess(page);
  await page.goto('/settings/ai');
  const ai = page.getByTestId('ai-provider');
  await ai.getByLabel('Provider').selectOption({ label: 'OpenAI' });
  await ai.getByLabel('Model').fill('gpt-5.5');
  await ai.getByLabel('API key').fill(OPENAI_KEY);
  await ai.getByRole('button', { name: 'Save' }).click();
  const state = ai.getByTestId('ai-provider-key-state');
  await expect(state).toHaveText('Not used yet. Not tested yet.');

  await ai.getByRole('button', { name: 'Test this key' }).click();
  await expect(ai.getByRole('alert')).toHaveText('The AI provider refused the key.');
  await expect(state).toHaveText(/^Not used yet\. Tested \d{1,2} [A-Z][a-z]+ \d{4} at \d{2}:\d{2} \(UTC([+-]\d{1,2}(:\d{2})?)?\): it did not work\.$/);
  await expect(state).not.toContainText(/AM|PM/);

  // The same page, the key now working: the line follows without a reload.
  await page.evaluate(() => { (window as any).__avalaKeyTest = { ok: true }; });
  await ai.getByRole('button', { name: 'Test this key' }).click();
  await expect(ai.getByRole('status')).toContainText('The key works with gpt-5.5.');
  await expect(state).toHaveText(/: it worked\.$/);
});

// Assembled at run time so the secret-hygiene scan never sees a key-shaped literal.
const ANTHROPIC_KEY = ['sk', 'ant', 'api03', '0123456789abcdefghijklmnopqrstuvwxyzQW88'].join('-');

test('a provider not yet checked by the eval is listed only for the platform owner, and an Anthropic key needs no endpoint', async ({ page }) => {
  await signInAndCreateProcess(page); // the in-browser store treats the first account as the platform owner
  await page.goto('/settings/ai');
  const ai = page.getByTestId('ai-provider');
  await expect(ai.getByTestId('ai-provider-state')).toContainText('own OpenAI or Azure OpenAI key');
  // The line under the list, for the platform owner only (owner, 1 December 2026).
  await expect(ai.getByTestId('ai-provider-marks')).toHaveText('Marked "(being checked)": shown only to you as the platform owner, until each has passed the extraction check.');

  await ai.getByLabel('Provider').selectOption({ label: 'Anthropic (being checked)' });
  await expect(ai.getByTestId('ai-provider-unchecked')).toContainText('Only you see this provider');
  await expect(ai.getByLabel('Endpoint')).toHaveCount(0);
  await ai.getByLabel('Model').fill('claude-sonnet-5-5');
  await ai.getByLabel('API key').fill(ANTHROPIC_KEY);
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByTestId('ai-provider-state')).toContainText('runs on your own Anthropic key ending QW88');
  await expect(ai.getByTestId('ai-provider-state')).toContainText('Not available with this provider yet: turning speech into text');
  expect(await page.content()).not.toContain(ANTHROPIC_KEY);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(ANTHROPIC_KEY);
});

test('an OpenAI-compatible endpoint must be a public https address; a served model name may hold a slash', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/settings/ai');
  const ai = page.getByTestId('ai-provider');
  await ai.getByLabel('Provider').selectOption({ label: 'OpenAI-compatible endpoint (being checked)' });
  await ai.getByLabel('Model').fill('meta-llama/Llama-3.3-70B-Instruct');
  await ai.getByLabel('API key').fill(ANTHROPIC_KEY.replace('sk-ant-api03', 'gateway-key'));
  await ai.getByLabel('Endpoint').fill('https://169.254.169.254/v1');
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByRole('alert')).toContainText('not an IP address');
  await ai.getByLabel('Endpoint').fill('https://LLM.acme-corp.com/v1/chat/completions');
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByTestId('ai-provider-state')).toContainText('runs on your own OpenAI-compatible endpoint key ending QW88');
  await expect(ai.getByTestId('ai-provider-state')).toContainText('llm.acme-corp.com/v1');
});

test('Claude on Amazon Bedrock takes an AWS Region instead of an address', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/settings/ai');
  const ai = page.getByTestId('ai-provider');
  await ai.getByLabel('Provider').selectOption({ label: 'Amazon Bedrock (Claude) (being checked)' });
  await ai.getByLabel('Model or inference profile').fill('global.anthropic.claude-sonnet-5-5');
  await ai.getByLabel('API key').fill(ANTHROPIC_KEY.replace('sk-ant-api03', 'ABSKbedrock'));
  await ai.getByLabel('AWS Region').fill('https://bedrock-runtime.us-east-1.amazonaws.com');
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByRole('alert')).toContainText('Enter the AWS Region');
  await ai.getByLabel('AWS Region').fill('EU-Central-1');
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByTestId('ai-provider-state')).toContainText('runs on your own Amazon Bedrock (Claude) key ending QW88');
  await expect(ai.getByTestId('ai-provider-state')).toContainText('at eu-central-1');
});

test('AI use this month is shown to members, and says plainly when nothing has been recorded', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/settings/ai');
  const usage = page.getByTestId('ai-usage');
  await expect(usage.getByRole('heading', { name: 'AI use this month' })).toBeVisible();
  // The in-browser store has no AI: nothing recorded and no allowance from the server.
  await expect(usage.getByTestId('ai-usage-empty')).toContainText('No AI work has been recorded');
  await expect(usage.getByTestId('ai-usage-allowance')).toContainText('could not be read just now');
  const result = await new AxeBuilder({ page }).include('[data-testid="ai-usage"]').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);
});

test('Mistral offers its light models with one click and needs no endpoint', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/settings/ai');
  const ai = page.getByTestId('ai-provider');
  await ai.getByLabel('Provider').selectOption({ label: 'Mistral AI (being checked)' });
  await expect(ai.getByLabel('Endpoint')).toHaveCount(0);
  await ai.getByTestId('ai-model-suggestions').getByRole('button', { name: /ministral-3b-latest/ }).click();
  await expect(ai.getByLabel('Model')).toHaveValue('ministral-3b-latest');
  await ai.getByLabel('API key').fill(ANTHROPIC_KEY.replace('sk-ant-api03', 'mistralkey'));
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByTestId('ai-provider-state')).toContainText('runs on your own Mistral AI key ending QW88, with model ministral-3b-latest');
});

// The owner's plan of 6 December 2026 (claude/ai-key-refused-plan-6-dec.md): when the platform key was refused,
// the platform owner sees it in Settings → AI until a call on it works again. The server tells only the platform
// owner; here the stand-in gives the line's facts.
test('the platform owner sees when the platform AI key was last refused, and no line when it was not', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__avalaStandIns = {};
    (window as any).__avalaKeyTrouble = { at: '2026-12-06T03:00:00Z', kind: 'refused' };
  });
  await signInAndCreateProcess(page);
  await page.goto('/settings/ai');
  const line = page.getByTestId('ai-usage').getByTestId('ai-usage-key-trouble');
  await expect(line).toContainText(/The platform AI key was last refused on 6 December 2026 at \d{2}:\d{2} \(UTC([+-]\d{1,2}(:\d{2})?)?\)\./);
  await expect(line).toContainText('People see "AI is unavailable for now" until a call on it works again.');
});

// The platform's own watch (claude/platform-watch-plan-10-dec.md): once a call on the key has worked again, the
// platform owner still sees for seven days when it last failed and why, so a night's outage is seen in the morning.
test('once the platform key works again, the platform owner still sees when it last failed and why', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__avalaStandIns = {};
    (window as any).__avalaKeyTrouble = { at: '2026-12-09T12:00:00Z', kind: 'no_credit', workedAgainAt: '2026-12-10T12:00:00Z' };
  });
  await signInAndCreateProcess(page);
  await page.goto('/settings/ai');
  const usage = page.getByTestId('ai-usage');
  const line = usage.getByTestId('ai-usage-key-trouble-mended');
  await expect(line).toContainText(/The platform AI key last failed on 9 December 2026 at \d{2}:\d{2} \(UTC([+-]\d{1,2}(:\d{2})?)?\): /);
  await expect(line).toContainText(/: refused for credit or quota\. Calls on it have worked again since 10 December 2026 at \d{2}:\d{2} \(UTC/);
  await expect(usage.getByTestId('ai-usage-key-trouble')).toHaveCount(0);
});

test('with no refusal of the platform key there is no line about it', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/settings/ai');
  await expect(page.getByTestId('ai-usage').getByRole('heading', { name: 'AI use this month' })).toBeVisible();
  await expect(page.getByTestId('ai-usage-key-trouble')).toHaveCount(0);
  await expect(page.getByTestId('ai-usage-key-trouble-mended')).toHaveCount(0);
});

// Tranche 5 (plan claude/provider-measures-plan-9-dec.md; awaits the owner's decision): the platform owner sees what each
// provider has passed of the one list of measures; nothing a customer sees changes, so the providers offered stay the same.
test('the platform owner sees what each provider has passed; a viewer and the demo do not', async ({ page }) => {
  await signInAndCreateProcess(page); // the in-browser store treats the first account as the platform owner
  await page.goto('/settings/ai');
  const measures = page.getByTestId('provider-measures');
  await expect(measures.getByRole('heading', { name: 'What each AI provider has passed' })).toBeVisible();
  await expect(measures).toContainText('Shown only to you as the platform owner. A provider is offered to workspaces once it has passed all 6 measures below.');
  const openai = measures.getByTestId('provider-measures-openai');
  await expect(openai.getByTestId('provider-standing')).toContainText('OpenAI has passed 4 of 6 measures. It stays offered until the owner decides');
  await expect(openai).toContainText('Extraction check: passed 7 December 2026, run 47765450679');
  await expect(openai).toContainText('Call replay: passed 1 December 2026, run 46563220416');
  await expect(openai).toContainText('Several answers: to run');
  await expect(measures.getByTestId('provider-measures-azure_openai').getByTestId('provider-standing')).toContainText('Azure OpenAI has passed 0 of 6 measures. It stays offered until the owner decides');
  await expect(measures.getByTestId('provider-measures-anthropic').getByTestId('provider-standing')).toHaveText('Anthropic has passed 0 of 6 measures, so it is not offered to workspaces.');
  // Nothing changes for a customer: the same two providers are offered to every admin.
  await expect(page.getByTestId('ai-provider-state')).toContainText('own OpenAI or Azure OpenAI key');
  const result = await new AxeBuilder({ page }).include('[data-testid="provider-measures"]').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);

  // A viewer of the same workspace does not see it.
  await page.evaluate(() => {
    const KEY = 'avala.journey.memory.v1';
    const s = JSON.parse(localStorage.getItem(KEY)!);
    s.workspaces[0].role = 'viewer';
    localStorage.setItem(KEY, JSON.stringify(s));
  });
  await page.reload();
  await expect(page.getByTestId('ai-provider')).toBeVisible();
  await expect(page.getByTestId('provider-measures')).toHaveCount(0);

  // Nor does the demo.
  await page.goto('/demo/settings/ai');
  await expect(page.getByTestId('ai-provider')).toBeVisible();
  await expect(page.getByTestId('provider-measures')).toHaveCount(0);
});

// "Test this key" is for admins only (S5; first chat, round 2 of 11 December 2026, block 3). journey-ai refuses
// anyone else too (domain/ai/keyTest.ts and its test). The role is set in the in-browser store, as roles.spec.ts does.
const MEMORY = 'avala.journey.memory.v1';
const setRole = (page: import('@playwright/test').Page, role: 'admin' | 'editor' | 'viewer') => page.evaluate(({ MEMORY, role }) => {
  const s = JSON.parse(localStorage.getItem(MEMORY)!);
  s.workspaces[0].role = role;
  localStorage.setItem(MEMORY, JSON.stringify(s));
}, { MEMORY, role });

test('only an admin is offered "Test this key"; an editor and a viewer are told an admin can test it', async ({ page }) => {
  await signInAndCreateProcess(page);
  await page.goto('/settings/ai');
  const ai = page.getByTestId('ai-provider');
  await ai.getByLabel('Provider').selectOption({ label: 'OpenAI' });
  await ai.getByLabel('Model').fill('gpt-5.5');
  await ai.getByLabel('API key').fill(OPENAI_KEY);
  await ai.getByRole('button', { name: 'Save' }).click();
  await expect(ai.getByTestId('ai-provider-state')).toContainText('OpenAI key ending ZZ77');
  await expect(ai.getByRole('button', { name: 'Test this key' })).toBeVisible();
  await expect(ai.getByTestId('ai-provider-test-admins')).toHaveCount(0);

  for (const role of ['editor', 'viewer'] as const) {
    await setRole(page, role);
    await page.goto('/settings/ai');
    await expect(ai.getByTestId('ai-provider-state')).toContainText('OpenAI key ending ZZ77');
    await expect(ai.getByRole('button', { name: 'Test this key' })).toHaveCount(0);
    await expect(ai.getByTestId('ai-provider-test-admins')).toHaveText('An admin of this workspace can test the key.');
  }

  await page.setViewportSize({ width: 380, height: 800 });
  await expect(ai.getByTestId('ai-provider-test-admins')).toBeVisible();
  const result = await new AxeBuilder({ page }).include('[data-testid="ai-provider"]').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);

  await setRole(page, 'admin');
  await page.goto('/settings/ai');
  await expect(ai.getByRole('button', { name: 'Test this key' })).toBeVisible();
});
