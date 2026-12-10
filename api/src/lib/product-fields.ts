import { Prisma, type Product } from '@prisma/client';
import type { PrismaClientOrTx } from './prisma';
import { FIELD_SOURCE_TAGS, type AlertStatus, type FieldSource } from '../../../shared/inventory';
import { isEnrichmentSource } from '../../../shared/enrichment';
import type { FieldSources, ItemView } from '../../../shared/product';

/**
 * #471 (FEAT-92/94): the input fields that belong to the family (`Product`)
 * rather than to its physical units (`InventoryItem`) — design.md, "Où vit une
 * donnée" (decisions D1/D19): the whole description, technical sheet
 * included, plus what is true of every bottle of
 * the wine (drinking window, alerts, reminder, photo, notes, tags).
 *
 * Bookkeeping columns (`fieldSources`, `updatedBy`, `userId`, `deletedAt`)
 * are written by the services themselves, never copied from an input; so are
 * the readings of a source (FEAT-121, `SOURCE_READING_COLUMNS`). The families migration copies exactly these columns; a test
 * keeps the two lists equal.
 */
export const PRODUCT_FIELDS = [
  'category', 'name', 'producer', 'tags', 'photoUrl', 'notes',
  // Wine & Sparkling
  'vintage', 'color', 'region', 'grapeVarieties', 'alcoholDegree', 'needsAeration', 'serviceTemp',
  'lotNumber', 'batchDate', 'appellation', 'classification',
  'sparklingType', 'sugarLevel', 'disgorgingDate', 'baseYear',
  // Spirit
  'spiritType', 'edition', 'declaredAge', 'caskType', 'additions', 'aromaticProfile',
  'isSingleCask', 'caskNumber', 'caskProof',
  // Cigar
  'format', 'manufactureYear', 'leafOrigin', 'factoryCode', 'recommendedHumidity', 'humidificationSystem',
  // Drinking window, alerts, reminder
  'peakMaturityFrom', 'peakMaturityTo', 'curveShape', 'alertsPaused', 'consumptionPostponedUntil',
  'reminderDate', 'alertStatus',
] as const satisfies readonly Prisma.ProductScalarFieldEnum[];

export type ProductField = (typeof PRODUCT_FIELDS)[number];

const PRODUCT_FIELD_SET: ReadonlySet<string> = new Set(PRODUCT_FIELDS);

export const isProductField = (field: string): field is ProductField => PRODUCT_FIELD_SET.has(field);

/** The family fields present in `data` (an explicit `null` is kept, `undefined` dropped). */
export function pickProductFields<T extends object>(data: T): Partial<Pick<T, Extract<keyof T, ProductField>>> {
  return Object.fromEntries(
    Object.entries(data).filter(([field, value]) => value !== undefined && isProductField(field)),
  ) as Partial<Pick<T, Extract<keyof T, ProductField>>>;
}

/**
 * D6: default purchase day of a new unit — today in the API's time zone
 * (`TZ`), as midnight UTC, which is how Prisma stores a `@db.Date` day.
 */
export function todayAsPurchaseDate(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

/** D6: a purchase day as exchanged, `YYYY-MM-DD` → the midnight-UTC Date Prisma stores in a `@db.Date` column. */
export const purchaseDayToDate = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** D6: a stored purchase day (midnight UTC) → `YYYY-MM-DD`, how every contract exchanges it. */
export const purchaseDayOf = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);

/**
 * D6: the purchase day of new copies from an input — today in the API's
 * time zone when absent, none when emptied (null).
 */
export const purchaseDayFromInput = (day: string | null | undefined): Date | null =>
  day === undefined ? todayAsPurchaseDate() : day === null ? null : purchaseDayToDate(day);

/**
 * What {@link writeProductFields} may write: family fields and the family's
 * own bookkeeping. `updatedAt` only to carry it over in a maintenance pass.
 */
export type ProductWrite = Pick<
  Prisma.ProductUncheckedUpdateInput,
  ProductField | SourceReadingColumn | 'fieldSources' | 'updatedBy' | 'updatedAt'
>;

/**
 * FEAT-121: the columns of what a source read about the wine (note Vivino,
 * prix vu, goût selon Vivino) — on the family only, never description fields
 * (not in `PRODUCT_FIELDS`, not in `productKey`, not a disagreement).
 */
export const SOURCE_READING_COLUMNS = [
  'vivinoRating', 'vivinoRatingCount', 'vivinoRatingReadAt',
  'seenPrice', 'seenPriceCurrency', 'seenPriceReadAt',
  'vivinoTaste', 'vivinoTasteReadAt',
] as const satisfies readonly Prisma.ProductScalarFieldEnum[];
export type SourceReadingColumn = (typeof SOURCE_READING_COLUMNS)[number];

/**
 * #471: the one way to write a family's fields: `Product` only (bumping its
 * `updatedAt`); its units carry no copy of them (D22: a description change
 * never moves a unit's `updatedAt`, so it never puts a pending offline change
 * of a unit in conflict).
 */
