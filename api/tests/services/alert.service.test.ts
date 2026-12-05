import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../../src/lib/prisma', () => ({
  prisma: {
    inventoryItem: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    product: { findMany: vi.fn() },
    user: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    $transaction: vi.fn((callback: (tx: unknown) => unknown) => callback({})),
  },
}));

// #471: the alert status is written on the family with its mirror, in SQL
// (writeAlertStatus); the pause through writeProductFields, under the lock.
vi.mock('../../src/lib/product-fields', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/product-fields')>()),
  writeProductFields: vi.fn(),
  writeAlertStatus: vi.fn(),
  lockFamily: vi.fn(),
}));

const { send } = vi.hoisted(() => ({ send: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../src/services/notification.service', () => ({
  notificationService: { send },
}));
vi.mock('../../src/services/system-config.service', () => ({
  systemConfigService: { getEffectivePublicUrl: vi.fn().mockResolvedValue('https://glou.test') },
}));

import { prisma } from '../../src/lib/prisma';
import { lockFamily, writeAlertStatus, writeProductFields } from '../../src/lib/product-fields';
import { computeAlertStatus, getAlerts, recomputeAlertStatuses, toggleAlertPause } from '../../src/services/alert.service';

/** Lets the fire-and-forget `void notifyPeakReached(...).catch(...)` settle before assertions run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

/** First `findMany` call arguments, narrowed for assertions. */
function firstFindManyArgs(): { where?: Record<string, unknown>; select?: Record<string, unknown> } {
  const call = vi.mocked(prisma.product.findMany).mock.calls[0];
  expect(call).toBeDefined();
  return (call?.[0] ?? {}) as unknown as { where?: Record<string, unknown>; select?: Record<string, unknown> };
}

const NOW = new Date('2030-06-15T12:00:00.000Z');

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

/** The in-stock scope, spelled out to pin the SQL shape (lib/finished-item.ts). */
const IN_STOCK = {
  deletedAt: null,
  writtenOffAt: null,
  // `not: null` keeps an opened bottle with no recorded level in stock.
  NOT: { isOpened: true, fillLevel: { equals: 0, not: null } },
};

/** A family as getAlerts reads it, with its oldest unit in stock (#471). */
function family(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    name: 'Chambertin',
    producer: 'Domaine X',
    category: 'wine',
    vintage: 2020,
    peakMaturityFrom: 2028,
    peakMaturityTo: 2035,
    curveShape: null,
    alertsPaused: false,
    photoUrl: null,
    items: [{ id: 'b1', cellarId: 'c1' }],
    ...overrides,
  };
}

/** A family as recomputeAlertStatuses reads it; `items` = a unit in stock, if any. */
function scanned(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p-b1',
    name: 'Chambertin',
    producer: 'Domaine X',
    category: 'wine',
    vintage: 2020,
    alertStatus: 'approaching',
    alertsPaused: false,
    peakMaturityFrom: 2028,
    peakMaturityTo: 2035,
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    items: [{ id: 'b1' }],
    ...overrides,
  };
}

describe('computeAlertStatus', () => {
  it('derives the status from the current year', () => {
    expect(computeAlertStatus(2031, 2040)).toBe('approaching');
    expect(computeAlertStatus(2028, 2035)).toBe('peak');
    expect(computeAlertStatus(2020, 2025)).toBe('past');
    expect(computeAlertStatus(null, null)).toBe('none');
  });
});

