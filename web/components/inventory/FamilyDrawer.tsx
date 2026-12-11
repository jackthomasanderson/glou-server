'use client';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Drawer, DrawerContent, Spinner, Tooltip } from '@heroui/react';
import { ACCESSIBLE_POPOVER } from '@/components/ui/accessiblePopover';
import {
  X, Pencil, Flame, Thermometer, Droplets, Wine, BookMarked, Leaf, QrCode,
  TrendingUp, Bell, BellOff, Star, Grape, LayoutGrid,
} from 'lucide-react';
import { isIntactItem, unitKind } from '@shared/units';
import { useCellars, useRemoveSlot } from '@/hooks/useCellars';
import { notifyError } from '@/lib/toast';
import { useProductDetail, useProductMovements, useUpdateProduct } from '@/hooks/useProducts';
import { EnrichmentSection } from '@/components/enrichment/EnrichmentSection';
import { SourceReadingsBlocks } from '@/components/enrichment/SourceReadingsBlocks';
import type { ReviewApplied, ReviewCurrent } from '@/lib/enrichment/review';
import { qk } from '@/lib/queryKeys';
import { useQueryClient } from '@tanstack/react-query';
import { useUpdateInventoryItem } from '@/hooks/useInventory';
import { useToggleAlertPause } from '@/hooks/useAlerts';
import { useHasMounted } from '@/hooks/useHasMounted';
import { CurveGlyph } from '@/components/ui/CurveGlyph';
import { CollectionPickerInline } from '@/components/collections/CollectionPickerInline';
import { TastingForm } from '@/components/tastings/TastingForm';
import { guestSignature } from '@/lib/shares/guestSignature';
import { drunkCopyOf, isTastedElsewhere, type DrunkCopy } from '@/lib/tastings/onWine';
import type { MoveDone } from '@/hooks/useStockMove';
import { sentCopyOf } from '@/lib/offline/syncEngine';
import { ErrorState } from '@/components/ui/ErrorState';
import { DEFAULT_CURVE_SHAPE, curveShapeDescriptionKey, curveShapeLabelKey } from '@/lib/maturity-references/curve';
import { getCategoryPlaceholderGradient } from '@/lib/analytics/categoryColors';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { describeStock, keepNumbersWhole, wineName } from '@/lib/products/stock';
import { toastClearanceRef } from '@/lib/toastClearance';
import { familyLines, formatPurchaseDay, hasOwnLevel, tastingBottleLabel, type LineContext } from '@/lib/products/lines';
import type { InventoryCategory } from '@/lib/inventory/types';
import type { ProductDetailView, ProductItem } from '@/lib/products/types';
import { QrCodeModal } from './QrCodeModal';
import { PHONE_ICON_END, PHONE_ICON_START, PHONE_TARGET } from '@/components/ui/touchTarget';
import { formatHistoryValue, historyFieldLabel } from '@/lib/inventory/history-format';
import { FieldSourceBadge } from './FieldSourceBadge';
import { FamilyStockLines } from './FamilyStockLines';
import { useSyncQueue } from '@/hooks/useOfflineSync';
import { isProvisional } from '@/lib/offline/optimistic';
import { FamilyHistory } from './FamilyHistory';
import { FamilyMovements } from './FamilyMovements';
import { StockLineMenu } from './StockLineMenu';
import { StockMoveActions } from './StockMoveActions';
import { usePutBackOpened } from './PutBackOpened';
import { ReviewLineActions } from './ReviewLineActions';
import { historyNounOf } from '@/lib/products/stockActions';
import { OfflineBlockedButton, useOfflineBlocked } from '@/components/offline/OfflineBlockedButton';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { computedMaturityStep, TASTING_MATURITY_STEP } from '@shared/maturity';
import { MaturityStepChip } from './MaturityStep';
import { useExpertMode } from '@/hooks/useExpertMode';


function InfoCard({ icon, label, value, valueClassName }: {
  icon: React.ReactElement;
  label: string;
  value: React.ReactNode;
  valueClassName?: string;
}) {
  return (
    <div className="p-3 border border-divider rounded-xl flex flex-col gap-1">
      <div className="flex items-center gap-1">
        {React.cloneElement(icon as React.ReactElement<{ size?: number; className?: string }>, { size: 13, className: 'text-foreground-500 shrink-0' })}
        <span className="text-xs font-bold uppercase tracking-widest text-foreground-500">{label}</span>
      </div>
      <span className={`text-sm font-bold leading-tight ${valueClassName ?? ''}`}>{value}</span>
    </div>
  );
}

