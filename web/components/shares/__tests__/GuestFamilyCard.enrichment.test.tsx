import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { frenchT } from '@/lib/products/__tests__/i18n';
import { guestFamilies } from '@/lib/shares/guestFamilies';
import type { GuestItem } from '@/lib/shares/types';

// FEAT-121 (AC10, AC14): a guest reads what Vivino said of a wine, read
// only, and has no « Compléter » button — even with both sources switched on.

let t: Awaited<ReturnType<typeof frenchT>>;
beforeAll(async () => { t = await frenchT(); });

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => t(key, options), i18n: { language: 'fr' } }),
}));
vi.mock('@/lib/toast', () => ({ notifySuccess: vi.fn(), notifyError: vi.fn(), notifyUndoable: vi.fn() }));
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@/hooks/useEnrichmentSources', () => ({ useEnrichmentSources: () => new Set(['vivino', 'link']) }));

import { GuestFamilyCard } from '../GuestFamilyCard';

const T = '2026-10-02T00:00:00.000Z';
const origin = { source: 'enrichment', provider: 'vivino', url: 'https://www.vivino.com/w/1' };
const META = { writeCellarIds: ['garage'], cellars: [{ id: 'garage', name: 'Garage' }] };
const copy: GuestItem = {
  id: 'b1', productId: 'p1', name: 'Talbot', producer: 'Château Talbot', category: 'wine', vintage: 2018,
  quantity: 2, isOpened: false, fillLevel: null, cellarId: 'garage', createdAt: T, updatedAt: T,
  vivinoRating: 4.2, vivinoRatingCount: 1234, vivinoRatingReadAt: '2026-12-04T10:00:00.000Z',
  seenPrice: 18, seenPriceCurrency: 'EUR', seenPriceReadAt: '2026-12-04T10:00:00.000Z',
  vivinoTaste: { structure: { intensity: 0.9 }, flavorGroups: ['oak'] }, vivinoTasteReadAt: '2026-12-04T10:00:00.000Z',
  fieldSources: { vivinoRating: origin, seenPrice: origin, vivinoTaste: origin },
};

function draw() {
  const [family] = guestFamilies([copy]);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <GuestFamilyCard family={family} token="tok" meta={META} onNoteTasting={vi.fn()} onLinkGone={vi.fn()} onDrunk={vi.fn()} />
    </QueryClientProvider>,
  );
}

const text = (element: HTMLElement) => (element.textContent ?? '').replace(/[  ]/g, ' ');

describe('GuestFamilyCard — what a source read (FEAT-121)', () => {
  it('FEAT-121-AC10: the guest reads the Vivino rating and the price seen with « selon Vivino » and its link, and has no button to complete', () => {
    draw();
    const block = screen.getByTestId('on-vivino');
    expect(text(block)).toContain('4,2 / 5 · 1 234 avis');
    expect(text(block)).toContain('18,00 €');
    expect(within(block).getByTestId('field-source-enrichment-vivino')).toHaveAttribute('href', origin.url);
    expect(screen.queryByRole('button', { name: 'Compléter depuis Vivino' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Compléter depuis un lien' })).toBeNull();
    expect(screen.queryByTestId('enrichment-section')).toBeNull();
  });

  it('FEAT-121-AC14: the guest reads « Goût selon Vivino », read only', () => {
    draw();
    const block = screen.getByTestId('vivino-taste');
    expect(text(block)).toContain('Corps : très puissant');
    expect(text(block)).toContain('Boisé');
    expect(within(block).getByTestId('field-source-enrichment-vivino')).toHaveAttribute('href', origin.url);
    // Nothing in it can be changed.
    expect(within(block).queryAllByRole('button')).toHaveLength(0);
    expect(within(block).queryAllByRole('textbox')).toHaveLength(0);
    expect(within(block).queryAllByRole('slider')).toHaveLength(0);
  });
});
