import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { ZodError } from 'zod';

vi.mock('../../src/middleware/auth.middleware', () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.userId = 'u1';
    next();
  },
  // #962: the permanent deletion routes are tested in trash-permanent.router.test.ts.
  adminMiddleware: (_req: express.Request, res: express.Response) => { res.status(403).end(); },
  getClientIp: () => '127.0.0.1',
}));
vi.mock('../../src/services/product.service', () => ({
  productService: {
    list: vi.fn(), listTrash: vi.fn(), get: vi.fn(), matching: vi.fn(), updateDescription: vi.fn(), rollbackField: vi.fn(), trash: vi.fn(), restore: vi.fn(),
  },
}));
vi.mock('../../src/services/inventory.service', () => ({
  inventoryService: { daysUntilPermanentDelete: vi.fn(() => 7) },
}));
vi.mock('../../src/services/audit.service', () => ({ auditLog: vi.fn() }));
vi.mock('../../src/services/stock-movement.service', () => ({ listMovements: vi.fn() }));
vi.mock('../../src/services/system-config.service', () => ({
  systemConfigService: { enabledEnrichmentSources: vi.fn(async () => ['vivino']) },
}));

import { productsRouter } from '../../src/routes/products.router';
import { errorMiddleware } from '../../src/middleware/error.middleware';
import { productService } from '../../src/services/product.service';
import { auditLog } from '../../src/services/audit.service';
import { listMovements } from '../../src/services/stock-movement.service';

const app = express();
app.use(express.json());
app.use('/api/products', productsRouter);
app.use(errorMiddleware);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('GET /api/products (D9)', () => {
  it('answers the families and whether the list is complete', async () => {
    vi.mocked(productService.list).mockResolvedValue({ data: [{ id: 'p1', items: [] }], truncated: false } as never);

    const res = await request(app).get('/api/products');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [{ id: 'p1', items: [] }], truncated: false });
  });

  it('#475: scopes the list to a cellar when asked', async () => {
    vi.mocked(productService.list).mockResolvedValue({ data: [], truncated: false } as never);

    const res = await request(app).get('/api/products?cellarId=c1');

    expect(res.status).toBe(200);
    expect(productService.list).toHaveBeenCalledWith({ cellarId: 'c1' });
  });

  it('#475: refuses an empty cellar filter', async () => {
    const res = await request(app).get('/api/products?cellarId=');

    expect(res.status).toBe(400);
    expect(productService.list).not.toHaveBeenCalled();
  });

  it('answers a family in the trash list', async () => {
    vi.mocked(productService.listTrash).mockResolvedValue([{ id: 'p1' }] as never);

    const res = await request(app).get('/api/products/trash');

    expect(res.body).toEqual({ data: [{ id: 'p1' }] });
    expect(productService.get).not.toHaveBeenCalled();
  });
});

describe('GET /api/products/:id', () => {
  it('answers the detail', async () => {
    vi.mocked(productService.get).mockResolvedValue({ id: 'p1', items: [], tastings: [], history: [] } as never);

    const res = await request(app).get('/api/products/p1');

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: 'p1', tastings: [], history: [] });
  });

  it('answers 404 for an unknown family', async () => {
    vi.mocked(productService.get).mockResolvedValue(null);

    const res = await request(app).get('/api/products/nope');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'PRODUCT_NOT_FOUND' });
  });
});

// #848 (FEAT-110): the wine's movement journal.
describe('GET /api/products/:id/movements', () => {
  it('answers the journal, newest first as the service reads it', async () => {
    vi.mocked(listMovements).mockResolvedValue([{ id: '2', kind: 'ADDED' }, { id: '1', kind: 'INITIAL' }] as never);

    const res = await request(app).get('/api/products/p1/movements');

    expect(res.status).toBe(200);
    expect(listMovements).toHaveBeenCalledWith('p1');
    expect(res.body.data.map((line: { id: string }) => line.id)).toEqual(['2', '1']);
  });

  it('answers 404 for an unknown wine', async () => {
    vi.mocked(listMovements).mockResolvedValue(null);

    const res = await request(app).get('/api/products/nope/movements');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'PRODUCT_NOT_FOUND' });
  });
});

