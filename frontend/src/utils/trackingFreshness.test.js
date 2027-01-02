import assert from 'node:assert/strict'
import test from 'node:test'
import { isTrackingDataStale } from './trackingFreshness.js'

test('marks carrier data stale based on the last carrier event, not the latest Atlas check', () => {
  assert.equal(isTrackingDataStale({
    lastUpdateAt: '2027-01-01T00:00:00.000Z',
    verifiedAt: '2027-01-04T00:00:01.000Z',
    freshnessThresholdHours: 72,
  }), true)
})

test('keeps carrier data fresh within the configured threshold', () => {
  assert.equal(isTrackingDataStale({
    lastUpdateAt: '2027-01-01T00:00:00.000Z',
    verifiedAt: '2027-01-03T23:59:59.000Z',
    freshnessThresholdHours: 72,
  }), false)
})

test('treats missing or invalid event and verification timestamps as stale', () => {
  assert.equal(isTrackingDataStale({ verifiedAt: '2027-01-02T00:00:00.000Z' }), true)
  assert.equal(isTrackingDataStale({
    lastUpdateAt: 'not-a-date',
    verifiedAt: '2027-01-02T00:00:00.000Z',
  }), true)
  assert.equal(isTrackingDataStale({
    lastUpdateAt: '2027-01-01T00:00:00.000Z',
    verifiedAt: null,
  }), true)
})
