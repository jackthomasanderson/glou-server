import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { frenchT } from '@/lib/products/__tests__/i18n';
import { useSelectAll } from '@/hooks/useSelectAll';

const i18n = vi.hoisted(() => ({ t: ((key: string) => key) as (key: string, options?: Record<string, unknown>) => string }));
beforeAll(async () => {
  i18n.t = await frenchT();
});
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: i18n.t, i18n: { language: 'fr' } }) }));

import { SelectionBar, type SelectionUnit } from '../SelectionBar';

// FEAT-117 (ux-ui.md §7.4): the bar of a selection mode, against the real
// useSelectAll over a list of `matching` results, `page` of them shown.

const ids = (count: number) => Array.from({ length: count }, (_, i) => `w${i + 1}`);

function Screen({ matching, page, unit = 'wine', filterKey = '', load }: {
  matching: number; page: number; unit?: SelectionUnit; filterKey?: string; load?: () => Promise<string[]>;
}) {
  const all = ids(matching);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectAll = useSelectAll({
    selectedIds, setSelectedIds, pageIds: all.slice(0, page), matchingCount: matching, filterKey,
    loadMatchingIds: load ?? (() => all),
  });
  const counter = unit === 'tasting'
    ? i18n.t('tastings.selection.selected', { count: selectedIds.size })
    : i18n.t('bulk.selected', { count: selectedIds.size });
  return (
    <>
      <button type="button" onClick={() => setSelectedIds((prev) => new Set([...prev, 'w1']))}>tick w1</button>
      <SelectionBar
        regionLabel="Vins sélectionnés"
        counter={counter}
        unit={unit}
        selectAll={selectAll}
        onExit={() => {}}
        action={<button type="button">Actions groupées</button>}
      />
    </>
  );
}

const bar = () => screen.getByRole('region', { name: 'Vins sélectionnés' });
const count = () => screen.getByTestId('selection-count');
const press = (name: string | RegExp) => fireEvent.click(within(bar()).getByRole('button', { name }));

