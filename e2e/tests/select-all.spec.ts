import { test, expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';

/**
 * FEAT-117 (#1043, ux-ui.md §7.4): "Tout sélectionner sur la page", then
 * "Sélectionner les N qui correspondent aux filtres", on Bottles, Cigars and
 * the tasting journal; no cap on the bulk action that follows.
 */

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e4)}`;

async function okData<T>(res: APIResponse): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()).data as T;
}

type Unit = { id: string; productId: string };

async function addWines(api: APIRequestContext, label: string, count: number, category = 'wine'): Promise<Unit[]> {
  const created: Unit[] = [];
  for (let i = 1; i <= count; i += 1) {
    const data = category === 'cigar'
      ? { category, name: `${label} ${String(i).padStart(2, '0')}`, producer: 'E2E Habanos', quantity: 1, cigarsPerBox: 10 }
      : { category, name: `${label} ${String(i).padStart(2, '0')}`, producer: 'E2E Domaine', vintage: 2018, quantity: 2 };
    created.push(await okData<Unit>(await api.post('/api/inventory', { data })));
  }
  return created;
}

const bar = (page: Page, name = 'Vins sélectionnés') => page.getByRole('region', { name });
const count = (page: Page) => page.getByTestId('selection-count');
const line = (page: Page) => page.getByTestId('select-all-line');

test.describe('select all on Bottles (FEAT-117)', () => {
  const families: string[] = [];
  test.afterEach(async ({ page }) => {
    for (const productId of families.splice(0)) await page.request.delete(`/api/products/${productId}`).catch(() => {});
  });

  test('FEAT-117-AC1 AC2 AC4 AC5 AC6 AC8: the page, then the 12 matching, cleared by a filter; then all 12 to the trash', async ({ page }) => {
    const api = page.request;
    const label = `E2E S117 ${stamp()}`;
    const units = await addWines(api, label, 12);
    families.push(...units.map((unit) => unit.productId));

    await page.goto(`/bottles?q=${encodeURIComponent(label)}`);
    await page.getByRole('button', { name: 'Vue en cartes' }).click();
    await page.getByRole('button', { name: '10 par page' }).click();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await page.getByRole('button', { name: 'Sélectionner', exact: true }).click();
    await expect(count(page)).toHaveText('0 sélectionné');

    // AC1: the 10 cards of the page, then none.
    const pageButton = bar(page).getByRole('button', { name: 'Tout sélectionner sur la page' });
    await pageButton.click();
    await expect(count(page)).toHaveText('10 sélectionnés');
    await expect(page.getByRole('checkbox', { name: 'Sélectionner', checked: true })).toHaveCount(10);
    await bar(page).getByRole('button', { name: 'Désélectionner la page' }).click();
    await expect(count(page)).toHaveText('0 sélectionné');
    await expect(page.getByRole('checkbox', { name: 'Sélectionner', checked: true })).toHaveCount(0);

    // AC2: the 12 matching, from the page of 10.
    await bar(page).getByRole('button', { name: 'Tout sélectionner sur la page' }).click();
    await expect(line(page)).toContainText('Les 10 de cette page sont sélectionnés.');
    await line(page).getByRole('button', { name: 'Sélectionner les 12 qui correspondent aux filtres' }).click();
    await expect(count(page)).toHaveText('12 sélectionnés, tous ceux qui correspondent aux filtres');
    await expect(line(page)).toContainText('Les 12 qui correspondent aux filtres sont sélectionnés.');
    // AC8: the focus moves to the button replacing the one pressed.
    const clear = line(page).getByRole('button', { name: 'Effacer la sélection' });
    await expect(clear).toBeFocused();
    await expect(count(page)).toHaveAttribute('aria-live', 'polite');

    // AC6: cleared, the mode stays.
    await clear.click();
    await expect(count(page)).toHaveText('0 sélectionné');
    await expect(bar(page)).toBeVisible();
    await expect(line(page)).toHaveCount(0);

    // AC5: a filter change empties a selection of every match…
    await bar(page).getByRole('button', { name: 'Tout sélectionner sur la page' }).click();
    await line(page).getByRole('button', { name: 'Sélectionner les 12 qui correspondent aux filtres' }).click();
    await expect(count(page)).toContainText('12 sélectionnés');
    const goneFilter = page.getByRole('button', { name: 'Plus en cave', exact: true }).locator('visible=true');
    await goneFilter.click();
    await expect(count(page)).toHaveText('Sélection effacée, 0 sélectionné');
    await goneFilter.click();
    await expect(page.getByRole('checkbox', { name: 'Sélectionner' })).toHaveCount(10);
    // … but not cards ticked one by one.
    await page.getByRole('checkbox', { name: 'Sélectionner' }).first().check();
    await goneFilter.click();
    await goneFilter.click();
    await expect(count(page)).toHaveText('1 sélectionné');
    await expect(page.getByRole('checkbox', { name: 'Sélectionner', checked: true })).toHaveCount(1);

    // AC4: everything on one page — no line.
    await page.getByRole('button', { name: '25 par page' }).click();
    await bar(page).getByRole('button', { name: 'Tout sélectionner sur la page' }).click();
    await expect(count(page)).toHaveText('12 sélectionnés');
    await expect(line(page)).toHaveCount(0);

    // AC2: the trash says "12 vins, 24 bouteilles" and takes the 12.
    await page.getByTestId('bulk-actions-menu').click();
    await page.locator('[role="menuitem"]').filter({ hasText: 'Mettre à la corbeille' }).click();
    const dialog = page.getByTestId('bulk-wines-dialog');
    await expect(dialog.getByTestId('bulk-wines-summary')).toHaveText('12 vins, 24 bouteilles');
    const trashed = page.waitForResponse((r) => r.url().endsWith('/api/products/bulk-trash') && r.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Mettre à la corbeille', exact: true }).click();
    const res = await trashed;
    expect(res.status()).toBe(200);
    expect((await res.json()).data).toEqual({ wines: 12, units: 24 });
    await expect(dialog).toBeHidden();
    await expect(bar(page)).toBeHidden();
  });
});

test('FEAT-117-AC3: in the journal, the page then the 73 matching the search, deleted after a confirmation of 73', async ({ page }) => {
  const api = page.request;
  const name = `E2E S117 journal ${stamp()}`;
  const [bottle] = await addWines(api, name, 1);
  try {
    for (let day = 0; day < 73; day += 1) {
      const tastedAt = new Date(Date.UTC(2019, 0, 1 + day)).toISOString().slice(0, 10);
      await okData(await api.post('/api/tastings', { data: { itemId: bottle.id, tastedAt, rating: 3, notes: `${name} n${day}` } }));
    }
    await page.goto('/tastings');
    await page.getByRole('textbox', { name: /Rechercher/ }).fill(name);
    await expect(page.getByText('73 dégustations')).toBeVisible();
    await page.getByRole('button', { name: 'Sélectionner', exact: true }).click();
    const journalBar = bar(page, 'Dégustations sélectionnées');

    await journalBar.getByRole('button', { name: 'Tout sélectionner sur la page' }).click();
    await expect(line(page)).toContainText('Les 25 de cette page sont sélectionnées.');
    const ids = page.waitForResponse((r) => r.url().includes('/api/tastings/ids'));
    await line(page).getByRole('button', { name: 'Sélectionner les 73 qui correspondent aux filtres' }).click();
    expect((await ids).status()).toBe(200);
    await expect(count(page)).toHaveText('73 sélectionnées, toutes celles qui correspondent aux filtres');

    await journalBar.getByRole('button', { name: 'Supprimer' }).click();
    const confirm = page.getByRole('dialog').filter({ hasText: 'Supprimer 73 dégustations ?' });
    await expect(confirm).toBeVisible();
    const deleted = page.waitForResponse((r) => r.url().endsWith('/api/tastings/bulk-delete') && r.request().method() === 'POST');
    await page.getByTestId('tastings-bulk-delete-confirm').click();
    const res = await deleted;
    expect((await res.json()).data).toEqual({ deleted: 73, notFound: 0 });
    await expect(page.getByText('73 dégustations supprimées')).toBeVisible();
    await expect(page.getByTestId('tasting-card-title')).toHaveCount(0);
    const family = await okData<{ tastings: unknown[] }>(await api.get(`/api/products/${bottle.productId}`));
    expect(family.tastings).toHaveLength(0);
  } finally {
    await api.delete(`/api/products/${bottle.productId}`).catch(() => {});
  }
});

test.describe('on a phone (FEAT-117-AC7)', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  async function checkBar(page: Page, region: string) {
    await page.getByRole('button', { name: 'Sélectionner', exact: true }).click();
    const selection = bar(page, region);
    const pageButton = selection.getByRole('button', { name: 'Tout sélectionner sur la page' });
    await pageButton.click();
    await expect(line(page)).toBeVisible();
    for (const button of await page.getByTestId('selection-bar').getByRole('button').all()) {
      const box = await button.boundingBox();
      expect(box, await button.textContent() ?? '').not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    }
    // The label is whole, never cut: the button is as wide as its text needs.
    const label = selection.getByRole('button', { name: 'Désélectionner la page' });
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sideways).toBeLessThanOrEqual(0);
  }

  test('FEAT-117-AC7: Bottles, Cigars and the journal fit 360 px, every button 44 px high', async ({ page }) => {
    const api = page.request;
    const label = `E2E S117 phone ${stamp()}`;
    const wines = await addWines(api, label, 12);
    const cigars = await addWines(api, `${label} cigar`, 12, 'cigar');
    try {
      for (let day = 1; day <= 26; day += 1) {
        await okData(await api.post('/api/tastings', {
          data: { itemId: wines[0].id, tastedAt: `2019-02-${String(Math.min(day, 28)).padStart(2, '0')}`, rating: 3, notes: `${label} t${day}` },
        }));
      }
      await page.goto(`/bottles?q=${encodeURIComponent(label)}`);
      await page.getByRole('button', { name: '10 par page' }).click();
      await checkBar(page, 'Vins sélectionnés');

      await page.goto(`/cigars?q=${encodeURIComponent(`${label} cigar`)}`);
      await page.getByRole('button', { name: '10 par page' }).click();
      await checkBar(page, 'Références sélectionnées');

      await page.goto('/tastings');
      await page.getByRole('textbox', { name: /Rechercher/ }).fill(label);
      await expect(page.getByText('26 dégustations')).toBeVisible();
      await checkBar(page, 'Dégustations sélectionnées');
    } finally {
      for (const unit of [...wines, ...cigars]) await api.delete(`/api/products/${unit.productId}`).catch(() => {});
    }
  });
});
