import crypto from 'crypto';
import { GuestShare, type Prisma, type Product } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ShareCreateInput } from '../schemas/shares.schema';
import { IN_STOCK_ITEM_FILTER } from '../lib/finished-item';
import type { GuestUndoMarker } from '../lib/guest-write';
import { fieldSourcesOf, type SourceReadingColumn } from '../lib/product-fields';
import { readingsOf } from '../lib/source-readings';
import type { AdminGuestShare } from '../../../shared/shares';

function isShareValid(share: { expiresAt: Date | null; revokedAt: Date | null }): boolean {
  if (share.revokedAt) return false;
  if (share.expiresAt && share.expiresAt < new Date()) return false;
  return true;
}

/**
 * Same pattern as passwordResetService / TrustedDevice: the raw token is a
 * `crypto.randomBytes(32)` hex string, never persisted — only its SHA-256
 * hash is. Resolving a token means hashing the incoming value and looking up
 * by `tokenHash`, so nothing sensitive is ever readable back out of the DB.
 */
function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/** Strips `tokenHash` before a GuestShare row is ever handed back to a router response. */
function toPublicShare(share: GuestShare): Omit<GuestShare, 'tokenHash'> {
  const { tokenHash: _tokenHash, ...rest } = share;
  return rest;
}

/** #486: what the admin reads of a link — never its token hash. */
const ADMIN_SHARE_SELECT = {
  id: true,
  label: true,
  inviteeName: true,
  expiresAt: true,
  hidePrices: true,
  hideNotes: true,
  cellarIds: true,
  writeCellarIds: true,
  collectionIds: true,
  userId: true,
  createdAt: true,
} as const satisfies Prisma.GuestShareSelect;

/**
 * `userId` is the audit trail of who created the share, not an inventory
 * ownership filter — the shared inventory is unique per instance
 * (design.md), so the guest sees every item within the share's declared
 * scope (cellarIds/collectionIds), regardless of who created/edited it.
 */
function buildShareWhere(
  share: { cellarIds: string[]; collectionIds: string[] },
  base: Record<string, unknown>,
): Record<string, unknown> {
  const scopeConditions: Record<string, unknown>[] = [];

  if (share.cellarIds.length > 0) {
    scopeConditions.push({ cellarId: { in: share.cellarIds } });
  }

  if (share.collectionIds.length > 0) {
    // #471: a collection holds families; a unit is shared through its family.
    scopeConditions.push({
      product: { collections: { some: { id: { in: share.collectionIds } } } },
    });
  }

  return scopeConditions.length > 0 ? { ...base, OR: scopeConditions } : base;
}

/**
 * #471 (FEAT-96): the showcase lists what the cellar holds — the units in
 * stock (#573: not a finished bottle; not a written-off one; FEAT-87: not a
 * reference), counted with `itemUnits` by the client.
 */
const SHOWCASE_SCOPE = IN_STOCK_ITEM_FILTER;

/**
 * A single unit stays reachable once finished, so the guest who just marked a
 * bottle as drunk gets it back from the write route (guest.router.ts), but a
 * written-off one is out of the cellar for good (FEAT-87: references never).
 */
const SHARED_ITEM_SCOPE = { deletedAt: null, writtenOffAt: null } as const;

