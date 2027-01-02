import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveGlobeLocation } from './resolveGlobeLocation.js'

test('uses known city coordinates for demo shipment endpoints', () => {
  assert.deepEqual(resolveGlobeLocation({ city: 'Paris', country: 'FR' }), {
    latitude: 48.8566,
    longitude: 2.3522,
    precision: 'city',
  })
  assert.deepEqual(resolveGlobeLocation({ city: 'Cotonou', country: 'BJ' }), {
    latitude: 6.3703,
    longitude: 2.3912,
    precision: 'city',
  })
})

test('prefers coordinates supplied by a carrier over local approximate positions', () => {
  assert.deepEqual(resolveGlobeLocation({
    city: 'Paris',
    country: 'FR',
    latitude: 48.9,
    longitude: 2.4,
  }), {
    latitude: 48.9,
    longitude: 2.4,
    precision: 'exact',
  })
})

test('preserves approximate precision for supplied coordinates', () => {
  assert.deepEqual(
    resolveGlobeLocation({
      latitude: 14.7167,
      longitude: -17.4677,
      precision: 'approximate',
    }),
    { latitude: 14.7167, longitude: -17.4677, precision: 'approximate' },
  )
})

test('uses an explicitly approximate country position when a city is unknown', () => {
  const location = resolveGlobeLocation({ city: 'Unknown city', country: 'FR' })

  assert.equal(location.precision, 'country')
  assert.ok(location.latitude >= -90 && location.latitude <= 90)
  assert.ok(location.longitude >= -180 && location.longitude <= 180)
})

test('resolves alpha-3 country codes and localized country names', () => {
  const byCode = resolveGlobeLocation({ country: 'CIV' })
  const byName = resolveGlobeLocation({ country: 'Côte d’Ivoire' })

  assert.deepEqual(byName, byCode)
  assert.equal(byCode.precision, 'country')
})

test('does not invent a position when neither coordinates nor a country are available', () => {
  assert.equal(resolveGlobeLocation({ city: 'Unknown city' }), null)
  assert.equal(resolveGlobeLocation(null), null)
})
