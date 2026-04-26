import { test, expect } from '@playwright/test';
import { ALICE, BOB, CAROL, DAN, login, shot, scrollToBottom } from './helpers.js';

// alice: aggressive profile, no debt, can invest
test.describe('Dashboard - Alice (Aggressive)', () => {
  test.describe.configure({ mode: 'serial' });
  let page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await login(page, ALICE);
  });
  test.afterAll(async () => { await page.close(); });

  test('hero card with greeting, name and phase badge', async () => {
    await expect(page.locator('text=/Good (morning|afternoon|evening)/')).toBeVisible();
    // display name comes from her email
    await expect(page.locator('h1:has-text("Alice")')).toBeVisible();
    // alice is on the final step
    await expect(page.locator('text=/Phase 7 of 7/')).toBeVisible();
    await shot(page, '03-alice-dashboard-hero');
  });

  test('health ring shows excellent for alice', async () => {
    // her score is 100
    await expect(page.locator('text=Excellent').first()).toBeVisible();
    // /100 sits below the number inside the svg
    await expect(page.locator('text=/\\/ 100/').first()).toBeVisible();
    // ring rendered
    await expect(page.locator('svg circle').first()).toBeVisible();
    await shot(page, '03-alice-health-ring');
  });

  test('top stats row with all 4 tiles', async () => {
    await expect(page.getByText('Income', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Disposable', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Investable', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Net Debt', { exact: true })).toBeVisible();
    // her investable tile shows ready
    await expect(page.locator('text=Ready to invest')).toBeVisible();
    // her debt tile shows debt free
    await expect(page.locator('text=Debt-free').first()).toBeVisible();
    await shot(page, '03-alice-kpi-cards');
  });

  test('surplus banner because she underspends her wants budget', async () => {
    await expect(page.locator('text=/extra available from underspending/')).toBeVisible();
    await shot(page, '03-alice-surplus-message');
  });

  test('cash flow bar with all the monthly segments', async () => {
    await expect(page.getByRole('heading', { name: 'Cash flow' })).toBeVisible();
    await expect(page.locator('text=Where every £ of your monthly income goes')).toBeVisible();
    // labels in the legend
    await expect(page.locator('text=Fixed Expenses')).toBeVisible();
    await expect(page.locator('text=Emergency Fund').first()).toBeVisible();
    await expect(page.locator('text=Guilt-Free')).toBeVisible();
    await expect(page.locator('text=Investable').first()).toBeVisible();
    await shot(page, '03-alice-cash-flow');
  });

  test('roadmap card shows phase 7/7 and the unlocked message', async () => {
    await expect(page.locator('text=Priority Roadmap')).toBeVisible();
    await expect(page.locator('text=/Phase 7\\/7/')).toBeVisible();
    // unlocked wording
    await expect(page.locator('text=/cleared to invest/')).toBeVisible();
    // link to investments
    await expect(page.locator('text=See investment plan')).toBeVisible();
    await shot(page, '03-alice-roadmap');
  });

  test('emergency fund card with progress and a link to savings', async () => {
    await expect(page.locator('text=Safety buffer')).toBeVisible();
    await expect(page.locator('text=View savings')).toBeVisible();
    await shot(page, '03-alice-ef-card');
  });

  test('investment cta with the monthly amount', async () => {
    await expect(page.locator('text=Investment Recommendation')).toBeVisible();
    // monthly amount headline
    await expect(page.locator('text=/\\/ month/')).toBeVisible();
    // cta button
    await expect(page.locator('text=See AI plan')).toBeVisible();
    await shot(page, '03-alice-ai-cta');
  });

  test('alice should not see the debt payoff card', async () => {
    // no-debt path renders the debt-free card instead
    const debtPayoff = await page.locator('text=Debt Payoff').isVisible().catch(() => false);
    expect(debtPayoff).toBeFalsy();
  });
});

// bob: moderate, low interest debt, can invest
test.describe('Dashboard - Bob (Moderate)', () => {
  test('shows good health label and phase 6', async ({ page }) => {
    await login(page, BOB);
    // health score 75
    await expect(page.locator('text=Good').first()).toBeVisible();
    await expect(page.locator('text=/Phase 6 of 7/')).toBeVisible();
    await shot(page, '03-bob-dashboard');
  });

  test('bob has a debt payoff card with the debt-free date', async ({ page }) => {
    await login(page, BOB);
    await scrollToBottom(page);
    // £12k at 4.5%
    await expect(page.locator('text=Debt Payoff')).toBeVisible();
    await expect(page.locator('text=Avalanche method')).toBeVisible();
    await expect(page.locator('text=Debt-free')).toBeVisible();
    await shot(page, '03-bob-debt-card');
  });
});

// dan: locked because of his 22% credit card debt
test.describe('Dashboard - Dan (LOCKED by high-interest debt)', () => {
  test.describe.configure({ mode: 'serial' });
  let page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await login(page, DAN);
  });
  test.afterAll(async () => { await page.close(); });

  test('shows a lower health label', async () => {
    const candidates = ['Needs attention', 'Making progress'];
    const visible = await Promise.all(
      candidates.map((t) => page.getByText(t, { exact: true }).first().isVisible().catch(() => false))
    );
    expect(visible.some(Boolean)).toBeTruthy();
    await shot(page, '03-dan-health');
  });

  test('gap message about not hitting the savings target', async () => {
    await expect(page.locator('text=/short of the recommended/')).toBeVisible();
    await shot(page, '03-dan-gap-message');
  });

  test('investable stat says locked', async () => {
    await expect(page.getByText('Locked', { exact: true })).toBeVisible();
  });

  test('debt payoff card shows the high rate badge and 22% APR', async () => {
    await scrollToBottom(page);
    await expect(page.locator('text=Debt Payoff')).toBeVisible();
    // high rate badge fires above 10%
    await expect(page.locator('text=High rate')).toBeVisible();
    // 22% APR text shows up in two places
    await expect(page.locator('text=/22% APR/').first()).toBeVisible();
    // debt free date appears in the card body
    await expect(page.locator('text=Debt-free').first()).toBeVisible();
    await shot(page, '03-dan-debt-card');
  });

  test('dan should not see the invest cta', async () => {
    // cta only shows when ready and there's something to invest
    const cta = await page.locator('text=Investment Recommendation').isVisible().catch(() => false);
    expect(cta).toBeFalsy();
  });

  test('roadmap is still locked', async () => {
    await expect(page.locator('text=Priority Roadmap')).toBeVisible();
    await expect(page.locator('text=/Complete the current phase/')).toBeVisible();
    await shot(page, '03-dan-roadmap');
  });
});

// carol: conservative, debt free, can invest
test.describe('Dashboard - Carol (Conservative pre-retiree)', () => {
  test('shows excellent label and a conservative investor badge', async ({ page }) => {
    await login(page, CAROL);
    await expect(page.locator('text=Excellent').first()).toBeVisible();
    await expect(page.locator('text=Conservative investor')).toBeVisible();
    await expect(page.locator('text=/Phase 7 of 7/')).toBeVisible();
    await shot(page, '03-carol-dashboard');
  });
});
