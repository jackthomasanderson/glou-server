import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/services/system-config.service', () => ({
  systemConfigService: { enabledEnrichmentSources: vi.fn(async () => []) },
}));

import { createEnrichmentService } from '../../../src/services/enrichment/enrichment.service';
import { vivinoSource } from '../../../src/services/enrichment/vivino.source';
import { BROWSER_ACCEPT_LANGUAGE, BROWSER_USER_AGENT } from '../../../src/lib/remote-fetch';
import type { VivinoLookupQuery } from '../../../../shared/enrichment';
import { VIVINO, fakeWeb, html, vintageState, vivinoSearchPage, vivinoWinePage } from '../../support/enrichment-pages';

// FEAT-121 (#999): « Compléter depuis Vivino » — the lookup, read from pages
// built for the test (no network), through the service that queues, spaces
// and pauses the requests.

const MARGAUX: VivinoLookupQuery = { producer: 'Château Margaux', name: 'Château Margaux', vintage: 2015, category: 'wine', color: 'red' };

const MARGAUX_SEARCH = vivinoSearchPage([
  { slug: 'chateau-margaux-pavillon-rouge-du-chateau-margaux', id: 6020, year: 2015 },
  { slug: 'chateau-margaux-premier-grand-cru-classe', id: 1127, year: 2015 },
  { slug: 'lora-margau-margaux', id: 2477, year: 2015 },
]);

let clock: number;
beforeEach(() => {
  clock = Date.parse('2026-12-05T10:00:00Z');
});

function setup(route: (url: string) => Response | undefined) {
  const web = fakeWeb(route);
  const sleeps: number[] = [];
  const service = createEnrichmentService({
    fetchPage: web.fetchPage,
    enabledSources: async () => ['vivino', 'link'],
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    random: () => 0.5,
    fetchImage: vi.fn(),
    saveImage: vi.fn(),
  });
  return { service, web, sleeps };
}

const margauxWeb = (state = vintageState()) => (url: string) => {
  if (url.startsWith(`${VIVINO}/search/wines?`)) return html(MARGAUX_SEARCH);
  if (url.startsWith(`${VIVINO}/w/1127`)) return html(vivinoWinePage(state));
  return undefined;
};

