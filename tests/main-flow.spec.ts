import { test, expect, Route, Page } from '@playwright/test';
import { LoanPage } from '../src/pages/loan-page';
import { LoanDetailPage } from '../src/pages/loan-detail-page';

let loanPage: LoanPage;

test.beforeEach(async ({ page }) => {
  loanPage = new LoanPage(page);
  await loanPage.openLoanPage();
});

async function mockLoanCalc(page: Page, status: number, body?: object | string) {
  await page.route('**/api/loan-calc?amount=*&period=*', async (route: Route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        status,
        contentType: 'application/json',
        body: body ? JSON.stringify(body) : '',
      });
    } else {
      await route.continue();
    }
  });
}

async function fillAndApply(expectSuccess: boolean, amount = '1000', period = '24') {
  await loanPage.amountInput.fill(amount);
  await loanPage.periodSelect.selectOption(period);
  if (expectSuccess) {
    await loanPage.monthlyAmountText.waitFor({ state: 'visible', timeout: 5000 });
  }
  await loanPage.applyButton.click();
}

function calculateMonthlyPayment(amount: number, period: number, annualPercent: number): number {
  const monthlyRate = annualPercent / 12 / 100;
  const payment =
    (amount * (monthlyRate * Math.pow(1 + monthlyRate, period))) /
    (Math.pow(1 + monthlyRate, period) - 1);
  return Math.round(payment * 100) / 100;
}

test('main flow', async ({ page }) => {
  await page.getByTestId('id-small-loan-calculator-field-apply').click();
  await page.getByTestId('login-popup-username-input').click();
  await page.getByTestId('login-popup-username-input').fill('usern');
  await page.getByTestId('login-popup-username-input').press('Tab');
  await page.getByTestId('login-popup-password-input').fill('pwd');
  await page.getByTestId('login-popup-continue-button').click();
  await page.getByTestId('final-page-continue-button').click();
  await page.getByTestId('final-page-success-ok-button').click();
});

test('redirect flow', async ({ page }) => {
  await page.getByTestId('id-image-element-button-image-1').click();
  await expect(page.getByTestId('id-small-loan-calculator-field-apply')).toBeInViewport();
  await page.getByTestId('id-image-element-button-image-2').click();
  await expect(page.getByTestId('id-small-loan-calculator-field-apply')).toBeInViewport();
});

test('400 error message', async ({ page }) => {
  await mockLoanCalc(page, 400);
  await page.goto(loanPage.url);
  const responsePromise = page.waitForResponse('**/api/loan-calc?amount=*&period=*');
  await fillAndApply(false);
  const response = await responsePromise;
  expect.soft(response.status()).toBe(400);
  const errorElement = await loanPage.errorElement;
  await expect.soft(errorElement).toBeVisible();
  await expect.soft(errorElement).toHaveText('Oops, something went wrong');
});

test('Response code 500 and no response body', async ({ page }) => {
  await mockLoanCalc(page, 500, '');
  await page.goto(loanPage.url);
  const responsePromise = page.waitForResponse('**/api/loan-calc?amount=*&period=*');
  await fillAndApply(false);
  const response = await responsePromise;
  expect.soft(response.status()).toBe(500);
  const errorElement = await loanPage.errorElement;
  await expect.soft(errorElement).toBeVisible();
  await expect.soft(errorElement).toHaveText('Oops, something went wrong');
});

test('Response code 200 and no response body', async ({ page }) => {
  await mockLoanCalc(page, 200, '');
  await page.goto(loanPage.url);
  const responsePromise = page.waitForResponse('**/api/loan-calc?amount=*&period=*');
  await fillAndApply(true);
  const response = await responsePromise;
  expect.soft(response.status()).toBe(200);
  await loanPage.login();
  const loanResultPage = new LoanDetailPage(page);
  const loanMonthlyPaymentText = await loanResultPage.finalMonthlyPayment.textContent();
  expect.soft(loanMonthlyPaymentText).not.toMatch(/\d+/);
});

test('Response code 200 but response body has wrong key', async ({ page }) => {
  await mockLoanCalc(page, 200, { wrongKey: 123.45 });
  await page.goto(loanPage.url);
  const responsePromise = page.waitForResponse('**/api/loan-calc?amount=*&period=*');
  await fillAndApply(true);
  const response = await responsePromise;
  expect.soft(response.status()).toBe(200);
  await loanPage.login();
  const loanResultPage = new LoanDetailPage(page);
  const loanMonthlyPaymentText = await loanResultPage.finalMonthlyPayment.textContent();
  expect.soft(loanMonthlyPaymentText).not.toMatch(/\d+/);
});

test('Get loan apply for 1000 euro for 24 months', async ({ page }) => {
  await page.route('**/api/loan-calc?amount=*&period=*', async (route: Route) => {
    const request = route.request();
    if (route.request().method() === 'GET') {
      const percent = 12;
      const url = new URL(request.url());
      const amount = url.searchParams.get('amount');
      const period = url.searchParams.get('period');
      const monthlyPayment = calculateMonthlyPayment(Number(amount), Number(period), percent);
      console.log(monthlyPayment);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          paymentAmountMonthly: monthlyPayment,
        }),
      });
    } else {
      await route.continue();
    }
  });
  await page.goto(loanPage.url);
  const responsePromise = page.waitForResponse('**/api/loan-calc?amount=*&period=*');
  await fillAndApply(true);
  const response = await responsePromise;
  expect.soft(response.status()).toBe(200);
  await loanPage.login();
  const loanResultPage = new LoanDetailPage(page);
  const loanMonthlyPaymentText = await loanResultPage.finalMonthlyPayment.textContent();
  expect.soft(loanMonthlyPaymentText).toBe('47.07 €');
});
