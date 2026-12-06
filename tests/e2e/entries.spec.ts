import { expect, test } from '@playwright/test';
import { addEntry, openApp, pickCity, saveEntry } from './helpers';

test.beforeEach(async ({ page }) => openApp(page));

test('validates, saves, dedupes, edits and deletes entries', async ({ page }) => {
  await page.click('#btnSave');
  await expect(page.locator('#toast')).toHaveText('Please enter a city name.');

  await pickCity(page, 'Aust', 'Texas');
  await expect(page.locator('#inputState')).toHaveValue('Texas');
  await expect(page.locator('#scorePlacing')).toHaveText("Every metric starts at 5. Move the sliders to rate this city, and skip any you can't judge.");
  const untouched = await page.locator('#scoreDisplay').textContent();
  expect(untouched).toMatch(/^\d+\.\d$/);
  await page.locator('#sl-safety').fill('2');
  await expect(page.locator('#scoreDisplay')).toHaveText('40.6');
  await page.fill('#inputNotes', 'Tacos <b>everywhere</b>');
  await saveEntry(page);
  await expect(page.locator('#toast')).toHaveText('Saved: Austin, Texas — 40.6/100');
  // No count on the tab: the ledger's own header counts the cities.
  await expect(page.locator('#tabLogbook .badge')).toHaveCount(0);

  // Same city and month again: the form offers the logged entry, and Save
  // asks before updating it, keeping its notes.
  await page.fill('#inputCity', 'austin');
  await page.fill('#inputState', 'TEXAS');
  await expect(page.locator('#sameVisitNotice')).toContainText('You already logged Austin in');
  await page.click('#btnSave');
  await expect(page.locator('.modal-card')).toContainText('This visit is already in your ledger.');
  await page.click('#confirmAction');
  await expect(page.locator('#toast')).toHaveText('Updated: austin, TEXAS.');
  await page.click('#tabLogbook');
  await page.click('.entry-card-header');
  await expect(page.locator('.entry-notes-text')).toHaveText('Tacos <b>everywhere</b>');
  await page.click('.entry-card-header');

  await page.click('.entry-card-header');
  await page.click('[data-action="edit"]');
  await expect(page.locator('#inputCity')).toHaveValue('austin');
  await expect(page.locator('#btnSave')).toHaveText('Update Entry');
  await page.fill('#inputNotes', 'Edited');
  await saveEntry(page);

  await page.reload();
  await page.click('#tabLogbook');
  await page.click('.entry-card-header');
  await expect(page.locator('.entry-notes-text')).toHaveText('Edited');
  // Deleting offers an undo instead of asking first.
  await page.click('[data-action="delete"]');
  await expect(page.locator('.empty-title')).toHaveText('No cities yet');
  await expect(page.locator('#toast')).toContainText('Deleted “austin”.');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.entry-city-name')).toHaveText('austin, TEXAS');
  await page.reload();
  await page.click('#tabLogbook');
  await expect(page.locator('.entry-city-name')).toHaveText('austin, TEXAS');
  await page.click('.entry-card-header');
  await page.click('[data-action="delete"]');
  await expect(page.locator('.empty-title')).toHaveText('No cities yet');
});

test('searches and sorts the ledger', async ({ page }) => {
  await addEntry(page, 'Lisbon', 'Portugal', { foodQuality: 10 });
  await addEntry(page, 'Kyoto', 'Japan', { safety: 1 });
  await page.click('#tabLogbook');
  const names = page.locator('.entry-city-name');
  await page.click('[data-sort="score"]');
  await expect(names.first()).toContainText('Lisbon');
  await page.click('[data-sort="city"]');
  await expect(names.first()).toContainText('Kyoto');
  await page.fill('#searchLogbook', 'portugal');
  await expect(names).toHaveCount(1);
  await page.fill('#searchLogbook', 'zzz');
  await expect(page.locator('#noMatch')).toHaveText('Nothing in your ledger matches that search.');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(names).toHaveCount(2);
});
