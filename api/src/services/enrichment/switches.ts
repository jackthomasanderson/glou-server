import { notFound } from '../../lib/errors';
import { ENRICHMENT_ERROR_CODES, type EnrichmentSourceId } from '../../../../shared/enrichment';
import { systemConfigService } from '../system-config.service';

/**
 * FEAT-121: a source switched off by the administrator is answered
 * `ENRICHMENT_SOURCE_DISABLED` (404) — a lookup sends nothing out, and a
 * write naming it as a provenance is refused. Read at each call: switching a
 * source off takes effect at once.
 */
export async function assertSourcesOn(sources: readonly EnrichmentSourceId[]): Promise<void> {
  if (sources.length === 0) return;
  const on = await systemConfigService.enabledEnrichmentSources();
  if (sources.some((source) => !on.includes(source))) throw notFound(ENRICHMENT_ERROR_CODES.sourceDisabled);
}
