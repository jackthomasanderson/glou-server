import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { frenchT } from '@/lib/products/__tests__/i18n';
import type { TastingNote } from '@/lib/tastings/types';

// FEAT-113: the journal's selection mode — tick tastings on several pages
// and searches, then delete them at once after a confirmation.

const i18n = vi.hoisted(() => ({ t: (key: string) => key }));
beforeAll(async () => {
  i18n.t = await frenchT();
});
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: i18n.t, i18n: { language: 'fr' } }) }));

const note = (id: string, name: string) => ({
  id, userId: 'u1', tastedAt: '2026-11-01T00:00:00.000Z', rating: 4,
  product: { id: `p-${id}`, name, producer: 'Domaine', category: 'wine' },
}) as unknown as TastingNote;

// Three tastings a page: A, B, C on page 1, D on page 2; "Zeta" finds E alone.
const PAGES: Record<number, TastingNote[]> = { 1: [note('a', 'Cuvée A'), note('b', 'Cuvée B'), note('c', 'Cuvée C')], 2: [note('d', 'Cuvée D')] };
const SEARCHED = [note('e', 'Zeta')];
const journal = { total: 4 };
const useTastings = vi.fn((page: number, limit: number, _itemId?: string, search?: string) => ({
  data: search
    ? { notes: SEARCHED, total: 1, page: 1, limit }
    : { notes: journal.total > 3 ? PAGES[page] ?? [] : page === 1 ? PAGES[1] : [], total: journal.total, page, limit },
  isLoading: false, isError: false, error: null, refetch: vi.fn(), isRefetching: false,
}));
const bulkDelete = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));
const singleDelete = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));
vi.mock('@/hooks/useTastings', () => ({
  useTastings: (...args: Parameters<typeof useTastings>) => useTastings(...args),
  useDeleteTasting: () => singleDelete,
  useBulkDeleteTastings: () => bulkDelete,
}));
vi.mock('@/hooks/usePageSize', () => ({ usePageSize: () => [3, vi.fn()] }));
vi.mock('@/components/ui/PageSizeToggle', () => ({ PageSizeToggle: () => null }));
vi.mock('../TastingForm', () => ({ TastingForm: () => null }));
vi.mock('../TastingDetailDrawer', () => ({
  TastingDetailDrawer: ({ note: viewed, open }: { note: TastingNote | null; open: boolean }) =>
    open && viewed ? <div data-testid="tasting-detail">{viewed.id}</div> : null,
}));
// The dialog itself is ConfirmDialog's own (tested on its own): here, what it says and does.
vi.mock('@/components/ui/ConfirmDialog', () => ({
  ConfirmDialog: ({ isOpen, title, message, confirmLabel, onConfirm, onClose }: {
    isOpen: boolean; title: ReactNode; message?: ReactNode; confirmLabel: ReactNode; onConfirm: () => void; onClose: () => void;
  }) => isOpen ? (
    <div role="dialog" aria-label="confirm">
      <h2>{title}</h2>
      <p>{message}</p>
      <button type="button" onClick={onClose}>Annuler</button>
      <button type="button" onClick={onConfirm}>{confirmLabel}</button>
    </div>
  ) : null,
}));

import { TastingsDashboard } from '../TastingsDashboard';

