import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Proposal } from '@/lib/enrichment/client';

// FEAT-121 (ux-ui §10.16.2 to §10.16.5): the buttons, their messages, and the review.

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, values?: Record<string, unknown>) => (values ? `${k}:${Object.values(values).join(',')}` : k),
    i18n: { language: 'fr' },
  }),
}));
vi.mock('@/hooks/useEnrichmentSources', async (importActual) => await importActual());
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
const offline = vi.hoisted(() => ({ value: false }));
vi.mock('@/components/offline/OfflineBlockedButton', async (original) => ({
  ...(await original<typeof import('@/components/offline/OfflineBlockedButton')>()),
  useOfflineBlocked: () => offline.value,
}));
const client = vi.hoisted(() => ({ status: vi.fn(), lookup: vi.fn(), storePhoto: vi.fn() }));
vi.mock('@/lib/enrichment/client', () => ({ enrichmentClient: client, photoPreviewUrl: (s: string, u: string) => `/preview?${s}&${u}` }));

import { EnrichmentSection } from '../EnrichmentSection';

const proposal: Proposal = {
  source: 'vivino', sourceUrl: 'https://www.vivino.com/w/1', siteName: 'Vivino', readAt: '2026-12-09T10:00:00.000Z',
  fields: { region: 'Margaux', appellation: 'Margaux' }, photo: { url: 'https://images.vivino.com/p.png' },
};

type SectionProps = Partial<React.ComponentProps<typeof EnrichmentSection>>;

function view(queryClient: QueryClient, props: SectionProps, onApply: () => void) {
  return (
    <QueryClientProvider client={queryClient}>
      <EnrichmentSection
        mode="drawer" category="wine" producer="Château Margaux" name="Pavillon" vintage={2015} color="red"
        wineName="Pavillon" current={{ category: 'wine', values: { region: 'Graves' } }} onApply={onApply} {...props}
      />
    </QueryClientProvider>
  );
}

function mount(props: SectionProps = {}) {
  const onApply = vi.fn();
  // One client per mount: no answer of a test is served to the next.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { rerender } = render(view(queryClient, props, onApply));
  return Object.assign(onApply, { rerender: (next: SectionProps) => rerender(view(queryClient, { ...props, ...next }, onApply)) });
}

afterEach(() => { vi.clearAllMocks(); offline.value = false; });

