import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MAX_BULK_TASTINGS } from '@shared/tastings';
import { frenchT } from '@/lib/products/__tests__/i18n';
import type { SelectAll } from '@/hooks/useSelectAll';

const i18n = vi.hoisted(() => ({ t: (key: string) => key }));
beforeAll(async () => {
  i18n.t = await frenchT();
});
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: i18n.t, i18n: { language: 'fr' } }) }));

import { TastingsSelectionBar } from '../TastingsSelectionBar';

const selectAll = (selectedCount: number): SelectAll => ({
  pageSelected: false, togglePage: vi.fn(), line: null, pageCount: 20, matchingCount: 1200, selectedCount,
  selectAllMatching: vi.fn(async () => {}), clearSelection: vi.fn(), loading: false, failed: false, allMatching: false, cleared: false,
});

// FEAT-117 (decision of 2026-12-04): no cap any more — the journal sends a
// large selection in batches. "Au plus 500…" is gone.
describe('TastingsSelectionBar — no cap (FEAT-117)', () => {
  it(`FEAT-117-AC3: 1 200 tastings (beyond the ${MAX_BULK_TASTINGS} of one request), Supprimer stays available, no limit is told`, () => {
    const onDelete = vi.fn();
    render(<TastingsSelectionBar count={1200} selectAll={selectAll(1200)} onDelete={onDelete} onCancel={() => {}} />);

    expect(screen.getByTestId('selection-count')).toHaveTextContent(/^1\s200 sélectionnées$/);
    const button = screen.getByRole('button', { name: 'Supprimer' });
    expect(button).toBeEnabled();
    expect(screen.queryByText(/Au plus/)).toBeNull();
    fireEvent.click(button);
    expect(onDelete).toHaveBeenCalled();
  });

  it('FEAT-113: none ticked, Supprimer is unavailable', () => {
    render(<TastingsSelectionBar count={0} selectAll={selectAll(0)} onDelete={vi.fn()} onCancel={() => {}} />);
    expect(screen.getByRole('button', { name: 'Supprimer' })).toBeDisabled();
  });
});
