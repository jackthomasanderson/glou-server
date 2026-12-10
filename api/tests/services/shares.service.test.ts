import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'crypto';

vi.mock('../../src/lib/prisma', () => ({
  prisma: {
    guestShare: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    inventoryItem: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    cellar: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    collection: {
      count: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
    auditLog: {
      findFirst: vi.fn(),
    },
  },
}));

import { prisma } from '../../src/lib/prisma';
import { sharesService } from '../../src/services/shares.service';

const NOW = new Date('2030-06-15T12:00:00.000Z');

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function shareRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 's1',
    userId: 'owner1',
    tokenHash: 'deadbeef',
    label: 'Family',
    inviteeName: null,
    expiresAt: null,
    revokedAt: null,
    hidePrices: false,
    hideNotes: false,
    cellarIds: [],
    writeCellarIds: [],
    collectionIds: [],
    createdAt: NOW,
    ...overrides,
  };
}

describe('sharesService.create — scope id existence (ISSUE_046)', () => {
  it('rejects when a cellarId does not exist', async () => {
    vi.mocked(prisma.cellar.count).mockResolvedValue(1); // only 1 of the 2 requested ids is real

    await expect(
      sharesService.create('owner1', {
        cellarIds: ['real', 'fake'],
        writeCellarIds: [],
        collectionIds: [],
        hidePrices: false,
        hideNotes: false,
      } as never),
    ).rejects.toThrow('INVALID_CELLAR_IDS');
    expect(prisma.guestShare.create).not.toHaveBeenCalled();
  });

  it('rejects when a collectionId does not exist', async () => {
    vi.mocked(prisma.collection.count).mockResolvedValue(0);

    await expect(
      sharesService.create('owner1', {
        cellarIds: [],
        writeCellarIds: [],
        collectionIds: ['fake'],
        hidePrices: false,
        hideNotes: false,
      } as never),
    ).rejects.toThrow('INVALID_COLLECTION_IDS');
    expect(prisma.guestShare.create).not.toHaveBeenCalled();
  });

  it('proceeds when every cellarId and collectionId is real', async () => {
    vi.mocked(prisma.cellar.count).mockResolvedValue(2);
    vi.mocked(prisma.collection.count).mockResolvedValue(1);
    vi.mocked(prisma.guestShare.create).mockImplementation((async (args: unknown) => {
      const data = (args as { data: Record<string, unknown> }).data;
      return shareRow(data);
    }) as never);

    await sharesService.create('owner1', {
      cellarIds: ['a', 'b'],
      writeCellarIds: [],
      collectionIds: ['c'],
      hidePrices: false,
      hideNotes: false,
    } as never);

    expect(prisma.guestShare.create).toHaveBeenCalledTimes(1);
  });
});

describe('sharesService.create', () => {
  it('stores only the SHA-256 hash of the token, and returns the raw token exactly once (nominal)', async () => {
    vi.mocked(prisma.guestShare.create).mockImplementation((async (args: unknown) => {
      const data = (args as { data: Record<string, unknown> }).data;
      return shareRow(data);
    }) as never);

    const result = await sharesService.create('owner1', {
      label: 'Family',
      hidePrices: false,
      hideNotes: false,
      cellarIds: [],
      writeCellarIds: [],
      collectionIds: [],
    } as never);

    expect(result.token).toBeDefined();
    expect(result.token).toHaveLength(64); // 32 bytes, hex-encoded
    expect((result as Record<string, unknown>).tokenHash).toBeUndefined();

    const createCall = vi.mocked(prisma.guestShare.create).mock.calls[0][0] as unknown as { data: { tokenHash: string } };
    expect(createCall.data.tokenHash).toBe(
      crypto.createHash('sha256').update(result.token).digest('hex'),
    );
    expect(createCall.data.tokenHash).not.toBe(result.token);
  });
});

