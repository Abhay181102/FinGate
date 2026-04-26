import { test, expect } from '@playwright/test';
import { ALICE, CAROL, login, shot, scrollToBottom } from './helpers.js';

test.describe('Savings Page - Alice', () => {
  test.describe.configure({ mode: 'serial' });
  let page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await login(page, ALICE);
    await page.goto('/savings');
    await page.waitForSelector('text=Savings & Emergency Fund', { timeout: 15000 });
  });
  test.afterAll(async () => { await page.close(); });

  test('page header and Update Savings button', async () => {
    await expect(page.locator('text=Savings & Emergency Fund')).toBeVisible();
    await expect(page.locator('text=Track your emergency fund progress')).toBeVisible();
    await expect(page.locator('button:has-text("Update Savings")')).toBeVisible();
    await shot(page, '06-savings-header');
  });

  test('top tiles, current target monthly status', async () => {
    await expect(page.locator('text=Current Savings')).toBeVisible();
    await expect(page.locator('text=Target').first()).toBeVisible();
    await expect(page.locator('text=Monthly Contribution')).toBeVisible();
    await expect(page.locator('text=Status').first()).toBeVisible();

    // status badge
    const statusBadge = page.locator('text=/Building|Healthy|Complete/').first();
    await expect(statusBadge).toBeVisible();
    const status = await statusBadge.textContent();
    console.log('Savings status:', status);

    // months to target text
    const monthsText = page.locator('text=/months to target|Keep contributing/');
    await expect(monthsText).toBeVisible();

    await shot(page, '06-savings-overview-cards');
  });

  test('progress bar for the emergency fund', async () => {
    await expect(page.getByRole('heading', { name: 'Emergency Fund Progress' })).toBeVisible();

    // percent text
    await expect(page.locator('text=/\\d+\\.\\d+%/')).toBeVisible();

    // bar div
    const progressBar = page.locator('.bg-gray-200.rounded-full.h-4');
    await expect(progressBar).toBeVisible();

    await shot(page, '06-savings-progress-bar');
  });

  test('growth chart or empty state', async () => {
    const hasChart = await page.locator('text=Savings Growth').isVisible().catch(() => false);
    const hasEmpty = await page.locator('text=No savings history yet').isVisible().catch(() => false);

    if (hasChart) {
      // recharts line chart
      await expect(page.locator('.recharts-wrapper')).toBeVisible();
      console.log('Savings chart: PASS');
    } else if (hasEmpty) {
      await expect(page.locator('text=Update your savings to start tracking')).toBeVisible();
      console.log('Savings chart: empty state shown (no history)');
    }
    expect(hasChart || hasEmpty).toBeTruthy();
    await shot(page, '06-savings-chart');
  });

  test('toggle the update form', async () => {
    // open form
    await page.click('button:has-text("Update Savings")');
    await page.waitForTimeout(500);

    await expect(page.locator('text=Update Total Savings')).toBeVisible();
    await expect(page.locator('text=Current total savings amount')).toBeVisible();
    await expect(page.locator('input#amount')).toBeVisible();
    await expect(page.locator('button:has-text("Save")')).toBeVisible();

    // £ prefix
    await expect(page.locator('text=£').first()).toBeVisible();

    await shot(page, '06-savings-update-form');

    // close form
    await page.click('button:has-text("Update Savings")');
    await page.waitForTimeout(300);
    const formVisible = await page.locator('text=Update Total Savings').isVisible();
    expect(formVisible).toBeFalsy();
  });

  test('submit a savings update', async () => {
    // open form
    await page.click('button:has-text("Update Savings")');
    await page.waitForTimeout(500);

    // type amount
    await page.fill('input#amount', '6000');
    await shot(page, '06-savings-update-filled');

    // save
    await page.click('button:has-text("Save")');

    // success toast
    await expect(page.locator('text=Savings updated successfully')).toBeVisible({ timeout: 10000 });
    await shot(page, '06-savings-update-success');
  });
});

test.describe('Savings Page - Carol', () => {
  test('savings page renders for carol too', async ({ page }) => {
    await login(page, CAROL);
    await page.goto('/savings');
    await page.waitForSelector('text=Savings & Emergency Fund', { timeout: 15000 });

    // page should still load even if she has no debt narrative
    await expect(page.locator('text=Current Savings')).toBeVisible();
    await expect(page.locator('text=Target').first()).toBeVisible();

    await shot(page, '06-carol-savings');
  });
});
