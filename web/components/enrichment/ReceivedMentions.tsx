'use client';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ENRICHMENT_FIELDS, type EnrichmentFieldSource } from '@shared/enrichment';
import { SourceMention } from '@/components/inventory/FieldSourceBadge';

// FEAT-121 (ux-ui.md §10.16.4): in the edit form, the values received from a
// source keep « selon Vivino », the mention linking to the page of origin; a
// value changed by hand loses it (the value is the member's now).

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

interface Props {
  fieldSources: Partial<Record<string, unknown>> | null | undefined;
  initial: Record<string, unknown>;
  values: Record<string, unknown>;
}

export function ReceivedMentions({ fieldSources, initial, values }: Props) {
  const { t } = useTranslation();
  const keys = [...ENRICHMENT_FIELDS, 'photoUrl'] as string[];
  const live = keys.filter((field) => {
    const source = fieldSources?.[field];
    return source && typeof source === 'object' && (source as EnrichmentFieldSource).source === 'enrichment' && same(values[field], initial[field]);
  });
  if (live.length === 0) return null;
  return (
    <section aria-label={t('enrichment.received.title')} className="flex flex-col gap-1" data-testid="received-mentions">
      <h3 className="text-xs font-semibold text-foreground-500">{t('enrichment.received.title')}</h3>
      <ul className="flex flex-col gap-0.5 text-sm">
        {live.map((field) => (
          <li key={field} className="flex flex-wrap items-center gap-2">
            <span>{field === 'photoUrl' ? t('enrichment.received.photo') : t(`inventory.fields.${field}`)}</span>
            <SourceMention source={fieldSources![field] as EnrichmentFieldSource} t={t} />
          </li>
        ))}
      </ul>
      <p className="text-xs text-foreground-500">{t('enrichment.received.hint')}</p>
    </section>
  );
}