describe('getAlerts', () => {
  // ISSUE_033: the stored `alertStatus` column is only refreshed on edit, so
  // it must never drive the alerts list — selecting on it made a bottle whose
  // window had since opened disappear from the screen forever.
  it('queries families by drinking window, not by the stored alertStatus column', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([] as never);

    await getAlerts();

    const { where, select } = firstFindManyArgs();
    expect(where).toEqual({
      deletedAt: null,
      alertsPaused: false,
      // #593: only a wine or a sparkling wine has a drinking window.
      category: { in: ['wine', 'sparkling'] },
      OR: [{ peakMaturityFrom: { not: null } }, { peakMaturityTo: { not: null } }],
      // #573 + FEAT-87 + #471: something left to drink — a unit in stock (not
      // finished, not written off, not a reference, not in the trash).
      items: { some: IN_STOCK },
    });
    expect(select).not.toHaveProperty('alertStatus');
    // The unit opened from the alert: in stock, oldest purchase first.
    expect(select?.items).toMatchObject({ where: IN_STOCK, take: 1 });
  });

  it('computes the status on read, so a window that opened since the last edit is reported', async () => {
    // Saved in 2026 as 'approaching'; in 2030 the bottle is at its peak.
    vi.mocked(prisma.product.findMany).mockResolvedValue([family()] as never);

    const alerts = await getAlerts();

    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.alertStatus).toBe('peak');
  });

  it('drops families whose window yields no alert and sorts by urgency', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      family({ id: 'p-approaching', items: [{ id: 'approaching', cellarId: null }], peakMaturityFrom: 2040, peakMaturityTo: 2050 }),
      family({ id: 'p-past', items: [{ id: 'past', cellarId: null }], peakMaturityFrom: 2010, peakMaturityTo: 2015 }),
      family({ id: 'p-none', items: [{ id: 'none', cellarId: null }], peakMaturityFrom: null, peakMaturityTo: null }),
      family({ id: 'p-peak', items: [{ id: 'peak', cellarId: null }] }),
    ] as never);

    const alerts = await getAlerts();

    expect(alerts.map((a) => a.id)).toEqual(['past', 'peak', 'approaching']);
  });

  it('FEAT-119-AC6 sorts by tasting urgency: past, at its peak, ready to drink, too young', async () => {
    // 2030: a plateau wine is at 100 % all through its window; a linear one
    // opening this year is at 55 %, ready to drink but not at its peak.
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      family({ id: 'p-young', items: [{ id: 'young', cellarId: null }], peakMaturityFrom: 2031, peakMaturityTo: 2040 }),
      family({ id: 'p-ready', items: [{ id: 'ready', cellarId: null }], peakMaturityFrom: 2030, peakMaturityTo: 2040, curveShape: 'LINEAR' }),
      family({ id: 'p-at-peak', items: [{ id: 'at-peak', cellarId: null }], peakMaturityFrom: 2030, peakMaturityTo: 2040, curveShape: 'PLATEAU' }),
      family({ id: 'p-past', items: [{ id: 'past', cellarId: null }], peakMaturityFrom: 2010, peakMaturityTo: 2015 }),
    ] as never);

    const alerts = await getAlerts();

    expect(alerts.map((a) => a.id)).toEqual(['past', 'at-peak', 'ready', 'young']);
  });

  // #593: a whisky first saved as a wine keeps the window it was given then.
  it('drops a spirit or a cigar still carrying a drinking window', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      family({ id: 'p-spirit', category: 'spirit', items: [{ id: 'spirit', cellarId: null }] }),
      family({ id: 'p-cigar', category: 'cigar', items: [{ id: 'cigar', cellarId: null }] }),
      family({ id: 'p-sparkling', category: 'sparkling', items: [{ id: 'sparkling', cellarId: null }] }),
    ] as never);

    const alerts = await getAlerts();

    expect(alerts.map((a) => a.id)).toEqual(['sparkling']);
  });

  // #471 (FEAT-96 c4): a wine of 9 bottles in 3 groups is one alert.
  it('returns one alert per family, carrying the unit to open and the family id', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([family()] as never);

    const [alert, ...others] = await getAlerts();

    expect(others).toEqual([]);
    expect(alert).toMatchObject({ id: 'b1', productId: 'p1', cellarId: 'c1', name: 'Chambertin', alertStatus: 'peak' });
    expect(alert).not.toHaveProperty('items');
  });
});