describe('sharesService.listByUser / revoke — tokenHash never leaks (security)', () => {
  it('listByUser strips tokenHash from every row', async () => {
    vi.mocked(prisma.guestShare.findMany).mockResolvedValue([shareRow(), shareRow({ id: 's2' })] as never);

    const result = await sharesService.listByUser('owner1');

    expect(result).toHaveLength(2);
    for (const share of result) {
      expect((share as Record<string, unknown>).tokenHash).toBeUndefined();
    }
  });

  it('revoke refuses to revoke a share belonging to a different user (security: ownership check)', async () => {
    vi.mocked(prisma.guestShare.findUnique).mockResolvedValue(shareRow({ userId: 'owner1' }) as never);

    const result = await sharesService.revoke('s1', 'attacker2');

    expect(result).toBeNull();
    expect(prisma.guestShare.update).not.toHaveBeenCalled();
  });

  it('revoke returns null for an unknown share id', async () => {
    vi.mocked(prisma.guestShare.findUnique).mockResolvedValue(null);

    const result = await sharesService.revoke('missing', 'owner1');

    expect(result).toBeNull();
    expect(prisma.guestShare.update).not.toHaveBeenCalled();
  });

  it('revoke sets revokedAt and strips tokenHash from the result for the owning user (nominal)', async () => {
    vi.mocked(prisma.guestShare.findUnique).mockResolvedValue(shareRow({ userId: 'owner1' }) as never);
    vi.mocked(prisma.guestShare.update).mockResolvedValue(shareRow({ userId: 'owner1', revokedAt: NOW }) as never);

    const result = await sharesService.revoke('s1', 'owner1');

    expect(prisma.guestShare.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { revokedAt: NOW } });
    expect(result?.revokedAt).toEqual(NOW);
    expect((result as Record<string, unknown>).tokenHash).toBeUndefined();
  });
});

describe('sharesService.findByToken', () => {
  it('hashes the incoming raw token before looking it up — never queries by the raw value', async () => {
    vi.mocked(prisma.guestShare.findUnique).mockResolvedValue(shareRow() as never);
    const rawToken = 'a'.repeat(64);

    await sharesService.findByToken(rawToken);

    expect(prisma.guestShare.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: crypto.createHash('sha256').update(rawToken).digest('hex') },
    });
  });
});

describe('sharesService.isCreatorActive (#486)', () => {
  it('is false once the creator account is deactivated', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ isActive: false } as never);
    expect(await sharesService.isCreatorActive('u1')).toBe(false);
  });

  it('is false when the creator no longer exists', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    expect(await sharesService.isCreatorActive('u1')).toBe(false);
  });

  it('is true for an active creator', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ isActive: true } as never);
    expect(await sharesService.isCreatorActive('u1')).toBe(true);
  });
});

describe('sharesService.isShareValid', () => {
  it('is invalid once revoked, regardless of expiry (security)', () => {
    expect(sharesService.isShareValid({ expiresAt: null, revokedAt: NOW })).toBe(false);
  });

  it('is invalid once past its expiry date', () => {
    expect(sharesService.isShareValid({ expiresAt: new Date('2030-06-01'), revokedAt: null })).toBe(false);
  });

  it('is valid with no expiry and not revoked', () => {
    expect(sharesService.isShareValid({ expiresAt: null, revokedAt: null })).toBe(true);
  });

  it('is valid while the expiry date is still in the future', () => {
    expect(sharesService.isShareValid({ expiresAt: new Date('2030-07-01'), revokedAt: null })).toBe(true);
  });
});

