import type { Request } from 'express';
import { auditLog } from '../services/audit.service';
import { getClientIp } from '../middleware/auth.middleware';
import type { TastingDeletion } from '../services/tastings.service';
import { AUDIT_IDS_MAX } from './trash-audit';

/**
 * FEAT-120: one audit row per tasting deleted — who (the row's user), which
 * wine and which day, as they were. The row is gone, so its id lives in the
 * details. A tasting already gone (deleted meanwhile) is logged all the same,
 * as not found, like the trash (#962).
 */
export function logTastingDeletion(req: Request, tastingId: string, deletion: TastingDeletion | null): void {
  const ip = getClientIp(req);
  if (!deletion) {
    void auditLog({ userId: req.userId!, action: 'TASTING_DELETE', status: 'not_found', ip, details: { tastingId } });
    return;
  }
  void auditLog({
    userId: req.userId!, action: 'TASTING_DELETE', status: 'success', ip,
    details: { tastingId, ...(deletion.label ? { label: deletion.label } : {}), tastedAt: deletion.tastedAt.toISOString() },
  });
}

/**
 * FEAT-120: one audit row for a bulk delete (FEAT-113), however many
 * tastings: how many it deleted, and the first {@link AUDIT_IDS_MAX} of their
 * ids. Nothing deleted (all gone meanwhile): not found, like the trash.
 */
export function logTastingBulkDeletion(req: Request, deletedIds: string[], notFound: number): void {
  void auditLog({
    userId: req.userId!, action: 'TASTING_BULK_DELETE', status: deletedIds.length > 0 ? 'success' : 'not_found', ip: getClientIp(req),
    details: { tastings: deletedIds.length, notFound, tastingIds: deletedIds.slice(0, AUDIT_IDS_MAX) },
  });
}
