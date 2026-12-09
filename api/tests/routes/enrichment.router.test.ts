import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { fetchRemoteImage, saveRemoteImage } from '../../src/lib/remote-image';

// FEAT-121 (#999): the routes of « Compléter depuis Vivino / un lien » —
// members only, a lookup writes nothing, a photo goes through the server.
// The service is the real one, reading pages built for the test.

const world = vi.hoisted(() => ({
  sources: [] as string[],
  route: (_url: string): Response | undefined => undefined,
  requests: [] as string[],
  fetchImage: undefined as unknown as Mock<typeof fetchRemoteImage>,
  saveImage: undefined as unknown as Mock<typeof saveRemoteImage>,
}));

vi.mock('../../src/middleware/auth.middleware', () => ({
  authMiddleware: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = req.header('x-test-user');
    if (!user) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    req.userId = user;
    next();
  },
}));
vi.mock('../../src/services/system-config.service', () => ({
  systemConfigService: { enabledEnrichmentSources: vi.fn(async () => world.sources) },
}));
vi.mock('../../src/services/enrichment/enrichment.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/services/enrichment/enrichment.service')>();
  world.fetchImage = vi.fn<typeof fetchRemoteImage>();
  world.saveImage = vi.fn<typeof saveRemoteImage>();
  return {
    ...actual,
    enrichmentService: actual.createEnrichmentService({
      fetchPage: async (url) => {
        world.requests.push(url);
        return world.route(url) ?? new Response('', { status: 404, headers: { 'content-type': 'text/html' } });
      },
      sleep: async () => undefined,
      fetchImage: (...args) => world.fetchImage(...args),
      saveImage: (...args) => world.saveImage(...args),
    }),
  };
});

import { enrichmentRouter } from '../../src/routes/enrichment.router';
import { errorMiddleware } from '../../src/middleware/error.middleware';
import { VIVINO, html, vintageState, vivinoSearchPage, vivinoWinePage } from '../support/enrichment-pages';

const app = express();
app.use(express.json());
app.use('/api/enrichment', enrichmentRouter);
app.use(errorMiddleware);

const member = (user = 'u1') => ({ 'x-test-user': user });
const MARGAUX = { producer: 'Château Margaux', name: 'Château Margaux', vintage: 2015, category: 'wine', color: 'red' };
const PHOTO = 'https://images.vivino.com/thumbs/margaux_bottle_large.png';

function vivinoPages(url: string): Response | undefined {
  if (url.startsWith(`${VIVINO}/search/wines?`)) {
    return html(vivinoSearchPage([{ slug: 'chateau-margaux-premier-grand-cru-classe', id: 1127, year: 2015 }]));
  }
  if (url.startsWith(`${VIVINO}/w/1127`)) return html(vivinoWinePage(vintageState()));
  return undefined;
}

beforeEach(() => {
  world.sources = ['vivino', 'link'];
  world.route = vivinoPages;
  world.requests = [];
  world.fetchImage.mockReset();
  world.saveImage.mockReset();
});

describe('GET /api/enrichment/status (FEAT-121)', () => {
  it('FEAT-121-AC1: lists only the sources switched on, none on a new instance', async () => {
    world.sources = [];
    expect((await request(app).get('/api/enrichment/status').set(member())).body).toEqual({ data: { sources: [] } });
    world.sources = ['vivino'];
    expect((await request(app).get('/api/enrichment/status').set(member())).body).toEqual({ data: { sources: ['vivino'] } });
    world.sources = ['link'];
    expect((await request(app).get('/api/enrichment/status').set(member())).body).toEqual({ data: { sources: ['link'] } });
  });

  it('FEAT-121-AC10: is for members signed in only', async () => {
    expect((await request(app).get('/api/enrichment/status')).status).toBe(401);
    expect((await request(app).post('/api/enrichment/vivino/lookup').send(MARGAUX)).status).toBe(401);
  });
});

