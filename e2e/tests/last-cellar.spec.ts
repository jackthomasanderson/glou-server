import { test, expect, type APIRequestContext, type APIResponse, type Locator, type Page } from '@playwright/test';

/**
 * FEAT-118 (#1045, ux-ui.md §10.4.1): the add form offers the cellar of the
 * last add made on this device — one for the bottles, one for the cigars —
 * kept after the app is closed, never on another device; the context (the
 * cellar's page, the wine's latest line) wins. Shared instance: every wine
 * and cellar created here is removed at the end.
 */

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e4)}`;

async function okData<T>(res: APIResponse): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  return ((await res.json()) as { data: T }).data;
}

type Unit = { id: string; productId: string; cellarId: string | null };

const newCellar = async (api: APIRequestContext, name: string, type?: 'HUMIDOR') =>
  okData<{ id: string; name: string }>(await api.post('/api/cellars', { data: { name, ...(type ? { type } : {}) } }));

const cellarField = (dialog: Locator) => dialog.getByRole('button', { name: /Caves/ });

/**
 * Picks by typing the name in the open list, then Enter: the shared instance
 * has many cellars, and a click on an option far down the list missed it
 * while the list scrolled and redrew it. Enter validates the option that has
 * the focus when it is pressed, so each step waits for the focus: the list
 * must have it before the name is typed (keys typed earlier are lost), and the
 * typed option must have it before Enter (else the list closes on the option
 * already selected, "Aucune cave"). On a slow machine one of the two can fail:
 * the pick starts again from a closed list, and the field's text, checked
 * after Enter, is the proof of the pick.
 */
async function pickCellar(page: Page, dialog: Locator, name: string) {
  const focusedOption = page.locator('[role="listbox"] [role="option"]:focus');
  await expect(async () => {
    if (!(await page.getByRole('listbox').isVisible())) await cellarField(dialog).click();
    await expect(focusedOption).toHaveCount(1, { timeout: 3_000 });
    await page.keyboard.type(name);
    await expect(focusedOption).toContainText(name, { timeout: 3_000 });
    await page.keyboard.press('Enter');
    await expect(cellarField(dialog)).toContainText(name, { timeout: 3_000 });
  }).toPass({ timeout: 40_000 });
}

async function openAddForm(page: Page, path: '/bottles' | '/cigars') {
  await page.goto(path);
  await page.getByTestId('inventory-add-button').click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('inventory-form-submit') });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Adds one wine through the full form, in the cellar shown (or `pick`): answers the line saved. */
async function addWine(page: Page, dialog: Locator, name: string, pick?: string): Promise<Unit> {
  // The cellar first: once the producer is typed, its suggestions open when
  // the server answers (late on a slow machine), keep the focus and take the
  // keys typed for the cellar's list.
  if (pick) await pickCellar(page, dialog, pick);
  await dialog.getByTestId('inventory-name-input').fill(name);
  await dialog.getByTestId('inventory-producer-input').fill('E2E Domaine FEAT-118');
  const created = page.waitForResponse((r) => /\/api\/inventory\/?$/.test(r.url()) && r.request().method() === 'POST');
  await dialog.getByTestId('inventory-form-submit').click();
  const res = await created;
  expect(res.status(), await res.text()).toBe(201);
  await expect(dialog).toBeHidden();
  return (await res.json()).data as Unit;
}

test.describe('FEAT-118 — the last cellar, remembered on this device', () => {
  const products: string[] = [];
  const cellars: string[] = [];

  // The context's client: the first test closes its page (the app closed, AC2).
  test.afterEach(async ({ context }) => {
    for (const id of products.splice(0)) await context.request.delete(`/api/products/${id}`).catch(() => {});
    for (const id of cellars.splice(0)) await context.request.delete(`/api/cellars/${id}`).catch(() => {});
  });

  test('FEAT-118-AC1 FEAT-118-AC2 FEAT-118-AC3 FEAT-118-AC6: offered again, kept after reopening, replaced by the next choice, never on another device', async ({ page, browser }) => {
    const api = page.request;
    const s = stamp();
    const garage = await newCellar(api, `E2E Garage ${s}`);
    const kitchen = await newCellar(api, `E2E Cuisine ${s}`);
    cellars.push(garage.id, kitchen.id);

    // AC6: nothing added on this browser yet — "Aucune cave", as before.
    let dialog = await openAddForm(page, '/bottles');
    await expect(cellarField(dialog)).toContainText('Aucune cave');

    // AC1: an add in "Garage", then the form again: "Garage".
    const first = await addWine(page, dialog, `E2E Last cellar A ${s}`, garage.name);
    products.push(first.productId);
    expect(first.cellarId).toBe(garage.id);
    await page.getByTestId('inventory-add-button').click();
    dialog = page.getByRole('dialog').filter({ has: page.getByTestId('inventory-form-submit') });
    await expect(cellarField(dialog)).toContainText(garage.name);
    // An ordinary value: no "last used" mention next to it.
    await expect(dialog.getByText(/derni[eè]re utilis/i)).toHaveCount(0);
    await dialog.getByTestId('inventory-form-cancel').click();
    await expect(dialog).toBeHidden();

    // AC2: the app closed and opened again (a new page load): still "Garage".
    await page.close();
    const reopened = await page.context().newPage();
    dialog = await openAddForm(reopened, '/bottles');
    await expect(cellarField(dialog)).toContainText(garage.name);

    // AC3: "Cuisine" picked instead: saved there, and offered next time.
    const second = await addWine(reopened, dialog, `E2E Last cellar B ${s}`, kitchen.name);
    products.push(second.productId);
    expect(second.cellarId).toBe(kitchen.id);
    await reopened.getByTestId('inventory-add-button').click();
    dialog = reopened.getByRole('dialog').filter({ has: reopened.getByTestId('inventory-form-submit') });
    await expect(cellarField(dialog)).toContainText(kitchen.name);

    // AC6: the same member on another device (another browser profile): nothing offered.
    const otherDevice = await browser.newContext({ storageState: './.auth/user.json', locale: 'fr-FR' });
    try {
      const other = await otherDevice.newPage();
      const otherDialog = await openAddForm(other, '/bottles');
      await expect(cellarField(otherDialog)).toContainText('Aucune cave');
    } finally {
      await otherDevice.close();
    }
  });

  test('FEAT-118-AC4: "Ajouter des bouteilles" offers the memory only without the wine\'s latest line or the cellar\'s page', async ({ page }) => {
    const api = page.request;
    const s = stamp();
    const garage = await newCellar(api, `E2E Garage ${s}`);
    const kitchen = await newCellar(api, `E2E Cuisine ${s}`);
    const wineCellar = await newCellar(api, `E2E Cave à vin ${s}`);
    cellars.push(garage.id, kitchen.id, wineCellar.id);

    // "Garage" remembered on this device.
    const dialog = await openAddForm(page, '/bottles');
    const remembered = await addWine(page, dialog, `E2E Last cellar memo ${s}`, garage.name);
    products.push(remembered.productId);

    // A wine whose latest line has no cellar: no hint, "Garage" offered.
    const noCellar = await okData<Unit>(await api.post('/api/inventory', {
      data: { category: 'wine', name: `E2E Last cellar none ${s}`, producer: 'E2E Domaine FEAT-118', quantity: 1 },
    }));
    products.push(noCellar.productId);
    await page.goto(`/bottles?scan=${encodeURIComponent(noCellar.productId)}`);
    let drawer = page.getByRole('dialog').filter({ has: page.locator('#inventory-detail-title') });
    await drawer.getByTestId('add-units-button').click();
    let add = page.getByRole('dialog').filter({ has: page.getByTestId('add-units-submit') });
    await expect(cellarField(add)).toContainText(garage.name);
    await add.getByTestId('add-units-cancel').click();
    await expect(add).toBeHidden();

    // A wine whose latest line is in "Cuisine": "Cuisine".
    const inKitchen = await okData<Unit>(await api.post('/api/inventory', {
      data: { category: 'wine', name: `E2E Last cellar kitchen ${s}`, producer: 'E2E Domaine FEAT-118', quantity: 2, cellarId: kitchen.id },
    }));
    products.push(inKitchen.productId);
    await page.goto(`/bottles?scan=${encodeURIComponent(inKitchen.productId)}`);
    drawer = page.getByRole('dialog').filter({ has: page.locator('#inventory-detail-title') });
    await drawer.getByTestId('add-units-button').click();
    add = page.getByRole('dialog').filter({ has: page.getByTestId('add-units-submit') });
    await expect(cellarField(add)).toContainText(kitchen.name);
    await add.getByTestId('add-units-cancel').click();
    await expect(add).toBeHidden();

    // From the page of "Cave à vin": "Cave à vin".
    await okData(await api.post(`/api/products/${inKitchen.productId}/items`, { data: { quantity: 1, cellarId: wineCellar.id } }));
    await page.goto(`/cellars/${wineCellar.id}`);
    await page.getByRole('button', { name: 'Vue en cartes' }).click();
    await page.getByTestId('cellar-wine-card').filter({ hasText: `E2E Last cellar kitchen ${s}` }).click();
    drawer = page.getByRole('dialog').filter({ has: page.locator('#inventory-detail-title') });
    await drawer.getByTestId('add-units-button').click();
    add = page.getByRole('dialog').filter({ has: page.getByTestId('add-units-submit') });
    await expect(cellarField(add)).toContainText(wineCellar.name);
  });

  test('FEAT-118-AC5: the remembered cellar deleted — "Aucune cave", no error, another one can be chosen', async ({ page }) => {
    const api = page.request;
    const s = stamp();
    const garage = await newCellar(api, `E2E Garage ${s}`);
    const kitchen = await newCellar(api, `E2E Cuisine ${s}`);
    cellars.push(kitchen.id);

    let dialog = await openAddForm(page, '/bottles');
    const added = await addWine(page, dialog, `E2E Last cellar gone ${s}`, garage.name);
    products.push(added.productId);
    const removed = await api.delete(`/api/cellars/${garage.id}`);
    expect(removed.ok(), await removed.text()).toBe(true);

    dialog = await openAddForm(page, '/bottles');
    await expect(cellarField(dialog)).toContainText('Aucune cave');
    await expect(page.getByRole('alert').filter({ hasText: /cave/i })).toHaveCount(0);
    await pickCellar(page, dialog, kitchen.name);
    const next = await addWine(page, dialog, `E2E Last cellar after ${s}`);
    products.push(next.productId);
    expect(next.cellarId).toBe(kitchen.id);
  });

  test('FEAT-118-AC7: one memory for the bottles, one for the cigars; "Aucune cave" kept for its kind', async ({ page }) => {
    const api = page.request;
    const s = stamp();
    const garage = await newCellar(api, `E2E Garage ${s}`);
    const humidor = await newCellar(api, `E2E Humidor ${s}`, 'HUMIDOR');
    cellars.push(garage.id, humidor.id);

    // A wine in "Garage".
    let dialog = await openAddForm(page, '/bottles');
    const wine = await addWine(page, dialog, `E2E Last cellar wine ${s}`, garage.name);
    products.push(wine.productId);

    // A cigar in the humidor.
    dialog = await openAddForm(page, '/cigars');
    await pickCellar(page, dialog, humidor.name);
    await dialog.getByTestId('inventory-name-input').fill(`E2E Last cellar Robusto ${s}`);
    await dialog.getByTestId('inventory-producer-input').fill('E2E Habanos');
    await dialog.getByTestId('cigar-quantity-input').fill('1');
    await dialog.getByTestId('cigars-per-box-input').fill('10');
    const created = page.waitForResponse((r) => /\/api\/inventory\/?$/.test(r.url()) && r.request().method() === 'POST');
    await dialog.getByTestId('inventory-form-submit').click();
    const res = await created;
    expect(res.status(), await res.text()).toBe(201);
    products.push(((await res.json()).data as Unit).productId);
    await expect(dialog).toBeHidden();

    // Each kind offers its own.
    dialog = await openAddForm(page, '/bottles');
    await expect(cellarField(dialog)).toContainText(garage.name);
    dialog = await openAddForm(page, '/cigars');
    await expect(cellarField(dialog)).toContainText(humidor.name);

    // A wine added in "Aucune cave": the next wine offers "Aucune cave", the cigars still their humidor.
    dialog = await openAddForm(page, '/bottles');
    const none = await addWine(page, dialog, `E2E Last cellar no cellar ${s}`, 'Aucune cave');
    products.push(none.productId);
    expect(none.cellarId).toBeNull();
    dialog = await openAddForm(page, '/bottles');
    await expect(cellarField(dialog)).toContainText('Aucune cave');
    dialog = await openAddForm(page, '/cigars');
    await expect(cellarField(dialog)).toContainText(humidor.name);
  });
});
