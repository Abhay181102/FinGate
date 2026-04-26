import { test, expect } from '@playwright/test';
import { ALICE, CAROL, login, shot } from './helpers.js';

test.describe('Profile Page - Alice (Aggressive)', () => {
  test.describe.configure({ mode: 'serial' });
  let page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await login(page, ALICE);
    await page.goto('/profile');
    // h1 is the user's display name
    await page.waitForSelector('h1:has-text("Alice")', { timeout: 20000 });
  });
  test.afterAll(async () => { await page.close(); });

  test('hero card with name, badge and edit button', async () => {
    await expect(page.locator('h1:has-text("Alice")')).toBeVisible();
    // risk badge
    await expect(page.locator('text=Aggressive investor')).toBeVisible();
    // edit button
    await expect(page.locator('button:has-text("Edit profile")')).toBeVisible();
    // email below the name
    await expect(page.locator('text=alice@demo.com')).toBeVisible();
    await shot(page, '07-profile-hero');
  });

  test('score ring shows /100', async () => {
    await expect(page.locator('text=/\\/ 100/')).toBeVisible();
    await expect(page.locator('svg circle').first()).toBeVisible();
    await shot(page, '07-alice-score-ring');
  });

  test('top kpi tiles', async () => {
    // these labels appear in two places, use first to avoid strict mode errors
    await expect(page.locator('text=Monthly Income').first()).toBeVisible();
    await expect(page.locator('text=Fixed Expenses').first()).toBeVisible();
    await expect(page.locator('text=Existing Savings').first()).toBeVisible();
    await expect(page.locator('text=Existing Debt').first()).toBeVisible();
    await shot(page, '07-alice-kpi-strip');
  });

  test('income and expenses section in read mode', async () => {
    await expect(page.getByRole('heading', { name: 'Income & Expenses' })).toBeVisible();
    await expect(page.locator('text=Age').first()).toBeVisible();
    await expect(page.locator('text=Monthly Income').first()).toBeVisible();
    await expect(page.locator('text=Fixed Monthly Expenses')).toBeVisible();
    await shot(page, '07-alice-income-section');
  });

  test('savings and debt section', async () => {
    await expect(page.locator('text=Savings & Debt')).toBeVisible();
    await expect(page.locator('text=Existing Savings').first()).toBeVisible();
    await expect(page.locator('text=Existing Debt').first()).toBeVisible();
    await expect(page.locator('text=/Repayment Period/')).toBeVisible();
    await expect(page.locator('text=/Interest Rate/')).toBeVisible();
    await shot(page, '07-alice-savings-debt-section');
  });

  test('risk and knowledge section with both bars', async () => {
    await expect(page.locator('text=Risk & Knowledge')).toBeVisible();
    await expect(page.locator('text=Investment Knowledge')).toBeVisible();
    await expect(page.locator('text=Risk Tolerance')).toBeVisible();
    // two /5 badges
    const scores = page.locator('text=/\\/5/');
    expect(await scores.count()).toBeGreaterThanOrEqual(2);
    await shot(page, '07-alice-risk-knowledge');
  });

  test('goals and horizon section', async () => {
    await expect(page.locator('text=Goals & Horizon')).toBeVisible();
    await expect(page.locator('text=Financial Goals')).toBeVisible();
    await expect(page.locator('text=/Time Horizon/')).toBeVisible();
    // blue goal badges
    const goalBadges = page.locator('span.bg-blue-50.text-blue-700');
    expect(await goalBadges.count()).toBeGreaterThanOrEqual(1);
    await shot(page, '07-alice-goals-section');
  });

  test('edit mode shows save and cancel and turns fields editable', async () => {
    await page.click('button:has-text("Edit profile")');
    await page.waitForTimeout(500);

    await expect(page.locator('button:has-text("Cancel")')).toBeVisible();
    await expect(page.locator('button:has-text("Save changes")')).toBeVisible();

    // editable number inputs
    const inputs = page.locator('input[type="number"]');
    expect(await inputs.count()).toBeGreaterThanOrEqual(4);

    // 2 sliders, knowledge and tolerance
    const sliders = page.locator('input[type="range"]');
    expect(await sliders.count()).toBe(2);

    // 4 goal toggle buttons
    const goalButtons = page.locator('button:has-text("Retirement"), button:has-text("House"), button:has-text("Emergency"), button:has-text("Wealth")');
    expect(await goalButtons.count()).toBeGreaterThanOrEqual(3);

    // notice about risk recalc
    await expect(page.locator('text=/changing key financial fields/i')).toBeVisible();

    await shot(page, '07-alice-edit-mode');
  });

  test('cancel takes us back to read mode', async () => {
    await page.click('button:has-text("Cancel")');
    await page.waitForTimeout(300);

    await expect(page.locator('button:has-text("Edit profile")')).toBeVisible();
    const inputs = page.locator('input[type="number"]');
    expect(await inputs.count()).toBe(0);
    await shot(page, '07-alice-edit-cancelled');
  });

  test('save changes shows the success toast', async () => {
    await page.click('button:has-text("Edit profile")');
    await page.waitForTimeout(500);

    // change age, first number input
    const ageInput = page.locator('input[type="number"]').first();
    await ageInput.clear();
    await ageInput.fill('23');

    await shot(page, '07-alice-edit-modified');

    await page.click('button:has-text("Save changes")');

    // toast appears
    await expect(page.locator('text=Profile updated successfully')).toBeVisible({ timeout: 30000 });
    await shot(page, '07-alice-profile-saved');
  });
});

test.describe('Profile Page - Carol (Conservative, pre-retiree)', () => {
  test('conservative badge + email show on her profile', async ({ page }) => {
    await login(page, CAROL);
    await page.goto('/profile');
    await page.waitForSelector('h1:has-text("Carol")', { timeout: 20000 });

    // blue conservative badge
    await expect(page.locator('span.bg-blue-50.text-blue-700:has-text("Conservative investor")').first()).toBeVisible();
    await expect(page.locator('text=carol@demo.com')).toBeVisible();

    // her debt is £0 but the field is still shown
    await expect(page.locator('text=Existing Debt').first()).toBeVisible();

    await shot(page, '07-carol-profile');
  });
});
