import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type React from 'react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { product, unit } from '@/lib/products/__tests__/factories';
import { frenchT } from '@/lib/products/__tests__/i18n';
import type { ProductDetailView } from '@/lib/products/types';
import type { Proposal } from '@/lib/enrichment/client';

// FEAT-121 in the drawer of a wine: the curve's origin kept (AC13), the
// aromatic profile shown (AC15), a photo from Vivino stored by Glou (AC6).

let t: Awaited<ReturnType<typeof frenchT>>;
beforeAll(async () => { t = await frenchT(); });

vi.mock('react-i18next', async (original) => ({
  ...(await original<object>()),
  useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => t(key, options), i18n: { language: 'fr' } }),
}));

let detail: ProductDetailView | undefined;
const updateProduct = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useProducts', () => ({
  productDetailKey: (id: string) => ['inventory', 'product', id],
  useProductDetail: () => ({ data: detail, isLoading: false, isError: false, refetch: vi.fn(), isRefetching: false }),
  useProductMovements: () => ({ data: undefined, isError: false }),
  useUpdateProduct: () => ({ mutateAsync: updateProduct, isPending: false }),
}));
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@/lib/toast', () => ({ notifySuccess: vi.fn(), notifyError: vi.fn(), notifyUndoable: vi.fn() }));
vi.mock('@/hooks/useCellars', () => ({
  useCellars: () => ({ data: [{ id: 'garage', name: 'Garage' }] }),
  useRemoveSlot: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/useInventory', () => ({
  useUpdateInventoryItem: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteInventoryItem: () => ({ mutate: vi.fn(), isPending: false }),
  useRollbackField: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false }),
}));
vi.mock('@/hooks/useAlerts', () => ({ useToggleAlertPause: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock('@/hooks/useConnectivity', () => ({ useConnectivity: () => true }));
vi.mock('@/components/collections/CollectionPickerInline', () => ({ CollectionPickerInline: () => null }));
vi.mock('@/components/tastings/TastingForm', () => ({ TastingForm: () => null }));
vi.mock('../QrCodeModal', () => ({ QrCodeModal: () => null }));
vi.mock('@heroui/react', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Tooltip: ({ children }: { children?: ReactNode }) => children,
  Drawer: ({ isOpen, children }: { isOpen: boolean; children: ReactNode }) => (isOpen ? <div role="dialog">{children}</div> : null),
  DrawerContent: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
// Vivino switched on; its answer and the stored photo are set by the test.
vi.mock('@/hooks/useEnrichmentSources', () => ({ useEnrichmentSources: () => new Set(['vivino']) }));
const client = vi.hoisted(() => ({ status: vi.fn(), lookup: vi.fn(), storePhoto: vi.fn() }));
vi.mock('@/lib/enrichment/client', async (original) => ({
  ...(await original<typeof import('@/lib/enrichment/client')>()),
  enrichmentClient: client,
}));

import { FamilyDrawer as Drawer } from '../FamilyDrawer';

let queryClient = new QueryClient();
const FamilyDrawer = (props: React.ComponentProps<typeof Drawer>) => (
  <QueryClientProvider client={queryClient}><Drawer {...props} /></QueryClientProvider>
);
const detailOf = (over: Partial<ProductDetailView>): ProductDetailView =>
  ({ ...product(), tastings: [], history: [], items: [unit({ quantity: 2 })], ...over }) as ProductDetailView;

beforeEach(() => { vi.clearAllMocks(); queryClient = new QueryClient(); });

describe('FamilyDrawer — FEAT-121', () => {
  it.each([
    [{ curveShape: 'BELL', fieldSources: { curveShape: 'maturity_reference' } }, 'référence de cave'],
    [{ curveShape: 'BELL', fieldSources: { curveShape: 'manual' } }, 'réglage manuel'],
    [{ curveShape: 'BELL', fieldSources: {} }, 'réglage manuel'],
  ] as const)('FEAT-121-AC13: the curve tells its origin from the provenance of its field (%j → %s)', (over, origin) => {
    detail = detailOf({ peakMaturityFrom: 2025, peakMaturityTo: 2035, ...over } as Partial<ProductDetailView>);
    render(<FamilyDrawer productId="p1" onClose={() => {}} />);
    const label = screen.getByText('Courbe de consommation');
    const card = label.closest('div')!.parentElement!;
    expect(card).toHaveTextContent(`— ${origin}`);
    expect(screen.queryByText(/verrouill|locked/i)).toBeNull();
  });

  it('#1135: the drinking window and the grapes received from Vivino say « selon Vivino », those typed say nothing', () => {
    const origin = { source: 'enrichment', provider: 'vivino', url: 'https://www.vivino.com/w/1' };
    detail = detailOf({
      peakMaturityFrom: 2020, peakMaturityTo: 2035, grapeVarieties: ['Cabernet Sauvignon'],
      fieldSources: { peakMaturityFrom: origin, peakMaturityTo: origin, grapeVarieties: origin },
    } as Partial<ProductDetailView>);
    const { unmount } = render(<FamilyDrawer productId="p1" onClose={() => {}} />);
    const cardOf = (text: RegExp) => screen.getByText(text).closest('div')!.parentElement!;
    for (const card of [cardOf(/2020 – 2035/), cardOf(/Cabernet Sauvignon/)]) {
      expect(card.querySelector('[data-testid="field-source-enrichment-vivino"]')).toHaveAttribute('href', origin.url);
    }
    unmount();

    detail = detailOf({ peakMaturityFrom: 2020, peakMaturityTo: 2035, grapeVarieties: ['Merlot'], fieldSources: {} } as Partial<ProductDetailView>);
    render(<FamilyDrawer productId="p1" onClose={() => {}} />);
    expect(screen.getByText('Merlot')).toBeInTheDocument();
    expect(screen.queryByTestId('field-source-enrichment-vivino')).toBeNull();
  });

  it.each(['wine', 'sparkling'] as const)('FEAT-121-AC15: the drawer of a %s shows its aromatic profile', (category) => {
    detail = detailOf({ category, aromaticProfile: 'Fruits noirs, Boisé' });
    render(<FamilyDrawer productId="p1" onClose={() => {}} />);
    const sheet = screen.getByTestId('family-sheet');
    expect(sheet).toHaveTextContent('Profil aromatique');
    expect(sheet).toHaveTextContent('Fruits noirs, Boisé');
  });

  it('FEAT-121-AC6: the photo checked is stored by Glou and shown from there; no image is loaded from vivino.com', async () => {
    const proposal: Proposal = {
      source: 'vivino', sourceUrl: 'https://www.vivino.com/w/1', siteName: 'Vivino', readAt: '2026-12-09T10:00:00.000Z',
      fields: {}, photo: { url: 'https://images.vivino.com/thumbs/p.png' },
    };
    client.lookup.mockResolvedValue(proposal);
    client.storePhoto.mockResolvedValue('/uploads/enrichment/p.png');
    updateProduct.mockResolvedValue(undefined);
    const hostsLoaded = () => [...document.querySelectorAll('img')].map((img) => new URL(img.getAttribute('src') ?? '', 'https://glou.example').hostname);

    detail = detailOf({ photoUrl: null });
    const { rerender } = render(<FamilyDrawer productId="p1" onClose={() => {}} onEdit={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Compléter depuis Vivino' }));
    const row = await screen.findByTestId('review-row-photo');
    expect(within(row).getByRole('checkbox')).toBeChecked();
    expect(hostsLoaded().every((host) => host === 'glou.example')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^Appliquer/ }));

    await waitFor(() => expect(updateProduct).toHaveBeenCalledTimes(1));
    expect(client.storePhoto).toHaveBeenCalledWith('vivino', proposal.photo!.url);
    const { patch } = updateProduct.mock.calls[0][0];
    expect(patch.photoUrl).toBe('/uploads/enrichment/p.png');
    expect(patch.fieldSources.photoUrl).toMatchObject({ provider: 'vivino', url: proposal.sourceUrl });

    // The sheet saved, the drawer shows the photo stored by Glou.
    detail = detailOf({ photoUrl: patch.photoUrl, fieldSources: patch.fieldSources });
    rerender(<FamilyDrawer productId="p1" onClose={() => {}} onEdit={() => {}} />);
    expect(screen.getByRole('img', { name: 'Cuvée X' })).toHaveAttribute('src', '/uploads/enrichment/p.png');
    expect(hostsLoaded().every((host) => host === 'glou.example')).toBe(true);
  });
});
