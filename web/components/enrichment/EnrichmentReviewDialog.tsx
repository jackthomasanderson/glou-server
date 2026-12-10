'use client';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Checkbox, ModalBody, ModalContent, ModalFooter, ModalHeader } from '@heroui/react';
import { ExternalLink, ImageOff } from 'lucide-react';
import type { VivinoFlavorGroup } from '@shared/enrichment';
import { ResponsiveModal } from '@/components/ui/ResponsiveModal';
import { formatDate, formatNumber } from '@/lib/format';
import { photoPreviewUrl, type Proposal } from '@/lib/enrichment/client';
import {
  READING_ROWS, applyReview, reviewRows, startsChecked, tasteSteps,
  type ReviewApplied, type ReviewCurrent, type ReviewRow, type ReviewRowId,
} from '@/lib/enrichment/review';

// FEAT-121 (ux-ui.md §10.16.1): the review screen. A source proposes; the
// member checks, field by field; « Appliquer » writes the rows checked only.

interface Props {
  /** The proposal to review; null keeps the screen closed. */
  proposal: Proposal | null;
  /** What the sheet (or the form) holds now. */
  current: ReviewCurrent;
  /** The wine's name, for the title. */
  wineName: string;
  onClose: () => void;
  /** Writes the rows checked; `photoFailed` tells the photo could not be stored (the rest was applied). */
  onApply: (applied: ReviewApplied, photo: { path?: string; failed?: 'failed' | 'tooLarge' }) => void | Promise<void>;
  /** Stores the photo of the proposal with Glou's photos: its path. */
  storePhoto: (source: Proposal['source'], url: string) => Promise<string>;
}

export function EnrichmentReviewDialog(props: Props) {
  // A new proposal starts afresh: the boxes, the photo preview and the busy state belong to one proposal.
  return props.proposal ? <ReviewScreen key={`${props.proposal.source}|${props.proposal.sourceUrl}|${props.proposal.readAt}`} {...props} proposal={props.proposal} /> : null;
}

