import { test, expect } from '@playwright/test';

const bodyColor = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const LIGHT = 'rgb(234, 223, 196)';
const DARK = 'rgb(28, 22, 16)';

test.describe('night edition', () => {
  test('follows the system setting by default', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    expect(await bodyColor(page)).toBe(DARK);
    await page.emulateMedia({ colorScheme: 'light' });
    expect(await bodyColor(page)).toBe(LIGHT);
  });

  test('the toggle overrides it and the choice survives a reload', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Switch to the night edition' }).click();
    expect(await bodyColor(page)).toBe(DARK);
    await expect(page.getByRole('button', { name: 'Switch to the day edition' })).toBeVisible();

    await page.reload();
    expect(await bodyColor(page)).toBe(DARK);
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');

    await page.getByRole('button', { name: 'Switch to the day edition' }).click();
    expect(await bodyColor(page)).toBe(LIGHT);
  });

  test('text stays readable: ink against paper has enough contrast in both editions', async ({ page }) => {
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/studio');
      const ratio = await page.evaluate(() => {
        const lum = (rgb) => {
          const [r, g, b] = rgb.match(/\d+/g).slice(0, 3).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const pairs = [['.deck', 'body'], ['.field__hint', '.finish'], ['.nav__link', 'body']];
        return Math.min(...pairs.map(([fg, bg]) => {
          const a = lum(getComputedStyle(document.querySelector(fg)).color);
          const b = lum(getComputedStyle(document.querySelector(bg)).backgroundColor);
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        }));
      });
      expect(ratio, scheme).toBeGreaterThan(4.5);
    }
  });
});