export async function writeProductFields(client: PrismaClientOrTx, productId: string, data: ProductWrite): Promise<Product> {
  return client.product.update({ where: { id: productId }, data });
}

/**
 * #471 (F2 review): serialises every write of a family's fields. Two members
 * changing the region and the colour through two sibling bottles, or each one
 * end of the drinking window, used to read the family outside the
 * transaction and recompute its sources, window and alert from that stale
 * copy: one source was lost, or the window ended up reversed. Call it in the
 * transaction, before reading the family.
 */
export async function lockFamily(client: PrismaClientOrTx, productId: string): Promise<void> {
  await client.$queryRaw`SELECT 1 FROM "products" WHERE "id" = ${productId} FOR UPDATE`;
}

/**
 * #471 (lock order, #787 review): the one order in which families are
 * locked — by code unit, the same everywhere, whatever the runtime's locale.
 */
export const compareFamilyIds = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * #471 (lock order, #787 review): locks every family of `productIds` once, in
 * {@link compareFamilyIds} order. A transaction that writes units of several
 * families calls it before its first write, so that two of them, or one and
 * a description write (family lock, then copy onto its units), never wait on
 * each other in a cycle (40P01).
 */
export async function lockFamilies(client: PrismaClientOrTx, productIds: Iterable<string>): Promise<void> {
  for (const productId of [...new Set(productIds)].sort(compareFamilyIds)) await lockFamily(client, productId);
}

/**
 * #471: the derived `alertStatus` of a family, written in SQL so that no `updatedAt` moves — it changes with the calendar, not with
 * an edit, and must neither put a client's `expectedUpdatedAt` in conflict
 * nor carry back an `updatedAt` read earlier.
 */
export async function writeAlertStatus(client: PrismaClientOrTx, productId: string, status: AlertStatus): Promise<void> {
  await client.$executeRaw`UPDATE "products" SET "alertStatus" = ${status}::"AlertStatus" WHERE "id" = ${productId}`;
}

/** A unit row read with its family (and the family's collections, when included). */
export interface ItemWithProduct {
  fieldSources: Prisma.JsonValue;
  product: Pick<Product, ProductField | 'fieldSources'>;
}

/**
 * The flat record `/api/inventory*` keeps serving: a unit with its family's
 * description. #589: without the finish stamp (`finishedAt`/`finishedBy`),
 * which only dates the consumption figures — as in the unit view (ItemView).
 */
export type FlatItemView<I extends ItemWithProduct> = Omit<I, 'product' | ProductField | 'fieldSources' | 'purchasedAt' | 'finishedAt' | 'finishedBy'>
  & Pick<I['product'], ProductField>
  & { fieldSources: FieldSources | null }
  // D6: the purchase day goes out as `YYYY-MM-DD`.
  & (I extends { purchasedAt: Date | null } ? { purchasedAt: string | null } : unknown)
  & (I['product'] extends { collections: infer C } ? { collections: C } : unknown);

const FIELD_SOURCE_TAG_SET: ReadonlySet<string> = new Set(FIELD_SOURCE_TAGS);

/**
 * One `fieldSources` entry as stored, or null when it cannot be read: a known
 * tag, or (FEAT-121) a value received from a source with its `https` page.
 */
export function readFieldSource(value: unknown): FieldSource | null {
  if (typeof value === 'string') return FIELD_SOURCE_TAG_SET.has(value) ? value as FieldSource : null;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const entry = value as Record<string, unknown>;
  if (entry.source !== 'enrichment' || !isEnrichmentSource(entry.provider) || typeof entry.url !== 'string') return null;
  if (!entry.url.startsWith('https://')) return null;
  return { source: 'enrichment', provider: entry.provider, url: entry.url };
}

/**
 * A `fieldSources` column (`Json?`, shape `{ [field]: source }`) as a map of
 * readable entries; an entry that cannot be read is left out (manual).
 */
export function fieldSourcesOf(value: Prisma.JsonValue): FieldSources {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  const sources: FieldSources = {};
  for (const [field, entry] of Object.entries(value)) {
    const source = readFieldSource(entry);
    if (source) sources[field] = source;
  }
  return sources;
}

/**
 * #471: the flat view of a unit — the contract of `/api/inventory*` for the
 * readers not migrated to families yet. The description, its field sources
 * and its collections are read on the family (the source of truth), the rest
 * on the unit.
 */
