import express from 'express';
import path from 'path';
import { prisma } from './lib/prisma';
import morgan from 'morgan';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { inventoryRouter } from './routes/inventory.router';
import { productsRouter } from './routes/products.router';
import { inventoryActionsRouter } from './routes/inventory-actions.router';
import { reviewRouter } from './routes/review.router';
import { authRouter } from './routes/auth.router';
import { authMiddleware } from './middleware/auth.middleware';
import cellarsRouter from './routes/cellars.router';
import statsRouter from './routes/stats.router';
import userRouter from './routes/user.router';
import adminRouter from './routes/admin.router';
import bulkPresetsRouter from './routes/bulk-presets.router';
import { alertsRouter } from './routes/alerts.router';
import { consumptionPlanRouter } from './routes/consumption-plan.router';
import { inventoryCountRouter } from './routes/inventory-count.router';
import { maturityReferencesRouter } from './routes/maturity-references.router';
import { errorMiddleware } from './middleware/error.middleware';
import { csrfGuard } from './middleware/csrf.middleware';
import searchRouter from './routes/search.router';
import collectionsRouter from './routes/collections.router';
import tastingsRouter from './routes/tastings.router';
import { analyticsRouter } from './routes/analytics.router';
import sharesRouter from './routes/shares.router';
import guestRouter from './routes/guest.router';
import { importRouter } from './routes/import.router';
import wishlistRouter from './routes/wishlist.router';
import { scanRouter } from './routes/scan.router';
import { enrichmentRouter } from './routes/enrichment.router';
import humidorRouter from './routes/humidor.router';
import { APP_VERSION } from './lib/app-version';
import { systemConfigService } from './services/system-config.service';
import { redactUrlSecrets } from './lib/log-redact';
import { apiRateLimitMax } from './lib/rate-limit-max';
import { authRateLimit } from './lib/rate-limit';

// ─── Express app assembly ────────────────────────────────────────────────────
// Extracted from index.ts so it can be imported without side effects (no
// DB connection, no cron jobs, no `listen`) — used by the router integration
// tests in tests/integration/ and by index.ts's bootstrap().