describe('POST /api/enrichment/:source/lookup (FEAT-121)', () => {
  it('FEAT-121-AC2: answers the proposal of the wine\'s page, dated', async () => {
    const res = await request(app).post('/api/enrichment/vivino/lookup').set(member()).send(MARGAUX);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      source: 'vivino', siteName: 'Vivino', sourceUrl: `${VIVINO}/w/1127?year=2015`,
      fields: { color: 'red', region: 'Margaux', appellation: 'Margaux' },
      vivinoRating: { rating: 4.2, ratingCount: 1234 },
    });
    expect(Date.parse(res.body.data.readAt)).not.toBeNaN();
  });

  it('FEAT-121-AC1: a source switched off answers ENRICHMENT_SOURCE_DISABLED and sends nothing', async () => {
    world.sources = ['vivino'];
    const res = await request(app).post('/api/enrichment/link/lookup').set(member()).send({ url: 'https://shop.example/vin' });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'ENRICHMENT_SOURCE_DISABLED' });
    expect(world.requests).toEqual([]);
  });

  it('FEAT-121-AC8: answers the stable code of what was not found', async () => {
    world.route = (url) => (url.includes('/search/') ? html(vivinoSearchPage([])) : undefined);
    const res = await request(app).post('/api/enrichment/vivino/lookup').set(member())
      .send({ ...MARGAUX, producer: 'Domaine Introuvable' });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'ENRICHMENT_NO_MATCH' });
  });

  it('FEAT-121-AC8: a source that cannot be reached is a 503 with its code', async () => {
    world.route = () => html('', 500);
    const res = await request(app).post('/api/enrichment/vivino/lookup').set(member()).send({ ...MARGAUX, vintage: 2001 });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: 'ENRICHMENT_SOURCE_UNAVAILABLE' });
  });

  it('FEAT-121-AC10: Vivino is not offered for spirits and cigars; the producer is required', async () => {
    for (const category of ['spirit', 'cigar']) {
      const res = await request(app).post('/api/enrichment/vivino/lookup').set(member()).send({ ...MARGAUX, category });
      expect(res.status).toBe(400);
    }
    const res = await request(app).post('/api/enrichment/vivino/lookup').set(member()).send({ ...MARGAUX, producer: '' });
    expect(res.status).toBe(400);
    expect(world.requests).toEqual([]);
  });

  it('answers 404 for a source Glou does not know', async () => {
    expect((await request(app).post('/api/enrichment/whiskybase/lookup').set(member()).send({})).status).toBe(404);
  });

  it('FEAT-121-AC11: reads a pasted http:// address over https', async () => {
    world.route = (url) => (url === 'https://shop.example/vin'
      ? html('<html><head><meta property="og:title" content="Cuvée Exemple 2020"></head></html>')
      : undefined);
    const res = await request(app).post('/api/enrichment/link/lookup').set(member()).send({ url: 'http://shop.example/vin' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ source: 'link', sourceUrl: 'https://shop.example/vin', siteName: 'shop.example', fields: { name: 'Cuvée Exemple', vintage: 2020 } });
    expect(world.requests).toEqual(['https://shop.example/vin']);
  });

  it('refuses a member\'s lookups past the quota with the #640 contract', async () => {
    world.route = (url) => html(`<html><head><meta property="og:title" content="Vin ${url}"></head></html>`);
    for (let i = 0; i < 30; i++) {
      expect((await request(app).post('/api/enrichment/link/lookup').set(member('quota')).send({ url: `https://shop.example/q${i}` })).status).toBe(200);
    }
    const res = await request(app).post('/api/enrichment/link/lookup').set(member('quota')).send({ url: 'https://shop.example/q-last' });
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ error: 'TOO_MANY_REQUESTS', retryAfter: expect.any(Number) });
    expect(Number(res.headers['retry-after'])).toBe(res.body.retryAfter);
  });
});

describe('Photo of a proposal (FEAT-121)', () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000', 'hex');

  it('FEAT-121-AC6: GET /photo-preview serves the photo of a proposal as an image, through the server', async () => {
    await request(app).post('/api/enrichment/vivino/lookup').set(member()).send(MARGAUX);
    world.fetchImage.mockResolvedValue({ bytes: PNG, ext: 'png' });
    const res = await request(app).get('/api/enrichment/photo-preview').set(member()).query({ source: 'vivino', url: PHOTO });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(res.body)).toEqual(PNG);
    expect(world.saveImage).not.toHaveBeenCalled();
  });

  it('FEAT-121-AC6: GET /photo-preview fetches no address a proposal does not give', async () => {
    const res = await request(app).get('/api/enrichment/photo-preview').set(member()).query({ source: 'vivino', url: 'https://evil.example/a.png' });
    expect(res.status).toBe(404);
    const insecure = await request(app).get('/api/enrichment/photo-preview').set(member()).query({ source: 'vivino', url: 'http://images.vivino.com/a.png' });
    expect(insecure.status).toBe(400);
    expect(world.fetchImage).not.toHaveBeenCalled();
  });

  it('FEAT-121-AC6: POST /photo stores the photo and answers its path; a failure answers its code', async () => {
    await request(app).post('/api/enrichment/vivino/lookup').set(member()).send(MARGAUX);
    world.saveImage.mockResolvedValueOnce('/uploads/products/abc.png');
    const stored = await request(app).post('/api/enrichment/photo').set(member()).send({ source: 'vivino', url: PHOTO });
    expect(stored.body).toEqual({ data: { path: '/uploads/products/abc.png' } });

    const { RemoteImageError } = await import('../../src/lib/remote-image');
    world.saveImage.mockRejectedValueOnce(new RemoteImageError('IMAGE_TOO_LARGE'));
    const tooLarge = await request(app).post('/api/enrichment/photo').set(member()).send({ source: 'vivino', url: PHOTO });
    expect(tooLarge.body).toEqual({ error: 'ENRICHMENT_PHOTO_TOO_LARGE' });
  });
});
