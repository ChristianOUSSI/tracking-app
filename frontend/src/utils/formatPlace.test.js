import assert from 'node:assert/strict'
import test from 'node:test'
import { formatPlace } from './formatPlace.js'

test('formats country names according to the selected language', () => {
  assert.equal(formatPlace({ city: 'Paris', country: 'FR' }, 'fr'), 'Paris, France')
  assert.equal(formatPlace({ city: 'Paris', country: 'FR' }, 'en'), 'Paris, France')
})

test('keeps unknown and non-country locations readable', () => {
  assert.equal(formatPlace({ city: 'Cotonou', country: 'BJ' }, 'fr'), 'Cotonou, Bénin')
  assert.equal(formatPlace('Roissy CDG', 'en'), 'Roissy CDG')
  assert.equal(formatPlace(null, 'fr'), '-')
})