describe('recomputeAlertStatuses', () => {
  it('rewrites only the families whose stored status no longer matches the current year', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      scanned({ id: 'p-stale', alertStatus: 'approaching', peakMaturityFrom: 2028, peakMaturityTo: 2035 }),
      scanned({ id: 'p-fresh', alertStatus: 'past', peakMaturityFrom: 2010, peakMaturityTo: 2015 }),
    ] as never);

    const result = await recomputeAlertStatuses();

    expect(result).toEqual({ scanned: 2, updated: 1 });
    expect(writeAlertStatus).toHaveBeenCalledTimes(1);
    // In SQL, no `updatedAt` moves: this maintenance pass must not look like a
    // user edit, nor carry back an `updatedAt` read before a concurrent edit.
    expect(writeAlertStatus).toHaveBeenCalledWith(prisma, 'p-stale', 'peak');
    expect(writeProductFields).not.toHaveBeenCalled();
  });

  it('scans every family that carries a drinking window, with or without stock', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([] as never);

    await recomputeAlertStatuses();

    // #573: a wine with nothing left in stock is still scanned (no stock
    // clause) so the status stored on its card stays current; it is only
    // skipped when notifying, which needs to know whether a unit is in stock.
    const { where, select } = firstFindManyArgs();
    expect(where).toEqual({
      deletedAt: null,
      OR: [{ peakMaturityFrom: { not: null } }, { peakMaturityTo: { not: null } }],
    });
    expect(select).toMatchObject({ category: true, items: { where: IN_STOCK, select: { id: true }, take: 1 } });
  });

  // #593: the stored status of a spirit made from a wine is set back to
  // 'none' (the card, the "alerts" filter and the SQL consumers read it),
  // and nobody is told it reached its peak.
  it('sets a spirit or a cigar carrying a drinking window back to no alert, without notifying', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      scanned({ id: 'p-spirit', category: 'spirit', alertStatus: 'peak' }),
      scanned({ id: 'p-cigar', category: 'cigar', alertStatus: 'approaching' }),
      scanned({ id: 'p-done', category: 'spirit', alertStatus: 'none' }),
    ] as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: 'u1', language: 'EN', notifLanguage: null }] as never);

    const result = await recomputeAlertStatuses();
    await flush();

    expect(result).toEqual({ scanned: 3, updated: 2 });
    expect(writeAlertStatus).toHaveBeenCalledWith(prisma, 'p-spirit', 'none');
    expect(writeAlertStatus).toHaveBeenCalledWith(prisma, 'p-cigar', 'none');
    expect(send).not.toHaveBeenCalled();
  });

  // #471 (FEAT-96 c4, plan report C): a wine of 9 bottles in 3 groups used to
  // be scanned as 3 units — written 3 times, notified 3 times.
  it('writes and notifies a family of several groups once', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([scanned()] as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: 'u1', language: 'EN', notifLanguage: null }] as never);

    const result = await recomputeAlertStatuses();
    await flush();

    expect(result).toEqual({ scanned: 1, updated: 1 });
    expect(writeAlertStatus).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0].subject).toBe('Chambertin — Domaine X (2020) enters its drinking window');
  });

  // #644: the message about one wine opens that wine.
  it('links the single-wine message to the wine itself', async () => {
    vi.mocked(prisma.product.findMany).mockResolvedValue([scanned({ id: 'p 1' })] as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([
      { id: 'u1', language: 'EN', notifLanguage: null },
      { id: 'u2', language: 'FR', notifLanguage: null },
    ] as never);

    await recomputeAlertStatuses();
    await flush();

    const en = send.mock.calls.find((c) => c[0].userId === 'u1')?.[0];
    const fr = send.mock.calls.find((c) => c[0].userId === 'u2')?.[0];
    expect(en.htmlBody).toContain('<a href="https://glou.test/bottles?scan=p%201">See it in Glou</a>');
    expect(fr.htmlBody).toContain('<a href="https://glou.test/bottles?scan=p%201">La voir dans Glou</a>');
  });

  // #338: the 'peak' notification category previously had no emitter at all.
  describe('peak-maturity notification (#338)', () => {
    it('notifies every member once a wine transitions into peak', async () => {
      vi.mocked(prisma.product.findMany).mockResolvedValue([scanned()] as never);
      vi.mocked(prisma.user.findMany).mockResolvedValue([
        { id: 'u1', language: 'FR', notifLanguage: null },
        { id: 'u2', language: 'FR', notifLanguage: 'EN' },
      ] as never);

      await recomputeAlertStatuses();
      await flush();

      expect(send).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', category: 'peak' }));
      const enCall = send.mock.calls.find((c) => c[0].userId === 'u2')?.[0];
      expect(enCall.subject).toContain('enters its drinking window');
    });

    it('FEAT-119-AC2 titles the alert « entre dans sa fenêtre de dégustation », even for a wine already at its peak', async () => {
      // A plateau wine entering its window this year is at its peak at once.
      vi.mocked(prisma.product.findMany).mockResolvedValue([
        scanned({ peakMaturityFrom: 2030, peakMaturityTo: 2034, curveShape: 'PLATEAU' }),
      ] as never);
      vi.mocked(prisma.user.findMany).mockResolvedValue([
        { id: 'u1', language: 'FR', notifLanguage: null },
        { id: 'u2', language: 'EN', notifLanguage: null },
      ] as never);

      await recomputeAlertStatuses();
      await flush();

      const fr = send.mock.calls.find((c) => c[0].userId === 'u1')?.[0];
      const en = send.mock.calls.find((c) => c[0].userId === 'u2')?.[0];
      expect(fr.subject).toBe('Chambertin — Domaine X (2020) entre dans sa fenêtre de dégustation');
      expect(en.subject).toBe('Chambertin — Domaine X (2020) enters its drinking window');
      for (const message of [fr, en]) expect(`${message.subject} ${message.htmlBody}`).not.toMatch(/apog|peak/i);
    });

    it('FEAT-119-AC2 sends no second alert when a wine inside its window reaches its peak', async () => {
      // Stored « in the window » since it opened; a later year moves it from
      // ready to drink to at its peak along its curve: nothing is sent.
      vi.mocked(prisma.product.findMany).mockResolvedValue([
        scanned({ alertStatus: 'peak', peakMaturityFrom: 2026, peakMaturityTo: 2034, curveShape: 'BELL' }),
      ] as never);

      await recomputeAlertStatuses();
      await flush();

      expect(writeAlertStatus).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });

    it('escapes member-entered names in the email body (#488)', async () => {
      vi.mocked(prisma.product.findMany).mockResolvedValue([
        scanned({ name: '<a href="https://evil.example">Sign in again</a>' }),
      ] as never);
      vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: 'u1', language: 'EN', notifLanguage: null }] as never);

      await recomputeAlertStatuses();
      await flush();

      const body = send.mock.calls[0]?.[0].htmlBody as string;
      // #644: the one link is the app's own, to the wine.
      expect(body).not.toContain('<a href="https://evil');
      expect(body.match(/<a href/g)).toHaveLength(1);
      expect(body).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;');
    });

    it('sends each member one digest when several wines reach peak together (#478)', async () => {
      vi.mocked(prisma.product.findMany).mockResolvedValue(
        Array.from({ length: 12 }, (_, i) => scanned({ id: `p${i}`, name: `Wine b${i}` })) as never,
      );
      vi.mocked(prisma.user.findMany).mockResolvedValue([
        { id: 'u1', language: 'EN', notifLanguage: null },
        { id: 'u2', language: 'FR', notifLanguage: null },
      ] as never);

      await recomputeAlertStatuses();
      for (let i = 0; i < 20; i++) await Promise.resolve();

      expect(send).toHaveBeenCalledTimes(2);
      const en = send.mock.calls.find((c) => c[0].userId === 'u1')?.[0];
      expect(en.subject).toBe('12 wines reach their drinking window');
      const fr = send.mock.calls.find((c) => c[0].userId === 'u2')?.[0];
      expect(fr.subject).toBe('12 vins entrent dans leur fenêtre de dégustation');
      expect(en.htmlBody).toContain('Wine b0');
      expect(en.htmlBody).not.toContain('Wine b11');
      expect(en.htmlBody).toContain('+ 2 more.');
      expect(en.htmlBody).toContain('https://glou.test/bottles?filter=alerts');
    });

    it('does not notify when the wine has alerts paused', async () => {
      vi.mocked(prisma.product.findMany).mockResolvedValue([scanned({ alertsPaused: true })] as never);

      await recomputeAlertStatuses();
      await flush();

      expect(send).not.toHaveBeenCalled();
    });

    it('does not re-notify on a tick where the stored status is already peak', async () => {
      vi.mocked(prisma.product.findMany).mockResolvedValue([scanned({ alertStatus: 'peak' })] as never);

      await recomputeAlertStatuses();
      await flush();

      expect(writeAlertStatus).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });

    // #573: every bottle of the wine has been drunk (or written off, or it is
    // a FEAT-87 reference): no unit in stock.
    it('updates the status of a wine with nothing in stock reaching peak but does not notify about it', async () => {
      vi.mocked(prisma.product.findMany).mockResolvedValue([scanned({ id: 'p-drunk', items: [] })] as never);
      vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: 'u1', language: 'EN', notifLanguage: null }] as never);

      const result = await recomputeAlertStatuses();
      await flush();

      // The stored column still follows the calendar...
      expect(result).toEqual({ scanned: 1, updated: 1 });
      expect(writeAlertStatus).toHaveBeenCalledWith(prisma, 'p-drunk', 'peak');
      // ...but nobody is told to open a bottle already drunk.
      expect(send).not.toHaveBeenCalled();
    });

    it('leaves the drunk wine out of a run that also has a wine in stock reaching peak', async () => {
      vi.mocked(prisma.product.findMany).mockResolvedValue([
        scanned({ id: 'p-drunk', name: 'Wine drunk', items: [] }),
        scanned({ id: 'p-half', name: 'Wine half' }),
      ] as never);
      vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: 'u1', language: 'EN', notifLanguage: null }] as never);

      await recomputeAlertStatuses();
      await flush();

      expect(writeAlertStatus).toHaveBeenCalledTimes(2);
      // A single-wine message about the one in stock, not a two-wine digest.
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0]?.[0].subject).toBe('Wine half — Domaine X (2020) enters its drinking window');
    });
  });
});

