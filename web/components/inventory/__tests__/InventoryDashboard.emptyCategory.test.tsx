import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { frenchT } from '@/lib/products/__tests__/i18n';
import { product } from '@/lib/products/__tests__/factories';

let t: Awaited<ReturnType<typeof frenchT>>;
beforeAll(async () => {
  t = await frenchT();
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
});

const push = vi.fn();
const router = { push, replace: vi.fn() };
let params = new URLSearchParams('category=wine');
let products: unknown[] = [];
vi.mock('next/navigation', () => ({
  useSearchParams: () => params,
  useRouter: () => router,
  usePathname: () => '/bottles',
}));
// #637: a `dynamic` component downloads its code when it first renders; the stub counts renders.
const lazyRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock('next/dynamic', () => ({
  default: () => (props: { open?: boolean; defaultCategory?: string }) => {
    lazyRenders.count += 1;
    return props.open ? <div data-testid="form" data-category={props.defaultCategory ?? ''} /> : null;
  },
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => t(key, o), i18n: { language: 'fr' } }) }));
// FEAT-116: the empty page's « Importer un fichier » needs the network.
const network = vi.hoisted(() => ({ reachable: true }));
vi.mock('@/hooks/useConnectivity', () => ({ useConnectivity: () => network.reachable }));
vi.mock('@/hooks/useHasMounted', () => ({ useHasMounted: () => true }));
vi.mock('@/hooks/useInventory', () => ({
  useInventory: () => ({ data: [] }),
  useInventoryTruncated: () => false,
  useBulkUpdateInventoryItem: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/useProducts', () => ({
  useProducts: () => ({ data: products, isLoading: false, isError: false, refetch: vi.fn(), isRefetching: false }),
  useProductsTruncated: () => false,
  useTrashProduct: () => ({ mutate: vi.fn() }),
  useRestoreProduct: () => ({ mutate: vi.fn() }),
}));
vi.mock('@/hooks/useCellars', () => ({ useCellars: () => ({ data: [] }) }));
vi.mock('@/hooks/useCollections', () => ({ useCollections: () => ({ data: [] }) }));
vi.mock('@/hooks/useCreateFromForm', () => ({ useCreateFromForm: () => ({ create: vi.fn(), isPending: false }) }));
vi.mock('@/hooks/useOfflineSync', () => ({ useOfflineSync: () => ({ queue: [] }) }));
vi.mock('@/hooks/useScan', () => ({ useScanAvailability: () => false }));
vi.mock('@/hooks/useViewMode', () => ({ useViewMode: () => ['grid', vi.fn()] }));
vi.mock('@/hooks/usePageSize', () => ({ usePageSize: () => [24, vi.fn()] }));
vi.mock('@/lib/toast', () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));
vi.mock('@/components/ui/ViewToggle', () => ({ ViewToggle: () => null }));
vi.mock('@/components/ui/PageSizeToggle', () => ({ PageSizeToggle: () => null }));
vi.mock('../InventoryFilterBar', () => ({
  InventoryFilterBar: ({ hasActiveFilters }: { hasActiveFilters: boolean }) => <div data-testid="filter-bar" data-active={String(hasActiveFilters)} />,
  InventoryFilterToggleButton: () => null,
}));
vi.mock('../InventoryBulkBar', () => ({ InventoryBulkBar: () => null, InventoryBulkToggleButton: () => null }));
vi.mock('../BulkWinesDialog', () => ({ BulkWinesDialog: () => null }));
vi.mock('../InventoryGridView', () => ({ InventoryGridView: () => null }));
vi.mock('../InventoryListView', () => ({ InventoryListView: () => null }));
vi.mock('../InventoryStatsLine', () => ({ InventoryStatsLine: () => null }));
vi.mock('../InventoryBanners', () => ({ InventoryBanners: () => null }));
vi.mock('../TrashWineDialog', () => ({ TrashWineDialog: () => null }));
vi.mock('../InventoryCard', () => ({ InventoryCardSkeleton: () => null }));
vi.mock('../InventoryListRow', () => ({ InventoryListRowSkeleton: () => null }));
vi.mock('@heroui/react', () => ({
  Button: ({ children, onPress, ...rest }: { children?: ReactNode; onPress?: () => void; 'aria-disabled'?: boolean; 'aria-describedby'?: string }) => (
    <button type="button" onClick={onPress} data-testid={(rest as Record<string, string>)['data-testid']}
      aria-disabled={rest['aria-disabled']} aria-describedby={rest['aria-describedby']}>{children}</button>
  ),
  Chip: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));

import { InventoryDashboard } from '../InventoryDashboard';

const wrap = (ui: ReactNode) => render(ui);

// #503: "?category=wine" is the page, not a filter.
describe('an empty category page (#503)', () => {
  it('offers to add a wine instead of "no result for these filters"', () => {
    params = new URLSearchParams('category=wine');
    products = [];
    wrap(<InventoryDashboard t={t as never} lockedCategories={['wine', 'sparkling', 'spirit']} />);
    expect(screen.getByText(t('inventory.noCategory_wine'))).toBeInTheDocument();
    expect(screen.queryByText(t('inventory.resetFilters'))).toBeNull();
    for (const bar of screen.getAllByTestId('filter-bar')) expect(bar).toHaveAttribute('data-active', 'false');
    fireEvent.click(screen.getByRole('button', { name: t('inventory.add') }));
    expect(screen.getByTestId('form')).toHaveAttribute('data-category', 'wine');
  });

  // #840: the cellar holds wines, but no sparkling one.
  it('an empty Sparkling page in a cellar of red wines says so and offers to add one', () => {
    params = new URLSearchParams('category=sparkling');
    products = [product({ category: 'wine', color: 'red' })];
    wrap(<InventoryDashboard t={t as never} lockedCategories={['wine', 'sparkling', 'spirit']} />);
    expect(screen.getByText(t('inventory.noCategory_sparkling'))).toBeInTheDocument();
    expect(screen.queryByText(t('inventory.noResultsFilters'))).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('inventory.add') }));
    expect(screen.getByTestId('form')).toHaveAttribute('data-category', 'sparkling');
  });

  it('links to all bottles', () => {
    params = new URLSearchParams('category=spirit');
    products = [];
    wrap(<InventoryDashboard t={t as never} lockedCategories={['wine', 'sparkling', 'spirit']} />);
    fireEvent.click(screen.getByTestId('see-all-bottles'));
    expect(push).toHaveBeenCalledWith('/bottles');
  });
});

