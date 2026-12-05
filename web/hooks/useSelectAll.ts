'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseSelectAllOptions {
  /** The selection of the screen (useBulkSelection), on every page. */
  selectedIds: ReadonlySet<string>;
  setSelectedIds: (ids: Set<string>) => void;
  /** The cards the page shows. */
  pageIds: readonly string[];
  /** How many match the filters and the search, on every page. */
  matchingCount: number;
  /** Changes with any filter or the search (not with the sort, nor the page). */
  filterKey: string;
  /** Every id matching the filters and the search, at the click. */
  loadMatchingIds: () => readonly string[] | Promise<readonly string[]>;
}

export interface SelectAll {
  /** Every card of the page is ticked. */
  pageSelected: boolean;
  /** "Tout sélectionner sur la page" / "Désélectionner la page". */
  togglePage: () => void;
  /**
   * The line under the bar: `offer` (the page is ticked, more match on other
   * pages: "Sélectionner les N…"), `all` (every match is selected:
   * "Effacer la sélection"), or none.
   */
  line: 'offer' | 'all' | null;
  pageCount: number;
  matchingCount: number;
  /** How many are selected (every match: the number fixed at the click). */
  selectedCount: number;
  /** "Sélectionner les N qui correspondent aux filtres". */
  selectAllMatching: () => Promise<void>;
  /** "Effacer la sélection": empties it, the selection mode stays. */
  clearSelection: () => void;
  /** The matching ids are being fetched. */
  loading: boolean;
  /** Fetching them failed: the selection stayed as it was. */
  failed: boolean;
  /** Every match is selected. */
  allMatching: boolean;
  /** A filter or search change has just emptied the selection of every match. */
  cleared: boolean;
}

/**
 * FEAT-117 (ux-ui.md §7.4): "Tout sélectionner sur la page", then
 * "Sélectionner les N qui correspondent aux filtres" (Gmail's pattern), over
 * the selection of a screen kept by useBulkSelection.
 *
 * The selection of every match is fixed at the click: it is the set of ids
 * received then, and stays "every match" for as long as the screen's
 * selection is that very set — a card unticked makes another set, an
 * ordinary selection again. A filter or search change empties it (decision
 * of 2026-12-04, like Gmail); a selection made card by card or page by page
 * is kept across pages and searches (FEAT-113).
 */
export function useSelectAll({
  selectedIds, setSelectedIds, pageIds, matchingCount, filterKey, loadMatchingIds,
}: UseSelectAllOptions): SelectAll {
  const [matched, setMatched] = useState<ReadonlySet<string> | null>(null);
  const [emptied, setEmptied] = useState<ReadonlySet<string> | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  // A fetch answered after a filter change selects nothing.
  const currentFilterKey = useRef(filterKey);
  useEffect(() => {
    currentFilterKey.current = filterKey;
  }, [filterKey]);

  const allMatching = matched !== null && matched === selectedIds;
  const cleared = emptied !== null && emptied === selectedIds;

  // Adjusted while rendering (React's pattern for state derived from a prop).
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setLoading(false);
    setFailed(false);
    if (allMatching) {
      const empty = new Set<string>();
      setMatched(null);
      setEmptied(empty);
      setSelectedIds(empty);
    }
  }

  const pageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));

  const togglePage = useCallback(() => {
    const next = new Set(selectedIds);
    if (pageSelected) pageIds.forEach((id) => next.delete(id));
    else pageIds.forEach((id) => next.add(id));
    setFailed(false);
    setSelectedIds(next);
  }, [selectedIds, pageIds, pageSelected, setSelectedIds]);

  const selectAllMatching = useCallback(async () => {
    const asked = filterKey;
    setLoading(true);
    setFailed(false);
    try {
      const ids = new Set(await loadMatchingIds());
      if (asked !== currentFilterKey.current) return;
      setMatched(ids);
      setSelectedIds(ids);
    } catch {
      if (asked === currentFilterKey.current) setFailed(true);
    } finally {
      if (asked === currentFilterKey.current) setLoading(false);
    }
  }, [filterKey, loadMatchingIds, setSelectedIds]);

  const clearSelection = useCallback(() => {
    setMatched(null);
    setSelectedIds(new Set());
  }, [setSelectedIds]);

  const line = allMatching ? 'all' : pageSelected && matchingCount > pageIds.length ? 'offer' : null;

  return {
    pageSelected,
    togglePage,
    line,
    pageCount: pageIds.length,
    matchingCount,
    selectedCount: selectedIds.size,
    selectAllMatching,
    clearSelection,
    loading,
    failed,
    allMatching,
    cleared,
  };
}
