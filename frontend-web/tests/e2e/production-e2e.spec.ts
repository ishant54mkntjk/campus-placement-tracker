import { expect, test } from '@playwright/test';

const API_BASE =
  process.env.E2E_API_URL ??
  'https://e0puwosoda.execute-api.ap-south-1.amazonaws.com/dev';

test.describe('Production Live E2E Verification', () => {
  test('renders public landing, login, register, and verify-otp pages cleanly with zero console errors', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto('/');
    await expect(
      page.getByText(/Campus Placement Tracker/i).first(),
    ).toBeVisible();

    await page.goto('/register');
    const roleSelect = page.getByLabel('Role');
    await expect(roleSelect).toBeVisible();
    const options = await roleSelect.locator('option').allInnerTexts();
    expect(options.join(',')).not.toContain('TPO_ADMIN');

    await page.goto('/verify-otp');
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();

    await page.goto('/login');
    await expect(page.getByLabel('Email Address')).toBeVisible();

    expect(consoleErrors).toEqual([]);
  });

  test('redirects unauthenticated visitors away from protected role dashboards to /login', async ({
    page,
  }) => {
    for (const protectedPath of ['/student', '/recruiter', '/admin']) {
      await page.goto(protectedPath);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test('enforces backend & BFF authorization on protected APIs and rejects unverified login OTP', async ({
    request,
    page,
  }) => {
    // 1. Live AWS API Gateway health check
    const healthRes = await request.get(`${API_BASE}/v1/health`);
    expect(healthRes.status()).toBe(200);
    const healthJson = (await healthRes.json()) as { status: string };
    expect(healthJson.status).toBe('ok');

    // 2. Live API Gateway protected endpoints reject unauthenticated requests (401)
    for (const path of [
      '/v1/users',
      '/v1/drives',
      '/v1/audit',
      '/v1/uploads/me',
      '/v1/payments',
    ]) {
      const res = await request.get(`${API_BASE}${path}`);
      expect(res.status()).toBe(401);
    }

    // 3. Live Razorpay webhook rejects missing/invalid signature (401)
    const webhookRes = await request.post(`${API_BASE}/v1/payments/webhook`, {
      data: { event: 'payment.failed' },
    });
    expect(webhookRes.status()).toBe(401);

    for (const payEndpoint of [
      '/v1/payments/orders',
      '/v1/payments/verify',
      '/v1/payments/fail',
      '/v1/payments/pay_1/refund',
    ]) {
      const payRes = await request.post(`${API_BASE}${payEndpoint}`, {
        data: {},
      });
      expect(payRes.status()).toBe(401);
    }

    // 4. Live Next.js BFF proxy rejects unauthenticated requests (401)
    const bffRes = await request.get('/api/proxy/v1/drives');
    expect(bffRes.status()).toBe(401);

    const bffDeleteRes = await request.delete(
      '/api/proxy/v1/drives/drv_645fb7821c30',
    );
    expect(bffDeleteRes.status()).toBe(401);

    const apiDeleteRes = await request.delete(
      `${API_BASE}/v1/drives/drv_645fb7821c30`,
    );
    expect(apiDeleteRes.status()).toBe(401);

    // 5. Login form enforces unverified-user block + displays recovery CTA
    await page.goto('/login');
    await page
      .getByLabel('Email Address')
      .fill('nonexistent-or-unverified@example.com');
    await page.getByRole('button', { name: 'Send Email OTP' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
  });
});