export function createApp(): express.Express {
  const app = express();

  // The one hop in front of the API is the `web` container, which overwrites
  // X-Forwarded-For with the single client address it works out from its
  // socket and TRUSTED_PROXY_HOPS (#979, web/lib/client-address.mjs). Trust
  // that hop only, so `req.ip` and the per-address limiters see that value —
  // never an address a client wrote itself.
  app.set('trust proxy', 1);

  // ─── Access logging (ISSUE_102) ────────────────────────────────────────────
  // Before this, "the tastings page shows an error" had no way to be
  // diagnosed from `docker compose logs api` — no record existed of which
  // request came in, what status it got, or how long it took. `combined` is
  // Apache-style (method, path, status, duration, user-agent); Docker's own
  // log rotation (docker-compose.yml) already caps size, so no extra log
  // infrastructure is needed. Silenced under `vitest` (NODE_ENV=test) so the
  // test suite's own output stays readable.
  if (process.env.NODE_ENV !== 'test') {
    // `combined`, with the URL and referrer passed through `redactUrlSecrets`
    // so guest and password-reset tokens never reach the logs (ISSUE_490).
    morgan.token('safe-url', (req) => redactUrlSecrets((req as express.Request).originalUrl ?? req.url));
    morgan.token('safe-referrer', (req) => {
      const ref = req.headers.referer ?? req.headers['referrer'];
      return redactUrlSecrets(Array.isArray(ref) ? ref[0] : ref);
    });
    app.use(morgan(':remote-addr - :remote-user [:date[clf]] ":method :safe-url HTTP/:http-version" :status :res[content-length] ":safe-referrer" ":user-agent"'));
  }

  // ─── Security middleware ───────────────────────────────────────────────────

  // ISSUE_055: "cross-origin" used to apply to every API response, not just
  // the images it was relaxed for — any third-party site could embed JSON
  // responses too. Default helmet (same-origin CORP) applies everywhere;
  // the relaxation is re-applied narrowly, just before serving /uploads.
  app.use(helmet());
  app.use(cors({
    origin: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
    credentials: true,
  }));
  app.use(cookieParser());
  // A body over the limit, or one that is not valid JSON, is rejected by
  // body-parser with a tagged error; `errorMiddleware` turns those into 413 /
  // 400 rather than the blanket 500 they used to produce (ISSUE_105).
  app.use(express.json({ limit: '2mb' }));

  // CSRF: reject clearly cross-site state-changing requests (see middleware).
  app.use('/api', csrfGuard);

  // ─── Rate limiting ────────────────────────────────────────────────────────
  // Baseline limiter across the whole API surface: every route sits behind
  // cookie auth and touches the database, so an unbounded request rate is a
  // DoS / brute-force vector regardless of the specific endpoint. Generous
  // enough not to interfere with normal interactive use (and the offline sync
  // engine replaying a backlog); `/api/auth/*` keeps its own much tighter
  // limiter below. Keyed on `req.ip`, which is the real client address thanks
  // to the `trust proxy` setting above. API_RATE_LIMIT_MAX can raise the
  // ceiling (see lib/rate-limit-max.ts).
  const baselineMax = apiRateLimitMax();
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: baselineMax,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  // ─── Health check ─────────────────────────────────────────────────────────

  // ISSUE_019: this used to answer 'ok' unconditionally — it only ever
  // proved the Node process itself was responding, never that it could
  // actually reach PostgreSQL. A monitor wired to it stayed green through a
  // full database outage.
  app.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', timestamp: new Date().toISOString(), version: APP_VERSION });
    } catch (err) {
      console.error('[health] Database check failed:', err);
      res.status(503).json({ status: 'error', timestamp: new Date().toISOString(), version: APP_VERSION });
    }
  });

  // ─── Version (no auth) ─────────────────────────────────────────────────────
  // ISSUE_169: the bug report template and SECURITY.md ask reporters for a
  // version/tag, but nothing ever surfaced one — `latest`/`beta` are moving
  // tags, not versions. This is what Admin → System Configuration → System
  // reads to show a copyable value. #625: it also gives the public URL the
  // browser encodes in bottle QR codes (null: none configured).
  app.get('/api/version', async (_req, res) => {
    let publicUrl: string | null = null;
    try {
      publicUrl = await systemConfigService.getQrPublicUrl();
    } catch (error) {
      // The version must stay readable through a database outage (bug reports).
      console.error('[version] public URL lookup failed:', error);
    }
    res.json({ data: { version: APP_VERSION, publicUrl } });
  });

  // ─── Connectivity check (no auth) ─────────────────────────────────────────
  // ISSUE_009: this used to call out to https://dns.google on every poll
  // (every 30s, per open tab) to answer "is the Internet reachable" — a
  // genuine data-sovereignty leak (the instance's public IP and activity
  // pattern, sent to Google) for a question the UI only ever asks as "can my
  // browser reach the Glou server". The route responding at all already
  // answers that, with no outbound call needed.

  app.get('/api/connectivity', (_req, res) => {
    res.json({ online: true });
  });

  // ─── Static Files ─────────────────────────────────────────────────────────
  // ISSUE_017: avatars and product photos are legitimately public (referenced
  // from guest share pages, which have no session). Scan photos are raw label
  // pictures taken on a phone, likely to show far more than the label, and
  // their filename (userId + timestamp) is guessable within the 24h retention
  // window — mount that one subfolder behind authMiddleware instead.
  const uploadsDir = path.join(process.cwd(), 'uploads');
  const allowCrossOriginEmbedding = (_req: express.Request, res: express.Response, next: express.NextFunction): void => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  };
  // CodeQL: `/uploads` sits outside the `/api` prefix, so the baseline
  // `apiLimiter` above never covered it — `/uploads/scans` performs
  // authorization (authMiddleware) with no rate limit of its own at all.
  const uploadsLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: baselineMax,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/uploads/scans', uploadsLimiter, authMiddleware, allowCrossOriginEmbedding, express.static(path.join(uploadsDir, 'scans')));
  app.use('/uploads', uploadsLimiter, allowCrossOriginEmbedding, express.static(uploadsDir, { maxAge: '1y', immutable: true }));

  // ─── Routes ───────────────────────────────────────────────────────────────

  const authLimiter = authRateLimit(20);
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', authLimiter);
  app.use('/api/auth/2fa', authLimiter);

  app.use('/api/auth', authRouter);
  app.use('/api/cellars', cellarsRouter);
  app.use('/api/stats', statsRouter);
  // Before /api/inventory and /api/products, whose `/:id` routes would catch its paths.
  app.use('/api', reviewRouter);
  app.use('/api/inventory', inventoryRouter);
  app.use('/api/products', productsRouter);
  app.use('/api', inventoryActionsRouter);
  app.use('/api/bulk-presets', bulkPresetsRouter);
  app.use('/api/alerts', alertsRouter);
  app.use('/api/consumption-plan', consumptionPlanRouter);
  app.use('/api/inventory-count', inventoryCountRouter);
  app.use('/api/user', userRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/maturity-references', maturityReferencesRouter);
  app.use('/api/search', searchRouter);
  app.use('/api/collections', collectionsRouter);
  app.use('/api/tastings', tastingsRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/shares', sharesRouter);
  app.use('/api/guest/:token', guestRouter);
  app.use('/api/import', importRouter);
  app.use('/api/wishlist', wishlistRouter);
  app.use('/api/scan', scanRouter);
  app.use('/api/enrichment', enrichmentRouter);
  app.use('/api/humidor', humidorRouter);

  // ─── 404 handler ──────────────────────────────────────────────────────────

  app.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });

  // ─── Global error handler ─────────────────────────────────────────────────
  // Must stay last: it is the only place that turns a thrown value into a
  // response, and the only place that logs server-side failures. Routers are
  // expected to let errors reach it (Express 5 forwards a rejected handler
  // promise on its own) instead of answering 500 themselves.

  app.use(errorMiddleware);

  return app;
}