describe('PATCH /api/products/:id (FEAT-92 c4)', () => {
  it('writes the description and logs the change on the family', async () => {
    vi.mocked(productService.updateDescription).mockResolvedValue({
      product: { id: 'p1', region: 'Médoc' }, changes: [{ field: 'region', from: null, to: 'Médoc' }],
    } as never);

    const res = await request(app).patch('/api/products/p1').send({ region: 'Médoc' });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: 'p1', region: 'Médoc' });
    expect(productService.updateDescription).toHaveBeenCalledWith('u1', 'p1', { region: 'Médoc' });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'UPDATE', status: 'success', productId: 'p1', details: { changes: [{ field: 'region', from: null, to: 'Médoc' }] },
    }));
    expect(vi.mocked(auditLog).mock.calls[0][0]).not.toHaveProperty('bottleId');
  });

  it.each([
    ['a field of the bottles (cellar)', { cellarId: 'c2' }],
    ['a field of the bottles (state)', { isOpened: true }],
    ['the derived alert status', { alertStatus: 'peak' }],
    ['a reversed drinking window', { peakMaturityFrom: 2030, peakMaturityTo: 2025 }],
  ])('refuses %s with 400', async (_label, body) => {
    const res = await request(app).patch('/api/products/p1').send(body);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(productService.updateDescription).not.toHaveBeenCalled();
  });

  it('answers 409 with the current family when it changed meanwhile', async () => {
    vi.mocked(productService.updateDescription).mockResolvedValue({ conflict: true, product: { id: 'p1', region: 'Graves' } } as never);

    const res = await request(app).patch('/api/products/p1')
      .send({ region: 'Médoc', expectedUpdatedAt: '2026-10-01T10:00:00.000Z' });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'CONFLICT', data: { id: 'p1', region: 'Graves' } });
  });

  it('answers 404 for an unknown or trashed family', async () => {
    vi.mocked(productService.updateDescription).mockResolvedValue(null);

    const res = await request(app).patch('/api/products/p1').send({ region: 'Médoc' });

    expect(res.status).toBe(404);
  });
});

// FEAT-121: a review applied writes the values checked with their source, and the readings.
describe('PATCH /api/products/:id — a review applied (FEAT-121)', () => {
  const vivino = { source: 'enrichment', provider: 'vivino', url: 'https://www.vivino.com/w/1?year=2015' };
  const readAt = '2026-12-04T10:00:00.000Z';

  it('FEAT-121-AC3: hands the values checked over with their source and the readings', async () => {
    vi.mocked(productService.updateDescription).mockResolvedValue({ product: { id: 'p1' }, changes: [] } as never);
    const body = {
      region: 'Margaux', peakMaturityFrom: 2026, peakMaturityTo: 2035,
      vivinoRating: { rating: 4.2, ratingCount: 1234, readAt },
      fieldSources: { region: vivino, peakMaturityFrom: vivino, peakMaturityTo: vivino, vivinoRating: vivino },
    };

    const res = await request(app).patch('/api/products/p1').send(body);

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(productService.updateDescription).toHaveBeenCalledWith('u1', 'p1', body);
  });

  it('FEAT-121-AC12: refuses a value said to come from a source switched off, and writes nothing', async () => {
    const res = await request(app).patch('/api/products/p1').send({
      region: 'Graves', fieldSources: { region: { source: 'enrichment', provider: 'link', url: 'https://shop.example/w' } },
    });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('ENRICHMENT_SOURCE_DISABLED');
    expect(productService.updateDescription).not.toHaveBeenCalled();
  });

  it.each([
    ['a scan source sent by the client', { region: 'Graves', fieldSources: { region: 'ocr' } }],
    ['a source on a field the sources never propose', { notes: 'x', fieldSources: { notes: vivino } }],
    ['a source without the value it tags', { fieldSources: { region: vivino } }],
    ['a reading without its source', { vivinoRating: { rating: 4, ratingCount: 3, readAt } }],
    ['a rating said to come from a pasted page', {
      vivinoRating: { rating: 4, ratingCount: 3, readAt },
      fieldSources: { vivinoRating: { source: 'enrichment', provider: 'link', url: 'https://shop.example/w' } },
    }],
    ['a page of origin that is not https', { region: 'Graves', fieldSources: { region: { ...vivino, url: 'http://www.vivino.com/w/1' } } }],
  ])('FEAT-121-AC3: refuses %s (400)', async (_case, body) => {
    const res = await request(app).patch('/api/products/p1').send(body);

    expect(res.status).toBe(400);
    expect(productService.updateDescription).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/products/:id and POST /api/products/:id/restore (D10)', () => {
  it('puts the family in the trash with its bottles', async () => {
    const deletedAt = new Date('2026-10-31T10:00:00.000Z');
    vi.mocked(productService.trash).mockResolvedValue({ deletedAt, itemIds: ['b1', 'b2'] });

    const res = await request(app).delete('/api/products/p1');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: { id: 'p1', deletedAt: deletedAt.toISOString(), itemIds: ['b1', 'b2'] },
      meta: { daysUntilPermanentDelete: 7 },
    });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'DELETE', productId: 'p1' }));
  });

  it('answers 404 for a family already in the trash', async () => {
    vi.mocked(productService.trash).mockResolvedValue(null);

    expect((await request(app).delete('/api/products/p1')).status).toBe(404);
  });

  it('restores the family', async () => {
    vi.mocked(productService.restore).mockResolvedValue({ id: 'p1' } as never);

    const res = await request(app).post('/api/products/p1/restore');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: 'p1' });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'RESTORE', productId: 'p1' }));
  });

  it('answers 404 once past the retention period', async () => {
    vi.mocked(productService.restore).mockResolvedValue(null);

    const res = await request(app).post('/api/products/p1/restore');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'PRODUCT_NOT_FOUND_OR_EXPIRED' });
  });
});

