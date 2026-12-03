import { Router, Request, Response } from 'express';
import { ZodError } from 'zod';
import { authMiddleware, getClientIp } from '../middleware/auth.middleware';
import { csvUpload } from '../middleware/upload.middleware';
import { confirmCsvImportSchema, parseColumnChoices } from '../schemas/import.schema';
import { importService } from '../services/import.service';
import { auditLog } from '../services/audit.service';
import { prisma } from '../lib/prisma';
import { AppError } from '../lib/errors';

const router = Router();

// All routes require authentication
router.use(authMiddleware);

// ─── POST /api/import/csv/preview ────────────────────────────────────────────
// Parses + validates the uploaded CSV, returns valid/invalid rows and the
// lines they make, read against the cellar (#471, FEAT-99). Never writes.
// FEAT-116: an optional `choices` field (JSON) says what columns the member
// changed; /confirm then receives the rows of this very preview.

router.post('/csv/preview', csvUpload.single('file'), async (req: Request, res: Response): Promise<void> => {
  if (!req.file) {
    res.status(400).json({ error: 'NO_FILE_UPLOADED' });
    return;
  }
  const choices = parseColumnChoices((req.body as Record<string, unknown> | undefined)?.choices);
  const result = await importService.preview(req.file.buffer, choices);
  void auditLog({
    userId: req.userId,
    ip: getClientIp(req),
    action: 'IMPORT_CSV',
    status: 'success',
    details: { stage: 'preview', validCount: result.valid.length, errorCount: result.errors.length, lineCount: result.lines.length, chosenColumns: choices.length },
  });
  res.json({ data: result });
});

// ─── POST /api/import/csv/confirm ────────────────────────────────────────────
// Persists rows previously returned as `valid` by /preview. Re-validates
// server-side rather than trusting the client-held array.

router.post('/csv/confirm', async (req: Request, res: Response): Promise<void> => {
  const ip = getClientIp(req);
  try {
    const { rows, cellarId, choices } = confirmCsvImportSchema.parse(req.body);

    if (cellarId) {
      const cellar = await prisma.cellar.findUnique({ where: { id: cellarId }, select: { id: true } });
      if (!cellar) {
        res.status(400).json({ error: 'CELLAR_NOT_FOUND' });
        return;
      }
    }

    const result = await importService.confirmImport(req.userId, rows, cellarId ?? null, choices);
    void auditLog({ userId: req.userId, ip, action: 'IMPORT_CSV', status: 'success', details: { stage: 'confirm', ...result } });
    res.status(201).json({ data: result });
  } catch (error) {
    if (error instanceof ZodError) {
      // Identical rows adding up past one group's bound: a code the screen explains.
      if (error.issues.some((issue) => issue.message === 'LINE_TOO_LARGE')) {
        void auditLog({ userId: req.userId, ip, action: 'IMPORT_CSV', status: 'validation_error', details: { stage: 'confirm', issues: 'LINE_TOO_LARGE' } });
        res.status(400).json({ error: 'LINE_TOO_LARGE' });
        return;
      }
      const issues = error.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ');
      void auditLog({ userId: req.userId, ip, action: 'IMPORT_CSV', status: 'validation_error', details: { stage: 'confirm', issues } });
    }
    // A group the import would push past its bound (QUANTITY_TOO_LARGE).
    if (error instanceof AppError) {
      void auditLog({ userId: req.userId, ip, action: 'IMPORT_CSV', status: 'validation_error', details: { stage: 'confirm', issues: error.code } });
    }
    // #467: the error middleware answers (400 VALIDATION_ERROR, the AppError's
    // own status, or 503/500 for a failure of ours).
    throw error;
  }
});

export { router as importRouter };
