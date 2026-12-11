import { test, expect, type APIRequestContext, type APIResponse, type Page, type Route } from '@playwright/test';
import { creds } from './_helpers';

/**
 * FEAT-121 (ux-ui.md §10.16): completing a sheet from a source. The lookups
 * are answered by the test, not by Vivino (the suite never reaches an outside
 * site, and a page of Vivino may change): this covers what the member sees
 * and what is written — the review screen, the mentions, the readings kept
 * apart, the photo that cannot be stored, the offline reason, the automatic
 * lookup of the add form. Shared instance: every wine created here is removed.
 */

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e4)}`;
const PAGE_URL = 'https://www.vivino.com/w/e2e-feat-121';

async function okData<T>(res: APIResponse): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()).data as T;
}

const proposal = (withPhoto = false) => ({
  source: 'vivino', sourceUrl: PAGE_URL, siteName: 'Vivino', readAt: '2026-12-04T10:00:00.000Z',
  fields: { region: 'Margaux', appellation: 'Margaux', alcoholDegree: 13.5 },
  ...(withPhoto ? { photo: { url: 'https://images.vivino.com/e2e.png' } } : {}),
  vivinoRating: { rating: 4.2, ratingCount: 1234 },
  seenPrice: { amount: 18, currency: 'EUR' },
  vivinoTaste: { structure: { intensity: 0.9 }, flavorGroups: ['oak', 'red_fruit'] },
});

/** Vivino answering `body` (or the error code) to every lookup. */
async function stubVivino(page: Page, answer: { data: unknown } | { error: string; status: number }) {
  await page.route('**/api/enrichment/vivino/lookup', (route: Route) =>
    'error' in answer
      ? route.fulfill({ status: answer.status, json: { error: answer.error } })
      : route.fulfill({ json: answer }));
}

type Created = { productId: string };
const newWine = async (page: Page, name: string, extra: Record<string, unknown> = {}) =>
  okData<Created>(await page.request.post('/api/inventory', {
    data: { category: 'wine', name, producer: 'E2E Château FEAT-121', vintage: 2015, ...extra },
  }));

const openDrawer = async (page: Page, productId: string, name: string) => {
  await page.goto(`/bottles?scan=${encodeURIComponent(productId)}`);
  const drawer = page.getByRole('dialog').filter({ has: page.locator('#inventory-detail-title') });
  await expect(drawer.locator('#inventory-detail-title')).toHaveText(name);
  return drawer;
};

const reviewOf = (page: Page) => page.getByRole('dialog').filter({ has: page.getByTestId('review-count') });

test.describe('FEAT-121 — complete a sheet from a source', () => {
  const products: string[] = [];

  // The administrator's switches (off on a new instance) are really turned on: the
  // server refuses a value tagged with a source that is off. Restored at the end.
  const setSources = (api: APIRequestContext, on: boolean) =>
    api.put('/api/admin/config/enrichment', { data: { enrichmentVivinoEnabled: on, enrichmentLinkEnabled: on, password: creds().password } });
  test.beforeAll(async ({ playwright, baseURL }) => {
    const api = await playwright.request.newContext({ baseURL, storageState: './.auth/user.json' });
    await okData(await setSources(api, true));
    await api.dispose();
  });
  test.afterAll(async ({ playwright, baseURL }) => {
    const api = await playwright.request.newContext({ baseURL, storageState: './.auth/user.json' });
    await setSources(api, false);
    await api.dispose();
  });
  test.afterEach(async ({ context }) => {
    for (const id of products.splice(0)) await context.request.delete(`/api/products/${id}`).catch(() => {});
  });

  test('FEAT-121-AC2 AC3: the empty field is pre-checked, the filled one is not; only the checked rows are written, with their mention and the readings apart', async ({ page }) => {
    const name = `E2E Vivino ${stamp()}`;
    const wine = await newWine(page, name, { region: 'Graves' });
    products.push(wine.productId);
    await stubVivino(page, { data: proposal() });
    const outside: string[] = [];
    page.on('request', (request) => { if (/vivino\.com/.test(new URL(request.url()).host)) outside.push(request.url()); });

    const drawer = await openDrawer(page, wine.productId, name);
    await drawer.getByRole('button', { name: 'Compléter depuis Vivino' }).click();

    const review = reviewOf(page);
    await expect(review).toBeVisible();
    const region = review.getByTestId('review-row-region').getByRole('checkbox');
    const degree = review.getByTestId('review-row-alcoholDegree').getByRole('checkbox');
    await expect(region).not.toBeChecked();
    await expect(degree).toBeChecked();
    // #1141: the member is not in expert mode, so their form has no Appellation field: none is proposed.
    await expect(review.getByTestId('review-row-appellation')).toHaveCount(0);
    // Rating, price and taste are kept apart, empty on the sheet: pre-checked.
    await expect(review.getByTestId('review-row-rating').getByRole('checkbox')).toBeChecked();

    await region.check();
    await review.getByRole('button', { name: /^Appliquer/ }).click();
    await expect(review).toBeHidden();

    // The sheet says where each value comes from, as a link to the page.
    const sheet = drawer.getByTestId('family-sheet');
    await expect(sheet).toContainText('Margaux');
    await expect(sheet.getByTestId('field-source-enrichment-vivino').first()).toHaveAttribute('href', PAGE_URL);
    // « Sur Vivino » and « Goût selon Vivino » stand apart, with the reading date.
    await expect(drawer.getByTestId('on-vivino')).toContainText('lue le');
    await expect(drawer.getByTestId('on-vivino')).toContainText('Ne compte pas dans la valeur de votre cave.');
    await expect(drawer.getByTestId('vivino-taste')).toContainText('Corps');

    const saved = await okData<{ region: string; appellation: string | null; alcoholDegree: number; vivinoRating: number; fieldSources: Record<string, unknown> }>(
      await page.request.get(`/api/products/${wine.productId}`));
    expect(saved.region).toBe('Margaux');
    expect(saved.alcoholDegree).toBe(13.5);
    expect(saved.appellation).toBeNull();
    expect(saved.vivinoRating).toBe(4.2);
    expect(saved.fieldSources.region).toMatchObject({ source: 'enrichment', provider: 'vivino', url: PAGE_URL });
    // The browser never loaded anything from the source.
    expect(outside).toEqual([]);
  });

  test('FEAT-121-AC2: « Annuler » writes nothing', async ({ page }) => {
    const name = `E2E Vivino cancel ${stamp()}`;
    const wine = await newWine(page, name);
    products.push(wine.productId);
    await stubVivino(page, { data: proposal() });
    const drawer = await openDrawer(page, wine.productId, name);
    await drawer.getByRole('button', { name: 'Compléter depuis Vivino' }).click();
    await reviewOf(page).getByRole('button', { name: 'Annuler' }).click();
    await expect(reviewOf(page)).toBeHidden();
    const saved = await okData<{ region: string | null; vivinoRating: number | null }>(await page.request.get(`/api/products/${wine.productId}`));
    expect(saved.region ?? null).toBeNull();
    expect(saved.vivinoRating ?? null).toBeNull();
  });

  test('FEAT-121-AC8: a source that finds nothing says so under the buttons, and the sheet is unchanged', async ({ page }) => {
    const name = `E2E Vivino none ${stamp()}`;
    const wine = await newWine(page, name);
    products.push(wine.productId);
    await stubVivino(page, { error: 'ENRICHMENT_NO_MATCH', status: 404 });
    const drawer = await openDrawer(page, wine.productId, name);
    await drawer.getByRole('button', { name: 'Compléter depuis Vivino' }).click();
    await expect(drawer.getByTestId('enrichment-notice')).toContainText('Aucune fiche Vivino ne correspond assez à ce vin.');
    await expect(drawer.getByTestId('enrichment-notice')).toContainText("La fiche n'a pas changé.");
  });

  test('FEAT-121-AC6: when the photo cannot be stored, the other checked fields are applied and the message stays', async ({ page }) => {
    const name = `E2E Vivino photo ${stamp()}`;
    const wine = await newWine(page, name);
    products.push(wine.productId);
    await stubVivino(page, { data: proposal(true) });
    await page.route('**/api/enrichment/photo-preview**', (route) => route.fulfill({ status: 404, body: '' }));
    await page.route('**/api/enrichment/photo', (route) => route.fulfill({ status: 502, json: { error: 'ENRICHMENT_PHOTO_FAILED' } }));
    const drawer = await openDrawer(page, wine.productId, name);
    await drawer.getByRole('button', { name: 'Compléter depuis Vivino' }).click();
    const review = reviewOf(page);
    // The preview cannot be shown: a text frame replaces it, the box stays usable.
    await expect(review.getByText('Aperçu de la photo indisponible')).toBeVisible();
    await expect(review.getByTestId('review-row-photo').getByRole('checkbox')).toBeChecked();
    await review.getByRole('button', { name: /^Appliquer/ }).click();
    await expect(drawer.getByTestId('enrichment-notice')).toContainText("La photo n'a pas pu être récupérée.");
    const saved = await okData<{ region: string }>(await page.request.get(`/api/products/${wine.productId}`));
    expect(saved.region).toBe('Margaux');
  });

  test('FEAT-121-AC10: offline, the buttons stay visible, disabled, with the reason written', async ({ page, context }) => {
    const name = `E2E Vivino offline ${stamp()}`;
    const wine = await newWine(page, name);
    products.push(wine.productId);
    await stubVivino(page, { data: proposal() });
    const drawer = await openDrawer(page, wine.productId, name);
    await expect(drawer.getByRole('button', { name: 'Compléter depuis Vivino' })).toBeVisible();
    await context.setOffline(true);
    try {
      await expect(drawer.getByText('Cette recherche a besoin du réseau').first()).toBeVisible();
      await expect(drawer.getByRole('button', { name: 'Compléter depuis Vivino' })).toHaveAttribute('aria-disabled', 'true');
      await expect(drawer.getByRole('button', { name: 'Compléter depuis un lien' })).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });

  test('FEAT-121-AC4 AC5: the add form looks Vivino up by itself, offers the proposals, and saving never waits', async ({ page }) => {
    await stubVivino(page, { data: proposal() });
    const name = `E2E Vivino auto ${stamp()}`;
    await page.goto('/bottles');
    await page.getByTestId('inventory-add-button').click();
    const form = page.getByRole('dialog').filter({ has: page.getByTestId('inventory-form-submit') });
    await form.getByTestId('inventory-name-input').fill(name);
    await form.getByTestId('inventory-producer-input').fill('E2E Château FEAT-121');
    const hint = form.getByTestId('enrichment-auto');
    await expect(hint).toContainText('Une fiche Vivino correspond.');

    // Nothing is written into the form without the review.
    await expect(form.getByLabel('Région')).toHaveValue('');
    await hint.getByRole('button', { name: 'Voir les propositions' }).click();
    const review = reviewOf(page);
    await expect(review).toBeVisible();
    await review.getByRole('button', { name: 'Annuler' }).click();
    await expect(review).toBeHidden();

    // Changing the name takes the proposal back at once.
    await form.getByTestId('inventory-name-input').fill(`${name} bis`);
    await expect(hint.getByRole('button', { name: 'Voir les propositions' })).toHaveCount(0);

    // Saving does not wait for the search, found or not.
    const created = page.waitForResponse((r) => /\/api\/inventory\/?$/.test(r.url()) && r.request().method() === 'POST');
    await form.getByTestId('inventory-form-submit').click();
    const res = await created;
    expect(res.status(), await res.text()).toBe(201);
    products.push(((await res.json()).data as Created).productId);
  });
});
