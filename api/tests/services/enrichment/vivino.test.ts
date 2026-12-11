import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/services/system-config.service', () => ({
  systemConfigService: { enabledEnrichmentSources: vi.fn(async () => []) },
}));

import { createEnrichmentService } from '../../../src/services/enrichment/enrichment.service';
import { tastesUrl, vivinoSource } from '../../../src/services/enrichment/vivino.source';
import { BROWSER_ACCEPT_LANGUAGE, BROWSER_USER_AGENT } from '../../../src/lib/remote-fetch';
import type { VivinoLookupQuery } from '../../../../shared/enrichment';
import {
  VIVINO, fakeWeb, html, vintageState, vivinoInertiaWinePage, vivinoSearchPage, vivinoSsrSearchPage, vivinoWinePage, type SsrResult,
} from '../../support/enrichment-pages';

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
  if (url.startsWith(`${VIVINO}/explore?`)) return html(MARGAUX_SEARCH);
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
      // Wines not for sale on Vivino are searched too (#1118); a name that is the producer's is not repeated (#1126).
      `${VIVINO}/explore?search_term=${encodeURIComponent('Château Margaux 2015')}&include_non_buyable_wines=true`,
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
    const { service } = setup((url) => (url.includes('/explore?') ? html(MARGAUX_SEARCH) : url.includes('/w/1127') ? html(page) : undefined));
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
    const state = vintageState({ typeId: 3, taste, name: 'Blanc de Blancs Brut Champagne', winery: 'Ruinart', region: 'Champagne' });
    const search = vivinoSearchPage([{ slug: 'ruinart-blanc-de-blancs', id: 77 }]);
    const { service } = setup((url) => (url.includes('/explore?') ? html(search) : url.includes('/w/77') ? html(vivinoWinePage(state)) : undefined));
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
    const { service } = setup((url) => (url.includes('/explore?') ? html(MARGAUX_SEARCH) : url.includes('/w/1127') ? html(page) : undefined));
    expect((await service.lookup('u1', 'vivino', MARGAUX)).fields.region).toBe('Margaux');
  });
});

