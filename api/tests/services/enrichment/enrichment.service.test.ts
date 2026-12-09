import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/services/system-config.service', () => ({
  systemConfigService: { enabledEnrichmentSources: vi.fn(async () => []) },
}));

import {
  ENRICHMENT_CACHE_MAX, LOOKUP_QUOTA, LookupQuotaError, createEnrichmentService, type EnrichmentDeps,
} from '../../../src/services/enrichment/enrichment.service';
import { RemoteImageError } from '../../../src/lib/remote-image';
import type { EnrichmentSourceId, VivinoLookupQuery } from '../../../../shared/enrichment';
import { VIVINO, fakeWeb, html, vintageState, vivinoSearchPage, vivinoWinePage } from '../../support/enrichment-pages';

// FEAT-121 (#999): what the service keeps for the instance — the memory of
// lookups, the lookups in progress, the members' quota, the switches — and
// the photo of a proposal, shown and stored through the server only.

const DAY = 24 * 60 * 60 * 1000;
const MARGAUX: VivinoLookupQuery = { producer: 'Château Margaux', name: 'Château Margaux', vintage: 2015, category: 'wine', color: 'red' };
const PHOTO = 'https://images.vivino.com/thumbs/margaux_bottle_large.png';

let clock: number;
beforeEach(() => {
  clock = Date.parse('2026-12-05T10:00:00Z');
});

function vivinoAndShops(url: string): Response | undefined {
  if (url.startsWith(`${VIVINO}/search/wines?`)) {
    return html(vivinoSearchPage([{ slug: 'chateau-margaux-premier-grand-cru-classe', id: 1127, year: 2015 }]));
  }
  if (url.startsWith(`${VIVINO}/w/1127`)) return html(vivinoWinePage(vintageState()));
  if (url.startsWith('https://shop.example/')) {
    return html(`<html><head><meta property="og:title" content="Vin ${new URL(url).pathname}"></head></html>`);
  }
  return undefined;
}

function setup(overrides: Partial<EnrichmentDeps> = {}, sources: EnrichmentSourceId[] = ['vivino', 'link']) {
  const web = fakeWeb(vivinoAndShops);
  const deps = {
    fetchPage: web.fetchPage,
    enabledSources: vi.fn(async () => sources),
    now: () => clock,
    sleep: async (ms: number) => { clock += ms; },
    random: () => 0,
    fetchImage: vi.fn(),
    saveImage: vi.fn(),
    ...overrides,
  } satisfies Partial<EnrichmentDeps>;
  return { service: createEnrichmentService(deps), web, deps };
}

const shop = (i: number | string) => ({ url: `https://shop.example/vin-${i}` });

