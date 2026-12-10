import { expect, test } from '@playwright/test';

const TEST_STUDENT_ACCOUNT = 'ishant3010yadav@gmail.com';
const TEST_ACTIVE_RECRUITER = 'ishant3010y@gmail.com';
const TEST_TPO_ADMIN = 'ishant3010yadav+tpo@gmail.com';

test.describe('Local Auth & Recovery E2E (Next.js BFF -> AWS Auth/Cognito/SES)', () => {
  test('initiates EMAIL_OTP for approved ACTIVE recruiter and rejects invalid OTP on /login and /verify-otp', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByLabel('Email Address').fill(TEST_ACTIVE_RECRUITER);
    await page.getByRole('button', { name: 'Send Email OTP' }).click();

    await expect(
      page.getByRole('button', { name: 'Resend Login OTP' }),
    ).toBeVisible();
    await page.getByLabel('One-Time Password (OTP)').fill('000000');
    await page.getByRole('button', { name: 'Verify & Sign In' }).click();
    await expect(page.locator('main [role="alert"]')).toBeVisible();

    await page.goto(
      `/verify-otp?email=${encodeURIComponent(TEST_ACTIVE_RECRUITER)}`,
    );
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue(
      TEST_ACTIVE_RECRUITER,
    );

    // Submitting an invalid 6-digit OTP rejects cleanly without bypassing verification
    await page.getByLabel('Email Verification OTP').fill('000000');
    await page.getByRole('button', { name: 'Confirm Email' }).click();
    await expect(page.locator('main [role="alert"]')).toBeVisible();
  });

  test('handles student login OTP request cleanly according to current account status', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByLabel('Email Address').fill(TEST_STUDENT_ACCOUNT);
    await page.getByRole('button', { name: 'Send Email OTP' }).click();

    const resendBtn = page.getByRole('button', { name: 'Resend Login OTP' });
    const alert = page.locator('main [role="alert"]');
    await expect(resendBtn.or(alert)).toBeVisible();
    if (await resendBtn.isVisible()) {
      await page.getByLabel('One-Time Password (OTP)').fill('000000');
      await page.getByRole('button', { name: 'Verify & Sign In' }).click();
      await expect(alert).toBeVisible();
    } else {
      await expect(alert).toHaveText(/Account is disabled|Too many requests/i);
    }
  });

  test('initiates EMAIL_OTP challenge for bootstrapped TPO_ADMIN and rejects invalid login OTP', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByLabel('Email Address').fill(TEST_TPO_ADMIN);
    await page.getByRole('button', { name: 'Send Email OTP' }).click();

    await expect(
      page.getByRole('button', { name: 'Resend Login OTP' }),
    ).toBeVisible();
    await page.getByLabel('One-Time Password (OTP)').fill('000000');
    await page.getByRole('button', { name: 'Verify & Sign In' }).click();
    await expect(page.locator('main [role="alert"]')).toBeVisible();
  });

  test('blocks TPO_ADMIN self-signup on /register and offers recovery on 409 duplicate email', async ({
    page,
  }) => {
    await page.goto('/register');
    const roleSelect = page.getByLabel('Role');
    const options = await roleSelect.locator('option').allInnerTexts();
    expect(options.join(',')).not.toContain('TPO_ADMIN');

    await page.getByLabel('Email').fill(TEST_STUDENT_ACCOUNT);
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
