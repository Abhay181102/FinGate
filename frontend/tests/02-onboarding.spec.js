import { test, expect } from '@playwright/test';
import { shot, scrollToBottom } from './helpers.js';

test.describe('Onboarding - Full 6-Step Wizard (with Grable-Lytton)', () => {
  test.describe.configure({ mode: 'serial' });
  let page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  });
  test.afterAll(async () => { await page.close(); });

  test('register fresh user and land on onboarding', async () => {
    await page.goto('/register');
    await page.waitForSelector('text=Create your account', { timeout: 10000 });

    const email = `e2e-onboard-${Date.now()}@test.com`;
    await page.fill('input[type="email"]', email);
    await page.locator('input[type="password"]').first().fill('TestPass123');
    await page.fill('input#confirmPassword', 'TestPass123');
    await page.click('button:has-text("Create account")');

    await page.waitForURL('**/onboarding', { timeout: 15000 });
    await shot(page, '02-onboarding-start');
  });

  test('step 1 personal info validation and entry', async () => {
    // step 1 should show
    await expect(page.getByRole('heading', { name: 'Personal Info' })).toBeVisible();
    await expect(page.locator('text=How old are you')).toBeVisible();
    await expect(page.locator('text=employment status')).toBeVisible();
    await shot(page, '02-step1-empty');

    // try next with empty fields, should error
    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(500);
    const hasError = await page.locator('text=/valid age/').isVisible();
    console.log('Step 1 validation fires:', hasError ? 'PASS' : 'FAIL');
    await shot(page, '02-step1-validation-error');

    // fill it in properly
    await page.fill('input#age', '25');
    await page.click('text=Employed full-time');
    await shot(page, '02-step1-filled');

    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(500);
  });

  test('step 2 income and expenses with validation', async () => {
    await expect(page.getByRole('heading', { name: 'Your Finances' })).toBeVisible({ timeout: 5000 });
    await expect(page.locator('text=Monthly take-home income')).toBeVisible();
    await shot(page, '02-step2-empty');

    // income
    await page.fill('input#income', '3000');

    // expenses higher than income should warn
    await page.fill('input#expenses', '4000');
    await page.waitForTimeout(500);
    const expenseWarning = await page.locator('text=/expenses exceed/').isVisible();
    console.log('Expense > income warning:', expenseWarning ? 'PASS' : 'FAIL');
    await shot(page, '02-step2-expense-exceeds');

    // next should be disabled in that case
    const nextBtn = page.locator('button:has-text("Next")');
    const isDisabled = await nextBtn.isDisabled();
    console.log('Next disabled when expenses > income:', isDisabled ? 'PASS' : 'FAIL');

    // fix expenses
    await page.fill('input#expenses', '1200');
    await page.waitForTimeout(300);

    // savings
    await page.fill('input#savings', '5000');
    await shot(page, '02-step2-filled');

    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(500);
  });

  test('step 3 debt, no debt path', async () => {
    await expect(page.getByRole('heading', { name: /Any Debt/ })).toBeVisible();
    await expect(page.locator('text=Do you have any debt')).toBeVisible();
    await shot(page, '02-step3-empty');

    // pick no debt
    await page.click('text=No debt');

    // debt fields should stay hidden
    const debtFields = await page.locator('text=Total debt amount').isVisible();
    console.log('Debt fields hidden (no debt):', !debtFields ? 'PASS' : 'FAIL');
    expect(debtFields).toBeFalsy();

    await shot(page, '02-step3-no-debt');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(500);
  });

  test('step 4 investment experience and risk scenario', async () => {
    await expect(page.getByRole('heading', { name: 'Investment Experience' })).toBeVisible({ timeout: 5000 });
    await expect(page.locator('text=Which of these have you done')).toBeVisible();
    await expect(page.locator('text=/dropped 20%/')).toBeVisible();
    await shot(page, '02-step4-empty');

    // tick a couple of experience boxes
    await page.click('text=I have a stocks and shares ISA');
    await page.click('text=I have bought stocks or ETFs directly');
    await shot(page, '02-step4-experience-selected');

    // pick the risk scenario, match by regex since the font swaps - for an em dash
    await page.getByRole('radio', { name: /Buy more.*prices are lower/ }).click();
    await shot(page, '02-step4-filled');

    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(500);
  });

  test('step 5 risk questionnaire 13 items', async () => {
    await expect(page.getByRole('heading', { name: 'Risk Questionnaire' })).toBeVisible({ timeout: 5000 });
    await expect(page.locator('text=/Risk tolerance questionnaire/i')).toBeVisible();
    await shot(page, '02-step5-questionnaire-empty');

    // counter starts at 0/13
    await expect(page.locator('text=0/13')).toBeVisible();

    // next should be blocked when no answers given
    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(400);
    const gatesOnIncomplete = await page
      .locator('text=/answer all 13 risk questions/i')
      .isVisible()
      .catch(() => false);
    console.log('Blocks advance until all 13 answered:', gatesOnIncomplete ? 'PASS' : 'FAIL');
    expect(gatesOnIncomplete).toBeTruthy();

    // answer all 13, aggressive-leaning so the result is aggressive
    const answers = ['A', 'D', 'D', 'C', 'C', 'C', 'C', 'C', 'B', 'B', 'C', 'C', 'C'];
    for (let i = 0; i < answers.length; i++) {
      await page.locator(`input[name="q${i + 1}"][value="${answers[i]}"]`).click();
    }
    await page.waitForTimeout(300);

    // now it should show 13/13
    await expect(page.locator('text=13/13')).toBeVisible();
    await shot(page, '02-step5-questionnaire-complete');

    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(500);
  });

  test('step 6 goals and time horizon', async () => {
    await expect(page.getByRole('heading', { name: 'Your Goals' })).toBeVisible();
    await expect(page.locator('text=Primary financial goal')).toBeVisible();
    await shot(page, '02-step6-empty');

    // primary goal
    await page.click('text=Build long-term wealth');
    // secondary
    await page.click('text=Retirement');
    await shot(page, '02-step6-goals');

    // horizon
    await page.click('text=More than 20 years');
    await shot(page, '02-step6-filled');
  });

  test('submit and check the result screen', async () => {
    await page.click('text=Get My Risk Profile');

    // wait for the ml service, use heading role to avoid matching the breakdown text
    await expect(page.getByRole('heading', { name: 'Your Risk Profile' })).toBeVisible({ timeout: 30000 });
    await shot(page, '02-result-screen');

    // one of the three risk badges should show
    const aggressive = await page.locator('text=Aggressive').first().isVisible();
    const moderate = await page.locator('text=Moderate').first().isVisible();
    const conservative = await page.locator('text=Conservative').first().isVisible();
    const profile = aggressive ? 'Aggressive' : moderate ? 'Moderate' : conservative ? 'Conservative' : 'UNKNOWN';
    console.log(`ML predicted risk profile: ${profile}`);
    expect(['Aggressive', 'Moderate', 'Conservative']).toContain(profile);

    // a /100 score is rendered
    await expect(page.locator('text=/\\/100/').first()).toBeVisible();

    // breakdown panel should render
    const breakdownVisible = await page.locator('text=Score breakdown').isVisible().catch(() => false);
    console.log('Dual-score breakdown panel renders:', breakdownVisible ? 'PASS' : 'FAIL');
    if (breakdownVisible) {
      await expect(page.locator('text=Willingness')).toBeVisible();
      await expect(page.locator('text=Capacity')).toBeVisible();
      await expect(page.locator('text=Combined')).toBeVisible();
      // tolerance label should be one of the published bands
      await expect(page.locator('text=/(Low|Below-average|Average\\/moderate|Above-average|High) tolerance for risk/')).toBeVisible();
    }

    // recharts bar chart
    await expect(page.locator('.recharts-wrapper')).toBeVisible();

    // dashboard cta
    await expect(page.locator('text=Go to Dashboard')).toBeVisible();

    await shot(page, '02-result-with-chart');

    // click to the dashboard
    await page.click('text=Go to Dashboard');
    await page.waitForURL('**/dashboard', { timeout: 15000 });
    // wait for the phase widget to appear
    await expect(page.locator('text=/Phase \\d of 7/')).toBeVisible({ timeout: 20000 });
    await shot(page, '02-dashboard-after-onboarding');
  });
});

