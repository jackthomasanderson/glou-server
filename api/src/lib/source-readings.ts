import { Prisma, type Product } from '@prisma/client';
import {
  SOURCE_READING_KEYS, VIVINO_FLAVOR_GROUPS, VIVINO_FLAVOR_GROUPS_MAX, VIVINO_TASTE_AXES,
  type SourceReadingKey, type SourceReadingsInput, type VivinoFlavorGroup, type VivinoTaste,
} from '../../../shared/enrichment';
import type { ProductSourceReadings } from '../../../shared/product';
import { toNumber } from './decimal';
import type { SourceReadingColumn } from './product-fields';

// FEAT-121: what a source read about a wine (« Note Vivino », « Prix vu »,
// « Goût selon Vivino ») — on the family only, beside its description and
// apart from it. Each reading is written or cleared as one block.

const FLAVOR_GROUP_SET: ReadonlySet<string> = new Set(VIVINO_FLAVOR_GROUPS);

/**
 * « Goût selon Vivino » as stored (`Product.vivinoTaste`, Json), or null when
 * it cannot be read: only the known sliders (0 to 1) and flavour groups.
 */
export function vivinoTasteOf(value: Prisma.JsonValue | undefined): VivinoTaste | null {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) return null;
  const { structure, flavorGroups } = value as Record<string, unknown>;
  const sliders: VivinoTaste['structure'] = {};
  if (structure !== null && typeof structure === 'object' && !Array.isArray(structure)) {
    for (const axis of VIVINO_TASTE_AXES) {
      const slider = (structure as Record<string, unknown>)[axis];
      if (typeof slider === 'number' && Number.isFinite(slider) && slider >= 0 && slider <= 1) sliders[axis] = slider;
    }
  }
  const groups = Array.isArray(flavorGroups)
    ? flavorGroups.filter((group): group is VivinoFlavorGroup => typeof group === 'string' && FLAVOR_GROUP_SET.has(group))
      .slice(0, VIVINO_FLAVOR_GROUPS_MAX)
    : [];
  return Object.keys(sliders).length > 0 || groups.length > 0 ? { structure: sliders, flavorGroups: groups } : null;
}

/** The readings of a family as served (`ProductSourceReadings`): a price as a number, the taste as its shape. */
export function readingsOf(row: Pick<Product, SourceReadingColumn>): ProductSourceReadings {
  const taste = vivinoTasteOf(row.vivinoTaste);
  return {
    vivinoRating: row.vivinoRating ?? null,
    vivinoRatingCount: row.vivinoRatingCount ?? null,
    vivinoRatingReadAt: row.vivinoRatingReadAt ?? null,
    // A family included under another read arrives with its price as a Decimal.
    seenPrice: toNumber(row.seenPrice),
    seenPriceCurrency: row.seenPriceCurrency ?? null,
    seenPriceReadAt: row.seenPriceReadAt ?? null,
    vivinoTaste: taste,
    vivinoTasteReadAt: taste ? row.vivinoTasteReadAt ?? null : null,
  };
}

/** The reading columns as written (a create or an update of a family). */
export interface ReadingWrite {
  vivinoRating?: number | null;
  vivinoRatingCount?: number | null;
  vivinoRatingReadAt?: Date | null;
  seenPrice?: number | null;
  seenPriceCurrency?: string | null;
  seenPriceReadAt?: Date | null;
  vivinoTaste?: Prisma.InputJsonObject | Prisma.NullTypes.DbNull;
  vivinoTasteReadAt?: Date | null;
}

/** The columns a review writes for the readings checked: each a block, or emptied as one (`null`). */
export function readingColumns(input: SourceReadingsInput): ReadingWrite {
  const columns: ReadingWrite = {};
  if (input.vivinoRating !== undefined) {
    const reading = input.vivinoRating;
    columns.vivinoRating = reading?.rating ?? null;
    columns.vivinoRatingCount = reading?.ratingCount ?? null;
    columns.vivinoRatingReadAt = reading ? new Date(reading.readAt) : null;
  }
  if (input.seenPrice !== undefined) {
    const reading = input.seenPrice;
    columns.seenPrice = reading?.amount ?? null;
    columns.seenPriceCurrency = reading?.currency ?? null;
    columns.seenPriceReadAt = reading ? new Date(reading.readAt) : null;
  }
  if (input.vivinoTaste !== undefined) {
    const reading = input.vivinoTaste;
    columns.vivinoTaste = reading ? { structure: { ...reading.structure }, flavorGroups: reading.flavorGroups } : Prisma.DbNull;
    columns.vivinoTasteReadAt = reading ? new Date(reading.readAt) : null;
  }
  return columns;
}

/** The columns of each reading, the day it was read last. */
const READING_BLOCKS = {
  vivinoRating: ['vivinoRating', 'vivinoRatingCount', 'vivinoRatingReadAt'],
  seenPrice: ['seenPrice', 'seenPriceCurrency', 'seenPriceReadAt'],
  vivinoTaste: ['vivinoTaste', 'vivinoTasteReadAt'],
} as const satisfies Record<SourceReadingKey, readonly SourceReadingColumn[]>;

/**
 * #471 merge: each reading of the merged family is the most recent one
 * among the families merged, taken as a block; `owners` names the family it
 * came from (its provenance goes with it).
 */
export function mergedReadings<F extends Pick<Product, SourceReadingColumn>>(
  families: readonly F[],
): { columns: Partial<Record<SourceReadingColumn, unknown>>; owners: Map<SourceReadingKey, F> } {
  const columns: Partial<Record<SourceReadingColumn, unknown>> = {};
  const owners = new Map<SourceReadingKey, F>();
  for (const key of SOURCE_READING_KEYS) {
    const block = READING_BLOCKS[key];
    const readAt = (family: F) => family[block[block.length - 1]] as Date | null;
    const owner = families
      .filter((family) => readAt(family) != null)
      .sort((a, b) => readAt(b)!.getTime() - readAt(a)!.getTime())[0];
    if (!owner) continue;
    owners.set(key, owner);
    for (const column of block) columns[column] = owner[column] ?? (column === 'vivinoTaste' ? Prisma.DbNull : null);
  }
  return { columns, owners };
}