describe('SelectionBar (FEAT-117)', () => {
  it('FEAT-117-AC1: "Tout sélectionner sur la page" ticks the 20 cards and becomes "Désélectionner la page", which unticks them', () => {
    render(<Screen matching={20} page={20} />);
    expect(count()).toHaveTextContent('0 sélectionné');

    press('Tout sélectionner sur la page');
    expect(count()).toHaveTextContent('20 sélectionnés');
    expect(within(bar()).getByRole('button', { name: 'Désélectionner la page' })).toBeInTheDocument();

    press('Désélectionner la page');
    expect(count()).toHaveTextContent('0 sélectionné');
    expect(within(bar()).getByRole('button', { name: 'Tout sélectionner sur la page' })).toBeInTheDocument();
  });

  it('FEAT-117-AC2: the page of 20 ticked out of 142 offers them; pressed, the count is 142 and the line says so', async () => {
    render(<Screen matching={142} page={20} />);
    press('Tout sélectionner sur la page');

    const line = screen.getByTestId('select-all-line');
    expect(line).toHaveTextContent('Les 20 de cette page sont sélectionnés.');
    press('Sélectionner les 142 qui correspondent aux filtres');

    await waitFor(() => expect(count()).toHaveTextContent('142 sélectionnés'));
    expect(screen.getByTestId('select-all-line')).toHaveTextContent('Les 142 qui correspondent aux filtres sont sélectionnés.');
    expect(within(bar()).getByRole('button', { name: 'Effacer la sélection' })).toBeInTheDocument();
  });

  it('FEAT-117-AC2: on Cigares the line and the announcement count references', async () => {
    render(<Screen matching={142} page={20} unit="cigar" />);
    press('Tout sélectionner sur la page');
    expect(screen.getByTestId('select-all-line')).toHaveTextContent('Les 20 de cette page sont sélectionnées.');
    press('Sélectionner les 142 qui correspondent aux filtres');
    await waitFor(() => expect(screen.getByTestId('select-all-line')).toHaveTextContent('Les 142 qui correspondent aux filtres sont sélectionnées.'));
    expect(count()).toHaveTextContent('142');
    expect(count()).toHaveTextContent(', toutes celles qui correspondent aux filtres');
  });

  it('FEAT-117-AC2: in the journal the line agrees with tastings', async () => {
    render(<Screen matching={73} page={20} unit="tasting" />);
    press('Tout sélectionner sur la page');
    expect(screen.getByTestId('select-all-line')).toHaveTextContent('Les 20 de cette page sont sélectionnées.');
    press('Sélectionner les 73 qui correspondent aux filtres');
    await waitFor(() => expect(count()).toHaveTextContent('73 sélectionnées, toutes celles qui correspondent aux filtres'));
  });

  it('FEAT-117-AC3: shows the loading while the matches are fetched, then the count "1 200"; a failure is told, the selection unchanged', async () => {
    let answer: (value: string[]) => void = () => {};
    let fail: (error: Error) => void = () => {};
    const load = vi.fn(() => new Promise<string[]>((resolve, reject) => { answer = resolve; fail = reject; }));
    render(<Screen matching={1200} page={20} unit="tasting" load={load} />);
    press('Tout sélectionner sur la page');

    press(/^Sélectionner les 1\s200 qui correspondent aux filtres$/);
    expect(within(bar()).getByRole('status')).toHaveTextContent('Récupération');
    await act(async () => { fail(new Error('Network Error')); });
    expect(within(bar()).getByRole('alert')).toHaveTextContent('la sélection n\'a pas changé');
    expect(count()).toHaveTextContent('20 sélectionnées');

    press(/^Sélectionner les 1\s200 qui correspondent aux filtres$/);
    await act(async () => { answer(ids(1200)); });
    expect(count()).toHaveTextContent(/^1\s200 sélectionnées/);
    expect(within(bar()).queryByRole('alert')).toBeNull();
  });

  it('FEAT-117-AC4: 12 results on a page of 20, the page ticked: no line "Sélectionner les N…"', () => {
    render(<Screen matching={12} page={20} />);
    press('Tout sélectionner sur la page');
    expect(count()).toHaveTextContent('12 sélectionnés');
    expect(screen.queryByTestId('select-all-line')).toBeNull();
  });

  it('FEAT-117-AC5: a filter change after selecting every match: 0, announced "Sélection effacée, 0 sélectionné"', async () => {
    const { rerender } = render(<Screen matching={142} page={20} filterKey="a" />);
    press('Tout sélectionner sur la page');
    press('Sélectionner les 142 qui correspondent aux filtres');
    await waitFor(() => expect(count()).toHaveTextContent('142 sélectionnés'));

    rerender(<Screen matching={142} page={20} filterKey="b" />);

    expect(count()).toHaveTextContent('Sélection effacée, 0 sélectionné');
    expect(count()).toHaveAttribute('aria-live', 'polite');
  });

  it('FEAT-117-AC6: "Effacer la sélection" gives 0 and keeps the bar (the selection mode)', async () => {
    render(<Screen matching={142} page={20} />);
    press('Tout sélectionner sur la page');
    press('Sélectionner les 142 qui correspondent aux filtres');
    await waitFor(() => expect(count()).toHaveTextContent('142 sélectionnés'));

    press('Effacer la sélection');

    expect(count()).toHaveTextContent('0 sélectionné');
    expect(bar()).toBeInTheDocument();
    expect(screen.queryByTestId('select-all-line')).toBeNull();
  });

  it('FEAT-117-AC8: the count is announced politely, the focus goes to "Effacer la sélection", then back to the page button', async () => {
    render(<Screen matching={142} page={20} />);
    const pageButton = within(bar()).getByRole('button', { name: 'Tout sélectionner sur la page' });
    pageButton.focus();
    fireEvent.click(pageButton);
    expect(document.activeElement).toBe(pageButton);
    expect(count()).toHaveAttribute('aria-live', 'polite');

    press('Sélectionner les 142 qui correspondent aux filtres');
    await waitFor(() => expect(count()).toHaveTextContent('142 sélectionnés, tous ceux qui correspondent aux filtres'));
    expect(document.activeElement).toBe(within(bar()).getByRole('button', { name: 'Effacer la sélection' }));

    press('Effacer la sélection');
    expect(document.activeElement).toBe(pageButton);
  });

  it('FEAT-117-AC8: the line follows "Tout sélectionner sur la page" in the reading order', () => {
    render(<Screen matching={142} page={20} />);
    press('Tout sélectionner sur la page');
    const pageButton = within(bar()).getByRole('button', { name: 'Désélectionner la page' });
    const line = screen.getByTestId('select-all-line');
    expect(pageButton.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('FEAT-117-AC7: every button of the bar and of the line is 44 px high at least, its label wrapping rather than cut', () => {
    render(<Screen matching={142} page={20} />);
    press('Tout sélectionner sur la page');
    for (const button of within(bar()).getAllByRole('button').filter((b) => b.textContent !== 'Actions groupées')) {
      expect(button.className).toContain('min-h-11');
      expect(button.className).toContain('whitespace-normal');
    }
  });
});
