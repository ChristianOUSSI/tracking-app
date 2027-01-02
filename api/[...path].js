import { createClient } from '@supabase/supabase-js'
import serverless from 'serverless-http'
import { createAdminStore } from '../backend/src/admin/adminStore.js'
import { createSupabaseStateAdapter } from '../backend/src/admin/supabaseStateAdapter.js'
import { createApp } from '../backend/src/app.js'

let handlerPromise

async function initializeHandler() {
  const supabaseUrl = process.env.SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Configure SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans Vercel.')
  }

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const adminStore = createAdminStore({
    stateAdapter: createSupabaseStateAdapter(client),
    bootstrapUsername: process.env.ADMIN_USERNAME,
    bootstrapPassword: process.env.ADMIN_PASSWORD,
  })
  const adminStatus = await adminStore.initialize()
  if (adminStatus.enabled && !process.env.ADMIN_SESSION_SECRET) {
    throw new Error('Configure ADMIN_SESSION_SECRET avant d’activer l’administration.')
  }
  const allowedOrigins = (process.env.ADMIN_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  return serverless(createApp({
    adminStore,
    adminAllowedOrigins: allowedOrigins,
    supabaseClient: client,
    trackingQuotaEnabled: process.env.TRACKING_QUOTAS_ENABLED === 'true',
    freeMonthlyShipmentLimit: Number(process.env.TRACKING_FREE_MONTHLY_LIMIT) || 3,
  }))
}

export default async function handler(req, res) {
  handlerPromise ||= initializeHandler()
  const handle = await handlerPromise
  return handle(req, res)
}
