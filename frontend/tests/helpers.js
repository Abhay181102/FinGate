import path from 'path';

export const SHOTS_DIR = path.join('test-results', 'screenshots');

export const ALICE = { email: 'alice@demo.com', password: 'Password123', profile: 'Aggressive' };
export const BOB = { email: 'bob@demo.com', password: 'Password123', profile: 'Moderate' };
export const DAN = { email: 'dan@demo.com', password: 'Password123', profile: 'Moderate' };
export const CAROL = { email: 'carol@demo.com', password: 'Password123', profile: 'Conservative' };

// log in as a demo user and wait for the dashboard
export async function login(page, { email, password }) {
  await page.goto('/login');
  await page.waitForSelector('input[type="email"]', { timeout: 10000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL('**/dashboard', { timeout: 20000 });
  await page.waitForSelector('text=/Phase \\d of 7/', { timeout: 20000 });
}

// log out
export async function logout(page) {
  const logoutBtn = page.locator('button:has-text("Logout")');
  if (await logoutBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await logoutBtn.click();
    await page.waitForURL('**/login', { timeout: 10000 });
  } else {
    await page.goto('/login');
  }
}

// take a screenshot with the given name
export function shot(page, name) {
  return page.screenshot({
    path: path.join(SHOTS_DIR, `${name}.png`),
    fullPage: true,
  });
}

// scroll to the bottom of the page
export async function scrollToBottom(page) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(500);
}

// scroll back to the top
export async function scrollToTop(page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
}
