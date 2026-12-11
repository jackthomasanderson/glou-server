'use client';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Chip } from '@heroui/react';
import { VIVINO_TASTE_AXES, vivinoTasteStep, type EnrichmentFieldSource, type VivinoTaste } from '@shared/enrichment';
import { formatDate, formatNumber } from '@/lib/format';
import { SourceMention } from '@/components/inventory/FieldSourceBadge';

// FEAT-121 (ux-ui.md §10.16.4): « Sur Vivino » and « Goût selon Vivino » on
// the sheet, read only (members and guests alike), apart from the member's
// own data and never part of the cellar's value.

export interface SourceReadings {
  vivinoRating?: number | null;
  vivinoRatingCount?: number | null;
  vivinoRatingReadAt?: string | null;
  seenPrice?: number | null;
  seenPriceCurrency?: string | null;
  seenPriceReadAt?: string | null;
  vivinoTaste?: VivinoTaste | null;
  vivinoTasteReadAt?: string | null;
  fieldSources?: Partial<Record<string, unknown>> | null;
  category?: string;
}

const originOf = (readings: SourceReadings, key: string): EnrichmentFieldSource | null => {
  const source = readings.fieldSources?.[key];
  return source && typeof source === 'object' && (source as EnrichmentFieldSource).source === 'enrichment'
    ? (source as EnrichmentFieldSource) : null;
};

/** `guest`: the guest has no cellar of their own, the value is « la cave » (#1138). */
export function SourceReadingsBlocks({ readings, guest = false }: { readings: SourceReadings; guest?: boolean }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  // « Note … lue le », but « Prix vu … lu le » and « Goût … lu le » (French agreement).
  const readOn = (iso: string | null | undefined, context?: 'masculine') => (iso ? t('enrichment.readOn', { date: formatDate(iso, lang, { day: 'numeric', month: 'long', year: 'numeric' }), context }) : '');
  const hasRating = readings.vivinoRating != null;
  const hasPrice = readings.seenPrice != null && readings.seenPriceCurrency;
  const taste = readings.vivinoTaste;
  const hasStructure = taste && Object.keys(taste.structure).length > 0;
  if (!hasRating && !hasPrice && !taste) return null;

  const ratingOrigin = originOf(readings, 'vivinoRating');
  const priceOrigin = originOf(readings, 'seenPrice');
  const tasteOrigin = originOf(readings, 'vivinoTaste');
  const priceText = hasPrice ? (() => {
    try { return new Intl.NumberFormat(lang, { style: 'currency', currency: readings.seenPriceCurrency! }).format(readings.seenPrice!); } catch { return `${formatNumber(readings.seenPrice!, lang)} ${readings.seenPriceCurrency}`; }
  })() : '';

  return (
    <>
      {(hasRating || hasPrice) && (
        <section aria-label={t('enrichment.onVivino.title')} className="rounded-medium bg-content2 p-3" data-testid="on-vivino">
          <h3 className="text-sm font-semibold">{t('enrichment.onVivino.title')}</h3>
          <dl className="mt-1 flex flex-col gap-1 text-sm">
            {hasRating && (
              <div>
                <dt className="inline font-semibold">{t('enrichment.review.rating')} </dt>
                <dd className="inline">
                  {t('enrichment.value.rating', { rating: formatNumber(readings.vivinoRating!, lang, { maximumFractionDigits: 1 }), count: readings.vivinoRatingCount ?? 0, formattedCount: formatNumber(readings.vivinoRatingCount ?? 0, lang) })}
                  {' · '}{readOn(readings.vivinoRatingReadAt)}
                </dd>
              </div>
            )}
            {hasPrice && (
              <div>
                <dt className="inline font-semibold">{priceOrigin?.provider === 'link' ? t('enrichment.review.seenPrice') : t('enrichment.review.seenPriceVivino')} </dt>
                <dd className="inline">{priceText}{' · '}{readOn(readings.seenPriceReadAt, 'masculine')}</dd>
              </div>
            )}
          </dl>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-foreground-500">
            {(ratingOrigin ?? priceOrigin) && <SourceMention source={(ratingOrigin ?? priceOrigin)!} t={t} />}
            {t(guest ? 'enrichment.onVivino.notCountedGuest' : 'enrichment.onVivino.notCounted')}
          </p>
        </section>
      )}
      {taste && (hasStructure || taste.flavorGroups.length > 0) && (
        <section aria-label={t('enrichment.tasteBlock.title')} className="rounded-medium bg-content2 p-3" data-testid="vivino-taste">
          <h3 className="text-sm font-semibold">{t('enrichment.tasteBlock.title')}</h3>
          <ul className="mt-1 flex flex-col gap-2 text-sm">
            {VIVINO_TASTE_AXES.filter((axis) => taste.structure[axis] != null && (axis !== 'fizziness' || readings.category === 'sparkling')).map((axis) => {
              const value = taste.structure[axis]!;
              const step = vivinoTasteStep(value);
              const [low, high] = [t(`enrichment.taste.${axis}.low`), t(`enrichment.taste.${axis}.high`)];
              const word = step === 'balanced' ? t('enrichment.taste.balanced')
                : t(`enrichment.taste.step.${step.startsWith('very') ? 'very' : 'rather'}`, { pole: step.endsWith('Low') || step === 'low' ? low : high });
              return (
                <li key={axis}>
                  <span>{t(`enrichment.taste.${axis}.name`)} : {word}</span>
                  <span className="sr-only">{t('enrichment.taste.between', { low, high })}</span>
                  <div aria-hidden="true" className="mt-1">
                    <div className="flex justify-between text-xs text-foreground-500"><span>{low}</span><span>{high}</span></div>
                    <div className="relative h-1 rounded-full bg-default-300">
                      <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" style={{ left: `${Math.min(1, Math.max(0, value)) * 100}%` }} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {taste.flavorGroups.length > 0 && (
            <div className="mt-2">
              <h4 className="text-xs font-semibold">{t('enrichment.tasteBlock.aromas')}</h4>
              <ul className="mt-1 flex flex-wrap gap-1">
                {taste.flavorGroups.map((group) => (
                  <li key={group}><Chip size="sm" variant="flat" color="default">{t(`enrichment.flavor.${group}`)}</Chip></li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-foreground-500">
            {tasteOrigin && <SourceMention source={tasteOrigin} t={t} />}
            {readOn(readings.vivinoTasteReadAt, 'masculine')}
          </p>
        </section>
      )}
    </>
  );
}