describe('POST /api/products/:id/rollback (FEAT-05 on a wine)', () => {
  it('restores the value and logs it as a restore on the family', async () => {
    vi.mocked(productService.rollbackField).mockResolvedValue({
      status: 'success', product: { id: 'p1', region: 'Bordeaux' }, changes: [{ field: 'region', from: 'Médoc', to: 'Bordeaux' }],
    } as never);

    const res = await request(app).post('/api/products/p1/rollback')
      .send({ field: 'region', toValue: 'Bordeaux', expectedUpdatedAt: '2026-10-01T10:00:00.000Z' });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: 'p1', region: 'Bordeaux' });
    expect(productService.rollbackField).toHaveBeenCalledWith(
      'u1', 'p1', { field: 'region', toValue: 'Bordeaux', patch: { region: 'Bordeaux' } }, '2026-10-01T10:00:00.000Z',
    );
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'RESTORE_FIELD', status: 'success', productId: 'p1', details: { changes: [{ field: 'region', from: 'Médoc', to: 'Bordeaux' }] },
    }));
    expect(vi.mocked(auditLog).mock.calls[0][0]).not.toHaveProperty('bottleId');
  });

  it('hands over a date read back from the history as a date', async () => {
    vi.mocked(productService.rollbackField).mockResolvedValue({ status: 'success', product: { id: 'p1' }, changes: [] } as never);

    await request(app).post('/api/products/p1/rollback').send({ field: 'reminderDate', toValue: '2027-01-01T00:00:00.000Z' });

    expect(vi.mocked(productService.rollbackField).mock.calls[0][2]).toEqual({
      field: 'reminderDate', toValue: '2027-01-01T00:00:00.000Z', patch: { reminderDate: new Date('2027-01-01T00:00:00.000Z') },
    });
  });

  it.each(['purchasePrice', 'cellarId', 'quantity', 'fillLevel', 'isOpened', 'alertStatus', 'otherPhotoUrls', 'consumptionPostponedUntil', 'lockedFields', 'nope'])(
    'refuses %s, not a description field of the wine, with 400 FIELD_NOT_RESTORABLE',
    async (field) => {
      const res = await request(app).post('/api/products/p1/rollback').send({ field, toValue: 1 });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'FIELD_NOT_RESTORABLE' });
      expect(productService.rollbackField).not.toHaveBeenCalled();
      expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'RESTORE_FIELD', status: 'validation_error', productId: 'p1' }));
    },
  );

  it('answers 400 VALUE_NOT_IN_HISTORY for a value the wine never had', async () => {
    vi.mocked(productService.rollbackField).mockResolvedValue({ status: 'invalid_value' });

    const res = await request(app).post('/api/products/p1/rollback').send({ field: 'region', toValue: 'Bourgogne' });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'VALUE_NOT_IN_HISTORY' });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'RESTORE_FIELD', status: 'validation_error', productId: 'p1' }));
  });

  it('answers 409 with the current family when it changed meanwhile', async () => {
    vi.mocked(productService.rollbackField).mockResolvedValue({ conflict: true, product: { id: 'p1', region: 'Graves' } } as never);

    const res = await request(app).post('/api/products/p1/rollback')
      .send({ field: 'region', toValue: 'Bordeaux', expectedUpdatedAt: '2026-10-01T10:00:00.000Z' });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: 'CONFLICT', data: { id: 'p1', region: 'Graves' } });
  });

  it('answers 404 for an unknown or trashed family', async () => {
    vi.mocked(productService.rollbackField).mockResolvedValue(null);

    const res = await request(app).post('/api/products/p1/rollback').send({ field: 'region', toValue: 'Bordeaux' });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'PRODUCT_NOT_FOUND' });
  });

  it.each([
    ['no field', { toValue: 'Bordeaux' }],
    ['an unknown key', { field: 'region', toValue: 'Bordeaux', itemId: 'b1' }],
    ['a malformed version', { field: 'region', toValue: 'Bordeaux', expectedUpdatedAt: 'yesterday' }],
    ['a value of the wrong type', { field: 'vintage', toValue: 'old' }],
  ])('refuses %s with 400', async (_label, body) => {
    const res = await request(app).post('/api/products/p1/rollback').send(body);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(productService.rollbackField).not.toHaveBeenCalled();
  });

  it.each([
    ['a value of the wrong type', () => undefined, { field: 'vintage', toValue: 'old' }, 'vintage'],
    ['a reversed drinking window', () => {
      vi.mocked(productService.rollbackField).mockRejectedValue(
        new ZodError([{ code: 'custom', path: ['peakMaturityTo'], message: 'PEAK_WINDOW_ORDER', input: 2025 } as never]),
      );
    }, { field: 'peakMaturityTo', toValue: 2025 }, 'PEAK_WINDOW_ORDER'],
  ])('traces %s as a refused restore of the wine', async (_label, arrange, body, issue) => {
    arrange();

    const res = await request(app).post('/api/products/p1/rollback').send(body);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'RESTORE_FIELD', status: 'validation_error', productId: 'p1', details: { issues: expect.stringContaining(issue) },
    }));
    expect(auditLog).toHaveBeenCalledTimes(1);
  });
});

