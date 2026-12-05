import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { randomUUID } from 'crypto';

// FEAT-113: the tastings selected in the journal, deleted for good in one
// request — by any member, never by a guest (design.md, roles).

vi.mock('../../src/lib/prisma', () => ({
  prisma: { user: { findUnique: vi.fn() }, session: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock('../../src/services/tastings.service', () => ({
  tastingsService: { bulkDelete: vi.fn(), delete: vi.fn(), create: vi.fn(), update: vi.fn(), matchingIds: vi.fn() },
}));
vi.mock('../../src/services/audit.service', () => ({ auditLog: vi.fn() }));

import tastingsRouter from '../../src/routes/tastings.router';
import { errorMiddleware } from '../../src/middleware/error.middleware';
import { tastingsService } from '../../src/services/tastings.service';
import { auditLog } from '../../src/services/audit.service';
import { MAX_BULK_TASTINGS } from '../../../shared/tastings';

/** The app as mounted in app.ts, the real authentication in front. */
function appWith(member: boolean) {
  const app = express();
  app.use(express.json());
  if (member) {
    // A member's session, as authMiddleware leaves it on the request.
    app.use((req, _res, next) => { req.headers.authorization = 'Bearer member'; next(); });
  }
  app.use('/api/tastings', tastingsRouter);
  app.use(errorMiddleware);
  return app;
}

vi.mock('../../src/middleware/auth.middleware', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/middleware/auth.middleware')>();
  return {
    ...real,
    // A member's token goes through; anything else (no token, a guest's
    // share token) meets the real check.
    authMiddleware: (req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (req.headers.authorization === 'Bearer member') {
        req.userId = 'u1';
        next();
        return;
      }
      return real.authMiddleware(req, res, next);
    },
  };
});

const ids = (count: number) => Array.from({ length: count }, () => randomUUID());

beforeEach(() => {
  vi.clearAllMocks();
  process.env.JWT_SECRET = 'test-secret-for-the-tastings-router';
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/tastings/bulk-delete (FEAT-113)', () => {
  it('FEAT-113-AC2: deletes every tasting selected and says how many', async () => {
    const selected = ids(3);
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: 3, notFound: 0, deletedIds: selected });

    const res = await request(appWith(true)).post('/api/tastings/bulk-delete').send({ ids: selected });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { deleted: 3, notFound: 0 } });
    expect(tastingsService.bulkDelete).toHaveBeenCalledWith(selected);
  });

  it('FEAT-113: says how many could not be deleted (gone meanwhile), the others deleted', async () => {
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: 2, notFound: 1, deletedIds: ['a', 'b'] });

    const res = await request(appWith(true)).post('/api/tastings/bulk-delete').send({ ids: ids(3) });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { deleted: 2, notFound: 1 } });
  });

  it(`FEAT-113, FEAT-117-AC3: takes up to ${MAX_BULK_TASTINGS} tastings per request (the journal sends more in batches)`, async () => {
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: MAX_BULK_TASTINGS, notFound: 0, deletedIds: [] });

    const res = await request(appWith(true)).post('/api/tastings/bulk-delete').send({ ids: ids(MAX_BULK_TASTINGS) });

    expect(res.status).toBe(200);
  });

  it.each([
    ['no tasting', { ids: [] }],
    [`more than ${MAX_BULK_TASTINGS} tastings`, { ids: ids(MAX_BULK_TASTINGS + 1) }],
    ['a tasting twice', (() => { const [a, b] = ids(2); return { ids: [a, b, a] }; })()],
    ['an id that is not one', { ids: ['not-an-id'] }],
    ['no list', {}],
    ['a list that is not one', { ids: 'abc' }],
    ['another field', { ids: ids(1), itemId: randomUUID() }],
  ])('FEAT-113: refuses %s with 400, deleting nothing', async (_label, body) => {
    const res = await request(appWith(true)).post('/api/tastings/bulk-delete').send(body);

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(tastingsService.bulkDelete).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('FEAT-113: refuses a guest (a share token is no session) with 401, deleting nothing', async () => {
    const res = await request(appWith(false))
      .post('/api/tastings/bulk-delete')
      .set('Authorization', `Bearer ${'a'.repeat(43)}`)
      .send({ ids: ids(2) });

    expect(res.status).toBe(401);
    expect(tastingsService.bulkDelete).not.toHaveBeenCalled();
  });

  it('FEAT-113: refuses a request without any session with 401', async () => {
    const res = await request(appWith(false)).post('/api/tastings/bulk-delete').send({ ids: ids(2) });

    expect(res.status).toBe(401);
    expect(tastingsService.bulkDelete).not.toHaveBeenCalled();
  });
});

