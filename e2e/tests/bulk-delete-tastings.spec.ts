import { test, expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';

/**
 * FEAT-113: in the tasting journal, tick tastings on several pages and
 * searches, then delete them at once after confirming the exact number.
 * The stock of their wine does not change.
 *
 * Every tasting is dated on a fixed day of the past (never "today": the
 * runner's day is not the server's, #1071), one day apart, so the journal's
 * order — newest first — and its pages are known.
 */

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e4)}`;

type Unit = { id: string; productId: string };
type Tasting = { id: string; notes: string | null };
type Family = { items: Array<{ id: string; quantity: number }>; tastings: Tasting[] };

async function okData<T>(res: APIResponse): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()).data as T;
}

/** A wine of 6 bottles, as one entry of the add form. */
async function wineOfSix(api: APIRequestContext, name: string): Promise<Unit> {
  return okData<Unit>(await api.post('/api/inventory', {
    data: { category: 'wine', name, producer: 'E2E Domaine', vintage: 2018, purchasePrice: 20, quantity: 6 },
  }));
}

/** `count` tastings of a bottle, on January 1st, 2nd… of 2020, noted "<label> day N". */
async function tastingsOf(api: APIRequestContext, itemId: string, label: string, count: number): Promise<Tasting[]> {
  const created: Tasting[] = [];
  for (let day = 1; day <= count; day += 1) {
    created.push(await okData<Tasting>(await api.post('/api/tastings', {
      data: { itemId, tastedAt: `2020-01-${String(day).padStart(2, '0')}`, rating: 3, notes: `${label} day ${day}` },
    })));
  }
  return created;
}

/** The box of the tasting of January `day`, 2020 (the box names the wine and the day). */
const boxOf = (page: Page, day: number) =>
  page.getByRole('checkbox', { name: new RegExp(`du ${String(day).padStart(2, '0')}/01/2020$`) });

const selectionBar = (page: Page) => page.getByRole('region', { name: 'Dégustations sélectionnées' });

async function searchJournal(page: Page, text: string) {
  await page.getByRole('textbox', { name: /Rechercher/ }).fill(text);
}

test('FEAT-113-AC1 AC2 AC3 AC4: tastings ticked on two pages and through a search are deleted at once, the stock unchanged', async ({ page }) => {
  const api = page.request;
  const name = `E2E FEAT-113 ${stamp()}`;
  const bottle = await wineOfSix(api, name);
  try {
    // 27 tastings: the default page shows 25, so January 1st and 2nd are on page 2.
    const tastings = await tastingsOf(api, bottle.id, name, 27);
    const doomed = [tastings[26], tastings[25], tastings[0]]; // the 27th, the 26th (page 1), the 1st (page 2)

    await page.goto('/tastings');
    await searchJournal(page, name);
    await expect(page.getByText('27 dégustations')).toBeVisible();
    await expect(page.getByTestId('tasting-card-title')).toHaveCount(25);

    // AC1: the selection mode — nothing ticked, "Supprimer" is inactive.
    await page.getByRole('button', { name: 'Sélectionner', exact: true }).click();
    await expect(selectionBar(page)).toContainText('0 sélectionnée');
    const deleteButton = selectionBar(page).getByRole('button', { name: 'Supprimer' });
    await expect(deleteButton).toBeDisabled();

    // AC2: two on page 1 (one by its box, one by a click on its card), one on page 2.
    await boxOf(page, 27).check();
    await page.getByText(`${name} day 26`, { exact: true }).click();
    await expect(boxOf(page, 26)).toBeChecked();
    await expect(page.getByRole('dialog')).toHaveCount(0); // the click ticked, it opened nothing
    await page.getByRole('button', { name: 'Page suivante' }).click();
    await boxOf(page, 1).check();
    await expect(selectionBar(page)).toContainText('3 sélectionnées');
    await expect(deleteButton).toBeEnabled();

    // The selection survives another search, and coming back to this one.
    await searchJournal(page, `${name} nothing like it`);
    await expect(page.getByTestId('tasting-card-title')).toHaveCount(0);
    await expect(selectionBar(page)).toContainText('3 sélectionnées');
    await searchJournal(page, name);
    await expect(boxOf(page, 27)).toBeChecked();
    await expect(boxOf(page, 26)).toBeChecked();

    // AC3: cancelling the confirmation deletes nothing and keeps the selection.
    await deleteButton.click();
    let confirm = page.getByRole('dialog').filter({ hasText: 'Supprimer 3 dégustations ?' });
    await expect(confirm).toContainText('Ces 3 dégustations seront supprimées définitivement');
    await confirm.getByRole('button', { name: 'Annuler' }).click();
    await expect(confirm).toBeHidden();
    await expect(selectionBar(page)).toContainText('3 sélectionnées');
    await expect(boxOf(page, 27)).toBeChecked();
    expect((await okData<Family>(await api.get(`/api/products/${bottle.productId}`))).tastings).toHaveLength(27);

    // AC2: confirmed, the three are deleted in one request.
    await deleteButton.click();
    confirm = page.getByRole('dialog').filter({ hasText: 'Supprimer 3 dégustations ?' });
    const deleted = page.waitForResponse((r) => r.url().endsWith('/api/tastings/bulk-delete') && r.request().method() === 'POST');
    await confirm.getByTestId('tastings-bulk-delete-confirm').click();
    const res = await deleted;
    expect(res.status(), await res.text()).toBe(200);
    expect([...res.request().postDataJSON().ids].sort()).toEqual(doomed.map((tasting) => tasting.id).sort());
    expect((await res.json()).data).toEqual({ deleted: 3, notFound: 0 });
    await expect(page.getByText('3 dégustations supprimées')).toBeVisible();
    // The selection mode closes; the journal no longer shows them.
    await expect(selectionBar(page)).toBeHidden();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByText('24 dégustations')).toBeVisible();
    for (const tasting of doomed) await expect(page.getByText(tasting.notes!, { exact: true })).toHaveCount(0);

    // … nor the wine's drawer, whose 6 bottles are all still there (AC4).
    const family = await okData<Family>(await api.get(`/api/products/${bottle.productId}`));
    expect(family.tastings).toHaveLength(24);
    expect(family.tastings.some((tasting) => doomed.some((gone) => gone.id === tasting.id))).toBe(false);
    expect(family.items).toEqual([expect.objectContaining({ id: bottle.id, quantity: 6 })]);
    await page.goto(`/bottles?scan=${encodeURIComponent(bottle.productId)}`);
    const drawer = page.getByRole('dialog').filter({ has: page.locator('#inventory-detail-title') });
    await expect(drawer.locator('#inventory-detail-title')).toHaveText(name);
    await expect(drawer.getByTestId('family-tastings').locator('li')).toHaveCount(24);
    for (const tasting of doomed) await expect(drawer.getByText(tasting.notes!, { exact: true })).toHaveCount(0);
    await expect(drawer.getByTestId('family-drawer-stock')).toContainText('6 bouteilles');
  } finally {
    await api.delete(`/api/products/${bottle.productId}`).catch(() => {});
  }
});

test('FEAT-113: a tasting deleted meanwhile is reported, the others deleted all the same', async ({ page }) => {
  const api = page.request;
  const name = `E2E FEAT-113 partial ${stamp()}`;
  const bottle = await wineOfSix(api, name);
  try {
    const tastings = await tastingsOf(api, bottle.id, name, 3);
    await page.goto('/tastings');
    await searchJournal(page, name);
    await expect(page.getByTestId('tasting-card-title')).toHaveCount(3);
    await page.getByRole('button', { name: 'Sélectionner', exact: true }).click();
    for (const day of [1, 2, 3]) await boxOf(page, day).check();

    // Another member deletes one of them in the meantime.
    expect((await api.delete(`/api/tastings/${tastings[0].id}`)).status()).toBe(204);

    await selectionBar(page).getByRole('button', { name: 'Supprimer' }).click();
    await page.getByTestId('tastings-bulk-delete-confirm').click();
    await expect(page.getByText('Dégustations supprimées : 2. Une autre n\'existait plus (supprimée entre-temps).')).toBeVisible();
    expect((await okData<Family>(await api.get(`/api/products/${bottle.productId}`))).tastings).toHaveLength(0);
  } finally {
    await api.delete(`/api/products/${bottle.productId}`).catch(() => {});
  }
});

test('FEAT-113-AC5: leaving the selection mode empties the selection, and a click on a card opens the tasting again', async ({ page }) => {
  const api = page.request;
  const name = `E2E FEAT-113 AC5 ${stamp()}`;
  const bottle = await wineOfSix(api, name);
  try {
    await tastingsOf(api, bottle.id, name, 2);
    await page.goto('/tastings');
    await searchJournal(page, name);
    await expect(page.getByTestId('tasting-card-title')).toHaveCount(2);

    await page.getByRole('button', { name: 'Sélectionner', exact: true }).click();
    await boxOf(page, 1).check();
    await boxOf(page, 2).check();
    await expect(selectionBar(page)).toContainText('2 sélectionnées');

    await selectionBar(page).getByRole('button', { name: 'Annuler', exact: true }).click();
    await expect(selectionBar(page)).toBeHidden();
    await expect(page.getByRole('checkbox')).toHaveCount(0);

    await page.getByText(`${name} day 2`, { exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText(`${name} day 2`);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: 'Sélectionner', exact: true }).click();
    await expect(selectionBar(page)).toContainText('0 sélectionnée');
    await expect(boxOf(page, 1)).not.toBeChecked();
  } finally {
    await api.delete(`/api/products/${bottle.productId}`).catch(() => {});
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  test('FEAT-113: the selection mode fits the screen, without scrolling sideways', async ({ page }) => {
    const api = page.request;
    const name = `E2E FEAT-113 phone ${stamp()}`;
    const bottle = await wineOfSix(api, name);
    try {
      await tastingsOf(api, bottle.id, name, 2);
      await page.goto('/tastings');
      await searchJournal(page, name);
      await expect(page.getByTestId('tasting-card-title')).toHaveCount(2);
      await page.getByRole('button', { name: 'Sélectionner', exact: true }).click();
      await boxOf(page, 2).check();
      await expect(selectionBar(page)).toContainText('1 sélectionnée');

      // The way out stays on screen with the counter (review of #1076, M2).
      await expect(selectionBar(page).getByRole('button', { name: 'Annuler', exact: true })).toBeVisible();
      await expect(selectionBar(page).getByRole('button', { name: 'Supprimer' })).toBeVisible();
      const bar = await selectionBar(page).boundingBox();
      expect(bar).not.toBeNull();
      expect(bar!.x).toBeGreaterThanOrEqual(0);
      expect(bar!.x + bar!.width).toBeLessThanOrEqual(360);
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sideways).toBeLessThanOrEqual(0);
    } finally {
      await api.delete(`/api/products/${bottle.productId}`).catch(() => {});
    }
  });
});
