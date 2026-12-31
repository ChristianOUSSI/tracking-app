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
  const adminStatus = await adminStore.initialize();
  if (adminStatus.enabled && (!allowedOrigins.length || allowedOrigins.includes('*'))) {
    throw new Error('Set ADMIN_ALLOWED_ORIGINS to explicit frontend origins before enabling the admin panel.');
  }
  for (const [code, enabled] of Object.entries(adminStore.listCarrierSettings())) {
    setCarrierEnabled(code, enabled);
  }
  const app = createApp({ adminStore, adminAllowedOrigins: allowedOrigins });
  const port = Number(process.env.PORT) || 3001;

  app.listen(port, () => {
    console.log(`Backend running on port ${port}. Admin ${adminStatus.enabled ? 'enabled' : 'disabled'}.`);
  });
}

startServer().catch((error) => {
  console.error('Backend startup failed:', error);
  process.exitCode = 1;
});
