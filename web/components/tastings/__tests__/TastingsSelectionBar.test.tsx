import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MAX_BULK_TASTINGS } from '@shared/tastings';
import { frenchT } from '@/lib/products/__tests__/i18n';

const i18n = vi.hoisted(() => ({ t: (key: string) => key }));
beforeAll(async () => {
  i18n.t = await frenchT();
});
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: i18n.t, i18n: { language: 'fr' } }) }));

import { TastingsSelectionBar } from '../TastingsSelectionBar';

// Review of #1076 (M1): beyond what one request takes, "Supprimer" is
// unavailable and says why, instead of a generic error from the server.
describe('TastingsSelectionBar — the bound of a bulk delete (FEAT-113)', () => {
  it(`FEAT-113: up to ${MAX_BULK_TASTINGS} tastings, Supprimer is available and no reason is shown`, () => {
    const onDelete = vi.fn();
    render(<TastingsSelectionBar count={MAX_BULK_TASTINGS} onDelete={onDelete} onCancel={() => {}} />);

    const button = screen.getByRole('button', { name: 'Supprimer' });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText(/à la fois/)).toBeNull();
    fireEvent.click(button);
    expect(onDelete).toHaveBeenCalled();
  });

  it(`FEAT-113: beyond ${MAX_BULK_TASTINGS} tastings, Supprimer is unavailable and the bar says how many to untick`, () => {
    const onDelete = vi.fn();
    render(<TastingsSelectionBar count={MAX_BULK_TASTINGS + 3} onDelete={onDelete} onCancel={() => {}} />);

    const button = screen.getByRole('button', { name: 'Supprimer' });
    expect(button).toBeDisabled();
    const reason = screen.getByText(`Au plus ${MAX_BULK_TASTINGS} dégustations à la fois : décochez-en 3.`);
    expect(button).toHaveAttribute('aria-describedby', reason.id);
    fireEvent.click(button);
    expect(onDelete).not.toHaveBeenCalled();
  });
});