// #471: pausing the alerts is about the wine, so it is written on the family.
describe('toggleAlertPause', () => {
  it('flips the family\'s pause as stored once locked, mirrored onto its units', async () => {
    const tx = { product: { findUniqueOrThrow: vi.fn().mockResolvedValue({ alertsPaused: false }) } };
    vi.mocked(prisma.$transaction).mockImplementationOnce(((callback: (t: unknown) => unknown) => callback(tx)) as never);
    vi.mocked(prisma.inventoryItem.findFirst).mockResolvedValue({ productId: 'p1' } as never);

    expect(await toggleAlertPause('b1')).toBe(true);

    expect(lockFamily).toHaveBeenCalledWith(tx, 'p1');
    expect(vi.mocked(lockFamily).mock.invocationCallOrder[0])
      .toBeLessThan(tx.product.findUniqueOrThrow.mock.invocationCallOrder[0]);
    expect(writeProductFields).toHaveBeenCalledWith(tx, 'p1', { alertsPaused: true });
    expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
  });

  it('writes nothing for an unknown item', async () => {
    vi.mocked(prisma.inventoryItem.findFirst).mockResolvedValue(null);

    expect(await toggleAlertPause('missing')).toBe(false);
    expect(writeProductFields).not.toHaveBeenCalled();
  });
});
