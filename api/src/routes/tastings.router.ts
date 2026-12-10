import { Router, Request, Response } from 'express';
import { tastingsService } from '../services/tastings.service';
import { bulkDeleteTastingsSchema, tastingCreateSchema, tastingPatchSchema } from '../schemas/tastings.schema';
import { paginationQuerySchema } from '../schemas/pagination.schema';
import { authMiddleware } from '../middleware/auth.middleware';
import { firstStr, routeParam } from '../lib/http';
import { logTastingBulkDeletion, logTastingDeletion } from '../lib/tasting-audit';

const router = Router();
router.use(authMiddleware);

// Error handling contract for this router (and the template for the others):
// no handler builds a 500 response of its own. A rejected promise is forwarded
// by Express 5 to `errorMiddleware`, which logs the real error and maps it to a
// status — so a failure is never silently swallowed (ISSUE_063) and a client
// mistake never reads as a server fault (ISSUE_105).

const listQuerySchema = paginationQuerySchema({ defaultLimit: 20, maxLimit: 50 });

router.get('/', async (req: Request, res: Response) => {
  const query = listQuerySchema.safeParse(req.query);
  if (!query.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', details: query.error.format() });
  }
  const itemId = firstStr(req.query.itemId);
  const search = firstStr(req.query.search);
  const productId = firstStr(req.query.productId);
  const result = await tastingsService.list(query.data.page, query.data.limit, itemId, search, productId);
  res.json({ data: result });
});

// FEAT-117: the ids of every tasting matching the journal's filters, for
// "Sélectionner les N qui correspondent aux filtres" (same filters as GET /).
router.get('/ids', async (req: Request, res: Response) => {
  const result = await tastingsService.matchingIds(
    firstStr(req.query.itemId),
    firstStr(req.query.search),
    firstStr(req.query.productId),
  );
  res.json({ data: result });
});

router.post('/', async (req: Request, res: Response) => {
  const userId = req.userId!;
  const validation = tastingCreateSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', details: validation.error.format() });
  }
  // 404 ITEM_NOT_FOUND / PRODUCT_NOT_FOUND, 400 ITEM_NOT_IN_PRODUCT: thrown as AppError.
  const note = await tastingsService.create(userId, validation.data);
  res.status(201).json({ data: note });
});

router.patch('/:id', async (req: Request, res: Response) => {
  const id = routeParam(req.params.id);
  const validation = tastingPatchSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', details: validation.error.format() });
  }
  const note = await tastingsService.update(id, validation.data);
  if (!note) return res.status(404).json({ error: 'TASTING_NOT_FOUND' });
  res.json({ data: note });
});

router.delete('/:id', async (req: Request, res: Response) => {
  const id = routeParam(req.params.id);
  const deleted = await tastingsService.delete(id);
  logTastingDeletion(req, id, deleted);
  if (!deleted) return res.status(404).json({ error: 'TASTING_NOT_FOUND' });
  res.status(204).send();
});

// FEAT-113: POST rather than DELETE with a body (which proxies may drop),
// like /api/products/bulk-trash. Same rights as deleting one tasting: any
// member (a guest has no session, refused by authMiddleware). FEAT-120: one
// audit row for the whole action, however many tastings.
router.post('/bulk-delete', async (req: Request, res: Response) => {
  const validation = bulkDeleteTastingsSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', details: validation.error.format() });
  }
  const { deleted, notFound, deletedIds } = await tastingsService.bulkDelete(validation.data.ids);
  logTastingBulkDeletion(req, deletedIds, notFound);
  res.json({ data: { deleted, notFound } });
});

router.get('/stats/:itemId', async (req: Request, res: Response) => {
  const itemId = routeParam(req.params.itemId);
  const stats = await tastingsService.itemStats(itemId);
  res.json({ data: stats });
});

router.get('/analytics', async (_req: Request, res: Response) => {
  const result = await tastingsService.analytics();
  res.json({ data: result });
});

export default router;
