import type {
  EnrichmentPhotoResult, EnrichmentProposal, EnrichmentSourceId, EnrichmentStatus, LinkLookupQuery, VivinoLookupQuery,
} from '@shared/enrichment';
import type { Wire } from '@shared/wire';
import { client, requestJson } from '@/lib/api';

// FEAT-121 (#999): the enrichment routes (members only, design.md « Sources
// d'enrichissement »). A lookup writes nothing; the review applies.

/** A proposal as the web receives it (its reading date as an ISO string). */
export type Proposal = Wire<EnrichmentProposal>;

/** A Vivino lookup is 6 requests at most, 2 to 3 s apart, behind others in the instance's queue. */
const LOOKUP_TIMEOUT_MS = 90_000;

export type LookupQuery<S extends EnrichmentSourceId> = S extends 'vivino' ? VivinoLookupQuery : LinkLookupQuery;

export const enrichmentClient = {
  async status(): Promise<EnrichmentStatus> {
    const { data } = await client.get<EnrichmentStatus>('/enrichment/status');
    return data;
  },

  /** `signal`: closing the drawer or the form gives the lookup up (nothing is written either way). */
  async lookup<S extends EnrichmentSourceId>(source: S, query: LookupQuery<S>, signal?: AbortSignal): Promise<Proposal> {
    const { data } = await requestJson<{ data: Proposal }>(`/enrichment/${source}/lookup`, {
      method: 'POST', body: query, signal, timeoutMs: LOOKUP_TIMEOUT_MS,
    });
    return data;
  },

  /** Stores the photo of a proposal with the instance's photos: its path, as a photo sent by hand. */
  async storePhoto(source: EnrichmentSourceId, url: string): Promise<string> {
    const { data } = await client.post<EnrichmentPhotoResult>('/enrichment/photo', { source, url }, { timeoutMs: 60_000 });
    return data.path;
  },
};

/** The preview of a proposal's photo, served by Glou: the browser never loads an image from the source. */
export function photoPreviewUrl(source: EnrichmentSourceId, url: string): string {
  return `/api/enrichment/photo-preview?${new URLSearchParams({ source, url }).toString()}`;
}
