import { Router, Request, Response } from 'express';
import { ZodError } from 'zod';
import { productListQuerySchema, productMatchQuerySchema, productPatchSchema, productRollbackSchema } from '../schemas/product.schema';
import { providersOf } from '../schemas/enrichment.schema';
import { assertSourcesOn } from '../services/enrichment/switches';
import { isRestorableDescriptionField } from '../../../shared/product';
import { productService, type UnitSlotChanges } from '../services/product.service';
import { inventoryService } from '../services/inventory.service';
import { auditLog } from '../services/audit.service';
import { listMovements } from '../services/stock-movement.service';
import { adminMiddleware, authMiddleware, getClientIp } from '../middleware/auth.middleware';
import { logTrashDeletion } from '../lib/trash-audit';
import { routeParam } from '../lib/http';
import { badRequest, notFound } from '../lib/errors';

/**
 * #471 (FEAT-92/101, D9/D10): the families — one card per wine. The flat
 * /api/inventory* routes keep serving the readers not migrated yet. Errors
 * (validation included) bubble to the global error middleware.
 */
const router = Router();
router.use(authMiddleware);

// GET /api/products — families with their units in stock, wines known without bottle included;
// ?cellarId= only those with a bottle in stock in that cellar (#475).
router.get('/', async (req: Request, res: Response): Promise<void> => {
  res.json(await productService.list(productListQuerySchema.parse(req.query)));
});

// GET /api/products/trash — families in the trash, with the units trashed together with them.
router.get('/trash', async (_req: Request, res: Response): Promise<void> => {
  res.json({ data: await productService.listTrash() });
});

// DELETE /api/products/trash/:id — #962: a wine of the trash with its bottles, for good. Administrators only.
router.delete('/trash/:id', adminMiddleware, async (req: Request, res: Response): Promise<void> => {
  const id = routeParam(req.params.id);
  const deleted = await inventoryService.deleteTrashedProduct(id);
  logTrashDeletion(req, 'product', deleted, deleted ? {} : { productId: id });
  if (!deleted) throw notFound('PRODUCT_NOT_IN_TRASH');
  res.json({ data: { itemIds: deleted.itemIds, productIds: deleted.productIds } });
});

// GET /api/products/match — FEAT-97: the families of the wine being typed ("Vous avez déjà ce vin").
router.get('/match', async (req: Request, res: Response): Promise<void> => {
  res.json({ data: await productService.matching(productMatchQuerySchema.parse(req.query)) });
});

// GET /api/products/:id — every unit out of the trash, the tastings and the history.
router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  const product = await productService.get(routeParam(req.params.id));
  if (!product) throw notFound('PRODUCT_NOT_FOUND');
  res.json({ data: product });
});

// GET /api/products/:id/movements — #848 (FEAT-110): the wine's movement journal, newest first.
router.get('/:id/movements', async (req: Request, res: Response): Promise<void> => {
  const movements = await listMovements(routeParam(req.params.id));
  if (!movements) throw notFound('PRODUCT_NOT_FOUND');
  res.json({ data: movements });
});

/** FEAT-93: the cells a bottle gave up with its family's new category (or on its restore), in that bottle's history. */
function logUnitSlots(req: Request, ip: string, productId: string, units: UnitSlotChanges[] = []): void {
  for (const { itemId, changes } of units) {
    void auditLog({ userId: req.userId, action: 'UPDATE', status: 'success', ip, bottleId: itemId, productId, details: { changes } });
  }
}

// PATCH /api/products/:id — the description, once for every bottle of the wine (FEAT-92 c4).
router.patch('/:id', async (req: Request, res: Response): Promise<void> => {
  const id = routeParam(req.params.id);
  const ip = getClientIp(req);
  const patch = productPatchSchema.parse(req.body);
  // FEAT-121: a value received from a source names a source switched on.
  await assertSourcesOn(providersOf(patch.fieldSources));
  const result = await productService.updateDescription(req.userId, id, patch);
  if (!result) throw notFound('PRODUCT_NOT_FOUND');
  if ('conflict' in result) {
    // Someone changed the description since the client read it: the current
    // state goes back so the client can offer a resolution (FEAT-16/23).
    void auditLog({ userId: req.userId, action: 'UPDATE', status: 'error', ip, productId: id, details: { reason: 'CONFLICT' } });
    res.status(409).json({ error: 'CONFLICT', data: result.product });
    return;
  }
  void auditLog({ userId: req.userId, action: 'UPDATE', status: 'success', ip, productId: id, details: { changes: result.changes } });
  logUnitSlots(req, ip, id, result.unitSlotChanges);
  res.json({ data: result.product });
});

