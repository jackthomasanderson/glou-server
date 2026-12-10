import { test, expect, type APIRequestContext, type APIResponse, type Locator, type Page } from '@playwright/test';
import { inventoryAddButton } from './_helpers';

/**
 * Recette n°5 ter of #847 and #867, measured in a real browser: the list of
 * cigars must not scroll sideways at 1280 px and more, its stock line wraps
 * between its parts only; a long field label of the add/edit form stays on
 * one line at 375 px; a long tasting title is shown whole. Shared inventory:
 * every family created here is put in the trash.
 */

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e4)}`;

async function okData<T>(res: APIResponse): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()).data as T;
}

type Unit = { id: string; productId: string };

async function cigar(api: APIRequestContext, name: string): Promise<Unit> {
  const boxes = await okData<Unit>(await api.post('/api/inventory', {
    data: { category: 'cigar', name, producer: 'Hoyo de Monterrey Fábrica de Tabacos', format: 'Robusto', leafOrigin: 'Cuba', cigarsPerBox: 25, quantity: 3 },
  }));
  // Single cigars too: the stock line reads "3 boîtes fermées · 4 à l'unité".
  await okData(await api.post(`/api/products/${boxes.productId}/items`, { data: { quantity: 4 } }));
  return boxes;
}

/** Labels of the open form that run over more than one line. */
async function wrappedLabels(form: Locator): Promise<string[]> {
  return form.locator('label[data-slot="label"]').evaluateAll((labels) => labels
    .filter((label) => {
      const style = getComputedStyle(label);
      const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
      return label.getBoundingClientRect().height > lineHeight * 1.5;
    })
    .map((label) => label.textContent ?? ''));
}

async function showOptionals(page: Page): Promise<Locator> {
  const form = page.getByRole('dialog').filter({ has: page.getByTestId('inventory-form-submit') });
  await form.getByRole('button', { name: 'Afficher les compléments' }).click();
  await expect(form.getByRole('button', { name: 'Masquer les compléments' })).toBeVisible();
  return form;
}

/**
 * #1084 (ux-ui.md §5.4): the visible controls of the page whose hit area is
 * under 44 × 44 px. The hit area is the control's box, grown by an absolutely
 * placed `::before`/`::after` layer when it has one (the invisible extension
 * of a small icon). Disabled controls and links inside a sentence (`display:
 * inline`, WCAG 2.5.8's exception) are left out; the skip link (1 px until
 * focused) and controls that cannot be pressed yet (`pointer-events: none`,
 * the hidden clear button of an empty field) too.
 */
async function smallTouchTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const selector = 'button, a[href], [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="option"], input[type="checkbox"], input[type="radio"], select';
    const px = (value: string) => (value.endsWith('px') ? parseFloat(value) : NaN);
    const small: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
      if (el.closest('[aria-hidden="true"], [inert], .tsqd-parent-container')) continue;
      if (el.matches(':disabled, [aria-disabled="true"]') || !el.checkVisibility({ visibilityProperty: true })) continue;
      const style = getComputedStyle(el);
      if (style.display === 'inline' || style.pointerEvents === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 && r.height <= 1) continue;
      let box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      for (const pseudo of ['::before', '::after']) {
        const cs = getComputedStyle(el, pseudo);
        if (cs.content === 'none' || cs.position !== 'absolute') continue;
        const w = px(cs.width), h = px(cs.height);
        if (!(w > 0 && h > 0)) continue;
        let cb: HTMLElement = el;
        while (cb.parentElement && getComputedStyle(cb).position === 'static') cb = cb.parentElement;
        const c = cb.getBoundingClientRect();
        const left = Number.isNaN(px(cs.left)) ? r.left : c.left + cb.clientLeft + px(cs.left);
        const top = Number.isNaN(px(cs.top)) ? r.top : c.top + cb.clientTop + px(cs.top);
        box = { left: Math.min(box.left, left), top: Math.min(box.top, top), right: Math.max(box.right, left + w), bottom: Math.max(box.bottom, top + h) };
      }
      const width = box.right - box.left, height = box.bottom - box.top;
      // Half a pixel of rounding: 44 px drawn can measure 43.98.
      if (width < 43.5 || height < 43.5) {
        const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 50);
        small.push(`${name} (${Math.round(width)}×${Math.round(height)})`);
      }
    }
    return small;
  });
}

test.describe('Layout fits its width (recette n°5 ter of #847)', () => {
  test('the list of cigars does not scroll sideways at 1280 and 1471 px', async ({ page }) => {
    const api = page.request;
    const name = `E2E 5ter Robusto Edición Limitada Gran Reserva ${stamp()}`;
    const { productId } = await cigar(api, name);
    try {
      await page.addInitScript(() => localStorage.setItem('glou:view-mode:inventory', 'list'));
      for (const width of [1280, 1471]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/cigars');
        const row = page.getByRole('row').filter({ hasText: name });
        await expect(row).toBeVisible();
        const overflow = await page.locator('table').first().evaluate((table) => {
          const wrapper = table.parentElement as HTMLElement;
          return { table: wrapper.scrollWidth - wrapper.clientWidth, page: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        });
        expect(overflow.table, `table overflow at ${width} px`).toBeLessThanOrEqual(0);
        expect(overflow.page, `page overflow at ${width} px`).toBeLessThanOrEqual(0);
        // Each part of the stock line stays whole on one line.
        const parts = row.getByTestId('family-stock-line').locator('span[aria-hidden="true"] > span');
        await expect(parts).toHaveText([/^3\s+boîtes fermées$/, /^4\s+à l'unité$/]);
        for (const lines of await parts.evaluateAll((spans) => spans.map((span) => span.getClientRects().length))) expect(lines).toBe(1);
      }
    } finally {
      await api.delete(`/api/products/${productId}`);
    }
  });

  test('no field label of the add and edit forms wraps at 375 px (#867)', async ({ page }) => {
    const api = page.request;
    const { productId } = await cigar(api, `E2E 5ter Siglo ${stamp()}`);
    try {
      await page.setViewportSize({ width: 375, height: 812 });
      // Adding a wine: alcohol degree, serving temperature, value of a bottle.
      await page.goto('/bottles');
      await inventoryAddButton(page).click();
      const addForm = await showOptionals(page);
      await expect(addForm.getByLabel("Degré d'alcool (%)")).toBeVisible();
      expect(await wrappedLabels(addForm)).toEqual([]);
      await addForm.getByTestId('inventory-form-cancel').click();
      await expect(addForm).toBeHidden();

      // Editing a cigar: its consumption reminder.
      await page.goto(`/cigars?scan=${encodeURIComponent(productId)}`);
      const drawer = page.getByRole('dialog').filter({ has: page.locator('#inventory-detail-title') });
      await drawer.getByRole('button', { name: 'Modifier', exact: true }).click();
      const editForm = await showOptionals(page);
      await expect(editForm.getByLabel('Rappel de consommation')).toBeVisible();
      expect(await wrappedLabels(editForm)).toEqual([]);
    } finally {
      await api.delete(`/api/products/${productId}`);
    }
  });

  test('the add form scrolls as a whole and shows the known-wine banner at 390 x 664 (#1037)', async ({ page }) => {
    const api = page.request;
    const name = `E2E 1037 Chinon Les Picasses Vieilles Vignes ${stamp()}`;
    const producer = 'Domaine Olga Raffault Et Fils';
    const { productId } = await okData<Unit>(await api.post('/api/inventory', {
      data: { category: 'wine', name, producer, vintage: 2020, quantity: 2 },
    }));
    try {
      await page.setViewportSize({ width: 390, height: 664 });
      await page.goto('/bottles');
      await inventoryAddButton(page).click();
      const form = page.getByRole('dialog').filter({ has: page.getByTestId('inventory-form-submit') });
      await expect(form.getByTestId('inventory-name-input')).toBeVisible();

      // The photo panel is part of the scrolled area: the sheet's body itself
      // scrolls (not only the fields beside a fixed photo, ~280 px high).
      const scroller = await form.getByTestId('inventory-name-input').evaluate((input) => {
        let node = input.parentElement;
        while (node && !['auto', 'scroll'].includes(getComputedStyle(node).overflowY)) node = node.parentElement;
        return node ? { overflowY: getComputedStyle(node).overflowY, height: node.clientHeight, scrolls: node.scrollHeight > node.clientHeight } : null;
      });
      const scrollerBox = () => form.getByTestId('inventory-name-input').evaluate((input) => {
        let node = input.parentElement;
        while (node && !['auto', 'scroll'].includes(getComputedStyle(node).overflowY)) node = node.parentElement;
        const r = node!.getBoundingClientRect();
        return { y: r.y, height: r.height };
      });
      expect(scroller, 'a scroll container around the fields').not.toBeNull();
      expect(scroller!.height).toBeGreaterThan(450);
      expect(scroller!.scrolls).toBe(true);

      // The banner appears under the name fields and is scrolled into view.
      await form.getByTestId('inventory-name-input').fill(name);
      await form.getByTestId('inventory-producer-input').fill(producer);
      await form.getByTestId('inventory-vintage-input').pressSequentially('2020', { delay: 50 });
      const banner = form.getByTestId('known-wine-banner');
      await expect(banner).toBeVisible();
      await expect(async () => {
        // Inside the scroll area's own box, not just the viewport: the header and the fixed footer cover the rest.
        const box = await banner.boundingBox();
        const area = await scrollerBox();
        expect(box).not.toBeNull();
        expect(box!.y).toBeGreaterThanOrEqual(area.y - 1);
        expect(box!.y + box!.height).toBeLessThanOrEqual(area.y + area.height + 1);
      }).toPass();
      // The wine's name wraps instead of being cut with an ellipsis.
      const cut = await banner.getByTestId('known-wine-match').locator('p').first()
        .evaluate((p) => p.scrollWidth > p.clientWidth);
      expect(cut).toBe(false);

      // The join dialog: its labels stay on one line.
      await banner.getByTestId('known-wine-add').click();
      const join = page.getByRole('dialog').filter({ has: page.getByTestId('add-units-quantity') });
      await expect(join).toBeVisible();
      expect(await wrappedLabels(join)).toEqual([]);
    } finally {
      await api.delete(`/api/products/${productId}`);
    }
  });

  test('a long tasting title is shown whole in the journal', async ({ page }) => {
    const api = page.request;
    const name = `E2E 5ter Cuvée Une au nom vraiment très long ${stamp()}`;
    const producer = 'Domaine des Très Longs Noms de la Recette';
    const bottle = await okData<Unit>(await api.post('/api/inventory', { data: { category: 'wine', name, producer } }));
    try {
      await okData(await api.post('/api/tastings', { data: { productId: bottle.productId, rating: 4, notes: 'E2E 5ter' } }));
      for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/tastings');
        const title = page.getByTestId('tasting-card-title').filter({ hasText: name });
        await expect(title).toHaveText(`${name} — ${producer}`);
        const cut = await title.evaluate((el) => el.scrollWidth > el.clientWidth || getComputedStyle(el).textOverflow === 'ellipsis');
        expect(cut, `title cut at ${width} px`).toBe(false);
      }
    } finally {
      await api.delete(`/api/products/${bottle.productId}`);
    }
  });
  // #1041: at 390 px the actions of a wish ran past its card ("Supprimer" out of the screen).
  test('every action of a wish is on screen at 390 px (#1041)', async ({ page }) => {
    const api = page.request;
    const name = `E2E 1041 Vacqueyras Cuvée du Marquis ${stamp()}`;
    const item = await okData<{ id: string }>(await api.post('/api/wishlist/items', {
      data: { name, producer: 'Domaine Montirius', category: 'wine', vintage: 2019 },
    }));
    try {
      await page.setViewportSize({ width: 390, height: 664 });
      await page.goto('/wishlist-budget');
      const card = page.getByTestId('wishlist-item').filter({ hasText: name });
      for (const name of ['Marquer un prix observé', 'Modifier', "Basculer vers l'inventaire", 'Supprimer']) {
        const box = await card.getByRole('button', { name }).boundingBox();
        expect(box, name).not.toBeNull();
        expect(box!.x, `${name} left edge`).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width, `${name} right edge`).toBeLessThanOrEqual(390);
      }
      // The header's controls each own their whole 44 px square: the point at the edge of one does not belong to its neighbour.
      for (const name of ['Verrouiller', 'Connecté au serveur', 'Rappels à consommer']) {
        const hits = await page.getByRole('button', { name: new RegExp(`^${name}`) }).first().evaluate((button) => {
          const r = button.getBoundingClientRect();
          const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
          const owns = (x: number, y: number) => button.contains(document.elementFromPoint(x, y));
          return [owns(cx - 21, cy), owns(cx + 21, cy), owns(cx, cy - 21), owns(cx, cy + 21)];
        });
        expect(hits, `${name}: left, right, top, bottom of its 44 px square`).toEqual([true, true, true, true]);
      }
    } finally {
      await api.delete(`/api/wishlist/items/${item.id}`);
    }
  });

  // #1084: 44 px touch targets everywhere on a phone, and no page wider than a 360 px screen.
  test('the main pages offer 44 px touch targets and do not scroll sideways at 360 px (#1084)', async ({ page }) => {
    const api = page.request;
    const name = `E2E 1084 Saint-Joseph ${stamp()}`;
    const wine = await okData<Unit>(await api.post('/api/inventory', { data: { category: 'wine', name, producer: 'Domaine 1084', vintage: 2020, quantity: 2 } }));
    const cigarUnit = await cigar(api, `E2E 1084 Robusto ${stamp()}`);
    const collection = await okData<{ id: string }>(await api.post('/api/collections', { data: { name: `E2E 1084 ${stamp()}` } }));
    const wish = await okData<{ id: string }>(await api.post('/api/wishlist/items', { data: { name: `E2E 1084 Cornas ${stamp()}`, category: 'wine' } }));
    await okData(await api.post('/api/tastings', { data: { productId: wine.productId, rating: 4, notes: 'E2E 1084' } }));
    try {
      await page.setViewportSize({ width: 360, height: 780 });
      const pages = ['/bottles', '/bottles?category=wine', '/cigars', '/cellars', '/collections', '/tastings', '/inventory-count', '/wishlist-budget', '/analytics-terroirs', '/profile'];
      for (const path of pages) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForLoadState('networkidle');
        expect(await smallTouchTargets(page), `controls under 44 px on ${path}`).toEqual([]);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `sideways scroll on ${path}`).toBeLessThanOrEqual(0);
      }
      // A wine's drawer, over the list.
      await page.goto(`/bottles?scan=${encodeURIComponent(wine.productId)}`);
      await expect(page.locator('#inventory-detail-title')).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await smallTouchTargets(page), 'controls under 44 px in the wine drawer').toEqual([]);
    } finally {
      await api.delete(`/api/products/${wine.productId}`);
      await api.delete(`/api/products/${cigarUnit.productId}`);
      await api.delete(`/api/collections/${collection.id}`);
      await api.delete(`/api/wishlist/items/${wish.id}`);
    }
  });
});
