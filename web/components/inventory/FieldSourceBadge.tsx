'use client';
import React from 'react';
import { Chip } from '@heroui/react';
import { FileSpreadsheet, ScanLine } from 'lucide-react';
import { enrichmentSiteName, type EnrichmentFieldSource } from '@shared/enrichment';
import type { FieldSource } from '@/lib/inventory/types';

/** FEAT-05: the sources flagged by a chip. 'manual' is the implicit default, never flagged; a maturity reference is told by the curve itself. */
const SOURCE_ICONS = {
  import_csv: <FileSpreadsheet size={11} />,
  ocr: <ScanLine size={11} />,
} as const satisfies Partial<Record<Extract<FieldSource, string>, React.ReactElement>>;

type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * FEAT-121 (ux-ui.md §10.16.4): « selon Vivino » (« selon <site> ») beside a
 * value received from a source, in words, itself the link to the page of
 * origin — a small text whose hit area grows to 44 px on a phone.
 */
export function SourceMention({ source, t, className = '' }: { source: EnrichmentFieldSource; t: Translate; className?: string }) {
  const site = enrichmentSiteName(source);
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('enrichment.mention.label', { site })}
      className={`relative text-xs font-normal text-foreground-500 underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus rounded max-sm:after:absolute max-sm:after:-inset-y-3.5 max-sm:after:-inset-x-1 max-sm:after:content-[''] ${className}`}
      data-testid={`field-source-enrichment-${source.provider}`}
    >
      {t('enrichment.mention.text', { site })}
    </a>
  );
}

export function FieldSourceBadge({ source, t }: { source: FieldSource | undefined | null; t: Translate }) {
  if (!source) return null;
  if (typeof source === 'object') return source.source === 'enrichment' ? <SourceMention source={source} t={t} /> : null;
  if (!(source in SOURCE_ICONS)) return null;
  const known = source as keyof typeof SOURCE_ICONS;
  return (
    <Chip
      size="sm"
      variant="flat"
      color="default"
      radius="full"
      startContent={SOURCE_ICONS[known]}
      className="h-4 px-1.5 gap-1 text-xs font-semibold shrink-0"
      data-testid={`field-source-${known}`}
    >
      {t(`traceability.source.${known}`)}
    </Chip>
  );
}
