import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

if (!process.env.VITE_SITE_URL && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
  process.env.VITE_SITE_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL
}

execFileSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build'], {
  stdio: 'inherit',
  env: process.env,
})

await import('./generate-seo.mjs')