describe('sharesService.getInventoryForShare — price/notes masking (security)', () => {
  it('omits notes and price fields from the Prisma select when hidePrices/hideNotes are set', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([] as never);

    await sharesService.getInventoryForShare({
      cellarIds: [], collectionIds: [], userId: 'owner1', hidePrices: true, hideNotes: true,
    });

    const call = vi.mocked(prisma.inventoryItem.findMany).mock.calls[0][0] as unknown as { select: Record<string, unknown> & { product: { select: Record<string, unknown> } } };
    // #471 (lot Z): the notes are the family's.
    expect(call.select.product.select.notes).toBe(false);
    expect(call.select).not.toHaveProperty('notes');
    expect(call.select.purchasePrice).toBe(false);
    expect(call.select.estimatedValue).toBe(false);
    // #471 (FEAT-109): the purchase day is purchase information, hidden with the prices.
    expect(call.select.purchasedAt).toBe(false);
    expect(call.select.openedAt).toBe(true);
  });

  it('includes notes and price fields when hidePrices/hideNotes are false', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([] as never);

    await sharesService.getInventoryForShare({
      cellarIds: [], collectionIds: [], userId: 'owner1', hidePrices: false, hideNotes: false,
    });

    const call = vi.mocked(prisma.inventoryItem.findMany).mock.calls[0][0] as unknown as { select: Record<string, unknown> & { product: { select: Record<string, unknown> } } };
    expect(call.select.product.select.notes).toBe(true);
    expect(call.select.purchasePrice).toBe(true);
    expect(call.select.purchasedAt).toBe(true);
  });

  // #620: data minimisation — only what the guest showcase displays
  // (GuestFamilyCard: name, producer, vintage, region, photo, notes; the
  // category picks the card's wording). No technical sheet, no maturity.
  it('sends the guest only the description the showcase displays', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([] as never);

    await sharesService.getInventoryForShare({
      cellarIds: [], collectionIds: [], userId: 'owner1', hidePrices: false, hideNotes: false,
    });

    const call = vi.mocked(prisma.inventoryItem.findMany).mock.calls[0][0] as unknown as { select: Record<string, unknown> & { product: { select: Record<string, unknown> } } };
    expect(Object.keys(call.select.product.select).sort()).toEqual([
      'category', 'fieldSources', 'name', 'notes', 'photoUrl', 'producer', 'region',
      // FEAT-121: what a source read, read-only (« Sur Vivino », « Goût selon Vivino »).
      'seenPrice', 'seenPriceCurrency', 'seenPriceReadAt', 'vintage',
      'vivinoRating', 'vivinoRatingCount', 'vivinoRatingReadAt', 'vivinoTaste', 'vivinoTasteReadAt',
    ]);
    // A purchase place is never shown to a guest, prices shown or not.
    expect(call.select).not.toHaveProperty('purchasePlace');
  });

  // #471 (lot Z): a unit has no description of its own; the guest reads its family's, flat as before.
  it('serves each line with its family\'s description, flat', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([
      { id: 'i1', quantity: 6, purchasePrice: 20, product: { name: 'Talbot', category: 'wine', notes: 'Nice' } },
    ] as never);

    const items = await sharesService.getInventoryForShare({
      cellarIds: [], collectionIds: [], userId: 'owner1', hidePrices: false, hideNotes: false,
    });

    expect(items).toEqual([{ id: 'i1', quantity: 6, purchasePrice: 20, name: 'Talbot', category: 'wine', notes: 'Nice' }]);
  });

  const VIVINO_PAGE = 'https://www.vivino.com/w/1127?year=2015';
  const readFamily = {
    name: 'Margaux', category: 'wine', region: 'Margaux', vivinoRating: 4.2, vivinoRatingCount: 1234,
    vivinoRatingReadAt: new Date('2026-12-04'), seenPrice: 18, seenPriceCurrency: 'EUR', seenPriceReadAt: new Date('2026-12-04'),
    vivinoTaste: { structure: { tannin: 1 }, flavorGroups: ['oak'] }, vivinoTasteReadAt: new Date('2026-12-04'),
    fieldSources: {
      region: { source: 'enrichment', provider: 'vivino', url: VIVINO_PAGE },
      seenPrice: { source: 'enrichment', provider: 'vivino', url: VIVINO_PAGE },
      alcoholDegree: { source: 'enrichment', provider: 'vivino', url: VIVINO_PAGE },
      notes: 'ocr',
    },
  };

  it('FEAT-121-AC10: a guest reads the Vivino rating, the price seen, the taste and the mentions of what they see', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([{ id: 'i1', quantity: 1, product: readFamily }] as never);
    const [line] = await sharesService.getInventoryForShare({
      cellarIds: [], collectionIds: [], userId: 'owner1', hidePrices: false, hideNotes: false,
    });
    expect(line).toMatchObject({
      vivinoRating: 4.2, vivinoRatingCount: 1234, seenPrice: 18, seenPriceCurrency: 'EUR',
      vivinoTaste: { structure: { tannin: 1 }, flavorGroups: ['oak'] },
      fieldSources: {
        region: { source: 'enrichment', provider: 'vivino', url: VIVINO_PAGE },
        seenPrice: { source: 'enrichment', provider: 'vivino', url: VIVINO_PAGE },
      },
    });
    // Only the mentions of what the guest sees, never another field's provenance.
    expect(Object.keys((line as { fieldSources: object }).fieldSources).sort()).toEqual(['region', 'seenPrice']);
  });

  it('FEAT-121-AC10: a share that hides prices hides the price seen too', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([{ id: 'i1', quantity: 1, product: readFamily }] as never);
    const [line] = await sharesService.getInventoryForShare({
      cellarIds: [], collectionIds: [], userId: 'owner1', hidePrices: true, hideNotes: false,
    });
    expect(line).not.toHaveProperty('seenPrice');
    expect(line).not.toHaveProperty('seenPriceCurrency');
    expect(line).toMatchObject({ vivinoRating: 4.2, fieldSources: { region: { provider: 'vivino' } } });
    expect((line as { fieldSources: object }).fieldSources).not.toHaveProperty('seenPrice');
    const call = vi.mocked(prisma.inventoryItem.findMany).mock.calls[0][0] as unknown as { select: { product: { select: Record<string, unknown> } } };
    expect(call.select.product.select.seenPrice).toBe(false);
  });

  it('scopes to the declared cellarIds/collectionIds, not to the creating user (shared-inventory invariant)', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([] as never);

    await sharesService.getInventoryForShare({
      cellarIds: ['cellarA'], collectionIds: ['colB'], userId: 'owner1', hidePrices: false, hideNotes: false,
    });

    const call = vi.mocked(prisma.inventoryItem.findMany).mock.calls[0][0] as unknown as { where: Record<string, unknown> };
    expect(call.where).not.toHaveProperty('userId');
    expect(call.where.OR).toEqual([
      { cellarId: { in: ['cellarA'] } },
      { product: { collections: { some: { id: { in: ['colB'] } } } } },
    ]);
  });

  it('falls back to every unit in stock when the share declares no scope at all', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([] as never);

    await sharesService.getInventoryForShare({
      cellarIds: [], collectionIds: [], userId: 'owner1', hidePrices: false, hideNotes: false,
    });

    const call = vi.mocked(prisma.inventoryItem.findMany).mock.calls[0][0] as unknown as { where: Record<string, unknown> };
    // #471 (FEAT-96): what the cellar holds — not finished, not written off.
    expect(call.where).toEqual({
      deletedAt: null,
      writtenOffAt: null,
      NOT: { isOpened: true, fillLevel: { equals: 0, not: null } },
    });
  });

  // #471: the guest page counts what it is shown with `itemUnits`.
  it('selects what a unit is counted from: the group size and the cigar boxes', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([] as never);

    await sharesService.getInventoryForShare({
      cellarIds: [], collectionIds: [], userId: 'owner1', hidePrices: false, hideNotes: false,
    });

    const call = vi.mocked(prisma.inventoryItem.findMany).mock.calls[0][0] as unknown as { select: Record<string, unknown> };
    expect(call.select).toMatchObject({
      quantity: true, isOpened: true, fillLevel: true, cigarsPerBox: true, cigarsLeft: true, productId: true,
    });
  });

  // ISSUE_172: defense in depth. The money-fields-as-number Prisma result
  // extension (lib/prisma.ts) computes purchasePrice/estimatedValue from
  // the raw column regardless of what the caller's `select` asked for —
  // this simulates that worst case (the field comes back anyway) and
  // asserts the service strips it itself rather than trusting the select.
  it('strips purchasePrice/estimatedValue even if the query result carries them anyway', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([
      { id: 'i1', purchasePrice: 42, estimatedValue: 50 },
    ] as never);

    const result = await sharesService.getInventoryForShare({
      cellarIds: [], collectionIds: [], userId: 'owner1', hidePrices: true, hideNotes: false,
    });

    expect(result[0]).not.toHaveProperty('purchasePrice');
    expect(result[0]).not.toHaveProperty('estimatedValue');
  });

  it('leaves purchasePrice/estimatedValue in place when hidePrices is false', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([
      { id: 'i1', purchasePrice: 42, estimatedValue: 50 },
    ] as never);

    const result = await sharesService.getInventoryForShare({
      cellarIds: [], collectionIds: [], userId: 'owner1', hidePrices: false, hideNotes: false,
    });

    expect(result[0]).toMatchObject({ purchasePrice: 42, estimatedValue: 50 });
  });
});

