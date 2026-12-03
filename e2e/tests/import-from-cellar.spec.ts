import { test, expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';

/**
 * FEAT-116 (#1044): the file import is found where a member looks for his
 * bottles — the empty bottles and cellars pages, the header of a page that
 * has some — and the preview lets him say what each column of the file
 * holds. A guest sees none of it; offline, the entry stays, unavailable.
 *
 * The instance is shared by the whole suite: each test narrows the bottles
 * (or cellars) list the page reads to what it created itself, so "a member
 * without any bottle" is a page whose list is empty — the import itself and
 * the refresh after it are the real ones.
 */

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e4)}`;

type Family = { id: string; name: string; items: Array<{ quantity: number; purchasePrice: number | null; cellarId: string | null }> };
type Cellar = { id: string; name: string };

async function okData<T>(res: APIResponse): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()).data as T;
}

/** The page reads only the wines (or cellars) whose name carries `id`. */
async function onlyMine(page: Page, path: '/api/products' | '/api/cellars', id: string) {
  await page.route((url) => url.pathname === path, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, data: (body.data as Array<{ name: string }>).filter((row) => row.name.includes(id)) } });
  });
}

async function familiesNamed(api: APIRequestContext, id: string): Promise<Family[]> {
  return (await okData<Family[]>(await api.get('/api/products'))).filter((family) => family.name.includes(id));
}

async function cleanUp(api: APIRequestContext, id: string) {
  for (const family of await familiesNamed(api, id)) await api.delete(`/api/products/${family.id}`).catch(() => {});
  const cellars = await okData<Cellar[]>(await api.get('/api/cellars')).catch(() => [] as Cellar[]);
  for (const cellar of cellars.filter((c) => c.name.includes(id))) await api.delete(`/api/cellars/${cellar.id}`).catch(() => {});
}

const importDialog = (page: Page) => page.getByRole('dialog', { name: 'Importer un fichier (CSV)' });

async function sendFile(page: Page, csv: string) {
  await importDialog(page).locator('input[type="file"]').setInputFiles({ name: 'cave.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8') });
}

async function confirmImport(page: Page, label: string) {
  const confirmed = page.waitForResponse((r) => r.url().includes('/api/import/csv/confirm') && r.request().method() === 'POST');
  await importDialog(page).getByRole('button', { name: label }).click();
  expect((await confirmed).ok()).toBe(true);
}

test.describe('Import a file from the cellar (FEAT-116)', () => {
  test('FEAT-116-AC1: an empty bottles page imports a CellarTracker export, and shows its bottles without reloading', async ({ page }) => {
    const id = stamp();
    try {
      await onlyMine(page, '/api/products', id);
      await page.goto('/bottles');
      const entry = page.getByTestId('import-file-empty');
      await expect(entry).toBeVisible();
      await expect(page.getByText('Vous venez d\'une autre application ?', { exact: false })).toBeVisible();
      // The empty page's buttons are its only ones: none in the header (ux-ui.md §3.0).
      await expect(page.getByTestId('import-file-header')).toHaveCount(0);

      await entry.click();
      await sendFile(page, [
        'iWine,Type,Vintage,Wine,Producer,Quantity,Price',
        `1001,Red,2015,Talbot ${id},Château Talbot,3,45`,
        `1002,White - Sparkling,1001,Brut ${id},Bollinger,2,38.5`,
      ].join('\n'));
      // CellarTracker's own names are recognized.
      await expect(importDialog(page).getByTestId('csv-required-summary')).toHaveText(/Nom, producteur et catégorie sont renseignés/);
      await confirmImport(page, 'Importer 5 bouteilles');

      await expect(page.getByText('Importé : 5 bouteilles · 2 vins')).toBeVisible();
      await expect(importDialog(page)).toBeHidden();
      await expect(page.getByText(`Talbot ${id}`).first()).toBeVisible();
      await expect(page.getByText(`Brut ${id}`).first()).toBeVisible();
      await expect(page.getByTestId('import-file-empty')).toHaveCount(0);
    } finally {
      await cleanUp(page.request, id);
    }
  });

  test('FEAT-116-AC2: a page with bottles has the import in its header, on a computer and behind « Plus d\'actions » on a phone', async ({ page }) => {
    const id = stamp();
    try {
      await okData(await page.request.post('/api/inventory', { data: { category: 'cigar', name: `Robusto ${id}`, producer: 'E2E Habanos', quantity: 1 } }));
      await onlyMine(page, '/api/products', id);
      await page.goto('/cigars');
      await page.getByTestId('import-file-header').click();
      await expect(importDialog(page).getByText('Choisir un fichier CSV')).toBeVisible();
      await importDialog(page).getByRole('button', { name: 'Annuler' }).click();
      await expect(importDialog(page)).toBeHidden();

      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByTestId('import-file-header')).toBeHidden();
      await page.getByRole('button', { name: 'Plus d\'actions' }).click();
      await expect(page.getByRole('menuitem', { name: 'Comptage' })).toBeVisible();
      await page.getByRole('menuitem', { name: 'Importer un fichier' }).click();
      await expect(importDialog(page).getByText('Choisir un fichier CSV')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally {
      await cleanUp(page.request, id);
    }
  });

  test('FEAT-116-AC3: a member without a cellar imports a file naming two cellars, and the cellars page shows them', async ({ page }) => {
    const id = stamp();
    try {
      await onlyMine(page, '/api/cellars', id);
      await page.goto('/cellars');
      await expect(page.getByText('Votre fichier peut nommer vos caves', { exact: false })).toBeVisible();
      await page.getByTestId('import-file-empty').click();
      await sendFile(page, [
        'Nom;Producteur;Catégorie;Quantité;Cave',
        `Gloria ${id};Château Gloria;Vin;4;Cuisine ${id}`,
        `Krug ${id};Krug;Bulles;2;Garage ${id}`,
      ].join('\n'));
      await confirmImport(page, 'Importer 6 bouteilles');

      await expect(page.getByText(`Cuisine ${id}`).first()).toBeVisible();
      await expect(page.getByText(`Garage ${id}`).first()).toBeVisible();
      const cellars = (await okData<Cellar[]>(await page.request.get('/api/cellars'))).filter((cellar) => cellar.name.includes(id));
      const families = await familiesNamed(page.request, id);
      const bottlesIn = (cellarId: string) => families.flatMap((family) => family.items).filter((unit) => unit.cellarId === cellarId)
        .reduce((n, unit) => n + unit.quantity, 0);
      expect(cellars.map((cellar) => [cellar.name, bottlesIn(cellar.id)]).sort()).toEqual([[`Cuisine ${id}`, 4], [`Garage ${id}`, 2]]);
    } finally {
      await cleanUp(page.request, id);
    }
  });

  test('FEAT-116-AC4: a « Cuvée perso » column matched to the name makes the file importable, its wines named from it', async ({ page }) => {
    const id = stamp();
    try {
      await onlyMine(page, '/api/products', id);
      await page.goto('/bottles');
      await page.getByTestId('import-file-empty').click();
      await sendFile(page, ['Cuvée perso;Producteur;Catégorie;Quantité', `Clos ${id};Domaine E2E;Vin;2`].join('\n'));

      const dialog = importDialog(page);
      await expect(dialog.getByText('Il manque une colonne pour le nom.')).toBeVisible();
      await expect(dialog.getByTestId('csv-confirm-reason')).toHaveText('Associez une colonne au nom pour continuer.');
      await expect(dialog.getByTestId('csv-import-confirm')).toHaveAttribute('aria-disabled', 'true');

      // From the keyboard: a click makes Playwright scroll the trigger into view, and an open Select closes when its window scrolls.
      await dialog.getByRole('button', { name: /Information de la colonne « Cuvée perso »/ }).press('Enter');
      const nameOption = page.getByRole('option', { name: 'Nom *', exact: true });
      await expect(nameOption).toBeVisible();
      await nameOption.click();

      await expect(dialog.getByTestId('csv-column-0')).toContainText('Choisie');
      await expect(dialog.getByTestId('csv-counters')).toContainText('2 bouteilles');
      await expect(dialog.getByTestId('csv-import-confirm')).not.toHaveAttribute('aria-disabled', 'true');
      await confirmImport(page, 'Importer 2 bouteilles');

      const [family, ...others] = await familiesNamed(page.request, id);
      expect(others).toEqual([]);
      expect(family.name).toBe(`Clos ${id}`);
    } finally {
      await cleanUp(page.request, id);
    }
  });

  // On a real database: the price of the column chosen last is the one written.
  test('FEAT-116-AC5: the price comes from the column chosen last, the first one ignored', async ({ page }) => {
    const id = stamp();
    const api = page.request;
    try {
      const csv = [`Nom;Producteur;Catégorie;Prix d'achat;Prix payé`, `Lafon ${id};Domaine E2E;Vin;10;12`].join('\n');
      const preview = await okData<{ valid: unknown[]; columns: Array<{ field: string | null; state: string }> }>(await api.post('/api/import/csv/preview', {
        multipart: {
          file: { name: 'cave.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8') },
          choices: JSON.stringify([{ column: 4, field: 'purchasePrice' }]),
        },
      }));
      expect(preview.columns.slice(3).map(({ field, state }) => [field, state])).toEqual([[null, 'ignored'], ['purchasePrice', 'chosen']]);
      await okData(await api.post('/api/import/csv/confirm', { data: { rows: preview.valid, cellarId: null, choices: [] } }));

      const [family] = await familiesNamed(api, id);
      expect(family.items.map((unit) => unit.purchasePrice)).toEqual([12]);
    } finally {
      await cleanUp(api, id);
    }
  });

  test('FEAT-116-AC6: a guest sees no import; offline, a member sees it unavailable with the reason', async ({ page, browser, context }) => {
    const id = stamp();
    const api = page.request;
    let shareId: string | null = null;
    const guestCtx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    try {
      const cellar = await okData<Cellar>(await api.post('/api/cellars', { data: { name: `E2E FEAT-116 ${id}`, columns: 3, rows: 3 } }));
      await okData(await api.post('/api/inventory', { data: { category: 'wine', name: `Partagé ${id}`, producer: 'E2E', cellarId: cellar.id } }));
      const share = await okData<{ id: string; token: string }>(await api.post('/api/shares', {
        data: { label: `E2E FEAT-116 ${id}`, cellarIds: [cellar.id], collectionIds: [], hidePrices: false },
      }));
      shareId = share.id;

      const guest = await guestCtx.newPage();
      await guest.goto(`/guest/${share.token}`, { waitUntil: 'networkidle' });
      await expect(guest.getByText(`Partagé ${id}`).first()).toBeVisible();
      await expect(guest.getByText('Importer un fichier')).toHaveCount(0);
      await expect(guest.getByRole('button', { name: 'Plus d\'actions' })).toHaveCount(0);

      await onlyMine(page, '/api/products', id);
      await page.goto('/bottles');
      const entry = page.getByTestId('import-file-header');
      await expect(entry).toBeVisible();
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await expect(entry).toHaveAttribute('aria-disabled', 'true');
      await entry.focus();
      await expect(page.getByText('L\'import a besoin du réseau').first()).toBeAttached();
      await entry.click({ force: true });
      await expect(importDialog(page)).toHaveCount(0);
    } finally {
      await context.setOffline(false);
      if (shareId) await api.delete(`/api/shares/${shareId}`).catch(() => {});
      await guestCtx.close();
      await cleanUp(api, id);
    }
  });
});
