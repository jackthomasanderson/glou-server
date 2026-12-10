import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { product, unit } from '@/lib/products/__tests__/factories';
import { frenchT } from '@/lib/products/__tests__/i18n';
import type { Product } from '@/lib/products/types';
import { useSelectAll } from '@/hooks/useSelectAll';

// FEAT-117 (ux-ui.md §7.4): on Bouteilles and Cigares, "Sélectionner les N qui
// correspondent aux filtres" then "Mettre à la corbeille" — wired as the
// inventory wires them: the real selection bar, select-all and bulk dialog,
// the API answered by a stubbed fetch.

let t: Awaited<ReturnType<typeof frenchT>>;
beforeAll(async () => { t = await frenchT(); });

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => t(key, options), i18n: { language: 'fr' } }),
}));
vi.mock('@/lib/toast', () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));
vi.mock('@/hooks/useConnectivity', () => ({ useConnectivity: () => true }));
vi.mock('@/hooks/useCellars', () => ({ useCellars: () => ({ data: [] }) }));
// The bulk edit dialog (lazy): not opened here.
vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('@/components/ui/ResponsiveModal', () => ({
  ResponsiveModal: ({ isOpen, children }: { isOpen?: boolean; children?: ReactNode }) =>
    isOpen ? <div role="dialog" aria-label="bulk-wines">{children}</div> : null,
}));
vi.mock('@heroui/react', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ModalContent: ({ children }: { children?: ReactNode | ((onClose: () => void) => ReactNode) }) => (
    <>{typeof children === 'function' ? children(() => {}) : children}</>
  ),
  ModalHeader: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  ModalBody: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  ModalFooter: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

import { InventoryBulkBar } from '../InventoryBulkBar';
import { BulkWinesDialog, type BulkWinesActionName } from '../BulkWinesDialog';

let sent: string[][];
beforeEach(() => {
  sent = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(init!.body as string) as { productIds: string[] };
    sent.push(body.productIds);
    return new Response(JSON.stringify({ data: { wines: body.productIds.length, units: body.productIds.length * 2 } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

/** 142 wines (or cigar references) matching the search, 2 in the cellar each; 20 a page. */
const matching: Product[] = Array.from({ length: 142 }, (_, i) =>
  product({ id: `w${i}`, name: `Vin ${i}`, items: [unit({ productId: `w${i}`, quantity: 2 })] }));
const PAGE = 20;

function Screen({ cigars }: { cigars: boolean }) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [action, setAction] = useState<BulkWinesActionName | null>(null);
  const selectAll = useSelectAll({
    selectedIds, setSelectedIds,
    pageIds: matching.slice(0, PAGE).map((wine) => wine.id),
    matchingCount: matching.length,
    filterKey: 'search',
    loadMatchingIds: () => matching.map((wine) => wine.id),
  });
  return (
    <>
      <InventoryBulkBar
        t={(key, options) => t(key, options)}
        bulkMode
        selectedIds={selectedIds}
        isBulkDialogOpen={false}
        onOpenDialog={vi.fn()}
        onCloseDialog={vi.fn()}
        onApply={vi.fn()}
        isSubmitting={false}
        onWinesAction={setAction}
        cigars={cigars}
        selectAll={selectAll}
        onExit={vi.fn()}
      />
      <BulkWinesDialog
        action={action}
        products={matching}
        selectedIds={selectedIds}
        cigars={cigars}
        onClose={() => setAction(null)}
        onDone={() => setAction(null)}
      />
    </>
  );
}

describe('InventoryBulkBar — every match, then "Mettre à la corbeille" (FEAT-117)', () => {
  it.each([
    { page: 'Bouteilles', cigars: false, region: 'Vins sélectionnés', counted: 'sélectionnés', summary: '142 vins, 284 bouteilles' },
    { page: 'Cigares', cigars: true, region: 'Références sélectionnées', counted: 'sélectionnées', summary: '142 références, 284 cigares' },
  ])('FEAT-117-AC2: on $page, after "Sélectionner les 142", the trash confirms "$summary", not the page of 20, and sends the 142', async ({ cigars, region, counted, summary }) => {
    render(<QueryClientProvider client={new QueryClient()}><Screen cigars={cigars} /></QueryClientProvider>);
    const bar = () => screen.getByRole('region', { name: region });

    fireEvent.click(within(bar()).getByRole('button', { name: 'Tout sélectionner sur la page' }));
    expect(screen.getByTestId('selection-count')).toHaveTextContent(new RegExp(`^20 ${counted}$`));
    await act(async () => {
      fireEvent.click(within(bar()).getByRole('button', { name: 'Sélectionner les 142 qui correspondent aux filtres' }));
    });
    expect(screen.getByTestId('selection-count')).toHaveTextContent(new RegExp(`^142 ${counted}`));

    fireEvent.click(screen.getByTestId('bulk-actions-menu'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mettre à la corbeille' }));

    const dialog = screen.getByRole('dialog', { name: 'bulk-wines' });
    expect(within(dialog).getByTestId('bulk-wines-summary')).toHaveTextContent(new RegExp(`^${summary}$`));
    fireEvent.click(within(dialog).getByRole('button', { name: t('bulkWines.trash.confirm', { context: cigars ? 'cigar' : undefined }) }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'bulk-wines' })).toBeNull());
    expect(sent.flat()).toEqual(matching.map((wine) => wine.id));
  });
});
