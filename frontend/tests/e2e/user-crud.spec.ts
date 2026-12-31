import { expect, test } from '@playwright/test';

test.describe('User Management CRUD & Dept Split-Pane', () => {
  test('creates, searches, edits, and soft-deletes a user cleanly', async ({ page }) => {
    const username = `e2e_${Date.now().toString(36)}`;
    await page.goto('/system/user');
    await expect(page.getByText('组织部门')).toBeVisible();

    await page.getByRole('button', { name: '新增用户' }).click();
    const dialog = page.locator('.el-dialog').filter({ hasText: '新增用户' });
    await dialog.locator('.el-form-item').filter({ hasText: '用户名' }).locator('input').fill(username);
    await dialog.locator('.el-form-item').filter({ hasText: '昵称' }).locator('input').fill('E2E测试用户');
    await dialog.locator('.el-form-item').filter({ hasText: '初始密码' }).locator('input').fill('Pass123456');
    await dialog.getByRole('button', { name: '保存' }).click();

    await expect(page.getByText('用户已创建')).toBeVisible();

    // Filter by username and verify row appears
    await page.getByPlaceholder('用户名').fill(username);
    await page.getByRole('button', { name: '查询' }).click();
    const row = page.locator('tr', { hasText: username });
    await expect(row).toBeVisible();

    // Edit nickname
    await row.getByRole('button', { name: '编辑' }).click();
    const editDialog = page.locator('.el-dialog').filter({ hasText: '编辑用户' });
    const nickInput = editDialog.locator('.el-form-item').filter({ hasText: '昵称' }).locator('input');
    await nickInput.fill('E2E已更新');
    await editDialog.getByRole('button', { name: '保存' }).click();
    await expect(page.getByText('用户已更新')).toBeVisible();
    await expect(page.locator('tr', { hasText: 'E2E已更新' })).toBeVisible();

    // Soft delete user
    await page.locator('tr', { hasText: username }).getByRole('button', { name: '删除' }).click();
    await page.locator('.el-popconfirm').getByRole('button', { name: /确|OK|Yes/i }).click();
    await expect(page.getByText('删除成功')).toBeVisible();
  });
});