// #637: the form, drawer, edit dialog and scan flow are only rendered once opened.
describe('lazy dialogs (#637)', () => {
  it('renders none of them while closed, the form once "Add" is pressed', () => {
    params = new URLSearchParams('category=wine');
    products = [];
    lazyRenders.count = 0;
    wrap(<InventoryDashboard t={t as never} lockedCategories={['wine', 'sparkling', 'spirit']} />);
    expect(lazyRenders.count).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: t('inventory.add') }));
    expect(screen.getByTestId('form')).toBeInTheDocument();
  });
});

// FEAT-116 (#1044, ux-ui.md §9.3): an empty page offers to import a file next to « Ajouter ».
describe('« Importer un fichier » on an empty page (FEAT-116)', () => {
  it('FEAT-116-AC1: an empty bottles page offers it after « Ajouter », with what file to bring', () => {
    params = new URLSearchParams('');
    products = [];
    const onImport = vi.fn();
    const onEmptyChange = vi.fn();
    wrap(<InventoryDashboard t={t as never} lockedCategories={['wine', 'sparkling', 'spirit']} onImport={onImport} onEmptyChange={onEmptyChange} />);
    expect(screen.getByTestId('import-file-empty-hint')).toHaveTextContent(t('importFile.emptyHint'));
    fireEvent.click(screen.getByTestId('import-file-empty'));
    expect(onImport).toHaveBeenCalledTimes(1);
    // The header then has no action of its own (ux-ui.md §3.0).
    expect(onEmptyChange).toHaveBeenLastCalledWith(true);
  });

  it('FEAT-116-AC1: an empty category page offers it too', () => {
    params = new URLSearchParams('category=sparkling');
    products = [product({ category: 'wine', color: 'red' })];
    const onImport = vi.fn();
    wrap(<InventoryDashboard t={t as never} lockedCategories={['wine', 'sparkling', 'spirit']} onImport={onImport} />);
    fireEvent.click(screen.getByTestId('import-file-empty'));
    expect(onImport).toHaveBeenCalledTimes(1);
  });

  it('FEAT-116: the cigars page speaks of a spreadsheet, not of CellarTracker or Vivino', () => {
    params = new URLSearchParams('');
    products = [];
    wrap(<InventoryDashboard t={t as never} lockedCategories={['cigar']} onImport={vi.fn()} />);
    expect(screen.getByTestId('import-file-empty-hint')).toHaveTextContent(t('importFile.emptyHintCigars'));
  });

  it('FEAT-116-AC2: a page with wines has no empty state, its header carries the import', () => {
    params = new URLSearchParams('');
    products = [product({ category: 'wine' })];
    const onEmptyChange = vi.fn();
    wrap(<InventoryDashboard t={t as never} lockedCategories={['wine', 'sparkling', 'spirit']} onImport={vi.fn()} onEmptyChange={onEmptyChange} />);
    expect(screen.queryByTestId('import-file-empty')).toBeNull();
    expect(onEmptyChange).toHaveBeenLastCalledWith(false);
  });

  it('FEAT-116-AC6: offline, it stays in view, unavailable, saying the import needs the network', () => {
    network.reachable = false;
    params = new URLSearchParams('');
    products = [];
    const onImport = vi.fn();
    wrap(<InventoryDashboard t={t as never} lockedCategories={['wine', 'sparkling', 'spirit']} onImport={onImport} />);
    network.reachable = true;
    const button = screen.getByTestId('import-file-empty');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('import-file-empty-hint')).toHaveTextContent(t('importFile.offline'));
    expect(button).toHaveAttribute('aria-describedby', screen.getByTestId('import-file-empty-hint').id);
    fireEvent.click(button);
    expect(onImport).not.toHaveBeenCalled();
  });
});

// #1084 (ux-ui.md §3.0): « Ajouter » is the page header's, not the toolbar's.
describe('« Ajouter » handed over to the page header (#1084)', () => {
  it('leaves the toolbar of a page with wines and hands its action to the header', () => {
    params = new URLSearchParams('');
    products = [product({ category: 'wine', color: 'red' })];
    const onAddActionChange = vi.fn();
    const { unmount } = wrap(<InventoryDashboard t={t as never} lockedCategories={['wine', 'sparkling', 'spirit']} onAddActionChange={onAddActionChange} />);
    expect(screen.queryByRole('button', { name: t('inventory.add') })).toBeNull();
    expect(onAddActionChange).toHaveBeenLastCalledWith(expect.objectContaining({ label: t('inventory.add'), testId: 'inventory-add-button', isDisabled: false }));
    const { onPress } = onAddActionChange.mock.lastCall![0] as { onPress: () => void };
    act(() => onPress());
    expect(screen.getByTestId('form')).toBeInTheDocument();
    unmount();
    expect(onAddActionChange).toHaveBeenLastCalledWith(undefined);
  });
});