describe('Vivino lookup (FEAT-121)', () => {
  it('FEAT-121-AC2: proposes what the wine\'s page gives, never the name, the producer or the vintage typed', async () => {
    const { service, web } = setup(margauxWeb());
    const proposal = await service.lookup('u1', 'vivino', MARGAUX);
    expect(proposal).toMatchObject({
      source: 'vivino',
      sourceUrl: `${VIVINO}/w/1127?year=2015`,
      siteName: 'Vivino',
      fields: {
        color: 'red',
        grapeVarieties: ['Cabernet Sauvignon', 'Merlot'],
        alcoholDegree: 13.5,
        peakMaturityFrom: 2025,
        peakMaturityTo: 2045,
        region: 'Margaux',
        appellation: 'Margaux',
      },
      photo: { url: 'https://images.vivino.com/thumbs/margaux_bottle_large.png' },
    });
    expect(proposal.fields).not.toHaveProperty('name');
    expect(proposal.fields).not.toHaveProperty('producer');
    expect(proposal.fields).not.toHaveProperty('vintage');
    expect(proposal.readAt).toEqual(new Date(clock));
    // The grand vin, not « Pavillon Rouge » nor another producer's « Margaux ».
    expect(web.requests.map((r) => r.url)).toEqual([
      `${VIVINO}/search/wines?q=${encodeURIComponent('Château Margaux Château Margaux 2015')}`,
      `${VIVINO}/w/1127?year=2015`,
    ]);
  });

  it('FEAT-121-AC7: reads the community rating with its count and the price in Vivino\'s own currency', async () => {
    const { service } = setup(margauxWeb(vintageState({ ratings: { average: 4.2, count: 1234 }, price: { amount: 18.5, code: 'CHF' } })));
    const proposal = await service.lookup('u1', 'vivino', MARGAUX);
    expect(proposal.vivinoRating).toEqual({ rating: 4.2, ratingCount: 1234 });
    expect(proposal.seenPrice).toEqual({ amount: 18.5, currency: 'CHF' });
  });

  it('FEAT-121-AC7: falls back on the page\'s JSON-LD rating when the state has none', async () => {
    const state = vintageState({ ratings: { average: 0, count: 0 } });
    const page = vivinoWinePage(state, { jsonLd: { '@type': 'Product', aggregateRating: { ratingValue: '4.4', reviewCount: '310' } } });
    const { service } = setup((url) => (url.includes('/search/') ? html(MARGAUX_SEARCH) : url.includes('/w/1127') ? html(page) : undefined));
    expect((await service.lookup('u1', 'vivino', MARGAUX)).vivinoRating).toEqual({ rating: 4.4, ratingCount: 310 });
  });

  it('FEAT-121-AC14: proposes only the sliders given, on 0 to 1, and the 5 flavour groups most cited', async () => {
    const { service } = setup(margauxWeb());
    const { vivinoTaste } = await service.lookup('u1', 'vivino', MARGAUX);
    // Vivino's 1 to 5 brought to 0 to 1; effervescence left out for a still wine.
    expect(vivinoTaste).toEqual({
      structure: { intensity: 0.9, sweetness: 0, tannin: 1, acidity: 0.5 },
      flavorGroups: ['black_fruit', 'oak', 'earth', 'spices', 'red_fruit'],
    });
  });

  it('FEAT-121-AC14: keeps the effervescence of a sparkling wine, and its colour as typed', async () => {
    const taste = { structure: { fizziness: 4, acidity: null }, flavor: [{ group: 'citrus_fruit', stats: { count: 5 } }] };
    const state = vintageState({ typeId: 3, taste, winery: 'Ruinart' });
    const search = vivinoSearchPage([{ slug: 'ruinart-blanc-de-blancs', id: 77 }]);
    const { service } = setup((url) => (url.includes('/search/') ? html(search) : url.includes('/w/77') ? html(vivinoWinePage(state)) : undefined));
    const proposal = await service.lookup('u1', 'vivino', { producer: 'Ruinart', name: 'Blanc de Blancs', category: 'sparkling', color: 'white' });
    expect(proposal.vivinoTaste).toEqual({ structure: { fizziness: 0.75 }, flavorGroups: ['citrus_fruit'] });
    expect(proposal.fields).not.toHaveProperty('color');
  });

  it('FEAT-121-AC3: a drinking window the wrong way round is never proposed; one end alone is', async () => {
    const reversed = setup(margauxWeb(vintageState({ window: { start_year: 2040, end_year: 2030 } })));
    const fields = (await reversed.service.lookup('u1', 'vivino', MARGAUX)).fields;
    expect(fields).not.toHaveProperty('peakMaturityFrom');
    expect(fields).not.toHaveProperty('peakMaturityTo');

    const oneEnd = setup(margauxWeb(vintageState({ window: { start_year: null, end_year: 2038 } })));
    const one = (await oneEnd.service.lookup('u1', 'vivino', MARGAUX)).fields;
    expect(one).toMatchObject({ peakMaturityTo: 2038 });
    expect(one).not.toHaveProperty('peakMaturityFrom');
  });

  it('leaves out a value outside what the form takes, never corrects it', async () => {
    const grapes = Array.from({ length: 11 }, (_, i) => `Cépage ${i}`);
    const { service } = setup(margauxWeb(vintageState({ grapes, alcohol: 0 })));
    const { fields } = await service.lookup('u1', 'vivino', MARGAUX);
    expect(fields).not.toHaveProperty('grapeVarieties');
    expect(fields).not.toHaveProperty('alcoholDegree');
  });

  it('proposes nothing of another vintage\'s rating, price, window, degree or photo', async () => {
    const { service } = setup(margauxWeb(vintageState({ year: 2014 })));
    const proposal = await service.lookup('u1', 'vivino', MARGAUX);
    expect(proposal).not.toHaveProperty('vivinoRating');
    expect(proposal).not.toHaveProperty('seenPrice');
    expect(proposal).not.toHaveProperty('photo');
    expect(proposal.fields).not.toHaveProperty('peakMaturityFrom');
    expect(proposal.fields).not.toHaveProperty('alcoholDegree');
    expect(proposal.fields).toMatchObject({ color: 'red', region: 'Margaux' });
  });

  it('reads a state served as plain JSON as well as escaped', async () => {
    const page = vivinoWinePage(vintageState(), { escaped: false });
    const { service } = setup((url) => (url.includes('/search/') ? html(MARGAUX_SEARCH) : url.includes('/w/1127') ? html(page) : undefined));
    expect((await service.lookup('u1', 'vivino', MARGAUX)).fields.region).toBe('Margaux');
  });
});

