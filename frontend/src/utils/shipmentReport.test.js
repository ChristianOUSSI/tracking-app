import assert from 'node:assert/strict'
import test from 'node:test'
import { formatShipmentCsv } from './shipmentReport.js'

const headers = [
  'Tracking number',
  'Name',
  'Status',
  'Carrier',
  'Transport mode',
  'Origin',
  'Destination',
  'Latest event',
  'Latest update',
]
const statusLabels = { DELIVERED: 'Delivered' }

test('exports rows with localized country names and the most recent event', () => {
  const csv = formatShipmentCsv(
    [{
      trackingNumber: 'DEMO123456789',
      label: 'Gift',
      currentStatus: 'DELIVERED',
      result: {
        shipment: {
          currentStatus: 'DELIVERED',
          transportMode: 'air',
          origin: { city: 'Paris', country: 'FR' },
          destination: { city: 'Cotonou', country: 'BJ' },
        },
        carrier: { name: 'Parcel Co.' },
        events: [
          { timestamp: '2026-08-15T08:05:00Z', statusDescription: 'Delivered' },
          { timestamp: '2026-08-12T09:15:00Z', statusDescription: 'Collected' },
        ],
      },
    }],
    {
      language: 'en',
      headers,
      statusLabels,
      transportModeLabels: { air: 'Air' },
      unknownStatus: 'Unknown',
    },
  )

  assert.ok(csv.startsWith('\uFEFF'))
  assert.ok(csv.includes('"Paris, France"'))
  assert.ok(csv.includes('"Cotonou, Benin"'))
  assert.ok(csv.includes('"Parcel Co.","Air","Paris, France"'))
  assert.ok(csv.includes('"Delivered","'))
  assert.ok(csv.includes('"Delivered"'))
  assert.ok(!csv.includes('"Collected"'))
})

test('quotes CSV fields and neutralizes spreadsheet formulas', () => {
  const csv = formatShipmentCsv(
    [{
      trackingNumber: 'DEMO123456789',
      label: '=HYPERLINK("https://example.test")',
      result: {
        shipment: { origin: null, destination: null },
        events: [],
      },
    }],
    { language: 'fr', headers, statusLabels, unknownStatus: 'Inconnu' },
  )

  assert.ok(csv.includes(`"'=HYPERLINK(""https://example.test"")"`))
  assert.ok(csv.endsWith('\r\n'))
})

test('uses saved status when the last refresh failed', () => {
  const csv = formatShipmentCsv(
    [{ trackingNumber: 'DEMO123456789', currentStatus: 'DELIVERED' }],
    { language: 'fr', headers, statusLabels: { DELIVERED: 'Livré' }, unknownStatus: 'Inconnu' },
  )

  assert.ok(csv.includes('"Livré"'))
})
