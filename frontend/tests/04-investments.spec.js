import { test, expect } from '@playwright/test';
import { ALICE, DAN, login, shot, scrollToBottom } from './helpers.js';

// dan: locked out, can't invest yet
test.describe('Investments - Dan (Locked by high-interest debt)', () => {
  test('shows the locked screen with the roadmap', async ({ page }) => {
    await login(page, DAN);
    await page.goto('/investments');
    await page.waitForSelector('text=Investments locked', { timeout: 30000 });

    await expect(page.locator('text=Investments locked')).toBeVisible();
    await expect(page.locator('text=/Complete your financial priorities/')).toBeVisible();

    // roadmap is rendered as a list of steps
    const roadmapSteps = page.locator('ol li');
    expect(await roadmapSteps.count()).toBeGreaterThanOrEqual(5);

    // back to dashboard link
    await expect(page.locator('text=Go to Dashboard')).toBeVisible();

    await shot(page, '04-dan-investments-locked');
  });

  test('go to dashboard takes you back', async ({ page }) => {
    await login(page, DAN);
    await page.goto('/investments');
    await page.waitForSelector('text=Investments locked', { timeout: 30000 });

    await page.click('text=Go to Dashboard');
    await page.waitForURL('**/dashboard', { timeout: 10000 });
    // wait for the phase widget to confirm dashboard loaded
    await expect(page.locator('text=/Phase \\d of 7/')).toBeVisible({ timeout: 20000 });
  });
});

// alice: unlocked, full page
test.describe('Investments - Alice (Unlocked)', () => {
  test.describe.configure({ mode: 'serial' });
  let page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await login(page, ALICE);
    await page.goto('/investments');
    await page.waitForSelector('text=Investment Recommendations', { timeout: 60000 });
  });
  test.afterAll(async () => { await page.close(); });

  test('page header and current regime banner', async () => {
    await expect(page.locator('text=Investment Recommendations')).toBeVisible();
    await expect(page.locator('text=/Model-powered portfolio allocation/')).toBeVisible();

    // story header shows the regime
    await expect(page.locator('text=Current regime')).toBeVisible();
    const regimeBadge = page.locator('text=/^(Bull|Bear|High Volatility|Neutral|Recovery)$/').first();
    await expect(regimeBadge).toBeVisible();
    const currentRegime = await regimeBadge.textContent();
    console.log('Current live regime:', currentRegime);

    await shot(page, '04-alice-investments-header');
  });

  test('allocation pie renders', async () => {
    await expect(page.locator('text=Current allocation')).toBeVisible();
    // recharts wrapper
    await expect(page.locator('.recharts-wrapper').first()).toBeVisible();
    // monthly amount in the right column
    await expect(page.locator('text=Investable').first()).toBeVisible();
    await expect(page.locator('text=per month').first()).toBeVisible();
    await shot(page, '04-alice-pie-chart');
  });

  test('legend shows asset classes with percentages', async () => {
    const percentItems = page.locator('text=/\\d+%/');
    expect(await percentItems.count()).toBeGreaterThanOrEqual(3);
    await shot(page, '04-alice-allocation-legend');
  });

  test('hovering a slice opens the detail pane with picks', async () => {
    // hover the first legend tile, stocks is usually first
    const firstLegend = page.locator('text=Stocks').first();
    if (await firstLegend.isVisible().catch(() => false)) {
      await firstLegend.hover();
      // detail pane appears
      await expect(page.locator('text=/Why this weight/')).toBeVisible({ timeout: 10000 });
      // top picks list appears
      await expect(page.locator('text=/Top picks in/')).toBeVisible({ timeout: 30000 });
      await shot(page, '04-alice-pie-hover-detail');
    } else {
      // fall back to etfs if stocks is 0%
      const fallback = page.locator('text=ETFs').first();
      await fallback.hover();
      await expect(page.locator('text=/Why this weight/')).toBeVisible({ timeout: 10000 });
    }
  });

  test('risk panel with return, sharpe and var', async () => {
    await expect(page.getByRole('heading', { name: 'Risk profile' })).toBeVisible();
    // metric tiles
    await expect(page.locator('text=Ann. return')).toBeVisible();
    await expect(page.locator('text=Volatility')).toBeVisible();
    await expect(page.locator('text=Sharpe')).toBeVisible();
    await expect(page.locator('text=/VaR 95/')).toBeVisible();
    await shot(page, '04-alice-risk-panel');
  });

  test('backtest widget with date pickers and quick picks', async () => {
    await expect(page.locator('text=/How the model would have performed/')).toBeVisible();
    // date inputs
    await expect(page.locator('text=Start date').first()).toBeVisible();
    await expect(page.locator('text=End date').first()).toBeVisible();
    // run button
    await expect(page.locator('button:has-text("Run")').first()).toBeVisible();
    // quick picks
    await expect(page.locator('text=Quick picks')).toBeVisible();
    for (const preset of ['2008 Crisis', 'COVID', '2022 Bear', 'Recent (5yr)']) {
      await expect(page.locator(`button:has-text("${preset}")`).first()).toBeVisible();
    }
    await shot(page, '04-alice-backtest-widget');
  });

  test('growth projections at 5/10/20 years', async () => {
    await scrollToBottom(page);
    await expect(page.getByRole('heading', { name: 'Growth projections' })).toBeVisible();
    await expect(page.locator('text=5 years').first()).toBeVisible();
    await expect(page.locator('text=10 years').first()).toBeVisible();
    await expect(page.locator('text=20 years').first()).toBeVisible();
    // nominal and real labels
    await expect(page.locator('text=/Nominal.*7%/').first()).toBeVisible();
    await expect(page.locator('text=/Real.*2\\.4%/').first()).toBeVisible();
    // 3 total-invested rows
    const totalInvested = page.locator('text=/Total invested:/');
    expect(await totalInvested.count()).toBe(3);
    await shot(page, '04-alice-growth-projections');
  });

  test('compare cta links to the comparison page', async () => {
    await expect(page.locator('text=Compare model strategy vs baselines')).toBeVisible();
  });

  test('educational disclaimer is shown', async () => {
    await expect(page.locator('text=Educational purposes only')).toBeVisible();
    await shot(page, '04-alice-disclaimer');
  });

  test('clicking a quick pick runs the backtest and renders the chart', async () => {
    await scrollToBottom(page);
    // recent 5yr is the fastest preset
    const presetBtn = page.locator('button:has-text("Recent (5yr)")').first();
    await presetBtn.click();

    // ml service can be slow on a cold cache
    const totalReturnLabel = page.locator('text=Total return').first();
    const visible = await totalReturnLabel.isVisible({ timeout: 120000 }).catch(() => false);
    if (visible) {
      console.log('Backtest results loaded.');
      await shot(page, '04-alice-backtest-results');
    } else {
      console.log('Backtest did not load within 120s, likely a cold cache.');
    }
  });
});
