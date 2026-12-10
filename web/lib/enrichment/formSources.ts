import type { EnrichmentFieldSource, SourceReadingsInput } from '@shared/enrichment';

/** A provenance the web may send with a write: a curve from a maturity reference, a value checked in a source's review. */
export type ClientFieldSource = 'maturity_reference' | EnrichmentFieldSource;

/** What a write of a wine's description carries besides it (PATCH /api/products/:id, POST /api/inventory). */
export type SourceWrite = { fieldSources?: Record<string, ClientFieldSource> } & SourceReadingsInput;

/**
 * The provenance of values a form holds that were not typed by hand, each
 * with the value it was given for (FEAT-05, FEAT-121): a value changed since,
 * whichever way, is the member's and loses its mention.
 */
export type FormSources = Readonly<Record<string, { source: ClientFieldSource; value: unknown }>>;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** `values` now come from `source`: each one tagged with the value it was given. */
export function tagSources(sources: FormSources, values: Record<string, unknown>, source: ClientFieldSource): FormSources {
  return { ...sources, ...Object.fromEntries(Object.entries(values).map(([field, value]) => [field, { source, value }])) };
}

/** The provenance still true of `values`: a field changed since it was tagged is left out. */
export function liveSources(sources: FormSources, values: Record<string, unknown>): Record<string, ClientFieldSource> {
  return Object.fromEntries(
    Object.entries(sources).filter(([field, tag]) => same(values[field], tag.value)).map(([field, tag]) => [field, tag.source]),
  );
}

/**
 * What a write sends of the provenance: only that of the fields it writes
 * with a value (a field left out keeps its own on the server), the readings
 * included. Nothing when there is none.
 */
export function sentSources(
  sources: FormSources, values: Record<string, unknown>, written: Record<string, unknown>,
): { fieldSources?: Record<string, ClientFieldSource> } {
  const live = liveSources(sources, values);
  const sent = Object.fromEntries(Object.entries(live).filter(([field]) => written[field] != null && written[field] !== ''));
  return Object.keys(sent).length > 0 ? { fieldSources: sent } : {};
}
