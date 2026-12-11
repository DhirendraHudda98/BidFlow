const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

async function loginViaUI(page, email, password) {
  await page.goto('/login');
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.includes('/login'));
}

async function spaNavigate(page, path) {
  await page.evaluate((p) => {
    window.history.pushState({}, '', p);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

test.describe('BidFlow E2E & Accessibility', () => {
  test('buyer reports listing -> moderator hides it -> audit log records it', async ({ page }) => {
    // 1. Buyer logs in & opens a live auction from #live-auctions
    await loginViaUI(page, 'buyer1.demo@bidflow.local', 'UserDemo123!');
    await spaNavigate(page, '/');
    const firstAuctionLink = page.locator('#live-auctions a[href^="/auctions/"]').first();
    await expect(firstAuctionLink).toBeVisible();
    await firstAuctionLink.click();

    // 2. Submit report via ReportDialog
    await page.getByRole('button', { name: /report/i }).click();
    await page.fill('#report-desc', 'Playwright E2E test report');
    await page.getByRole('button', { name: /submit report/i }).click();
    await expect(page.getByText(/report submitted/i)).toBeVisible();

    // 3. Moderator logs in & opens /admin/reports
    await loginViaUI(page, 'mod1.demo@bidflow.local', 'ModDemo123!');
    await spaNavigate(page, '/admin/reports');
    await expect(page.getByRole('heading', { name: /reports queue/i })).toBeVisible();
    await page.getByRole('link', { name: /review/i }).first().click();

    // Resolve with hide_listing
    await page.fill('input[placeholder*="Resolution reason"]', 'E2E confirmed misleading');
    await page.getByRole('button', { name: /hide listing/i }).click();
    await expect(page.getByText('Resolved: hide_listing')).toBeVisible();

    // 4. Admin verifies audit log
    await loginViaUI(page, 'admin.demo@bidflow.local', 'AdminDemo123!');
    await spaNavigate(page, '/admin/audit');
    await expect(page.getByText('report.hide_listing').first()).toBeVisible();
  });

  test('axe accessibility check on home, settings, and admin overview/auctions', async ({ page }) => {
    await loginViaUI(page, 'admin.demo@bidflow.local', 'AdminDemo123!');

    const targets = [
      { path: '/', tags: ['wcag2a', 'wcag2aa'] },
      { path: '/settings', tags: ['wcag2a', 'wcag2aa'] },
      { path: '/admin', tags: ['wcag2a', 'wcag2aa'] },
      { path: '/admin/auctions', tags: ['wcag2a', 'wcag2aa'] },
    ];

    for (const { path, tags } of targets) {
      await spaNavigate(page, path);
      await page.waitForTimeout(800);
      const results = await new AxeBuilder({ page })
        .exclude('[data-sonner-toast]')
        .withTags(tags)
        .analyze();
      const severe = results.violations.filter((v) =>
        ['critical', 'serious'].includes(v.impact)
      );
      expect(severe, `Severe a11y violations on ${path}: ${JSON.stringify(severe)}`).toEqual([]);
    }
  });
});
