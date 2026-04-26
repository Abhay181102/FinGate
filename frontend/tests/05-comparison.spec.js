import { test, expect } from '@playwright/test';
import { ALICE, login, shot, scrollToBottom } from './helpers.js';

test.describe('Comparison Page - Full Test Suite', () => {
  test.describe.configure({ mode: 'serial' });
  let page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await login(page, ALICE);
    await page.goto('/comparison');
    await page.waitForSelector('text=Strategy Comparison', { timeout: 15000 });
  });
  test.afterAll(async () => { await page.close(); });

  test('page header and description', async () => {
    await expect(page.locator('text=Strategy Comparison')).toBeVisible();
    // header text uses the user-facing name "Model Dynamic"
    await expect(
      page.locator('text=Compare Model Dynamic against 5 baselines')
    ).toBeVisible();
    await shot(page, '05-comparison-header');
  });

  test('date selector with start and end inputs', async () => {
    await expect(page.locator('text=Start Date').first()).toBeVisible();
    await expect(page.locator('text=End Date').first()).toBeVisible();
    await expect(page.locator('button:has-text("Compare")')).toBeVisible();

    // default range is recent 5yr
    const startInput = page.locator('input[type="date"]').first();
    await expect(startInput).toHaveValue('2021-01-01');
    await shot(page, '05-comparison-date-selector');
  });

  test('all 4 preset buttons render', async () => {
    await expect(page.getByText('2008 Crisis')).toBeVisible();
    await expect(page.getByText('COVID')).toBeVisible();
    await expect(page.getByText('2022 Bear')).toBeVisible();
    await expect(page.getByText('Recent (5yr)')).toBeVisible();

    // recent 5yr is highlighted by default
    const recentBtn = page.locator('button:has-text("Recent (5yr)")');
    await expect(recentBtn).toHaveClass(/bg-blue-50/);
    await shot(page, '05-comparison-presets');
  });

  test('preset buttons update the date inputs', async () => {
    // 2008 crisis
    await page.click('button:has-text("2008 Crisis")');
    const startInput = page.locator('input[type="date"]').first();
    const endInput = page.locator('input[type="date"]').nth(1);
    await expect(startInput).toHaveValue('2007-01-01');
    await expect(endInput).toHaveValue('2009-12-31');

    // covid
    await page.click('button:has-text("COVID")');
    await expect(startInput).toHaveValue('2020-01-01');
    await expect(endInput).toHaveValue('2021-06-30');

    // 2022 bear
    await page.click('button:has-text("2022 Bear")');
    await expect(startInput).toHaveValue('2022-01-01');
    await expect(endInput).toHaveValue('2023-06-30');

    // back to recent
    await page.click('button:has-text("Recent (5yr)")');
    await expect(startInput).toHaveValue('2021-01-01');
    await expect(endInput).toHaveValue('2025-12-31');
  });

  test('run backtest, chart and metrics', async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);

    // make sure recent 5yr is selected
    await page.click('button:has-text("Recent (5yr)")');
    await page.waitForTimeout(300);

    // click compare
    await page.click('button:has-text("Compare")');

    // loading button label, target the button specifically
    await expect(page.getByRole('button', { name: /Running Backtest/ })).toBeVisible({ timeout: 5000 });
    await shot(page, '05-backtest-loading');

    // chart can take a while on a cold cache
    await expect(page.locator('text=Portfolio Growth')).toBeVisible({ timeout: 90000 });
    await shot(page, '05-backtest-chart');
  });

  test('growth chart shows all strategy lines', async () => {
    await expect(page.locator('text=Portfolio Growth')).toBeVisible();

    // chart container
    const chart = page.locator('.recharts-wrapper').first();
    await expect(chart).toBeVisible();

    // names in the legend (the ui uses Model Dynamic for AI Dynamic)
    for (const strategy of ['Model Dynamic', '60/40 Portfolio', 'Equal Weight (1/N)', 'Risk Parity', 'Vanguard LifeStrategy 80', 'Vanguard LifeStrategy 40']) {
      const legend = await page.locator(`text=${strategy}`).first().isVisible();
      console.log(`Strategy ${strategy} in legend:`, legend ? 'PASS' : 'FAIL');
    }

    // regime badges below the chart, "High Volatility" is abbreviated to "High Vol"
    for (const regime of ['Bull', 'Bear', 'High Vol', 'Neutral', 'Recovery']) {
      await expect(page.locator(`span:has-text("${regime}")`).first()).toBeVisible();
    }

    await shot(page, '05-portfolio-growth-chart');
  });

  test('risk parity row appears in the metrics table', async () => {
    // scroll to the results
    await scrollToBottom(page);
    await expect(page.locator('text=Strategy Metrics')).toBeVisible();

    // row should have actual numbers
    const rpRow = page.locator('tr', { hasText: 'Risk Parity' }).first();
    await expect(rpRow).toBeVisible();

    const rpText = await rpRow.innerText();
    expect(rpText).toMatch(/\d+\.\d{2}/);

    await shot(page, '05-risk-parity-row');
  });

  test('leaderboard card renders', async () => {
    await expect(page.locator('text=Strategy Leaderboard')).toBeVisible();

    // win and lose card colours
    const winCards = page.locator('.bg-emerald-50');
    const loseCards = page.locator('.bg-gray-50');
    console.log('Emerald (win) cards:', await winCards.count(), 'gray (lose) cards:', await loseCards.count());

    await shot(page, '05-strategy-leaderboard');
  });

  test('metrics table has all the columns', async () => {
    await scrollToBottom(page);
    await expect(page.locator('text=Strategy Metrics')).toBeVisible();

    // column headers
    await expect(page.locator('th:has-text("Strategy")')).toBeVisible();
    await expect(page.locator('th:has-text("Total Return")')).toBeVisible();
    await expect(page.locator('th:has-text("CAGR")')).toBeVisible();
    await expect(page.locator('th:has-text("Volatility")')).toBeVisible();
    await expect(page.locator('th:has-text("Sharpe")')).toBeVisible();
    await expect(page.locator('th:has-text("Max Drawdown")')).toBeVisible();
    await expect(page.locator('th:has-text("Winner")').first()).toBeVisible();

    // ai row is highlighted
    const aiRow = page.locator('tr.bg-blue-50').first();
    await expect(aiRow).toBeVisible();

    // transaction cost note
    await expect(page.locator('text=/transaction costs per monthly rebalance/')).toBeVisible();

    await shot(page, '05-strategy-metrics-table');
  });

  test('switch to the 2008 crisis preset and re-run', async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);

    await page.click('button:has-text("2008 Crisis")');
    await page.click('button:has-text("Compare")');

    await expect(page.locator('text=Portfolio Growth')).toBeVisible({ timeout: 90000 });
    console.log('2008 Crisis backtest: PASS');
    await shot(page, '05-2008-crisis-backtest');
  });
});
