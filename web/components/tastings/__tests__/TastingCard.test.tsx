import { beforeAll, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { TastingNote } from '@/lib/tastings/types';
import { frenchT } from '@/lib/products/__tests__/i18n';

let t: Awaited<ReturnType<typeof frenchT>>;
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => t(k, o), i18n: { language: 'fr' } }),
}));

import { TastingCard } from '../TastingCard';

beforeAll(async () => { t = await frenchT(); });

// Recette n°5 ter of #847: a long title ended in "…" ("ZZ Recette Cuvée Une — ZZ Recett…").
describe('TastingCard title', () => {
  it('shows the whole title, wrapping instead of cutting it with an ellipsis', () => {
    const note = {
      id: 't1', userId: 'u1', tastedAt: '2026-11-01T00:00:00.000Z', rating: 4,
      product: { id: 'p1', name: 'ZZ Recette Cuvée Une', producer: 'ZZ Recette Domaine des Très Longs Noms', category: 'wine' },
    } as unknown as TastingNote;
    render(<TastingCard note={note} onView={() => {}} onEdit={() => {}} onDelete={() => {}} />);
    const title = screen.getByTestId('tasting-card-title');
    expect(title.textContent).toBe('ZZ Recette Cuvée Une — ZZ Recette Domaine des Très Longs Noms');
    const style = getComputedStyle(title);
    expect(title.classList.contains('truncate')).toBe(false);
    expect(style.whiteSpace).not.toBe('nowrap');
    expect(style.textOverflow).not.toBe('ellipsis');
  });
});

// FEAT-119: the journal (/tastings) names the felt step with the shared words, and says where it comes from.
describe('TastingCard perceived maturity (FEAT-119)', () => {
  const note = {
    id: 't2', userId: 'u1', tastedAt: '2026-11-01T00:00:00.000Z', rating: 4, readiness: 'PERFECT',
    product: { id: 'p1', name: 'Pauillac', producer: 'Château X', category: 'wine' },
  } as unknown as TastingNote;

  it('FEAT-119-AC3: a tasting saved as PERFECT (once « À point ») reads « À boire » in the journal', () => {
    render(<TastingCard note={note} onView={() => {}} onEdit={() => {}} onDelete={() => {}} />);
    const chip = screen.getByTestId('maturity-step-tasting');
    expect(chip).toHaveTextContent(/^À boire/);
    expect(chip.textContent).not.toMatch(/À point/);
  });

  it('FEAT-119-AC4: the journal writes the felt step with its source « selon votre dégustation »', () => {
    render(<TastingCard note={note} onView={() => {}} onEdit={() => {}} onDelete={() => {}} />);
    expect(screen.getByTestId('maturity-step-tasting')).toHaveTextContent('À boire · selon votre dégustation');
  });
});
