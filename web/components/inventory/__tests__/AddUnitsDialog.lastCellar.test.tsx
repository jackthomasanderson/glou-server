import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { product, unit } from '@/lib/products/__tests__/factories';
import { frenchT } from '@/lib/products/__tests__/i18n';
import type { ProductDetailView } from '@/lib/products/types';

// FEAT-118 (#1045, ux-ui.md §10.4.1): "Ajouter des bouteilles" offers the
// cellar of the page, else that of the wine's latest line, else the cellar
// last chosen on this device — and remembers the cellar of the bottles added.

let t: Awaited<ReturnType<typeof frenchT>>;
beforeAll(async () => { t = await frenchT(); });

const mutate = vi.fn();
vi.mock('@/hooks/useProducts', () => ({ useAddUnits: () => ({ mutate, isPending: false }) }));
const cellars = vi.hoisted(() => ({ list: [] as { id: string; name: string }[] }));
vi.mock('@/hooks/useCellars', () => ({ useCellars: () => ({ data: cellars.list }) }));
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@/hooks/useConnectivity', () => ({ useConnectivity: () => true }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => t(key, o), i18n: { language: 'fr' } }) }));

import { AddUnitsAction, AddUnitsModal, cellarPageStart } from '../AddUnitsDialog';
import { rememberLastCellar, rememberedCellar } from '@/lib/inventory/lastCellar';

const wine = (items: ProductDetailView['items']) => ({ ...product({ items }), tastings: [], history: [] }) as ProductDetailView;
const cigar = (items: ProductDetailView['items']) =>
  ({ ...product({ category: 'cigar', name: 'Robusto', vintage: null, items }), tastings: [], history: [] }) as ProductDetailView;

function open(item: ProductDetailView, start?: { cellarId?: string | null }) {
  render(<AddUnitsAction product={item} start={start} />);
  fireEvent.click(screen.getByRole('button', { name: item.category === 'cigar' ? 'Ajouter des cigares' : 'Ajouter des bouteilles' }));
  const dialog = screen.getByRole('dialog');
  return { dialog, cellarField: () => within(dialog).getByRole('button', { name: /Caves/ }) };
}

const submit = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Ajouter' }));
const sentCellar = () => (mutate.mock.calls.at(-1)?.[0] as { input: { cellarId: unknown } }).input.cellarId;

beforeEach(() => {
  window.localStorage.clear();
  mutate.mockReset();
  // The add succeeds: the form closes.
  mutate.mockImplementation((_vars, options?: { onSuccess?: (write: unknown) => void }) => options?.onSuccess?.({}));
  cellars.list = [
    { id: 'garage', name: 'Garage' }, { id: 'kitchen', name: 'Cuisine' },
    { id: 'wine-cellar', name: 'Cave à vin' }, { id: 'humidor', name: 'Humidor' },
  ];
});

describe('FEAT-118 AddUnitsForm — the last cellar chosen on this device', () => {
  it('FEAT-118-AC4 a wine without any line: the remembered cellar is offered', () => {
    rememberLastCellar('bottles', 'garage');
    const { dialog, cellarField } = open(wine([]));
    expect(cellarField()).toHaveTextContent('Garage');
    submit(dialog);
    expect(sentCellar()).toBe('garage');
  });

  it('FEAT-118-AC4 a wine whose latest line is in "Cuisine": "Cuisine" wins over the memory', () => {
    rememberLastCellar('bottles', 'garage');
    const { cellarField } = open(wine([unit({ quantity: 2, cellarId: 'kitchen' })]));
    expect(cellarField()).toHaveTextContent('Cuisine');
  });

  it('FEAT-118-AC4 opened from the page of "Cave à vin": that cellar wins', () => {
    rememberLastCellar('bottles', 'garage');
    const { cellarField } = open(wine([unit({ quantity: 2, cellarId: 'kitchen' })]), cellarPageStart('wine-cellar', null));
    expect(cellarField()).toHaveTextContent('Cave à vin');
  });

  it('FEAT-118-AC4 a latest line without cellar gives no hint: the memory is offered', () => {
    rememberLastCellar('bottles', 'garage');
    const { cellarField } = open(wine([unit({ quantity: 2, cellarId: null })]));
    expect(cellarField()).toHaveTextContent('Garage');
  });

  it('FEAT-118-AC3 the cellar of the bottles added is remembered for the next add', async () => {
    rememberLastCellar('bottles', 'garage');
    const { dialog, cellarField } = open(wine([]));
    fireEvent.click(cellarField());
    fireEvent.click((await screen.findAllByRole('option')).find((o) => o.textContent === 'Cuisine') as HTMLElement);
    submit(dialog);
    expect(sentCellar()).toBe('kitchen');
    expect(rememberedCellar('bottles', cellars.list)).toBe('kitchen');
  });

  it('FEAT-118-AC5 a remembered cellar now gone: "Aucune cave", without error', () => {
    rememberLastCellar('bottles', 'garage');
    cellars.list = [{ id: 'kitchen', name: 'Cuisine' }];
    const { dialog, cellarField } = open(wine([]));
    expect(cellarField()).toHaveTextContent('Aucune cave');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    submit(dialog);
    expect(sentCellar()).toBeNull();
  });

  it('FEAT-118-AC6 nothing remembered: "Aucune cave", as before', () => {
    const { cellarField } = open(wine([]));
    expect(cellarField()).toHaveTextContent('Aucune cave');
  });

  it('FEAT-118-AC7 adding cigars remembers the humidor without touching the bottles\' cellar', () => {
    rememberLastCellar('bottles', 'garage');
    const { dialog } = open(cigar([unit({ quantity: 1, cigarsPerBox: 25, cellarId: 'humidor' })]));
    submit(dialog);
    expect(rememberedCellar('cigars', cellars.list)).toBe('humidor');
    expect(rememberedCellar('bottles', cellars.list)).toBe('garage');
  });

  it('FEAT-118-AC7 "Aucune cave" chosen for bottles is remembered as such, the cigars\' humidor kept', async () => {
    rememberLastCellar('bottles', 'garage');
    rememberLastCellar('cigars', 'humidor');
    const { dialog, cellarField } = open(wine([]));
    fireEvent.click(cellarField());
    fireEvent.click((await screen.findAllByRole('option')).find((o) => o.textContent === 'Aucune cave') as HTMLElement);
    submit(dialog);
    expect(rememberedCellar('bottles', cellars.list)).toBeNull();
    expect(rememberedCellar('cigars', cellars.list)).toBe('humidor');
  });

  it('a reduced form that does not remember (the scan) neither offers nor records the memory', () => {
    rememberLastCellar('bottles', 'garage');
    render(<AddUnitsModal isOpen product={wine([])} onDone={() => {}} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /Caves/ })).toHaveTextContent('Aucune cave');
    submit(dialog);
    expect(sentCellar()).toBeNull();
    expect(rememberedCellar('bottles', cellars.list)).toBe('garage');
  });

  it('nothing is remembered when the add fails', () => {
    mutate.mockReset();
    const { dialog } = open(wine([unit({ quantity: 2, cellarId: 'kitchen' })]));
    submit(dialog);
    expect(rememberedCellar('bottles', cellars.list)).toBeUndefined();
  });
});
