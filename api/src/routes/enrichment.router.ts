import { Router, type Request, type Response } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { notFound } from '../lib/errors';
import { enrichmentPhotoSchema, linkLookupSchema, vivinoLookupSchema } from '../schemas/enrichment.schema';
import { LookupQuotaError, enrichmentService } from '../services/enrichment/enrichment.service';
import { isEnrichmentSource, type EnrichmentProposal } from '../../../shared/enrichment';
import { TOO_MANY_REQUESTS_ERROR, type TooManyRequestsBody } from '../../../shared/auth';

// FEAT-121 (#999): completing a wine from a source. Members only — no guest
// route (a guest reads the values already applied, never looks anything up).
// A lookup writes nothing: the review screen applies the fields checked
// through the existing writes of the wine.

const router = Router();
router.use(authMiddleware);

// GET /api/enrichment/status — the sources switched on, to show their buttons or not.
router.get('/status', async (_req: Request, res: Response): Promise<void> => {
  res.json({ data: await enrichmentService.status() });
});

// POST /api/enrichment/:source/lookup — what the source proposes for the wine (nothing is written).
router.post('/:source/lookup', async (req: Request, res: Response): Promise<void> => {
  const { source } = req.params;
  if (!isEnrichmentSource(source)) throw notFound();
  let proposal: EnrichmentProposal;
  try {
    proposal = source === 'vivino'
      ? await enrichmentService.lookup(req.userId, 'vivino', vivinoLookupSchema.parse(req.body))
      : await enrichmentService.lookup(req.userId, 'link', linkLookupSchema.parse(req.body));
  } catch (error) {
    if (!(error instanceof LookupQuotaError)) throw error;
    // #640's contract for a 429: the stable code and how long to wait.
    const body: TooManyRequestsBody = { error: TOO_MANY_REQUESTS_ERROR, retryAfter: error.retryAfter };
    res.setHeader('Retry-After', String(error.retryAfter));
    res.status(429).json(body);
    return;
  }
  res.json({ data: proposal });
});

// GET /api/enrichment/photo-preview?source=&url= — the photo of a proposal in
// memory, through the server: the browser never loads an image from the
// source, and no other address is served (not an open proxy).
router.get('/photo-preview', async (req: Request, res: Response): Promise<void> => {
  const { source, url } = enrichmentPhotoSchema.parse(req.query);
  const photo = await enrichmentService.photoPreview(source, url);
  res.setHeader('Content-Type', photo.contentType);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(photo.bytes);
});

// POST /api/enrichment/photo — stores the photo of a proposal with the
// products' photos; the review then writes its path as the wine's photo.
router.post('/photo', async (req: Request, res: Response): Promise<void> => {
  const { source, url } = enrichmentPhotoSchema.parse(req.body);
  res.json({ data: await enrichmentService.storePhoto(source, url) });
});

export { router as enrichmentRouter };
