const DEFAULT_FRESHNESS_THRESHOLD_HOURS = 72

export function isTrackingDataStale({
  lastUpdateAt,
  verifiedAt,
  freshnessThresholdHours = DEFAULT_FRESHNESS_THRESHOLD_HOURS,
}) {
  const lastUpdateTime = Date.parse(lastUpdateAt || '')
  const verificationTime = Date.parse(verifiedAt || '')
  const thresholdHours = Number.isFinite(freshnessThresholdHours) && freshnessThresholdHours > 0
    ? freshnessThresholdHours
    : DEFAULT_FRESHNESS_THRESHOLD_HOURS

  return !Number.isFinite(lastUpdateTime) ||
    !Number.isFinite(verificationTime) ||
    verificationTime - lastUpdateTime > thresholdHours * 3_600_000
}
