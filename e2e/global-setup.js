// Registers one member through the real forms, follows the emailed link, signs in, and saves the session.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

export const MEMBER = { username: 'e2e_mira', email: 'mira@example.com', password: 'Correct-Horse9' };

export default async function globalSetup(config) {
  const baseURL = config.projects[0].use.baseURL;
  mkdirSync('.auth', { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL });

  await page.goto('/register');
  await page.getByLabel('Username').fill(MEMBER.username);
  await page.getByLabel('Email address').fill(MEMBER.email);
  await page.getByLabel('Password', { exact: true }).fill(MEMBER.password);
  await page.getByRole('button', { name: 'Create account' }).click();

  const mail = await (await page.request.get('/__mail')).json();
  const link = /https?:\/\/\S+/.exec(mail.at(-1).text)[0];
  await page.goto(new URL(link).pathname);

  await page.goto('/login');
  await page.getByLabel('Username').fill(MEMBER.username);
  await page.getByLabel('Password', { exact: true }).fill(MEMBER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => url.pathname === '/' || url.pathname === '/studio');

  await page.context().storageState({ path: '.auth/member.json' });
  await browser.close();
}
