import { test, expect } from '@playwright/test';
import { ALICE, BOB, CAROL, shot } from './helpers.js';

test.describe('Authentication - Login Page', () => {
  test('renders login form with all elements', async ({ page }) => {
    await page.goto('/login');
    await page.waitForSelector('text=Welcome back', { timeout: 10000 });

    // logo
    await expect(page.locator('text=F').first()).toBeVisible();
    // headings
    await expect(page.locator('text=Welcome back')).toBeVisible();
    await expect(page.locator('text=Sign in to your Fingate account')).toBeVisible();
    // inputs
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    // submit button
    await expect(page.locator('button:has-text("Sign in")')).toBeVisible();
    // demo buttons, use email selector since some labels repeat
    await expect(page.locator('text=Demo accounts')).toBeVisible();
    await expect(page.locator('button:has-text("alice@demo.com")')).toBeVisible();
    await expect(page.locator('button:has-text("bob@demo.com")')).toBeVisible();
    await expect(page.locator('button:has-text("dan@demo.com")')).toBeVisible();
    await expect(page.locator('button:has-text("carol@demo.com")')).toBeVisible();
    // sign up link
    await expect(page.locator('text=Sign up')).toBeVisible();

    await shot(page, '01-login-page');
  });

  test('password visibility toggle works', async ({ page }) => {
    await page.goto('/login');
    await page.waitForSelector('input[type="password"]', { timeout: 10000 });

    await page.fill('input[type="password"]', 'TestPassword');
    // starts hidden
    await expect(page.locator('input#password')).toHaveAttribute('type', 'password');

    // click eye icon to show
    await page.click('button:has(svg)');
    await expect(page.locator('input#password')).toHaveAttribute('type', 'text');

    // click again to hide
    await page.click('button:has(svg)');
    await expect(page.locator('input#password')).toHaveAttribute('type', 'password');

    await shot(page, '01-password-toggle');
  });

  test('demo account buttons auto-fill credentials', async ({ page }) => {
    await page.goto('/login');
    await page.waitForSelector('button:has-text("alice@demo.com")', { timeout: 10000 });

    // alice
    await page.click('button:has-text("alice@demo.com")');
    await expect(page.locator('input[type="email"]')).toHaveValue('alice@demo.com');
    await expect(page.locator('input#password')).toHaveValue('Password123');

    // bob
    await page.click('button:has-text("bob@demo.com")');
    await expect(page.locator('input[type="email"]')).toHaveValue('bob@demo.com');

    // dan
    await page.click('button:has-text("dan@demo.com")');
    await expect(page.locator('input[type="email"]')).toHaveValue('dan@demo.com');

    // carol
    await page.click('button:has-text("carol@demo.com")');
    await expect(page.locator('input[type="email"]')).toHaveValue('carol@demo.com');

    await shot(page, '01-demo-autofill');
  });

  test('shows error on invalid credentials', async ({ page }) => {
    await page.goto('/login');
    await page.waitForSelector('input[type="email"]', { timeout: 10000 });

    await page.fill('input[type="email"]', 'wrong@email.com');
    await page.fill('input[type="password"]', 'wrongpassword');
    await page.click('button[type="submit"]');

    // wait for the error banner
    await expect(page.locator('.bg-red-50')).toBeVisible({ timeout: 10000 });
    await shot(page, '01-login-error');
  });

  test('successful login redirects to dashboard', async ({ page }) => {
    await page.goto('/login');
    await page.waitForSelector('input[type="email"]', { timeout: 10000 });

    await page.fill('input[type="email"]', ALICE.email);
    await page.fill('input[type="password"]', ALICE.password);
    await page.click('button[type="submit"]');

    await page.waitForURL('**/dashboard', { timeout: 20000 });
    // phase widget only shows on the dashboard hero
    await expect(page.locator('text=/Phase \\d of 7/')).toBeVisible({ timeout: 20000 });
    await shot(page, '01-login-success');
  });

  test('navigate to register page from login', async ({ page }) => {
    await page.goto('/login');
    await page.waitForSelector('text=Sign up', { timeout: 10000 });

    await page.click('text=Sign up');
    await page.waitForURL('**/register', { timeout: 10000 });
    await expect(page.locator('text=Create your account')).toBeVisible();
    await shot(page, '01-navigate-register');
  });
});

