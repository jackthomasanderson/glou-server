import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

// FEAT-116 (#1044): the column choices travel with the file to /preview. The
// server never trusts them: an information it does not know, one chosen for
// two columns, a column chosen twice or a column the file does not have are
// refused with their own code, and nothing is read.

vi.mock('../../src/middleware/auth.middleware', () => ({
  authMiddleware: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.userId = 'u1';
    next();
  },
  getClientIp: () => '127.0.0.1',
}));
vi.mock('../../src/services/audit.service', () => ({ auditLog: vi.fn() }));
// The preview reads the database once the rows are read: here, nothing is in it.
vi.mock('../../src/lib/prisma', () => ({
  prisma: {
    product: { findMany: vi.fn(async () => []) },
    inventoryItem: { findMany: vi.fn(async () => []) },
    cellar: { findMany: vi.fn(async () => []) },
  },
}));

import { importRouter } from '../../src/routes/import.router';
import { CSV_IMPORT_MAX_COLUMNS } from '../../../shared/import';
import { errorMiddleware } from '../../src/middleware/error.middleware';

const app = express();
app.use(express.json());
app.use('/api/import', importRouter);
app.use(errorMiddleware);

const FILE = Buffer.from('Cuvée perso;Producteur;Catégorie;Prix\nChâteau X;Domaine A;Vin;12\n', 'utf-8');

const preview = (choices?: unknown) => {
  const req = request(app).post('/api/import/csv/preview').attach('file', FILE, { filename: 'cave.csv', contentType: 'text/csv' });
  return choices === undefined ? req : req.field('choices', typeof choices === 'string' ? choices : JSON.stringify(choices));
};

beforeEach(() => vi.clearAllMocks());

describe('POST /api/import/csv/preview — column choices (FEAT-116)', () => {
  it('FEAT-116-AC4: reads the file with the choices sent, and says so column by column', async () => {
    const res = await preview([{ column: 0, field: 'name' }]);
    expect(res.status).toBe(200);
    expect(res.body.data.valid).toEqual([{ name: 'Château X', producer: 'Domaine A', category: 'wine', purchasePrice: 12 }]);
    expect(res.body.data.columns[0]).toMatchObject({ header: 'Cuvée perso', field: 'name', state: 'chosen' });
  });

  it('FEAT-116: without choices, reads the file as the import recognizes it', async () => {
    const res = await preview();
    expect(res.status).toBe(200);
    expect(res.body.data.missingColumns).toEqual(['name']);
    expect(res.body.data.columns[0]).toMatchObject({ field: null, state: 'ignored' });
  });

  it.each([
    ['not JSON', 'name', 'INVALID_COLUMN_CHOICES'],
    ['not a list', { column: 0, field: 'name' }, 'INVALID_COLUMN_CHOICES'],
    ['an information it does not know', [{ column: 0, field: 'password' }], 'UNKNOWN_FIELD'],
    ['an information chosen for two columns', [{ column: 0, field: 'name' }, { column: 3, field: 'name' }], 'DUPLICATE_FIELD'],
    ['a column chosen twice', [{ column: 0, field: 'name' }, { column: 0, field: 'notes' }], 'DUPLICATE_COLUMN'],
    ['a negative column', [{ column: -1, field: 'name' }], 'INVALID_COLUMN_CHOICES'],
    ['a column the file does not have', [{ column: 4, field: 'notes' }], 'UNKNOWN_COLUMN'],
    ['more choices than a file may have columns', Array.from({ length: CSV_IMPORT_MAX_COLUMNS + 1 }, (_, column) => ({ column, field: null })), 'INVALID_COLUMN_CHOICES'],
  ])('FEAT-116: refuses %s', async (_what, choices, code) => {
    const res = await preview(choices);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(code);
  });

  it('FEAT-116: refuses a file with more columns than any real export, as a whole', async () => {
    const wide = Buffer.from(`Nom;Producteur;Catégorie${';x'.repeat(CSV_IMPORT_MAX_COLUMNS)}\nA;P;Vin\n`, 'utf-8');
    const res = await request(app).post('/api/import/csv/preview').attach('file', wide, { filename: 'cave.csv', contentType: 'text/csv' });
    expect(res.status).toBe(200);
    expect(res.body.data.errors).toEqual([{ row: 1, reason: 'TOO_MANY_COLUMNS' }]);
    expect(res.body.data.columns).toEqual([]);
  });
});
