// FEAT-121 (#999): the sources that complete a wine's description — Vivino,
// or a page whose address the member pastes — shared by api/ and web/. A
// source proposes, it never writes: the member checks each field in the
// review screen. Import only from shared/.

import type { WineColor } from './inventory';

/** The sources Glou knows how to read, each behind its own switch (SystemConfig). */
export const ENRICHMENT_SOURCES = ['vivino', 'link'] as const;
export type EnrichmentSourceId = (typeof ENRICHMENT_SOURCES)[number];

export const isEnrichmentSource = (value: unknown): value is EnrichmentSourceId =>
  typeof value === 'string' && (ENRICHMENT_SOURCES as readonly string[]).includes(value);

/**
 * The provenance of a value received from a source (`fieldSources` entry):
 * the page of origin, whose site the mention « selon … » names and links to.
 */
export interface EnrichmentFieldSource {
  source: 'enrichment';
  provider: EnrichmentSourceId;
  /** The page of origin, `https` only. */
  url: string;
}

/** The name of Vivino as shown in « selon Vivino ». */
const VIVINO_SITE_NAME = 'Vivino';

/**
 * The site named in « selon … »: Vivino, or the host of a pasted page
 * (without `www.`), the same in the review screen and on the sheet.
 */
export function enrichmentSiteName(source: Pick<EnrichmentFieldSource, 'provider' | 'url'>): string {
  if (source.provider === 'vivino') return VIVINO_SITE_NAME;
  try {
    return new URL(source.url).hostname.replace(/^www\./, '');
  } catch {
    return source.url;
  }
}

/**
 * The description fields a source may propose — a subset of the family's
 * description (`PRODUCT_FIELDS` of the API), never a field of a bottle. The
 * drinking window is proposed and applied as one block (both ends).
 */
export const ENRICHMENT_FIELDS = [
  'name', 'producer', 'vintage', 'color', 'grapeVarieties', 'aromaticProfile', 'alcoholDegree',
  'peakMaturityFrom', 'peakMaturityTo', 'region', 'appellation',
] as const;
export type EnrichmentField = (typeof ENRICHMENT_FIELDS)[number];

/** The values a source proposes, field by field; a field the source does not know is absent. */
export interface EnrichmentFields {
  name?: string;
  producer?: string;
  vintage?: number;
  /** Vivino proposes red, white or rosé, never orange (it has no orange wine); a pasted page may say orange. */
  color?: WineColor;
  grapeVarieties?: string[];
  /**
   * Not proposed by a source as text: the review screen writes Vivino's
   * flavour groups ({@link VivinoTaste}) in the member's language, joined
   * within {@link AROMATIC_PROFILE_MAX_LENGTH}.
   */
  aromaticProfile?: string;
  alcoholDegree?: number;
  peakMaturityFrom?: number;
  peakMaturityTo?: number;
  region?: string;
  appellation?: string;
}

/** The structure sliders Vivino gives, each brought to one scale from 0 to 1 by the source. */
export const VIVINO_TASTE_AXES = ['intensity', 'sweetness', 'tannin', 'acidity', 'fizziness'] as const;
export type VivinoTasteAxis = (typeof VIVINO_TASTE_AXES)[number];

/** The flavour groups Vivino's community cites; any other group is left out. */
export const VIVINO_FLAVOR_GROUPS = [
  'black_fruit', 'red_fruit', 'citrus_fruit', 'tree_fruit', 'tropical_fruit', 'dried_fruit',
  'oak', 'earth', 'spices', 'floral', 'vegetal', 'microbio', 'non_oak',
] as const;
export type VivinoFlavorGroup = (typeof VIVINO_FLAVOR_GROUPS)[number];

/** The flavour groups kept: the most cited ones, this many at most. */
export const VIVINO_FLAVOR_GROUPS_MAX = 5;

/**
 * « Goût selon Vivino » (`Product.vivinoTaste`): the sliders Vivino gives
 * for this wine (only those), on a scale from 0 to 1, and the flavour groups
 * most cited, the most cited first.
 */
export interface VivinoTaste {
  structure: Partial<Record<VivinoTasteAxis, number>>;
  flavorGroups: VivinoFlavorGroup[];
}

/**
 * The five equal steps a slider is read in, in words, never as a figure:
 * « très léger », « plutôt léger », « équilibré », « plutôt puissant », « très puissant ».
 */
export const VIVINO_TASTE_STEPS = ['veryLow', 'low', 'balanced', 'high', 'veryHigh'] as const;
export type VivinoTasteStep = (typeof VIVINO_TASTE_STEPS)[number];

/** The step of a slider value (0 to 1): five equal steps, the top one closed. */
export function vivinoTasteStep(value: number): VivinoTasteStep {
  const clamped = Math.min(1, Math.max(0, value));
  return VIVINO_TASTE_STEPS[Math.min(VIVINO_TASTE_STEPS.length - 1, Math.floor(clamped * VIVINO_TASTE_STEPS.length))];
}

/** The longest aromatic profile a wine takes (the API's schema): the flavours joined keep within it. */
export const AROMATIC_PROFILE_MAX_LENGTH = 500;