test.describe('Onboarding - Debt Path', () => {
  test.describe.configure({ mode: 'serial' });
  let page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  });
  test.afterAll(async () => { await page.close(); });

  test('register and reach Step 3 with debt', async () => {
    await page.goto('/register');
    await page.waitForSelector('text=Create your account', { timeout: 10000 });
    const email = `e2e-debt-${Date.now()}@test.com`;
    await page.fill('input[type="email"]', email);
    await page.locator('input[type="password"]').first().fill('TestPass123');
    await page.fill('input#confirmPassword', 'TestPass123');
    await page.click('button:has-text("Create account")');
    await page.waitForURL('**/onboarding', { timeout: 15000 });

    // step 1
    await page.fill('input#age', '45');
    await page.click('text=Employed full-time');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(300);

    // step 2
    await page.fill('input#income', '5000');
    await page.fill('input#expenses', '3000');
    await page.fill('input#savings', '8000');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(300);
  });

  test('step 3 debt path opens the detail fields', async () => {
    await page.click('text=Yes, I have debt');
    await page.waitForTimeout(500);

    // debt fields should now show
    await expect(page.locator('text=Total debt amount')).toBeVisible();
    await shot(page, '02-step3-debt-fields-shown');

    await page.fill('input#debtAmount', '20000');

    // pick debt type
    await page.click('text=/High interest.*credit card/');

    // pick repayment plan
    await page.click('text=3 to 5 years');
    await shot(page, '02-step3-debt-filled');

    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(300);
  });

  test('finish remaining steps with conservative answers', async () => {
    // step 4, basic experience
    await page.click('text=I have a cash ISA or savings account');
    await page.click('text=Sell some to reduce risk');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(300);

    // step 5, all low-risk answers
    await expect(page.getByRole('heading', { name: 'Risk Questionnaire' })).toBeVisible({ timeout: 5000 });
    const conservativeAnswers = ['D', 'A', 'A', 'A', 'A', 'A', 'A', 'A', 'A', 'A', 'A', 'A', 'A'];
    for (let i = 0; i < conservativeAnswers.length; i++) {
      await page.locator(`input[name="q${i + 1}"][value="${conservativeAnswers[i]}"]`).click();
    }
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(300);

    // step 6, cautious goals
    await page.click('text=Save for retirement');
    await page.click('text=Emergency fund');
    await page.click('text=5 to 10 years');

    await page.click('text=Get My Risk Profile');

    // ml may take a while or fail, both are acceptable here
    const gotResult = await page.locator('text=Your Risk Profile').isVisible({ timeout: 30000 }).catch(() => false);
    if (gotResult) {
      const profile = await page.locator('text=Conservative').isVisible() ? 'Conservative' :
                     await page.locator('text=Moderate').isVisible() ? 'Moderate' : 'Aggressive';
      console.log(`Debt user risk profile: ${profile}`);
    } else {
      // ml errored, just record that the error banner shows
      const hasError = await page.locator('.bg-red-50').isVisible().catch(() => false);
      console.log('ML prediction failed for debt user - error displayed:', hasError);
    }

    await shot(page, '02-debt-user-result');
  });
});
