import { test, expect } from '@playwright/test';
import { join } from 'node:path';

const pick = (page, name) => page.locator('label.overlay', { hasText: name }).click();
const JPEG = join(import.meta.dirname, '..', '..', 'design', 'references', 'daily-newspaper-1904.jpg');
const PNG = join(import.meta.dirname, '..', '..', 'assets', 'overlays', 'border.png');

test('the shutter stays disabled until an overlay is picked, and the overlay starts in its default spot', async ({ page }) => {
  await page.goto('/studio');
  const capture = page.locator('#capture');
  await expect(page.locator('#overlay-preview')).toBeHidden();
  await expect(page.locator('#capture-hint')).toHaveText('Choose an overlay to begin.');
  await expect(capture).toBeDisabled();
  await page.locator('#capture-hint a').click(); // the hint leads back up to the catalogue
  await expect(page.locator('input[name="overlay"]').first()).toBeFocused();

  await pick(page, 'Spectacles');
  await expect(page.locator('#overlay-preview')).toBeVisible();
  await expect(page.locator('#placer')).toBeVisible();
  await expect(capture).toBeEnabled(); // the fake camera is running
  await expect(page.locator('#capture-hint')).toHaveText('Ready when you are.');
  await expect(page.locator('#place-cy')).toHaveValue('0.53'); // the spectacles sit a little lower than centre (see manifest.json)

  await capture.click();
  await expect(page.locator('#result')).toBeVisible();
  await expect(page.locator('#shots .shot--new')).toHaveCount(1);
});

test('taking a photo shows the result card, and the photo is in the gallery', async ({ page }) => {
  await page.goto('/studio');
  const before = await page.locator('#shots .shot').count();
  await pick(page, 'Sunglasses');
  await expect(page.locator('#capture')).toBeEnabled();
  await page.locator('#capture').click();

  await expect(page.locator('#result')).toBeVisible();
  await expect(page.locator('#result-img')).toHaveJSProperty('complete', true);
  await expect(page.locator('#shots .shot')).toHaveCount(before + 1);
  await expect(page.locator('#photo-count')).toHaveText(String(before + 1));

  await page.getByRole('link', { name: 'View in the gallery' }).click();
  await expect(page).toHaveURL(/\/gallery\/\d+$/);

  await page.goto('/studio');
  await expect(page.locator('#shots .shot')).toHaveCount(before + 1);
});

test('the 3-second timer counts down before it shoots', async ({ page }) => {
  await page.goto('/studio');
  await pick(page, 'Spectacles');
  await page.getByLabel('3-second timer').check();
  await page.locator('#capture').click();
  await expect(page.locator('#countdown')).toBeVisible();
  await expect(page.locator('#capture')).toBeDisabled();
  await expect(page.locator('#result')).toBeVisible({ timeout: 10_000 });
});

test('delete takes two presses, and Cancel backs out', async ({ page }) => {
  await page.goto('/studio');
  const shots = page.locator('#shots .shot');
  const before = await shots.count();
  expect(before).toBeGreaterThan(0);

  page.on('dialog', (dialog) => { throw new Error(`unexpected dialog: ${dialog.message()}`); });
  const first = shots.first();
  await first.getByRole('button', { name: 'Delete' }).click();
  await expect(first.getByRole('button', { name: 'Really delete?' })).toBeVisible();
  await first.getByRole('button', { name: 'Cancel' }).click();
  await expect(first.getByRole('button', { name: 'Delete' })).toBeVisible();
  await expect(shots).toHaveCount(before);

  await first.getByRole('button', { name: 'Delete' }).click();
  await first.getByRole('button', { name: 'Really delete?' }).click();
  await expect(shots).toHaveCount(before - 1);
});

test('upload shows the picture in the viewfinder, with the overlay on it, then files it', async ({ page }) => {
  await page.goto('/studio');
  await expect(page.locator('#upload-send')).toBeDisabled();
  await pick(page, 'Duck hat');
  await page.locator('#image').setInputFiles(PNG);

  await expect(page.locator('#upload-preview')).toBeVisible();
  await expect(page.locator('#camera')).toBeHidden();
  await expect(page.locator('#capture')).toBeDisabled();
  await expect(page.locator('#upload-clear')).toBeVisible();

  await page.locator('#upload-clear').click();
  await expect(page.locator('#camera')).toBeVisible();
  await expect(page.locator('#upload-preview')).toBeHidden();

  await page.locator('#image').setInputFiles(PNG);
  const before = await page.locator('#shots .shot').count();
  await page.locator('#upload-send').click();
  await expect(page.locator('#result')).toBeVisible();
  await expect(page.locator('#shots .shot')).toHaveCount(before + 1);
});