describe('Memory of lookups (FEAT-121)', () => {
  it('FEAT-121-AC9: the same wine looked up again is answered from memory, without a request', async () => {
    const { service, web } = setup();
    const first = await service.lookup('u1', 'vivino', MARGAUX);
    const sent = web.requests.length;
    // Typed differently (case, spaces): the same wine.
    const second = await service.lookup('u2', 'vivino', { ...MARGAUX, producer: '  château MARGAUX ' });
    expect(second).toEqual(first);
    expect(web.requests).toHaveLength(sent);
  });

  it('FEAT-121-AC9: a restart loses the memory: the lookup goes out to Vivino again', async () => {
    const before = setup();
    await before.service.lookup('u1', 'vivino', MARGAUX);
    const after = setup();
    await after.service.lookup('u1', 'vivino', MARGAUX);
    expect(after.web.requests.length).toBeGreaterThan(0);
  });

  it('remembers a wine found for 30 days', async () => {
    const { service, web } = setup();
    await service.lookup('u1', 'vivino', MARGAUX);
    const sent = web.requests.length;
    clock += 30 * DAY - 1;
    await service.lookup('u1', 'vivino', MARGAUX);
    expect(web.requests).toHaveLength(sent);
    clock += 2;
    await service.lookup('u1', 'vivino', MARGAUX);
    expect(web.requests.length).toBeGreaterThan(sent);
  });

  it('remembers a wine not found for 1 day', async () => {
    const { service, web } = setup();
    const unknown = { ...MARGAUX, producer: 'Domaine Inconnu', name: 'Cuvée Rare' };
    await expect(service.lookup('u1', 'vivino', unknown)).rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    const sent = web.requests.length;
    await expect(service.lookup('u1', 'vivino', unknown)).rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    expect(web.requests).toHaveLength(sent);
    clock += DAY + 1;
    await expect(service.lookup('u1', 'vivino', unknown)).rejects.toMatchObject({ code: 'ENRICHMENT_NO_MATCH' });
    expect(web.requests.length).toBeGreaterThan(sent);
  });

  it('never remembers a failure', async () => {
    let fail = true;
    const web = fakeWeb((url) => (fail ? html('', 503) : vivinoAndShops(url)));
    const { service } = setup({ fetchPage: web.fetchPage });
    await expect(service.lookup('u1', 'link', shop(1))).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_UNAVAILABLE' });
    fail = false;
    await expect(service.lookup('u1', 'link', shop(1))).resolves.toMatchObject({ source: 'link' });
  });

  it(`keeps ${ENRICHMENT_CACHE_MAX} answers at most, the least recently used leaving first`, async () => {
    const { service, web } = setup();
    // Members of their own, so that no quota stands in the way.
    for (let i = 0; i <= ENRICHMENT_CACHE_MAX; i++) {
      await service.lookup(`m${i}`, 'link', shop(i));
      if (i === 0) continue;
      if (i === 1) await service.lookup('m0', 'link', shop(0)); // used again: kept
    }
    const sent = web.requests.length;
    await service.lookup('x', 'link', shop(0));
    expect(web.requests).toHaveLength(sent);
    await service.lookup('x', 'link', shop(1));
    expect(web.requests).toHaveLength(sent + 1);
  });

  it('two identical lookups at the same time share one series of requests', async () => {
    const { service, web } = setup();
    const [a, b] = await Promise.all([service.lookup('u1', 'vivino', MARGAUX), service.lookup('u2', 'vivino', MARGAUX)]);
    expect(a).toEqual(b);
    expect(web.requests).toHaveLength(2);
  });
});

describe('Quota per member (FEAT-121)', () => {
  it(`refuses the ${LOOKUP_QUOTA + 1}st lookup of 10 minutes that would go out, with the time to wait`, async () => {
    const { service, web } = setup();
    for (let i = 0; i < LOOKUP_QUOTA; i++) await service.lookup('u1', 'link', shop(i));
    clock += 60 * 1000;
    const refused = await service.lookup('u1', 'link', shop('over')).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(LookupQuotaError);
    expect((refused as LookupQuotaError).retryAfter).toBe(9 * 60);
    expect(web.requests).toHaveLength(LOOKUP_QUOTA);
    // Another member is not held back.
    await expect(service.lookup('u2', 'link', shop('over'))).resolves.toMatchObject({ source: 'link' });
    clock += 9 * 60 * 1000;
    await expect(service.lookup('u1', 'link', shop('later'))).resolves.toMatchObject({ source: 'link' });
  });

  it('never counts nor refuses an answer from memory or a lookup joined in progress', async () => {
    const { service } = setup();
    await service.lookup('u2', 'link', shop('known'));
    for (let i = 0; i < LOOKUP_QUOTA; i++) await service.lookup('u1', 'link', shop('known'));
    await expect(service.lookup('u1', 'link', shop('new'))).resolves.toMatchObject({ source: 'link' });
  });
});

