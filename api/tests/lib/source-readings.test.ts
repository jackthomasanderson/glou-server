import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';
import { mergedReadings, readingColumns, readingsOf, vivinoTasteOf } from '../../src/lib/source-readings';
import { sumTotals, UNIT_TOTALS_SELECT } from '../../src/lib/stock-units';

const NONE = {
  vivinoRating: null, vivinoRatingCount: null, vivinoRatingReadAt: null,
  seenPrice: null, seenPriceCurrency: null, seenPriceReadAt: null, vivinoTaste: null, vivinoTasteReadAt: null,
};
const readAt = '2026-12-04T10:00:00.000Z';

describe('the readings of a source (FEAT-121)', () => {
  it('FEAT-121-AC14: keeps only the sliders Vivino gave (0 to 1) and the five most cited flavour groups it knows', () => {
    expect(vivinoTasteOf({
      structure: { intensity: 0.8, sweetness: 1.4, tannin: 'high', acidity: 0 },
      flavorGroups: ['black_fruit', 'oak', 'umami', 'earth', 'spices', 'floral', 'vegetal'],
    })).toEqual({ structure: { intensity: 0.8, acidity: 0 }, flavorGroups: ['black_fruit', 'oak', 'earth', 'spices', 'floral'] });
    expect(vivinoTasteOf({ structure: {}, flavorGroups: [] })).toBeNull();
    expect(vivinoTasteOf('taste')).toBeNull();
  });

  it('FEAT-121-AC7: serves the price seen as a number, in its own currency, with the day it was read', () => {
    expect(readingsOf({
      ...NONE, seenPrice: new Prisma.Decimal('18.00'), seenPriceCurrency: 'USD', seenPriceReadAt: new Date(readAt),
      vivinoTaste: { structure: {}, flavorGroups: [] }, vivinoTasteReadAt: new Date(readAt),
    })).toEqual({ ...NONE, seenPrice: 18, seenPriceCurrency: 'USD', seenPriceReadAt: new Date(readAt) });
  });

  it('FEAT-121-AC7: writes each reading checked as one block, and clears one as a block', () => {
    expect(readingColumns({ vivinoRating: { rating: 4.2, ratingCount: 1234, readAt }, seenPrice: null })).toEqual({
      vivinoRating: 4.2, vivinoRatingCount: 1234, vivinoRatingReadAt: new Date(readAt),
      seenPrice: null, seenPriceCurrency: null, seenPriceReadAt: null,
    });
    expect(readingColumns({ vivinoTaste: null })).toEqual({ vivinoTaste: Prisma.DbNull, vivinoTasteReadAt: null });
  });

  it('a merge keeps the most recent reading of each source as a block, and names the family it came from', () => {
    const older = { ...NONE, id: 'a', vivinoRating: 4, vivinoRatingCount: 10, vivinoRatingReadAt: new Date('2026-01-01'), seenPrice: 9, seenPriceCurrency: 'EUR', seenPriceReadAt: new Date('2026-03-01') };
    const newer = { ...NONE, id: 'b', vivinoRating: 4.4, vivinoRatingCount: 50, vivinoRatingReadAt: new Date('2026-06-01') };

    const { columns, owners } = mergedReadings([older, newer] as never[]);

    expect(columns).toEqual({
      vivinoRating: 4.4, vivinoRatingCount: 50, vivinoRatingReadAt: new Date('2026-06-01'),
      seenPrice: 9, seenPriceCurrency: 'EUR', seenPriceReadAt: new Date('2026-03-01'),
    });
    expect([...owners.entries()].map(([key, family]) => [key, (family as { id: string }).id]))
      .toEqual([['vivinoRating', 'b'], ['seenPrice', 'a']]);
  });
});

// FEAT-121 (AC7): the price seen and the rating are never the cellar's value
// nor its spending — the value rule reads the bottles' own prices only.
describe('FEAT-121-AC7: the value of the cellar never reads a price seen', () => {
  it('counts the estimated value, else the purchase price, of the bottles', () => {
    const totals = sumTotals([{
      quantity: 2, isOpened: false, fillLevel: null, cigarsPerBox: null, cigarsLeft: null, writtenOffAt: null,
      purchasePrice: 20, estimatedValue: null,
      product: { category: 'wine', seenPrice: 300 },
    }] as never);

    expect(totals.value).toBe(40);
    expect(JSON.stringify(UNIT_TOTALS_SELECT)).not.toMatch(/seenPrice|vivinoRating/);
  });

  it('no value, spending or analytics code reads the readings of a source', () => {
    const src = path.join(__dirname, '../../src');
    for (const file of ['lib/stock-units.ts', 'lib/finished-item.ts', 'services/analytics.service.ts', 'services/cellar.service.ts', 'services/stats.service.ts', 'services/budget.service.ts']) {
      const text = fs.readFileSync(path.join(src, file), 'utf8');
      expect(text, file).not.toMatch(/seenPrice|vivinoRating|vivinoTaste/);
    }
  });
});
