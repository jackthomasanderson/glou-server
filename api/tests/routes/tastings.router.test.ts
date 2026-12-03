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
  tastingsService: { bulkDelete: vi.fn(), delete: vi.fn() },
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
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: 3, notFound: 0 });

    const res = await request(appWith(true)).post('/api/tastings/bulk-delete').send({ ids: selected });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { deleted: 3, notFound: 0 } });
    expect(tastingsService.bulkDelete).toHaveBeenCalledWith(selected);
  });

  it('FEAT-113: says how many could not be deleted (gone meanwhile), the others deleted', async () => {
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: 2, notFound: 1 });

    const res = await request(appWith(true)).post('/api/tastings/bulk-delete').send({ ids: ids(3) });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { deleted: 2, notFound: 1 } });
  });

  it('FEAT-113: writes nothing to the audit log, like deleting one tasting', async () => {
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: 1, notFound: 0 });

    await request(appWith(true)).post('/api/tastings/bulk-delete').send({ ids: ids(1) });

    expect(auditLog).not.toHaveBeenCalled();
  });

  it(`FEAT-113: takes up to ${MAX_BULK_TASTINGS} tastings at once`, async () => {
    vi.mocked(tastingsService.bulkDelete).mockResolvedValue({ deleted: MAX_BULK_TASTINGS, notFound: 0 });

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
