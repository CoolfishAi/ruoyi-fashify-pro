import { expect, test } from '@playwright/test';

test('用户管理：新增并删除测试用户', async ({ page }) => {
  const testUsername = 'e2e_user_' + Date.now();

  await page.goto('/login');
  await page.getByRole('button', { name: /登\s*录/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.getByRole('button', { name: '用户管理' }).click();
  await expect(page).toHaveURL(/\/system\/user/);

  await page.getByRole('button', { name: '新增用户' }).click();
  const dialog = page.getByRole('dialog', { name: '新增用户' });
  await dialog.locator('input').nth(0).fill(testUsername);
  await dialog.locator('input').nth(1).fill('E2E测试员');
  await dialog.locator('input').nth(2).fill('123456');
  await dialog.getByRole('button', { name: '确定' }).click();

  await expect(page.getByRole('cell', { name: testUsername })).toBeVisible();

  const row = page.locator('tr', { hasText: testUsername });
  await row.getByRole('button', { name: '删除' }).click();
  await page.getByRole('button', { name: '确定' }).click();

  await expect(page.getByRole('cell', { name: testUsername })).toBeHidden();
});