test('the overlay can be moved and resized from the keyboard and slider, and reset', async ({ page }) => {
  await page.goto('/studio');
  await pick(page, 'Border');
  const overlay = page.locator('#overlay-preview');
  await expect(overlay).toBeVisible();
  await page.locator('#overlay-size').fill('150');
  await expect(page.locator('#place-scale')).toHaveValue('1.5');
  await overlay.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#place-cx')).toHaveValue('0.48');
  await page.getByRole('button', { name: 'Reset position' }).click();
  await expect(page.locator('#place-cx')).toHaveValue('0.5');
  await expect(page.locator('#place-scale')).toHaveValue('1');
});

test('phone layout: the viewfinder fits the screen width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/studio');
  await expect(page.locator('.deck')).toBeHidden();
  const box = await page.locator('.viewfinder__frame').boundingBox();
  expect(box.width).toBeLessThanOrEqual(390);
});

test('a non-PNG file is refused when chosen, with a visible notice, and Upload stays off', async ({ page }) => {
  await page.goto('/studio');
  expect(await page.evaluate(() => scrollY)).toBe(0); // the page does not jump on load
  await pick(page, 'Border');
  await page.locator('#image').setInputFiles({ name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await expect(page.locator('#upload-error')).toContainText('Please choose a picture');
  await expect(page.locator('#upload-send')).toBeDisabled();
  await expect(page.locator('#upload-preview')).toBeHidden();
  await expect(page.locator('#upload-name')).toHaveText('No file chosen');
});

test('a JPEG upload is converted by the browser and composed on the server', async ({ page }) => {
  await page.goto('/studio');
  await pick(page, 'Border');
  await page.locator('#image').setInputFiles(JPEG);
  await expect(page.locator('#upload-error')).toBeHidden();
  await expect(page.locator('#upload-send')).toBeEnabled();
  await page.locator('#upload-send').click();
  await expect(page.getByRole('link', { name: 'View in the gallery' })).toBeVisible();
});

test('comments: posting, then deleting inline clears the old message', async ({ page }) => {
  await page.goto('/studio');
  await pick(page, 'Border');
  await page.locator('#capture').click();
  await page.getByRole('link', { name: 'View in the gallery' }).click();
  page.on('dialog', (dialog) => { throw new Error(`unexpected dialog: ${dialog.message()}`); });
  await page.locator('#body').fill('First!');
  await page.getByRole('button', { name: /publish|send|post|submit/i }).first().click();
  await expect(page.locator('#comment-msg')).toHaveText('Your comment has been published.');
  const letter = page.locator('.letter', { hasText: 'First!' });
  await letter.getByRole('button', { name: 'Delete' }).click();
  await letter.getByRole('button', { name: 'Really delete?' }).click();
  await expect(letter).toHaveCount(0);
  await expect(page.locator('#comment-msg')).toBeHidden();
});

test('filming a newsreel: the camera rolls, then the clip lands in the sidebar and loops in the gallery', async ({ page }) => {
  await page.goto('/studio');
  const before = await page.locator('#shots .shot').count();
  await pick(page, 'Spectacles');
  await page.locator('label.process__option', { hasText: 'Newsreel' }).click();
  const capture = page.locator('#capture');
  await expect(capture).toHaveText('Film newsreel');
  await expect(page.locator('#shutter-notice')).toContainText('newsreel');
  await capture.click();

  await expect(page.locator('#recording')).toBeVisible();
  await expect(capture).toBeDisabled();
  await expect(page.locator('input[name="orientation"]').first()).toBeDisabled(); // the shape is locked while filming
  await expect(page.locator('#result')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#recording')).toBeHidden();
  await expect(page.locator('#shots .shot')).toHaveCount(before + 1);
  await expect(page.locator('#shots .shot').first().locator('.reel')).toHaveText('Newsreel');
  await expect(page.locator('#shots .shot').first().locator('picture source')).toHaveAttribute('srcset', /\.still\.png$/);

  await page.getByRole('link', { name: 'View in the gallery' }).click();
  await expect(page.locator('.kicker').first()).toContainText('Newsreel No.');
  const img = page.locator('.print__img img');
  await expect(img).toHaveJSProperty('complete', true);
  expect(await img.evaluate((el) => el.naturalWidth)).toBe(320);
});
