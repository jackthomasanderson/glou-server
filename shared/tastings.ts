/**
 * FEAT-113: POST /api/tastings/bulk-delete — the tastings selected in the
 * journal, deleted for good. At most {@link MAX_BULK_TASTINGS} per request:
 * it keeps the request's `IN (…)` list small. It is not a limit for the
 * member (FEAT-117): the journal sends a larger selection in batches of this
 * size, showing its progress.
 */
export const MAX_BULK_TASTINGS = 500;

/**
 * What a bulk delete did: how many tastings it deleted, and how many of the
 * ids sent no longer existed (deleted meanwhile by another member) — the
 * others are deleted all the same.
 */
export interface BulkDeleteTastingsResult {
  deleted: number;
  notFound: number;
}

/**
 * FEAT-117: GET /api/tastings/ids — every tasting matching the journal's
 * search (same filters as the list, newest first), for "Sélectionner les N
 * qui correspondent aux filtres". Only the ids: the selection is fixed at the
 * click, what is added afterwards is not in it.
 */
export interface TastingIdsResult {
  ids: string[];
}
