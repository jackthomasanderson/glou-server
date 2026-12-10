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
const matchingIds = vi.hoisted(() => vi.fn<(search?: string) => Promise<string[]>>(async () => []));
// The real batching (FEAT-117), each request answered by `bulkDelete.mutateAsync`.
vi.mock('@/hooks/useTastings', async () => {
  const { useBatchedAction } = await import('@/hooks/useBatchedAction');
  const { toBatches } = await import('@/lib/bulk/batches');
  return {
    useTastings: (...args: Parameters<typeof useTastings>) => useTastings(...args),
    useDeleteTasting: () => singleDelete,
    useBulkDeleteTastings: () => useBatchedAction<string[], string[], unknown>({
      split: (ids) => toBatches(ids, 500),
      send: (batch) => bulkDelete.mutateAsync(batch),
      sizeOf: (batch) => batch.length,
      onSettled: () => {},
    }),
    fetchMatchingTastingIds: (search?: string) => matchingIds(search),
  };
});
vi.mock('@/hooks/usePageSize', () => ({ usePageSize: () => [3, vi.fn()] }));
vi.mock('@/hooks/useConnectivity', () => ({ useConnectivity: () => true }));
vi.mock('@/components/ui/PageSizeToggle', () => ({ PageSizeToggle: () => null }));
vi.mock('../TastingForm', () => ({ TastingForm: () => null }));
vi.mock('../TastingDetailDrawer', () => ({
  TastingDetailDrawer: ({ note: viewed, open }: { note: TastingNote | null; open: boolean }) =>
    open && viewed ? <div data-testid="tasting-detail">{viewed.id}</div> : null,
}));
// The dialog itself is ConfirmDialog's own (tested on its own): here, what it says and does.
vi.mock('@/components/ui/ConfirmDialog', () => ({
  ConfirmDialog: ({ isOpen, title, message, confirmLabel, onConfirm, onClose, children }: {
    isOpen: boolean; title: ReactNode; message?: ReactNode; confirmLabel: ReactNode; onConfirm: () => void; onClose: () => void; children?: ReactNode;
  }) => isOpen ? (
    <div role="dialog" aria-label="confirm">
      <h2>{title}</h2>
      <p>{message}</p>
      {children}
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
  matchingIds.mockReset();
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

describe('TastingsDashboard — select all (FEAT-117)', () => {
  const press = (name: string | RegExp) => fireEvent.click(within(selectionBar()).getByRole('button', { name }));
  const confirmDelete = () => within(screen.getByRole('dialog', { name: 'confirm' })).getByRole('button', { name: 'Supprimer' });

  it('FEAT-117-AC3: the page, then the 4 matching the journal on every page; the confirmation says 4 and the 4 are deleted', async () => {
    matchingIds.mockResolvedValue(['a', 'b', 'c', 'd']);
    bulkDelete.mutateAsync.mockResolvedValue({ deleted: 4, notFound: 0 });
    render(<TastingsDashboard />);
    enterSelection();

    press('Tout sélectionner sur la page');
    expect(selectionBar()).toHaveTextContent('Les 3 de cette page sont sélectionnées.');
    await act(async () => { press('Sélectionner les 4 qui correspondent aux filtres'); });

    expect(matchingIds).toHaveBeenCalledWith(undefined);
    expect(screen.getByTestId('selection-count')).toHaveTextContent('4 sélectionnées, toutes celles qui correspondent aux filtres');
    fireEvent.click(deleteSelected());
    expect(screen.getByRole('dialog', { name: 'confirm' })).toHaveTextContent('Supprimer 4 dégustations ?');
    await act(async () => { fireEvent.click(confirmDelete()); });

    expect([...bulkDelete.mutateAsync.mock.calls[0][0]].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(screen.queryByRole('region', { name: 'Dégustations sélectionnées' })).toBeNull();
  });

  it('FEAT-117-AC3: 1 200 matching: no limit, deleted in batches; an interruption says how many and relaunches the rest', async () => {
    journal.total = 1200;
    const all = Array.from({ length: 1200 }, (_, i) => `t${i}`);
    matchingIds.mockResolvedValue(all);
    let calls = 0;
    bulkDelete.mutateAsync.mockImplementation(async (batch: string[]) => {
      calls += 1;
      if (calls === 2) throw new Error('Network Error');
      return { deleted: batch.length, notFound: 0 };
    });
    render(<TastingsDashboard />);
    enterSelection();
    press('Tout sélectionner sur la page');
    await act(async () => { press(/^Sélectionner les 1\s200 qui correspondent aux filtres$/); });
    expect(screen.getByTestId('selection-count')).toHaveTextContent(/^1\s200 sélectionnées/);
    expect(screen.queryByText(/Au plus/)).toBeNull();

    fireEvent.click(deleteSelected());
    expect(screen.getByRole('dialog', { name: 'confirm' })).toHaveTextContent(/Supprimer 1\s200 dégustations/);
    await act(async () => { fireEvent.click(confirmDelete()); });

    const dialog = screen.getByRole('dialog', { name: 'confirm' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/Interrompu : 500 dégustations sur 1\s200 supprimées\./);
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Relancer le reste' })); });

    const sent = bulkDelete.mutateAsync.mock.calls.map(([batch]) => batch as string[]);
    expect(sent.map((batch) => batch.length)).toEqual([500, 500, 500, 200]);
    expect([...sent[0], ...sent[2], ...sent[3]].sort()).toEqual([...all].sort());
    expect(screen.queryByRole('dialog', { name: 'confirm' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Dégustations sélectionnées' })).toBeNull();
  });

  it('FEAT-117-AC3: 1 200 matching: the confirmation shows the progress "x / 1 200" while the batches are deleted', async () => {
    journal.total = 1200;
    matchingIds.mockResolvedValue(Array.from({ length: 1200 }, (_, i) => `t${i}`));
    const release: Array<() => void> = [];
    bulkDelete.mutateAsync.mockImplementation((batch: string[]) => new Promise((resolve) => {
      release.push(() => resolve({ deleted: batch.length, notFound: 0 }));
    }));
    render(<TastingsDashboard />);
    enterSelection();
    press('Tout sélectionner sur la page');
    await act(async () => { press(/^Sélectionner les 1\s200 qui correspondent aux filtres$/); });
    fireEvent.click(deleteSelected());
    await act(async () => { fireEvent.click(confirmDelete()); });

    const dialog = () => screen.getByRole('dialog', { name: 'confirm' });
    expect(within(dialog()).getByTestId('batch-progress')).toHaveTextContent(/0 \/ 1\s200/);
    await act(async () => { release.shift()?.(); });
    expect(within(dialog()).getByTestId('batch-progress')).toHaveTextContent(/500 \/ 1\s200/);
    await act(async () => { release.shift()?.(); });
    expect(within(dialog()).getByTestId('batch-progress')).toHaveTextContent(/1\s000 \/ 1\s200/);
    await act(async () => { release.shift()?.(); });

    expect(screen.queryByRole('dialog', { name: 'confirm' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Dégustations sélectionnées' })).toBeNull();
  });

  it('FEAT-117-AC5: a search after selecting every match empties the selection, the mode stays', async () => {
    matchingIds.mockResolvedValue(['a', 'b', 'c', 'd']);
    vi.useFakeTimers();
    render(<TastingsDashboard />);
    enterSelection();
    press('Tout sélectionner sur la page');
    await act(async () => { press('Sélectionner les 4 qui correspondent aux filtres'); });
    expect(selectionBar()).toHaveTextContent('4 sélectionnées');

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Zeta' } });
    await act(async () => { vi.advanceTimersByTime(400); });

    expect(screen.getByTestId('selection-count')).toHaveTextContent('Sélection effacée, 0 sélectionnée');
    expect(selectionBar()).toBeInTheDocument();
  });

  it('FEAT-117-AC6: "Effacer la sélection" gives 0, the mode stays; leaving and coming back, nothing is ticked', async () => {
    matchingIds.mockResolvedValue(['a', 'b', 'c', 'd']);
    render(<TastingsDashboard />);
    enterSelection();
    press('Tout sélectionner sur la page');
    await act(async () => { press('Sélectionner les 4 qui correspondent aux filtres'); });

    press('Effacer la sélection');
    expect(selectionBar()).toHaveTextContent('0 sélectionnée');

    press('Annuler');
    enterSelection();
    expect(selectionBar()).toHaveTextContent('0 sélectionnée');
    for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked();
  });
});