describe('Switches (FEAT-121)', () => {
  it('FEAT-121-AC1: a source switched off answers ENRICHMENT_SOURCE_DISABLED, sends nothing, serves nothing from memory', async () => {
    let on: EnrichmentSourceId[] = ['vivino', 'link'];
    const { service, web } = setup({ enabledSources: async () => on });
    await service.lookup('u1', 'vivino', MARGAUX);
    const sent = web.requests.length;
    on = ['link'];
    await expect(service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_DISABLED', status: 404 });
    await expect(service.lookup('u1', 'vivino', { ...MARGAUX, vintage: 2016 })).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_DISABLED' });
    expect(web.requests).toHaveLength(sent);
    expect(await service.status()).toEqual({ sources: ['link'] });
  });

  it('FEAT-121-AC1: a source broken or paused does not touch the other one', async () => {
    const web = fakeWeb((url) => (url.includes('vivino') ? html('', 429) : vivinoAndShops(url)));
    const { service } = setup({ fetchPage: web.fetchPage });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(service.lookup('u1', 'vivino', MARGAUX)).rejects.toMatchObject({ code: 'ENRICHMENT_SOURCE_UNAVAILABLE' });
    await expect(service.lookup('u1', 'link', shop(1))).resolves.toMatchObject({ source: 'link' });
    vi.restoreAllMocks();
  });
});

describe('Photo of a proposal (FEAT-121)', () => {
  const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

  it('FEAT-121-AC6: shows the photo of a proposal in memory through the server, without storing it', async () => {
    const { service, deps } = setup({ fetchImage: vi.fn(async () => ({ bytes: PNG, ext: 'png' })) });
    const proposal = await service.lookup('u1', 'vivino', MARGAUX);
    expect(proposal.photo?.url).toBe(PHOTO);
    await expect(service.photoPreview('vivino', PHOTO)).resolves.toEqual({ bytes: PNG, contentType: 'image/png' });
    expect(deps.fetchImage).toHaveBeenCalledWith(PHOTO);
    expect(deps.saveImage).not.toHaveBeenCalled();
  });

  it('FEAT-121-AC6: is not an open proxy: an address no proposal gives is not fetched', async () => {
    const { service, deps } = setup({ fetchImage: vi.fn() });
    await service.lookup('u1', 'vivino', MARGAUX);
    await expect(service.photoPreview('vivino', 'https://evil.example/x.png')).rejects.toMatchObject({ status: 404 });
    await expect(service.photoPreview('link', PHOTO)).rejects.toMatchObject({ status: 404 });
    await expect(service.storePhoto('vivino', 'https://evil.example/x.png')).rejects.toMatchObject({ code: 'ENRICHMENT_PHOTO_FAILED' });
    expect(deps.fetchImage).not.toHaveBeenCalled();
    expect(deps.saveImage).not.toHaveBeenCalled();
  });

  it('FEAT-121-AC6: stores the photo checked with the instance\'s photos', async () => {
    const { service, deps } = setup({ saveImage: vi.fn(async () => '/uploads/products/abc.png') });
    await service.lookup('u1', 'vivino', MARGAUX);
    await expect(service.storePhoto('vivino', PHOTO)).resolves.toEqual({ path: '/uploads/products/abc.png' });
    expect(deps.saveImage).toHaveBeenCalledWith(PHOTO);
  });

  it('FEAT-121-AC6: a photo that cannot be downloaded answers ENRICHMENT_PHOTO_FAILED, a too large one ENRICHMENT_PHOTO_TOO_LARGE', async () => {
    const saveImage = vi.fn()
      .mockRejectedValueOnce(new RemoteImageError('FETCH_FAILED'))
      .mockRejectedValueOnce(new RemoteImageError('IMAGE_TOO_LARGE'));
    const { service } = setup({ saveImage });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await service.lookup('u1', 'vivino', MARGAUX);
    await expect(service.storePhoto('vivino', PHOTO)).rejects.toMatchObject({ code: 'ENRICHMENT_PHOTO_FAILED', status: 502 });
    await expect(service.storePhoto('vivino', PHOTO)).rejects.toMatchObject({ code: 'ENRICHMENT_PHOTO_TOO_LARGE' });
    vi.restoreAllMocks();
  });
});
