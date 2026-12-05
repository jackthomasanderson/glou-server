import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { useSelectAll } from './useSelectAll';

const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);

/** A screen of `matching` results, `page` of them shown, its selection kept as useBulkSelection keeps it. */
function setup({ matching, page, load }: { matching: string[]; page: number; load?: () => Promise<string[]> }) {
  return renderHook(({ filterKey }: { filterKey: string }) => {
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const selectAll = useSelectAll({
      selectedIds,
      setSelectedIds,
      pageIds: matching.slice(0, page),
      matchingCount: matching.length,
      filterKey,
      loadMatchingIds: load ?? (() => matching),
    });
    return { selectedIds, setSelectedIds, selectAll };
  }, { initialProps: { filterKey: 'q=' } });
}

describe('useSelectAll (FEAT-117)', () => {
  it('FEAT-117-AC1: ticks the 20 cards of the page, then unticks them', () => {
    const { result } = setup({ matching: ids('w', 142), page: 20 });

    act(() => result.current.selectAll.togglePage());
    expect(result.current.selectedIds.size).toBe(20);
    expect(result.current.selectAll.pageSelected).toBe(true);

    act(() => result.current.selectAll.togglePage());
    expect(result.current.selectedIds.size).toBe(0);
    expect(result.current.selectAll.pageSelected).toBe(false);
  });

  it('FEAT-117-AC2: the page ticked, 142 matching: offers them, then selects all 142', async () => {
    const { result } = setup({ matching: ids('w', 142), page: 20 });
    expect(result.current.selectAll.line).toBeNull();

    act(() => result.current.selectAll.togglePage());
    expect(result.current.selectAll.line).toBe('offer');
    expect(result.current.selectAll).toMatchObject({ pageCount: 20, matchingCount: 142 });

    await act(async () => { await result.current.selectAll.selectAllMatching(); });
    expect(result.current.selectedIds.size).toBe(142);
    expect(result.current.selectAll.line).toBe('all');
    expect(result.current.selectAll.allMatching).toBe(true);
  });

  it('FEAT-117-AC3: shows the loading while the matches are fetched; a failure leaves the selection as it was', async () => {
    let fail: (error: Error) => void = () => {};
    const load = vi.fn(() => new Promise<string[]>((_, reject) => { fail = reject; }));
    const { result } = setup({ matching: ids('t', 73), page: 20, load });
    act(() => result.current.selectAll.togglePage());

    let asked: Promise<void> | undefined;
    act(() => { asked = result.current.selectAll.selectAllMatching(); });
    expect(result.current.selectAll.loading).toBe(true);

    await act(async () => { fail(new Error('Network Error')); await asked; });
    expect(result.current.selectAll.loading).toBe(false);
    expect(result.current.selectAll.failed).toBe(true);
    expect(result.current.selectedIds.size).toBe(20);
    expect(result.current.selectAll.line).toBe('offer');
  });

  it('FEAT-117-AC4: every match on the page (12 for a page of 20): no offer', () => {
    const { result } = setup({ matching: ids('w', 12), page: 20 });
    act(() => result.current.selectAll.togglePage());
    expect(result.current.selectAll.pageSelected).toBe(true);
    expect(result.current.selectAll.line).toBeNull();
  });

  it('FEAT-117-AC5: a filter change after selecting every match empties the selection and says so', async () => {
    const { result, rerender } = setup({ matching: ids('w', 142), page: 20 });
    act(() => result.current.selectAll.togglePage());
    await act(async () => { await result.current.selectAll.selectAllMatching(); });

    rerender({ filterKey: 'q=Talbot' });

    expect(result.current.selectedIds.size).toBe(0);
    expect(result.current.selectAll.cleared).toBe(true);
    expect(result.current.selectAll.line).toBeNull();
  });

  it('FEAT-117-AC5: cards ticked one by one stay ticked after a search', () => {
    const { result, rerender } = setup({ matching: ids('w', 142), page: 20 });
    act(() => result.current.setSelectedIds(new Set(['w1', 'w2'])));

    rerender({ filterKey: 'q=Talbot' });

    expect([...result.current.selectedIds]).toEqual(['w1', 'w2']);
    expect(result.current.selectAll.cleared).toBe(false);
  });

  it('FEAT-117-AC5: a match fetched after a filter change selects nothing', async () => {
    let answer: (value: string[]) => void = () => {};
    const load = () => new Promise<string[]>((resolve) => { answer = resolve; });
    const { result, rerender } = setup({ matching: ids('t', 73), page: 20, load });
    act(() => result.current.selectAll.togglePage());
    let asked: Promise<void> | undefined;
    act(() => { asked = result.current.selectAll.selectAllMatching(); });

    rerender({ filterKey: 'q=other' });
    await act(async () => { answer(ids('t', 73)); await asked; });

    expect(result.current.selectedIds.size).toBe(20);
    expect(result.current.selectAll.allMatching).toBe(false);
  });

  it('FEAT-117-AC6: "Effacer la sélection" empties it; a card unticked makes it an ordinary selection', async () => {
    const { result } = setup({ matching: ids('w', 142), page: 20 });
    act(() => result.current.selectAll.togglePage());
    await act(async () => { await result.current.selectAll.selectAllMatching(); });

    act(() => {
      const next = new Set(result.current.selectedIds);
      next.delete('w1');
      result.current.setSelectedIds(next);
    });
    expect(result.current.selectAll.allMatching).toBe(false);
    expect(result.current.selectedIds.size).toBe(141);

    act(() => result.current.selectAll.clearSelection());
    expect(result.current.selectedIds.size).toBe(0);
    expect(result.current.selectAll.cleared).toBe(false);
  });
});
