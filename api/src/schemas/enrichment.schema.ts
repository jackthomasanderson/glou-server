import { z } from 'zod';
import {
  ENRICHMENT_FIELDS, ENRICHMENT_QUERY_MAX_LENGTH, ENRICHMENT_SOURCES, ENRICHMENT_URL_MAX_LENGTH, SOURCE_READING_KEYS,
  VIVINO_FLAVOR_GROUPS, VIVINO_FLAVOR_GROUPS_MAX, VIVINO_TASTE_AXES,
  type EnrichmentSourceId, type SourceReadingKey,
} from '../../../shared/enrichment';
import { WINE_COLORS } from '../../../shared/inventory';

// FEAT-121 (#999): what a member sends about a source — a lookup, and, once
// the review applied, the provenance of the values checked and the readings.

/** An `https` address (the only scheme a source page or its photo is read over). */
export const httpsUrlSchema = z.string().trim().max(ENRICHMENT_URL_MAX_LENGTH).refine((value) => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}, { message: 'An https:// address is expected' });

const text = z.string().trim().min(1).max(ENRICHMENT_QUERY_MAX_LENGTH);

/** POST /api/enrichment/vivino/lookup: the wine as typed (Vivino needs the producer at least). */
export const vivinoLookupSchema = z.strictObject({
  producer: text,
  name: z.string().trim().max(ENRICHMENT_QUERY_MAX_LENGTH).optional(),
  vintage: z.number().int().min(1000).max(3000).nullable().optional(),
  // Vivino knows wines and sparkling wines only.
  category: z.enum(['wine', 'sparkling']),
  color: z.enum(WINE_COLORS).nullable().optional(),
});

/**
 * POST /api/enrichment/link/lookup: the address of the page, `http` or
 * `https` only; an `http` page is read over `https` (the only scheme the
 * server reads, `assertUrlAllowed`).
 */
export const linkLookupSchema = z.strictObject({
  url: z.string().trim().min(1).max(ENRICHMENT_URL_MAX_LENGTH).transform((value, ctx) => {
    try {
      const url = new URL(value);
      if (url.protocol === 'http:') url.protocol = 'https:';
      if (url.protocol === 'https:') return url.toString();
    } catch {
      // Reported below.
    }
    ctx.addIssue({ code: 'custom', message: 'An http:// or https:// address is expected' });
    return z.NEVER;
  }),
});

/** POST /api/enrichment/photo and GET /api/enrichment/photo-preview: the photo of a proposal. */
export const enrichmentPhotoSchema = z.strictObject({
  source: z.enum(ENRICHMENT_SOURCES),
  url: httpsUrlSchema,
});

// ─── Provenance and readings written with a review applied ──────────────────

const enrichmentFieldSourceSchema = z.strictObject({
  source: z.literal('enrichment'),
  provider: z.enum(ENRICHMENT_SOURCES),
  url: httpsUrlSchema,
});

/** The keys a value received from a source may tag: a proposable field, the photo, a reading. */
const ENRICHED_KEYS: ReadonlySet<string> = new Set([...ENRICHMENT_FIELDS, 'photoUrl', ...SOURCE_READING_KEYS]);

/** Readings only Vivino gives (a pasted page may give a price seen, never a rating nor a taste). */
const VIVINO_ONLY: ReadonlySet<string> = new Set<SourceReadingKey>(['vivinoRating', 'vivinoTaste']);

/**
 * The provenance a member's write may carry (design.md, « Provenance et
 * enrichissement »): a value checked in the review (`enrichment`, on a
 * proposable field, the photo or a reading), or a curve filled in from a
 * maturity reference (`maturity_reference`, on `curveShape` only). Scan and
 * import sources are the server's own, never taken from a client.
 */
export const clientFieldSourcesSchema = z
  .record(z.string().max(50), z.union([z.literal('maturity_reference'), enrichmentFieldSourceSchema]))
  .superRefine((sources, ctx) => {
    for (const [key, source] of Object.entries(sources)) {
      const fits = source === 'maturity_reference'
        ? key === 'curveShape'
        : ENRICHED_KEYS.has(key) && (!VIVINO_ONLY.has(key) || source.provider === 'vivino');
      if (!fits) ctx.addIssue({ code: 'custom', path: [key], message: 'This field cannot carry this source' });
    }
  });

export type ClientFieldSources = z.infer<typeof clientFieldSourcesSchema>;

const readAtSchema = z.iso.datetime({ offset: true });

const vivinoRatingInputSchema = z.strictObject({
  rating: z.number().min(0).max(5),
  ratingCount: z.number().int().min(0).max(1_000_000_000),
  readAt: readAtSchema,
});

const seenPriceInputSchema = z.strictObject({
  // The column holds 12 digits, 2 of them after the point.
  amount: z.number().min(0).max(9_999_999_999.99),
  currency: z.string().regex(/^[A-Z]{3}$/),
  readAt: readAtSchema,
});

const vivinoTasteInputSchema = z.strictObject({
  structure: z.strictObject(Object.fromEntries(
    VIVINO_TASTE_AXES.map((axis) => [axis, z.number().min(0).max(1).optional()]),
  ) as Record<(typeof VIVINO_TASTE_AXES)[number], z.ZodOptional<z.ZodNumber>>),
  flavorGroups: z.array(z.enum(VIVINO_FLAVOR_GROUPS)).max(VIVINO_FLAVOR_GROUPS_MAX),
  readAt: readAtSchema,
});

/** What a review applied writes besides the description: each reading a block, or `null` to clear it. */
export const sourceReadingsShape = {
  vivinoRating: vivinoRatingInputSchema.nullable().optional(),
  seenPrice: seenPriceInputSchema.nullable().optional(),
  vivinoTaste: vivinoTasteInputSchema.nullable().optional(),
};

/**
 * A provenance only goes with what the same write sets: a field written with
 * a value, a reading given. Added by `.superRefine` to the schemas of the
 * writes that take one (PATCH /api/products/:id, POST /api/inventory).
 */
export function checkSourcesWritten(
  write: Record<string, unknown> & { fieldSources?: ClientFieldSources },
  ctx: z.RefinementCtx,
): void {
  for (const key of Object.keys(write.fieldSources ?? {})) {
    const value = write[key];
    if (value === undefined || value === null || value === '') {
      ctx.addIssue({ code: 'custom', path: ['fieldSources', key], message: 'A source goes with a value written' });
    }
  }
  // A reading is always shown with its source (« selon Vivino » and its link).
  for (const key of SOURCE_READING_KEYS) {
    if (write[key] != null && !write.fieldSources?.[key]) {
      ctx.addIssue({ code: 'custom', path: ['fieldSources', key], message: 'A reading goes with its source' });
    }
  }
}

/** The sources a write's provenance names (checked against their switches). */
export function providersOf(sources: ClientFieldSources | undefined): EnrichmentSourceId[] {
  return [...new Set(Object.values(sources ?? {}).flatMap((source) => (typeof source === 'object' ? [source.provider] : [])))];
}

/**
 * POST /api/inventory: the provenance and readings of a review applied in the
 * add form, read off the body beside the entry (as `distinctFrom`).
 */
export const createExtrasSchema = z
  .looseObject({ fieldSources: clientFieldSourcesSchema.optional(), ...sourceReadingsShape })
  .superRefine(checkSourcesWritten);
