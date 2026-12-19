import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } }); // signed out

test('password field: Show and Hide, and the rules tick off as you type', async ({ page }) => {
  await page.goto('/register');
  const password = page.getByLabel('Password', { exact: true });
  const rules = page.locator('.rules li');
  await expect(rules).toHaveCount(4);
  await expect(page.locator('.rules__met')).toHaveCount(0);

  await password.fill('abcdefgh');
  await expect(page.locator('.rules__met')).toHaveCount(1); // length only
  await password.fill('Abcdefg1!');
  await expect(page.locator('.rules__met')).toHaveCount(4);

  await expect(password).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(password).toHaveAttribute('type', 'password');
});

test('anonymous visitors see the gallery and sign-in links, no studio', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Take a photo' })).toHaveCount(0);
  await page.goto('/studio');
  await expect(page).toHaveURL(/\/login/);
});

test('subscribe form: live errors replace the hint and clear when fixed', async ({ browser }) => {
  const ctx = await browser.newContext(); // signed out
  const page = await ctx.newPage();
  await page.goto('/register');
  const username = page.locator('#f-username');
  await username.fill('ab');
  await username.blur();
  await expect(page.locator('#f-username-error')).toHaveText('Use 3 to 30 letters, numbers or underscores.');
  await expect(page.locator('#f-username-hint')).toBeHidden();
  await username.fill('abcd');
  await expect(page.locator('#f-username-error')).toHaveCount(0);
  await expect(page.locator('#f-username-hint')).toBeVisible();
  await page.locator('#f-email').fill('nope');
  await page.locator('#f-email').blur();
  await expect(page.locator('#f-email-error')).toHaveText('Enter a valid email address.');
  await ctx.close();
});
