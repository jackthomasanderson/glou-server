import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, fireEvent, within, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { notifySuccess } from '@/lib/toast';
import { renderWithQuery, stubFetch, sentTo, CONFIG } from './configTestKit';

// FEAT-121 (ux-ui §10.16.6): the administrator switches each enrichment
// source on or off, both off on a new instance; each save is confirmed.

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, values?: Record<string, string>) => (values ? `${k}:${Object.values(values).join(',')}` : k),
    i18n: { language: 'fr' },
  }),
}));
vi.mock('@/hooks/useHasMounted', () => ({ useHasMounted: () => true }));
vi.mock('@/hooks/useScan', () => ({ useScanStatus: () => ({ data: undefined }) }));
vi.mock('@/lib/toast', () => ({ notifySuccess: vi.fn(), notifyError: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({
  useMe: () => ({ data: { id: 'a1', isTwoFactorEnabled: false }, refetch: vi.fn() }),
}));
vi.mock('@/components/ui/ResponsiveModal', () => ({
  ResponsiveModal: ({ isOpen, children }: { isOpen?: boolean; children?: ReactNode }) =>
    isOpen ? <div role="dialog">{children}</div> : null,
}));
vi.mock('@heroui/react', async () => (await import('./configTestKit')).heroUiMock());

import { SystemConfigSection } from '../SystemConfigSection';

function stubApi() {
  return stubFetch({
    '/admin/config': { status: 200, body: { data: CONFIG } },
    '/admin/backups/runs': { status: 200, body: { data: [] } },
    'PUT /admin/config/enrichment': { status: 200, body: { data: { ...CONFIG, enrichmentVivinoEnabled: true } } },
  });
}

async function enrichmentCard() {
  return (await screen.findByRole('heading', { name: 'adminConfig.enrichment.title' })).closest('section')!;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Enrichment sources card (FEAT-121)', () => {
  it('FEAT-121-AC1: shows a switch for Vivino and one for « Coller un lien », both off on a new instance, with what each sends', async () => {
    stubApi();
    renderWithQuery(<SystemConfigSection />);
    const card = await enrichmentCard();
    const vivino = within(card).getByRole('switch', { name: 'adminConfig.enrichment.switchLabel:adminConfig.enrichment.sources.vivino.name,adminconfig.enrichment.off' });
    const link = within(card).getByRole('switch', { name: 'adminConfig.enrichment.switchLabel:adminConfig.enrichment.sources.link.name,adminconfig.enrichment.off' });
    expect(vivino).not.toBeChecked();
    expect(link).not.toBeChecked();
    // Its state in words, and what leaves the instance, always shown.
    expect(within(card).getAllByText('adminConfig.enrichment.off')).toHaveLength(2);
    expect(card).toHaveTextContent('adminConfig.enrichment.sources.vivino.explanation');
    expect(card).toHaveTextContent('adminConfig.enrichment.sources.link.explanation');
    expect(card).toHaveTextContent('adminConfig.enrichment.note');
  });

  it('FEAT-121-AC1: switching does not save; saving both switches together is confirmed by the administrator', async () => {
    const fetchMock = stubApi();
    renderWithQuery(<SystemConfigSection />);
    const card = await enrichmentCard();
    const save = within(card).getByRole('button', { name: 'adminConfig.save' });
    expect(save).toBeDisabled();

    fireEvent.click(within(card).getAllByRole('switch')[0]);
    expect(card).toHaveTextContent('adminConfig.enrichment.on');
    expect(sentTo(fetchMock, '/admin/config/enrichment')).toHaveLength(0);

    fireEvent.click(save);
    const dialog = screen.getAllByRole('dialog').find((d) => within(d).queryByLabelText('admin.users.stepUpPassword'))!;
    // The confirmation says what leaves the instance.
    expect(dialog).toHaveTextContent('adminConfig.stepUp.enrichment.vivino');
    fireEvent.change(within(dialog).getByLabelText('admin.users.stepUpPassword'), { target: { value: 'admin-pw' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'actions.confirm' }));

    await waitFor(() => expect(sentTo(fetchMock, '/admin/config/enrichment')).toEqual([
      { enrichmentVivinoEnabled: true, enrichmentLinkEnabled: false, password: 'admin-pw' },
    ]));
    await waitFor(() => expect(notifySuccess).toHaveBeenCalledWith('adminConfig.enrichment.saved'));
  });
});
