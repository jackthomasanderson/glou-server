import { AppError } from '../../lib/errors';
import {
  ENRICHMENT_ERROR_CODES,
  type EnrichmentErrorCode, type EnrichmentProposal, type EnrichmentSourceId,
} from '../../../../shared/enrichment';

// FEAT-121 (#999): what every enrichment source implements. A source reads
// pages only through the `PageReader` it is handed, which carries the
// instance's queue, spacing, pause and SSRF guard (enrichment.service.ts):
// adding a source is one file here, one entry in ENRICHMENT_SOURCES and one
// switch column.

/** The HTTP status each failure is answered with (the body is its code). */
const STATUS_BY_CODE: Record<EnrichmentErrorCode, number> = {
  [ENRICHMENT_ERROR_CODES.noMatch]: 404,
  [ENRICHMENT_ERROR_CODES.otherColorOnly]: 404,
  [ENRICHMENT_ERROR_CODES.noStructuredData]: 404,
  [ENRICHMENT_ERROR_CODES.sourceDisabled]: 404,
  [ENRICHMENT_ERROR_CODES.pageTooLarge]: 422,
  [ENRICHMENT_ERROR_CODES.photoTooLarge]: 422,
  [ENRICHMENT_ERROR_CODES.sourceChanged]: 502,
  [ENRICHMENT_ERROR_CODES.photoFailed]: 502,
  [ENRICHMENT_ERROR_CODES.sourceUnavailable]: 503,
};

/** A failure a source (or the enrichment service) reports on purpose, with its stable code. */
export class EnrichmentError extends AppError {
  declare readonly code: EnrichmentErrorCode;

  constructor(code: EnrichmentErrorCode, options?: { cause?: unknown }) {
    super(STATUS_BY_CODE[code], code, options);
    this.name = 'EnrichmentError';
  }
}

export const sourceUnavailable = (cause?: unknown) =>
  new EnrichmentError(ENRICHMENT_ERROR_CODES.sourceUnavailable, { cause });

/** One page as read for a source. */
export interface PageRead {
  /** The HTTP status of the last answer (redirects followed). */
  status: number;
  /** Its media type, lower case, without parameters. */
  type: string;
  /** The page as text: only for an OK answer that is an HTML page, when HTML was asked for. */
  html?: string;
  /** The answer parsed: only for an OK answer that is valid JSON, when JSON was asked for. */
  json?: unknown;
}

export interface PageReadOptions {
  /** Asks for JSON (`Accept: application/json`) instead of an HTML page. */
  json?: boolean;
}

/** Reads one page (GET); throws `ENRICHMENT_SOURCE_UNAVAILABLE` when the site cannot be reached or refuses. */
export type PageReader = (url: string, options?: PageReadOptions) => Promise<PageRead>;

/** What a source returns: a proposal, dated by the service when it reads it. */
export type SourceProposal = Omit<EnrichmentProposal, 'readAt'>;

export interface EnrichmentSource<Query> {
  id: EnrichmentSourceId;
  /** The key of a query in the memory of lookups: the same wine typed differently is the same key. */
  cacheKey(query: Query): string;
  /** Looks the wine up; throws an {@link EnrichmentError} when it finds nothing to propose. */
  lookup(query: Query, read: PageReader): Promise<SourceProposal>;
}

/** Text compared as `productKey` compares it: trimmed, lower case. */
export const normalizeKeyPart = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value).trim().toLowerCase();
