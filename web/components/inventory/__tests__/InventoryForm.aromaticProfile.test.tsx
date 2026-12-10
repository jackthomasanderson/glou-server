import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { frenchT } from '@/lib/products/__tests__/i18n';

let t: Awaited<ReturnType<typeof frenchT>>;
beforeAll(async () => { t = await frenchT(); });

vi.mock('@/hooks/useCellars', () => ({ useCellars: () => ({ data: [] }) }));
vi.mock('@/hooks/useCollections', () => ({ useCollections: () => ({ data: [] }) }));
vi.mock('@/hooks/useKnownWine', () => ({ useKnownWine: () => [] }));
vi.mock('@/hooks/useExpertMode', () => ({ useExpertMode: () => false }));
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@/lib/toast', () => ({ notifyError: vi.fn() }));
vi.mock('@/lib/search/client', () => ({ searchClient: { searchImages: vi.fn(async () => []), saveImageFromUrl: vi.fn() } }));
vi.mock('../ItemImageSection', () => ({ ItemImageSection: () => null }));
vi.mock('../ProductAutocomplete', () => ({
  ProductAutocomplete: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="Nom" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
// #961: the Region field reads the cellar's regions (react-query); a plain input here.
vi.mock('../RegionAutocomplete', () => ({
  RegionAutocomplete: ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
    <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock('../ProducerAutocomplete', () => ({
  ProducerAutocomplete: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="Producteur" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import { InventoryForm } from '../InventoryForm';


// FEAT-121 (AC15): behind « Afficher plus », the aromatic profile is open to wines and
// sparkling, as it is to spirits; a text of more than 500 characters is refused.
const mountForm = (category: 'wine' | 'sparkling' | 'spirit' | 'cigar', onSubmit = vi.fn()) => {
  render(<InventoryForm open defaultCategory={category} onSubmit={onSubmit} onClose={() => {}} t={(key, opts) => t(key, opts)} />);
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: t('actions.showMore') }));
  return { dialog, onSubmit };
};

describe('InventoryForm — aromatic profile (FEAT-121)', () => {
  it.each(['wine', 'sparkling', 'spirit'] as const)('FEAT-121-AC15: the field is there for %s', (category) => {
    const { dialog } = mountForm(category);
    expect(within(dialog).getByLabelText('Profil aromatique')).toBeInTheDocument();
  });

  it('FEAT-121-AC15: a cigar has none', () => {
    const { dialog } = mountForm('cigar');
    expect(within(dialog).queryByLabelText('Profil aromatique')).toBeNull();
  });

  it('FEAT-121-AC15: a profile of more than 500 characters is refused, 500 are kept', () => {
    const { dialog, onSubmit } = mountForm('wine');
    fireEvent.change(within(dialog).getByLabelText('Nom'), { target: { value: 'Cuvée X' } });
    fireEvent.change(within(dialog).getByLabelText('Producteur'), { target: { value: 'Domaine Y' } });
    const profile = within(dialog).getByLabelText('Profil aromatique') as HTMLInputElement;

    fireEvent.change(profile, { target: { value: 'a'.repeat(501) } });
    expect(profile).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(within(dialog).getByTestId('inventory-form-submit'));
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(profile, { target: { value: 'a'.repeat(500) } });
    fireEvent.click(within(dialog).getByTestId('inventory-form-submit'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].aromaticProfile).toHaveLength(500);
  });
});
