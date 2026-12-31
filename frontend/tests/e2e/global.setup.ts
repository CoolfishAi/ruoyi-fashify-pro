import { mkdirSync } from 'node:fs';
import { test as setup, expect } from '@playwright/test';

const AUTH_FILE = 'tests/e2e/.auth/admin.json';

setup('authenticate as platform admin', async ({ page }) => {
  mkdirSync('tests/e2e/.auth', { recursive: true });
  await page.goto('/login');
  await page.getByPlaceholder('请输入用户名').fill('admin');
  await page.getByPlaceholder('请输入密码').fill('admin123');
  await page.getByRole('button', { name: /登\s*录/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText('用户总数')).toBeVisible();
  await page.context().storageState({ path: AUTH_FILE });
});
