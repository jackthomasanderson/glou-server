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
// The real preview address: the photo of a proposal is served by Glou (AC6).
vi.mock('@/lib/enrichment/client', async (original) => ({
  ...(await original<typeof import('@/lib/enrichment/client')>()),
  enrichmentClient: client,
}));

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
        wineName="Pavillon" current={{ category: 'wine', expert: true, values: { region: 'Graves' } }} onApply={onApply} {...props}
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

  it('FEAT-121-AC1: Vivino alone shows its button and no « Compléter depuis un lien »', async () => {
    client.status.mockResolvedValue({ sources: ['vivino'] });
    mount();
    expect(await screen.findByRole('button', { name: 'enrichment.fromVivino' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'enrichment.fromLink' })).toBeNull();
  });

  it('FEAT-121-AC1: with no source switched on, no button and no section at all', async () => {
    client.status.mockResolvedValue({ sources: [] });
    mount();
    await waitFor(() => expect(client.status).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId('enrichment-section')).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it.each(['spirit', 'cigar'])('FEAT-121-AC10: a %s gets no Vivino button', async (category) => {
    client.status.mockResolvedValue({ sources: ['vivino', 'link'] });
    mount({ category });
    expect(await screen.findByRole('button', { name: 'enrichment.fromLink' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'enrichment.fromVivino' })).toBeNull();
  });

  it('FEAT-121: without a producer the Vivino button says why and searches nothing', async () => {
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

  it('the automatic line tells nothing found apart from Vivino not answering (#1118)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      client.status.mockResolvedValue({ sources: ['vivino'] });
      client.lookup.mockRejectedValue(new Error('ENRICHMENT_NO_MATCH'));
      const mounted = mount({ mode: 'form' });
      await screen.findByRole('button', { name: 'enrichment.fromVivino' });
      await vi.advanceTimersByTimeAsync(2100);
      await waitFor(() => expect(screen.getByTestId('enrichment-auto')).toHaveTextContent('enrichment.auto.none'));

      for (const code of ['ENRICHMENT_SOURCE_CHANGED', 'ENRICHMENT_SOURCE_UNAVAILABLE', 'TOO_MANY_REQUESTS']) {
        client.lookup.mockRejectedValue(new Error(code));
        mounted.rerender({ producer: `Producteur ${code}` });
        await vi.advanceTimersByTimeAsync(2100);
        await waitFor(() => expect(screen.getByTestId('enrichment-auto')).toHaveTextContent('enrichment.auto.unavailable'));
        // Neutral, as the line it replaces: no notice, no warning.
        expect(screen.queryByTestId('enrichment-notice')).toBeNull();
      }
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

    it('#1137: changing the colour alone takes the proposal and its announcement back, and searches again', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        client.status.mockResolvedValue({ sources: ['vivino'] });
        client.lookup.mockResolvedValue(proposal);
        const mounted = mount({ mode: 'form' });
        await screen.findByRole('button', { name: 'enrichment.fromVivino' });
        await vi.advanceTimersByTimeAsync(2100);
        expect(await screen.findByRole('button', { name: 'enrichment.auto.see' })).toBeTruthy();
        expect(screen.getByTestId('enrichment-announce')).toHaveTextContent('enrichment.announce.ready');

        mounted.rerender({ color: 'rosé' });
        expect(screen.queryByRole('button', { name: 'enrichment.auto.see' })).toBeNull();
        expect(screen.getByTestId('enrichment-announce')).toBeEmptyDOMElement();
        await vi.advanceTimersByTimeAsync(2100);
        await waitFor(() => expect(client.lookup).toHaveBeenCalledTimes(2));
        expect(client.lookup.mock.calls[1][1]).toMatchObject({ color: 'rosé' });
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

// Closing audit of FEAT-121: what the review shows, the link flow, and the messages.
describe('EnrichmentSection — the review and its messages', () => {
  const openVivinoReview = async (found: Proposal = proposal, props: SectionProps = {}) => {
    client.status.mockResolvedValue({ sources: ['vivino'] });
    client.lookup.mockResolvedValue(found);
    const onApply = mount(props);
    fireEvent.click(await screen.findByRole('button', { name: 'enrichment.fromVivino' }));
    await screen.findByTestId('review-count');
    return onApply;
  };
  const box = (row: string) => within(screen.getByTestId(`review-row-${row}`)).getByRole('checkbox') as HTMLInputElement;

  it('FEAT-121-AC2: each row shows the value on the sheet beside the value proposed', async () => {
    await openVivinoReview();
    const region = screen.getByTestId('review-row-region');
    // The sheet's « Graves » faces Vivino's « Margaux »; the empty appellation says it is not set.
    expect(region).toHaveTextContent('Graves');
    expect(region).toHaveTextContent('Margaux');
    expect(box('region')).toHaveAttribute('aria-label', 'enrichment.review.boxReplace:inventory.fields.region,Graves,Margaux,Vivino');
    const appellation = screen.getByTestId('review-row-appellation');
    expect(appellation).toHaveTextContent('enrichment.review.notSet');
    expect(appellation).toHaveTextContent('Margaux');
  });

  it('FEAT-121-AC3: a filled field checked and an empty one unchecked: only the field checked is written', async () => {
    const onApply = await openVivinoReview({ ...proposal, photo: undefined });
    fireEvent.click(box('region'));
    fireEvent.click(box('appellation'));
    expect(box('region').checked).toBe(true);
    expect(box('appellation').checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /enrichment\.review\.apply/ }));
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    const [applied] = onApply.mock.calls[0];
    expect(applied.values).toEqual({ region: 'Margaux' });
    expect(applied.fieldSources).not.toHaveProperty('appellation');
  });

  it('FEAT-121-AC3: the review heads with one « Voir la page » link to the page of origin, and each row says « selon Vivino »', async () => {
    await openVivinoReview();
    const links = screen.getAllByRole('link', { name: 'enrichment.review.seePageLabel:Vivino' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', proposal.sourceUrl);
    expect(links[0]).toHaveAttribute('target', '_blank');
    expect(screen.getByTestId('review-row-region')).toHaveTextContent('enrichment.mention.text:Vivino');
    expect(screen.getByTestId('review-row-appellation')).toHaveTextContent('enrichment.mention.text:Vivino');
  });

  it('FEAT-121-AC4: the add form says the automatic lookup is under way while Vivino answers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      client.status.mockResolvedValue({ sources: ['vivino'] });
      client.lookup.mockReturnValue(new Promise(() => {}));
      mount({ mode: 'form' });
      await screen.findByRole('button', { name: 'enrichment.fromVivino' });
      expect(screen.getByTestId('enrichment-auto')).not.toHaveTextContent('enrichment.auto.searching');
      await vi.advanceTimersByTimeAsync(2100);
      expect(screen.getByTestId('enrichment-auto')).toHaveTextContent('enrichment.auto.searching');
      expect(screen.queryByRole('button', { name: 'enrichment.auto.see' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('FEAT-121-AC6: the photo proposed is shown through Glou, never loaded from vivino.com', async () => {
    await openVivinoReview();
    const row = screen.getByTestId('review-row-photo');
    const image = within(row).getByRole('img');
    const src = image.getAttribute('src') ?? '';
    expect(src.startsWith('/api/enrichment/photo-preview?')).toBe(true);
    // No image of the page points at Vivino's own servers.
    for (const img of document.querySelectorAll('img')) {
      expect(new URL(img.getAttribute('src') ?? '', 'https://glou.example').hostname).toBe('glou.example');
    }
    expect(box('photo').checked).toBe(true);
  });

  it.each([
    ['ENRICHMENT_OTHER_COLOR_ONLY', 'enrichment.message.otherColor'],
    ['ENRICHMENT_SOURCE_CHANGED', 'enrichment.message.changed'],
    ['ENRICHMENT_SOURCE_UNAVAILABLE', 'enrichment.message.unavailable:Vivino'],
  ])('FEAT-121-AC8: %s is told to the member, and the sheet is not written', async (code, message) => {
    client.status.mockResolvedValue({ sources: ['vivino'] });
    client.lookup.mockRejectedValue(new Error(code));
    const onApply = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'enrichment.fromVivino' }));
    const notice = await screen.findByTestId('enrichment-notice');
    expect(notice).toHaveTextContent(message);
    expect(notice).toHaveTextContent('enrichment.message.unchanged');
    expect(screen.queryByTestId('review-count')).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('FEAT-121-AC11: « Compléter depuis un lien »: an invalid address cannot be searched, a page read opens the review with its site', async () => {
    client.status.mockResolvedValue({ sources: ['link'] });
    client.lookup.mockResolvedValue({
      source: 'link', sourceUrl: 'https://shop.example/w', siteName: 'shop.example', readAt: '2026-12-09T10:00:00.000Z',
      fields: { appellation: 'Pauillac' },
    } satisfies Proposal);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'enrichment.fromLink' }));
    const address = await screen.findByLabelText('enrichment.link.address');
    const search = () => screen.getByRole('button', { name: 'enrichment.link.search' });
    expect(search()).toBeDisabled();

    fireEvent.change(address, { target: { value: 'http://shop.example/w' } });
    expect(screen.getByText('enrichment.link.invalid')).toBeInTheDocument();
    expect(search()).toBeDisabled();

    fireEvent.change(address, { target: { value: 'https://shop.example/w' } });
    expect(search()).not.toBeDisabled();
    fireEvent.click(search());
    await waitFor(() => expect(client.lookup).toHaveBeenCalledWith('link', { url: 'https://shop.example/w' }, expect.anything()));
    const row = await screen.findByTestId('review-row-appellation');
    expect(row).toHaveTextContent('Pauillac');
    expect(row).toHaveTextContent('enrichment.mention.text:shop.example');
    expect(screen.getByRole('link', { name: 'enrichment.review.seePageLabel:shop.example' })).toHaveAttribute('href', 'https://shop.example/w');
  });

  it('FEAT-121-AC11: a page with no data to read says so in the link window, and writes nothing', async () => {
    client.status.mockResolvedValue({ sources: ['link'] });
    client.lookup.mockRejectedValue(new Error('ENRICHMENT_NO_STRUCTURED_DATA'));
    const onApply = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'enrichment.fromLink' }));
    fireEvent.change(await screen.findByLabelText('enrichment.link.address'), { target: { value: 'https://shop.example/empty' } });
    fireEvent.click(screen.getByRole('button', { name: 'enrichment.link.search' }));
    const notice = await screen.findByTestId('enrichment-notice');
    expect(notice).toHaveTextContent('enrichment.message.noData');
    expect(notice).toHaveTextContent('enrichment.message.unchanged');
    // The window stays open on its address, the review never opens.
    expect(screen.getByLabelText('enrichment.link.address')).toBeInTheDocument();
    expect(screen.queryByTestId('review-count')).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('FEAT-121-AC12: the first use of the button searches at once, with no warning shown before', async () => {
    client.status.mockResolvedValue({ sources: ['vivino'] });
    client.lookup.mockReturnValue(new Promise(() => {}));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'enrichment.fromVivino' }));
    expect(client.lookup).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByTestId('enrichment-notice')).toBeNull();
  });

  it('FEAT-121-AC14: the sliders and the aromas each have their box, the profile box follows the field', async () => {
    const tasted: Proposal = {
      ...proposal, photo: undefined, fields: {},
      vivinoTaste: { structure: { intensity: 0.9, tannin: 0.7 }, flavorGroups: ['oak', 'red_fruit'] },
    };
    const onApply = await openVivinoReview(tasted);
    // The sliders, in words; the aromas written as the profile, pre-checked while the field is empty.
    const taste = screen.getByTestId('review-row-taste');
    expect(taste).toHaveTextContent('enrichment.taste.intensity.name : enrichment.taste.step.very:enrichment.taste.intensity.high');
    expect(taste).toHaveTextContent('enrichment.taste.tannin.name : enrichment.taste.step.rather:enrichment.taste.tannin.high');
    expect(screen.getByTestId('review-row-aromaticProfile')).toHaveTextContent('enrichment.flavor.oak, enrichment.flavor.red_fruit');
    expect(box('taste').checked).toBe(true);
    expect(box('aromaticProfile').checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /enrichment\.review\.apply/ }));
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    const [applied] = onApply.mock.calls[0];
    expect(applied.values).toEqual({ aromaticProfile: 'enrichment.flavor.oak, enrichment.flavor.red_fruit' });
    expect(applied.readings.vivinoTaste).toMatchObject({ structure: { intensity: 0.9, tannin: 0.7 }, flavorGroups: ['oak', 'red_fruit'] });
    expect(applied.fieldSources.vivinoTaste).toMatchObject({ provider: 'vivino', url: proposal.sourceUrl });
  });

  it('FEAT-121-AC14: a profile already written leaves the aromas box unchecked', async () => {
    const tasted: Proposal = { ...proposal, photo: undefined, fields: {}, vivinoTaste: { structure: { intensity: 0.9 }, flavorGroups: ['oak'] } };
    await openVivinoReview(tasted, { current: { category: 'wine', expert: true, values: { aromaticProfile: 'Cassis' } } });
    expect(screen.getByTestId('review-row-aromaticProfile')).toHaveTextContent('Cassis');
    expect(box('aromaticProfile').checked).toBe(false);
  });
});
