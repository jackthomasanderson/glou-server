import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';
import {
  compareFamilyIds, fieldSourcesOf, lockFamilies, nextSources, PRODUCT_FIELDS, pickProductFields, todayAsPurchaseDate, toItemView,
  writeAlertStatus, writeProductFields,
} from '../../src/lib/product-fields';

const migrationsDir = path.join(__dirname, '../../prisma/migrations');
const migration = (suffix: string) => {
  const dir = fs.readdirSync(migrationsDir).find((name) => name.endsWith(suffix));
  if (!dir) throw new Error(`${suffix} migration not found`);
  return fs.readFileSync(path.join(migrationsDir, dir, 'migration.sql'), 'utf8');
};
const familiesMigration = () => migration('_families_model');

describe('PRODUCT_FIELDS (#471, design.md "Où vit une donnée")', () => {
  it('lists only real columns of Product', () => {
    const productColumns = Object.values(Prisma.ProductScalarFieldEnum) as string[];
    for (const field of PRODUCT_FIELDS) expect(productColumns).toContain(field);
  });

  it('lists no column of the unit: the description lives on the family only (lot Z)', () => {
    const itemColumns = Object.values(Prisma.InventoryItemScalarFieldEnum) as string[];
    for (const field of PRODUCT_FIELDS) expect(itemColumns).not.toContain(field);
  });

  it('leaves what depends on the physical unit on the item', () => {
    for (const field of [
      'cellarId', 'slotColumn', 'slotRow', 'location', 'purchasePrice', 'estimatedValue',
      'purchasePlace', 'purchasedAt', 'bottleSize', 'quantity', 'isOpened', 'fillLevel', 'openedAt',
      'deletedAt', 'userId', 'updatedBy', 'fieldSources',
    ]) {
      expect(PRODUCT_FIELDS as readonly string[]).not.toContain(field);
    }
  });

  it('puts the whole technical sheet on the family (D1/D19)', () => {
    for (const field of [
      'lotNumber', 'batchDate', 'disgorgingDate', 'caskNumber', 'isSingleCask', 'caskProof',
      'factoryCode', 'manufactureYear', 'notes', 'tags', 'photoUrl', 'alertStatus',
      'alertsPaused', 'consumptionPostponedUntil', 'reminderDate', 'curveShape',
    ]) {
      expect(PRODUCT_FIELDS as readonly string[]).toContain(field);
    }
  });

  // #468: the legacy free-text label became real collections, then went.
  it('no longer holds the legacy collection label', () => {
    expect(PRODUCT_FIELDS as readonly string[]).not.toContain('collection');
  });

  it('is copied in full by the expansion, in both the insert and the lock filter', () => {
    const sql = familiesMigration();
    const insert = sql.slice(sql.indexOf('INSERT INTO "products"'), sql.indexOf('FROM "bottles"'));
    const lockList = sql.slice(sql.indexOf('product_fields'), sql.indexOf(']', sql.indexOf('product_fields')));
    for (const field of PRODUCT_FIELDS) {
      expect(insert).toContain(`"${field}"`);
      expect(lockList).toContain(`'${field}'`);
    }
  });

  it('is merged in full by the transformation, then dropped from bottles by the contraction (FEAT-94)', () => {
    const sql = familiesMigration();
    const merge = sql.slice(sql.indexOf('UPDATE "products" p SET'), sql.indexOf('FROM fam_merged f'));
    const contraction = sql.slice(sql.indexOf('ALTER TABLE "bottles" DROP COLUMN'), sql.indexOf('DROP TABLE "_CollectionItems"'));
    expect(merge.length).toBeGreaterThan(0);
    expect(contraction.length).toBeGreaterThan(0);
    // The key fields stay the surviving family's own (equal once normalised);
    // the alert status is recomputed from the merged drinking window.
    expect(merge).toContain('"alertStatus" = CASE');
    for (const field of PRODUCT_FIELDS) {
      if (!['category', 'name', 'producer', 'alertStatus'].includes(field)) {
        expect(merge).toContain(`"${field}" = f."${field}"`);
      }
      expect(contraction).toContain(`DROP COLUMN "${field}"`);
    }
    expect(contraction).toContain('DROP COLUMN "isOwned"');
  });

  // Found by name, never as "the last one": later migrations ship after it
  // (FEAT-93's item_slots, #851).
  it('is one migration, without an explicit transaction (D7, design.md)', () => {
    const names = fs.readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name)).sort();
    expect(names.filter((name) => name.includes('_families'))).toEqual(['20261104120000_families_model']);
    const statements = familiesMigration().replace(/--.*$/gm, '');
    expect(statements).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK)\s*;/i);
    expect(statements).not.toMatch(/CONCURRENTLY|VACUUM/i);
  });

  // FEAT-93: the slots migration, after the families one, also in one implicit
  // transaction, and with the families rules block copied verbatim (the bench
  // checks it byte for byte too).
  it('the slots migration follows it, without an explicit transaction, with the same rules block', () => {
    const names = fs.readdirSync(migrationsDir).filter((name) => /^\d{14}_/.test(name)).sort();
    const slots = names.filter((name) => name.endsWith('_item_slots'));
    expect(slots).toHaveLength(1);
    expect(slots[0] > '20261104120000_families_model').toBe(true);
    const sql = migration('_item_slots');
    const statements = sql.replace(/--.*$/gm, '');
    expect(statements).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK)\s*;/i);
    expect(statements).not.toMatch(/CONCURRENTLY|VACUUM/i);
    const rules = (text: string) => text.slice(text.indexOf('-- >>> families rules'), text.indexOf('-- <<< families rules'));
    expect(rules(sql)).not.toBe('');
    expect(rules(sql)).toBe(rules(familiesMigration()));
    expect(sql).toContain('DROP COLUMN "slotColumn"');
    expect(sql).toContain('DROP COLUMN "slotRow"');
  });
});

