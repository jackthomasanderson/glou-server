import { client } from '../api';
import type { BulkDeleteTastingsResult, TastingIdsResult } from '@shared/tastings';
import { TastingNote, TastingListResult, TastingFormValues, TastingAnalytics } from './types';

export const tastingsClient = {
  async list(page = 1, limit = 20, itemId?: string, search?: string, productId?: string): Promise<TastingListResult> {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (itemId) params.set('itemId', itemId);
    if (productId) params.set('productId', productId);
    if (search) params.set('search', search);
    const { data } = await client.get<TastingListResult>(`/tastings?${params}`);
    return data;
  },

  async create(data: TastingFormValues): Promise<TastingNote> {
    const { data: result } = await client.post<TastingNote>('/tastings', data);
    return result;
  },

  async update(id: string, data: Partial<TastingFormValues>): Promise<TastingNote> {
    const { data: result } = await client.patch<TastingNote>(`/tastings/${id}`, data);
    return result;
  },

  async delete(id: string): Promise<void> {
    await client.delete<void>(`/tastings/${id}`);
  },

  /** FEAT-117: the ids of every tasting matching the journal's search. */
  async matchingIds(search?: string): Promise<TastingIdsResult> {
    const query = search ? `?${new URLSearchParams({ search })}` : '';
    const { data } = await client.get<TastingIdsResult>(`/tastings/ids${query}`);
    return data;
  },

  /** FEAT-113: tastings selected in the journal, deleted for good (one request: MAX_BULK_TASTINGS at most). */
  async bulkDelete(ids: string[]): Promise<BulkDeleteTastingsResult> {
    const { data } = await client.post<BulkDeleteTastingsResult>('/tastings/bulk-delete', { ids });
    return data;
  },

  async analytics(): Promise<TastingAnalytics> {
    const { data } = await client.get<TastingAnalytics>('/tastings/analytics');
    return data;
  },
};