export function toItemView<I extends ItemWithProduct>(item: I): FlatItemView<I> {
  const { product, finishedAt: _at, finishedBy: _by, ...unit } = item as I & { finishedAt?: unknown; finishedBy?: unknown };
  const description = Object.fromEntries(PRODUCT_FIELDS.map((field) => [field, product[field]]));
  const unitSources = Object.entries(fieldSourcesOf(unit.fieldSources)).filter(([field]) => !isProductField(field));
  const fieldSources = { ...Object.fromEntries(unitSources), ...fieldSourcesOf(product.fieldSources) };
  return {
    ...unit,
    ...description,
    ...('purchasedAt' in unit ? { purchasedAt: purchaseDayOf(unit.purchasedAt as Date | null) } : {}),
    fieldSources: Object.keys(fieldSources).length > 0 ? fieldSources : null,
    ...('collections' in product ? { collections: product.collections } : {}),
  } as unknown as FlatItemView<I>;
}

/**
 * FEAT-05 bookkeeping of one table — the family or the unit, each for its
 * own fields (#471, D1), told apart by `belongs`. A field written by this
 * call loses its provenance (the value is the member's, #1081), unless the
 * call gives it one (`fieldSources`: a value received from a source and
 * checked in the review screen, FEAT-121). Returns the column only when it
 * changes.
 */
export function nextSources(
  current: { fieldSources: Prisma.JsonValue },
  belongs: (field: string) => boolean,
  options: { touched: string[]; fieldSources?: Partial<FieldSources> },
): { fieldSources?: FieldSources } {
  const given = options.fieldSources ?? {};
  const existing = fieldSourcesOf(current.fieldSources);
  const next: FieldSources = { ...existing };
  for (const key of options.touched.filter(belongs)) {
    if (!(key in given)) delete next[key];
  }
  for (const [key, source] of Object.entries(given)) {
    if (source && belongs(key)) next[key] = source;
  }
  return JSON.stringify(next) !== JSON.stringify(existing) ? { fieldSources: next } : {};
}

/**
 * FEAT-93: the live cells of a unit, as every read feeding {@link toUnitView}
 * or {@link toItemView} includes them (`include: { slots: UNIT_SLOTS_INCLUDE }`
 * or `...UNIT_SLOTS`), by row then column.
 */
export const UNIT_SLOTS_INCLUDE = {
  where: { deletedAt: null },
  select: { id: true, column: true, row: true },
  orderBy: [{ row: 'asc' }, { column: 'asc' }],
} as const satisfies Prisma.InventoryItem$slotsArgs;
export const UNIT_SLOTS = { slots: UNIT_SLOTS_INCLUDE } as const;

/** What {@link toUnitView} reads: a unit row, money columns as numbers or Decimals. */
export type UnitRow = Omit<ItemView, 'purchasedAt' | 'fieldSources' | 'purchasePrice' | 'estimatedValue'> & {
  purchasedAt: Date | null;
  fieldSources: Prisma.JsonValue;
  purchasePrice: number | Prisma.Decimal | null;
  estimatedValue: number | Prisma.Decimal | null;
};

/** The unit's own columns, exactly the {@link ItemView} contract (D9): no description, no locks. */
const ITEM_VIEW_FIELDS = [
  'id', 'productId', 'userId', 'updatedBy', 'cellarId', 'slots', 'location',
  'purchasePlace', 'bottleSize', 'quantity', 'cigarsPerBox', 'cigarsLeft', 'isOpened', 'fillLevel',
  'openedAt', 'parentItemId', 'writtenOffAt', 'needsReview', 'deletedAt', 'createdAt', 'updatedAt',
] as const satisfies readonly (keyof ItemView)[];

// The money extension (lib/prisma.ts) only reaches a unit read at the top
// level; a unit included under its family arrives as a Decimal.
const money = (value: number | Prisma.Decimal | null): number | null =>
  value === null ? null : typeof value === 'number' ? value : value.toNumber();

/**
 * #471 (D9): a unit as /api/products serves it — its own columns only. The
 * purchase day goes out as `YYYY-MM-DD` (D6), and `fieldSources` keeps the
 * unit's own fields (sources of description fields, left on older units, belong to the family).
 */
export function toUnitView(row: UnitRow): ItemView {
  const unit = Object.fromEntries(ITEM_VIEW_FIELDS.map((field) => [field, row[field]])) as Pick<ItemView, (typeof ITEM_VIEW_FIELDS)[number]>;
  const sources = Object.entries(fieldSourcesOf(row.fieldSources)).filter(([field]) => !isProductField(field));
  return {
    ...unit,
    purchasePrice: money(row.purchasePrice),
    estimatedValue: money(row.estimatedValue),
    purchasedAt: purchaseDayOf(row.purchasedAt),
    fieldSources: sources.length > 0 ? Object.fromEntries(sources) : null,
  };
}

/** A unit row as /api/products serves it, with its live cells read (FEAT-93). */
export async function unitViewOf(client: PrismaClientOrTx, row: Omit<UnitRow, 'slots'>): Promise<ItemView> {
  const slots = await client.itemSlot.findMany({ where: { itemId: row.id, ...UNIT_SLOTS_INCLUDE.where }, select: UNIT_SLOTS_INCLUDE.select, orderBy: [...UNIT_SLOTS_INCLUDE.orderBy] });
  return toUnitView({ ...row, slots });
}