/**
 * §10.3 block 4: the rest of the wine's description and technical sheet,
 * shown when filled (a value of the wine, true of all its bottles).
 */
const SHEET_FIELDS = [
  'region', 'appellation', 'classification', 'color', 'alcoholDegree', 'needsAeration',
  'sparklingType', 'sugarLevel', 'baseYear', 'disgorgingDate',
  'spiritType', 'edition', 'declaredAge', 'caskType', 'caskNumber', 'caskProof', 'isSingleCask',
  'aromaticProfile', 'additions',
  'leafOrigin', 'factoryCode', 'manufactureYear', 'humidificationSystem',
  'lotNumber', 'batchDate',
] as const satisfies readonly (keyof ProductDetailView)[];

/** Values of a list (colour, sparkling type, sugar) read in words. */
const LISTED_VALUES: Partial<Record<(typeof SHEET_FIELDS)[number], string>> = {
  color: 'inventory.color', sparklingType: 'inventory.sparklingTypes', sugarLevel: 'inventory.sugarLevels',
};

/** Average of the rated tastings, null when none is rated. */
function averageRating(tastings: ProductDetailView['tastings']): number | null {
  const ratings = tastings.map((tasting) => tasting.rating).filter((rating): rating is number => rating != null);
  return ratings.length > 0 ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : null;
}

/**
 * FEAT-93: the cell of the cellar plan the drawer was opened from — the
 * line it holds a bottle of, the slot, and how the cell is named ("Case
 * C2·R3").
 */
export interface SlotContext {
  itemId: string;
  slotId: string;
  label: string;
  /**
   * Where the cell is: a bottle put back in it by "Annuler" holds it again
   * under a new slot — the cell is still the one touched.
   */
  at?: { cellarId: string; column: number; row: number };
}

