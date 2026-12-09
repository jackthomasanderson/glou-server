import { describe, it, expect } from 'vitest';
import {
  inventoryPatchSchema,
  guestInventoryUpdateSchema,
  rollbackFieldSchema,
} from '../../src/schemas/inventory.schema';

describe('inventoryPatchSchema', () => {
  it('accepts an empty patch (every field optional)', () => {
    expect(inventoryPatchSchema.safeParse({}).success).toBe(true);
  });

  // #471 (FEAT-103/106): the detach / reattach instructions.
  it('accepts smokeOne: true only, cigarsLeft and cigarsPerBox as counts, keepTastings as a boolean', () => {
    expect(inventoryPatchSchema.safeParse({ smokeOne: true }).success).toBe(true);
    expect(inventoryPatchSchema.safeParse({ smokeOne: false }).success).toBe(false);
    expect(inventoryPatchSchema.safeParse({ cigarsLeft: 24, cigarsPerBox: 25 }).success).toBe(true);
    expect(inventoryPatchSchema.safeParse({ cigarsLeft: -1 }).success).toBe(false);
    expect(inventoryPatchSchema.safeParse({ cigarsPerBox: 0 }).success).toBe(false);
    expect(inventoryPatchSchema.safeParse({ keepTastings: false }).success).toBe(true);
    expect(inventoryPatchSchema.safeParse({ keepTastings: 'yes' }).success).toBe(false);
  });

  // #471 (W3, D6): "Modifier" a line sets or empties its purchase day.
  it('takes a purchase day as YYYY-MM-DD at midnight UTC, or null to empty it', () => {
    const day = inventoryPatchSchema.safeParse({ purchasedAt: '2026-03-14' });
    expect(day.success && day.data.purchasedAt).toEqual(new Date('2026-03-14T00:00:00.000Z'));
    const emptied = inventoryPatchSchema.safeParse({ purchasedAt: null });
    expect(emptied.success && emptied.data.purchasedAt).toBeNull();
    expect(inventoryPatchSchema.safeParse({}).data).not.toHaveProperty('purchasedAt');
    expect(inventoryPatchSchema.safeParse({ purchasedAt: '14/03/2026' }).success).toBe(false);
    expect(inventoryPatchSchema.safeParse({ purchasedAt: '2026-03-14T10:00:00Z' }).success).toBe(false);
  });

  it('allows nulling out nullable fields', () => {
    const res = inventoryPatchSchema.safeParse({ vintage: null, region: null, cellarId: null });
    expect(res.success).toBe(true);
  });

  it('strips lockedFields, which an older client may still send (ISSUE_031, gone since #1081)', () => {
    const res = inventoryPatchSchema.safeParse({ name: 'Pétrus', lockedFields: ['fillLevel', 'isOpened'] });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data).not.toHaveProperty('lockedFields');
  });

  it('normalizes cellarId "none"/"" to null via preprocess', () => {
    const a = inventoryPatchSchema.safeParse({ cellarId: 'none' });
    const b = inventoryPatchSchema.safeParse({ cellarId: '' });
    expect(a.success && a.data.cellarId).toBeNull();
    expect(b.success && b.data.cellarId).toBeNull();
  });

  it('coerces date-like strings for openedAt', () => {
    const res = inventoryPatchSchema.safeParse({ openedAt: '2026-08-30T10:00:00.000Z' });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.openedAt).toBeInstanceOf(Date);
  });

  it('rejects fillLevel outside 0..100 and a future-year vintage', () => {
    expect(inventoryPatchSchema.safeParse({ fillLevel: 150 }).success).toBe(false);
    expect(inventoryPatchSchema.safeParse({ vintage: new Date().getFullYear() + 1 }).success).toBe(false);
  });

  it('requires expectedUpdatedAt to be an ISO datetime when present', () => {
    expect(inventoryPatchSchema.safeParse({ expectedUpdatedAt: '2026-08-01T09:00:00.000Z' }).success).toBe(true);
    expect(inventoryPatchSchema.safeParse({ expectedUpdatedAt: 'yesterday' }).success).toBe(false);
  });

  it('bounds cigar quantity', () => {
    // ISSUE_101/ISSUE_029: 0 is a real, representable state (an emptied
    // cigar box) — only negative/out-of-range values are rejected.
    expect(inventoryPatchSchema.safeParse({ quantity: 0 }).success).toBe(true);
    expect(inventoryPatchSchema.safeParse({ quantity: -1 }).success).toBe(false);
  });

  // FEAT-93: cells of the plan go through the slot routes; an older client's
  // coordinates (its offline queue) are stripped, never written.
  it('strips the former slotColumn / slotRow', () => {
    const parsed = inventoryPatchSchema.parse({ fillLevel: 50, slotColumn: 2, slotRow: 3 });
    expect(parsed).toEqual({ fillLevel: 50 });
  });

  // #706: what the bottle form sends, both ends at once.
  it('rejects a peak window that ends before it starts', () => {
    expect(inventoryPatchSchema.safeParse({ peakMaturityFrom: 2035, peakMaturityTo: 2028 }).success).toBe(false);
    expect(inventoryPatchSchema.safeParse({ peakMaturityFrom: 2028, peakMaturityTo: 2035 }).success).toBe(true);
    // One end alone is checked against the stored one in updateItem.
    expect(inventoryPatchSchema.safeParse({ peakMaturityTo: 2028 }).success).toBe(true);
  });
});

describe('guestInventoryUpdateSchema (FEAT-37, strict allow-list)', () => {
  it('accepts only consumption/service state fields', () => {
    expect(
      guestInventoryUpdateSchema.safeParse({ isOpened: true, fillLevel: 40 }).success,
    ).toBe(true);
  });

  it('rejects any field outside the allow-list (defense in depth)', () => {
    expect(guestInventoryUpdateSchema.safeParse({ purchasePrice: 0 }).success).toBe(false);
    expect(guestInventoryUpdateSchema.safeParse({ isOpened: true, category: 'wine' }).success).toBe(false);
    expect(guestInventoryUpdateSchema.safeParse({ lockedFields: [] }).success).toBe(false);
    // #471 (FEAT-109): the notes are the family's, common to every bottle — a guest never edits them.
    expect(guestInventoryUpdateSchema.safeParse({ notes: 'ouverte au resto' }).success).toBe(false);
    expect(guestInventoryUpdateSchema.safeParse({ fillLevel: 40, notes: null }).success).toBe(false);
  });
});

describe('rollbackFieldSchema', () => {
  it('requires a 1..100 char field name and passes toValue through untouched', () => {
    expect(rollbackFieldSchema.safeParse({ field: 'name', toValue: 'Old Name' }).success).toBe(true);
    expect(rollbackFieldSchema.safeParse({ field: 'name', toValue: null }).success).toBe(true);
    expect(rollbackFieldSchema.safeParse({ field: '', toValue: 1 }).success).toBe(false);
  });
});