describe('sharesService.getItemForShare', () => {
  it('returns null when the item is outside the share scope (security)', async () => {
    // A real DB would simply not match the row — mirrored here as findFirst
    // resolving to null instead of filtering a loaded array in JS (ISSUE_082).
    vi.mocked(prisma.inventoryItem.findFirst).mockResolvedValue(null as never);

    const result = await sharesService.getItemForShare(
      { cellarIds: ['c1'], collectionIds: [], userId: 'owner1', hidePrices: false, hideNotes: false },
      'out-of-scope',
    );

    expect(result).toBeNull();
  });

  it('returns the matching item when it is in scope (nominal)', async () => {
    vi.mocked(prisma.inventoryItem.findFirst).mockResolvedValue({ id: 'in-scope' } as never);

    const result = await sharesService.getItemForShare(
      { cellarIds: ['c1'], collectionIds: [], userId: 'owner1', hidePrices: false, hideNotes: false },
      'in-scope',
    );

    expect(result).toEqual({ id: 'in-scope' });
    expect(prisma.inventoryItem.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 'in-scope' }) }),
    );
  });
});

describe('sharesService.canWriteCellar', () => {
  it('is never writable when the item has no cellar assigned (security: no null-bypass)', () => {
    expect(sharesService.canWriteCellar({ writeCellarIds: ['c1'] }, null)).toBe(false);
    expect(sharesService.canWriteCellar({ writeCellarIds: ['c1'] }, undefined)).toBe(false);
  });

  it('is writable only for a cellar explicitly listed in writeCellarIds', () => {
    expect(sharesService.canWriteCellar({ writeCellarIds: ['c1'] }, 'c1')).toBe(true);
    expect(sharesService.canWriteCellar({ writeCellarIds: ['c1'] }, 'c2')).toBe(false);
  });
});