function buildShareItemSelect(hidePrices: boolean, hideNotes: boolean) {
  // #620: data minimisation — only what the guest showcase displays
  // (GuestFamilyCard, web/lib/shares/guestFamilies.ts); a purchase place,
  // the technical sheet and the maturity window are never shown to a guest.
  return {
    id: true,
    location: true,
    // price fields conditionally included below
    purchasePrice: !hidePrices,
    estimatedValue: !hidePrices,
    bottleSize: true,
    quantity: true,
    // #471: a group of cigar boxes, or an opened box (shared/units.ts `itemUnits`).
    cigarsPerBox: true,
    cigarsLeft: true,
    productId: true,
    isOpened: true,
    fillLevel: true,
    // #471 (FEAT-109): "Entamée · ouverte le 3 oct." on the guest's lines.
    openedAt: true,
    // The purchase day picks the line a bottle is taken from (FEAT-104):
    // purchase information, hidden with the prices.
    purchasedAt: !hidePrices,
    cellarId: true,
    createdAt: true,
    updatedAt: true,
    // #471 (lot Z): the description is the family's, served flat on the line.
    product: {
      select: {
        category: true,
        name: true,
        producer: true,
        photoUrl: true,
        // notes conditionally included
        notes: !hideNotes,
        vintage: true,
        region: true,
        // FEAT-121: what a source read (« Sur Vivino », « Goût selon Vivino »),
        // read-only for the guest; a price seen is a price, hidden with them.
        // `fieldSources` gives the mentions « selon Vivino » of what the guest sees.
        fieldSources: true,
        vivinoRating: true,
        vivinoRatingCount: true,
        vivinoRatingReadAt: true,
        seenPrice: !hidePrices,
        seenPriceCurrency: !hidePrices,
        seenPriceReadAt: !hidePrices,
        vivinoTaste: true,
        vivinoTasteReadAt: true,
      },
    },
  } as const satisfies Prisma.InventoryItemSelect;
}

/** FEAT-121: the values a guest sees whose mention « selon <site> » they read (a price seen only with the prices). */
const GUEST_SOURCED_KEYS = ['region', 'photoUrl', 'vivinoRating', 'vivinoTaste'] as const;

/**
 * A shared line as the guest reads it: the unit with its family's description,
 * flat; the readings of a source and their mentions only when there are some.
 */
function servedLine<T extends { product: Record<string, unknown> }>(
  { product, ...unit }: T,
  hidePrices = true,
) {
  const {
    fieldSources, vivinoRating, vivinoRatingCount, vivinoRatingReadAt, seenPrice, seenPriceCurrency, seenPriceReadAt,
    vivinoTaste, vivinoTasteReadAt, ...description
  } = product ?? {};
  const readings = readingsOf({
    vivinoRating, vivinoRatingCount, vivinoRatingReadAt, seenPrice, seenPriceCurrency, seenPriceReadAt, vivinoTaste, vivinoTasteReadAt,
  } as Pick<Product, SourceReadingColumn>);
  const shown = Object.fromEntries(Object.entries(readings).filter(([key, value]) =>
    value !== null && (!hidePrices || !key.startsWith('seenPrice'))));
  const sources = fieldSourcesOf((fieldSources ?? null) as Prisma.JsonValue);
  const keys: readonly string[] = hidePrices ? GUEST_SOURCED_KEYS : [...GUEST_SOURCED_KEYS, 'seenPrice'];
  const mentions = Object.fromEntries(Object.entries(sources).filter(([key, source]) =>
    keys.includes(key) && typeof source === 'object'));
  return {
    ...unit,
    ...description,
    ...shown,
    ...(Object.keys(mentions).length > 0 ? { fieldSources: mentions } : {}),
  } as Omit<T, 'product'> & T['product'];
}

/**
 * Belt-and-suspenders for ISSUE_172: `buildShareItemSelect` already asks
 * Prisma to leave `purchasePrice`/`estimatedValue` out of the query
 * entirely when `hidePrices` is true. This strips them again from the
 * fetched rows regardless, so this confidentiality guarantee never
 * depends on exactly how a `select: { field: false }` combined with the
 * money-fields-as-number result extension in `lib/prisma.ts` behaves —
 * that extension computes its override from the needed raw column, and
 * this guest-facing path is the one place in the codebase where "does the
 * override get added even when the caller's select excluded it" would
 * actually matter.
 */
function redactPrices<T extends { purchasePrice?: unknown; estimatedValue?: unknown }>(
  items: T[],
  hidePrices: boolean,
): T[] {
  if (!hidePrices) return items;
  for (const item of items) {
    delete item.purchasePrice;
    delete item.estimatedValue;
  }
  return items;
}

