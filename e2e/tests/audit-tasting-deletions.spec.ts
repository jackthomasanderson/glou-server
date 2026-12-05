import { test, expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';

/**
 * FEAT-120: a tasting deletion is permanent; the administrator reads in the
 * audit log who deleted which tasting, and when — one entry per action,
 * however many tastings it deleted.
 *
 * The suite's user deletes the tastings (a member's right) and, being the
 * instance's admin on a fresh CI database, reads the log. Other specs delete
 * tastings in parallel: the entries are found by their wine, or by their ids.
 */

const stamp = () => `${Date.now()}-${Math.round(Math.random() * 1e4)}`;

type Unit = { id: string; productId: string };
type AuditItem = { action: string; status: string; user: { username: string } | null; details: Record<string, unknown> };

async function okData<T>(res: APIResponse): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()).data as T;
}

/** `count` tastings of a bottle, on October 12th, 2026 (a fixed day of the past, #1071). */
async function tastingsOf(api: APIRequestContext, itemId: string, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    ids.push((await okData<{ id: string }>(await api.post('/api/tastings', { data: { itemId, tastedAt: '2026-10-12', rating: 3 } }))).id);
  }
  return ids;
}

/** The tasting deletions of the log, newest first (written in the background: polled by the callers). */
async function tastingEntries(api: APIRequestContext): Promise<AuditItem[]> {
  return (await okData<{ items: AuditItem[] }>(await api.get('/api/admin/audit-logs?actions=TASTING_DELETE,TASTING_BULK_DELETE&limit=100'))).items;
}

async function openAuditLog(page: Page) {
  await page.goto('/admin');
  await page.getByRole('navigation', { name: /Administration|Sections/ }).getByRole('button', { name: "Journal d'audit" }).click();
  await page.getByRole('textbox', { name: 'Rechercher' }).fill('TASTING_');
}

test('FEAT-120-AC1 AC2 AC4 AC6: one entry per deletion, read in the audit log with its wine, its day or its number', async ({ page }) => {
  const api = page.request;
  const me = await okData<{ id: string; username: string; isAdmin: boolean }>(await api.get('/api/user/me'));
  test.skip(!me.isAdmin, 'needs the suite user to be the instance admin (fresh database)');

  const name = `E2E FEAT-120 ${stamp()}`;
  const bottle = await okData<Unit>(await api.post('/api/inventory', {
    data: { category: 'wine', name, producer: 'E2E Domaine', vintage: 2020, purchasePrice: 20, quantity: 1 },
  }));
  try {
    // AC1: one tasting deleted.
    const [single] = await tastingsOf(api, bottle.id, 1);
    expect((await api.delete(`/api/tastings/${single}`)).status()).toBe(204);
    // AC6: deleted again — it was already gone.
    expect((await api.delete(`/api/tastings/${single}`)).status()).toBe(404);

    // AC2 + AC4: 5 tastings at once, one of them deleted meanwhile by "another member".
    const five = await tastingsOf(api, bottle.id, 5);
    expect((await api.delete(`/api/tastings/${five[2]}`)).status()).toBe(204);
    const bulk = await okData<{ deleted: number; notFound: number }>(await api.post('/api/tastings/bulk-delete', { data: { ids: five } }));
    expect(bulk).toEqual({ deleted: 4, notFound: 1 });
    // AC6: the same tastings again — all gone already.
    expect(await okData(await api.post('/api/tastings/bulk-delete', { data: { ids: five } }))).toEqual({ deleted: 0, notFound: 5 });

    const label = `E2E Domaine — ${name} (2020)`;
    const kept = five.filter((id) => id !== five[2]);
    await expect.poll(async () => {
      const entries = await tastingEntries(api);
      return {
        single: entries.filter((e) => e.details.tastingId === single).map((e) => [e.action, e.status, e.user?.username, e.details.label ?? null]),
        bulk: entries
          .filter((e) => e.action === 'TASTING_BULK_DELETE' && JSON.stringify(e.details.tastingIds) === JSON.stringify(kept))
          .map((e) => [e.status, e.user?.username, e.details.tastings]),
        bulkGone: entries.filter((e) => e.action === 'TASTING_BULK_DELETE' && e.status === 'not_found' && e.details.notFound === 5).length > 0,
      };
    }).toEqual({
      // Newest first: the "not found" attempt, then the deletion.
      single: [['TASTING_DELETE', 'not_found', me.username, null], ['TASTING_DELETE', 'success', me.username, label]],
      // One entry for the whole action, counting what it deleted: 4, not 5.
      bulk: [['success', me.username, 4]],
      bulkGone: true,
    });

    // The administrator reads them on the audit log screen.
    await openAuditLog(page);
    // Two tastings of this wine were deleted one at a time: the first, and the one deleted "meanwhile".
    const singleRows = page.getByRole('row').filter({ hasText: `${label}, dégustée le 12 octobre 2026` });
    await expect(singleRows).toHaveCount(2);
    const singleRow = singleRows.first();
    await expect(singleRow).toContainText('Dégustation supprimée');
    await expect(singleRow).toContainText(me.username);
    await expect(singleRow).toContainText('Réussi');
    const bulkRow = page.getByRole('row').filter({ hasText: 'Dégustations supprimées en une fois' }).filter({ hasText: '4 dégustations supprimées' });
    await expect(bulkRow.first()).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: 'Dégustation supprimée' }).filter({ hasText: 'Introuvable' }).first()).toBeVisible();
  } finally {
    await api.delete(`/api/products/${bottle.productId}`).catch(() => {});
  }
});

test('FEAT-120-AC5: creating a tasting, then editing it, adds no tasting entry to the audit log', async ({ page }) => {
  const api = page.request;
  const me = await okData<{ isAdmin: boolean }>(await api.get('/api/user/me'));
  test.skip(!me.isAdmin, 'needs the suite user to be the instance admin (fresh database)');

  const name = `E2E FEAT-120 AC5 ${stamp()}`;
  const bottle = await okData<Unit>(await api.post('/api/inventory', {
    data: { category: 'wine', name, producer: 'E2E Domaine', vintage: 2020, purchasePrice: 20, quantity: 1 },
  }));
  try {
    const [id] = await tastingsOf(api, bottle.id, 1);
    await okData(await api.patch(`/api/tastings/${id}`, { data: { rating: 5 } }));
    // Any entry would name this tasting (a deletion only), and no action logs a creation or an edit of one.
    const entries = await tastingEntries(api);
    expect(entries.filter((e) => e.details.tastingId === id)).toEqual([]);
    const all = (await okData<{ items: AuditItem[] }>(await api.get(`/api/admin/audit-logs?limit=100`))).items;
    expect(all.filter((e) => JSON.stringify(e.details).includes(id))).toEqual([]);
  } finally {
    await api.delete(`/api/products/${bottle.productId}`).catch(() => {});
  }
});