// FEAT-120: a tasting deletion is permanent; the audit log keeps who deleted
// what, and when — one row per action, however many tastings.
describe('FEAT-120: tasting deletions in the audit log', () => {
  it('FEAT-120-AC1: deleting one tasting writes one row: the member, the wine and the day tasted', async () => {
    const id = randomUUID();
    vi.mocked(tastingsService.delete).mockResolvedValue({ label: 'Domaine Y — Cuvée X (2020)', tastedAt: new Date('2026-10-12T19:00:00.000Z') });

    const res = await request(appWith(true)).delete(`/api/tastings/${id}`);

    expect(res.status).toBe(204);
    expect(auditLog).toHaveBeenCalledTimes(1);
    // The row is gone: its id in the details, no foreign key.
    expect(auditLog).toHaveBeenCalledWith({
      userId: 'u1', action: 'TASTING_DELETE', status: 'success', ip: expect.any(String),
      details: { tastingId: id, label: 'Domaine Y — Cuvée X (2020)', tastedAt: '2026-10-12T19:00:00.000Z' },
    });
  });

  it('FEAT-120-AC2: deleting 14 tastings at once writes one row with 14 and their 14 ids', async () => {
    const selected = ids(14);
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: 14, notFound: 0, deletedIds: selected });

    const res = await request(appWith(true)).post('/api/tastings/bulk-delete').send({ ids: selected });

    expect(res.status).toBe(200);
    // The ids stay on the server: the answer is unchanged (FEAT-113).
    expect(res.body).toEqual({ data: { deleted: 14, notFound: 0 } });
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith({
      userId: 'u1', action: 'TASTING_BULK_DELETE', status: 'success', ip: expect.any(String),
      details: { tastings: 14, notFound: 0, tastingIds: selected },
    });
  });

  it('FEAT-120-AC2: deleting 35 tastings at once keeps 35 and only the first 20 ids', async () => {
    const selected = ids(35);
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: 35, notFound: 0, deletedIds: selected });

    await request(appWith(true)).post('/api/tastings/bulk-delete').send({ ids: selected });

    expect(auditLog).toHaveBeenCalledTimes(1);
    const { details } = vi.mocked(auditLog).mock.calls[0][0];
    expect(details).toEqual({ tastings: 35, notFound: 0, tastingIds: selected.slice(0, 20) });
  });

  it('FEAT-120-AC4: 5 tastings, one deleted meanwhile by another member: the row says 4', async () => {
    const selected = ids(5);
    const deletedIds = selected.slice(0, 4);
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: 4, notFound: 1, deletedIds });

    await request(appWith(true)).post('/api/tastings/bulk-delete').send({ ids: selected });

    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({
      action: 'TASTING_BULK_DELETE', status: 'success', details: { tastings: 4, notFound: 1, tastingIds: deletedIds },
    }));
  });

  it('FEAT-120-AC6: deleting a tasting already deleted writes a "not found" row (and answers 404)', async () => {
    const id = randomUUID();
    vi.mocked(tastingsService.delete).mockResolvedValue(null);

    const res = await request(appWith(true)).delete(`/api/tastings/${id}`);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('TASTING_NOT_FOUND');
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u1', action: 'TASTING_DELETE', status: 'not_found', details: { tastingId: id },
    }));
  });

  it('FEAT-120-AC6: a bulk delete whose tastings are all gone already writes a "not found" row', async () => {
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: 0, notFound: 3, deletedIds: [] });

    const res = await request(appWith(true)).post('/api/tastings/bulk-delete').send({ ids: ids(3) });

    expect(res.status).toBe(200);
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u1', action: 'TASTING_BULK_DELETE', status: 'not_found', details: { tastings: 0, notFound: 3, tastingIds: [] },
    }));
  });

  it('FEAT-120-AC5: creating a tasting, then editing it, writes nothing to the audit log', async () => {
    const id = randomUUID();
    vi.mocked(tastingsService.create).mockResolvedValue({ id } as never);
    vi.mocked(tastingsService.update).mockResolvedValue({ id } as never);

    const created = await request(appWith(true)).post('/api/tastings').send({ productId: randomUUID(), rating: 4 });
    const edited = await request(appWith(true)).patch(`/api/tastings/${id}`).send({ rating: 5 });

    expect(created.status).toBe(201);
    expect(edited.status).toBe(200);
    expect(tastingsService.create).toHaveBeenCalledTimes(1);
    expect(tastingsService.update).toHaveBeenCalledTimes(1);
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('FEAT-120: a guest deletes nothing and writes nothing (401)', async () => {
    const res = await request(appWith(false)).delete(`/api/tastings/${randomUUID()}`).set('Authorization', `Bearer ${'a'.repeat(43)}`);

    expect(res.status).toBe(401);
    expect(tastingsService.delete).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });
});

describe('GET /api/tastings/ids (FEAT-117)', () => {
  it('FEAT-117-AC3: gives the ids of every tasting matching the search, with its filters', async () => {
    const matching = ids(73);
    vi.mocked(tastingsService.matchingIds).mockResolvedValue({ ids: matching });

    const res = await request(appWith(true)).get('/api/tastings/ids').query({ search: 'Talbot' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { ids: matching } });
    expect(tastingsService.matchingIds).toHaveBeenCalledWith(undefined, 'Talbot', undefined);
  });

  it('FEAT-117-AC3: has no cap: 1 200 matching tastings are all given', async () => {
    vi.mocked(tastingsService.matchingIds).mockResolvedValue({ ids: ids(1200) });

    const res = await request(appWith(true)).get('/api/tastings/ids');

    expect(res.status).toBe(200);
    expect(res.body.data.ids).toHaveLength(1200);
  });

  it('FEAT-117: refuses a guest (a share token is no session) with 401', async () => {
    const res = await request(appWith(false)).get('/api/tastings/ids').set('Authorization', `Bearer ${'a'.repeat(43)}`);

    expect(res.status).toBe(401);
    expect(tastingsService.matchingIds).not.toHaveBeenCalled();
  });
});
