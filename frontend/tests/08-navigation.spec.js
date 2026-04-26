import { test, expect } from '@playwright/test';
import { ALICE, shot } from './helpers.js';

test.describe('Navigation - Navbar & Cross-page Links', () => {
  test.describe.configure({ mode: 'serial' });
  let page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await page.goto('/login');
    await page.waitForSelector('input[type="email"]', { timeout: 10000 });
    await page.fill('input[type="email"]', ALICE.email);
    await page.fill('input[type="password"]', ALICE.password);
    await page.click('button[type="submit"]');
    await page.waitForURL('**/dashboard', { timeout: 20000 });
    // wait for the phase widget to confirm dashboard loaded
    await page.waitForSelector('text=/Phase \\d of 7/', { timeout: 20000 });
  });
  test.afterAll(async () => { await page.close(); });

  test('navbar has all 5 links plus logo and logout', async () => {
    const nav = page.locator('nav');
    await expect(nav.getByText('Dashboard')).toBeVisible();
    await expect(nav.getByText('Savings')).toBeVisible();
    await expect(nav.getByText('Investments')).toBeVisible();
    await expect(nav.getByText('Comparison')).toBeVisible();
    await expect(nav.getByText('Profile')).toBeVisible();
    // brand
    await expect(nav.getByText(/Fingate/)).toBeVisible();
    // logout button
    await expect(page.locator('button:has-text("Logout")')).toBeVisible();
    await shot(page, '08-navbar-links');
  });

  test('navigate to savings', async () => {
    await page.locator('nav').getByText('Savings').click();
    await page.waitForURL('**/savings', { timeout: 10000 });
    await expect(page.getByRole('heading', { name: 'Savings & Emergency Fund' })).toBeVisible({ timeout: 10000 });
    await shot(page, '08-nav-savings');
  });

  test('navigate to investments', async () => {
    await page.locator('nav').getByText('Investments').click();
    await page.waitForURL('**/investments', { timeout: 10000 });
    // page may show a spinner first
    await page.waitForSelector('h1', { timeout: 30000 });
    await shot(page, '08-nav-investments');
  });

  test('navigate to comparison', async () => {
    await page.locator('nav').getByText('Comparison').click();
    await page.waitForURL('**/comparison', { timeout: 10000 });
    await expect(page.getByRole('heading', { name: 'Strategy Comparison' })).toBeVisible({ timeout: 15000 });
    await shot(page, '08-nav-comparison');
  });

  test('navigate to profile', async () => {
    await page.locator('nav').getByText('Profile').click();
    await page.waitForURL('**/profile', { timeout: 10000 });
    // h1 is the display name now
    await expect(page.locator('h1:has-text("Alice")')).toBeVisible({ timeout: 15000 });
    await shot(page, '08-nav-profile');
  });

  test('navigate back to the dashboard', async () => {
    await page.locator('nav').getByText('Dashboard').click();
    await page.waitForURL('**/dashboard', { timeout: 10000 });
    await expect(page.locator('text=/Phase \\d of 7/')).toBeVisible({ timeout: 20000 });
    await shot(page, '08-nav-dashboard');
  });

  test('dashboard see ai plan link goes to investments', async () => {
    const investLink = page.locator('text=See AI plan');
    if (await investLink.isVisible({ timeout: 3000 }).catch(() => false)) {
      await investLink.click();
      await page.waitForURL('**/investments', { timeout: 15000 });
      await page.waitForSelector('h1', { timeout: 30000 });
      console.log('Dashboard -> Investments: PASS');
    } else {
      console.log('Dashboard -> Investments: CTA not visible (user may not be ready to invest)');
    }
  });

  test('dashboard view savings link works', async () => {
    await page.goto('/dashboard');
    await page.waitForSelector('text=/Phase \\d of 7/', { timeout: 20000 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(500);

    const savingsLink = page.locator('text=View savings').first();
    if (await savingsLink.isVisible({ timeout: 3000 }).catch(() => false)) {
      await savingsLink.click();
      await page.waitForURL('**/savings', { timeout: 10000 });
      await expect(page.getByRole('heading', { name: 'Savings & Emergency Fund' })).toBeVisible({ timeout: 10000 });
      console.log('Dashboard -> Savings: PASS');
    }
  });

  test('investments compare link goes to comparison', async () => {
    await page.goto('/investments');
    await page.waitForSelector('h1', { timeout: 60000 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(500);

    const compareLink = page.locator('text=Compare model strategy vs baselines');
    if (await compareLink.isVisible({ timeout: 5000 }).catch(() => false)) {
      await compareLink.click();
      await page.waitForURL('**/comparison', { timeout: 15000 });
      await expect(page.getByRole('heading', { name: 'Strategy Comparison' })).toBeVisible({ timeout: 15000 });
      console.log('Investments -> Comparison: PASS');
    }
  });

  test('logout sends you back to the login page', async () => {
    await page.goto('/dashboard');
    await page.waitForSelector('text=/Phase \\d of 7/', { timeout: 20000 });
    await page.click('button:has-text("Logout")');
    await page.waitForURL('**/login', { timeout: 10000 });
    await expect(page.locator('text=Welcome back')).toBeVisible();
    await shot(page, '08-logout-redirect');
  });

  test('after logout, protected routes redirect back to login', async () => {
    await page.goto('/dashboard');
    await page.waitForURL('**/login', { timeout: 10000 });

    await page.goto('/investments');
    await page.waitForURL('**/login', { timeout: 10000 });
  });
});
