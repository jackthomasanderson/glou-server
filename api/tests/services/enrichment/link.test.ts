import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../src/services/system-config.service', () => ({
  systemConfigService: { enabledEnrichmentSources: vi.fn(async () => []) },
}));

import { createEnrichmentService } from '../../../src/services/enrichment/enrichment.service';
import { ENRICHMENT_PAGE_MAX_BYTES } from '../../../../shared/enrichment';
import { linkLookupSchema } from '../../../src/schemas/enrichment.schema';
import { fakeWeb, html } from '../../support/enrichment-pages';

// FEAT-121 (#999): « Compléter depuis un lien » — what a pasted page
// publishes about itself (JSON-LD, else OpenGraph), read from pages built
// for the test; the SSRF guard is the real one, and never reaches out.

let clock = Date.parse('2026-12-05T10:00:00Z');

function setup(route: (url: string) => Response | undefined) {
  const web = fakeWeb(route);
  const service = createEnrichmentService({
    fetchPage: web.fetchPage,
    enabledSources: async () => ['link'],
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    random: () => 0,
  });
  return { service, web };
}

const SHOP = 'https://www.cave-exemple.fr/vins/clos-du-test-2019';

const productPage = (product: unknown, head = '') => `<!DOCTYPE html><html><head>${head}
<script type="application/ld+json">${JSON.stringify(product)}</script></head><body><h1>Vin</h1></body></html>`;

const PRODUCT = {
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: 'Clos du Test 2019',
  brand: { '@type': 'Brand', name: 'Domaine Exemple' },
  image: ['/media/clos-du-test.jpg'],
  color: 'Rouge',
  offers: { '@type': 'Offer', price: '24.90', priceCurrency: 'EUR' },
  additionalProperty: [
    { '@type': 'PropertyValue', name: 'Degré d\'alcool', value: '13,5 % vol' },
    { '@type': 'PropertyValue', name: 'Cépages', value: 'Syrah 60 %, Grenache' },
    { '@type': 'PropertyValue', name: 'Région', value: 'Vallée du Rhône' },
    { '@type': 'PropertyValue', name: 'Appellation', value: 'Crozes-Hermitage' },
  ],
};