test.describe('Authentication - Register Page', () => {
  test('renders registration form with all elements', async ({ page }) => {
    await page.goto('/register');
    await page.waitForSelector('text=Create your account', { timeout: 10000 });

    await expect(page.locator('text=Create your account')).toBeVisible();
    await expect(page.locator('text=Start your AI-powered financial journey')).toBeVisible();
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
    await expect(page.locator('input#confirmPassword')).toBeVisible();
    await expect(page.locator('button:has-text("Create account")')).toBeVisible();
    await expect(page.locator('text=Sign in')).toBeVisible();

    await shot(page, '01-register-page');
  });

  test('shows error for password mismatch', async ({ page }) => {
    await page.goto('/register');
    await page.waitForSelector('text=Create your account', { timeout: 10000 });

    await page.fill('input[type="email"]', 'mismatch@test.com');
    await page.locator('input[type="password"]').first().fill('Password123');
    await page.fill('input#confirmPassword', 'DifferentPass');
    await page.click('button:has-text("Create account")');

    await expect(page.locator('text=Passwords do not match')).toBeVisible({ timeout: 5000 });
    await shot(page, '01-register-mismatch');
  });

  test('shows error for short password', async ({ page }) => {
    await page.goto('/register');
    await page.waitForSelector('text=Create your account', { timeout: 10000 });

    await page.fill('input[type="email"]', 'short@test.com');
    await page.locator('input[type="password"]').first().fill('abc');
    await page.fill('input#confirmPassword', 'abc');
    await page.click('button:has-text("Create account")');

    await expect(page.locator('text=at least 6 characters')).toBeVisible({ timeout: 5000 });
    await shot(page, '01-register-short-password');
  });

  test('successful registration redirects to onboarding', async ({ page }) => {
    await page.goto('/register');
    await page.waitForSelector('text=Create your account', { timeout: 10000 });

    const email = `e2e-auth-${Date.now()}@test.com`;
    await page.fill('input[type="email"]', email);
    await page.locator('input[type="password"]').first().fill('TestPass123');
    await page.fill('input#confirmPassword', 'TestPass123');
    await page.click('button:has-text("Create account")');

    await page.waitForURL('**/onboarding', { timeout: 15000 });
    await shot(page, '01-register-success');
  });

  test('navigate to login page from register', async ({ page }) => {
    await page.goto('/register');
    await page.waitForSelector('text=Sign in', { timeout: 10000 });

    await page.click('text=Sign in');
    await page.waitForURL('**/login', { timeout: 10000 });
    await expect(page.locator('text=Welcome back')).toBeVisible();
  });
});

test.describe('Authentication - Route Protection', () => {
  test('unauthenticated user redirected from dashboard to login', async ({ page }) => {
    await page.goto('/dashboard');
    await page.waitForURL('**/login', { timeout: 10000 });
  });

  test('unauthenticated user redirected from investments to login', async ({ page }) => {
    await page.goto('/investments');
    await page.waitForURL('**/login', { timeout: 10000 });
  });

  test('unauthenticated user redirected from savings to login', async ({ page }) => {
    await page.goto('/savings');
    await page.waitForURL('**/login', { timeout: 10000 });
  });

  test('unauthenticated user redirected from profile to login', async ({ page }) => {
    await page.goto('/profile');
    await page.waitForURL('**/login', { timeout: 10000 });
  });

  test('unauthenticated user redirected from comparison to login', async ({ page }) => {
    await page.goto('/comparison');
    await page.waitForURL('**/login', { timeout: 10000 });
  });
});