describe('Vivino finds nothing close enough (FEAT-121)', () => {
  it('FEAT-121-AC8: ENRICHMENT_NO_MATCH after three searches, no page opened', async () => {
    const { service, web } = setup((url) =>
      url.includes('/explore?') ? html(vivinoSearchPage([{ slug: 'domaine-ailleurs-cuvee-x', id: 1 }])) : undefined);
    await expect(service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH', status: 404 });
    expect(web.requests.map((r) => new URL(r.url).searchParams.get('search_term'))).toEqual([
      'Château Margaux 2015', 'Château Margaux', 'Château Margaux rouge',
    ]);
  });

  it('FEAT-121-AC8: ENRICHMENT_OTHER_COLOR_ONLY when the producer is known in another colour only', async () => {
    const pages = (url: string) => {
      if (url.includes('/explore?')) return html(MARGAUX_SEARCH);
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
    const { service } = setup((url) => url.includes('/explore?') ? html(search)
      : url.includes('/w/2477') ? html(vivinoWinePage(vintageState({ winery: 'Lora Margau' }))) : undefined);
    await expect(service.lookup('u1', 'vivino', { producer: 'Margaux', category: 'wine' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
  });

  it('never sends more than 3 searches and 3 wine pages for one lookup', async () => {
    const many = vivinoSearchPage(Array.from({ length: 8 }, (_, i) => ({ slug: `chateau-margaux-cuvee-${i}`, id: 100 + i })));
    const { service, web } = setup((url) => url.includes('/explore?') ? html(many)
      : url.includes('/w/') ? html(vivinoWinePage(vintageState({ typeId: 2 }))) : undefined);
    await expect(service.lookup('u1', 'vivino', { producer: 'Château Margaux', category: 'wine', color: 'red' })).rejects.toThrow();
    const searches = web.requests.filter((r) => r.url.includes('/explore?')).length;
    const pages = web.requests.filter((r) => r.url.includes('/w/')).length;
    expect(searches).toBeLessThanOrEqual(3);
    expect(pages).toBe(3);
  });
});

describe('Vivino unavailable or changed (FEAT-121)', () => {
  it('FEAT-121-AC8: ENRICHMENT_SOURCE_CHANGED when a wine\'s page can no longer be read', async () => {
    const { service } = setup((url) => url.includes('/explore?') ? html(MARGAUX_SEARCH)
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

describe('Vivino\'s pages since December 2026 (#1118)', () => {
  // The page serves its state in a `data-page` attribute and no longer the wine's taste:
  // the taste is read from the JSON Vivino's page loads it from.
  const SIRIUS: VivinoLookupQuery = { producer: "Domaine de l'Orchis Pourpre", name: 'Sirius Saint-Chinian', vintage: 2023, category: 'wine', color: 'red' };
  const SIRIUS_SEARCH = vivinoSearchPage([
    { slug: 'domaine-de-l-orchis-pourpre-sirius-saint-chinian', id: 12266261, year: 2023 },
    { slug: 'domaine-de-l-orchis-pourpre-sirius-saint-chinian', id: 12266261, year: 2024 },
  ]);
  const siriusState = (taste: unknown = null) => {
    const state = vintageState({ year: 2023, name: 'Sirius Saint-Chinian', winery: "Domaine de l'Orchis Pourpre", region: 'Saint-Chinian' });
    const vintage = state.vintage as { wine: Record<string, unknown> };
    delete vintage.wine.taste;
    return { ...state, tastes: taste };
  };
  const SIRIUS_TASTES = {
    tastes: {
      structure: { acidity: 3.4833333, fizziness: null, intensity: 3.64375, sweetness: 1.75, tannin: 3.64375, user_structure_count: 2, calculated_structure_count: 0 },
      flavor: null,
    },
  };
  const json = (body: unknown, status = 200) => html(JSON.stringify(body), status, 'application/json; charset=utf-8');
  const siriusWeb = (tastes: () => Response | undefined) => (url: string) => {
    if (url.startsWith(`${VIVINO}/explore?`)) return html(SIRIUS_SEARCH);
    if (url.startsWith(`${VIVINO}/w/12266261`)) return html(vivinoInertiaWinePage(siriusState()));
    if (url === tastesUrl('12266261')) return tastes();
    return undefined;
  };

  it('reads the wine\'s page from its data-page attribute', async () => {
    const { service } = setup(siriusWeb(() => json(SIRIUS_TASTES)));
    const proposal = await service.lookup('u1', 'vivino', SIRIUS);
    expect(proposal).toMatchObject({
      sourceUrl: `${VIVINO}/w/12266261?year=2023`,
      fields: { color: 'red', region: 'Saint-Chinian', alcoholDegree: 13.5 },
      vivinoRating: { rating: 4.2, ratingCount: 1234 },
    });
  });

  it('#1123: reads the page of a wine looked up without a vintage, whose state is winePageInformation', async () => {
    const state = vintageState({ year: '', name: 'Sirius Saint-Chinian', winery: "Domaine de l'Orchis Pourpre", region: 'Saint-Chinian' });
    const assigned = vivinoWinePage(state, { marker: 'winePageInformation' });
    // The key also appears earlier, escaped in an attribute, before the assignment.
    const page = assigned.replace('<body>', '<body><div data-props="{&quot;winePageInformation&quot;:{&quot;wine&quot;:{}}}"></div>');
    const { service, web } = setup((url) => (url.startsWith(`${VIVINO}/explore?`) ? html(SIRIUS_SEARCH)
      : url === `${VIVINO}/w/12266261` ? html(page) : url === tastesUrl('12266261') ? json(SIRIUS_TASTES) : undefined));
    const proposal = await service.lookup('u1', 'vivino', { ...SIRIUS, vintage: undefined });
    expect(proposal).toMatchObject({
      sourceUrl: `${VIVINO}/w/12266261`,
      fields: { color: 'red', region: 'Saint-Chinian', appellation: 'Saint-Chinian' },
      vivinoRating: { rating: 4.2, ratingCount: 1234 },
    });
    expect(web.requests.map((r) => r.url)).toContain(`${VIVINO}/w/12266261`);
  });

  it('reads the taste apart, asking for JSON, when the page gives none', async () => {
    const { service, web } = setup(siriusWeb(() => json(SIRIUS_TASTES)));
    const { vivinoTaste } = await service.lookup('u1', 'vivino', SIRIUS);
    expect(vivinoTaste).toEqual({
      structure: { intensity: 0.661, sweetness: 0.188, tannin: 0.661, acidity: 0.621 },
      flavorGroups: [],
    });
    const tasteRequest = web.requests.find((r) => r.url === tastesUrl('12266261'));
    expect(tasteRequest?.headers.Accept).toBe('application/json');
    // One search, the wine's page, its taste: still one request at a time.
    expect(web.requests).toHaveLength(3);
  });

  it('does not read the taste apart when the page gives it', async () => {
    const page = vivinoInertiaWinePage({ ...siriusState(), tastes: SIRIUS_TASTES.tastes });
    const { service, web } = setup((url) => (url.startsWith(`${VIVINO}/explore?`) ? html(SIRIUS_SEARCH) : url.includes('/w/12266261') ? html(page) : undefined));
    expect((await service.lookup('u1', 'vivino', SIRIUS)).vivinoTaste?.structure.tannin).toBe(0.661);
    expect(web.requests.map((r) => r.url)).not.toContain(tastesUrl('12266261'));
  });

  it('proposes no taste counted from no rating: those sliders are the style\'s average', async () => {
    const styleAverage = { tastes: { structure: { acidity: 4, intensity: 4, sweetness: 1, tannin: 4, user_structure_count: 0, calculated_structure_count: 0 }, flavor: null } };
    const { service } = setup(siriusWeb(() => json(styleAverage)));
    expect(await service.lookup('u1', 'vivino', SIRIUS)).not.toHaveProperty('vivinoTaste');
  });

  it('still proposes the rest when the taste cannot be read', async () => {
    for (const answer of [() => html('<html></html>', 415), () => html('not json', 200, 'application/json'), () => undefined]) {
      const { service } = setup(siriusWeb(answer));
      const proposal = await service.lookup('u1', 'vivino', SIRIUS);
      expect(proposal).not.toHaveProperty('vivinoTaste');
      expect(proposal.fields.region).toBe('Saint-Chinian');
    }
  });
});

describe('Vivino\'s search results (#1126)', () => {
  // Built from the results Vivino gave for these wines on 2026-12-10.
  const searchWeb = (results: SsrResult[], linked: number[] = []) => (url: string) => {
    if (url.startsWith(`${VIVINO}/explore?`)) return html(vivinoSsrSearchPage(results, linked));
    const id = Number(/\/w\/(\d+)/.exec(url)?.[1]);
    const result = results.find((r) => r.id === id);
    if (!result) return undefined;
    return html(vivinoWinePage(vintageState({ name: result.name, winery: result.winery, typeId: result.typeId, region: result.region ?? null })));
  };
  const opened = (requests: Array<{ url: string }>) => requests.filter((r) => r.url.includes('/w/')).map((r) => r.url);

  it('#1133: a winery that adds a word of its own to the producer Vivino knows by that name is another producer', async () => {
    // As Vivino answered « Petrus 2015 » and « Petrus blanc » (2026-12-11).
    const results = [
      { id: 1166837, name: 'Pomerol', winery: 'Château Pétrus', typeId: 1, region: 'Pomerol' },
      { id: 1098981, name: 'Pomerol', winery: 'Château La Fleur-Pétrus', typeId: 1, region: 'Pomerol' },
      { id: 8138540, name: 'Bordeaux Blanc', winery: 'Petrus Hector', typeId: 2, region: 'Bordeaux' },
      { id: 1220419, name: 'Bordeaux Blanc', winery: 'Château Petrus Gaïa', typeId: 2, region: 'Bordeaux' },
    ];
    const { service, web } = setup(searchWeb(results));
    await expect(service.lookup('u1', 'vivino', { producer: 'Petrus', name: 'Petrus', vintage: 2015, category: 'wine', color: 'white' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_OTHER_COLOR_ONLY' });
    expect(opened(web.requests)).toEqual([]);
  });

  it('#1133: without a winery of that very name, the producer typed may still be a short form of the winery\'s', async () => {
    const results = [{ id: 7001, name: 'Hermitage La Chapelle', winery: 'Paul Jaboulet Aîné', typeId: 1, region: 'Hermitage', year: 2015 }];
    const { service } = setup(searchWeb(results));
    const proposal = await service.lookup('u1', 'vivino', { producer: 'Jaboulet', name: 'Hermitage La Chapelle', vintage: 2015, category: 'wine', color: 'red' });
    expect(proposal.sourceUrl).toBe(`${VIVINO}/w/7001?year=2015`);
  });

  it('#1126-AC1: finds a wine the page lists in its results without a link to it', async () => {
    const results = [{ id: 1652, name: 'Tignanello', winery: 'Antinori', typeId: 1, region: 'Toscane', year: 2019 }];
    const { service } = setup(searchWeb(results));
    const proposal = await service.lookup('u1', 'vivino', { producer: 'Antinori', name: 'Tignanello', vintage: 2019, category: 'wine', color: 'red' });
    expect(proposal.sourceUrl).toBe(`${VIVINO}/w/1652?year=2019`);
  });

  it('#1126-AC1: still reads the links of a page without results', async () => {
    const { service } = setup((url) => (url.startsWith(`${VIVINO}/explore?`) ? html(MARGAUX_SEARCH) : margauxWeb()(url)));
    expect((await service.lookup('u1', 'vivino', MARGAUX)).sourceUrl).toBe(`${VIVINO}/w/1127?year=2015`);
  });

  it('#1126-AC4: Château Margaux 2015 is the grand vin, never Pavillon Rouge nor Margaux du Château Margaux', async () => {
    const results = [
      { id: 1720306, name: 'Margaux du Château Margaux', winery: 'Château Margaux', typeId: 1, region: 'Margaux', year: 2015 },
      { id: 2477039, name: 'Margaux', winery: 'Lora Margau', typeId: 1, region: 'Margaux', year: 2015 },
      { id: 6020, name: 'Pavillon Rouge du Château Margaux', winery: 'Château Margaux', typeId: 1, region: 'Margaux', year: 2015 },
      { id: 1127795, name: 'Château Margaux (Premier Grand Cru Classé)', winery: 'Château Margaux', typeId: 1, region: 'Margaux', year: 2011 },
    ];
    const { service, web } = setup(searchWeb(results));
    expect((await service.lookup('u1', 'vivino', MARGAUX)).sourceUrl).toBe(`${VIVINO}/w/1127795?year=2015`);
    expect(opened(web.requests)).toEqual([`${VIVINO}/w/1127795?year=2015`]);
  });

  it('#1126-AC4: proposes nothing rather than another wine of the producer\'s', async () => {
    const results = [
      { id: 3890209, name: 'Pauillac de Lynch-Bages', winery: 'Château Lynch-Bages', typeId: 1, region: 'Pauillac', year: 2018 },
      { id: 1579808, name: 'Echo de Lynch-Bages Pauillac', winery: 'Château Lynch-Bages', typeId: 1, region: 'Pauillac', year: 2018 },
      { id: 1136586, name: 'Musar Jeune Rouge', winery: 'Château Musar', typeId: 1, region: 'Bekaa Valley', year: 2018 },
    ];
    const { service, web } = setup(searchWeb(results));
    await expect(service.lookup('u1', 'vivino', { producer: 'Château Lynch-Bages', name: 'Château Lynch-Bages', vintage: 2018, category: 'wine', color: 'red' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    await expect(service.lookup('u1', 'vivino', { producer: 'Château Musar', vintage: 2018, category: 'wine', color: 'red' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    expect(opened(web.requests)).toEqual([]);
  });

  it('#1126-AC4: the name typed passes before a name with more to it; words of many wines aside', async () => {
    const riscal = [
      { id: 1135982, name: 'Gran Reserva', winery: 'Marqués de Riscal', typeId: 1, region: 'Rioja', year: 2019 },
      { id: 1163903, name: 'Reserva', winery: 'Marqués de Riscal', typeId: 1, region: 'Rioja', year: 2020 },
    ];
    const { service } = setup(searchWeb(riscal));
    expect((await service.lookup('u1', 'vivino', { producer: 'Marqués de Riscal', name: 'Reserva', vintage: 2019, category: 'wine', color: 'red' })).sourceUrl)
      .toBe(`${VIVINO}/w/1163903?year=2019`);
    const drc = [
      { id: 2405265, name: 'Romanée-Conti Monopole', winery: 'Domaine de La Romanée-Conti', typeId: 1, region: 'Romanée-Conti Grand Cru', year: 2017 },
      { id: 83912, name: 'Romanée-Conti Grand Cru', winery: 'Domaine de La Romanée-Conti', typeId: 1, region: 'Romanée-Conti Grand Cru', year: 2017 },
    ];
    const other = setup(searchWeb(drc));
    expect((await other.service.lookup('u1', 'vivino', { producer: 'Domaine de la Romanée-Conti', name: 'Romanée-Conti', vintage: 2017, category: 'wine', color: 'red' })).sourceUrl)
      .toBe(`${VIVINO}/w/83912?year=2017`);
  });

  it('#1126-AC2: opens no wine whose type contradicts what was typed', async () => {
    const guigal = [
      { id: 7773, name: 'Côtes-du-Rhône Rouge', winery: 'E. Guigal', typeId: 1, region: 'Côtes-du-Rhône' },
      { id: 9999, name: 'Côtes-du-Rhône Brut', winery: 'E. Guigal', typeId: 3, region: 'Côtes-du-Rhône' },
    ];
    const { service, web } = setup(searchWeb(guigal));
    await expect(service.lookup('u1', 'vivino', { producer: 'Guigal', name: 'Côtes du Rhône', category: 'wine', color: 'white' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_OTHER_COLOR_ONLY' });
    await expect(service.lookup('u1', 'vivino', { producer: 'Guigal', name: 'Côtes du Rhône', category: 'sparkling' }))
      .resolves.toMatchObject({ sourceUrl: `${VIVINO}/w/9999` });
    expect(opened(web.requests)).toEqual([`${VIVINO}/w/9999`]);
  });

  it('#1126-AC4: a colour, a lone letter or a word of many wines nobody typed makes another wine', async () => {
    const ruinart = [
      { id: 1, name: 'Rosé Brut Champagne', winery: 'Ruinart', typeId: 3, region: 'Champagne' },
      { id: 2, name: 'Blanc de Blancs Brut Champagne', winery: 'Ruinart', typeId: 3, region: 'Champagne' },
    ];
    const a = setup(searchWeb(ruinart));
    await expect(a.service.lookup('u1', 'vivino', { producer: 'Ruinart', category: 'sparkling' })).rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    expect(opened(a.web.requests)).toEqual([]);

    const yquem = [
      { id: 1507801, name: "Y d'Yquem", winery: "Château d'Yquem", typeId: 2, region: 'Bordeaux', year: 2015 },
      { id: 1153863, name: 'Sauternes', winery: "Château d'Yquem", typeId: 7, region: 'Sauternes', year: 2015 },
    ];
    const b = setup(searchWeb(yquem));
    expect((await b.service.lookup('u1', 'vivino', { producer: "Château d'Yquem", vintage: 2015, category: 'wine', color: 'white' })).sourceUrl)
      .toBe(`${VIVINO}/w/1153863?year=2015`);
    expect(opened(b.web.requests)).toEqual([`${VIVINO}/w/1153863?year=2015`]);

    const lynch = [
      { id: 79264, name: 'Blanc de Lynch-Bages', winery: 'Château Lynch-Bages', typeId: 2, region: 'Bordeaux', year: 2018 },
      { id: 5, name: 'Pauillac (Grand Cru Classé)', winery: 'Château Lynch-Bages', typeId: 1, region: 'Pauillac', year: 2018 },
    ];
    const c = setup(searchWeb(lynch));
    expect((await c.service.lookup('u1', 'vivino', { producer: 'Château Lynch-Bages', vintage: 2018, category: 'wine' })).sourceUrl)
      .toBe(`${VIVINO}/w/5?year=2018`);
  });

  it('#1126-AC4: a name of words of many wines only is the wine named so, never another', async () => {
    const riscal = [{ id: 1135982, name: 'Gran Reserva', winery: 'Marqués de Riscal', typeId: 1, region: 'Rioja', year: 2019 }];
    const a = setup(searchWeb(riscal));
    await expect(a.service.lookup('u1', 'vivino', { producer: 'Marqués de Riscal', name: 'Reserva', vintage: 2019, category: 'wine', color: 'red' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    const billecart = [
      { id: 1, name: 'Brut Rosé Champagne', winery: 'Billecart-Salmon', typeId: 3, region: 'Champagne' },
      { id: 2, name: 'Brut Réserve Champagne', winery: 'Billecart-Salmon', typeId: 3, region: 'Champagne' },
    ];
    const b = setup(searchWeb(billecart));
    expect((await b.service.lookup('u1', 'vivino', { producer: 'Billecart-Salmon', name: 'Brut Réserve', category: 'sparkling' })).sourceUrl)
      .toBe(`${VIVINO}/w/2`);
    expect(opened(b.web.requests)).toEqual([`${VIVINO}/w/2`]);
  });

  it('#1126-AC4: « Brut » alone does not make a champagne another one', async () => {
    const dp = [
      { id: 2114480, name: 'Brut Rosé Champagne', winery: 'Dom Pérignon', typeId: 3, region: 'Champagne', year: 2013 },
      { id: 1127808, name: 'Oenothèque Brut Champagne', winery: 'Dom Pérignon', typeId: 3, region: 'Champagne', year: 2013 },
      { id: 86684, name: 'Brut Champagne', winery: 'Dom Pérignon', typeId: 3, region: 'Champagne', year: 2013 },
    ];
    const { service, web } = setup(searchWeb(dp));
    expect((await service.lookup('u1', 'vivino', { producer: 'Dom Pérignon', name: 'Vintage', vintage: 2013, category: 'sparkling' })).sourceUrl)
      .toBe(`${VIVINO}/w/86684?year=2013`);
    expect(opened(web.requests)).toEqual([`${VIVINO}/w/86684?year=2013`]);
  });

  it('#1126-AC2: every word of the producer is the winery\'s', async () => {
    const pichon = [{ id: 1, name: 'Pauillac (Grand Cru Classé)', winery: 'Château Pichon Longueville Comtesse de Lalande', typeId: 1, region: 'Pauillac' }];
    const { service, web } = setup(searchWeb(pichon));
    await expect(service.lookup('u1', 'vivino', { producer: 'Château Pichon Longueville Baron', category: 'wine', color: 'red' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    expect(opened(web.requests)).toEqual([]);
  });

  it('#1126-AC4: a page reached by its link only is judged by its names too', async () => {
    const search = vivinoSearchPage([{ slug: 'chateau-margaux-pavillon-rouge-du-chateau-margaux', id: 6020, year: 2015 }]);
    const pavillon = vintageState({ name: 'Pavillon Rouge du Château Margaux' });
    const { service } = setup((url) => (url.includes('/explore?') ? html(search) : url.includes('/w/6020') ? html(vivinoWinePage(pavillon)) : undefined));
    await expect(service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
  });

  it('#1126-AC4: a wine named after its region and the estate is not the estate typed without « Château »', async () => {
    const lynch = [{ id: 3890209, name: 'Pauillac de Lynch-Bages', winery: 'Château Lynch-Bages', typeId: 1, region: 'Pauillac', year: 2018 }];
    const { service, web } = setup(searchWeb(lynch));
    await expect(service.lookup('u1', 'vivino', { producer: 'Lynch-Bages', vintage: 2018, category: 'wine', color: 'red' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    expect(opened(web.requests)).toEqual([]);
  });

  it('#1126-AC4: every word of a name of words of many wines is in Vivino\'s name', async () => {
    const riscal = [
      { id: 1163903, name: 'Reserva', winery: 'Marqués de Riscal', typeId: 1, region: 'Rioja', year: 2019 },
      { id: 7, name: 'Rioja', winery: 'Marqués de Riscal', typeId: 1, region: 'Rioja', year: 2019 },
    ];
    const a = setup(searchWeb(riscal));
    await expect(a.service.lookup('u1', 'vivino', { producer: 'Marqués de Riscal', name: 'Gran Reserva', vintage: 2019, category: 'wine', color: 'red' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    const drappier = [{ id: 8, name: 'Brut Champagne', winery: 'Drappier', typeId: 3, region: 'Champagne' }];
    const b = setup(searchWeb(drappier));
    for (const name of ['Brut Nature', 'Extra Brut', 'Demi-Sec']) {
      await expect(b.service.lookup('u1', 'vivino', { producer: 'Drappier', name, category: 'sparkling' })).rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    }
    expect(opened([...a.web.requests, ...b.web.requests])).toEqual([]);
  });

  it('#1126-AC4: a name typed that is the region\'s only is the wine named so, never another cuvée', async () => {
    const tempier = [{ id: 9, name: 'Bandol Cabassaou', winery: 'Domaine Tempier', typeId: 1, region: 'Bandol' }];
    const { service } = setup(searchWeb(tempier));
    await expect(service.lookup('u1', 'vivino', { producer: 'Domaine Tempier', name: 'Bandol Rouge', category: 'wine', color: 'red' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
  });

  it('#1126-AC2: the producer typed with a word of a house or an initial is the winery; another estate never', async () => {
    const cases: Array<[string, string]> = [
      ['Bodegas Muga', 'Muga'], ['Weingut Dr. Loosen', 'Dr. Loosen'], ['Marchesi Antinori', 'Antinori'], ['E. Guigal', 'Guigal'],
    ];
    for (const [producer, winery] of cases) {
      const { service } = setup(searchWeb([{ id: 10, name: 'Reserva', winery, typeId: 1, region: 'Rioja' }]));
      expect((await service.lookup('u1', 'vivino', { producer, name: 'Reserva', category: 'wine', color: 'red' })).sourceUrl).toBe(`${VIVINO}/w/10`);
    }
    const others: Array<[string, string]> = [
      ['Louis Latour', 'Château Latour'], ['Château Latour-Martillac', 'Château Latour'],
      ['Château La Mission Haut-Brion', 'Château Haut-Brion'], ['Château Canon-La-Gaffelière', 'Château Canon'],
    ];
    for (const [producer, winery] of others) {
      const { service, web } = setup(searchWeb([{ id: 11, name: 'Pessac-Léognan (Premier Grand Cru Classé)', winery, typeId: 1, region: 'Pessac-Léognan' }]));
      await expect(service.lookup('u1', 'vivino', { producer, category: 'wine', color: 'red' })).rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
      expect(opened(web.requests)).toEqual([]);
    }
  });

  it('#1126-AC4: « Grand vin » typed names the estate\'s own wine', async () => {
    const latour = [{ id: 12, name: 'Pauillac (Premier Grand Cru Classé)', winery: 'Château Latour', typeId: 1, region: 'Pauillac', year: 2010 }];
    const { service } = setup(searchWeb(latour));
    expect((await service.lookup('u1', 'vivino', { producer: 'Château Latour', name: 'Grand Vin', vintage: 2010, category: 'wine', color: 'red' })).sourceUrl)
      .toBe(`${VIVINO}/w/12?year=2010`);
  });

  it('#1126-AC2: says « another colour only » for the wine typed in another colour, never for another wine', async () => {
    const guigal = [{ id: 7773, name: 'Côtes-du-Rhône Rouge', winery: 'E. Guigal', typeId: 1, region: 'Côtes-du-Rhône' }];
    const a = setup(searchWeb(guigal));
    await expect(a.service.lookup('u1', 'vivino', { producer: 'Guigal', name: 'Côtes du Rhône', category: 'wine', color: 'white' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_OTHER_COLOR_ONLY' });
    // Reached by its link only, Pavillon Blanc is another wine than Château Margaux, not its white.
    const search = vivinoSearchPage([{ slug: 'chateau-margaux-pavillon-blanc-du-chateau-margaux', id: 6019, year: 2015 }]);
    const page = vintageState({ name: 'Pavillon Blanc du Château Margaux', typeId: 2 });
    const b = setup((url) => (url.includes('/explore?') ? html(search) : url.includes('/w/6019') ? html(vivinoWinePage(page)) : undefined));
    await expect(b.service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
  });

  it('#1126-AC2: an estate\'s white is not its own wine in another colour', async () => {
    const lynch = [{ id: 79264, name: 'Blanc de Lynch-Bages', winery: 'Château Lynch-Bages', typeId: 2, region: 'Bordeaux', year: 2018 }];
    const { service } = setup(searchWeb(lynch));
    await expect(service.lookup('u1', 'vivino', { producer: 'Château Lynch-Bages', vintage: 2018, category: 'wine', color: 'red' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
  });

  it('#1126-AC2: does not say « another colour only » when the producer has wines in the colour typed', async () => {
    const results = [
      { id: 79264, name: 'Blanc de Lynch-Bages', winery: 'Château Lynch-Bages', typeId: 2, region: 'Bordeaux', year: 2018 },
      { id: 1579808, name: 'Echo de Lynch-Bages Pauillac', winery: 'Château Lynch-Bages', typeId: 1, region: 'Pauillac', year: 2018 },
    ];
    const { service } = setup(searchWeb(results));
    await expect(service.lookup('u1', 'vivino', { producer: 'Château Lynch-Bages', vintage: 2018, category: 'wine', color: 'red' }))
      .rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    expect((await service.lookup('u1', 'vivino', { producer: 'Château Lynch-Bages', vintage: 2018, category: 'wine', color: 'white' })).sourceUrl)
      .toBe(`${VIVINO}/w/79264?year=2018`);
  });
});
