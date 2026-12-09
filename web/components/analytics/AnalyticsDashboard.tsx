'use client';

import { StockTotals } from './StockTotals';
import React, { useState, useCallback } from 'react';
import {
  Card,
  CardBody,
  Chip,
  Button,
  SelectItem,
} from '@heroui/react';
import {
  BarChart3,
  MapPin,
  Warehouse,
  CalendarDays,
  ShieldCheck,
  Euro,
  Droplets,
  Leaf,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  FileDown,
  PackagePlus,
  PackageMinus,
  PackageCheck,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/ui/PageHeader';
import { subDays, subYears, format } from 'date-fns';
import { MainLayout } from '@/components/ui/MainLayout';
import { useAnalytics } from '@/hooks/useAnalytics';
import { AnalyticsStats, CategoryStat, RegionStat, GardePoint, CavePoint } from '@/lib/analytics/types';
import dynamic from 'next/dynamic';
import { GardeHistogram } from './GardeHistogram';
import { TastingInsights } from './TastingInsights';
import { ErrorState } from '@/components/ui/ErrorState';
import i18n from '@/lib/i18n';
import { formatCurrency, formatNumber } from '@/lib/format';
import { CATEGORY_HEX } from '@/lib/analytics/categoryColors';
import { valuationKpi } from '@/lib/analytics/valuation';
import type { InventoryCategory } from '@/lib/inventory/types';
import { SingleSelect } from '@/components/ui/SingleSelect';
import { PHONE_TARGET } from '@/components/ui/touchTarget';

type Period = '30d' | '90d' | '1y' | 'all';

const fmtNum = (n: number) => formatNumber(n, i18n.language);
const fmtCurrency = (n: number) => formatCurrency(n, i18n.language);

function periodToDates(period: Period): { from?: string; to?: string } {
  const now = new Date();
  switch (period) {
    case '30d': return { from: format(subDays(now, 30), 'yyyy-MM-dd') };
    case '90d': return { from: format(subDays(now, 90), 'yyyy-MM-dd') };
    case '1y': return { from: format(subYears(now, 1), 'yyyy-MM-dd') };
    default: return {};
  }
}

// World map explorer (FEAT-40/41/42) loaded client-side only — it pulls in
// react-simple-maps, whose d3-zoom dependency touches `window`, unavailable
// during SSR.
const MapExplorer = dynamic(
  () => import('./MapExplorer').then((m) => m.MapExplorer),
  {
    ssr: false,
    loading: () => (
      <div className="h-[320px] rounded-2xl bg-default-100 animate-pulse" />
    ),
  }
);

// ─── Valuation breakdown ──────────────────────────────────────────────────────

// #838: the gain compares the value and the purchase cost of the same units,
// those in stock — a bottle drunk is worth nothing but was paid for, so
// comparing the value to the total spend showed a loss at every bottle drunk.
// The total spend stays, as a line of its own.
export function ValuationBreakdown({
  totalValuation,
  inStockPurchasePrice,
  totalPurchasePrice,
  t,
}: {
  totalValuation: number;
  inStockPurchasePrice: number;
  totalPurchasePrice: number;
  t: (k: string, opts?: Record<string, unknown>) => string;
}) {
  const delta = totalValuation - inStockPurchasePrice;
  const roiPercent = inStockPurchasePrice > 0 ? Math.round((delta / inStockPurchasePrice) * 100) : null;
  const isPositive = delta >= 0;
  // #519: theme classes keep the ROI readable in both modes (fixed hex failed AA).
  const roiColorClass = isPositive ? 'text-success-700 dark:text-success' : 'text-danger';

  return (
    <Card className="border border-default-200" shadow="none">
      <CardBody className="p-5">
        <div className="flex items-center gap-2 mb-4">
          <Euro size={18} className="text-primary" />
          <p className="text-xs font-bold uppercase tracking-wider">
            {t('analytics.valuation.title')}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="flex flex-col gap-0.5">
            <p className="text-xs font-bold uppercase tracking-wider text-foreground-500">
              {t('analytics.valuation.inStockCost')}
            </p>
            <p className="text-2xl font-extrabold leading-tight" data-testid="valuation-in-stock-cost">
              {fmtCurrency(inStockPurchasePrice)}
            </p>
          </div>
          <div className="flex flex-col gap-0.5">
            <p className="text-xs font-bold uppercase tracking-wider text-foreground-500">
              {t('analytics.valuation.estimatedTotal')}
            </p>
            <p className="text-2xl font-extrabold leading-tight">
              {fmtCurrency(totalValuation)}
            </p>
          </div>
          {inStockPurchasePrice > 0 && (
            <div className="flex flex-col gap-0.5" data-testid="valuation-gain">
              <p className="text-xs font-bold uppercase tracking-wider text-foreground-500">
                {t('analytics.valuation.roi')}
              </p>
              <div className="flex items-center gap-1.5">
                {isPositive
                  ? <TrendingUp size={16} className="text-success" />
                  : <TrendingDown size={16} className="text-danger" />}
                <p className={`text-2xl font-extrabold leading-tight ${roiColorClass}`}>
                  {isPositive ? '+' : ''}{fmtCurrency(delta)}
                </p>
                {roiPercent !== null && (
                  <span className={`text-xs font-bold ${roiColorClass}`}>
                    ({t('percent', { value: `${isPositive ? '+' : ''}${roiPercent}` })})
                  </span>
                )}
              </div>
              <p className="text-xs text-foreground-500">
                {t('analytics.valuation.roiHint')}
              </p>
            </div>
          )}
        </div>
        <p className="mt-4 text-sm text-foreground-500" data-testid="valuation-total-spend">
          {t('analytics.valuation.totalSpend', { amount: fmtCurrency(totalPurchasePrice) })}
        </p>
      </CardBody>
    </Card>
  );
}

// #498: category colours come from the single shared table.
const categoryHex = (category: string): string =>
  CATEGORY_HEX[category as InventoryCategory] ?? '#888';

// ─── SVG Donut chart ──────────────────────────────────────────────────────────

function DonutChart({
  segments,
  total,
  centerLabel,
}: {
  segments: { value: number; color: string }[];
  total: number;
  centerLabel?: string;
}) {
  const cx = 60, cy = 60, r = 46, strokeWidth = 14;
  const circumference = 2 * Math.PI * r;
  let cumulativePercent = 0;

  return (
    <svg width={120} height={120} viewBox="0 0 120 120" style={{ display: 'block' }}>
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke="rgba(128,128,128,0.12)"
        strokeWidth={strokeWidth}
      />
      {total > 0 &&
        segments.map((seg, i) => {
          const percent = seg.value / total;
          if (percent <= 0) return null;
          const dash = percent * circumference;
          const rotation = cumulativePercent * 360 - 90;
          cumulativePercent += percent;
          return (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth={strokeWidth}
              strokeDasharray={`${dash} ${circumference - dash}`}
              transform={`rotate(${rotation}, ${cx}, ${cy})`}
              strokeLinecap="butt"
            />
          );
        })}
      <text x={cx} y={cy - 5} textAnchor="middle" fontSize="18" fontWeight="700" fill="currentColor">
        {total}
      </text>
      {centerLabel && (
        <text
          x={cx}
          y={cy + 12}
          textAnchor="middle"
          fontSize="8"
          fill="currentColor"
          opacity="0.55"
          letterSpacing="0.5"
        >
          {centerLabel.toUpperCase()}
        </text>
      )}
    </svg>
  );
}

// ─── Stat card ────────────────────────────────────────────────────────────────

function StatCard({
  testId,
  label,
  value,
  hint,
  icon,
  iconBg,
}: {
  testId: string;
  label: string;
  value: React.ReactNode;
  hint: string;
  icon: React.ReactNode;
  iconBg: string;
}) {
  return (
    <Card className="h-full border border-default-200" shadow="none">
      <CardBody className="p-4">
        <div className="flex justify-between items-start gap-2">
          <div className="min-w-0 flex-1">
            {/* Read whole, on two lines if need be (« Urgence de dégusta… », recette v3 of #471). */}
            <p className="text-xs font-bold uppercase tracking-wider text-foreground-500 break-words">
              {label}
            </p>
            <p data-testid={testId} className="text-2xl sm:text-3xl font-extrabold leading-tight mt-1 break-words">{value}</p>
            <p className="text-xs text-foreground-500 mt-1 leading-snug">• {hint}</p>
          </div>
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
            style={{ backgroundColor: iconBg }}
          >
            {icon}
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

function StatCardSkeleton() {
  return (
    <Card className="border border-default-200" shadow="none">
      <CardBody className="p-5">
        <div className="h-3 w-3/5 bg-default-200 rounded animate-pulse" />
        <div className="h-8 w-2/5 bg-default-200 rounded animate-pulse mt-2" />
        <div className="h-2.5 w-4/5 bg-default-100 rounded animate-pulse mt-2" />
      </CardBody>
    </Card>
  );
}

// ─── Category breakdown ───────────────────────────────────────────────────────

export function CategoryBreakdown({
  items,
  total,
  t,
}: {
  items: CategoryStat[];
  total: number;
  t: (k: string, opts?: Record<string, unknown>) => string;
}) {
  const segments = items.map((item) => ({
    value: item.count,
    color: categoryHex(item.category),
  }));

  return (
    <Card className="h-full border border-default-200" shadow="none">
      <CardBody className="p-5">
        <div className="flex items-center gap-2 mb-4">
          <BarChart3 size={18} className="text-primary" />
          <p className="text-xs font-bold uppercase tracking-wider">
            {t('analytics.categories.title')}
          </p>
        </div>
        <div className="flex gap-4 items-center overflow-hidden">
          <div className="shrink-0">
            <DonutChart
              segments={segments}
              total={total}
              centerLabel={t('analytics.categories.active')}
            />
          </div>
          <div className="flex-1 min-w-0 overflow-hidden">
            {items.map((item) => {
              const unit = item.category === 'cigar'
                ? t('analytics.categories.unit.cigar', { count: item.count })
                : t('analytics.categories.unit.bottle', { count: item.count });
              return (
                // Recette n°5 quater of #847 (KO 6.4): the whole name, on two lines if need be.
                <div key={item.category} className="flex items-start gap-1.5 mb-2" data-testid="analytics-category">
                  <div
                    className="w-2.5 h-2.5 rounded-full shrink-0 mt-[3px]"
                    style={{ backgroundColor: categoryHex(item.category) }}
                  />
                  {/* The count under the name: the narrow column is the name's alone, broken between words. */}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs break-words" data-testid="analytics-category-name">
                      {t(`categories.${item.category}`)}
                    </p>
                    <p className="text-xs font-semibold text-foreground-500 whitespace-nowrap">
                      {item.count} {unit}
                    </p>
                  </div>
                </div>
              );
            })}
            {items.length === 0 && (
              <p className="text-xs text-foreground-500">{t('status.empty')}</p>
            )}
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

// ─── Progress bar ─────────────────────────────────────────────────────────────

function ProgressBar({ value, color }: { value: number; color: string }) {
  return (
    <div className="h-2 rounded-full bg-default-100 overflow-hidden">
      <div
        className="h-full rounded-full transition-all"
        style={{ width: `${Math.min(value, 100)}%`, backgroundColor: color }}
      />
    </div>
  );
}

// ─── Maturity planning ────────────────────────────────────────────────────────

function MaturityPlanning({
  stats,
  t,
}: {
  stats: AnalyticsStats;
  t: (k: string, opts?: Record<string, unknown>) => string;
}) {
  const { maturityPlanning, cigarCount } = stats;
  const currentYear = new Date().getFullYear();

  const rows = [
    {
      label: t('analytics.maturity.preserve'),
      count: maturityPlanning.preserve.count,
      percent: maturityPlanning.preserve.percent,
      color: 'rgba(128,128,128,0.35)',
    },
    {
      label: t('analytics.maturity.ready'),
      count: maturityPlanning.ready.count,
      percent: maturityPlanning.ready.percent,
      color: '#86EFAC',
    },
    {
      label: t('analytics.maturity.atPeak'),
      count: maturityPlanning.atPeak.count,
      percent: maturityPlanning.atPeak.percent,
      color: '#22C55E',
    },
    {
      label: t('analytics.maturity.pastPeak'),
      count: maturityPlanning.pastPeak.count,
      percent: maturityPlanning.pastPeak.percent,
      color: '#EF4444',
    },
    {
      label: t('analytics.maturity.noWindow'),
      count: maturityPlanning.noWindow.count,
      percent: maturityPlanning.noWindow.percent,
      color: 'rgba(128,128,128,0.15)',
    },
  ];

  return (
    <Card className="h-full border border-default-200" shadow="none">
      <CardBody className="p-5">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <CalendarDays size={18} className="text-primary" />
            <p className="text-xs font-bold uppercase tracking-wider">
              {t('analytics.maturity.title')}
            </p>
          </div>
          <Chip
            size="sm"
            color="warning"
            className="text-xs font-bold h-5"
          >
            {t('analytics.maturity.season', { year: `${currentYear}/${currentYear + 4}` })}
          </Chip>
        </div>
        <p className="text-xs text-foreground-500 mb-5 leading-relaxed">
          {t('analytics.maturity.description')}
        </p>
        {rows.map((row) => (
          <div key={row.label} className="mb-4">
            <div className="flex justify-between mb-1">
              <span className="text-xs text-foreground-500">{row.label}</span>
              <span className="text-xs font-semibold">
                {t('analytics.maturity.countLabel', { count: row.count, percent: row.percent })}
              </span>
            </div>
            <ProgressBar value={row.percent} color={row.color} />
          </div>
        ))}
        {cigarCount > 0 && (
          <div className="flex items-start gap-2 mt-4 bg-default-50 rounded-xl p-3">
            <ShieldCheck size={16} className="text-primary mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-bold">{t('analytics.maturity.humidorTip')}</p>
              <p className="text-xs text-foreground-500 mt-0.5">
                {t('analytics.maturity.humidorTipText')}
              </p>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

// ─── Region cards ─────────────────────────────────────────────────────────────

function RegionCards({ regions, t }: { regions: RegionStat[]; t: (k: string, o?: Record<string, unknown>) => string }) {
  if (regions.length === 0) return null;
  return (
    <div className="flex gap-3 flex-wrap">
      {regions.map((r) => (
        <Card key={r.region} className="min-w-[140px] shrink-0 border border-default-200" shadow="none">
          <CardBody className="p-4">
            <p className="text-xs font-extrabold uppercase tracking-widest text-primary mb-1">
              {r.region}
            </p>
            <p className="text-2xl font-extrabold leading-tight">{r.count}</p>
            <p className="text-xs text-foreground-500 mb-2">{t('analytics.regionMap.items', { count: r.count })}</p>
            <div className="flex justify-between">
              <span className="text-xs text-foreground-500">{t('analytics.regionMap.valuation')}</span>
              <span className="text-xs font-bold">{fmtCurrency(r.valuation)}</span>
            </div>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}

// ─── Garde planning section ───────────────────────────────────────────────────

function GardePlanningSection({
  data,
  t,
}: {
  data: GardePoint[];
  t: (k: string, opts?: Record<string, unknown>) => string;
}) {
  return (
    <Card className="border border-default-200" shadow="none">
      <CardBody className="p-5">
        <div className="flex items-center gap-2 mb-4">
          <CalendarDays size={18} className="text-primary" />
          <div>
            <p className="text-xs font-bold uppercase tracking-wider">
              {t('analytics.garde.title')}
            </p>
            <p className="text-xs text-foreground-500">{t('analytics.garde.subtitle')}</p>
          </div>
        </div>
        <GardeHistogram data={data} t={t} />
      </CardBody>
    </Card>
  );
}

// ─── Cave distribution ────────────────────────────────────────────────────────

export function CaveDistribution({ caves, t }: { caves: CavePoint[]; t: (k: string) => string }) {
  if (caves.length === 0) return null;
  const maxCount = Math.max(...caves.map((c) => c.count), 1);

  return (
    <Card className="h-full border border-default-200" shadow="none">
      <CardBody className="p-5">
        <div className="flex items-center gap-2 mb-4">
          <Warehouse size={18} className="text-primary" />
          <p className="text-xs font-bold uppercase tracking-wider">
            {t('analytics.caves.title')}
          </p>
        </div>
        {caves.map((cave) => (
          <div key={cave.cellarId ?? ''} className="mb-4" data-testid="analytics-cave">
            <div className="flex justify-between mb-1">
              {/* Recette #847 (KO 10.2): the units in no cellar have their own row. */}
              <span className="text-xs font-semibold truncate">{cave.cellarId === null ? t('analytics.caves.noCellar') : cave.cellarName}</span>
              <span className="text-xs text-foreground-500 shrink-0 ml-2">
                {cave.count} — {fmtCurrency(cave.valuation)}
              </span>
            </div>
            <ProgressBar value={(cave.count / maxCount) * 100} color="#006FEE" />
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

// ─── Main dashboard ───────────────────────────────────────────────────────────

export function AnalyticsDashboard() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>('all');
  const { from, to } = periodToDates(period);
  const { data, isLoading, isError, error: loadError, refetch, isRefetching } = useAnalytics(from, to);

  // Defer to the next frame so the click handler returns before the
  // (synchronous, blocking) print layout pass starts (#421).
  const handlePrint = useCallback(() => {
    requestAnimationFrame(() => window.print());
  }, []);

  if (isError) {
    return (
      <MainLayout>
        <div className="max-w-5xl mx-auto py-6 px-4">
          <ErrorState
            error={loadError}
            message={t('analytics.errors.load')}
            onRetry={() => { void refetch(); }}
            isRetrying={isRefetching}
          />
        </div>
      </MainLayout>
    );
  }

  const totalItems = data?.totalActiveItems ?? 0;
  const catItems = data?.categoryBreakdown ?? [];

  return (
    <MainLayout>
    <div className="max-w-5xl mx-auto py-6 px-4 space-y-6">
      {/* ISSUE_128: the page renders several Skeleton placeholders at once
          while isLoading — one shared live region announces the state
          once instead of each skeleton block competing to announce it. */}
      <span role="status" aria-live="polite" className="sr-only">
        {isLoading ? t('status.loading') : ''}
      </span>

      {/* Header — #701: the shared page header (was a card of its own). */}
      <PageHeader
        icon={BarChart3}
        title={t('analytics.pageTitle')}
        titleTestId="analytics-page-title"
        className="mb-0 print:hidden"
        subtitle={
          <>
            <p>{t('analytics.pageSubtitle')}</p>
            {!isLoading && data && (
              <StockTotals bottles={totalItems - data.cigarCount} cigars={data.cigarCount} t={t} />
            )}
          </>
        }
        actions={
          <Button
            size="sm"
            variant="flat"
            color="default"
            startContent={<FileDown size={14} />}
            onPress={handlePrint}
            className={PHONE_TARGET}
          >
            PDF
          </Button>
        }
      />

      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {isLoading ? (
          [0, 1, 2, 3].map((i) => <StatCardSkeleton key={i} />)
        ) : (
          <>
            <StatCard
              testId="kpi-total-valuation"
              label={t('analytics.stats.totalValuation')}
              {...valuationKpi({
                totalValuation: data?.totalValuation ?? 0,
                totalActiveItems: data?.totalActiveItems ?? 0,
                unpricedUnits: data?.unpricedUnits ?? 0,
                unpricedCigars: data?.unpricedCigars ?? 0,
              }, fmtCurrency, t as (k: string, opts?: Record<string, unknown>) => string)}
              icon={<Euro size={20} color="#2563EB" />}
              iconBg="rgba(37,99,235,0.1)"
            />
            <StatCard
              testId="kpi-liquid-stock"
              label={t('analytics.stats.liquidStock')}
              value={`${fmtNum(data?.totalLiquidLiters ?? 0)} L`}
              hint={t('analytics.stats.liquidStockHint')}
              icon={<Droplets size={20} color="#0891B2" />}
              iconBg="rgba(8,145,178,0.1)"
            />
            <StatCard
              testId="kpi-cigar-humidor"
              label={t('analytics.stats.cigarHumidor')}
              value={t('analytics.stats.cigarCount', { count: data?.cigarCount ?? 0 })}
              hint={t('analytics.stats.cigarHumidorHint')}
              icon={<Leaf size={20} color="#7B1E30" />}
              iconBg="rgba(123,30,48,0.1)"
            />
            <StatCard
              testId="kpi-urgent-degustation"
              label={t('analytics.stats.urgentDegustation')}
              value={data?.urgentDegustationCount ?? 0}
              hint={t('analytics.stats.urgentDegustationHint')}
              icon={<AlertTriangle size={20} color="#D97706" />}
              iconBg="rgba(217,119,6,0.1)"
            />
          </>
        )}
      </div>

      {/* Movements — ISSUE_035/ISSUE_104: the period selector lives inside
          this card because the range only narrows these counters (the API
          echoes `period.scope === 'movements'`); every other card describes
          the whole cellar as it stands today. The card always renders so the
          selector never disappears while the query is in flight. */}
      <Card className="border border-default-200" shadow="none">
        <CardBody className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <PackagePlus size={18} className="text-primary" />
              <p className="text-xs font-bold uppercase tracking-wider">
                {t('analytics.movements.title')}
              </p>
            </div>
            <SingleSelect
              size="sm"
              radius="md"
              variant="bordered"
              selectedKeys={[period]}
              onSelectionChange={(keys) => {
                const next = Array.from(keys)[0] as Period | undefined;
                if (next) setPeriod(next);
              }}
              className="w-44 print:hidden"
              aria-label={t('analytics.period.label')}
            >
              <SelectItem key="30d">{t('analytics.period.30d')}</SelectItem>
              <SelectItem key="90d">{t('analytics.period.90d')}</SelectItem>
              <SelectItem key="1y">{t('analytics.period.1y')}</SelectItem>
              <SelectItem key="all">{t('analytics.period.all')}</SelectItem>
            </SingleSelect>
          </div>
          <p className="text-xs text-foreground-500 mt-1">
            {t('analytics.movements.scopeHint')}
          </p>
          {/* #848: these counters read the movement journal, which has no past before the update. */}
          <p data-testid="movements-journal-start" className="text-xs text-foreground-500 mb-4">
            {t('analytics.movements.journalStart')}
          </p>
          {isLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-[104px] rounded-xl bg-default-100 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="flex flex-col items-center gap-1 p-3 bg-success-50 border border-success-200 rounded-xl">
                <PackagePlus size={18} className="text-success" />
                <p className="text-2xl font-extrabold leading-tight">{data?.movements?.added ?? 0}</p>
                <p className="text-xs font-bold uppercase tracking-wider text-success-700">{t('analytics.movements.added')}</p>
              </div>
              <div className="flex flex-col items-center gap-1 p-3 bg-warning-50 border border-warning-200 rounded-xl">
                <PackageMinus size={18} className="text-warning" />
                <p className="text-2xl font-extrabold leading-tight">{data?.movements?.consumed ?? 0}</p>
                <p className="text-xs font-bold uppercase tracking-wider text-warning-700">{t('analytics.movements.consumed')}</p>
              </div>
              <div className="flex flex-col items-center gap-1 p-3 bg-danger-50 border border-danger-200 rounded-xl">
                <Trash2 size={18} className="text-danger" />
                <p className="text-2xl font-extrabold leading-tight">{data?.movements?.deleted ?? 0}</p>
                <p className="text-xs font-bold uppercase tracking-wider text-danger-700">{t('analytics.movements.deleted')}</p>
              </div>
              <div className="flex flex-col items-center gap-1 p-3 bg-primary-50 border border-primary-200 rounded-xl">
                <PackageCheck size={18} className="text-primary" />
                <p className="text-2xl font-extrabold leading-tight">{data?.movements?.restored ?? 0}</p>
                <p className="text-xs font-bold uppercase tracking-wider text-primary-700">{t('analytics.movements.restored')}</p>
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      {/* Valuation breakdown — only shown if there's purchase or estimated data */}
      {!isLoading && (data?.totalPurchasePrice ?? 0) > 0 && (
        <ValuationBreakdown
          totalValuation={data?.totalValuation ?? 0}
          inStockPurchasePrice={data?.inStockPurchasePrice ?? 0}
          totalPurchasePrice={data?.totalPurchasePrice ?? 0}
          t={t as (k: string, opts?: Record<string, unknown>) => string}
        />
      )}

      {/* World heatmap — the interactive Leaflet map is hidden in print: its
          transformed tile layers froze the tab during print layout (#421);
          the region cards below carry the same data. */}
      <Card className="border border-default-200 print:hidden" shadow="none">
        <CardBody className="p-5">
          <div className="flex items-center gap-2 mb-4">
            <MapPin size={18} className="text-primary" />
            <div>
              <p className="text-xs font-bold uppercase tracking-wider">
                {t('analytics.regionMap.mapTitle')}
              </p>
              <p className="text-xs text-foreground-500">
                {t('analytics.regionMap.mapSubtitle')}
              </p>
            </div>
          </div>
          {isLoading ? (
            <div className="h-[320px] rounded-2xl bg-default-100 animate-pulse" />
          ) : (
            <MapExplorer
              regionCategoryBreakdown={data?.regionCategoryBreakdown ?? []}
              noLocationBreakdown={data?.noLocationBreakdown ?? []}
              t={t}
            />
          )}
        </CardBody>
      </Card>

      {/* Region cards */}
      {isLoading ? (
        <Card className="border border-default-200" shadow="none">
          <CardBody className="p-5">
            <div className="flex gap-3">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="w-[140px] h-[110px] bg-default-100 rounded-2xl animate-pulse shrink-0" />
              ))}
            </div>
          </CardBody>
        </Card>
      ) : (data?.regionBreakdown?.length ?? 0) > 0 ? (
        <Card className="border border-default-200" shadow="none">
          <CardBody className="p-5">
            <div className="flex items-center gap-2 mb-4">
              <MapPin size={18} className="text-primary" />
              <p className="text-xs font-bold uppercase tracking-wider">
                {t('analytics.regionMap.title')}
              </p>
              <span className="text-xs text-foreground-500 ml-1">
                — {t('analytics.regionMap.subtitle')}
              </span>
            </div>
            <RegionCards regions={data?.regionBreakdown ?? []} t={t} />
          </CardBody>
        </Card>
      ) : null}

      {/* Garde planning histogram */}
      {(data?.gardeHistogram?.length ?? 0) > 0 && (
        <GardePlanningSection
          data={data?.gardeHistogram ?? []}
          t={t as (k: string, opts?: Record<string, unknown>) => string}
        />
      )}

      {/* Tasting insights (FEAT-80) */}
      <TastingInsights />

      {/* Category donut + Maturity planning + Cave distribution */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        <div className="md:col-span-4">
          {isLoading ? (
            <Card className="border border-default-200" shadow="none">
              <CardBody className="p-5 h-[280px]">
                <div className="h-full bg-default-100 rounded-xl animate-pulse" />
              </CardBody>
            </Card>
          ) : (
            <CategoryBreakdown items={catItems} total={totalItems} t={t} />
          )}
        </div>
        <div
          className={
            (data?.caveDistribution?.length ?? 0) > 0
              ? 'md:col-span-5'
              : 'md:col-span-8'
          }
        >
          {isLoading ? (
            <Card className="border border-default-200" shadow="none">
              <CardBody className="p-5 h-[280px]">
                <div className="h-full bg-default-100 rounded-xl animate-pulse" />
              </CardBody>
            </Card>
          ) : data ? (
            <MaturityPlanning
              stats={data}
              t={t as (k: string, opts?: Record<string, unknown>) => string}
            />
          ) : null}
        </div>
        {(data?.caveDistribution?.length ?? 0) > 0 && (
          <div className="md:col-span-3">
            <CaveDistribution caves={data?.caveDistribution ?? []} t={t} />
          </div>
        )}
      </div>
    </div>
    </MainLayout>
  );
}