describe('Vivino finds nothing close enough (FEAT-121)', () => {
  it('FEAT-121-AC8: ENRICHMENT_NO_MATCH after three searches, no page opened', async () => {
    const { service, web } = setup((url) =>
      url.includes('/search/') ? html(vivinoSearchPage([{ slug: 'domaine-ailleurs-cuvee-x', id: 1 }])) : undefined);
    await expect(service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH', status: 404 });
    expect(web.requests.map((r) => new URL(r.url).searchParams.get('q'))).toEqual([
      'Château Margaux Château Margaux 2015', 'Château Margaux Château Margaux', 'Château Margaux Château Margaux rouge',
    ]);
  });

  it('FEAT-121-AC8: ENRICHMENT_OTHER_COLOR_ONLY when the producer is known in another colour only', async () => {
    const pages = (url: string) => {
      if (url.includes('/search/')) return html(MARGAUX_SEARCH);
      if (url.includes('/w/2477')) return html(vivinoWinePage(vintageState({ winery: 'Lora Margau' })));
      if (url.includes('/w/')) return html(vivinoWinePage(vintageState({ typeId: 1 })));
      return undefined;
    };
    const { service, web } = setup(pages);
    await expect(service.lookup('u1', 'vivino', { ...MARGAUX, color: 'white' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_OTHER_COLOR_ONLY' });
    // One search, then the three closest pages at most.
    expect(web.requests).toHaveLength(4);
  });

  it('FEAT-121-AC8: refuses another producer\'s wine whose address looks alike', async () => {
    const search = vivinoSearchPage([{ slug: 'lora-margau-margaux', id: 2477, year: 2015 }]);
    const { service } = setup((url) => url.includes('/search/') ? html(search)
      : url.includes('/w/2477') ? html(vivinoWinePage(vintageState({ winery: 'Lora Margau' }))) : undefined);
    await expect(service.lookup('u1', 'vivino', { producer: 'Margaux', category: 'wine' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
  });

  it('never sends more than 3 searches and 3 wine pages for one lookup', async () => {
    const many = vivinoSearchPage(Array.from({ length: 8 }, (_, i) => ({ slug: `chateau-margaux-cuvee-${i}`, id: 100 + i })));
    const { service, web } = setup((url) => url.includes('/search/') ? html(many)
      : url.includes('/w/') ? html(vivinoWinePage(vintageState({ typeId: 2 }))) : undefined);
    await expect(service.lookup('u1', 'vivino', { producer: 'Château Margaux', category: 'wine', color: 'red' })).rejects.toThrow();
    const searches = web.requests.filter((r) => r.url.includes('/search/')).length;
    const pages = web.requests.filter((r) => r.url.includes('/w/')).length;
    expect(searches).toBeLessThanOrEqual(3);
    expect(pages).toBe(3);
  });
});

describe('Vivino unavailable or changed (FEAT-121)', () => {
  it('FEAT-121-AC8: ENRICHMENT_SOURCE_CHANGED when a wine\'s page can no longer be read', async () => {
    const { service } = setup((url) => url.includes('/search/') ? html(MARGAUX_SEARCH)
      : url.includes('/w/') ? html('<html><body>Nouveau site</body></html>') : undefined);
    await expect(service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_CHANGED', status: 502 });
  });

  it('FEAT-121-AC8: an unexpected exception of the source reads as ENRICHMENT_SOURCE_CHANGED, never a 500', async () => {
    const spy = vi.spyOn(vivinoSource, 'lookup').mockRejectedValueOnce(new TypeError('Cannot read properties of undefined'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { service } = setup(margauxWeb());
    await expect(service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_CHANGED' });
    spy.mockRestore();
    warn.mockRestore();
  });

  it('FEAT-121-AC8: ENRICHMENT_SOURCE_UNAVAILABLE when Vivino cannot be reached, and nothing is remembered', async () => {
    let down = true;
    const web = fakeWeb((url) => margauxWeb()(url));
    const service = createEnrichmentService({
      fetchPage: async (url, headers) => {
        if (down) throw new TypeError('fetch failed');
        return web.fetchPage(url, headers);
      },
      enabledSources: async () => ['vivino'],
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
      random: () => 0,
    });
    await expect(service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_UNAVAILABLE', status: 503 });
    down = false;
    await expect(service.lookup('u1', 'vivino', MARGAUX)).resolves.toMatchObject({ source: 'vivino' });
  });

  it('FEAT-121-AC8: after a refusal, nothing is sent to Vivino for 15 minutes', async () => {
    let refuse = true;
    const { service, web } = setup((url) => (refuse ? html('', 429) : margauxWeb()(url)));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_UNAVAILABLE' });
    expect(web.requests).toHaveLength(1);
    refuse = false;

    clock += 14 * 60 * 1000;
    await expect(service.lookup('u1', 'vivino', { ...MARGAUX, vintage: 2016 })).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_UNAVAILABLE' });
    expect(web.requests).toHaveLength(1);

    clock += 60 * 1000 + 1;
    await expect(service.lookup('u1', 'vivino', MARGAUX)).resolves.toMatchObject({ source: 'vivino' });
    expect(web.requests.length).toBeGreaterThan(1);
    warn.mockRestore();
  });

  it('a 403 pauses Vivino as a 429 does', async () => {
    const { service, web } = setup(() => html('', 403));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_UNAVAILABLE' });
    await expect(service.lookup('u1', 'vivino', { ...MARGAUX, name: 'Pavillon Rouge' })).rejects.toThrow();
    expect(web.requests).toHaveLength(1);
    vi.restoreAllMocks();
  });
});

describe('Politeness towards Vivino (FEAT-121)', () => {
  it('sends one request at a time, 2 to 3 s apart, as a browser', async () => {
    const { service, web, sleeps } = setup(margauxWeb());
    await service.lookup('u1', 'vivino', MARGAUX);
    expect(sleeps).toEqual([2500]);
    for (const { headers } of web.requests) {
      expect(headers['User-Agent']).toBe(BROWSER_USER_AGENT);
      expect(headers['Accept-Language']).toBe(BROWSER_ACCEPT_LANGUAGE);
    }
  });

  it('spaces the requests of two members\' lookups too: one queue for the instance', async () => {
    const { service, web, sleeps } = setup(margauxWeb());
    await Promise.all([
      service.lookup('u1', 'vivino', MARGAUX),
      service.lookup('u2', 'vivino', { ...MARGAUX, vintage: 2016 }),
    ]);
    expect(web.requests).toHaveLength(4);
    expect(sleeps).toHaveLength(3);
    expect(sleeps.every((ms) => ms >= 2000 && ms <= 3000)).toBe(true);
  });
});
