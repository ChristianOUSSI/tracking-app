import { getLatestTrackingEvent } from './trackingEvents.js'

function getDate(value) {
  const timestamp = Date.parse(value)
  return Number.isNaN(timestamp) ? null : timestamp
}

function compareDates(firstValue, secondValue) {
  const first = getDate(firstValue)
  const second = getDate(secondValue)

  if (first === null && second === null) return 0
  if (first === null) return 1
  if (second === null) return -1
  return second - first
}

export function getShipmentStatus(record) {
  const latestEvent = getLatestTrackingEvent(record.result?.events)
  return latestEvent?.status || record.result?.shipment?.currentStatus || record.currentStatus || null
}

export function sortSavedShipments(records, sortBy = 'recent', locale = 'fr-FR') {
  return [...records].sort((first, second) => {
    if (Boolean(first.pinned) !== Boolean(second.pinned)) {
      return first.pinned ? -1 : 1
    }

    if (sortBy === 'tracking-number') {
      return first.trackingNumber.localeCompare(second.trackingNumber, locale, {
        numeric: true,
        sensitivity: 'base',
      })
    }

    if (sortBy === 'latest-update') {
      const firstEvent = getLatestTrackingEvent(first.result?.events)
      const secondEvent = getLatestTrackingEvent(second.result?.events)
      const updateOrder = compareDates(firstEvent?.timestamp, secondEvent?.timestamp)
      if (updateOrder) return updateOrder
    }

    return compareDates(first.savedAt, second.savedAt)
  })
}
