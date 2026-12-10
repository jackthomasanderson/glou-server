import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { frenchT } from '@/lib/products/__tests__/i18n';

// FEAT-118 (#1045, ux-ui.md §10.4.1): the add form starts from the cellar
// last chosen on this device (one memory for the bottles, one for the
// cigars), an ordinary starting value; the context (the cellar's page) wins.

let t: Awaited<ReturnType<typeof frenchT>>;
beforeAll(async () => { t = await frenchT(); });

const cellars = vi.hoisted(() => ({
  list: [] as { id: string; name: string }[],
}));
vi.mock('@/hooks/useCellars', () => ({ useCellars: () => ({ data: cellars.list }) }));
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
import { rememberLastCellar } from '@/lib/inventory/lastCellar';
import type { InventoryCategory, InventoryItem } from '@/lib/inventory/types';

const GARAGE = { id: 'garage', name: 'Garage' };
const KITCHEN = { id: 'kitchen', name: 'Cuisine' };
const WINE_CELLAR = { id: 'wine-cellar', name: 'Cave à vin' };
const HUMIDOR = { id: 'humidor', name: 'Humidor' };

beforeEach(() => {
  window.localStorage.clear();
  cellars.list = [GARAGE, KITCHEN, WINE_CELLAR, HUMIDOR];
});

function draw(props: { defaultCategory?: InventoryCategory; defaultCellarId?: string; remembersCellar?: boolean; initialValues?: Partial<InventoryItem> } = {}) {
  const onSubmit = vi.fn();
  const view = render(
    <InventoryForm
      open
      remembersCellar={props.remembersCellar ?? true}
      defaultCategory={props.defaultCategory}
      defaultCellarId={props.defaultCellarId}
      initialValues={props.initialValues}
      onSubmit={onSubmit}
      onClose={() => {}}
      t={(key, opts) => t(key, opts)}
    />,
  );
  const dialog = screen.getByRole('dialog');
  const cellarField = () => within(dialog).getByRole('button', { name: /Caves/ });
  const submitWine = () => {
    fireEvent.change(within(dialog).getByLabelText('Nom'), { target: { value: 'Cuvée X' } });
    fireEvent.change(within(dialog).getByLabelText('Producteur'), { target: { value: 'Domaine Y' } });
    fireEvent.click(within(dialog).getByTestId('inventory-form-submit'));
    return onSubmit.mock.calls.at(-1)?.[0] as Partial<InventoryItem>;
  };
  return { dialog, cellarField, submitWine, onSubmit, view };
}

async function pickCellar(cellarField: () => HTMLElement, name: string) {
  fireEvent.click(cellarField());
  const option = (await screen.findAllByRole('option')).find((o) => o.textContent === name) as HTMLElement;
  fireEvent.click(option);
}

describe('FEAT-118 InventoryForm — the last cellar chosen on this device', () => {
  it('FEAT-118-AC1 the add form opens on the cellar of the last add, and sends it', () => {
    rememberLastCellar('bottles', 'garage');
    const { cellarField, submitWine } = draw();
    expect(cellarField()).toHaveTextContent('Garage');
    expect(submitWine()).toMatchObject({ cellarId: 'garage' });
  });

  it('FEAT-118-AC1 an ordinary value: no "last used" mention, read as the field\'s value', () => {
    rememberLastCellar('bottles', 'garage');
    const { dialog, cellarField } = draw();
    expect(cellarField()).toHaveTextContent('Garage');
    expect(cellarField()).toHaveAccessibleName(/Garage/);
    expect(within(dialog).queryByText(/derni[eè]re/i)).toBeNull();
  });

  it('FEAT-118-AC3 the member picks another cellar: that one is sent', async () => {
    rememberLastCellar('bottles', 'garage');
    const { cellarField, submitWine } = draw();
    await pickCellar(cellarField, 'Cuisine');
    expect(cellarField()).toHaveTextContent('Cuisine');
    expect(submitWine()).toMatchObject({ cellarId: 'kitchen' });
  });

  it('FEAT-118-AC4 opened from a cellar\'s page, that cellar wins over the memory', () => {
    rememberLastCellar('bottles', 'garage');
    const { cellarField, submitWine } = draw({ defaultCellarId: 'wine-cellar' });
    expect(cellarField()).toHaveTextContent('Cave à vin');
    expect(submitWine()).toMatchObject({ cellarId: 'wine-cellar' });
  });

  it('FEAT-118-AC5 a remembered cellar now gone: "Aucune cave", no error, another one can be picked', async () => {
    rememberLastCellar('bottles', 'garage');
    cellars.list = [KITCHEN, HUMIDOR];
    const { dialog, cellarField, submitWine } = draw();
    expect(cellarField()).toHaveTextContent('Aucune cave');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await pickCellar(cellarField, 'Cuisine');
    expect(submitWine()).toMatchObject({ cellarId: 'kitchen' });
  });

  it('FEAT-118-AC6 nothing remembered on this device: "Aucune cave", and the cellar field is left as before', () => {
    const { cellarField, submitWine } = draw();
    expect(cellarField()).toHaveTextContent('Aucune cave');
    expect(submitWine()).not.toHaveProperty('cellarId');
  });

  it('FEAT-118-AC7 the cigars\' page offers the last humidor, the bottles\' memory untouched', () => {
    rememberLastCellar('bottles', 'garage');
    rememberLastCellar('cigars', 'humidor');
    const { cellarField } = draw({ defaultCategory: 'cigar' });
    expect(cellarField()).toHaveTextContent('Humidor');
  });

  it('FEAT-118-AC7 switching the category in the form follows the memory of its kind while the field is untouched', () => {
    rememberLastCellar('bottles', 'garage');
    rememberLastCellar('cigars', 'humidor');
    const { dialog, cellarField } = draw();
    expect(cellarField()).toHaveTextContent('Garage');
    fireEvent.click(within(within(dialog).getByRole('group', { name: 'Catégorie' })).getByText('Cigare'));
    expect(cellarField()).toHaveTextContent('Humidor');
  });

  it('FEAT-118-AC7 "Aucune cave" remembered for the bottles is offered and sent as such', () => {
    rememberLastCellar('bottles', null);
    rememberLastCellar('cigars', 'humidor');
    const { cellarField, submitWine } = draw();
    expect(cellarField()).toHaveTextContent('Aucune cave');
    expect(submitWine()).toMatchObject({ cellarId: null });
  });

  it('a form that does not remember (the scan, the first-run wizard) keeps its own start', () => {
    rememberLastCellar('bottles', 'garage');
    const { cellarField, submitWine } = draw({ remembersCellar: false });
    expect(cellarField()).toHaveTextContent('Aucune cave');
    expect(submitWine()).not.toHaveProperty('cellarId');
  });
});