describe('Pasted link (FEAT-121)', () => {
  it('FEAT-121-AC11: proposes what the page\'s JSON-LD publishes, each value « selon » its site', async () => {
    const { service } = setup((url) => (url === SHOP ? html(productPage(PRODUCT)) : undefined));
    const proposal = await service.lookup('u1', 'link', { url: SHOP });
    expect(proposal).toMatchObject({
      source: 'link',
      sourceUrl: SHOP,
      siteName: 'cave-exemple.fr',
      fields: {
        name: 'Clos du Test',
        vintage: 2019,
        producer: 'Domaine Exemple',
        color: 'red',
        alcoholDegree: 13.5,
        grapeVarieties: ['Syrah', 'Grenache'],
        region: 'Vallée du Rhône',
        appellation: 'Crozes-Hermitage',
      },
      photo: { url: 'https://www.cave-exemple.fr/media/clos-du-test.jpg' },
      seenPrice: { amount: 24.9, currency: 'EUR' },
    });
    // A rating and a taste are Vivino's only.
    expect(proposal).not.toHaveProperty('vivinoRating');
    expect(proposal).not.toHaveProperty('vivinoTaste');
  });

  it('FEAT-121-AC11: finds the product in a @graph, and the lowest of several offers', async () => {
    const graph = {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebPage', name: 'Page' },
        { '@type': ['Product', 'Thing'], name: 'Cuvée Exemple', offers: { '@type': 'AggregateOffer', offers: [
          { '@type': 'Offer', price: 31, priceCurrency: 'EUR' }, { '@type': 'Offer', price: 29.5, priceCurrency: 'EUR' },
        ] } },
      ],
    };
    const { service } = setup(() => html(productPage(graph)));
    const proposal = await service.lookup('u1', 'link', { url: SHOP });
    expect(proposal.fields.name).toBe('Cuvée Exemple');
    expect(proposal.seenPrice).toEqual({ amount: 29.5, currency: 'EUR' });
  });

  it('FEAT-121-AC11: reads OpenGraph when the page has no JSON-LD product', async () => {
    const page = `<html><head>
<meta property="og:title" content="Ch&acirc;teau Exemple &amp; Fils 2018">
<meta property="og:image" content="https://cdn.cave-exemple.fr/p.png">
<meta property="product:price:amount" content="12.00"><meta property="product:price:currency" content="eur">
</head><body></body></html>`;
    const { service } = setup(() => html(page));
    const proposal = await service.lookup('u1', 'link', { url: SHOP });
    expect(proposal.fields).toMatchObject({ vintage: 2018 });
    expect(proposal.fields.name).toBe('Château Exemple & Fils');
    expect(proposal.photo).toEqual({ url: 'https://cdn.cave-exemple.fr/p.png' });
    expect(proposal.seenPrice).toEqual({ amount: 12, currency: 'EUR' });
  });

  it('#1132: a shop\'s site-wide Product is not the wine: the OpenGraph tags tell it, without the site\'s name or icon', async () => {
    // As lecarredesvins.com publishes it (2026-12-11): the shop as a Product, its reviews, its icon.
    const shopProduct = {
      '@context': 'https://schema.org/', '@type': 'Product', name: 'Le Carré Des Vins', brand: 'Le Carré Des Vins',
      image: 'https://www.lecarredesvins.com//img/favicon.ico',
      aggregateRating: { '@type': 'AggregateRating', ratingValue: '4.8', ratingCount: '5232' },
    };
    const head = `<meta property="og:title" content="Château Gloria 2018 - Le Carré Des Vins">
<meta property="og:image" content="">
<meta property="og:site_name" content="Le Carré Des Vins">
<meta property="og:image" content="https://www.lecarredesvins.com/25148-large_default/chateau-gloria-2018.jpg">`;
    const page = 'https://lecarredesvins.com/13842-chateau-gloria-2018-2806500.html';
    const { service } = setup(() => html(productPage(shopProduct, head)));
    const proposal = await service.lookup('u1', 'link', { url: page });
    expect(proposal.fields).toEqual({ name: 'Château Gloria', vintage: 2018 });
    expect(proposal.photo).toEqual({ url: 'https://www.lecarredesvins.com/25148-large_default/chateau-gloria-2018.jpg' });
  });

  it('#1132: a shop\'s Product named after its address is left out, its name cut from the title, an icon never the photo', async () => {
    const page = productPage({ '@type': 'Product', name: 'Cave Exemple', brand: 'Cave Exemple', image: '/favicon.png' },
      '<meta property="og:title" content="Cuvée Exemple 2020 | Cave Exemple"><meta property="og:image" content="/favicon.ico">');
    const { service } = setup(() => html(page));
    const proposal = await service.lookup('u1', 'link', { url: SHOP });
    expect(proposal.fields).toEqual({ name: 'Cuvée Exemple', vintage: 2020 });
    expect(proposal).not.toHaveProperty('photo');
  });

  it('#1132: a domaine\'s own Product, named after its site, with an offer and a photo, is the wine', async () => {
    const page = productPage({
      '@type': 'Product', name: 'Cave Exemple', brand: 'Cave Exemple', image: '/media/bouteille.jpg',
      offers: { '@type': 'Offer', price: '80', priceCurrency: 'EUR' },
      additionalProperty: [{ '@type': 'PropertyValue', name: 'Cépages', value: 'Merlot' }],
    }, '<meta property="og:site_name" content="Cave Exemple">');
    const { service } = setup(() => html(page));
    const proposal = await service.lookup('u1', 'link', { url: SHOP });
    expect(proposal.fields).toEqual({ producer: 'Cave Exemple', grapeVarieties: ['Merlot'] });
    expect(proposal.seenPrice).toEqual({ amount: 80, currency: 'EUR' });
    expect(proposal.photo).toEqual({ url: 'https://www.cave-exemple.fr/media/bouteille.jpg' });
  });

  it('#1132: a domaine selling its own wine keeps its name as the producer', async () => {
    const page = productPage({ '@type': 'Product', name: 'Clos du Test 2019', brand: 'Cave Exemple' },
      '<meta property="og:site_name" content="Cave Exemple">');
    const { service } = setup(() => html(page));
    const proposal = await service.lookup('u1', 'link', { url: SHOP });
    expect(proposal.fields).toEqual({ name: 'Clos du Test', vintage: 2019, producer: 'Cave Exemple' });
  });

  it('FEAT-121-AC11: a page that publishes nothing readable answers ENRICHMENT_NO_STRUCTURED_DATA', async () => {
    const { service } = setup(() => html('<html><head><title>Vin</title></head><body>Un vin.</body></html>'));
    await expect(service.lookup('u1', 'link', { url: SHOP })).rejects.toMatchObject({ code: 'ENRICHMENT_NO_STRUCTURED_DATA', status: 404 });
  });

  it('FEAT-121-AC11: an answer that is not a page (a PDF) publishes nothing readable', async () => {
    const { service } = setup(() => html('%PDF-1.7', 200, 'application/pdf'));
    await expect(service.lookup('u1', 'link', { url: SHOP })).rejects.toMatchObject({ code: 'ENRICHMENT_NO_STRUCTURED_DATA' });
  });

  it('FEAT-121-AC11: a page that does not answer reads as unavailable', async () => {
    const { service } = setup(() => html('', 404));
    await expect(service.lookup('u1', 'link', { url: SHOP })).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_UNAVAILABLE' });
  });

  it('stops reading a page past 5 MB: ENRICHMENT_PAGE_TOO_LARGE', async () => {
    const big = `<html><body>${'x'.repeat(ENRICHMENT_PAGE_MAX_BYTES)}</body></html>`;
    const { service } = setup(() => html(big));
    await expect(service.lookup('u1', 'link', { url: SHOP })).rejects.toMatchObject({ code: 'ENRICHMENT_PAGE_TOO_LARGE' });
  });

  it('refuses a page declared larger than 5 MB before reading it', async () => {
    const declared = new Response('<html></html>', {
      headers: { 'content-type': 'text/html', 'content-length': String(ENRICHMENT_PAGE_MAX_BYTES + 1) },
    });
    const { service } = setup(() => declared);
    await expect(service.lookup('u1', 'link', { url: SHOP })).rejects.toMatchObject({ code: 'ENRICHMENT_PAGE_TOO_LARGE' });
  });

  it('a site that refuses does not pause the pasted links of other sites', async () => {
    const { service, web } = setup((url) => (url.includes('refuse') ? html('', 429) : html(productPage(PRODUCT))));
    await expect(service.lookup('u1', 'link', { url: 'https://refuse.example/vin' })).rejects.toThrow();
    await expect(service.lookup('u1', 'link', { url: SHOP })).resolves.toMatchObject({ source: 'link' });
    expect(web.requests).toHaveLength(2);
  });

  it('reads an http:// address over https, and refuses any other scheme', () => {
    expect(linkLookupSchema.parse({ url: 'http://www.cave-exemple.fr/vin#avis' }).url).toBe('https://www.cave-exemple.fr/vin#avis');
    for (const url of ['ftp://cave-exemple.fr/vin', 'file:///etc/passwd', 'javascript:alert(1)', 'cave-exemple.fr']) {
      expect(linkLookupSchema.safeParse({ url }).success).toBe(false);
    }
  });

  it('remembers a page under its address without its fragment', async () => {
    const { service, web } = setup(() => html(productPage(PRODUCT)));
    await service.lookup('u1', 'link', { url: `${SHOP}#avis` });
    await service.lookup('u1', 'link', { url: SHOP });
    expect(web.requests.map((r) => r.url)).toEqual([SHOP]);
  });
});

describe('Pasted link: the SSRF guard (FEAT-121)', () => {
  // The real guard (resolveSafeUrl): an address literal is checked without DNS.
  const fetchSpy = vi.fn();
  beforeEach(() => {
    fetchSpy.mockReset();
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => vi.unstubAllGlobals());

  const guarded = () => createEnrichmentService({ enabledSources: async () => ['link'] });

  it.each(['https://127.0.0.1/vin', 'https://[::1]/vin', 'https://169.254.169.254/latest/meta-data', 'https://10.0.0.7/vin', 'https://192.168.1.10/vin'])(
    'never reads a private, loopback or link-local address (%s)',
    async (url) => {
      await expect(guarded().lookup('u1', 'link', { url })).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_UNAVAILABLE' });
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it('re-checks a redirect: a public page sending to the internal network is not followed', async () => {
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://127.0.0.1:11434/api' } }));
    await expect(guarded().lookup('u1', 'link', { url: 'https://93.184.216.34/vin' })).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_UNAVAILABLE' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });
});