const SectionTitle = ({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) => (
  <div className="flex items-center gap-1.5 mb-2">
    {icon}
    <h3 className="text-xs font-bold uppercase tracking-widest text-foreground-500">{children}</h3>
  </div>
);

export interface FamilyDrawerProps {
  /** The wine (family) shown; null keeps the drawer closed. */
  productId: string | null;
  onClose: () => void;
  /** "Modifier": the wine's description, for all its bottles. */
  onEdit?: (product: ProductDetailView) => void;
  /**
   * Anchors for the actions of the next lots: the menu of a line (by
   * default {@link StockLineMenu}: "Déplacer", "Corriger le nombre"…) and the
   * footer's other actions ("Ajouter des bouteilles"), after the drawer's
   * own "J'en ouvre une" / "J'en bois une" / "J'en fume un".
   */
  lineActions?: (item: ProductItem, product: ProductDetailView) => React.ReactNode;
  primaryAction?: (product: ProductDetailView) => React.ReactNode;
  /**
   * The cellars being looked at (the list filtered on cellars, a cellar's
   * page): "Quelles bouteilles ?" preselects their line (FEAT-104 c3).
   */
  viewedCellarIds?: readonly string[];
  /** FEAT-93: opened from a cell of the cellar plan: its line is led to, and the cell named. */
  slotContext?: SlotContext | null;
}

/**
 * The drawer of a wine (ux-ui.md §10.3, #471): its stock line by line, the
 * bottles already drunk or gone, its shared description, its tastings and
 * its history. Opens for any wine, one known without any bottle included.
 * The state of a group of bottles is never set from here: only the level
 * of a bottle already opened (a single copy, nothing detached).
 */
/** What the sheet holds now, as the review of a source shows it (« valeur actuelle »). */
function enrichmentCurrent(p: ProductDetailView, expert: boolean): ReviewCurrent {
  return {
    category: p.category,
    expert,
    values: {
      name: p.name, producer: p.producer, vintage: p.vintage, color: p.color, grapeVarieties: p.grapeVarieties,
      aromaticProfile: p.aromaticProfile, alcoholDegree: p.alcoholDegree, peakMaturityFrom: p.peakMaturityFrom,
      peakMaturityTo: p.peakMaturityTo, region: p.region, appellation: p.appellation, photoUrl: p.photoUrl,
    },
    vivinoRating: p.vivinoRating != null ? { rating: p.vivinoRating, ratingCount: p.vivinoRatingCount ?? 0, readAt: p.vivinoRatingReadAt ?? '' } : null,
    seenPrice: p.seenPrice != null && p.seenPriceCurrency ? { amount: p.seenPrice, currency: p.seenPriceCurrency, readAt: p.seenPriceReadAt ?? '' } : null,
    vivinoTaste: p.vivinoTaste ? { ...p.vivinoTaste, readAt: p.vivinoTasteReadAt ?? '' } : null,
  };
}

export function FamilyDrawer({ productId, onClose, onEdit, lineActions, primaryAction, viewedCellarIds, slotContext }: FamilyDrawerProps) {
  const { t, i18n } = useTranslation();
  const isExpert = useExpertMode();
  const lang = i18n.language;
  const hasMounted = useHasMounted();
  const { data: product, isLoading, isError, error: queryError, refetch, isRefetching } = useProductDetail(productId);
  // #848 (FEAT-110): its movement journal, shown above the field history.
  const movements = useProductMovements(productId);
  const { data: cellars } = useCellars();
  const updateItem = useUpdateInventoryItem();
  const updateProduct = useUpdateProduct();
  // FEAT-121: the rows checked in the review of a source, written once to the sheet (a photo first stored with Glou's).
  const applyEnrichment = async (p: ProductDetailView, applied: ReviewApplied, photo: { path?: string }) => {
    await updateProduct.mutateAsync({
      id: p.id,
      category: p.category,
      expectedUpdatedAt: p.updatedAt,
      patch: {
        ...applied.values,
        ...(photo.path ? { photoUrl: photo.path } : {}),
        fieldSources: { ...applied.fieldSources, ...(photo.path ? { photoUrl: applied.origin } : {}) },
        ...applied.readings,
      },
    });
  };
  const queryClient = useQueryClient();
  const togglePause = useToggleAlertPause();
  const [tastingOpen, setTastingOpen] = useState(false);
  // #1036: the last move made from this drawer, kept until undone.
  const [lastMove, setLastMove] = useState<MoveDone | null>(null);
  // The copy the tasting being noted is of, read when the form opens: the
  // queue sending it meanwhile does not start the form again.
  const [tastingDrunk, setTastingDrunk] = useState<DrunkCopy | undefined>(undefined);
  const [qrOpen, setQrOpen] = useState(false);
  // The line led to: "Finir l'entamée" (FEAT-105 c2), or the line of the cell touched (FEAT-93).
  // The nonce only grows, so leading to the same line again focuses it again.
  const [lead, setLead] = useState<{ id: string | null; nonce: number }>({ id: null, nonce: 0 });
  const focusLine = useMemo(() => (lead.id ? { id: lead.id, nonce: lead.nonce } : null), [lead]);
  const finishOpened = useCallback((item: ProductItem) => {
    setLead((previous) => ({ id: item.id, nonce: previous.nonce + 1 }));
  }, []);
  // Each opening starts afresh (adjusted during render): the line of the cell
  // touched, or no line led to — never the one of a previous opening.
  const opening = productId ? `${productId}|${slotContext?.slotId ?? ''}` : null;
  const [prevOpening, setPrevOpening] = useState<string | null>(null);
  const [removedNotice, setRemovedNotice] = useState('');
  if (opening !== prevOpening) {
    setPrevOpening(opening);
    setRemovedNotice('');
    setLastMove(null);
    setLead((previous) => ({ id: opening && slotContext ? slotContext.itemId : null, nonce: previous.nonce + 1 }));
  }
  // The cell, while it still holds a bottle (not once taken out or drunk): of
  // the line touched, or of the bottle opened from it, which took the cell along.
  // The same cell under a new slot counts too (a bottle drunk from it, then put back by "Annuler").
  const isTouched = (item: ProductItem, slot: ProductItem['slots'][number]) => slotContext != null && (slot.id === slotContext.slotId
    || (slotContext.at != null && item.cellarId === slotContext.at.cellarId
      && slot.column === slotContext.at.column && slot.row === slotContext.at.row));
  const slotLine = slotContext
    ? product?.items.find((item) => item.slots.some((slot) => isTouched(item, slot)))
    : undefined;
  const heldSlot = slotLine?.slots.find((slot) => isTouched(slotLine, slot));
  const cell = slotContext && heldSlot ? { ...slotContext, slotId: heldSlot.id } : null;
  // FEAT-108 (plan §4): the gestures of the plan wait for the network.
  const offline = useOfflineBlocked();
  const removeSlot = useRemoveSlot();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const removeFromCell = async (slotId: string) => {
    try {
      await removeSlot.mutateAsync({ slotId });
      // The button goes with the banner: focus stays in the drawer, and the removal is said.
      titleRef.current?.focus();
      const context = slotLine && product && unitKind(product.category) === 'cigar'
        ? (slotLine.cigarsPerBox != null || slotLine.isOpened ? 'box' : 'cigar')
        : undefined;
      setRemovedNotice(t('cellars.grid.removedFromSlot', { context }));
    } catch (error) {
      notifyError(error instanceof Error && error.message === 'SLOT_NOT_FOUND' ? 'cellars.grid.slotNotFound' : 'status.error', undefined, error);
    }
  };

  const cellarName = useCallback((id: string) => cellars?.find((cellar) => cellar.id === id)?.name, [cellars]);
  const hasPlan = useCallback((id: string) => {
    const cellar = cellars?.find((candidate) => candidate.id === id);
    return !!(cellar?.columns && cellar?.rows);
  }, [cellars]);
  const kind = unitKind(product?.category ?? 'wine');
  const name = product ? wineName(product) : undefined;
  const ctx: LineContext = useMemo(() => ({
    kind,
    t,
    cellarName,
    formatPrice: (value) => formatCurrency(value, lang),
    formatDay: (day) => formatPurchaseDay(day, lang),
    formatDate: (iso) => formatDate(iso, lang, { day: 'numeric', month: 'short', year: 'numeric' }),
    wineName: name,
    hasPlan,
  }), [kind, t, cellarName, lang, name, hasPlan]);
  const lines = useMemo(() => familyLines(product?.items ?? [], cellarName), [product?.items, cellarName]);
  // FEAT-108: the lines with a change waiting for the network ("en attente").
  const syncQueue = useSyncQueue();
  const pendingIds = useMemo(() => new Set(syncQueue.map((m) => m.itemId)), [syncQueue]);
  const { putBack: putBackOpened, dialog: putBackDialog } = usePutBackOpened(ctx);

  // One opened bottle: its own level, no copy detached. Put back full, it
  // rejoins its group (K): the answer is then that group.
  // The version sent is read from the cache when the level is sent: a level
  // chosen while the previous one was saving goes after it, from its answer.
  const handleLevel = useCallback(async (item: ProductItem, level: number) => {
    const current = queryClient.getQueryData<ProductDetailView>(qk.products.detail(item.productId))
      ?.items.find((unit) => unit.id === item.id) ?? item;
    // Never a level on a line of more than one bottle: it would open one more.
    if (!hasOwnLevel(current)) throw new Error('NOT_ONE_BOTTLE');
    // "Pleine": put back with the others, asking about a tasting noted on it (§10.4.6).
    if (level >= 100) {
      if (!(await putBackOpened(current))) throw new Error('NOT_PUT_BACK');
      return;
    }
    await updateItem.mutateAsync({
      id: item.id,
      patch: { fillLevel: level },
      expectedUpdatedAt: current.updatedAt as string,
    });
  }, [updateItem, queryClient, putBackOpened]);

  const isOpen = productId !== null;
  // A copy in stock, for the alert pause (it acts on the wine, through any of its bottles).
  const unitInStock = lines.inCellar[0];
  // A tasting is preset on the opened bottle, the one being drunk; else on the
  // only line in the cellar (no question when the answer is obvious, §10.4).
  // Several lines and none opened: the member picks the bottle — never a full
  // one chosen for them, which a "Bue" answer would then detach.
  // A copy still waiting for the network (FEAT-108) has no id on the server yet.
  // Opened from a cell of the plan: the cell says which bottle (decision 77, recette n°5 7.1).
  // #1036: right after "J'en bois une" ("J'en fume un"), the copy just taken — even the last one.
  const drunkNow = lastMove && lastMove.move !== 'open' ? drunkCopyOf(product?.items ?? [], lastMove, { id: sentCopyOf(lastMove.copyId) }) : undefined;
  const drunk = drunkNow && lastMove ? { ...drunkNow, taken: lastMove } : undefined;
  const tastingLines = lines.inCellar.filter((item) => !isProvisional(item));
  const tastingPreset = (cell ? tastingLines.find((item) => item.id === slotLine?.id) : undefined)
    ?? tastingLines.find((item) => !isIntactItem(item))
    ?? (tastingLines.length === 1 ? tastingLines[0] : undefined);

  const renderBody = (p: ProductDetailView) => {
    const stock = describeStock(p, t);
    const isCigar = p.category === 'cigar';
    // FEAT-95 c3: a cigar's sheet says its cigars before its boxes ("89 cigares · 3 boîtes fermées…").
    const cigarCount = isCigar && !stock.gone && stock.parts.length > 0 ? [t('familyList.stock.spoken.cigars', { count: stock.units })] : [];
    const stockText = stock.parts.length > 0 ? [...cigarCount, ...stock.parts].join(' · ') : stock.spoken;
    const isWineOrSparkling = p.category === 'wine' || p.category === 'sparkling';
    const drinkingWindow = p.peakMaturityFrom && p.peakMaturityTo
      ? `${p.peakMaturityFrom} – ${p.peakMaturityTo}`
      : p.peakMaturityFrom ? `≥ ${p.peakMaturityFrom}` : p.peakMaturityTo ? `≤ ${p.peakMaturityTo}` : null;
    // #1135: a window received from a source says so, as every field received does (ux-ui §10.16.4).
    const windowSourceOf = p.fieldSources?.peakMaturityFrom ?? p.fieldSources?.peakMaturityTo;
    const windowSource = drinkingWindow && windowSourceOf ? <FieldSourceBadge source={windowSourceOf} t={t} /> : null;
    // FEAT-119 (ux-ui.md §10.14): the computed step, from the dates then the
    // curve, written with its source; a tasting's felt step stays beside it.
    const computedStep = isWineOrSparkling ? computedMaturityStep(p.alertStatus, p.readiness) : null;
    const curveShape = p.curveShape ?? DEFAULT_CURVE_SHAPE;
    // #1081: a curve filled in from a maturity reference keeps that provenance until touched by hand.
    const curveSource = !p.curveShape ? t('maturity.curveSource.default')
      : p.fieldSources?.curveShape === 'maturity_reference' ? t('maturity.curveSource.reference')
        : t('maturity.curveSource.manual');
    const filledSheet = SHEET_FIELDS.filter((field) => p[field] != null && p[field] !== '');
    // Recette #471: a wine described by nothing shows no empty "Description du vin".
    const hasDescription = Boolean(drinkingWindow || p.grapeVarieties.length > 0 || p.serviceTemp
      || (isCigar && (p.recommendedHumidity != null || p.format)) || filledSheet.length > 0 || p.notes);

    return (
      <div className="flex flex-col gap-6 px-5 py-5">
        {/* 1. Photo, stock and value */}
        <div>
          <div
            className="relative h-40 rounded-xl overflow-hidden mb-3 flex items-center justify-center border border-divider"
            style={p.photoUrl ? undefined : { background: getCategoryPlaceholderGradient(p.category) }}
          >
            {p.photoUrl
              ? <img loading="lazy" decoding="async" src={p.photoUrl} alt={p.name} className="max-h-full max-w-full object-contain" />
              : <CategoryIcon category={p.category} size={64} className="opacity-20 text-white" />}
          </div>
          {typeof p.fieldSources?.photoUrl === 'object' && p.photoUrl && (
            <p className="-mt-1 mb-2" data-testid="photo-caption"><FieldSourceBadge source={p.fieldSources.photoUrl} t={t} /></p>
          )}
          <p className="text-sm font-semibold" data-testid="family-drawer-stock" aria-label={[wineName(p), stock.spoken].join(', ')}>
            {keepNumbersWhole(stockText)}
            {stock.value > 0 && <span className="text-foreground-500 font-normal"> · {t('familyDrawer.value', { value: formatCurrency(stock.value, lang) })}</span>}
          </p>
        </div>

        {/* 2-3. Bottles in the cellar, then those already drunk or gone */}
        <FamilyStockLines
          lines={lines}
          ctx={ctx}
          onLevelCommit={handleLevel}
          lineActions={(item) => (lineActions
            ? lineActions(item, p)
            : <StockLineMenu item={item} ctx={ctx} product={p} onFinishOpened={finishOpened} onDone={setLastMove} />)}
          reviewActions={(item) => <ReviewLineActions item={item} ctx={ctx} />}
          focus={focusLine}
          pendingIds={pendingIds}
        />

        {/* 4. The wine's description, shared by all its bottles */}
        <section>
          {hasDescription && (<>
          <SectionTitle>{t(isCigar ? 'familyDrawer.description.titleCigar' : 'familyDrawer.description.title')}</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            {drinkingWindow && (
              <InfoCard
                icon={<Flame />}
                label={isCigar ? t('inventory.detail.agingEstimate') : t('inventory.fields.peakMaturity')}
                value={computedStep ? (
                  <span className="flex flex-col items-start gap-1">
                    <span className="text-warning-700 dark:text-warning">{drinkingWindow}</span>
                    <MaturityStepChip step={computedStep} source="dates" t={t} />
                    {windowSource}
                  </span>
                ) : windowSource ? (
                  <span className="flex flex-col items-start gap-1">{drinkingWindow}{windowSource}</span>
                ) : drinkingWindow}
                valueClassName={computedStep ? undefined : 'text-warning-700 dark:text-warning'}
              />
            )}
            {isWineOrSparkling && drinkingWindow && (
              <InfoCard
                icon={<TrendingUp />}
                label={t('inventory.fields.curveShape')}
                value={
                  <span className="flex flex-col gap-1">
                    <span className="flex items-center gap-1.5">
                      <CurveGlyph shape={curveShape} width={32} className="text-primary shrink-0" />
                      {t(curveShapeLabelKey(curveShape))}
                      {p.readiness != null && <span className="text-primary">· {t('percent', { value: p.readiness })}</span>}
                    </span>
                    <span className="text-xs font-normal text-foreground-500">
                      {t(curveShapeDescriptionKey(curveShape))} — {curveSource}
                    </span>
                  </span>
                }
              />
            )}
            {p.grapeVarieties.length > 0 && (
              <InfoCard
                icon={<Grape />}
                label={t('inventory.fields.grapeVarieties')}
                value={p.fieldSources?.grapeVarieties ? (
                  <span className="flex flex-col items-start gap-1">
                    {p.grapeVarieties.join(', ')}
                    <FieldSourceBadge source={p.fieldSources.grapeVarieties} t={t} />
                  </span>
                ) : p.grapeVarieties.join(', ')}
              />
            )}
            {p.serviceTemp && (
              <InfoCard
                icon={<Thermometer />}
                label={isCigar ? t('inventory.fields.storageTemp') : t('inventory.fields.serviceTemp')}
                value={p.serviceTemp}
              />
            )}
            {isCigar && p.recommendedHumidity != null && (
              <InfoCard
                icon={<Droplets />}
                label={t('inventory.fields.recommendedHumidity')}
                value={t('inventory.detail.humidityValue', { value: p.recommendedHumidity })}
              />
            )}
            {isCigar && p.format && <InfoCard icon={<Leaf />} label={t('inventory.fields.format')} value={p.format} />}
          </div>

          {filledSheet.length > 0 && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 mt-3 text-sm" data-testid="family-sheet">
                {filledSheet.map((field) => (
                  <React.Fragment key={field}>
                    <dt className="text-foreground-500">{historyFieldLabel(field, t)}</dt>
                    <dd className="flex items-center gap-1.5 flex-wrap font-medium">
                      {LISTED_VALUES[field]
                        ? t(`${LISTED_VALUES[field]}.${String(p[field])}`)
                        : typeof p[field] === 'number'
                          ? formatNumber(p[field] as number, lang)
                          : formatHistoryValue(field, p[field], t, { lang })}
                      <FieldSourceBadge source={p.fieldSources?.[field]} t={t} />
                    </dd>
                  </React.Fragment>
                ))}
              </dl>
          )}

          {/* #506: the pause can be undone here, as the bell hides paused alerts. */}
          {drinkingWindow && unitInStock && (
            <div className="flex items-center justify-between gap-2 mt-3">
              <span className="text-xs text-foreground-500">{p.alertsPaused ? t('alerts.paused') : t('alerts.title')}</span>
              <Button
                size="sm"
                variant="bordered"
                color={p.alertsPaused ? 'primary' : 'default'}
                startContent={p.alertsPaused ? <Bell size={14} /> : <BellOff size={14} />}
                onPress={() => togglePause.mutate(unitInStock.id)}
                isLoading={togglePause.isPending}
                className={PHONE_TARGET}
              >
                {p.alertsPaused ? t('alerts.resumeAlert') : t('alerts.pauseAlert')}
              </Button>
            </div>
          )}

          {p.notes && (
            <div className="p-3 bg-default-50 rounded-xl mt-3 border border-divider">
              {/* A div: the source mark is a block (a <p> cannot hold it, #1042). */}
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-foreground-500 mb-1">
                {isCigar ? t('inventory.detail.tastingNotes') : t('inventory.detail.sommelierNotes')}
                <FieldSourceBadge source={p.fieldSources?.notes} t={t} />
              </div>
              <p className="text-sm text-foreground-500 italic leading-relaxed whitespace-pre-wrap">{p.notes}</p>
            </div>
          )}
          </>)}

          {/* FEAT-121: « Sur Vivino » and « Goût selon Vivino », read only, then the buttons that complete the sheet (members only). */}
          <div className={`flex flex-col gap-3 ${hasDescription ? 'mt-3' : ''}`}>
            <SourceReadingsBlocks readings={p} />
            {onEdit && (
              <EnrichmentSection
                mode="drawer"
                category={p.category}
                producer={p.producer}
                name={p.name}
                vintage={p.vintage}
                color={p.color}
                wineName={wineName(p)}
                current={enrichmentCurrent(p, isExpert)}
                onApply={(applied, photo) => applyEnrichment(p, applied, photo)}
              />
            )}
          </div>

          <div className={hasDescription ? 'mt-3' : undefined}>
            <SectionTitle icon={<BookMarked size={13} className="text-foreground-500" />}>{t('collections.title')}</SectionTitle>
            <CollectionPickerInline productId={p.id} currentCollections={p.collections} />
          </div>
        </section>

        {/* 5. Every tasting of the wine, with the bottle when known */}
        <section>
          <SectionTitle>{t('familyDrawer.tastings.title')}</SectionTitle>
          {/* FEAT-79, now over every tasting of the wine. */}
          {averageRating(p.tastings) != null && (
            <p className="flex items-center gap-1 text-xs text-foreground-500 mb-2">
              {t('tastings.stats.avgRating')}
              <Star size={12} className="text-warning" fill="currentColor" aria-hidden />
              <span className="font-bold text-foreground">{formatNumber(averageRating(p.tastings) as number, lang, { maximumFractionDigits: 1 })}</span>
            </p>
          )}
          {p.tastings.length === 0 ? (
            <p className="text-sm text-foreground-500">{t('familyDrawer.tastings.empty', { context: p.category })}</p>
          ) : (
            <ul className="flex flex-col gap-2" data-testid="family-tastings">
              {p.tastings.map((tasting) => {
                const bottle = tasting.itemId ? p.items.find((item) => item.id === tasting.itemId) : undefined;
                // "Garage · 20 € / bouteille · achat du 12 mars 2025": the bottle as it was
                // when tasted (#837), even moved, finished or no longer listed.
                // FEAT-109: noted through a guest link — "Marie (invité)"; without a
                // bottle, on a wine of the shared cellar, not "tasted elsewhere" — nor
                // one of a bottle no longer listed (in the trash): only a tasting
                // without any bottle was noted elsewhere (recette #471, KO 8.4).
                const guest = guestSignature(tasting.guestName, t);
                const which = tastingBottleLabel(tasting, bottle, ctx) ?? (isTastedElsewhere(tasting) ? t('familyDrawer.tastings.elsewhere') : null);
                return (
                  <li key={tasting.id} className="p-3 rounded-xl border border-divider">
                    <div className="flex items-center justify-between gap-2 text-xs text-foreground-500">
                      <span>{[hasMounted ? ctx.formatDate(tasting.tastedAt as string) : '', which, guest].filter((part) => part != null).join(' · ')}</span>
                      {tasting.rating != null && (
                        <span className="flex items-center gap-0.5 font-bold text-foreground">
                          <Star size={12} className="text-warning" aria-hidden /> {tasting.rating}
                        </span>
                      )}
                    </div>
                    {tasting.readiness && (
                      <MaturityStepChip step={TASTING_MATURITY_STEP[tasting.readiness]} source="tasting" t={t} className="mt-1" />
                    )}
                    {tasting.notes && <p className="text-sm mt-1 line-clamp-3">{tasting.notes}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 6. History: the movements of its bottles first (#848), then the changes of its fields */}
        <FamilyMovements
          movements={movements.data}
          isError={movements.isError}
          nounOf={historyNounOf(p.items, p.history, kind)}
          kind={kind}
        />
        <FamilyHistory
          productId={p.id}
          productUpdatedAt={p.updatedAt}
          history={p.history}
          itemIds={new Set(p.items.map((item) => item.id))}
          cellarName={cellarName}
          category={p.category}
          nounOf={historyNounOf(p.items, p.history, kind)}
        />
      </div>
    );
  };

  return (
    <>
      <Drawer isOpen={isOpen} onClose={onClose} placement="right" backdrop="opaque" hideCloseButton classNames={{ base: 'max-w-[440px] shadow-xl' }}>
        <DrawerContent>
          <>
            {/* Messages keep clear of this header and its actions (recette n°5 of #847). */}
            <div ref={toastClearanceRef} data-testid="family-drawer-header" className="px-5 pt-5 pb-3 border-b border-divider shrink-0">
              <p className="text-xs font-bold uppercase tracking-widest text-secondary mb-0.5">
                {product ? t(`categories.${product.category}`) : ' '}
              </p>
              <div className="flex justify-between items-start gap-2">
                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                  <h2 id="inventory-detail-title" ref={titleRef} tabIndex={-1} className="outline-none text-lg font-bold leading-tight break-words">{product?.name ?? ''}</h2>
                  <FieldSourceBadge source={product?.fieldSources?.name} t={t} />
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {product && (
                    <Tooltip {...ACCESSIBLE_POPOVER} delay={500} content={t('qr.title')} size="sm" placement="bottom">
                      <button onClick={() => setQrOpen(true)} className={`p-1 rounded-lg hover:bg-default-100 transition-colors ${PHONE_ICON_START}`} aria-label={t('qr.title')}>
                        <QrCode size={16} />
                      </button>
                    </Tooltip>
                  )}
                  <button onClick={onClose} className={`p-1 rounded-lg hover:bg-default-100 transition-colors ${PHONE_ICON_END}`} aria-label={t('actions.close')}>
                    <X size={16} />
                  </button>
                </div>
              </div>
              {product && (
                <div className="flex items-center gap-1.5 flex-wrap text-xs text-foreground-500 mt-1">
                  {(['producer', 'vintage', 'region'] as const)
                    .filter((field) => product[field] != null && product[field] !== '')
                    .map((field, index) => (
                      <React.Fragment key={field}>
                        {index > 0 && <span className="text-foreground-400">·</span>}
                        <span>{product[field]}</span>
                        <FieldSourceBadge source={product.fieldSources?.[field]} t={t} />
                      </React.Fragment>
                    ))}
                </div>
              )}
              <p role="status" aria-live="polite" className="sr-only" data-testid="slot-removed">{removedNotice}</p>
              {/* FEAT-93: the cell of the plan this drawer was opened from, kept in sight above the lines. */}
              {cell && (
                <div className="flex items-center justify-between gap-2 mt-2 rounded-xl border border-primary-200 bg-primary-50 px-3 py-1.5" data-testid="slot-context">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-primary-700">
                    <LayoutGrid size={14} aria-hidden />
                    {cell.label}
                  </span>
                  <OfflineBlockedButton
                    blocked={offline}
                    size="sm"
                    variant="flat"
                    color="warning"
                    onPress={() => removeFromCell(cell.slotId)}
                    isLoading={removeSlot.isPending}
                    className={PHONE_TARGET}
                  >
                    {t('cellars.grid.removeFromSlot')}
                  </OfflineBlockedButton>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {isLoading && (
                <div className="flex justify-center p-8" role="status" aria-live="polite">
                  <Spinner aria-label={t('status.loading')} />
                </div>
              )}
              {isError && (
                <div className="p-5">
                  <ErrorState error={queryError} message={t('familyDrawer.loadError')} onRetry={() => { void refetch(); }} isRetrying={isRefetching} />
                </div>
              )}
              {product && renderBody(product)}
            </div>

            {product && (
              <div className="px-5 py-3 border-t border-divider flex flex-wrap gap-2 shrink-0">
                <StockMoveActions
                  product={product}
                  ctx={ctx}
                  viewedCellarIds={viewedCellarIds}
                  onFinishOpened={finishOpened}
                  cell={cell && slotLine ? { line: slotLine, slotId: cell.slotId } : null}
                  onDone={setLastMove}
                />
                {primaryAction?.(product)}
                <Button
                  variant="bordered"
                  color="secondary"
                  startContent={<Wine size={15} />}
                  onPress={() => {
                    // #1036: its "Annuler" message would lie over the form; the move is kept.
                    lastMove?.closeMessage();
                    setTastingDrunk(drunk);
                    setTastingOpen(true);
                  }}
                  size="sm"
                  className={PHONE_TARGET}
                >
                  {t('tastings.logTasting')}
                </Button>
                <div className="flex-1" />
                {onEdit && (
                  <Button color="primary" variant="bordered" startContent={<Pencil size={15} />} onPress={() => onEdit(product)} size="sm" className={PHONE_TARGET}>
                    {t('actions.edit')}
                  </Button>
                )}
              </div>
            )}
          </>
        </DrawerContent>
      </Drawer>

      {putBackDialog}

      {/* FEAT-107: on this wine — one of its bottles, or tasted elsewhere (a wine without any bottle). */}
      <TastingForm
        open={tastingOpen}
        onClose={() => setTastingOpen(false)}
        initialProductId={product?.id}
        initialItemId={tastingDrunk?.item.id ?? tastingPreset?.id}
        drunk={tastingDrunk}
        // FEAT-93 (decision 77): opened from a cell, the cell says which bottle — no "De quelle case ?" again.
        fromCell={cell && slotLine ? { itemId: slotLine.id, slotId: cell.slotId } : undefined}
      />

      {product && (
        <QrCodeModal isOpen={qrOpen} onClose={() => setQrOpen(false)} itemId={product.id} itemName={wineName(product)} />
      )}
    </>
  );
}
