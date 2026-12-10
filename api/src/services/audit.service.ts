import { prisma, PrismaClientOrTx } from '../lib/prisma';
import { Prisma } from '@prisma/client';
import { foldSplitEntries, gestureOf, withoutUndone } from '../lib/audit-history';
import type { AuditAction, AuditStatus } from '../../../shared/audit';
import { CORRECTION_REASONS, type CorrectionReason, type FieldChange, type ProductHistoryEntry } from '../../../shared/product';

// #698: the list lives in shared/ so the admin page can filter and label it.
export type { AuditAction, AuditStatus };

export interface AuditEntry {
  userId: string;
  action: AuditAction;
  status: AuditStatus;
  ip: string;
  bottleId?: string;
  /**
   * #471: the family the change belongs to (design.md "Historique des
   * champs"). Looked up from `bottleId` when not given, so every unit change
   * is also found from its family.
   */
  productId?: string;
  details?: Record<string, unknown>;
}

/**
 * Fire-and-forget audit log insert.
 * Never throws — audit must not block the request lifecycle.
 */
export async function auditLog(entry: AuditEntry): Promise<void> {
  try {
    const productId = entry.productId ?? (entry.bottleId
      ? (await prisma.inventoryItem.findUnique({ where: { id: entry.bottleId }, select: { productId: true } }))?.productId
      : undefined);
    await prisma.auditLog.create({
      data: {
        userId: entry.userId,
        action: entry.action,
        status: entry.status,
        ip: entry.ip,
        bottleId: entry.bottleId ?? null,
        productId: productId ?? null,
        details: (entry.details ?? {}) as Prisma.InputJsonValue,
      },
    });
  } catch (err) {
    // Non-blocking: log to stderr but do not propagate
    console.error('[audit] Failed to write audit log:', err);
  }
}

/**
 * The actions that make up the field history of a unit or a family (FEAT-05),
 * #471: copies added and numbers corrected included (FEAT-92 c3), merges
 * and guessed numbers confirmed too (FEAT-102), part of a group moved or
 * repriced as well (FEAT-98, point 57).
 */
const FIELD_HISTORY_ACTIONS = ['CREATE', 'UPDATE', 'DELETE', 'RESTORE', 'RESTORE_FIELD', 'GUEST_UPDATE', 'ADD_UNITS', 'CORRECT_QUANTITY', 'MERGE_PRODUCTS', 'REVIEW_OK', 'MOVE_UNITS', 'REPRICE_UNITS'];

/**
 * #588: the rows of a bottle's or a wine's history — what the drawer shows
 * and what "Restore this value" reads. Business history, not a security
 * trace: the retention setting never purges them.
 */
const BUSINESS_HISTORY: Prisma.AuditLogWhereInput = {
  status: 'success',
  action: { in: FIELD_HISTORY_ACTIONS },
  OR: [{ bottleId: { not: null } }, { productId: { not: null } }],
};

/**
 * Purge audit logs older than N days (default: 90), except the business
 * history of bottles and wines (#588, {@link BUSINESS_HISTORY}), which is
 * kept without its IP address.
 * Called on startup and by the scheduled/manual retention cleanup (FEAT-39).
 * Accepts an optional Prisma transaction client so it can participate in a
 * larger `$transaction` (see MaintenanceService.runRetentionCleanup).
 */
export async function purgeOldAuditLogs(
  days = 90,
  client: PrismaClientOrTx = prisma,
): Promise<number> {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  // The history is kept, not the IP address it was written from: that is a
  // security trace, and it goes past the retention like the rest (guests'
  // included). The history never reads it.
  await client.auditLog.updateMany({
    where: { createdAt: { lt: cutoff }, ...BUSINESS_HISTORY, NOT: { ip: '' } },
    data: { ip: '' },
  });
  const result = await client.auditLog.deleteMany({
    where: { createdAt: { lt: cutoff }, NOT: BUSINESS_HISTORY },
  });
  return result.count;
}

const isCorrectionReason = (value: unknown): value is CorrectionReason =>
  (CORRECTION_REASONS as readonly unknown[]).includes(value);

/**
 * #1081 (FEAT-121): the manual-entry lock is gone; a change of it an older
 * entry may hold is not told any more (no screen names locked fields).
 */
const RETIRED_HISTORY_FIELDS: ReadonlySet<string> = new Set(['lockedFields']);
const withoutRetiredFields = (changes: FieldChange[] | null): FieldChange[] | null =>
  changes && changes.filter((change) => !RETIRED_HISTORY_FIELDS.has(change.field));

/**
 * The successful field-history entries matching `where`, most recent first,
 * with the actor's display name. #471: read for one unit
 * (`{ bottleId }`) or for a whole family (`{ productId }`: its description
 * changes and every change of its units).
 */
export async function readFieldHistory(where: Prisma.AuditLogWhereInput): Promise<ProductHistoryEntry[]> {
  // Recette #471: an action taken back at once ("Annuler") is not told.
  // Recette #847: a copy taken off a group, or moved away, told once.
  const logs = foldSplitEntries(withoutUndone(await prisma.auditLog.findMany({
    where: { ...where, action: { in: FIELD_HISTORY_ACTIONS }, status: 'success' },
    orderBy: { createdAt: 'desc' },
  })));

  const uniqueUserIds = [...new Set(logs.flatMap((l) => (l.userId ? [l.userId] : [])))];
  const users = await prisma.user.findMany({
    where: { id: { in: uniqueUserIds } },
    select: { id: true, displayName: true, username: true },
  });
  const userMap = new Map(users.map((u) => [u.id, u.displayName ?? u.username]));

  return logs.map((log) => {
    const details = log.details as Record<string, unknown> | null;
    // ISSUE_483: a guest edit is logged under the share creator's id; show
    // the guest's name instead so the history does not blame the member.
    const viaGuest = log.action === 'GUEST_UPDATE';
    const guestName = viaGuest && typeof details?.['inviteeName'] === 'string' ? details['inviteeName'] : null;
    const gesture = gestureOf(log.action, details);
    return {
      id: log.id,
      action: log.action,
      status: log.status,
      actorId: log.userId,
      // #695: a member deleted for good keeps the name stored on the row.
      actorName: guestName ?? (log.userId ? userMap.get(log.userId) : undefined) ?? log.actorName ?? log.userId ?? '',
      ...(viaGuest ? { viaGuest: true } : {}),
      itemId: log.bottleId,
      changes: withoutRetiredFields(details?.['changes'] as FieldChange[] | null ?? null),
      // #471: what the drawer tells of a move, a new price or a correction.
      ...(typeof details?.['count'] === 'number' ? { count: details['count'] } : {}),
      ...(isCorrectionReason(details?.['reason']) ? { reason: details['reason'] } : {}),
      ...(Array.isArray(details?.['joinedChanges']) ? { joinedChanges: details['joinedChanges'] as FieldChange[] } : {}),
      // #471: moved here from a line since absorbed (absorbGroups): not restorable.
      ...(typeof details?.['absorbedFrom'] === 'string' ? { absorbed: true } : {}),
      // Recette #847: "1 bouteille ouverte", "1 bouteille bue", "1 cigare fumé".
      ...(gesture ? { gesture } : {}),
      createdAt: log.createdAt,
    };
  });
}
