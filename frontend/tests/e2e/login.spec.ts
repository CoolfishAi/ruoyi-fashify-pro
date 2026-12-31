import { expect, test } from '@playwright/test';

test('管理员登录并访问用户与角色管理页', async ({ page }) => {
  await page.goto('/login');

  await expect(page.getByText('RuoYi-Fastify-Pro 登录')).toBeVisible();
  await page.getByRole('button', { name: /登\s*录/ }).click();

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText('系统用户总数')).toBeVisible();

  await page.getByRole('button', { name: '用户管理' }).click();
  await expect(page).toHaveURL(/\/system\/user/);
  await expect(page.getByRole('cell', { name: 'admin', exact: true })).toBeVisible();

  await page.getByRole('menuitem', { name: '角色管理' }).click();
  await expect(page).toHaveURL(/\/system\/role/);
  await expect(page.getByText('超级管理员')).toBeVisible();
});
