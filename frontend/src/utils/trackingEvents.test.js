import assert from 'node:assert/strict'
import test from 'node:test'
import { getLatestTrackingEvent, sortTrackingEvents } from './trackingEvents.js'

const event = (timestamp, statusDescription) => ({ timestamp, statusDescription })

test('orders events by their timestamps rather than provider array order', () => {
  const events = [
    event('2026-08-15T08:05:00Z', 'Delivered'),
    event('2026-08-12T09:15:00Z', 'Collected'),
    event('2026-08-13T14:40:00Z', 'Sorted'),
  ]

  assert.deepEqual(
    sortTrackingEvents(events).map((item) => item.statusDescription),
    ['Delivered', 'Sorted', 'Collected'],
  )
  assert.equal(getLatestTrackingEvent(events).statusDescription, 'Delivered')
  assert.equal(events[0].statusDescription, 'Delivered')
})

test('keeps invalid timestamps after valid events and accepts missing event lists', () => {
  const events = [
    event('invalid-date', 'Unknown time'),
    event('2026-08-12T09:15:00Z', 'Collected'),
  ]

  assert.deepEqual(
    sortTrackingEvents(events).map((item) => item.statusDescription),
    ['Collected', 'Unknown time'],
  )
  assert.deepEqual(sortTrackingEvents(), [])
  assert.equal(getLatestTrackingEvent(), null)
})
