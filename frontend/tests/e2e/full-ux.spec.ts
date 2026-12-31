import { expect, test } from '@playwright/test';

test.describe('Full UX: Command Palette, TagsView, File Space, Profile & Module Coverage', () => {
  test('Ctrl+K navigation, TagsView tabs, file upload/delete, profile, and remaining views render cleanly', async ({ page }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.url().includes('/admin-api/') && res.status() >= 400) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto('/dashboard');
    await expect(page.getByText('用户总数')).toBeVisible();

    // 1. Open Ctrl+K Command Palette and navigate to Post Management
    await page.keyboard.press('Control+k');
    const paletteInput = page.getByPlaceholder(/输入菜单名称或路径/);
    await expect(paletteInput).toBeVisible();
    await paletteInput.fill('岗位管理');
    await page.locator('.command-palette-dialog button', { hasText: '岗位管理' }).click();
    await expect(page).toHaveURL(/\/system\/post/);
    await expect(page.locator('main').getByText('总经理')).toBeVisible();

    // 2. Navigate via Ctrl+K (SPA) to Dept Management so TagsView accumulates 2 closeable tabs
    await page.keyboard.press('Control+k');
    await expect(paletteInput).toBeVisible();
    await paletteInput.fill('部门管理');
    await page.locator('.command-palette-dialog button', { hasText: '部门管理' }).click();
    await expect(page).toHaveURL(/\/system\/dept/);
    await expect(page.locator('main').getByText('研发中心')).toBeVisible();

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
    await expect(page.locator('main').getByText(fileName)).toBeVisible();

    const fileCard = page.locator('main div.border', { hasText: fileName }).first();
    await fileCard.getByRole('button', { name: '删除' }).click();
    await page.locator('.el-popconfirm').getByRole('button', { name: /确|OK|Yes/i }).click();
    await expect(page.getByText('删除成功')).toBeVisible();

    // 4. Profile page renders cleanly including 2FA security tab
    await page.goto('/user/profile');
    await expect(page.locator('main').getByText('基本资料')).toBeVisible();
    await expect(page.locator('main').getByText('修改密码')).toBeVisible();
    await expect(page.locator('main').getByText('双因素认证 (2FA)')).toBeVisible();
    await page.locator('main').getByText('双因素认证 (2FA)').click();
    await expect(page.locator('main').getByText('双因素认证 (TOTP 2FA)')).toBeVisible();

    // 5. Message Channel: channels, templates, live mock test-send, and log detail drawer
    await page.goto('/infra/message');
    await expect(page.locator('main').getByText('默认模拟通道')).toBeVisible();
    await page.locator('main').getByRole('tab', { name: '消息模板' }).click();
    await expect(page.locator('main').getByText('demo_welcome')).toBeVisible();
    const msgRecipient = `e2e-${Date.now().toString(36)}@example.com`;
    await page.locator('tr', { hasText: 'demo_welcome' }).getByRole('button', { name: '测试发送' }).click();
    const sendDialog = page.locator('.el-dialog', { hasText: '测试发送消息' });
    await expect(sendDialog).toBeVisible();
    await sendDialog.getByPlaceholder('邮箱 / 手机号 / Webhook 标识').fill(msgRecipient);
    await sendDialog.getByPlaceholder('请输入 username').fill('Tester');
    await sendDialog.getByPlaceholder('请输入 appName').fill('RuoYi');
    await sendDialog.getByRole('button', { name: '立即发送' }).click();
    await expect(page.getByText('消息已发送并写入日志')).toBeVisible();
    await expect(page.locator('main').getByText(msgRecipient)).toBeVisible();
    await page.locator('tr', { hasText: msgRecipient }).getByRole('button', { name: '查看' }).click();
    await expect(page.getByText('发送日志详情')).toBeVisible();
    await page.keyboard.press('Escape');

    // 6. Smoke-verify remaining admin & infra views against main-pane content
    const remainingRoutes: Array<{ path: string; expectText: string }> = [
      { path: '/system/menu', expectText: '/system/user' },
      { path: '/system/tenant', expectText: '默认租户' },
      { path: '/system/notice', expectText: '欢迎使用 RuoYi-Fastify-Pro' },
      { path: '/infra/config', expectText: 'sys.account.captchaEnabled' },
      { path: '/infra/log', expectText: '/admin-api/' },
    ];

    for (const item of remainingRoutes) {
      await page.goto(item.path);
      await expect(page.locator('main').getByText(item.expectText).first()).toBeVisible();
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });
});
