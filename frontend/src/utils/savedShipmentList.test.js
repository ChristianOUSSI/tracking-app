import assert from 'node:assert/strict'
import test from 'node:test'
import { getShipmentStatus, sortSavedShipments } from './savedShipmentList.js'

const shipments = [
  {
    trackingNumber: 'DEMO20',
    savedAt: '2026-08-03T00:00:00Z',
    currentStatus: 'IN_TRANSIT',
    result: {
      shipment: { currentStatus: 'DELIVERED' },
      events: [{ timestamp: '2026-08-12T00:00:00Z' }],
    },
  },
  {
    trackingNumber: 'DEMO3',
    savedAt: '2026-08-01T00:00:00Z',
    currentStatus: 'PENDING',
    result: { events: [{ timestamp: '2026-08-15T00:00:00Z' }] },
  },
  {
    trackingNumber: 'DEMO10',
    savedAt: '2026-08-02T00:00:00Z',
    currentStatus: 'DELIVERED',
    result: { events: [] },
  },
]

test('sorts saved parcels by latest carrier event and keeps parcels without updates last', () => {
  assert.deepEqual(
    sortSavedShipments(shipments, 'latest-update').map((item) => item.trackingNumber),
    ['DEMO3', 'DEMO20', 'DEMO10'],
  )
})

test('sorts tracking references naturally and newest saved parcel first by default', () => {
  assert.deepEqual(
    sortSavedShipments(shipments, 'tracking-number').map((item) => item.trackingNumber),
    ['DEMO3', 'DEMO10', 'DEMO20'],
  )
  assert.deepEqual(
    sortSavedShipments(shipments).map((item) => item.trackingNumber),
    ['DEMO20', 'DEMO10', 'DEMO3'],
  )
  assert.equal(getShipmentStatus(shipments[0]), 'DELIVERED')
})

test('uses the newest tracking event when a saved shipment status is stale', () => {
  const record = {
    currentStatus: 'IN_TRANSIT',
    result: {
      shipment: { currentStatus: 'IN_TRANSIT' },
      events: [
        { status: 'IN_TRANSIT', timestamp: '2026-08-12T10:00:00Z' },
        { status: 'DELIVERED', timestamp: '2026-08-13T10:00:00Z' },
      ],
    },
  }
  assert.equal(getShipmentStatus(record), 'DELIVERED')
})

test('keeps pinned parcels ahead of other parcels for every sort order', () => {
  const pinned = { ...shipments[2], trackingNumber: 'DEMO1', pinned: true }
  const records = [...shipments, pinned]

  for (const sortBy of ['recent', 'latest-update', 'tracking-number']) {
    assert.equal(sortSavedShipments(records, sortBy)[0].trackingNumber, 'DEMO1')
  }
})
