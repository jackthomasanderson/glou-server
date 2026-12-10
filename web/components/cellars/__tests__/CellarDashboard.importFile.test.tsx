import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { frenchT } from '@/lib/products/__tests__/i18n';

// FEAT-116 (#1044, ux-ui.md §9.3): a member without a cellar can import a
// file from the cellars page: the cellars it names are created by the import.

let t: Awaited<ReturnType<typeof frenchT>>;
beforeAll(async () => {
  t = await frenchT();
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => t(key, o), i18n: { language: 'fr' } }) }));
// Stable across renders, as Next's are: the page syncs its filters with the address.
const nav = vi.hoisted(() => ({ router: { push: () => {}, replace: () => {} }, params: new URLSearchParams('') }));
vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  useSearchParams: () => nav.params,
  usePathname: () => '/cellars',
}));
let cellars: unknown[] = [];
const mutation = vi.hoisted(() => ({ mutate: () => {}, isPending: false }));
vi.mock('../../../hooks/useCellars', () => ({
  useCellars: () => ({ data: cellars, isLoading: false, isError: false, refetch: vi.fn(), isRefetching: false }),
  useCreateCellar: () => mutation,
  useUpdateCellar: () => mutation,
  useDeleteCellar: () => mutation,
}));
const view = vi.hoisted(() => ['grid', () => {}] as const);
vi.mock('@/hooks/useViewMode', () => ({ useViewMode: () => view }));
vi.mock('@/hooks/useExpertMode', () => ({ useExpertMode: () => false }));
vi.mock('@/components/ui/ViewToggle', () => ({ ViewToggle: () => null }));
vi.mock('@/components/import/ImportFileDialog', () => ({
  ImportFileDialog: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div data-testid="import-dialog" /> : null),
}));
const network = vi.hoisted(() => ({ reachable: true }));
vi.mock('@/hooks/useConnectivity', () => ({ useConnectivity: () => network.reachable }));

import { CellarDashboard } from '../CellarDashboard';

describe('cellars page without a cellar — « Importer un fichier » (FEAT-116)', () => {
  it('FEAT-116-AC3: offers it after « Créer une cave », saying the file can name the cellars, and opens the import', () => {
    cellars = [];
    render(<CellarDashboard />);
    expect(screen.getByTestId('import-file-empty-hint')).toHaveTextContent(t('importFile.emptyHintCellars'));
    const buttons = screen.getAllByRole('button').map((button) => button.textContent);
    expect(buttons.indexOf(t('cellars.addCellar'))).toBeLessThan(buttons.indexOf(t('importFile.button')));
    fireEvent.click(screen.getByTestId('import-file-empty'));
    expect(screen.getByTestId('import-dialog')).toBeInTheDocument();
  });

  it('FEAT-116: the page with cellars does not add it to its header', () => {
    cellars = [{ id: 'c1', name: 'Cave', type: 'VINTAGE', columns: 3, rows: 3, stats: { bottles: 0, value: 0, alerts: 0 } }];
    render(<CellarDashboard />);
    expect(screen.queryByText(t('importFile.button'))).toBeNull();
  });

  it('FEAT-116-AC6: offline, it stays in view, unavailable, with the reason in place of the help line', () => {
    cellars = [];
    network.reachable = false;
    render(<CellarDashboard />);
    network.reachable = true;
    expect(screen.getByTestId('import-file-empty')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('import-file-empty-hint')).toHaveTextContent(t('importFile.offline'));
    fireEvent.click(screen.getByTestId('import-file-empty'));
    expect(screen.queryByTestId('import-dialog')).toBeNull();
  });
});
