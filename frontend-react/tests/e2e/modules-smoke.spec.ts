import { expect, test } from '@playwright/test';

test.describe('Shell UX, Dynamic Modules & P3 Features', () => {
  test('dark mode toggle, TagsView, dict data drawer, job trigger, codegen, and monitor all work live', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByText('近 7 天审计与登录趋势')).toBeVisible();

    // Toggle dark mode and verify html.dark class
    await page.getByRole('button', { name: '切换暗色模式' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByRole('button', { name: '切换暗色模式' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    // Role management & data scope modal
    await page.goto('/system/role');
    await expect(page.getByText('超级管理员')).toBeVisible();
    await page.locator('tbody tr', { hasText: '普通用户' }).getByRole('button', { name: '数据权限' }).click();
    const scopeModal = page.locator('.ant-modal').filter({ hasText: '配置数据权限' });
    await expect(scopeModal).toBeVisible();
    await scopeModal.getByRole('button', { name: /取\s*消/ }).click();

    // Dict data drawer
    await page.goto('/system/dict');
    await page.locator('tbody tr', { hasText: 'sys_common_status' }).getByRole('button', { name: '字典数据' }).click();
    await expect(page.getByText('字典项管理')).toBeVisible();
    await page.keyboard.press('Escape');

    // Scheduled Job trigger
    await page.goto('/infra/job');
    await expect(page.getByText('心跳演示任务')).toBeVisible();
    await page.locator('tbody tr', { hasText: '心跳演示任务' }).getByRole('button', { name: '执行一次' }).click();
    await expect(page.getByText(/Heartbeat OK/)).toBeVisible();

    // Code Generator live table inspection
    await page.goto('/infra/codegen');
    await expect(page.getByText('PostgreSQL 数据表')).toBeVisible();
    await expect(page.getByText(/共 \d+ 个字段/)).toBeVisible();

    // Monitor health + server + redis
    await page.goto('/infra/monitor');
    await expect(page.getByText('全链路健康')).toBeVisible();
    await expect(page.getByText('Node.js 运行时与主机信息')).toBeVisible();
    await expect(page.getByText('Redis 缓存与会话状态')).toBeVisible();

    // Online sessions page
    await page.goto('/system/online');
    await expect(page.getByText(/当前活跃会话数/)).toBeVisible();
  });
});
