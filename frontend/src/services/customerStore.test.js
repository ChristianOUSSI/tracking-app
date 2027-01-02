import assert from 'node:assert/strict'
import test from 'node:test'
import { createCustomerStore } from './customerStore.js'

function createMemoryStorage() {
  const values = new Map()
  return {
    getItem(key) {
      return values.get(key) ?? null
    },
    setItem(key, value) {
      values.set(key, value)
    },
  }
}

test('saves tracking numbers in normalized form without duplicates', () => {
  const store = createCustomerStore(createMemoryStorage())

  store.saveTracking(' demo123456789 ', { currentStatus: 'IN_TRANSIT' })
  const saved = store.saveTracking('DEMO123456789')

  assert.equal(saved.length, 1)
  assert.equal(saved[0].trackingNumber, 'DEMO123456789')
  assert.equal(saved[0].currentStatus, 'IN_TRANSIT')
})

test('renames and removes saved tracking numbers', () => {
  const store = createCustomerStore(createMemoryStorage())

  store.saveTracking('DEMO123456789')
  store.renameTracking('DEMO123456789', 'Cadeau')
  assert.equal(store.getSavedShipments()[0].label, 'Cadeau')

  assert.deepEqual(store.removeTracking('DEMO123456789'), [])
})

test('pins saved parcels and preserves the pin when tracking data is refreshed', () => {
  const store = createCustomerStore(createMemoryStorage())
  store.saveTracking('DEMO123456789')

  assert.equal(store.setPinnedTracking('DEMO123456789', true)[0].pinned, true)
  assert.equal(store.saveTracking('DEMO123456789', { currentStatus: 'IN_TRANSIT' })[0].pinned, true)
  assert.equal(store.setPinnedTracking('DEMO123456789', false)[0].pinned, false)
  assert.throws(() => store.setPinnedTracking('DEMO123456789', 'yes'), /doit être activé/)
})

test('archives and restores saved tracking while preserving archive state on refresh', () => {
  const store = createCustomerStore(createMemoryStorage())
  store.saveTracking('DEMO123456789', { carrierCode: 'demo' })

  assert.equal(store.setArchivedTracking('DEMO123456789', true)[0].archived, true)
  assert.equal(store.saveTracking('DEMO123456789', { currentStatus: 'DELIVERED' })[0].archived, true)
  assert.equal(store.setArchivedTracking('DEMO123456789', false)[0].archived, false)
  assert.throws(() => store.setArchivedTracking('DEMO987654321', true), /n’est pas enregistré/)
  assert.throws(() => store.setArchivedTracking('DEMO123456789', 'yes'), /doit être activé/)
})

test('stores the latest successful verification and retains it when no new check time is supplied', () => {
  const store = createCustomerStore(createMemoryStorage())
  const lastCheckedAt = '2026-12-30T12:30:00.000Z'

  store.saveTracking('DEMO123456789', { lastCheckedAt })
  assert.equal(
    store.saveTracking('DEMO123456789', { currentStatus: 'IN_TRANSIT' })[0].lastCheckedAt,
    lastCheckedAt,
  )
  assert.throws(
    () => store.saveTracking('DEMO123456789', { lastCheckedAt: 'not-a-date' }),
    /date de vérification/,
  )
})

test('persists transport mode through refreshes and backup imports', () => {
  const source = createCustomerStore(createMemoryStorage())
  source.saveTracking('DEMO123456789', { transportMode: 'sea' })
  source.saveTracking('DEMO123456789', { currentStatus: 'IN_TRANSIT' })

  const backup = source.exportData()
  assert.equal(backup.shipments[0].transportMode, 'sea')

  const restored = createCustomerStore(createMemoryStorage())
  assert.equal(restored.importShipments(backup)[0].transportMode, 'sea')
  assert.equal(
    restored.importShipments({
      app: 'atlas-tracking',
      version: 1,
      shipments: [{ trackingNumber: 'DEMO123456789' }],
    })[0].transportMode,
    'sea',
  )
  assert.throws(
    () => restored.importShipments({
      app: 'atlas-tracking',
      version: 1,
      shipments: [{ trackingNumber: 'DEMO987654321', transportMode: 'submarine' }],
    }),
    /mode de transport/,
  )
  assert.throws(
    () => restored.saveTracking('DEMO987654321', { transportMode: 'submarine' }),
    /mode de transport/,
  )
})

test('clears saved parcels without changing customer preferences', () => {
  const store = createCustomerStore(createMemoryStorage())
  store.saveTracking('DEMO123456789')
  store.updatePreferences({ language: 'en' })

  assert.deepEqual(store.clearShipments(), [])
  assert.deepEqual(store.getSavedShipments(), [])
  assert.equal(store.getPreferences().language, 'en')
})

test('records recent tracking views once and moves the latest lookup to the top', () => {
  const store = createCustomerStore(createMemoryStorage())

  store.recordRecentTracking('DEMO123456789', 'IN_TRANSIT')
  store.recordRecentTracking('DEMO987654321', 'DELIVERED')
  const recent = store.recordRecentTracking('DEMO123456789', 'DELIVERED')

  assert.deepEqual(recent.map((item) => item.trackingNumber), [
    'DEMO123456789',
    'DEMO987654321',
  ])
  assert.equal(recent[0].currentStatus, 'DELIVERED')
  assert.ok(Number.isNaN(Date.parse(recent[0].lastViewedAt)) === false)
  assert.equal(store.getSavedShipments().length, 0)
})

