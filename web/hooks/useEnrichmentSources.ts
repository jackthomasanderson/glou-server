'use client';
import { useQuery } from '@tanstack/react-query';
import type { EnrichmentSourceId } from '@shared/enrichment';
import { qk } from '@/lib/queryKeys';
import { enrichmentClient } from '@/lib/enrichment/client';

/** The sources switched on (the members' buttons follow the saved state). */
export function useEnrichmentSources() {
  const { data } = useQuery({ queryKey: qk.enrichmentStatus, queryFn: () => enrichmentClient.status(), staleTime: 60_000 });
  return new Set<EnrichmentSourceId>(data?.sources ?? []);
}
