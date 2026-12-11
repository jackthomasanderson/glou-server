import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { frenchT } from '@/lib/products/__tests__/i18n';
import type { Proposal } from '@/lib/enrichment/client';

// FEAT-121 (ux-ui §10.16.2, §10.16.3): « Compléter la fiche » in the add form —
// offline, during the automatic lookup, and what the review writes into the form.

let t: Awaited<ReturnType<typeof frenchT>>;
beforeAll(async () => { t = await frenchT(); });

vi.mock('react-i18next', async (original) => ({
  ...(await original<object>()),
  useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => t(key, options), i18n: { language: 'fr' } }),
}));
vi.mock('@/hooks/useCellars', () => ({ useCellars: () => ({ data: [] }) }));
vi.mock('@/hooks/useCollections', () => ({
  useCollections: () => ({ data: [] }),
  useAddProductsToCollection: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRemoveProductFromCollection: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
const update = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useProducts', () => ({ useUpdateProduct: () => ({ mutateAsync: update, isPending: false }) }));
vi.mock('@/hooks/useKnownWine', () => ({ useKnownWine: () => [] }));
const expert = vi.hoisted(() => ({ value: false }));
vi.mock('@/hooks/useExpertMode', () => ({ useExpertMode: () => expert.value }));
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@/lib/toast', () => ({ notifyError: vi.fn(), notifySuccess: vi.fn() }));
vi.mock('@/lib/search/client', () => ({ searchClient: { searchImages: vi.fn(async () => []), saveImageFromUrl: vi.fn() } }));
vi.mock('../ItemImageSection', () => ({ ItemImageSection: () => null }));
vi.mock('../ProductAutocomplete', () => ({
  ProductAutocomplete: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="Nom" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock('../RegionAutocomplete', () => ({
  RegionAutocomplete: ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
    <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock('../ProducerAutocomplete', () => ({
  ProducerAutocomplete: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="Producteur" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
// Both sources switched on; the network state and the source's answers are set by the test.
vi.mock('@/hooks/useEnrichmentSources', () => ({ useEnrichmentSources: () => new Set(['vivino', 'link']) }));
const offline = vi.hoisted(() => ({ value: false }));
vi.mock('@/components/offline/OfflineBlockedButton', async (original) => ({
  ...(await original<typeof import('@/components/offline/OfflineBlockedButton')>()),
  useOfflineBlocked: () => offline.value,
}));
const client = vi.hoisted(() => ({ status: vi.fn(), lookup: vi.fn(), storePhoto: vi.fn() }));
vi.mock('@/lib/enrichment/client', async (original) => ({
  ...(await original<typeof import('@/lib/enrichment/client')>()),
  enrichmentClient: client,
}));

import { InventoryForm } from '../InventoryForm';
import { EditWineDialog } from '../EditWineDialog';
import { product } from '@/lib/products/__tests__/factories';

const proposal: Proposal = {
  source: 'vivino', sourceUrl: 'https://www.vivino.com/w/1', siteName: 'Vivino', readAt: '2026-12-09T10:00:00.000Z',
  fields: { region: 'Margaux', appellation: 'Margaux' }, vivinoRating: { rating: 4.2, ratingCount: 1234 },
};

afterEach(() => { vi.clearAllMocks(); offline.value = false; expert.value = false; vi.useRealTimers(); });

const mountForm = () => {
  const onSubmit = vi.fn();
  render(<InventoryForm open defaultCategory="wine" onSubmit={onSubmit} onClose={() => {}} t={(key, opts) => t(key, opts)} />);
  const dialog = screen.getAllByRole('dialog')[0];
  return { dialog, onSubmit };
};
const typeWine = (dialog: HTMLElement) => {
  fireEvent.change(within(dialog).getByLabelText('Nom'), { target: { value: 'Pavillon Rouge' } });
  fireEvent.change(within(dialog).getByLabelText('Producteur'), { target: { value: 'Château Margaux' } });
};
const VIVINO_KEYS = ['region', 'appellation', 'fieldSources', 'vivinoRating', 'seenPrice', 'vivinoTaste'];

describe('InventoryForm — « Compléter la fiche » (FEAT-121)', () => {
  it('FEAT-121-AC10: offline, the add form keeps both buttons, disabled, with the reason', () => {
    offline.value = true;
    const { dialog } = mountForm();
    typeWine(dialog);
    for (const name of ['Compléter depuis Vivino', 'Compléter depuis un lien']) {
      const button = within(dialog).getByRole('button', { name });
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')).toHaveTextContent('Cette recherche a besoin du réseau');
      fireEvent.click(button);
    }
    expect(within(dialog).getByTestId('enrichment-section')).toHaveTextContent('Cette recherche a besoin du réseau');
    expect(client.lookup).not.toHaveBeenCalled();
  });

  it('FEAT-121-AC4: saving while the automatic lookup is under way goes through at once, with nothing from Vivino', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    client.lookup.mockReturnValue(new Promise(() => {}));
    const { dialog, onSubmit } = mountForm();
    typeWine(dialog);
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(client.lookup).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByTestId('enrichment-auto')).toHaveTextContent("Recherche d'une fiche Vivino…");
    fireEvent.click(within(dialog).getByTestId('inventory-form-submit'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [entry] = onSubmit.mock.calls[0];
    expect(entry).toMatchObject({ name: 'Pavillon Rouge', producer: 'Château Margaux' });
    for (const key of VIVINO_KEYS) expect(entry[key] ?? undefined, key).toBeUndefined();
  });

  it('FEAT-121-AC4: a proposal found but not reviewed writes nothing into the entry saved', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    client.lookup.mockResolvedValue(proposal);
    const { dialog, onSubmit } = mountForm();
    typeWine(dialog);
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(await within(dialog).findByRole('button', { name: 'Voir les propositions' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByTestId('inventory-form-submit'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [entry] = onSubmit.mock.calls[0];
    for (const key of VIVINO_KEYS) expect(entry[key] ?? undefined, key).toBeUndefined();
  });

  it('FEAT-121-AC4: « Voir les propositions » opens the review; only the rows checked are written into the form', async () => {
    // Expert mode: the form has an Appellation field, so the review proposes it (#1141).
    expert.value = true;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    client.lookup.mockResolvedValue(proposal);
    const { dialog, onSubmit } = mountForm();
    typeWine(dialog);
    await act(() => vi.advanceTimersByTimeAsync(2100));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Voir les propositions' }));
    const appellation = await screen.findByTestId('review-row-appellation');
    // The appellation is left out, the region and the rating are kept.
    fireEvent.click(within(appellation).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /^Appliquer/ }));
    await waitFor(() => expect(screen.queryByTestId('review-count')).toBeNull());
    expect(within(dialog).getByLabelText('Région')).toHaveValue('Margaux');

    fireEvent.click(within(dialog).getByTestId('inventory-form-submit'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [entry] = onSubmit.mock.calls[0];
    expect(entry.region).toBe('Margaux');
    expect(entry.appellation ?? undefined).toBeUndefined();
    expect(entry.fieldSources.region).toMatchObject({ source: 'enrichment', provider: 'vivino', url: proposal.sourceUrl });
    expect(entry.fieldSources).not.toHaveProperty('appellation');
    expect(entry.vivinoRating).toMatchObject({ rating: 4.2, ratingCount: 1234 });
  });

  it('#1141: without expert mode the form has no Appellation field, and the review proposes none', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    client.lookup.mockResolvedValue(proposal);
    const { dialog, onSubmit } = mountForm();
    typeWine(dialog);
    await act(() => vi.advanceTimersByTimeAsync(2100));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Voir les propositions' }));
    await screen.findByTestId('review-row-region');
    expect(screen.queryByTestId('review-row-appellation')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Appliquer/ }));
    await waitFor(() => expect(screen.queryByTestId('review-count')).toBeNull());

    fireEvent.click(within(dialog).getByTestId('inventory-form-submit'));
    const [entry] = onSubmit.mock.calls[0];
    expect(entry.region).toBe('Margaux');
    expect(entry.appellation ?? undefined).toBeUndefined();
  });
});

describe('EditWineDialog — the aromatic profile of a wine (FEAT-121)', () => {
  it.each(['wine', 'sparkling'] as const)('FEAT-121-AC15: the edit form of a %s shows its profile and saves it changed', async (category) => {
    update.mockResolvedValue(product({ category, updatedAt: 'v2' }));
    render(<EditWineDialog product={product({ category, aromaticProfile: 'Boisé' })} onClose={vi.fn()} onSaved={vi.fn()} />);
    const dialog = screen.getAllByRole('dialog')[0];
    fireEvent.click(within(dialog).getByRole('button', { name: t('actions.showMore') }));
    const profile = within(dialog).getByLabelText('Profil aromatique');
    expect(profile).toHaveValue('Boisé');
    fireEvent.change(profile, { target: { value: 'Boisé, Épices' } });
    fireEvent.click(within(dialog).getByTestId('inventory-form-submit'));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0][0].patch).toMatchObject({ aromaticProfile: 'Boisé, Épices' });
  });
});
