function getTimestamp(event) {
  const timestamp = Date.parse(event?.timestamp)
  return Number.isNaN(timestamp) ? null : timestamp
}

export function sortTrackingEvents(events = [], direction = 'newest') {
  const multiplier = direction === 'oldest' ? 1 : -1
  return [...events].sort((first, second) => {
    const firstTimestamp = getTimestamp(first)
    const secondTimestamp = getTimestamp(second)

    if (firstTimestamp === null && secondTimestamp === null) return 0
    if (firstTimestamp === null) return 1
    if (secondTimestamp === null) return -1
    return (firstTimestamp - secondTimestamp) * multiplier
  })
}

export function getLatestTrackingEvent(events = []) {
  return sortTrackingEvents(events, 'newest')[0] || null
}
