/**
 * FEAT-113: POST /api/tastings/bulk-delete — the tastings selected in the
 * journal, deleted for good in one request. At most {@link MAX_BULK_TASTINGS}
 * per request: the bound of the other bulk actions (MAX_BULK_WINES, the bulk
 * edit), far above what a member ticks card by card, and it keeps the
 * request's `IN (…)` list small.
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
