import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { CARRIER_CATALOG } from './carrierCatalog.js'

test('every supported carrier uses a bundled logo or a brand icon', async () => {
  for (const carrier of CARRIER_CATALOG) {
    assert.ok(carrier.logoSrc || carrier.icon?.path, `${carrier.name} must have a visual logo`)

    if (carrier.logoSrc) {
      assert.equal(carrier.logoSrc.startsWith('/carriers/'), true, `${carrier.name} logo must be served locally`)
      await access(fileURLToPath(new URL(`../../public${carrier.logoSrc}`, import.meta.url)))
    }
  }
})