// POST /api/products/:id/rollback — FEAT-05: one description field back to a
// value of the wine's history, for every bottle of it. Logged under
// RESTORE_FIELD, like the restore of a bottle's field.
router.post('/:id/rollback', async (req: Request, res: Response): Promise<void> => {
  const id = routeParam(req.params.id);
  const ip = getClientIp(req);
  try {
    await rollbackDescription(req, res, id, ip);
  } catch (error) {
    // A value of the wrong type, a reversed drinking window: answered 400 by
    // the error middleware, traced here like the restore of a bottle's field.
    if (error instanceof ZodError) {
      const issues = error.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ');
      void auditLog({ userId: req.userId, action: 'RESTORE_FIELD', status: 'validation_error', ip, productId: id, details: { issues } });
    }
    throw error;
  }
});

async function rollbackDescription(req: Request, res: Response, id: string, ip: string): Promise<void> {
  const { field, toValue, expectedUpdatedAt } = productRollbackSchema.parse(req.body);
  if (!isRestorableDescriptionField(field)) {
    // A field of the bottles is restored from the bottle's own change.
    void auditLog({ userId: req.userId, action: 'RESTORE_FIELD', status: 'validation_error', ip, productId: id, details: { field, reason: 'FIELD_NOT_RESTORABLE' } });
    throw badRequest('FIELD_NOT_RESTORABLE');
  }
  // The value as the description edit takes it: a date read back from the
  // history as a string becomes a date again (a ZodError answers 400).
  const patch = productPatchSchema.parse({ [field]: toValue });
  const result = await productService.rollbackField(req.userId, id, { field, toValue, patch }, expectedUpdatedAt);
  if (!result) throw notFound('PRODUCT_NOT_FOUND');
  if ('conflict' in result) {
    void auditLog({ userId: req.userId, action: 'RESTORE_FIELD', status: 'error', ip, productId: id, details: { field, reason: 'CONFLICT' } });
    res.status(409).json({ error: 'CONFLICT', data: result.product });
    return;
  }
  if (result.status === 'invalid_value') {
    void auditLog({ userId: req.userId, action: 'RESTORE_FIELD', status: 'validation_error', ip, productId: id, details: { field, reason: 'VALUE_NOT_IN_HISTORY' } });
    throw badRequest('VALUE_NOT_IN_HISTORY');
  }
  void auditLog({ userId: req.userId, action: 'RESTORE_FIELD', status: 'success', ip, productId: id, details: { changes: result.changes } });
  logUnitSlots(req, ip, id, result.unitSlotChanges);
  res.json({ data: result.product });
}

// DELETE /api/products/:id — the wine and all its bottles to the trash (D10).
router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  const id = routeParam(req.params.id);
  const trashed = await productService.trash(id, req.userId);
  if (!trashed) throw notFound('PRODUCT_NOT_FOUND');
  const daysLeft = inventoryService.daysUntilPermanentDelete(trashed.deletedAt);
  void auditLog({ userId: req.userId, action: 'DELETE', status: 'success', ip: getClientIp(req), productId: id, details: { daysLeft, itemIds: trashed.itemIds } });
  res.json({ data: { id, ...trashed }, meta: { daysUntilPermanentDelete: daysLeft } });
});

// POST /api/products/:id/restore — the wine and the bottles trashed together with it.
router.post('/:id/restore', async (req: Request, res: Response): Promise<void> => {
  const id = routeParam(req.params.id);
  const slotChanges: UnitSlotChanges[] = [];
  const product = await productService.restore(id, req.userId, slotChanges);
  if (!product) throw notFound('PRODUCT_NOT_FOUND_OR_EXPIRED');
  void auditLog({ userId: req.userId, action: 'RESTORE', status: 'success', ip: getClientIp(req), productId: id });
  // FEAT-93: the cells a bottle could not take back, in its own history.
  logUnitSlots(req, getClientIp(req), id, slotChanges);
  res.json({ data: product });
});

export { router as productsRouter };
