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

test.describe('AI Listing Creation & Admin AI E2E', () => {
  test('admin AI page renders KPIs & passes axe WCAG AA check', async ({ page }) => {
    await loginViaUI(page, 'admin.demo@bidflow.local', 'AdminDemo123!');
    await spaNavigate(page, '/admin/ai');
    await expect(page.getByRole('heading', { name: /ai listing assistant/i })).toBeVisible();
    await expect(page.getByText(/30d volume/i)).toBeVisible();

    const results = await new AxeBuilder({ page })
      .exclude('[data-sonner-toast]')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    const severe = results.violations.filter((v) => ['critical', 'serious'].includes(v.impact));
    expect(severe, `Severe a11y violations on /admin/ai: ${JSON.stringify(severe)}`).toEqual([]);
  });

  test('create listing wizard renders AI panel & passes axe WCAG AA check', async ({ page }) => {
    await loginViaUI(page, 'seller1.demo@bidflow.local', 'UserDemo123!');
    await spaNavigate(page, '/auctions/new');
    await expect(page.getByText(/photos & ai listing assistant/i)).toBeVisible();

    const results = await new AxeBuilder({ page })
      .exclude('[data-sonner-toast]')
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    const severe = results.violations.filter((v) => ['critical', 'serious'].includes(v.impact));
    expect(severe, `Severe a11y violations on /auctions/new: ${JSON.stringify(severe)}`).toEqual([]);
  });

  test('full seller AI listing flow: upload -> analyze -> price advisor -> confirm & publish -> admin AI job', async ({ page }) => {
    await loginViaUI(page, 'seller1.demo@bidflow.local', 'UserDemo123!');
    await spaNavigate(page, '/auctions/new');

    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles(
        'C:\\Users\\DHIRU BHAI\\.gemini\\antigravity\\brain\\30871ea4-5000-4066-93ce-2ef42b5375db\\rangefinder_1968_clean_1796452647123.jpg'
      );

    await page.fill('#ai-hint', 'vintage 35mm rangefinder camera');
    const analyzeBtn = page.getByRole('button', { name: /analyze with ai/i });
    await expect(analyzeBtn).toBeEnabled({ timeout: 10000 });
    await analyzeBtn.click();

    await expect(page.locator('#title')).toHaveValue(/Rangefinder Camera/i, { timeout: 15000 });

    // Step 0 -> Step 1 (Photos) -> Step 2 (Pricing & Schedule)
    await page.getByRole('button', { name: /^next$/i }).click();
    await page.getByRole('button', { name: /^next$/i }).click();
    await expect(page.getByText(/comparable sales price advisor/i)).toBeVisible();

    // Step 2 -> Step 3 (Review & Publish)
    await page.getByRole('button', { name: /^next$/i }).click();
    await page.getByLabel(/confirm the details are accurate/i).check();
    await page.locator('button[type="submit"]').click();

    await page.waitForURL(/\/auctions\/[0-9a-f]{24}$/i, { timeout: 15000 });
    const publishedUrl = page.url();
    expect(publishedUrl).toMatch(/\/auctions\/[0-9a-f]{24}$/i);

    // Admin verifies job appears in /admin/ai
    await loginViaUI(page, 'admin.demo@bidflow.local', 'AdminDemo123!');
    await spaNavigate(page, '/admin/ai');
    await expect(page.getByRole('heading', { name: /ai listing assistant/i })).toBeVisible();
    await expect(page.getByText('succeeded').first()).toBeVisible({ timeout: 10000 });
  });
});
