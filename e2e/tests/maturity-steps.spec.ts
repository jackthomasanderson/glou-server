import { test, expect, type APIRequestContext, type APIResponse } from '@playwright/test';

/**
 * FEAT-119 (#904, ux-ui.md §10.14): the four steps of maturity, the same words
 * on the cards, in the drawer and in the "Urgence de dégustation" sort, the
 * computed one always with its source, a tasting's beside it with its own.
 *
 * Inside its drinking window a wine is « À l'apogée » from 90 % of its curve,
 * else « À boire »: a plateau is at 100 % all through its window, a linear
 * curve is at 55 % the year the window opens.
 */

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e4)}`;
const year = new Date().getFullYear();

type Row = { id: string };
type Unit = Row & { productId: string };

/** Asserts a 2xx and returns the `{ data }` envelope's content. */
async function okData<T>(res: APIResponse): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()).data as T;
}

async function createWine(api: APIRequestContext, data: Record<string, unknown>): Promise<Unit> {
  return okData<Unit>(await api.post('/api/inventory', { data: { category: 'wine', producer: 'E2E Domaine', ...data } }));
}

test('the cards, the sort and the drawer name the same four steps, each with its source (FEAT-119)', async ({ page }) => {
  const api = page.request;
  const id = stamp();
  const name = (label: string) => `E2E FEAT-119 ${label} ${id}`;
  const units: Unit[] = [];
  const tastingIds: string[] = [];
  try {
    // Created in the reverse of the expected urgency order, so the sort has to move them.
    const none = await createWine(api, { name: name('None') });
    const young = await createWine(api, { name: name('Young'), peakMaturityFrom: year + 2, peakMaturityTo: year + 8 });
    const ready = await createWine(api, { name: name('Ready'), peakMaturityFrom: year, peakMaturityTo: year + 10, curveShape: 'LINEAR' });
    const atPeak = await createWine(api, { name: name('AtPeak'), peakMaturityFrom: year - 1, peakMaturityTo: year + 1, curveShape: 'PLATEAU' });
    const past = await createWine(api, { name: name('Past'), peakMaturityFrom: year - 8, peakMaturityTo: year - 2 });
    units.push(none, young, ready, atPeak, past);

    // AC5: past by its dates, « À boire » by its tasting. AC6: a felt « Trop
    // jeune » on the wine ready to drink does not move it in the sort.
    tastingIds.push((await okData<Row>(await api.post('/api/tastings', { data: { itemId: past.id, rating: 4, readiness: 'PERFECT' } }))).id);
    tastingIds.push((await okData<Row>(await api.post('/api/tastings', { data: { itemId: ready.id, rating: 3, readiness: 'TOO_YOUNG' } }))).id);

    await page.goto(`/bottles?q=${encodeURIComponent(id)}`);
    const card = (label: string) => page.getByTestId('family-card').filter({ hasText: name(label) });
    await expect(card('Past')).toHaveCount(1);

    // FEAT-119-AC1: the step on each card; none without a window.
    await expect(card('Young')).toContainText(`Trop jeune : ${year + 2} – ${year + 8}`);
    await expect(card('Ready')).toContainText(`À boire : ${year} – ${year + 10}`);
    await expect(card('AtPeak')).toContainText(`À l'apogée : ${year - 1} – ${year + 1}`);
    await expect(card('Past')).toContainText(`Passé : ${year - 8} – ${year - 2}`);
    await expect(card('None').getByRole('button', { name: /selon vos dates/ })).toHaveCount(0);

    // FEAT-119-AC4: the card does not write the source, it says it.
    await expect(card('Ready').getByRole('button', { name: /À boire, selon vos dates/ })).toHaveCount(1);
    // FEAT-119-AC5: the card shows only the computed step, never the tasting's.
    await expect(card('Past')).not.toContainText('À boire');

    // FEAT-119-AC6: « Urgence de dégustation », said « selon vos dates ».
    const sort = page.getByRole('radio', { name: /Urgence de dégustation/ });
    await expect(sort).toContainText('Selon vos dates');
    await sort.click();
    await expect(sort).toHaveAttribute('aria-checked', 'true');
    const order = ['Past', 'AtPeak', 'Ready', 'Young', 'None'].map(name);
    await expect.poll(async () => (await page.getByTestId('family-card').allTextContents())
      .map((text) => order.find((wine) => text.includes(wine)))
      .filter(Boolean)).toEqual(order);

    // FEAT-119-AC5 (FEAT-119-AC4): the drawer shows both steps, each with its source.
    await page.goto(`/bottles?scan=${encodeURIComponent(past.productId)}`);
    const drawer = page.getByRole('dialog').filter({ has: page.locator('#inventory-detail-title') });
    await expect(drawer.locator('#inventory-detail-title')).toHaveText(name('Past'));
    await expect(drawer.getByTestId('maturity-step-dates')).toHaveText('Passé · selon vos dates');
    await expect(drawer.getByTestId('family-tastings').getByTestId('maturity-step-tasting')).toHaveText('À boire · selon votre dégustation');
  } finally {
    for (const tastingId of tastingIds) await api.delete(`/api/tastings/${tastingId}`).catch(() => {});
    for (const unit of units) await api.delete(`/api/inventory/${unit.id}`).catch(() => {});
  }
});

test('only the wines at their peak or past it count as urgent and are suggested for their window (FEAT-119-AC9)', async ({ page }) => {
  const api = page.request;
  const id = stamp();
  const units: Unit[] = [];
  try {
    const atPeak = await createWine(api, {
      name: `E2E FEAT-119 AC9 AtPeak ${id}`, peakMaturityFrom: year - 1, peakMaturityTo: year + 1, curveShape: 'PLATEAU',
    });
    const ready = await createWine(api, {
      name: `E2E FEAT-119 AC9 Ready ${id}`, peakMaturityFrom: year, peakMaturityTo: year + 10, curveShape: 'LINEAR',
    });
    units.push(atPeak, ready);

    // Both are in their window: both raise an alert…
    const alerts = await okData<Array<{ productId: string }>>(await api.get('/api/alerts'));
    expect(alerts.map((a) => a.productId)).toEqual(expect.arrayContaining([atPeak.productId, ready.productId]));

    // …but only the one at its peak is suggested for its drinking window.
    const suggestions = await okData<Array<{ productId: string; reason: string }>>(
      await api.get('/api/consumption-plan/suggestions?limit=50'),
    );
    const windowed = suggestions.filter((s) => s.reason === 'peak_window').map((s) => s.productId);
    expect(windowed).toContain(atPeak.productId);
    expect(windowed).not.toContain(ready.productId);
  } finally {
    for (const unit of units) await api.delete(`/api/inventory/${unit.id}`).catch(() => {});
  }
});