describe('pickProductFields', () => {
  it('keeps the family fields that are set, including an explicit null', () => {
    expect(pickProductFields({ name: 'Talbot', region: null, purchasePrice: 20, cellarId: 'c1' }))
      .toEqual({ name: 'Talbot', region: null });
  });

  it('drops undefined values', () => {
    expect(pickProductFields({ name: 'Talbot', region: undefined })).toEqual({ name: 'Talbot' });
  });
});

describe('todayAsPurchaseDate (D6)', () => {
  it('is today in the API time zone, at midnight UTC so a @db.Date column stores that day', () => {
    const now = new Date(2026, 0, 15, 0, 30); // 00:30 local time
    expect(todayAsPurchaseDate(now).toISOString()).toBe('2026-01-15T00:00:00.000Z');
  });
});

describe('writeProductFields (#471, D22)', () => {
  it('writes the family only: its units carry no copy, their updatedAt is left alone', async () => {
    const client = { product: { update: vi.fn(async () => ({ id: 'p1' })) }, $executeRaw: vi.fn() };

    await writeProductFields(client as never, 'p1', { region: 'Médoc', updatedBy: 'u1' });

    expect(client.product.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { region: 'Médoc', updatedBy: 'u1' } });
    expect(client.$executeRaw).not.toHaveBeenCalled();
  });
});

// #471 (A1 review): the calendar moves the alert, not an edit — no `updatedAt`
// moves, and none read earlier is carried back.
describe('writeAlertStatus', () => {
  it('writes the family in SQL, without any updatedAt', async () => {
    const client = { $executeRaw: vi.fn() };

    await writeAlertStatus(client as never, 'p1', 'peak');

    const statements = client.$executeRaw.mock.calls.map(([sql, ...values]) => ({ sql: (sql as string[]).join('?'), values }));
    expect(statements).toEqual([
      { sql: expect.stringContaining('UPDATE "products" SET "alertStatus"'), values: ['peak', 'p1'] },
    ]);
    for (const { sql } of statements) expect(sql).not.toContain('updatedAt');
  });
});

describe('toItemView (#471: the flat record of /api/inventory)', () => {
  const product = {
    ...Object.fromEntries(PRODUCT_FIELDS.map((field) => [field, null])),
    name: 'Talbot', region: 'Médoc', fieldSources: { name: 'ocr' }, collections: [{ id: 'col1' }],
  };

  it('reads the description, its sources and collections on the family, the rest on the unit', () => {
    const view = toItemView({
      id: 'b1', purchasePrice: 20, name: 'stale', region: 'stale',
      fieldSources: { region: 'ocr', purchasePrice: 'import_csv' },
      product: product as never,
    });

    expect(view).toMatchObject({
      id: 'b1', purchasePrice: 20, name: 'Talbot', region: 'Médoc', collections: [{ id: 'col1' }],
      fieldSources: { purchasePrice: 'import_csv', name: 'ocr' },
    });
    expect(view).not.toHaveProperty('lockedFields');
    expect(view).not.toHaveProperty('product');
  });

  // #589: the finish stamp dates the consumption figures only; no reader of /api/inventory gets it.
  it('leaves out the finish stamp, like the unit view of /api/products', () => {
    const view = toItemView({
      id: 'b1', finishedAt: new Date('2026-03-10'), finishedBy: 'u1', fieldSources: null, product: product as never,
    });

    expect(view).toMatchObject({ id: 'b1' });
    expect(view).not.toHaveProperty('finishedAt');
    expect(view).not.toHaveProperty('finishedBy');
  });

  it('has no field sources when neither side has any', () => {
    const view = toItemView({ fieldSources: null, product: { ...product, fieldSources: null } as never });
    expect(view.fieldSources).toBeNull();
  });
});

