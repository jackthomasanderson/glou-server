// FEAT-119 (#904, ux-ui.md §10.14): the four steps of maturity, shared by the
// computed scale (from the drinking window the member entered) and the felt
// one (from a tasting). The one place that says which step a wine is at.

import type { AlertStatus } from './inventory';
import type { TastingReadiness } from './product';

/** The four steps, in order: the same words on both scales. */
export const MATURITY_STEPS = ['tooYoung', 'ready', 'atPeak', 'past'] as const;
export type MaturityStep = (typeof MATURITY_STEPS)[number];

/** Where a step comes from: the drinking window entered, or a tasting. */
export type MaturitySource = 'dates' | 'tasting';

/**
 * Inside its drinking window, a wine is at its peak when its maturity curve
 * (FEAT-86, the percentage the API computes for the current year) reaches at
 * least this value; below it, it is ready to drink (owner decision of
 * 2026-12-04). A plateau curve (100 %) is at its peak all through its window.
 */
export const AT_PEAK_READINESS_PERCENT = 90;

/**
 * The computed step of a wine: before its window "too young", after it
 * "past", inside it "at its peak" from {@link AT_PEAK_READINESS_PERCENT},
 * else "ready to drink". Null without a drinking window (`none`).
 *
 * `readiness` is the curve percentage for the current year (null when the
 * API had nothing to build a curve on).
 */
export function computedMaturityStep(
  alertStatus: AlertStatus | string | null | undefined,
  readiness: number | null | undefined,
): MaturityStep | null {
  switch (alertStatus) {
    case 'approaching':
      return 'tooYoung';
    case 'past':
      return 'past';
    case 'peak':
      return readiness != null && readiness >= AT_PEAK_READINESS_PERCENT ? 'atPeak' : 'ready';
    default:
      return null;
  }
}

/** The felt step of a tasting: its stored value keeps its meaning (`PERFECT` reads "ready to drink"). */
export const TASTING_MATURITY_STEP: Readonly<Record<TastingReadiness, MaturityStep>> = {
  TOO_YOUNG: 'tooYoung',
  PERFECT: 'ready',
  PEAK: 'atPeak',
  PAST: 'past',
};

/**
 * Which wine should be drunk first ("Urgence de dégustation"): past, then at
 * its peak, then ready to drink, then too young, then without a window. The
 * one order of the alerts, the list sort, the bell, the consumption plan and
 * the pairing suggestions. Always the computed step, never a tasting.
 */
export const MATURITY_URGENCY_ORDER: Readonly<Record<MaturityStep | 'none', number>> = {
  past: 0,
  atPeak: 1,
  ready: 2,
  tooYoung: 3,
  none: 4,
};

/** Rank of a wine in {@link MATURITY_URGENCY_ORDER}, from its computed status and curve. */
export function maturityUrgency(
  alertStatus: AlertStatus | string | null | undefined,
  readiness: number | null | undefined,
): number {
  return MATURITY_URGENCY_ORDER[computedMaturityStep(alertStatus, readiness) ?? 'none'];
}

/**
 * The steps the consumption plan and the dashboard's tasting-urgency counter
 * count (owner decision of 2026-12-04): at its peak, or past it. A wine only
 * ready to drink (inside its window, under the threshold) is not counted.
 */
export const URGENT_MATURITY_STEPS: readonly MaturityStep[] = ['past', 'atPeak'];

export const isUrgentMaturityStep = (step: MaturityStep | null): boolean =>
  step != null && URGENT_MATURITY_STEPS.includes(step);
