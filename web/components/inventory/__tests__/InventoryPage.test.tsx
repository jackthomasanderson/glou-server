import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { frenchT } from '@/lib/products/__tests__/i18n';

let t: Awaited<ReturnType<typeof frenchT>>;
beforeAll(async () => {
  t = await frenchT();
  // HeroUI's tab cursor measures the tab list; jsdom has no ResizeObserver.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => t(key, o), i18n: { language: 'fr' } }) }));
vi.mock('@/components/ui/MainLayout', () => ({
  MainLayout: ({ children, crumb }: { children: React.ReactNode; crumb?: string }) => (
    <div data-testid="layout" data-crumb={crumb ?? ''}>{children}</div>
  ),
}));
let mockCategory: string | null = null;
const replace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(mockCategory ? `category=${mockCategory}` : ''),
}));
// FEAT-116: the dashboard says whether the page shows its empty state.
// null: the list was not read (loading, in error), so the dashboard says nothing.
const page = vi.hoisted(() => ({ empty: false as boolean | null }));
// #1084: the dashboard hands « Ajouter » over to the header.
const add = vi.hoisted(() => ({ onPress: vi.fn(), isDisabled: false }));
vi.mock('../InventoryDashboard', () => ({
  InventoryDashboard: ({ onEmptyChange, onImport, onAddActionChange }: {
    onEmptyChange?: (empty: boolean) => void;
    onImport?: () => void;
    onAddActionChange?: (action: { label: string; onPress: () => void; testId?: string; isDisabled?: boolean } | undefined) => void;
  }) => {
    useEffect(() => { if (page.empty !== null) onEmptyChange?.(page.empty); }, [onEmptyChange]);
    useEffect(() => {
      onAddActionChange?.({ label: 'Ajouter', onPress: add.onPress, testId: 'inventory-add-button', isDisabled: add.isDisabled });
      return () => onAddActionChange?.(undefined);
    }, [onAddActionChange]);
    return <div data-testid="dashboard"><button type="button" onClick={onImport}>empty-state import</button></div>;
  },
}));
vi.mock('@/components/import/ImportFileDialog', () => ({
  ImportFileDialog: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div data-testid="import-dialog" /> : null),
}));
const network = vi.hoisted(() => ({ reachable: true }));
vi.mock('@/hooks/useConnectivity', () => ({ useConnectivity: () => network.reachable }));
vi.mock('../InventoryTrash', () => ({ InventoryTrash: () => <div data-testid="trash" /> }));

import { InventoryPage } from '../InventoryPage';

