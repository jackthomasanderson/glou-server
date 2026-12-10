'use client';
import React from 'react';
import { Chip } from '@heroui/react';
import { TapTooltip } from '@/components/ui/TapTooltip';
import { computedMaturityStep } from '@shared/maturity';
import type { AlertStatus } from '@/lib/inventory/types';
import { MATURITY_STEP_STYLE, maturityStepLabel, maturityStepSpoken, maturityStepWithSource } from './MaturityStep';

interface DrinkingWindowBadgeProps {
  alertStatus?: AlertStatus | null;
  alertsPaused?: boolean;
  peakMaturityFrom?: number | null;
  peakMaturityTo?: number | null;
  /** FEAT-86: server-computed readiness percentage for the current year. */
  readiness?: number | null;
  t: (key: string, options?: Record<string, unknown>) => string;
  size?: 'sm' | 'md';
}

/**
 * The computed maturity step of a wine (list view), FEAT-119 (ux-ui.md
 * §10.14): « Trop jeune », « À boire », « À l'apogée » or « Passé », from its
 * drinking window and its curve. Its source, « selon vos dates », is in the
 * tooltip and in the accessible name. A paused alert shows the window only.
 */
export function DrinkingWindowBadge({
  alertStatus,
  alertsPaused,
  peakMaturityFrom,
  peakMaturityTo,
  readiness,
  t,
  size = 'sm',
}: DrinkingWindowBadgeProps) {
  const step = alertsPaused ? null : computedMaturityStep(alertStatus, readiness);

  if (!step && !peakMaturityFrom && !peakMaturityTo) return null;

  const windowLabel = peakMaturityFrom && peakMaturityTo
    ? `${peakMaturityFrom} – ${peakMaturityTo}`
    : peakMaturityFrom
    ? `${t('alerts.from')} ${peakMaturityFrom}`
    : peakMaturityTo
    ? `${t('alerts.until')} ${peakMaturityTo}`
    : '';
  const readinessLabel = step && readiness != null ? `${t('maturity.readiness')}: ${t('percent', { value: readiness })}` : null;

  const tooltipContent = (
    <div>
      {step && <p className="text-xs font-semibold">{maturityStepWithSource(step, 'dates', t)}</p>}
      {windowLabel && <p className="text-xs text-foreground-400">{t('inventory.fields.peakMaturity')} : {windowLabel}</p>}
      {readinessLabel && <p className="text-xs text-foreground-400">{readinessLabel}</p>}
      {alertsPaused && <p className="text-xs text-foreground-400">{t('alerts.paused')}</p>}
    </div>
  );

  const visible = step ? maturityStepLabel(step, t) : windowLabel;
  const srDescription = [
    step ? maturityStepSpoken(step, 'dates', t) : null,
    windowLabel ? `${t('inventory.fields.peakMaturity')} : ${windowLabel}` : null,
    readinessLabel,
    alertsPaused ? t('alerts.paused') : null,
  ].filter(Boolean).join(' — ');
  const style = step ? MATURITY_STEP_STYLE[step] : null;
  const Icon = style?.Icon;

  return (
    <TapTooltip
      content={tooltipContent}
      className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-focus"
    >
        <Chip
          startContent={Icon ? <Icon size={12} aria-hidden="true" /> : undefined}
          size={size}
          color={style?.color ?? 'default'}
          variant={style?.variant ?? 'bordered'}
          radius="full"
          className={alertsPaused ? 'opacity-60' : ''}
        >
          <span aria-hidden="true">{visible}</span>
          <span className="sr-only">{srDescription}</span>
        </Chip>
    </TapTooltip>
  );
}