// #471 (FEAT-97 c1): GET /api/products/match — "Vous avez déjà ce vin".
describe('GET /api/products/match (FEAT-97)', () => {
  it('answers the families of the wine typed, read from the query', async () => {
    vi.mocked(productService.matching).mockResolvedValue([{ id: 'p1', items: [] }] as never);

    const res = await request(app).get('/api/products/match')
      .query({ category: 'wine', producer: 'Domaine Y', name: 'Cuvée X', vintage: '2020' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [{ id: 'p1', items: [] }] });
    expect(productService.matching).toHaveBeenCalledWith({ category: 'wine', producer: 'Domaine Y', name: 'Cuvée X', vintage: 2020, format: null, anyFormat: false });
    expect(productService.get).not.toHaveBeenCalled();
  });

  it('reads an absent vintage as "no year" and passes the vitola of a cigar', async () => {
    vi.mocked(productService.matching).mockResolvedValue([] as never);

    await request(app).get('/api/products/match').query({ category: 'cigar', producer: 'Montecristo', name: 'No. 2', format: 'Robusto' });
    await request(app).get('/api/products/match').query({ category: 'cigar', producer: 'Montecristo', name: 'No. 2', anyFormat: 'true' });

    expect(productService.matching).toHaveBeenNthCalledWith(1, { category: 'cigar', producer: 'Montecristo', name: 'No. 2', vintage: null, format: 'Robusto', anyFormat: false });
    expect(productService.matching).toHaveBeenNthCalledWith(2, { category: 'cigar', producer: 'Montecristo', name: 'No. 2', vintage: null, format: null, anyFormat: true });
  });

  it.each([
    ['no name', { category: 'wine', producer: 'Domaine Y' }],
    ['an unknown category', { category: 'beer', producer: 'Y', name: 'X' }],
    ['a vintage that is not a year', { category: 'wine', producer: 'Y', name: 'X', vintage: 'abc' }],
  ])('answers 400 for %s', async (_label, query) => {
    const res = await request(app).get('/api/products/match').query(query);

    expect(res.status).toBe(400);
    expect(productService.matching).not.toHaveBeenCalled();
  });
});
