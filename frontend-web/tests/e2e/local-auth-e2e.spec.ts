import { expect, test } from '@playwright/test';

const TEST_CONFIRMED_STUDENT = 'ishant3010yadav@gmail.com';
const TEST_PENDING_RECRUITER = 'ishant3010y@gmail.com';
const TEST_TPO_ADMIN = 'ishant3010yadav+tpo@gmail.com';

test.describe('Local Auth & Recovery E2E (Next.js BFF -> AWS Auth/Cognito/SES)', () => {
  test('enforces recruiter TPO approval on /login and rejects invalid OTP on /verify-otp', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByLabel('Email Address').fill(TEST_PENDING_RECRUITER);
    await page.getByRole('button', { name: 'Send Email OTP' }).click();

    const alert = page.locator('main [role="alert"]');
    await expect(alert).toBeVisible();
    await expect(alert).toHaveText(
      /Account is pending TPO approval|Please confirm your email verification code first|Too many requests/i,
    );

    await page.goto(
      `/verify-otp?email=${encodeURIComponent(TEST_PENDING_RECRUITER)}`,
    );
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue(
      TEST_PENDING_RECRUITER,
    );

    // Submitting an invalid 6-digit OTP rejects cleanly without bypassing verification
    await page.getByLabel('Email Verification OTP').fill('000000');
    await page.getByRole('button', { name: 'Confirm Email' }).click();
    await expect(page.locator('main [role="alert"]')).toBeVisible();
  });

  test('initiates EMAIL_OTP challenge for confirmed ACTIVE student and rejects invalid login OTP', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByLabel('Email Address').fill(TEST_CONFIRMED_STUDENT);
    await page.getByRole('button', { name: 'Send Email OTP' }).click();

    await expect(
      page.getByRole('button', { name: 'Resend Login OTP' }),
    ).toBeVisible();
    await page.getByLabel('One-Time Password (OTP)').fill('000000');
    await page.getByRole('button', { name: 'Verify & Sign In' }).click();
    await expect(page.locator('main [role="alert"]')).toBeVisible();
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

    await page.getByLabel('Email').fill(TEST_CONFIRMED_STUDENT);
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
