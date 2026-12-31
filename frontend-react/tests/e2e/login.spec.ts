import { expect, test } from '@playwright/test';

test.describe('Authentication & Redirect Guard', () => {
  test('unauthenticated visit redirects to login with redirect query and restores deep link after login', async ({ page }) => {
    await page.goto('/infra/monitor');
    await expect(page).toHaveURL(/\/login\?redirect=(%2F|\/)infra(%2F|\/)monitor/);

    // Verify form validation blocks empty submit
    await page.getByRole('button', { name: /登\s*录/ }).click();
    await expect(page.getByText('请输入用户名')).toBeVisible();

    await page.getByPlaceholder('请输入用户名').fill('admin');
    await page.getByPlaceholder('请输入密码').fill('admin123');
    await page.getByRole('button', { name: /登\s*录/ }).click();

    await expect(page).toHaveURL(/\/infra\/monitor/);
    await expect(page.getByText('全链路健康')).toBeVisible();
  });
});
