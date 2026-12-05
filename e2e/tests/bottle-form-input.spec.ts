import { test, expect, type Route } from '@playwright/test';

/**
 * #706: the bottle form rewrote what the user typed. "24.05" became "245"
 * (a 0 right after the decimal separator could not be typed), "Pinot Noir,
 * Gamay" lost its spaces and commas, the selected "Aucune cave" showed a
 * blank field, and a peak window ending before it starts was saved as is.
 *
 * Typed key by key (`pressSequentially`), since the bug lived in the
 * re-render after each keystroke, which a single `fill` skips.
 */
test('the bottle form keeps what is typed and refuses a reversed peak window', async ({ page }) => {
  const name = `E2E #706 ${Date.now()}`;
  let id: string | undefined;

  try {
    await page.goto('/bottles');
    await page.getByTestId('inventory-add-button').click();
    const dialog = page.getByRole('dialog');

    await dialog.getByTestId('inventory-name-input').fill(name);
    await dialog.getByTestId('inventory-producer-input').fill('E2E Domaine');

    // The default cellar choice is shown in the trigger, not a blank field
    // (the hidden native <option> always held the text, hence the slot).
    await expect(dialog.locator('[data-slot="value"]', { hasText: 'Aucune cave' })).toBeVisible();

    // Peak window 2035 → 2028: refused inline once the field is left.
    const peakFrom = dialog.getByLabel('Début', { exact: true });
    const peakTo = dialog.getByLabel('Fin', { exact: true });
    await peakFrom.pressSequentially('2035');
    await peakTo.pressSequentially('2028');
    await peakTo.blur();
    const peakError = dialog.getByText('La fin de la fenêtre de dégustation ne peut pas précéder son début');
    await expect(peakError).toBeVisible();

    await dialog.getByRole('button', { name: 'Afficher les compléments' }).click();

    // #471: the price of one bottle sits with the number of bottles.
    const price = dialog.getByLabel("Prix d'une bouteille");
    await price.pressSequentially('24.05');
    await expect(price).toHaveValue('24.05');
    // The French keystrokes of the report. A number field only takes the
    // browser locale's separator (this Chromium dropped the comma: 2405), so
    // decimal fields are text fields taking either one.
    const estimated = dialog.getByLabel("Valeur estimée d'une bouteille");
    await estimated.pressSequentially('24,05');
    await expect(estimated).toHaveValue('24,05');

    const grapes = dialog.getByLabel('Cépages');
    await grapes.pressSequentially('Pinot Noir, Gamay');
    await expect(grapes).toHaveValue('Pinot Noir, Gamay');

    // Saving with the reversed window sends nothing: any POST is recorded
    // (and aborted) during a grace period after the click.
    let posted = 0;
    const recordPost = async (route: Route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      posted++;
      await route.abort();
    };
    await page.route(/\/api\/inventory\/?$/, recordPost);
    await dialog.getByTestId('inventory-form-submit').click();
    await page.waitForTimeout(1000);
    expect(posted).toBe(0);
    await expect(peakError).toBeVisible();
    await page.unroute(/\/api\/inventory\/?$/, recordPost);

    await peakTo.fill('2040');
    await expect(peakError).toBeHidden();

    const created = page.waitForResponse(
      (r) => /\/api\/inventory\/?$/.test(r.url()) && r.request().method() === 'POST',
    );
    await dialog.getByTestId('inventory-form-submit').click();
    const res = await created;
    expect(res.status(), await res.text()).toBe(201);
    const item = (await res.json()).data as {
      id: string;
      purchasePrice: number | string;
      estimatedValue: number | string;
      grapeVarieties: string[];
      cellarId: string | null;
      peakMaturityFrom: number;
      peakMaturityTo: number;
    };
    id = item.id;
    expect(Number(item.purchasePrice)).toBe(24.05);
    expect(Number(item.estimatedValue)).toBe(24.05);
    expect(item.grapeVarieties).toEqual(['Pinot Noir', 'Gamay']);
    expect(item.cellarId).toBeNull();
    expect([item.peakMaturityFrom, item.peakMaturityTo]).toEqual([2035, 2040]);
  } finally {
    if (id) await page.request.delete(`/api/inventory/${id}`);
  }
});

// The API refuses it too, for any client (#706).
test('the API refuses a peak window that ends before it starts', async ({ page }) => {
  const api = page.request;
  const res = await api.post('/api/inventory', {
    data: { category: 'wine', name: `E2E #706 API ${Date.now()}`, producer: 'E2E Domaine', peakMaturityFrom: 2035, peakMaturityTo: 2028 },
  });
  expect(res.status(), await res.text()).toBe(400);

  const ok = await api.post('/api/inventory', {
    data: { category: 'wine', name: `E2E #706 API ${Date.now()}`, producer: 'E2E Domaine', peakMaturityFrom: 2035, peakMaturityTo: 2040 },
  });
  expect(ok.status(), await ok.text()).toBe(201);
  const id = (await ok.json()).data.id as string;
  try {
    // Moving only the end before the stored start is refused as well.
    const patch = await api.patch(`/api/inventory/${id}`, { data: { peakMaturityTo: 2030 } });
    expect(patch.status(), await patch.text()).toBe(400);
  } finally {
    await api.delete(`/api/inventory/${id}`);
  }
});

/**
 * Recette #471 (lot RD points 1-2): "202" refused, then corrected to 2020,
 * kept "must be at least 1800" and the save was blocked; the form then
 * reopened with what was typed. The message goes as the field is typed in
 * again (no blur here), the save goes through, and a form thrown away with
 * « Annuler » reopens empty.
 */
test('a corrected vintage clears its message and saves; a discarded entry reopens empty', async ({ page }) => {
  const name = `E2E RD vintage ${Date.now()}`;
  let id: string | undefined;
  try {
    await page.goto('/bottles');
    await page.getByTestId('inventory-add-button').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByTestId('inventory-name-input').fill(name);
    await dialog.getByTestId('inventory-producer-input').fill('E2E Domaine');
    const vintage = dialog.getByLabel('Millésime');
    await vintage.pressSequentially('202');
    await dialog.getByTestId('inventory-form-submit').click();
    const rangeError = dialog.getByText(`Entre 1800 et ${new Date().getFullYear()}`);
    await expect(rangeError).toBeVisible();
    await expect(vintage).toBeFocused();

    await vintage.press('End');
    await vintage.pressSequentially('0');
    await expect(vintage).toHaveValue('2020');
    await expect(rangeError).toBeHidden();

    const created = page.waitForResponse(
      (r) => /\/api\/inventory\/?$/.test(r.url()) && r.request().method() === 'POST',
    );
    await dialog.getByTestId('inventory-form-submit').click();
    const res = await created;
    expect(res.status(), await res.text()).toBe(201);
    id = (await res.json()).data.id as string;
    expect((await res.json()).data.vintage).toBe(2020);
    await expect(dialog).toBeHidden();

    // Typed, then thrown away: nothing of it comes back.
    await page.getByTestId('inventory-add-button').click();
    await dialog.getByTestId('inventory-name-input').fill('Brouillon');
    await vintage.pressSequentially('2019');
    await dialog.getByTestId('inventory-form-cancel').click();
    await page.getByRole('button', { name: 'Abandonner' }).click();
    await expect(dialog).toBeHidden();
    await page.getByTestId('inventory-add-button').click();
    await expect(dialog.getByTestId('inventory-name-input')).toHaveValue('');
    await expect(vintage).toHaveValue('');
  } finally {
    if (id) await page.request.delete(`/api/inventory/${id}`);
  }
});
