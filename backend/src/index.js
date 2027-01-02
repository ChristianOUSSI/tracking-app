import { createClient } from '@supabase/supabase-js';
import { createApp } from './app.js';
import { createAdminStore } from './admin/adminStore.js';
import { setCarrierEnabled } from './carriers/registry.js';

async function startServer() {
  const allowedOrigins = (
    process.env.ADMIN_ALLOWED_ORIGINS ||
    (process.env.CORS_ORIGIN && process.env.CORS_ORIGIN !== '*' ? process.env.CORS_ORIGIN : '')
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const adminStore = createAdminStore({
    bootstrapUsername: process.env.ADMIN_USERNAME,
    bootstrapPassword: process.env.ADMIN_PASSWORD,
  });
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (Boolean(supabaseUrl) !== Boolean(serviceRoleKey)) {
    throw new Error('SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY doivent être définis ensemble.');
  }
  const supabaseClient = supabaseUrl
    ? createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
    : null;
  const trackingQuotaEnabled = process.env.TRACKING_QUOTAS_ENABLED === 'true';
  const freeMonthlyShipmentLimit = Number(process.env.TRACKING_FREE_MONTHLY_LIMIT) || 3;
  const adminStatus = await adminStore.initialize();
  if (adminStatus.enabled && (!allowedOrigins.length || allowedOrigins.includes('*'))) {
    throw new Error('Set ADMIN_ALLOWED_ORIGINS to explicit frontend origins before enabling the admin panel.');
  }
  for (const [code, enabled] of Object.entries(adminStore.listCarrierSettings())) {
    setCarrierEnabled(code, enabled);
  }
  const app = createApp({
    adminStore,
    adminAllowedOrigins: allowedOrigins,
    supabaseClient,
    trackingQuotaEnabled,
    freeMonthlyShipmentLimit,
  });
  const port = Number(process.env.PORT) || 3001;

  app.listen(port, () => {
    console.log(`Backend running on port ${port}. Admin ${adminStatus.enabled ? 'enabled' : 'disabled'}.`);
  });
}

startServer().catch((error) => {
  console.error('Backend startup failed:', error);
  process.exitCode = 1;
});
