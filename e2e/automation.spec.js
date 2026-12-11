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

test.describe('Automated Listing Creation E2E & Accessibility', () => {
  test('Tier 0 seller sees locked Automation Hub state & passes axe WCAG AA check', async ({ page }) => {
    await loginViaUI(page, 'seller1.demo@bidflow.local', 'UserDemo123!');
    await spaNavigate(page, '/seller/automation');
    await expect(page.getByRole('heading', { name: /seller automation hub/i })).toBeVisible();
    await expect(page.getByText(/automation locked/i)).toBeVisible();

    const results = await new AxeBuilder({ page })
      .exclude('[data-sonner-toast]')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    const severe = results.violations.filter((v) => ['critical', 'serious'].includes(v.impact));
    expect(severe, `Severe a11y violations on /seller/automation (Tier 0): ${JSON.stringify(severe)}`).toEqual([]);
  });

  test('Tier 2 seller uploads CSV, completes bulk import, rolls back, and passes axe check', async ({ page }) => {
    await loginViaUI(page, 'seller.tier2@bidflow.local', 'UserDemo123!');
    await spaNavigate(page, '/seller/automation');
    await expect(page.getByText(/bulk import wizard/i)).toBeVisible();

    const csv =
      'externalId,title,description,category,startPrice,images\n' +
      `E2E-SKU-${Date.now()},E2E Automated Camera,Clean vintage camera body uploaded via Playwright E2E.,Cameras,180,https://example.com/e2e.jpg\n`;

    await page.locator('input[type="file"]').setInputFiles({
      name: 'e2e-items.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf8'),
    });

    await expect(page.getByRole('button', { name: /validate rows/i })).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: /validate rows/i }).click();

    await expect(page.getByRole('button', { name: /next: options/i })).toBeEnabled({ timeout: 10000 });
    await page.getByRole('button', { name: /next: options/i }).click();

    await page.getByRole('button', { name: /review & confirm/i }).click();
    await page.getByLabel(/confirm all imported items/i).check();
    await page.getByRole('button', { name: /start import/i }).click();

    await expect(page.getByText(/batch completed/i)).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /undo batch/i }).click();
    await expect(page.getByText(/batch rolled_back/i)).toBeVisible({ timeout: 10000 });

    const results = await new AxeBuilder({ page })
      .exclude('[data-sonner-toast]')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    const severe = results.violations.filter((v) => ['critical', 'serious'].includes(v.impact));
    expect(severe, `Severe a11y violations on /seller/automation (Tier 2): ${JSON.stringify(severe)}`).toEqual([]);
  });

  test('Admin Automation Queue renders held listings & passes axe WCAG AA check', async ({ page }) => {
    await loginViaUI(page, 'admin.demo@bidflow.local', 'AdminDemo123!');
    await spaNavigate(page, '/admin/automation');
    await expect(page.getByRole('heading', { name: /automation & held queue/i })).toBeVisible();
    await expect(page.getByText(/held for review/i)).toBeVisible();

    const results = await new AxeBuilder({ page })
      .exclude('[data-sonner-toast]')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    const severe = results.violations.filter((v) => ['critical', 'serious'].includes(v.impact));
    expect(severe, `Severe a11y violations on /admin/automation: ${JSON.stringify(severe)}`).toEqual([]);
  });
});