function ReviewScreen({ proposal, current, wineName, onClose, onApply, storePhoto }: Props & { proposal: Proposal }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const flavorName = (group: VivinoFlavorGroup) => t(`enrichment.flavor.${group}`);
  const rows = useMemo(
    () => reviewRows(proposal, current, flavorName),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [proposal, current, lang],
  );
  const [checked, setChecked] = useState<Set<ReviewRowId>>(() => new Set(rows.filter(startsChecked).map((row) => row.id)));
  const [busy, setBusy] = useState(false);
  const [previewBroken, setPreviewBroken] = useState(false);

  const site = proposal.siteName;
  const isVivino = proposal.source === 'vivino';
  const toggle = (id: ReviewRowId, on: boolean) => setChecked((prev) => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  const apply = async () => {
    setBusy(true);
    const applied = applyReview(proposal, rows, checked);
    let photo: { path?: string; failed?: 'failed' | 'tooLarge' } = {};
    if (applied.photo) {
      try {
        photo = { path: await storePhoto(proposal.source, applied.photo.url) };
      } catch (error) {
        photo = { failed: (error as Error).message === 'ENRICHMENT_PHOTO_TOO_LARGE' ? 'tooLarge' : 'failed' };
      }
    }
    await onApply(applied, photo);
    setBusy(false);
  };

  const fieldRows = rows.filter((row) => !READING_ROWS.includes(row.id));
  const readingRows = rows.filter((row) => READING_ROWS.includes(row.id));
  const count = checked.size;

  const taste = (value: NonNullable<ReviewCurrent['vivinoTaste']> | NonNullable<Proposal['vivinoTaste']>) =>
    tasteSteps(value).map(({ axis, step }) => {
      const [low, high] = [t(`enrichment.taste.${axis}.low`), t(`enrichment.taste.${axis}.high`)];
      const word = step === 'balanced' ? t('enrichment.taste.balanced')
        : t(`enrichment.taste.step.${step.startsWith('very') ? 'very' : 'rather'}`, { pole: step.endsWith('Low') || step === 'low' ? low : high });
      return `${t(`enrichment.taste.${axis}.name`)} : ${word}`;
    }).join(' · ');

  const readOn = (iso: string) => formatDate(iso, lang, { day: 'numeric', month: 'short', year: 'numeric' });
  const rating = (r: { rating: number; ratingCount: number }) =>
    t('enrichment.value.rating', { rating: formatNumber(r.rating, lang, { maximumFractionDigits: 1 }), count: r.ratingCount, formattedCount: formatNumber(r.ratingCount, lang) });
  const price = (p: { amount: number; currency: string }) => {
    try { return new Intl.NumberFormat(lang, { style: 'currency', currency: p.currency }).format(p.amount); } catch { return `${formatNumber(p.amount, lang)} ${p.currency}`; }
  };
  const windowText = (from?: unknown, to?: unknown) => {
    if (from != null && to != null) return t('enrichment.value.window', { from, to });
    if (from != null) return t('enrichment.value.windowFrom', { from });
    if (to != null) return t('enrichment.value.windowTo', { to });
    return '';
  };
  const list = (values: unknown) => (Array.isArray(values) ? values.join(', ') : String(values ?? ''));
  const colorWord = (color: unknown) => t(`inventory.color.${String(color)}`, { defaultValue: String(color) });

  const proposedOf = (row: ReviewRow): string => {
    const f = proposal.fields;
    switch (row.id) {
      case 'name': return f.name ?? '';
      case 'producer': return f.producer ?? '';
      case 'vintage': return String(f.vintage);
      case 'color': return colorWord(f.color);
      case 'grapeVarieties': return list(f.grapeVarieties);
      case 'aromaticProfile': return row.text ?? '';
      case 'alcoholDegree': return t('percent', { value: formatNumber(f.alcoholDegree!, lang) });
      case 'window': return windowText(f.peakMaturityFrom, f.peakMaturityTo);
      case 'region': return f.region ?? '';
      case 'appellation': return f.appellation ?? '';
      case 'rating': return rating(proposal.vivinoRating!);
      case 'seenPrice': return price(proposal.seenPrice!);
      case 'taste': return taste(proposal.vivinoTaste!);
      default: return '';
    }
  };
  const currentOf = (row: ReviewRow): string | null => {
    const v = current.values;
    let text: string | null = null;
    switch (row.id) {
      case 'name': case 'producer': case 'region': case 'appellation': case 'aromaticProfile':
        text = row.filled ? String(v[row.id]) : null; break;
      case 'vintage': text = row.filled ? String(v.vintage) : null; break;
      case 'color': text = row.filled ? colorWord(v.color) : null; break;
      case 'grapeVarieties': text = row.filled ? list(v.grapeVarieties) : null; break;
      case 'alcoholDegree': text = row.filled ? t('percent', { value: formatNumber(Number(v.alcoholDegree), lang) }) : null; break;
      case 'window': text = row.filled ? windowText(v.peakMaturityFrom, v.peakMaturityTo) : null; break;
      case 'rating': text = current.vivinoRating ? `${rating(current.vivinoRating)} · ${t('enrichment.readOn', { date: readOn(current.vivinoRating.readAt) })}` : null; break;
      case 'seenPrice': text = current.seenPrice ? `${price(current.seenPrice)} · ${t('enrichment.readOn', { date: readOn(current.seenPrice.readAt), context: 'masculine' })}` : null; break;
      case 'taste': text = current.vivinoTaste ? `${taste(current.vivinoTaste)} · ${t('enrichment.readOn', { date: readOn(current.vivinoTaste.readAt), context: 'masculine' })}` : null; break;
      default: text = null;
    }
    return text;
  };
  const labelOf = (id: ReviewRowId): string => {
    if (id === 'window') return t('inventory.fields.peakMaturity');
    if (id === 'photo') return t('enrichment.review.photo');
    if (id === 'rating') return t('enrichment.review.rating');
    if (id === 'seenPrice') return isVivino ? t('enrichment.review.seenPriceVivino') : t('enrichment.review.seenPrice');
    if (id === 'taste') return t('enrichment.review.taste');
    return t(`inventory.fields.${id}`);
  };

  const renderRow = (row: ReviewRow) => {
    const label = labelOf(row.id);
    const on = checked.has(row.id);
    const effect = row.filled ? t('enrichment.review.replace') : t('enrichment.review.add');
    const proposed = proposedOf(row);
    const now = currentOf(row);
    const accessibleName = row.id === 'photo'
      ? t('enrichment.review.usePhoto')
      : row.filled && now
        ? t('enrichment.review.boxReplace', { field: label, from: now, to: proposed, site })
        : t('enrichment.review.boxAdd', { field: label, to: proposed, site });
    return (
      <li
        key={row.id}
        data-testid={`review-row-${row.id}`}
        className={`grid gap-1 rounded-medium border border-divider p-3 sm:grid-cols-[10rem_1fr_1fr_11rem] sm:items-start sm:gap-3 ${on ? 'bg-primary-50 dark:bg-primary-900/20' : ''}`}
      >
        <span className="font-semibold">{label}</span>
        <div>
          <span className="text-xs text-foreground-500 sm:hidden">{t('enrichment.review.currentShort')} </span>
          {row.id === 'photo' ? (
            <span className="text-foreground-500">{row.filled ? t('enrichment.review.photoKept') : t('enrichment.review.noPhoto')}</span>
          ) : now ?? <span className="text-foreground-500">{t('enrichment.review.notSet')}</span>}
        </div>
        <div>
          <span className="text-xs text-foreground-500 sm:hidden">{t('enrichment.review.proposedShort')} </span>
          {row.id === 'photo' ? (
            previewBroken ? (
              <span className="flex h-24 w-24 items-center justify-center gap-1 rounded-medium bg-content2 p-1 text-center text-xs text-foreground-500">
                <ImageOff size={14} aria-hidden="true" />{t('enrichment.review.previewUnavailable')}
              </span>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={photoPreviewUrl(proposal.source, proposal.photo!.url)}
                loading="lazy"
                decoding="async"
                alt={t('enrichment.review.photoAlt', { site, name: wineName })}
                className="h-24 w-24 rounded-medium object-cover"
                onError={() => setPreviewBroken(true)}
              />
            )
          ) : <span className="break-words">{proposed}</span>}
          <div className="text-xs text-foreground-500">{t('enrichment.mention.text', { site })}</div>
          {row.id === 'photo' && <div className="text-xs text-foreground-500">{t('enrichment.review.photoStored')}</div>}
        </div>
        <Checkbox
          isSelected={on}
          onValueChange={(value) => toggle(row.id, value)}
          aria-label={accessibleName}
          classNames={{ base: 'min-h-11 max-w-full', label: 'text-sm' }}
        >
          {row.id === 'photo' ? t('enrichment.review.usePhoto') : effect}
        </Checkbox>
      </li>
    );
  };

  return (
    <ResponsiveModal isOpen onClose={onClose} size="4xl" placement="top" scrollBehavior="inside" isDismissable={!busy}>
      <ModalContent>
        <ModalHeader className="flex flex-col gap-1">
          <h2 tabIndex={-1} autoFocus className="text-lg font-semibold outline-none">{t('enrichment.review.title', { site })}</h2>
          <span className="text-sm font-normal text-foreground-500">{wineName}</span>
        </ModalHeader>
        <ModalBody>
          <p className="flex flex-wrap items-center gap-2 text-sm">
            {t('enrichment.review.proposals', { site })}
            <a
              href={proposal.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 underline"
              aria-label={t('enrichment.review.seePageLabel', { site })}
            >
              {t('enrichment.review.seePage')}<ExternalLink size={14} aria-hidden="true" />
            </a>
          </p>
          <div className="hidden gap-3 px-3 text-xs font-semibold text-foreground-500 sm:grid sm:grid-cols-[10rem_1fr_1fr_11rem]" aria-hidden="true">
            <span>{t('enrichment.review.columns.field')}</span>
            <span>{t('enrichment.review.columns.current')}</span>
            <span>{t('enrichment.review.columns.proposed')}</span>
            <span>{t('enrichment.review.columns.box')}</span>
          </div>
          <ul className="flex flex-col gap-2" aria-label={t('enrichment.review.title', { site })}>{fieldRows.map(renderRow)}</ul>
          {readingRows.length > 0 && (
            <section className="mt-2 flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t('enrichment.review.apart')}</h3>
              <p className="text-xs text-foreground-500">{t('enrichment.review.apartHint')}</p>
              <ul className="flex flex-col gap-2">{readingRows.map(renderRow)}</ul>
            </section>
          )}
        </ModalBody>
        <ModalFooter className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <p aria-live="polite" data-testid="review-count">{t('enrichment.review.count', { count, total: rows.length })}</p>
            {count === 0 && <p className="text-xs text-foreground-500">{t('enrichment.review.needOne')}</p>}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="light" onPress={onClose} isDisabled={busy} className="min-h-11">{t('actions.cancel')}</Button>
            <Button color="primary" onPress={apply} isDisabled={count === 0 || busy} isLoading={busy} className="min-h-11">
              {t('enrichment.review.apply', { count })}
            </Button>
          </div>
        </ModalFooter>
      </ModalContent>
    </ResponsiveModal>
  );
}