test('limits recent tracking and supports individual and full history removal', () => {
  const store = createCustomerStore(createMemoryStorage())
  for (let index = 0; index < 10; index += 1) {
    store.recordRecentTracking(`PKG0000${index}`, 'IN_TRANSIT')
  }

  assert.equal(store.getRecentTracking().length, 8)
  assert.deepEqual(store.removeRecentTracking('PKG00009').map((item) => item.trackingNumber), [
    'PKG00008',
    'PKG00007',
    'PKG00006',
    'PKG00005',
    'PKG00004',
    'PKG00003',
    'PKG00002',
  ])
  assert.deepEqual(store.clearRecentTracking(), [])
  assert.deepEqual(store.getRecentTracking(), [])
})

test('rejects invalid numbers and renaming an unsaved tracking number', () => {
  const store = createCustomerStore(createMemoryStorage())

  assert.throws(() => store.saveTracking('not valid'), /6 à 40/)
  assert.throws(() => store.renameTracking('DEMO123456789', 'Colis'), /n’est pas enregistré/)
})

test('persists and validates language and browser notification preferences', () => {
  const storage = createMemoryStorage()
  const store = createCustomerStore(storage)

  assert.deepEqual(store.getPreferences(), {
    language: 'fr',
    browserNotifications: false,
    autoRefreshMinutes: 0,
  })
  store.updatePreferences({ language: 'en', browserNotifications: true, autoRefreshMinutes: 15 })
  assert.deepEqual(store.getPreferences(), {
    language: 'en',
    browserNotifications: true,
    autoRefreshMinutes: 15,
  })
  assert.throws(() => store.updatePreferences({ language: 'xx' }), /n’est pas reconnue/)
  assert.throws(() => store.updatePreferences({ autoRefreshMinutes: 1 }), /n’est pas reconnue/)
})

test('upgrades preferences saved before the automatic refresh option existed', () => {
  const storage = createMemoryStorage()
  storage.setItem(
    'atlas.preferences.v1',
    JSON.stringify({ language: 'en', browserNotifications: false }),
  )

  assert.deepEqual(createCustomerStore(storage).getPreferences(), {
    language: 'en',
    browserNotifications: false,
    autoRefreshMinutes: 0,
  })
})

test('reports corrupted local data instead of silently replacing it', () => {
  const storage = createMemoryStorage()
  storage.setItem('atlas.trackedShipments.v1', '{')

  assert.throws(
    () => createCustomerStore(storage).getSavedShipments(),
    /données locales de vos suivis sont illisibles/,
  )
})

test('exports a versioned backup and merges imported shipments without losing local names', () => {
  const store = createCustomerStore(createMemoryStorage())
  store.saveTracking('DEMO123456789', { label: 'Mon colis', currentStatus: 'IN_TRANSIT' })

  const backup = store.exportData()
  assert.equal(backup.app, 'atlas-tracking')
  assert.equal(backup.version, 1)

  const restored = store.importShipments({
    app: 'atlas-tracking',
    version: 1,
    shipments: [
      { trackingNumber: 'DEMO123456789', label: '', currentStatus: null },
      { trackingNumber: 'DEMO987654321', label: 'Cadeau', currentStatus: 'DELIVERED' },
    ],
  })

  assert.equal(restored.length, 2)
  assert.equal(restored[0].label, 'Mon colis')
  assert.equal(restored[1].trackingNumber, 'DEMO987654321')
})

test('round-trips pinned parcels and accepts backups created before pinning existed', () => {
  const source = createCustomerStore(createMemoryStorage())
  source.saveTracking('DEMO123456789')
  source.setPinnedTracking('DEMO123456789', true)
  source.saveTracking('DEMO123456789', { lastCheckedAt: '2026-12-30T12:30:00.000Z' })
  assert.equal(source.exportData().shipments[0].pinned, true)

  const restored = createCustomerStore(createMemoryStorage())
  const imported = restored.importShipments(source.exportData())[0]
  assert.equal(imported.pinned, true)
  assert.equal(imported.lastCheckedAt, '2026-12-30T12:30:00.000Z')
  restored.importShipments({
    app: 'atlas-tracking',
    version: 1,
    shipments: [{ trackingNumber: 'DEMO123456789' }],
  })
  assert.equal(restored.getSavedShipments()[0].pinned, true)
  assert.equal(restored.getSavedShipments()[0].lastCheckedAt, '2026-12-30T12:30:00.000Z')
  assert.equal(
    restored.importShipments({
      app: 'atlas-tracking',
      version: 1,
      shipments: [{ trackingNumber: 'DEMO987654321' }],
    })[1].pinned,
    false,
  )
  assert.throws(
    () => restored.importShipments({
      app: 'atlas-tracking',
      version: 1,
      shipments: [{ trackingNumber: 'DEMO987654321', pinned: 'yes' }],
    }),
    /état épinglé/,
  )
})

test('rejects invalid backups without partially changing saved shipments', () => {
  const store = createCustomerStore(createMemoryStorage())
  store.saveTracking('DEMO123456789')

  assert.throws(
    () => store.importShipments({
      app: 'atlas-tracking',
      version: 1,
      shipments: [
        { trackingNumber: 'DEMO987654321', currentStatus: 'DELIVERED' },
        { trackingNumber: 'invalid number' },
      ],
    }),
    /6 à 40/,
  )
  assert.throws(
    () => store.importShipments({
      app: 'atlas-tracking',
      version: 1,
      shipments: [{ trackingNumber: 'DEMO987654321', lastCheckedAt: 'not-a-date' }],
    }),
    /date de vérification/,
  )
  assert.deepEqual(
    store.getSavedShipments().map((item) => item.trackingNumber),
    ['DEMO123456789'],
  )
})

test('rejects backups from an unknown app or version', () => {
  const store = createCustomerStore(createMemoryStorage())
  assert.throws(() => store.importShipments({ app: 'other', version: 1, shipments: [] }), /n’est pas reconnu/)
})