const selectionBar = () => screen.getByRole('region', { name: 'Dégustations sélectionnées' });
const deleteSelected = () => within(selectionBar()).getByRole('button', { name: 'Supprimer' });
// The box names the wine and the day, so two tastings of a wine are told apart.
const tick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Sélectionner la dégustation de ${name} — Domaine du 01/11/2026` }));
const enterSelection = () => fireEvent.click(screen.getByRole('button', { name: 'Sélectionner' }));

beforeEach(() => {
  vi.useRealTimers();
  bulkDelete.mutateAsync.mockReset();
  singleDelete.mutateAsync.mockReset();
  useTastings.mockClear();
  journal.total = 4;
});

describe('TastingsDashboard — selection mode (FEAT-113)', () => {
  it('FEAT-113-AC1: three tastings ticked read "3 sélectionnées" and enable Supprimer; none, Supprimer is inactive', () => {
    render(<TastingsDashboard />);
    enterSelection();

    expect(selectionBar()).toHaveTextContent('0 sélectionnée');
    expect(deleteSelected()).toBeDisabled();

    tick('Cuvée A');
    tick('Cuvée B');
    tick('Cuvée C');

    expect(selectionBar()).toHaveTextContent('3 sélectionnées');
    expect(deleteSelected()).toBeEnabled();
  });

  it('FEAT-113-AC1: in selection mode a click on a card ticks it instead of opening it', () => {
    render(<TastingsDashboard />);
    enterSelection();

    fireEvent.click(screen.getAllByTestId('tasting-card-title')[0]);

    expect(screen.queryByTestId('tasting-detail')).toBeNull();
    expect(selectionBar()).toHaveTextContent('1 sélectionnée');
    expect(screen.getByRole('checkbox', { name: /Cuvée A/ })).toBeChecked();

    fireEvent.click(screen.getAllByTestId('tasting-card-title')[0]);
    expect(selectionBar()).toHaveTextContent('0 sélectionnée');
  });

  it('FEAT-113-AC2: keeps the selection across pages and searches, and deletes all of it after confirming the exact number', async () => {
    bulkDelete.mutateAsync.mockResolvedValue({ deleted: 3, notFound: 0 });
    vi.useFakeTimers();
    render(<TastingsDashboard />);
    enterSelection();
    tick('Cuvée A');
    tick('Cuvée B');
    fireEvent.click(screen.getByRole('button', { name: 'Page suivante' }));
    tick('Cuvée D');
    expect(selectionBar()).toHaveTextContent('3 sélectionnées');

    // A search, then back to the whole journal: the selection is still there.
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Zeta' } });
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(screen.getByRole('checkbox', { name: /Zeta/ })).not.toBeChecked();
    expect(selectionBar()).toHaveTextContent('3 sélectionnées');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(screen.getByRole('checkbox', { name: /Cuvée A/ })).toBeChecked();
    vi.useRealTimers();

    fireEvent.click(deleteSelected());
    const dialog = screen.getByRole('dialog', { name: 'confirm' });
    expect(dialog).toHaveTextContent('Supprimer 3 dégustations ?');
    expect(dialog).toHaveTextContent('Ces 3 dégustations seront supprimées définitivement');

    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer' })); });

    expect(bulkDelete.mutateAsync).toHaveBeenCalledTimes(1);
    expect([...bulkDelete.mutateAsync.mock.calls[0][0]].sort()).toEqual(['a', 'b', 'd']);
    // Done: the dialog and the selection mode close.
    expect(screen.queryByRole('dialog', { name: 'confirm' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Dégustations sélectionnées' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('FEAT-113-AC3: cancelling the confirmation deletes nothing and keeps the selection', () => {
    render(<TastingsDashboard />);
    enterSelection();
    tick('Cuvée A');
    tick('Cuvée B');
    tick('Cuvée C');

    fireEvent.click(deleteSelected());
    fireEvent.click(within(screen.getByRole('dialog', { name: 'confirm' })).getByRole('button', { name: 'Annuler' }));

    expect(bulkDelete.mutateAsync).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'confirm' })).toBeNull();
    expect(selectionBar()).toHaveTextContent('3 sélectionnées');
    for (const name of ['Cuvée A', 'Cuvée B', 'Cuvée C']) {
      expect(screen.getByRole('checkbox', { name: new RegExp(name) })).toBeChecked();
    }
  });

  it('FEAT-113: a failed delete keeps the dialog, the selection mode and the selection', async () => {
    bulkDelete.mutateAsync.mockRejectedValue(new Error('offline'));
    render(<TastingsDashboard />);
    enterSelection();
    tick('Cuvée A');

    fireEvent.click(deleteSelected());
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { name: 'confirm' })).getByRole('button', { name: 'Supprimer' }));
    });

    expect(screen.getByRole('dialog', { name: 'confirm' })).toBeInTheDocument();
    expect(selectionBar()).toHaveTextContent('1 sélectionnée');
  });

  it('FEAT-113-AC5: leaving the selection mode empties the selection, and a click on a card opens the tasting again', () => {
    render(<TastingsDashboard />);
    enterSelection();
    tick('Cuvée A');
    tick('Cuvée B');

    // Review of #1076 (M2): the floating bar has its own way out, still on screen when the toolbar has scrolled away.
    fireEvent.click(within(selectionBar()).getByRole('button', { name: 'Annuler' }));

    expect(screen.queryByRole('region', { name: 'Dégustations sélectionnées' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getAllByTestId('tasting-card-title')[0]);
    expect(screen.getByTestId('tasting-detail')).toHaveTextContent('a');

    enterSelection();
    expect(selectionBar()).toHaveTextContent('0 sélectionnée');
  });

  it('FEAT-113: after deleting the whole last page, shows the last page left', async () => {
    bulkDelete.mutateAsync.mockImplementation(async () => {
      journal.total = 3;
      return { deleted: 1, notFound: 0 };
    });
    render(<TastingsDashboard />);
    fireEvent.click(screen.getByRole('button', { name: 'Page suivante' }));
    enterSelection();
    tick('Cuvée D');

    fireEvent.click(deleteSelected());
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { name: 'confirm' })).getByRole('button', { name: 'Supprimer' }));
    });

    expect(screen.getAllByTestId('tasting-card-title').map((title) => title.textContent)).toEqual([
      'Cuvée A — Domaine', 'Cuvée B — Domaine', 'Cuvée C — Domaine',
    ]);
  });

  // Review of #1076 (I1): a tasting deleted alone from its card leaves the selection.
  it('FEAT-113: a tasting deleted from its own card in selection mode leaves the selection', async () => {
    singleDelete.mutateAsync.mockResolvedValue(undefined);
    bulkDelete.mutateAsync.mockResolvedValue({ deleted: 2, notFound: 0 });
    render(<TastingsDashboard />);
    enterSelection();
    tick('Cuvée A');
    tick('Cuvée B');
    tick('Cuvée C');

    const cardA = screen.getAllByTestId('tasting-card-title')[0].closest('[data-selected]') as HTMLElement;
    fireEvent.click(within(cardA).getByRole('button', { name: 'Supprimer' }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { name: 'confirm' })).getByRole('button', { name: 'Supprimer' }));
    });

    expect(singleDelete.mutateAsync).toHaveBeenCalledWith('a');
    expect(selectionBar()).toHaveTextContent('2 sélectionnées');
    fireEvent.click(deleteSelected());
    expect(screen.getByRole('dialog', { name: 'confirm' })).toHaveTextContent('Supprimer 2 dégustations ?');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog', { name: 'confirm' })).getByRole('button', { name: 'Supprimer' }));
    });
    expect([...bulkDelete.mutateAsync.mock.calls[0][0]].sort()).toEqual(['b', 'c']);
  });

  it("FEAT-113-AC5: the toolbar's Annuler leaves the selection mode too, emptying the selection", () => {
    render(<TastingsDashboard />);
    enterSelection();
    tick('Cuvée A');

    // The toolbar's toggle comes first in the page, the bar's button after it.
    fireEvent.click(screen.getAllByRole('button', { name: 'Annuler' })[0]);

    expect(screen.queryByRole('region', { name: 'Dégustations sélectionnées' })).toBeNull();
    enterSelection();
    expect(selectionBar()).toHaveTextContent('0 sélectionnée');
  });
});
