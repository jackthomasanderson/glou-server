'use client';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { tastingsClient } from '@/lib/tastings/client';
import { notifyError, notifySuccess, notifyWarning } from '@/lib/toast';
import { qk } from '@/lib/queryKeys';
import { TastingNote, TastingFormValues, TastingListResult, TastingAnalytics } from '@/lib/tastings/types';
import { MAX_BULK_TASTINGS, type BulkDeleteTastingsResult } from '@shared/tastings';
import { toBatches } from '@/lib/bulk/batches';
import { useBatchedAction, type BatchedAction } from './useBatchedAction';

/**
 * #471 (FEAT-107): a tasting changes its wine's drawer (its tastings), the
 * list of wines (a "Plus en cave" card's last activity, a wine tasted
 * elsewhere added without any bottle) and the journal.
 */
function refreshAfterTasting(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: qk.tastings.all });
  void queryClient.invalidateQueries({ queryKey: qk.products.list, exact: true });
  void queryClient.invalidateQueries({ queryKey: qk.products.details });
}

export function useTastings(page = 1, limit = 20, itemId?: string, search?: string) {
  return useQuery<TastingListResult>({
    queryKey: qk.tastings.list({ page, limit, itemId, search }),
    queryFn: () => tastingsClient.list(page, limit, itemId, search),
    staleTime: 1000 * 30,
  });
}

export function useCreateTasting() {
  const queryClient = useQueryClient();
  return useMutation<TastingNote, Error, TastingFormValues>({
    meta: { handlesError: true },
    mutationFn: tastingsClient.create,
    onSuccess: () => notifySuccess('toast.tasting.createSuccess'),
    onError: (error) => notifyError('toast.tasting.createError', undefined, error),
    onSettled: () => refreshAfterTasting(queryClient),
  });
}

export function useUpdateTasting() {
  const queryClient = useQueryClient();
  return useMutation<TastingNote, Error, { id: string; data: Partial<TastingFormValues> }>({
    meta: { handlesError: true },
    mutationFn: ({ id, data }) => tastingsClient.update(id, data),
    onSuccess: () => notifySuccess('toast.tasting.updateSuccess'),
    onError: (error) => notifyError('toast.tasting.updateError', undefined, error),
    onSettled: () => refreshAfterTasting(queryClient),
  });
}

export function useDeleteTasting() {
  const queryClient = useQueryClient();
  return useMutation<void, Error, string>({
    meta: { handlesError: true },
    mutationFn: tastingsClient.delete,
    onSuccess: () => notifySuccess('toast.tasting.deleteSuccess'),
    onError: (error) => notifyError('toast.tasting.deleteError', undefined, error),
    onSettled: () => refreshAfterTasting(queryClient),
  });
}

/**
 * FEAT-113: the tastings selected in the journal, deleted at once. The
 * message says how many were deleted, and how many were already gone
 * (deleted meanwhile by another member) when some were. Like deleting one,
 * it refreshes the journal, the wines' drawers and summaries (FEAT-79) and
 * the tasting analytics (FEAT-80): the stock itself does not change.
 * FEAT-117: no cap — the ids go in requests of MAX_BULK_TASTINGS, with the
 * progress; an interruption keeps what was deleted and the rest to relaunch.
 */
export function useBulkDeleteTastings(): BatchedAction<string[], BulkDeleteTastingsResult> {
  const queryClient = useQueryClient();
  return useBatchedAction<string[], string[], BulkDeleteTastingsResult>({
    split: (ids) => toBatches(ids, MAX_BULK_TASTINGS),
    send: tastingsClient.bulkDelete,
    sizeOf: (batch) => batch.length,
    onSettled: (outcome) => {
      if (outcome.done > 0) refreshAfterTasting(queryClient);
      if (!outcome.complete) {
        if (outcome.done === 0) notifyError('toast.tasting.bulkDeleteError', undefined, outcome.error);
        return;
      }
      const deleted = outcome.results.reduce((sum, result) => sum + result.deleted, 0);
      const notFound = outcome.results.reduce((sum, result) => sum + result.notFound, 0);
      if (notFound > 0) notifyWarning('toast.tasting.bulkDeletePartial', { count: notFound, deleted });
      else notifySuccess('toast.tasting.bulkDeleteSuccess', { count: deleted });
    },
  });
}

/** FEAT-117: every tasting matching the journal's search, for "Sélectionner les N qui correspondent aux filtres". */
export const fetchMatchingTastingIds = (search?: string) => tastingsClient.matchingIds(search).then((result) => result.ids);

export function useTastingAnalytics() {
  return useQuery<TastingAnalytics>({
    queryKey: qk.tastings.analytics,
    queryFn: () => tastingsClient.analytics(),
    staleTime: 1000 * 60,
  });
}