// FEAT-87: the guest showcase shows the collection, not the catalogue of
// bottles the instance merely keeps track of.
describe('guest showcase excludes non-owned references (FEAT-87)', () => {
  const share = {
    cellarIds: ['c1'],
    collectionIds: [],
    userId: 'owner1',
    hidePrices: false,
    hideNotes: false,
  };

  it('scopes the showcase listing to owned items', async () => {
    vi.mocked(prisma.inventoryItem.findMany).mockResolvedValue([] as never);

    await sharesService.getInventoryForShare(share);

    const call = vi.mocked(prisma.inventoryItem.findMany).mock.calls[0][0] as unknown as {
      where: Record<string, unknown>;
    };
    expect(call.where).toMatchObject({ deletedAt: null });
  });

  it('scopes the single-item lookup to owned units, with no cellar scope either', async () => {
    vi.mocked(prisma.inventoryItem.findFirst).mockResolvedValue(null as never);

    await sharesService.getItemForShare({ ...share, cellarIds: [] }, 'i1');

    const call = vi.mocked(prisma.inventoryItem.findFirst).mock.calls[0][0] as unknown as {
      where: Record<string, unknown>;
    };
    // A bottle the guest just finished is still returned to them (guest.router
    // re-reads it after the write); a written-off one is gone (#471).
    expect(call.where).toEqual({ id: 'i1', deletedAt: null, writtenOffAt: null });
  });
});

// #471 (FEAT-109): the guest's lines say where a bottle is — only the share's cellars.
describe('sharesService.getCellarsForShare', () => {
  it('names only the cellars of the share', async () => {
    vi.mocked(prisma.cellar.findMany).mockResolvedValue([{ id: 'c1', name: 'Garage' }] as never);

    expect(await sharesService.getCellarsForShare({ cellarIds: ['c1'] })).toEqual([{ id: 'c1', name: 'Garage' }]);
    expect(prisma.cellar.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: { in: ['c1'] } }, select: { id: true, name: true },
    }));
  });

  it('names none for a share by collection only', async () => {
    expect(await sharesService.getCellarsForShare({ cellarIds: [] })).toEqual([]);
    expect(prisma.cellar.findMany).not.toHaveBeenCalled();
  });
});

// Decision #471 point 68: what a guest's "Annuler" is checked against.
describe('sharesService.findLatestGuestMove', () => {
  it('reads the latest successful guest write on the unit within the window, with its marker', async () => {
    const createdAt = new Date('2030-06-15T11:59:50.000Z');
    const undo = { before: { isOpened: false, fillLevel: null, openedAt: null, cigarsLeft: null }, stampedAt: '2030-06-15T11:59:50.000Z' };
    vi.mocked(prisma.auditLog.findFirst).mockResolvedValue({ createdAt, details: { shareId: 's1', undo } } as never);
    const since = new Date('2030-06-15T11:59:00.000Z');

    expect(await sharesService.findLatestGuestMove('sub', since)).toEqual({ shareId: 's1', createdAt, undo });
    expect(prisma.auditLog.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { bottleId: 'sub', action: 'GUEST_UPDATE', status: 'success', createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
    }));
  });

  it('gives no marker for a write that was not a move (a level set)', async () => {
    vi.mocked(prisma.auditLog.findFirst).mockResolvedValue({ createdAt: NOW, details: { shareId: 's1' } } as never);
    expect((await sharesService.findLatestGuestMove('sub', NOW))?.undo).toBeNull();
  });
});
