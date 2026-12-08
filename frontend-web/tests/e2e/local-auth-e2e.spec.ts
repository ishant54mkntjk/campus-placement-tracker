import { expect, test } from '@playwright/test';

const TEST_UNCONFIRMED_STUDENT = 'ishant3010yadav@gmail.com';

test.describe('Local Auth & Recovery E2E (Next.js BFF -> AWS Auth/Cognito/SES)', () => {
  test('recovers from 403 unverified error on /login, resends confirmation OTP, and rejects invalid OTP cleanly', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByLabel('Email Address').fill(TEST_UNCONFIRMED_STUDENT);
    await page.getByRole('button', { name: 'Send Email OTP' }).click();

    // 1. Regression check: backend returns 403 and UI displays clear recovery CTA
    await expect(
      page.getByText(/Please confirm your email verification code first/i),
    ).toBeVisible();
    const recoverBtn = page.getByRole('button', {
      name: 'Resend Verification Code & Verify Email',
    });
    await expect(recoverBtn).toBeVisible();

    // 2. Clicking recovery triggers /api/auth/resend-confirmation and routes to /verify-otp?email=...
    await recoverBtn.click();
    await expect(page).toHaveURL(/\/verify-otp\?email=ishant3010yadav/);
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue(
      TEST_UNCONFIRMED_STUDENT,
    );

    // 3. Submitting an invalid 6-digit OTP rejects cleanly without bypassing verification
    await page.getByLabel('Email Verification OTP').fill('000000');
    await page.getByRole('button', { name: 'Confirm Email' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
  });

  test('blocks TPO_ADMIN self-signup on /register and offers recovery on 409 duplicate email', async ({
    page,
  }) => {
    await page.goto('/register');
    const roleSelect = page.getByLabel('Role');
    const options = await roleSelect.locator('option').allInnerTexts();
    expect(options.join(',')).not.toContain('TPO_ADMIN');

    await page.getByLabel('Email').fill(TEST_UNCONFIRMED_STUDENT);
    await page.getByLabel('Full Name').fill('Ishant Student');
    await page.getByRole('button', { name: 'Register with Email OTP' }).click();

    await expect(
      page.getByText(/An account with this email already exists/i),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Resend Verification Code & Verify' }),
    ).toBeVisible();
  });
});