/** The community rating read on Vivino: out of 5, with the number of ratings. */
export interface VivinoRatingReading {
  rating: number;
  ratingCount: number;
}

/** A price seen on a source, in the source's own currency (ISO 4217), never converted. */
export interface SeenPriceReading {
  amount: number;
  currency: string;
}

/**
 * What a source found for a wine (POST /api/enrichment/:source/lookup). It
 * writes nothing: the review screen shows it, and only the fields checked
 * there are written, with their provenance.
 */
export interface EnrichmentProposal {
  source: EnrichmentSourceId;
  /** The page of origin (« Voir la page »), `https`. */
  sourceUrl: string;
  /** The site named in « selon … » (Vivino, or the pasted page's site). */
  siteName: string;
  /** When the source was read (a proposal served from memory keeps its first reading). */
  readAt: Date;
  fields: EnrichmentFields;
  /** A photo of the wine on the source: shown through GET /api/enrichment/photo-preview, never loaded by the browser. */
  photo?: { url: string };
  vivinoRating?: VivinoRatingReading;
  seenPrice?: SeenPriceReading;
  vivinoTaste?: VivinoTaste;
}

/** Body of GET /api/enrichment/status: the sources switched on, for showing their buttons. */
export interface EnrichmentStatus {
  sources: EnrichmentSourceId[];
}

/** The longest producer, name or address a lookup takes. */
export const ENRICHMENT_QUERY_MAX_LENGTH = 200;
export const ENRICHMENT_URL_MAX_LENGTH = 2000;

/** POST /api/enrichment/vivino/lookup: the wine as typed. */
export interface VivinoLookupQuery {
  producer: string;
  name?: string;
  vintage?: number | null;
  category: 'wine' | 'sparkling';
  color?: WineColor | null;
}

/** POST /api/enrichment/link/lookup: the address of the page, `https`. */
export interface LinkLookupQuery {
  url: string;
}

/** Stable error codes of the enrichment routes, translated by the web. */
export const ENRICHMENT_ERROR_CODES = {
  /** No page of the source is close enough to the wine. */
  noMatch: 'ENRICHMENT_NO_MATCH',
  /** The source only knows the producer in another colour. */
  otherColorOnly: 'ENRICHMENT_OTHER_COLOR_ONLY',
  /** The source's pages can no longer be read (their format changed). */
  sourceChanged: 'ENRICHMENT_SOURCE_CHANGED',
  /** The source cannot be reached, refused, or is paused after a refusal. */
  sourceUnavailable: 'ENRICHMENT_SOURCE_UNAVAILABLE',
  /** A pasted page publishes no structured data (JSON-LD, OpenGraph) Glou can read. */
  noStructuredData: 'ENRICHMENT_NO_STRUCTURED_DATA',
  /** A pasted page is larger than {@link ENRICHMENT_PAGE_MAX_BYTES}: its reading was stopped. */
  pageTooLarge: 'ENRICHMENT_PAGE_TOO_LARGE',
  /** The source is switched off by the administrator. */
  sourceDisabled: 'ENRICHMENT_SOURCE_DISABLED',
  /** The photo proposed could not be stored (applying the other fields goes on). */
  photoFailed: 'ENRICHMENT_PHOTO_FAILED',
  /** The photo proposed is larger than a photo sent by hand. */
  photoTooLarge: 'ENRICHMENT_PHOTO_TOO_LARGE',
} as const;
export type EnrichmentErrorCode = (typeof ENRICHMENT_ERROR_CODES)[keyof typeof ENRICHMENT_ERROR_CODES];

/** The largest pasted page read, in bytes. */
export const ENRICHMENT_PAGE_MAX_BYTES = 5 * 1024 * 1024;

/** No keystroke in the name or the producer for this long: the add form looks the wine up on Vivino. */
export const ENRICHMENT_AUTO_LOOKUP_DELAY_MS = 2000;

/** POST /api/enrichment/photo: the photo of a proposal, stored with the instance's photos. */
export interface EnrichmentPhotoRequest {
  source: EnrichmentSourceId;
  url: string;
}

/** Answer of POST /api/enrichment/photo: the stored photo's path, as a photo sent by hand. */
export interface EnrichmentPhotoResult {
  path: string;
}

/**
 * What applying a review writes besides the description fields (PATCH
 * /api/products/:id, POST /api/inventory): each reading as one block with
 * the day it was read, or `null` to clear it. Its provenance is the entry
 * of the same name in `fieldSources`.
 */
export interface SourceReadingsInput {
  vivinoRating?: (VivinoRatingReading & { readAt: string }) | null;
  seenPrice?: (SeenPriceReading & { readAt: string }) | null;
  vivinoTaste?: (VivinoTaste & { readAt: string }) | null;
}

/** The `fieldSources` keys of the readings (they are not description fields). */
export const SOURCE_READING_KEYS = ['vivinoRating', 'seenPrice', 'vivinoTaste'] as const;
export type SourceReadingKey = (typeof SOURCE_READING_KEYS)[number];