describe('lockFamilies (lock order, #787 review)', () => {
  it('locks each family once, by code unit, whatever the order given', async () => {
    const queryRaw = vi.fn();
    await lockFamilies({ $queryRaw: queryRaw } as never, ['p2', 'P9', 'p1', 'p2']);

    expect(queryRaw.mock.calls.map((call) => call[1])).toEqual(['P9', 'p1', 'p2']);
  });

  it('orders ids by code unit, never by locale', () => {
    expect(['b', 'B', 'a'].sort(compareFamilyIds)).toEqual(['B', 'a', 'b']);
  });
});

// FEAT-121 (design.md « Provenance et enrichissement »): a source's entry is an object; an unreadable one is manual.
describe('fieldSourcesOf / nextSources (FEAT-05, FEAT-121)', () => {
  const vivino = { source: 'enrichment' as const, provider: 'vivino' as const, url: 'https://www.vivino.com/w/1' };

  it('FEAT-121-AC3: reads the scan, import and maturity-reference tags and the sources, and ignores what it cannot read', () => {
    expect(fieldSourcesOf({
      name: 'ocr', region: vivino, curveShape: 'maturity_reference', purchasePrice: 'import_csv',
      color: 'enrichment', vintage: { ...vivino, url: 'http://www.vivino.com/w/1' }, grapeVarieties: { ...vivino, provider: 'whiskybase' },
      notes: 42,
    })).toEqual({ name: 'ocr', region: vivino, curveShape: 'maturity_reference', purchasePrice: 'import_csv' });
    expect(fieldSourcesOf(['ocr'])).toEqual({});
    expect(fieldSourcesOf(null)).toEqual({});
  });

  it('FEAT-121-AC3: a field written by hand loses its source; one written with its source keeps it', () => {
    const current = { fieldSources: { region: vivino, appellation: vivino, curveShape: 'maturity_reference' } as Prisma.JsonValue };

    expect(nextSources(current, () => true, { touched: ['region', 'curveShape'] }))
      .toEqual({ fieldSources: { appellation: vivino } });
    expect(nextSources(current, () => true, { touched: ['region'], fieldSources: { region: vivino } })).toEqual({});
    expect(nextSources(current, () => true, { touched: ['color'], fieldSources: { color: vivino } }))
      .toEqual({ fieldSources: { region: vivino, appellation: vivino, curveShape: 'maturity_reference', color: vivino } });
  });
});

// FEAT-121 (#1081, #468, #919): what the migration takes away, and the curve origin it keeps.
describe('the enrichment migration (FEAT-121)', () => {
  const sql = () => migration('_enrichment_sources');

  it('FEAT-121-AC13: drops the field locks on wines and bottles, and the old Vivino and Whiskybase keys with their history', () => {
    expect(sql()).toMatch(/ALTER TABLE "products" DROP COLUMN "lockedFields"/);
    expect(sql()).toMatch(/ALTER TABLE "bottles" DROP COLUMN "lockedFields"/);
    expect(sql()).toMatch(/DROP COLUMN "vivinoKeyEnc"/);
    expect(sql()).toMatch(/DROP COLUMN "whiskybaseKeyEnc"/);
    expect(sql()).toMatch(/DELETE FROM "config_change_logs" WHERE "fieldName" IN \('vivinoKeyEnc', 'whiskybaseKeyEnc', 'integrations'\)/);
  });

  it('FEAT-121-AC13: tags an unlocked curve as filled in from a maturity reference before the locks go', () => {
    const text = sql();
    expect(text.indexOf('"curveShape": "maturity_reference"')).toBeGreaterThan(-1);
    expect(text.indexOf('"curveShape": "maturity_reference"')).toBeLessThan(text.indexOf('DROP COLUMN "lockedFields"'));
    expect(text).toMatch(/NOT \('curveShape' = ANY \("lockedFields"\)\)/);
  });

  it('FEAT-121-AC1: adds both switches, off', () => {
    expect(sql()).toMatch(/ADD COLUMN "enrichmentVivinoEnabled" BOOLEAN NOT NULL DEFAULT false/);
    expect(sql()).toMatch(/ADD COLUMN "enrichmentLinkEnabled" BOOLEAN NOT NULL DEFAULT false/);
  });
});
