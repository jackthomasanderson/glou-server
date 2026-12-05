'use client';
import React from 'react';
import { Chip } from '@heroui/react';
import { AlertTriangle, CheckCircle, Clock, Sparkles, type LucideIcon } from 'lucide-react';
import type { MaturitySource, MaturityStep } from '@shared/maturity';

type T = (key: string, options?: Record<string, unknown>) => string;

/**
 * FEAT-119 (ux-ui.md §4.6, §10.14): one look per step, the same on both
 * scales — never the colour alone, each step has its own icon.
 */
export const MATURITY_STEP_STYLE: Readonly<Record<MaturityStep, {
  Icon: LucideIcon;
  color: 'default' | 'success' | 'warning';
  variant: 'flat' | 'solid';
  /** The icon's colour where it stands alone (the card's window line). */
  iconClassName: string;
}>> = {
  tooYoung: { Icon: Clock, color: 'default', variant: 'flat', iconClassName: 'text-foreground-500' },
  ready: { Icon: CheckCircle, color: 'success', variant: 'solid', iconClassName: 'text-success' },
  atPeak: { Icon: Sparkles, color: 'success', variant: 'solid', iconClassName: 'text-success' },
  past: { Icon: AlertTriangle, color: 'warning', variant: 'flat', iconClassName: 'text-warning' },
};

/** « À boire ». */
export const maturityStepLabel = (step: MaturityStep, t: T): string => t(`maturity.steps.${step}`);

/** « À boire · selon vos dates », written next to the step (drawer, form, journal). */
export const maturityStepWithSource = (step: MaturityStep, source: MaturitySource, t: T): string =>
  t('maturity.withSource', { step: maturityStepLabel(step, t), source: t(`maturity.source.${source}`) });

/** « À boire, selon vos dates », the spoken form (a card's accessible name). */
export const maturityStepSpoken = (step: MaturityStep, source: MaturitySource, t: T): string =>
  t('maturity.withSourceSpoken', { step: maturityStepLabel(step, t), source: t(`maturity.source.${source}`) });

/** A step with its source written out: « À boire · selon vos dates ». */
export function MaturityStepChip({ step, source, t, className }: {
  step: MaturityStep;
  source: MaturitySource;
  t: T;
  className?: string;
}) {
  const { Icon, color, variant } = MATURITY_STEP_STYLE[step];
  return (
    <Chip
      size="sm"
      radius="full"
      color={color}
      variant={variant}
      startContent={<Icon size={12} aria-hidden="true" />}
      className={className}
      data-testid={`maturity-step-${source}`}
      data-step={step}
    >
      {maturityStepWithSource(step, source, t)}
    </Chip>
  );
}
