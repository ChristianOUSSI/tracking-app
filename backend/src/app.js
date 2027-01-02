import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { createTrackingRouter } from './routes/track.js';
import { createAdminRouter } from './routes/admin.js';
import { ATTACHMENT_DIRECTORY } from './admin/attachmentFiles.js';
import { setCarrierEnabled } from './carriers/registry.js';
import { applyShipmentOverride } from './data/store.js';

export function createApp({
  adminStore,
  adminAllowedOrigins = [],
  attachmentDirectory = ATTACHMENT_DIRECTORY,
  supabaseClient = null,
  trackingQuotaEnabled = false,
  freeMonthlyShipmentLimit = 3,
}) {
  if (
    trackingQuotaEnabled &&
    (!supabaseClient || !Number.isInteger(freeMonthlyShipmentLimit) ||
      freeMonthlyShipmentLimit < 1 || freeMonthlyShipmentLimit > 10000)
  ) {
    throw new Error('Un quota actif requiert Supabase et une limite mensuelle entière valide.')
  }

  const app = express();
  const corsOrigins = (process.env.CORS_ORIGIN || '*').split(',').map((origin) => origin.trim());

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(compression());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, false);
        if (corsOrigins.includes('*') || corsOrigins.includes(origin)) {
          return callback(null, origin);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '32kb' }));

  app.use(async (_req, _res, next) => {
    try {
      await adminStore.refresh?.();
      for (const [code, enabled] of Object.entries(adminStore.listCarrierSettings())) {
        setCarrierEnabled(code, enabled);
      }
      for (const [trackingNumber, override] of Object.entries(adminStore.listShipmentOverrides())) {
        applyShipmentOverride(trackingNumber, override);
      }
      next();
    } catch (error) {
      next(error);
    }
  });

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });

  app.use('/api/admin', createAdminRouter({
    adminStore,
    allowedOrigins: adminAllowedOrigins,
    secureCookies: process.env.NODE_ENV === 'production',
    attachmentDirectory,
    sessionSecret: process.env.ADMIN_SESSION_SECRET || '',
    supabaseClient,
  }));
  app.use('/api', createTrackingRouter({
    adminStore,
    attachmentDirectory,
    supabaseClient,
    trackingQuotaEnabled,
    freeMonthlyShipmentLimit,
  }));

  app.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Route inconnue.' });
  });

  app.use((err, _req, res, _next) => {
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({
      error: status === 500 ? 'INTERNAL_ERROR' : 'INVALID_REQUEST',
      message: status === 500 ? 'Erreur interne du serveur.' : 'La requête est invalide.',
    });
  });

  return app;
}
