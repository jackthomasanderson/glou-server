import { describe, it, expect } from 'vitest';
import { readinessPercent } from '../../src/lib/maturity-curve';
import {
  AT_PEAK_READINESS_PERCENT,
  MATURITY_STEPS,
  MATURITY_URGENCY_ORDER,
  TASTING_MATURITY_STEP,
  computedMaturityStep,
  maturityUrgency,
} from '../../../shared/maturity';
import { TASTING_READINESS } from '../../../shared/product';

// FEAT-119 (#904, ux-ui.md §10.14): the one rule of the computed step, in shared/.

/** The computed step of a window for a year, as every screen derives it. */
function stepIn(year: number, from: number, to: number, shape: Parameters<typeof readinessPercent>[0]['shape']) {
  const status = year < from ? 'approaching' : year > to ? 'past' : 'peak';
  return computedMaturityStep(status, readinessPercent({ shape, from, to, year }));
}

describe('FEAT-119 computed maturity step', () => {
  it('FEAT-119-AC1 before the window too young, after it past, without one no step', () => {
    expect(computedMaturityStep('approaching', 0)).toBe('tooYoung');
    expect(computedMaturityStep('past', 0)).toBe('past');
    expect(computedMaturityStep('none', null)).toBeNull();
    expect(computedMaturityStep(null, null)).toBeNull();
  });

  it('FEAT-119-AC2 inside the window: at its peak from 90 % of the curve, ready to drink below', () => {
    expect(AT_PEAK_READINESS_PERCENT).toBe(90);
    expect(computedMaturityStep('peak', 90)).toBe('atPeak');
    expect(computedMaturityStep('peak', 100)).toBe('atPeak');
    expect(computedMaturityStep('peak', 89)).toBe('ready');
    expect(computedMaturityStep('peak', null)).toBe('ready');
  });

  it('FEAT-119-AC2 a plateau wine is at its peak all through its window, with the real curve', () => {
    for (let year = 2030; year <= 2040; year++) expect(stepIn(year, 2030, 2040, 'PLATEAU')).toBe('atPeak');
    expect(stepIn(2029, 2030, 2040, 'PLATEAU')).toBe('tooYoung');
    expect(stepIn(2041, 2030, 2040, 'PLATEAU')).toBe('past');
  });

  it('FEAT-119-AC2 a linear wine is ready to drink when its window opens and at its peak near its end', () => {
    expect(stepIn(2030, 2030, 2040, 'LINEAR')).toBe('ready');
    expect(stepIn(2040, 2030, 2040, 'LINEAR')).toBe('atPeak');
  });

  it('FEAT-119-AC3 a felt step keeps the meaning of its stored value: PERFECT reads ready to drink', () => {
    expect(TASTING_MATURITY_STEP).toEqual({ TOO_YOUNG: 'tooYoung', PERFECT: 'ready', PEAK: 'atPeak', PAST: 'past' });
    // Same four steps, same order on both scales.
    expect(TASTING_READINESS.map((value) => TASTING_MATURITY_STEP[value])).toEqual([...MATURITY_STEPS]);
  });

  it('FEAT-119-AC6 tasting urgency: past, at its peak, ready to drink, too young, then no window', () => {
    const order = Object.entries(MATURITY_URGENCY_ORDER).sort(([, a], [, b]) => a - b).map(([step]) => step);
    expect(order).toEqual(['past', 'atPeak', 'ready', 'tooYoung', 'none']);
    expect(maturityUrgency('peak', 95)).toBeLessThan(maturityUrgency('peak', 60));
    expect(maturityUrgency('past', 0)).toBeLessThan(maturityUrgency('peak', 100));
    expect(maturityUrgency('approaching', 0)).toBeLessThan(maturityUrgency('none', null));
    expect(maturityUrgency('unknown', null)).toBe(MATURITY_URGENCY_ORDER.none);
  });
});
