import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { NotificationBell } from '../NotificationBell';
import { product, unit, openedBottle } from '@/lib/products/__tests__/factories';
import type { Product } from '@/lib/products/types';
import { registerLeaveQuestion } from '@/lib/leaveGuard';

// #471 (W4): the bell lists reminders by wine, as its badge counts them: a
// wine of three groups is one reminder, a wine with nothing left is none.

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/hooks/useHasMounted', () => ({ useHasMounted: () => true }));
let alerts: unknown[] = [];
vi.mock('@/hooks/useAlerts', () => ({ useAlerts: () => ({ data: alerts }), useToggleAlertPause: () => ({ mutate: vi.fn(), isPending: false }) }));
vi.mock('@/hooks/useSidebarCounts', () => ({ useSidebarCounts: () => ({ data: { remindersToday: 1 } }) }));
const updateProduct = vi.fn();
let products: Product[] = [];
vi.mock('@/hooks/useProducts', () => ({
  useProducts: () => ({ data: products }),
  useUpdateProduct: () => ({ mutate: updateProduct, isPending: false }),
}));

const due = '2000-01-01T00:00:00.000Z';

beforeEach(() => {
  push.mockReset();
  updateProduct.mockReset();
  products = [];
  alerts = [];
});

function open() {
  render(<NotificationBell />);
  fireEvent.click(screen.getByRole('button', { name: 'inventory.alerts.title' }));
}

describe('NotificationBell — reminders by wine (W4)', () => {
  it('lists a wine with three groups once, and marks the wine itself as done', async () => {
    products = [product({
      id: 'w1', name: 'Cuvée X', reminderDate: due,
      items: [unit({ quantity: 4 }), unit({ quantity: 2, cellarId: 'a' }), openedBottle(60)],
    })];
    open();
    expect(await screen.findAllByText('Cuvée X')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /inventory.alerts.reminderDone/ }));
    expect(updateProduct).toHaveBeenCalledWith({ id: 'w1', patch: { reminderDate: null } });
  });

  it('does not list a wine with nothing left in stock, nor a reminder in the future', async () => {
    products = [
      product({ id: 'gone', name: 'Bu', reminderDate: due, items: [unit({ isOpened: true, fillLevel: 0 })] }),
      product({ id: 'later', name: 'Plus tard', reminderDate: '2999-01-01T00:00:00.000Z' }),
    ];
    open();
    expect(await screen.findByText('inventory.noNotifications')).toBeInTheDocument();
  });
});

// #759: opening a reminder does not drop unsaved settings without a question.
describe('NotificationBell — leaving a page with unsaved changes (#759)', () => {
  it('stays when the person declines, opens the wine when they confirm', async () => {
    products = [product({ id: 'w1', name: 'Cuvée X', reminderDate: due, items: [unit({ quantity: 1 })] })];
    const unregister = registerLeaveQuestion('Leave without saving?');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    try {
      open();
      fireEvent.click(await screen.findByText('Cuvée X'));
      expect(confirm).toHaveBeenCalledWith('Leave without saving?');
      expect(push).not.toHaveBeenCalled();

      confirm.mockReturnValue(true);
      fireEvent.click(screen.getByText('Cuvée X'));
      expect(push).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
      confirm.mockRestore();
    }
  });
});

// FEAT-119 (ux-ui.md §10.14): the bell uses the four words of the cards, in the urgency order.
describe('NotificationBell — maturity steps (FEAT-119)', () => {
  const alert = (id: string, alertStatus: string, readiness: number | null) => ({
    id, name: `Wine ${id}`, producer: 'Domaine', category: 'wine', alertStatus, readiness, peakMaturityFrom: 2020, peakMaturityTo: 2030,
  });

  it('FEAT-119-AC2 names each wine by its computed step: at its peak from 90 % of the curve, else ready to drink', async () => {
    alerts = [
      alert('young', 'approaching', 20),
      alert('ready', 'peak', 89),
      alert('peak', 'peak', 90),
      alert('past', 'past', 0),
    ];
    open();
    await screen.findByText('Wine past');
    const steps = Array.from(document.querySelectorAll('[data-step]'), (chip) => chip.textContent);
    // Sorted by tasting urgency: past, at its peak, ready to drink, too young.
    expect(steps).toEqual(['maturity.steps.past', 'maturity.steps.atPeak', 'maturity.steps.ready', 'maturity.steps.tooYoung']);
  });
});
