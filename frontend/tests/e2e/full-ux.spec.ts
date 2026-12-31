import { expect, test } from '@playwright/test';

test.describe('Full UX: Command Palette, TagsView, File Space, Profile & Module Coverage', () => {
  test('Ctrl+K navigation, TagsView tabs, file upload/delete, profile, and remaining views render without errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/dashboard');
    await expect(page.getByText('用户总数')).toBeVisible();

    // 1. Open Ctrl+K Command Palette and navigate to Post Management
    await page.keyboard.press('Control+k');
    const paletteInput = page.getByPlaceholder(/输入菜单名称或路径/);
    await expect(paletteInput).toBeVisible();
    await paletteInput.fill('岗位管理');
    await page.locator('.command-palette-dialog button', { hasText: '岗位管理' }).click();
    await expect(page).toHaveURL(/\/system\/post/);
    await expect(page.getByText('总经理')).toBeVisible();

    // 2. Navigate via Ctrl+K (SPA) to Dept Management so TagsView accumulates 2 closeable tabs
    await page.keyboard.press('Control+k');
    await expect(paletteInput).toBeVisible();
    await paletteInput.fill('部门管理');
    await page.locator('.command-palette-dialog button', { hasText: '部门管理' }).click();
    await expect(page).toHaveURL(/\/system\/dept/);
    await expect(page.getByText('研发中心')).toBeVisible();

    const closeIcons = page.locator('[aria-label="关闭标签"]');
    await expect(closeIcons).toHaveCount(2);
    await closeIcons.last().click();
    await expect(closeIcons).toHaveCount(1);

    // 3. File Space: upload a live file, confirm rendered, then delete it
    await page.goto('/infra/file');
    const fileInput = page.locator('input[type="file"]');
    const fileName = `e2e-upload-${Date.now().toString(36)}.txt`;
    await fileInput.setInputFiles({
      name: fileName,
      mimeType: 'text/plain',
      buffer: Buffer.from('Playwright file upload test content'),
    });
    await expect(page.getByText('上传成功')).toBeVisible();
    await expect(page.getByText(fileName)).toBeVisible();

    const fileCard = page.locator('div.border', { hasText: fileName }).first();
    await fileCard.getByRole('button', { name: '删除' }).click();
    await page.locator('.el-popconfirm').getByRole('button', { name: /确|OK|Yes/i }).click();
    await expect(page.getByText('删除成功')).toBeVisible();

    // 4. Profile page renders cleanly
    await page.goto('/user/profile');
    await expect(page.getByText('基本资料')).toBeVisible();
    await expect(page.getByText('修改密码')).toBeVisible();

    // 5. Smoke-verify remaining admin & infra views
    const remainingRoutes: Array<{ path: string; expectText: string }> = [
      { path: '/system/menu', expectText: '系统管理' },
      { path: '/system/tenant', expectText: '默认租户' },
      { path: '/system/notice', expectText: '欢迎使用 RuoYi-Fastify-Pro' },
      { path: '/infra/config', expectText: 'sys.account.captchaEnabled' },
      { path: '/infra/log', expectText: '操作日志' },
    ];

    for (const item of remainingRoutes) {
      await page.goto(item.path);
      await expect(page.getByText(item.expectText).first()).toBeVisible();
    }

    expect(pageErrors).toEqual([]);
  });
});
