import { test, expect } from '@playwright/test';

// The project rule: no console errors or warnings, and nothing fetched from third parties.
for (const path of ['/', '/studio', '/login', '/register', '/profile']) {
  test(`${path}: clean console, only our own requests, fonts load`, async ({ page, baseURL }) => {
    const problems = [];
    const foreign = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('request', (r) => { if (!r.url().startsWith(baseURL) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) foreign.push(r.url()); });

    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family));
    expect(loaded.length).toBeGreaterThan(0);
    expect(foreign).toEqual([]);
    expect(problems).toEqual([]);
  });
}
