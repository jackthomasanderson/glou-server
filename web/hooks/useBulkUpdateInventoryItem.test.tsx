import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useBulkUpdateInventoryItem } from './useInventory';
import { qk } from '@/lib/queryKeys';

// #873: a bulk edit of cigars refused is not told "the selected wines".

const bulkUpdate = vi.fn<(ids: string[], patch: unknown) => Promise<{ updatedCount: number }>>(async () => { throw new Error('VALIDATION_ERROR'); });
vi.mock('@/lib/inventory/client', () => ({ inventoryClient: { bulkUpdate: (ids: string[], patch: unknown) => bulkUpdate(ids, patch) } }));
const notifyError = vi.fn();
vi.mock('@/lib/toast', () => ({ notifyError: (...a: unknown[]) => notifyError(...a), notifySuccess: vi.fn() }));

function setup(categories: Record<string, string>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(qk.inventory.list, Object.entries(categories).map(([id, category]) => ({ id, category })));
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(() => useBulkUpdateInventoryItem(), { wrapper });
}

afterEach(() => notifyError.mockReset());

describe('useBulkUpdateInventoryItem', () => {
  it('names the cigars when every unit selected is a cigar', async () => {
    const { result } = setup({ a: 'cigar', b: 'cigar' });
    await act(async () => { await result.current.run({ wines: [['a', 'b']], patch: { location: 'Top' } }); });
    expect(notifyError).toHaveBeenCalledWith('toast.bulkUpdateError', { context: 'cigar' }, expect.anything());
  });

  it('keeps the wines for a selection with a bottle', async () => {
    const { result } = setup({ a: 'cigar', b: 'wine' });
    await act(async () => { await result.current.run({ wines: [['a'], ['b']], patch: { location: 'Top' } }); });
    expect(notifyError).toHaveBeenCalledWith('toast.bulkUpdateError', undefined, expect.anything());
  });
});

describe('useBulkUpdateInventoryItem in batches (FEAT-117)', () => {
  it('FEAT-117-AC2: 3 000 wines of one line each go in six requests of 500 lines, a progress counted in wines', async () => {
    bulkUpdate.mockClear();
    bulkUpdate.mockImplementation(async (ids: string[]) => ({ updatedCount: ids.length }));
    const { result } = setup({});
    const wines = Array.from({ length: 3000 }, (_, i) => [`u${i}`]);

    let outcome: Awaited<ReturnType<typeof result.current.run>> | undefined;
    await act(async () => { outcome = await result.current.run({ wines, patch: { location: 'Top' } }); });

    expect(bulkUpdate).toHaveBeenCalledTimes(6);
    expect(bulkUpdate.mock.calls.every(([ids]) => ids.length === 500)).toBe(true);
    expect(outcome).toMatchObject({ complete: true, done: 3000, total: 3000 });
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('FEAT-117: the lines of one wine are never split between two requests', async () => {
    bulkUpdate.mockClear();
    bulkUpdate.mockImplementation(async (ids: string[]) => ({ updatedCount: ids.length }));
    const { result } = setup({});
    const wines = [Array.from({ length: 300 }, (_, i) => `a${i}`), Array.from({ length: 300 }, (_, i) => `b${i}`)];

    await act(async () => { await result.current.run({ wines, patch: { location: 'Top' } }); });

    expect(bulkUpdate.mock.calls.map(([ids]) => ids)).toEqual(wines);
  });
});