export const sharesService = {
  /**
   * Returns the created share PLUS the one-time plaintext `token` — the
   * only moment it's ever available. Callers (the router) must surface it
   * to the user immediately; it cannot be retrieved again afterwards.
   */
  async create(userId: string, data: Omit<ShareCreateInput, 'password'>) {
    // ISSUE_046: the schema can only check shape, not that these ids are
    // real — without this, a typo'd or stale id would silently create a
    // share that exposes nothing, which looks like success to the creator.
    if (data.cellarIds.length > 0) {
      const found = await prisma.cellar.count({ where: { id: { in: data.cellarIds } } });
      if (found !== data.cellarIds.length) throw new Error('INVALID_CELLAR_IDS');
    }
    if (data.collectionIds.length > 0) {
      const found = await prisma.collection.count({ where: { id: { in: data.collectionIds } } });
      if (found !== data.collectionIds.length) throw new Error('INVALID_COLLECTION_IDS');
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const share = await prisma.guestShare.create({
      data: {
        tokenHash: hashToken(rawToken),
        label: data.label,
        inviteeName: data.inviteeName,
        expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
        hidePrices: data.hidePrices,
        hideNotes: data.hideNotes,
        cellarIds: data.cellarIds,
        writeCellarIds: data.writeCellarIds,
        collectionIds: data.collectionIds,
        userId,
      },
    });
    return { ...toPublicShare(share), token: rawToken };
  },

  async listByUser(userId: string) {
    const shares = await prisma.guestShare.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return shares.map(toPublicShare);
  },

  async revoke(id: string, userId: string) {
    const share = await prisma.guestShare.findUnique({ where: { id } });
    if (!share || share.userId !== userId) return null;
    const updated = await prisma.guestShare.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    return toPublicShare(updated);
  },

  /**
   * #486: every member's links still in force, for the admin, with who made
   * each. Only what describes a link: the select leaves its token hash out.
   */
  async listActiveForAdmin(): Promise<AdminGuestShare[]> {
    const shares = await prisma.guestShare.findMany({
      where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      select: ADMIN_SHARE_SELECT,
      orderBy: { createdAt: 'desc' },
    });
    const owners = await prisma.user.findMany({
      where: { id: { in: [...new Set(shares.map((s) => s.userId))] } },
      select: { id: true, username: true, displayName: true, isActive: true },
    });
    const ownerById = new Map(owners.map((o) => [o.id, o]));
    // What each link opens, by name (recette v2026.11.3): only the id and name,
    // in the link's own order; a cellar or collection deleted since is left out.
    const nameSelect = { id: true, name: true } as const;
    const [cellars, collections] = await Promise.all([
      prisma.cellar.findMany({ where: { id: { in: [...new Set(shares.flatMap((s) => s.cellarIds))] } }, select: nameSelect }),
      prisma.collection.findMany({ where: { id: { in: [...new Set(shares.flatMap((s) => s.collectionIds))] } }, select: nameSelect }),
    ]);
    const byIds = (rows: { id: string; name: string }[]) => {
      const byId = new Map(rows.map((row) => [row.id, row]));
      return (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? []);
    };
    const cellarsOf = byIds(cellars);
    const collectionsOf = byIds(collections);
    // Field by field, so nothing else of the row can ever reach the admin.
    return shares.map((share) => ({
      id: share.id,
      label: share.label,
      inviteeName: share.inviteeName,
      expiresAt: share.expiresAt,
      hidePrices: share.hidePrices,
      hideNotes: share.hideNotes,
      cellarCount: share.cellarIds.length,
      writeCellarCount: share.writeCellarIds.length,
      collectionCount: share.collectionIds.length,
      cellars: cellarsOf(share.cellarIds),
      collections: collectionsOf(share.collectionIds),
      createdAt: share.createdAt,
      owner: ownerById.get(share.userId) ?? { id: share.userId, username: null, displayName: null, isActive: false },
    }));
  },

  /**
   * #486: an admin revokes any member's link. Null when there is no such
   * link; `revoked` false when it was already revoked (left as it is).
   */
  async revokeAsAdmin(id: string): Promise<{ ownerId: string; revokedAt: Date; revoked: boolean } | null> {
    const share = await prisma.guestShare.findUnique({ where: { id }, select: { userId: true, revokedAt: true } });
    if (!share) return null;
    // Only a link still in force is revoked, so two revocations at once
    // record one: the second updates nothing.
    const revokedAt = new Date();
    const { count } = await prisma.guestShare.updateMany({ where: { id, revokedAt: null }, data: { revokedAt } });
    if (count === 1) return { ownerId: share.userId, revokedAt, revoked: true };
    const current = await prisma.guestShare.findUnique({ where: { id }, select: { revokedAt: true } });
    return { ownerId: share.userId, revokedAt: current?.revokedAt ?? share.revokedAt ?? revokedAt, revoked: false };
  },

  /**
   * ISSUE_486: a share only lives as long as its creator's account. When an
   * admin deactivates a member (roommate moved out, compromised account),
   * every link that member handed out stops working with it.
   */
  async isCreatorActive(userId: string): Promise<boolean> {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { isActive: true } });
    return user?.isActive === true;
  },

  /** Hashes the incoming raw token and resolves the matching share, if any. */
  async findByToken(rawToken: string) {
    return prisma.guestShare.findUnique({ where: { tokenHash: hashToken(rawToken) } });
  },

  async getInventoryForShare(share: {
    cellarIds: string[];
    collectionIds: string[];
    userId: string;
    hidePrices: boolean;
    hideNotes: boolean;
  }) {
    const items = await prisma.inventoryItem.findMany({
      where: buildShareWhere(share, SHOWCASE_SCOPE),
      select: buildShareItemSelect(share.hidePrices, share.hideNotes),
    });
    return redactPrices(items.map((item) => servedLine(item, share.hidePrices)), share.hidePrices);
  },

  /**
   * ISSUE_082: used to load the whole shared inventory just to `.find()` a
   * single id in JS — a single-row query, scoped the same way as
   * `getInventoryForShare`, now does the filtering in SQL instead.
   */
  async getItemForShare(
    share: {
      cellarIds: string[];
      collectionIds: string[];
      userId: string;
      hidePrices: boolean;
      hideNotes: boolean;
    },
    itemId: string,
  ) {
    const where = buildShareWhere(share, SHARED_ITEM_SCOPE);
    const item = await prisma.inventoryItem.findFirst({
      where: { ...where, id: itemId },
      select: buildShareItemSelect(share.hidePrices, share.hideNotes),
    });
    return item ? redactPrices([servedLine(item, share.hidePrices)], share.hidePrices)[0] : item;
  },

  /**
   * #471 (FEAT-109): the names of the share's cellars, so the guest's lines
   * say where a bottle is ("×4 · Garage"). Only the cellars of the share.
   */
  async getCellarsForShare(share: { cellarIds: string[] }) {
    if (share.cellarIds.length === 0) return [];
    return prisma.cellar.findMany({
      where: { id: { in: share.cellarIds } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  },

  /**
   * #471 (decision 68): the latest successful guest write recorded on a unit
   * within the undo window — what "Annuler" is checked against
   * (lib/guest-write.ts `checkGuestUndo`).
   */
  async findLatestGuestMove(unitId: string, since: Date) {
    const entry = await prisma.auditLog.findFirst({
      where: { bottleId: unitId, action: 'GUEST_UPDATE', status: 'success', createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, details: true },
    });
    if (!entry) return null;
    const details = (entry.details ?? {}) as Record<string, unknown>;
    const undo = details['undo'] as { before?: unknown; stampedAt?: unknown } | undefined;
    const marker = undo && typeof undo.stampedAt === 'string' && undo.before && typeof undo.before === 'object'
      ? (undo as GuestUndoMarker) : null;
    return { shareId: details['shareId'], createdAt: entry.createdAt, undo: marker };
  },

  /**
   * Whether a guest share grants write access on a given cellar (FEAT-37).
   * A null/undefined cellarId (item not assigned to any cellar) is never writable.
   */
  canWriteCellar(share: { writeCellarIds: string[] }, cellarId: string | null | undefined): boolean {
    if (!cellarId) return false;
    return share.writeCellarIds.includes(cellarId);
  },

  isShareValid,
};