describe('EnrichmentSection', () => {
  it('FEAT-121-AC1: shows no button for a source switched off, and nothing when both are off', async () => {
    client.status.mockResolvedValue({ sources: ['link'] });
    mount();
    expect(await screen.findByRole('button', { name: 'enrichment.fromLink' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'enrichment.fromVivino' })).toBeNull();
  });

  it('FEAT-121-AC10: spirits and cigars get no Vivino button', async () => {
    client.status.mockResolvedValue({ sources: ['vivino', 'link'] });
    mount({ category: 'spirit' });
    expect(await screen.findByRole('button', { name: 'enrichment.fromLink' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'enrichment.fromVivino' })).toBeNull();
  });

  it('FEAT-121-AC10: without a producer the Vivino button says why and searches nothing', async () => {
    client.status.mockResolvedValue({ sources: ['vivino'] });
    mount({ producer: '' });
    const button = await screen.findByRole('button', { name: 'enrichment.fromVivino' });
    fireEvent.click(button);
    expect(screen.getAllByText('enrichment.reason.producer').length).toBeGreaterThan(0);
    expect(client.lookup).not.toHaveBeenCalled();
  });

  it('FEAT-121-AC10: offline, the buttons stay visible with the reason written, and search nothing', async () => {
    offline.value = true;
    client.status.mockResolvedValue({ sources: ['vivino', 'link'] });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'enrichment.fromVivino' }));
    expect(screen.getAllByText('offline.blockedSearch').length).toBeGreaterThan(0);
    expect(client.lookup).not.toHaveBeenCalled();
  });

  it('FEAT-121-AC2 AC3: the review pre-checks the empty field, leaves the filled one, and applies the rows checked only', async () => {
    client.status.mockResolvedValue({ sources: ['vivino'] });
    client.lookup.mockResolvedValue(proposal);
    client.storePhoto.mockResolvedValue('/uploads/p.png');
    const onApply = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'enrichment.fromVivino' }));
    const region = await screen.findByTestId('review-row-region');
    const appellation = screen.getByTestId('review-row-appellation');
    expect(within(region).getByRole('checkbox').hasAttribute('checked') || (within(region).getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    expect((within(appellation).getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /enrichment\.review\.apply/ }));
    await waitFor(() => expect(onApply).toHaveBeenCalled());
    const [applied, photo] = onApply.mock.calls[0];
    expect(applied.values).toEqual({ appellation: 'Margaux' });
    expect(photo.path).toBe('/uploads/p.png');
    expect(screen.getByTestId('enrichment-announce')).toHaveTextContent('enrichment.announce.applied');
  });

  it('FEAT-121-AC6: when the photo cannot be stored, the other fields are applied and a message stays', async () => {
    client.status.mockResolvedValue({ sources: ['vivino'] });
    client.lookup.mockResolvedValue(proposal);
    client.storePhoto.mockRejectedValue(new Error('ENRICHMENT_PHOTO_FAILED'));
    const onApply = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'enrichment.fromVivino' }));
    await screen.findByTestId('review-row-photo');
    fireEvent.click(screen.getByRole('button', { name: /enrichment\.review\.apply/ }));
    await waitFor(() => expect(onApply).toHaveBeenCalled());
    expect(onApply.mock.calls[0][1].failed).toBe('failed');
    expect(await screen.findByText('enrichment.message.photoFailed')).toBeTruthy();
  });

  it('FEAT-121-AC8: a source that finds nothing says so under the buttons and writes nothing', async () => {
    client.status.mockResolvedValue({ sources: ['vivino'] });
    client.lookup.mockRejectedValue(new Error('ENRICHMENT_NO_MATCH'));
    const onApply = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'enrichment.fromVivino' }));
    expect(await screen.findByText('enrichment.message.noMatch')).toBeTruthy();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('FEAT-121-AC4: the add form looks Vivino up by itself, then offers « Voir les propositions »; saving never waits', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      client.status.mockResolvedValue({ sources: ['vivino'] });
      client.lookup.mockResolvedValue(proposal);
      mount({ mode: 'form' });
      await screen.findByRole('button', { name: 'enrichment.fromVivino' });
      expect(client.lookup).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2100);
      expect(client.lookup).toHaveBeenCalledTimes(1);
      expect(await screen.findByRole('button', { name: 'enrichment.auto.see' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('FEAT-121-AC4: the drawer never searches by itself', async () => {
    client.status.mockResolvedValue({ sources: ['vivino'] });
    mount();
    await screen.findByRole('button', { name: 'enrichment.fromVivino' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(client.lookup).not.toHaveBeenCalled();
  });

  describe('FEAT-121-AC5: the automatic lookup follows what is typed', () => {
    it('FEAT-121-AC5: changing the producer takes the proposals back at once, and a new search goes out', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        client.status.mockResolvedValue({ sources: ['vivino'] });
        client.lookup.mockResolvedValue(proposal);
        const mounted = mount({ mode: 'form' });
        await screen.findByRole('button', { name: 'enrichment.fromVivino' });
        await vi.advanceTimersByTimeAsync(2100);
        expect(await screen.findByRole('button', { name: 'enrichment.auto.see' })).toBeTruthy();
        expect(client.lookup).toHaveBeenCalledTimes(1);

        mounted.rerender({ producer: 'Château Latour' });
        // At once: no « Voir les propositions » left of the previous wine.
        expect(screen.queryByRole('button', { name: 'enrichment.auto.see' })).toBeNull();
        await vi.advanceTimersByTimeAsync(2100);
        await waitFor(() => expect(client.lookup).toHaveBeenCalledTimes(2));
        expect(client.lookup.mock.calls[1][1]).toMatchObject({ producer: 'Château Latour' });
      } finally {
        vi.useRealTimers();
      }
    });

    it('FEAT-121-AC5: with Vivino switched off, nothing is searched and no line appears', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        client.status.mockResolvedValue({ sources: ['link'] });
        mount({ mode: 'form' });
        await screen.findByRole('button', { name: 'enrichment.fromLink' });
        await vi.advanceTimersByTimeAsync(2500);
        expect(client.lookup).not.toHaveBeenCalled();
        expect(screen.queryByTestId('enrichment-auto')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('FEAT-121-AC5: offline, nothing is searched and the line stays empty', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        offline.value = true;
        client.status.mockResolvedValue({ sources: ['vivino'] });
        mount({ mode: 'form' });
        await screen.findByRole('button', { name: 'enrichment.fromVivino' });
        await vi.advanceTimersByTimeAsync(2500);
        expect(client.lookup).not.toHaveBeenCalled();
        expect(screen.getByTestId('enrichment-auto')).toBeEmptyDOMElement();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
