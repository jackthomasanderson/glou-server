import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TASTING_READINESS } from '@shared/product';
import { MATURITY_STEPS, TASTING_MATURITY_STEP } from '@shared/maturity';
import { englishT, frenchT } from '@/lib/products/__tests__/i18n';
import { MATURITY_STEP_STYLE, MaturityStepChip, maturityStepSpoken, maturityStepWithSource } from '../MaturityStep';

// FEAT-119 (#904, ux-ui.md §10.14): the same four steps, the same words, on both scales.

let fr: Awaited<ReturnType<typeof frenchT>>;
let en: Awaited<ReturnType<typeof englishT>>;
beforeAll(async () => { fr = await frenchT(); en = await englishT(); });

describe('maturity steps (FEAT-119)', () => {
  it('FEAT-119-AC1 the four steps read the same words in French and in English', () => {
    expect(MATURITY_STEPS.map((step) => fr(`maturity.steps.${step}`))).toEqual(['Trop jeune', 'À boire', "À l'apogée", 'Passé']);
    expect(MATURITY_STEPS.map((step) => en(`maturity.steps.${step}`))).toEqual(['Too young', 'Ready to drink', 'At its peak', 'Past its best']);
    expect(fr('maturity.noWindow')).toBe('Fenêtre non définie');
    expect(en('maturity.noWindow')).toBe('No drinking window');
  });

  it('FEAT-119-AC3 the four choices of a tasting read the same words; PERFECT (once « À point ») reads « À boire »', () => {
    expect(TASTING_READINESS.map((value) => fr(`tastings.readiness.${value}`))).toEqual(['Trop jeune', 'À boire', "À l'apogée", 'Passé']);
    expect(TASTING_READINESS.map((value) => en(`tastings.readiness.${value}`))).toEqual(['Too young', 'Ready to drink', 'At its peak', 'Past its best']);
    for (const value of TASTING_READINESS) {
      expect(fr(`tastings.readiness.${value}`)).toBe(fr(`maturity.steps.${TASTING_MATURITY_STEP[value]}`));
    }
  });

  it('FEAT-119-AC4 each step is written with its source, and spoken with it', () => {
    expect(maturityStepWithSource('ready', 'dates', fr)).toBe('À boire · selon vos dates');
    expect(maturityStepWithSource('ready', 'tasting', fr)).toBe('À boire · selon votre dégustation');
    expect(maturityStepWithSource('ready', 'dates', en)).toBe('Ready to drink · based on your dates');
    expect(maturityStepWithSource('ready', 'tasting', en)).toBe('Ready to drink · based on your tasting');
    expect(maturityStepSpoken('ready', 'dates', fr)).toBe('À boire, selon vos dates');
  });

  it('FEAT-119-AC4 the chip shows the step and its source, with an icon of its own (never the colour alone)', () => {
    render(<MaturityStepChip step="past" source="tasting" t={fr} />);
    expect(screen.getByTestId('maturity-step-tasting')).toHaveTextContent('Passé · selon votre dégustation');
    expect(new Set(MATURITY_STEPS.map((step) => MATURITY_STEP_STYLE[step].Icon)).size).toBe(4);
  });
});