// #701: the bottles and cigars pages share the page header; the tabs sit
// under the title, and the trash has its own breadcrumb step / tab title.
describe('InventoryPage (#701)', () => {
  it('shows the page title above the inventory / trash tabs', () => {
    render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
    const h1 = screen.getByRole('heading', { level: 1, name: t('nav.bottles') });
    const tablist = screen.getByRole('tablist');
    expect(h1.compareDocumentPosition(tablist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('titles the cigars page', () => {
    render(<InventoryPage lockedCategories={['cigar']} />);
    expect(screen.getByRole('heading', { level: 1, name: t('nav.cigars') })).toBeInTheDocument();
  });

  it('names the trash in the breadcrumb and the browser tab once it is open', () => {
    render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
    expect(screen.getByTestId('layout')).toHaveAttribute('data-crumb', '');
    fireEvent.click(screen.getByRole('tab', { name: t('inventory.tabs.trash') }));
    expect(screen.getByTestId('trash')).toBeInTheDocument();
    expect(screen.getByTestId('layout')).toHaveAttribute('data-crumb', t('inventory.tabs.trash'));
  });

  it.each([['wine', 'nav.wines'], ['sparkling', 'nav.sparkling'], ['spirit', 'nav.spirits']])(
    '#503: the title follows the %s category',
    (category, key) => {
      mockCategory = category;
      render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
      mockCategory = null;
      expect(screen.getByRole('heading', { level: 1, name: t(key) })).toBeInTheDocument();
    },
  );

  it('#1042: /bottles?category=cigar goes to the cigars page', () => {
    mockCategory = 'cigar';
    render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
    mockCategory = null;
    expect(replace).toHaveBeenCalledWith('/cigars');
  });

  it('#1042: the cigars page itself does not redirect', () => {
    replace.mockClear();
    mockCategory = 'cigar';
    render(<InventoryPage lockedCategories={['cigar']} />);
    mockCategory = null;
    expect(replace).not.toHaveBeenCalled();
  });
});

// FEAT-116 (#1044, ux-ui.md §3.0): « Importer un fichier » in the header of a
// page that has bottles or cigars; none while the page shows its empty state.
describe('InventoryPage header — « Importer un fichier » (FEAT-116)', () => {
  it.each([[['wine', 'sparkling', 'spirit']], [['cigar']]])('FEAT-116-AC2: a page with wines (%s) opens the import from its header', async (locked) => {
    page.empty = false;
    render(<InventoryPage lockedCategories={locked} />);
    fireEvent.click(await screen.findByTestId('import-file-header'));
    expect(screen.getByTestId('import-dialog')).toBeInTheDocument();
  });

  it('FEAT-116-AC2: on a phone, « Plus d\'actions » holds « Inventaire physique » and « Importer un fichier »', async () => {
    page.empty = false;
    render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
    fireEvent.click(await screen.findByRole('button', { name: t('importFile.moreActions') }));
    await waitFor(() => expect(screen.getByRole('menuitem', { name: t('importFile.button') })).toBeInTheDocument());
    expect(screen.getByRole('menuitem', { name: t('inventoryCount.accessButton') })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: t('importFile.button') }));
    expect(screen.getByTestId('import-dialog')).toBeInTheDocument();
  });

  it('FEAT-116: an empty page leaves the header without action, its empty state opening the import', () => {
    page.empty = true;
    render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
    expect(screen.queryByTestId('import-file-header')).toBeNull();
    expect(screen.queryByText(t('inventoryCount.accessButton'))).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'empty-state import' }));
    expect(screen.getByTestId('import-dialog')).toBeInTheDocument();
    page.empty = false;
  });

  it('FEAT-116: a list not read (loading, in error) keeps the header\'s actions, « Comptage » included', async () => {
    page.empty = null;
    render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
    expect(await screen.findByTestId('import-file-header')).toBeInTheDocument();
    expect(screen.getByText(t('inventoryCount.accessButton'))).toBeInTheDocument();
    page.empty = false;
  });

  it('FEAT-116-AC6: offline, the header\'s import stays in view, unavailable, with the reason', async () => {
    page.empty = false;
    network.reachable = false;
    render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
    const button = await screen.findByTestId('import-file-header');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(t('importFile.offline'))).toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.queryByTestId('import-dialog')).toBeNull();
    network.reachable = true;
  });
});

// #1084 (ux-ui.md §3.0): « Ajouter » is the header's last action, at its right
// edge — a labelled button from `sm`, the round one below — and leaves the toolbar.
describe('InventoryPage header — « Ajouter » (#1084)', () => {
  it.each([[['wine', 'sparkling', 'spirit']], [['cigar']]])('is the last action of the header (%s)', async (locked) => {
    page.empty = false;
    render(<InventoryPage lockedCategories={locked} />);
    const addButton = await screen.findByTestId('inventory-add-button');
    const fab = screen.getByTestId('inventory-add-button-fab');
    const actions = addButton.parentElement!;
    expect(actions.lastElementChild).toBe(fab);
    expect(addButton.nextElementSibling).toBe(fab);
    // After « Inventaire physique » and « Importer un fichier ».
    const importButton = screen.getByTestId('import-file-header');
    expect(importButton.compareDocumentPosition(addButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(t('inventoryCount.accessButton')).compareDocumentPosition(addButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(addButton);
    expect(add.onPress).toHaveBeenCalledTimes(1);
    add.onPress.mockClear();
  });

  it('is labelled from sm up, round below', async () => {
    page.empty = false;
    render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
    expect(await screen.findByTestId('inventory-add-button')).toHaveClass('hidden', 'sm:flex');
    expect(screen.getByTestId('inventory-add-button-fab')).toHaveClass('sm:hidden');
    expect(screen.getByTestId('inventory-add-button-fab')).toHaveAttribute('aria-label', 'Ajouter');
  });

  it('is absent while the page shows its empty state, whose own « Ajouter » is the only one', () => {
    page.empty = true;
    render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
    expect(screen.queryByTestId('inventory-add-button')).toBeNull();
    expect(screen.queryByTestId('inventory-add-button-fab')).toBeNull();
    page.empty = false;
  });

  it('is absent from the trash tab', async () => {
    page.empty = false;
    render(<InventoryPage lockedCategories={['wine', 'sparkling', 'spirit']} />);
    await screen.findByTestId('inventory-add-button');
    fireEvent.click(screen.getByRole('tab', { name: t('inventory.tabs.trash') }));
    await waitFor(() => expect(screen.queryByTestId('inventory-add-button')).toBeNull());
  });
});
